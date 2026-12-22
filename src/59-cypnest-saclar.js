// AK LAZER ERP — Stoktaki sacları CypNest'in sac listesine aktarma: DXF klasörü, Excel dosyası ve aktarma penceresi.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// --- Minimal .xlsx writer: an uncompressed ZIP with one worksheet, laid out like CypNest's own sample file ---
function getCRC32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function encodeUTF8(text) {
    return Uint8Array.from(unescape(encodeURIComponent(text)), char => char.charCodeAt(0));
}

function buildStoredZip(entries) {
    const number = (value, size) => Array.from({ length: size }, (_, index) => (value >>> (index * 8)) & 0xff);
    const chunks = [], directory = [];
    let offset = 0;
    entries.forEach(([name, text]) => {
        const path = encodeUTF8(name), data = encodeUTF8(text);
        // version, flags, method (0 = stored), time, date (1 January 2026), checksum, sizes, name length, extra length
        const shared = [...number(20, 2), ...number(0, 2), ...number(0, 2), ...number(0, 2), ...number(0x5c21, 2),
            ...number(getCRC32(data), 4), ...number(data.length, 4), ...number(data.length, 4), ...number(path.length, 2), ...number(0, 2)];
        const header = [...number(0x04034b50, 4), ...shared, ...path];
        directory.push(...number(0x02014b50, 4), ...number(20, 2), ...shared, ...number(0, 2), ...number(0, 2), ...number(0, 2), ...number(0, 4), ...number(offset, 4), ...path);
        chunks.push(header, data);
        offset += header.length + data.length;
    });
    chunks.push(directory, [...number(0x06054b50, 4), ...number(0, 4), ...number(entries.length, 2), ...number(entries.length, 2), ...number(directory.length, 4), ...number(offset, 4), ...number(0, 2)]);
    const zip = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let position = 0;
    chunks.forEach(chunk => { zip.set(chunk, position); position += chunk.length; });
    return zip;
}

function buildSheetListXLSX(rows) {
    const strings = [], xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const cell = (value, column, row) => {
        const ref = `${String.fromCharCode(65 + column)}${row + 1}`;
        if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
        if (!strings.includes(value)) strings.push(value);
        return `<c r="${ref}" t="s"><v>${strings.indexOf(value)}</v></c>`;
    };
    const sheetData = rows.map((row, index) => `<row r="${index + 1}">${row.map((value, column) => cell(value, column, index)).join('')}</row>`).join('');
    return buildStoredZip([
        ['[Content_Types].xml', `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`],
        ['_rels/.rels', `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
        // CypNest only accepts a worksheet named ImportSheet (or Sheet1).
        ['xl/workbook.xml', `${xml}<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="ImportSheet" sheetId="1" r:id="rId1"/></sheets></workbook>`],
        ['xl/_rels/workbook.xml.rels', `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${office}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${office}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
        ['xl/worksheets/sheet1.xml', `${xml}<worksheet xmlns="${main}"><dimension ref="A1:${String.fromCharCode(64 + rows[0].length)}${rows.length}"/><cols><col min="1" max="1" width="38" customWidth="1"/></cols><sheetData>${sheetData}</sheetData></worksheet>`],
        ['xl/styles.xml', `${xml}<styleSheet xmlns="${main}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`],
        ['xl/sharedStrings.xml', `${xml}<sst xmlns="${main}" uniqueCount="${strings.length}">${strings.map(text => `<si><t>${escapeHTML(text)}</t></si>`).join('')}</sst>`]
    ]);
}

// --- Which sheets go into the list ---
const CYPNEST_DEFAULT_MARGIN_MM = 1;

// CypNest's list has no thickness or material column, so one file holds one thickness and material only.
function getCypnestSheetGroups() {
    const groups = new Map();
    getDBArray('stoklar').forEach(stock => {
        if (stock.isPasif || stock.cutVoided || !isDimensionedSheet(stock)) return;
        const available = Math.floor(getAvailableStockQuantity(stock, 'miktar'));
        if (available < 1) return;
        const key = `${Number(stock.mm)}|${normalizeSearchText(stock.cinsi)}`;
        if (!groups.has(key)) groups.set(key, { key, mm: Number(stock.mm), material: plainText(stock.cinsi) || 'Sac', sheets: [] });
        groups.get(key).sheets.push({ stock, available });
    });
    groups.forEach(group => group.sheets.sort((a, b) => (a.stock.originCutId ? 1 : 0) - (b.stock.originCutId ? 1 : 0) || getSheetArea(b.stock) - getSheetArea(a.stock)));
    return [...groups.values()].sort((a, b) => a.mm - b.mm || a.material.localeCompare(b.material, 'tr'));
}

// The stock code comes first, so the sheet can be recognised in CypNest and found again in the stock list.
function getCypnestSheetName(stock) {
    return toPlainLetters([`${plainText(stock.kodu) || 'STOK'}${stock.originCutId && stock.partNo ? `-P${stock.partNo}` : ''}`, `${Number(stock.mm)}mm`, plainText(stock.cinsi), stock.originCutId ? 'KALAN' : '', isNotchedSheet(stock) ? 'L' : '']
        .filter(Boolean).join(' ')).slice(0, 60);
}

// One drawing per stock row. A DXF cannot carry a quantity, so it is written in the file name, right after the stock code.
function getCypnestPlateFiles(sheets) {
    const names = new Set();
    return sheets.map(({ stock, available }) => {
        const parts = [stock.kodu, stock.originCutId && stock.partNo ? `Parca${stock.partNo}` : '', `${available}adet`, stock.cinsi, `${stock.mm}mm`, getSheetFileSize(stock)];
        const base = parts.map(part => toPlainFileText(part).slice(0, 40)).filter(Boolean).join('_').replace(/^[^A-Za-z0-9]+/, '');
        let name = base;
        for (let copy = 2; names.has(name.toLowerCase()); copy++) name = `${base}_${copy}`;
        names.add(name.toLowerCase());
        return { name: `${name}.dxf`, content: buildSheetDXF(stock) };
    });
}

// X is the sheet's width and Y its length, the way the user's own CypNest reports are laid out (1500 × 3000).
function getCypnestSheetRows(sheets, margin) {
    return [['PlateName', 'X', 'Y', 'Gap', 'Amount'],
        ...sheets.map(({ stock, available }) => [getCypnestSheetName(stock), Number(stock.en), Number(stock.boy), margin, available])];
}

window.openCypnestSheetExport = function() {
    const groups = getCypnestSheetGroups();
    if (!groups.length) return alert('Aktarılacak sac yok. Stokta ölçüsü girilmiş ve kullanılabilir adedi olan sac bulunmalı.');
    const select = document.getElementById('cypnest-sheet-group'), previous = select.value;
    select.innerHTML = groups.map(group => `<option value="${escapeHTML(group.key)}">${escapeHTML(formatSheetSide(group.mm))} mm ${escapeHTML(group.material)} — ${group.sheets.length} kayıt</option>`).join('');
    if (groups.some(group => group.key === previous)) select.value = previous;
    const saved = Number(db.ayarlar?.cypnestKenarBoslugu);
    document.getElementById('cypnest-sheet-margin').value = db.ayarlar?.cypnestKenarBoslugu !== undefined && saved >= 0 ? saved : CYPNEST_DEFAULT_MARGIN_MM;
    renderCypnestSheetExport();
    openModal('modal-cypnest-sheets');
};

window.renderCypnestSheetExport = function() {
    const group = getCypnestSheetGroups().find(item => item.key === document.getElementById('cypnest-sheet-group').value);
    document.getElementById('cypnest-sheet-rows').innerHTML = (group?.sheets || []).map(({ stock, available }) => {
        const reserved = getReservedStockQuantity(stock.id, 'miktar'), owned = stock.sahibiTipi !== 'musteri';
        return `<tr><td><input type="checkbox" data-sheet-id="${escapeHTML(stock.id)}" aria-label="${escapeHTML(getCypnestSheetName(stock))} aktarılsın"${owned ? ' checked' : ''} onchange="updateCypnestSheetTotal()"></td>
            <td><strong>${escapeHTML(getCypnestSheetName(stock))}</strong>${owned ? '' : `<small>Müşteri malı: ${escapeHTML(stock.sahibi || '-')}</small>`}</td>
            <td>${escapeHTML(formatSheetSide(stock.en))} × ${escapeHTML(formatSheetSide(stock.boy))}${isNotchedSheet(stock) ? `<small>L şeklinde, eksik köşe ${escapeHTML(formatSheetSide(stock.kesikEn))} × ${escapeHTML(formatSheetSide(stock.kesikBoy))}</small>` : ''}</td>
            <td>${available}${reserved > 0 ? `<small>${escapeHTML(formatPrintQuantity(reserved))} adet iş emirlerine ayrılmış</small>` : ''}</td></tr>`;
    }).join('');
    updateCypnestSheetTotal();
};

function getSelectedCypnestSheets() {
    const ids = new Set([...document.querySelectorAll('#cypnest-sheet-rows [data-sheet-id]:checked')].map(input => input.dataset.sheetId));
    const group = getCypnestSheetGroups().find(item => item.key === document.getElementById('cypnest-sheet-group').value);
    return { group, sheets: (group?.sheets || []).filter(({ stock }) => ids.has(String(stock.id))) };
}

window.updateCypnestSheetTotal = function() {
    const { sheets } = getSelectedCypnestSheets();
    document.getElementById('cypnest-sheet-total').textContent = `${sheets.length} satır · ${sheets.reduce((sum, sheet) => sum + sheet.available, 0)} sac`;
};

// The usual way: CypNest reads DXF sheets by itself, while its Excel import needs Microsoft Excel on the computer.
window.saveCypnestPlateFolder = async function() {
    const { group, sheets } = getSelectedCypnestSheets();
    if (!sheets.length) return alert('Aktarılacak en az bir sac seçin.');
    if (!window.electronAPI?.saveCypnestPlates) return alert('DXF klasörü yalnızca masaüstü uygulamasında oluşturulabilir.');
    const button = document.getElementById('cypnest-sheet-save');
    button.disabled = true;
    try {
        const title = [`${group.mm}mm`, group.material].map(toPlainFileText).filter(Boolean).join('_');
        const response = await window.electronAPI.saveCypnestPlates({ title, files: getCypnestPlateFiles(sheets) });
        if (!response?.success) return alert(`DXF klasörü oluşturulamadı: ${response?.error || 'Bilinmeyen hata'}`);
        closeModal('modal-cypnest-sheets');
        showToast({
            type: 'success', title: `${sheets.length} DXF hazır`, duration: 20000,
            message: `CypNest'te mavi + okundan Plates Manage > Import Remnant File ile bu dosyaları seçin. Klasör: ${response.path}`,
            actions: [{ label: 'Klasör yolunu kopyala', onClick: () => copyCypnestFolderPath(response.path) }]
        });
    } catch (error) {
        alert(`DXF klasörü oluşturulamadı: ${error.message}`);
    } finally {
        button.disabled = false;
    }
};

async function copyCypnestFolderPath(folder) {
    try {
        await navigator.clipboard.writeText(folder);
        showToast({ type: 'success', title: 'Klasör yolu kopyalandı', message: "CypNest'in dosya penceresinde Dosya adı kutusuna yapıştırıp Enter'a basın." });
    } catch {
        alert(`Yol kopyalanamadı. Klasör: ${folder}`);
    }
}

window.downloadCypnestSheetList = function() {
    const { group, sheets: selected } = getSelectedCypnestSheets();
    if (!selected.length) return alert('Aktarılacak en az bir sac seçin.');
    // The Excel list only has X and Y, so an L-shaped sheet would arrive as a whole one.
    const sheets = selected.filter(({ stock }) => !isNotchedSheet(stock)), skipped = selected.length - sheets.length;
    if (!sheets.length) return alert('L şeklindeki sac Excel listesine yazılamaz. DXF klasörünü kullanın.');
    const typed = plainText(document.getElementById('cypnest-sheet-margin').value), margin = typed ? parseTRAmount(typed) : NaN;
    if (!Number.isFinite(margin) || margin < 0 || margin > 100) return alert('Kenar boşluğu 0 ile 100 mm arasında olmalıdır.');
    const tooSmall = sheets.find(({ stock }) => Math.min(Number(stock.en), Number(stock.boy)) <= margin * 2);
    if (tooSmall) return alert(`${getCypnestSheetName(tooSmall.stock)} bu kenar boşluğu için çok küçük.`);
    const name = `CypNest-Sac-Listesi_${toPlainFileText(`${group.mm}mm`)}_${toPlainFileText(group.material)}_${toDateInputValue(new Date())}.xlsx`;
    downloadTextFile(name, buildSheetListXLSX(getCypnestSheetRows(sheets, margin)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    if (Number(db.ayarlar.cypnestKenarBoslugu ?? CYPNEST_DEFAULT_MARGIN_MM) !== margin) {
        db.ayarlar.cypnestKenarBoslugu = margin;
        saveDB(true);
    }
    closeModal('modal-cypnest-sheets');
    showToast({ type: skipped ? 'warning' : 'success', title: 'Sac listesi hazır', message: `CypNest'te Plates Manage > Add okundan "Import from Excel" ile ${name} dosyasını seçin.${skipped ? ` L şeklindeki ${skipped} sac listeye yazılmadı; onlar için DXF klasörünü kullanın.` : ''}` });
};
