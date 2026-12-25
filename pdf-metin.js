const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MAX_PDF_BYTES = 30 * 1024 * 1024;
const MAX_PDF_PAGES = 80;

function readPdfFile(filePath) {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || path.extname(filePath).toLowerCase() !== '.pdf') throw new Error('Yalnızca PDF dosyası okunabilir.');
    if (stats.size > MAX_PDF_BYTES) throw new Error('PDF 30 MB sınırını aşıyor.');
    return fs.readFileSync(filePath);
}

// Reads the text of a PDF with its position on the page. Nothing in the file is executed or rendered.
async function readPdfText(filePath, bytes = readPdfFile(filePath)) {
    const library = name => pathToFileURL(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'legacy', 'build', name)).href;
    const pdfjs = await import(library('pdf.min.mjs'));
    pdfjs.GlobalWorkerOptions.workerSrc = library('pdf.worker.min.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    try {
        const document = await task.promise;
        if (document.numPages > MAX_PDF_PAGES) throw new Error(`PDF ${MAX_PDF_PAGES} sayfadan uzun.`);
        const pages = [];
        for (let number = 1; number <= document.numPages; number += 1) {
            const content = await (await document.getPage(number)).getTextContent();
            pages.push(content.items.filter(item => typeof item.str === 'string' && item.str.trim())
                .map(item => ({ x: Math.round(item.transform[4]), y: Math.round(item.transform[5]), text: item.str.trim(), width: Math.round(item.width * 10) / 10 })));
        }
        return pages;
    } finally {
        await task.destroy();
    }
}

module.exports = { readPdfFile, readPdfText };
