// CypNest raporundan teklif: PDF okuma, tablo çözümleme, kullanılan sac, kalan parça, kesim formu ve DXF.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { JSDOM } = require('jsdom');
const { readPdfText } = require('../pdf-metin');

// A made-up report laid out like CypNest's: [x, y, text] per page.
const nestPage = (name, facts, parts, top = 218) => [
    [51, 680, name], [51, 316, 'Material: SPCC'], [154, 316, `Thickness: ${facts.mm}mm`], [286, 316, `Cut number: ${facts.sheets || 1}`], [349, 316, `Single cut time: ${facts.time}`],
    [51, 300, 'Cut length: 127,97m'], [51, 283, 'Pierce Qty: 1007'], [221, 283, 'Pierce time: 38min43s'],
    [51, 267, `Plate size: ${facts.plate}`], [313, 267, `Nested plate size: ${facts.used}`], [51, 251, `Parts:${parts.length} Types,total ${facts.total} parts`],
    [51, 234, 'ID'], [98, 234, 'Part Name'], [214, 234, 'Thumbnail'], [283, 234, 'Part Size'], [375, 234, 'Part Weight'], [468, 234, 'Part Qty'],
    ...rowsOf(parts, top), [289, 26, '1 / 2']];
const rowsOf = (parts, top) => parts.flatMap(([id, partName, size, kg, qty], index) => [[468, top - index * 55, qty], [375, top - index * 55, `${kg} Kg`], [283, top - index * 55, size.slice(0, 17)], ...(size.length > 17 ? [[283, top - index * 55 - 11, size.slice(17)]] : []), [98, top - index * 55, partName], [51, top - index * 55, String(id)]]);
const pageItems = page => page.map(([x, y, text]) => ({ x, y, text }));

function writePDF(file, pages) {
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    pages.forEach((page, i) => {
        const body = page.map(([x, y, text]) => `BT /F1 9 Tf ${x} ${y} Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    });
    let pdf = '%PDF-1.4\n'; const offsets = [];
    objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    fs.writeFileSync(file, pdf, 'latin1');
}

(async () => {
    const dom = new JSDOM(fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'http://cypnest.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [];
    w.alert = message => alerts.push(String(message));
    let accept = true; w.confirm = () => accept; w.console.warn = () => {};
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));
    const db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value));
    const set = (id, value) => { d.getElementById(id).value = String(value); };
    const file = (name, ...pages) => ({ name, pages: pages.map(pageItems) });
    const group = () => w.eval('cypnestImport.groups[0]');

    // --- A real PDF file goes through the desktop reader ---
    const first = nestPage('IS1_Result1', { mm: '5,00', time: '1h37min22s', plate: '1500,00mm*3000,00mm', used: '1436,00mm*2125,48mm', total: 53 }, [[2, 'flans-130adet', '236,00mm*236,00mm', '1,37', '53 / 130']]);
    const second = nestPage('IS1_Result2', { mm: '5,00', time: '2h27min2s', plate: '1500,00mm*3000,00mm', used: '1436,00mm*2958,09mm', total: 77 }, [[2, 'flans-130adet', '236,00mm*236,00mm', '1,37', '77 / 130']]);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cypnest-')), pdfPath = path.join(folder, 'rapor.pdf');
    writePDF(pdfPath, [first, second]);
    const read = w.parseCypnestReport(await readPdfText(pdfPath), 'rapor.pdf');
    assert.deepEqual(plain(read.map(nest => [nest.name, nest.thickness, nest.seconds, nest.plate, nest.parts.length, nest.parts[0].quantity, nest.parts[0].width])), [['IS1_Result1', 5, 5842, [1500, 3000], 1, 53, 236], ['IS1_Result2', 5, 8822, [1500, 3000], 1, 77, 236]]);
    fs.writeFileSync(path.join(folder, 'bozuk.pdf'), 'PDF değil');
    await assert.rejects(readPdfText(path.join(folder, 'bozuk.pdf')));
    fs.writeFileSync(path.join(folder, 'veri.txt'), 'x');
    await assert.rejects(readPdfText(path.join(folder, 'veri.txt')), /Yalnızca PDF/);
    fs.rmSync(folder, { recursive: true, force: true });

    // --- Table rows keep their own quantity, also on a continuation page and with wrapped sizes ---
    const long = [nestPage('IS2_Result1', { mm: '2,00', time: '29min33s', plate: '1270,00mm*1510,00mm', used: '1268,00mm*1504,97mm', total: 5 }, [[1, 'A', '680,00mm*680,00mm', '2,27', '2 / 2']]),
        [...rowsOf([[2, 'B', '40,00mm*30,00mm', '0,01', '1 / 1'], [3, 'C', '1200,00mm*1130,00mm', '0,05', '2 / 2']], 795), [289, 26, '2 / 2']]];
    const table = w.parseCypnestReport(long.map(pageItems))[0];
    assert.deepEqual(plain(table.parts.map(part => [part.name, part.width, part.height, part.kg, part.quantity])), [['A', 680, 680, 2.27, 2], ['B', 40, 30, 0.01, 1], ['C', 1200, 1130, 0.05, 2]]);
    assert.equal(w.parseCypnestDuration('26h3min27s'), 93807);
    assert.equal(w.parseCypnestDuration('38min'), 2280);
    assert.deepEqual([w.getThicknessFromName('130xadetx8mm'), w.getThicknessFromName('9-2adet-4mm'), w.getThicknessFromName('1,5 mm DKP'), w.getThicknessFromName('300mm levha'), w.getThicknessFromName('KAPAK')], [8, 4, 1.5, null, null]);
    assert.deepEqual(['1.5mmx48x48', '2mm x 100 x 50', '30mmx20x2', '30mmx20mmx2mm', '20mmx30'].map(w.getThicknessFromName), [1.5, 2, null, 2, null], 'A number before the two sides is the thickness only when it is the smallest');

    // --- Long part names are cut into two lines in the report ---
    const named = (...lines) => { const page = nestPage('AD_Result1', { mm: '4,00', time: '10min0s', plate: '1500,00mm*3000,00mm', used: '1498,00mm*2978,00mm', total: 3 }, [[1, '', '180,00mm*180,00mm', '0,79', '3 / 3']]);
        return w.parseCypnestReport([[...pageItems(page).filter(item => item.text), ...lines.map(([text, width], index) => ({ x: 98, y: 218 - index * 11, text, width }))]])[0].parts[0]; };
    const nameOf = (...lines) => { const part = named(...lines); return [part.name, part.namedThickness]; };
    assert.deepEqual(nameOf(['ORNEKPARCALI4MM', 86.2], ['DAIRE', 23.4]), ['ORNEKPARCALI4MMDAIRE', 4], 'A word cut in the middle gets no space, and its thickness is still seen');
    assert.deepEqual(nameOf(['motor sehpası 4 mm 1', 86.2], ['adet', 20]), ['motor sehpası 4 mm 1 adet', 4], 'Separate words keep their space');
    assert.deepEqual(nameOf(['KAPAK', 30], ['UZUNPARCAADI5MM', 80]), ['KAPAK UZUNPARCAADI5MM', 5], 'A short first word was a word of its own');
    assert.deepEqual(nameOf(['15X15XPARCAADETX1', 86], ['8MM', 20]), ['15X15XPARCAADETX18MM', 18], 'A number cut in two is read as one');
    assert.deepEqual(nameOf(['ORNEKPARCAADETX1', 86], ['8MMSOL', 30]), ['ORNEKPARCAADETX18MMSOL', null], 'Half of a cut number is never taken as the thickness');

    // --- Remnant: the larger straight strip, or nothing when it is scrap ---
    assert.deepEqual(plain(w.getPlannedRemnants([1500, 3000], [1436, 2125.48])), [{ en: 1500, boy: 860 }]);
    assert.deepEqual(plain(w.getPlannedRemnants([1300, 850], [700, 800])), [{ en: 590, boy: 850 }], 'A strip along the width is kept too');
    assert.deepEqual(plain(w.getPlannedRemnants([1500, 3000], [1498, 2950])), []);
    // An L-shaped leftover stays one piece; its missing corner always covers the cut parts.
    assert.deepEqual(plain(w.getPlannedRemnants([1500, 3000], [800, 2000])), [{ en: 1500, boy: 3000, kesikEn: 810, kesikBoy: 2010 }]);
    assert.deepEqual(plain(w.getPlannedRemnants([1500, 3000], [980, 146])), [{ en: 1500, boy: 3000, kesikEn: 990, kesikBoy: 160 }]);
    for (let usedWidth = 50; usedWidth <= 1500; usedWidth += 97.3) for (let usedLength = 50; usedLength <= 3000; usedLength += 161.7) {
        const pieces = w.getPlannedRemnants([1500, 3000], [usedWidth, usedLength]);
        assert.equal(w.getRemnantFitError([1500, 3000], pieces), '');
        assert(pieces.length <= 1 && pieces.reduce((sum, piece) => sum + w.getSheetArea(piece), 0) + usedWidth * usedLength <= 1500 * 3000, `${usedWidth}×${usedLength}`);
    }
    assert.match(w.getRemnantFitError([1500, 3000], [{ en: 800, boy: 2900 }, { en: 800, boy: 1000 }]), /iki kalan parça birlikte/);
    assert.equal(w.getRemnantFitError([1500, 3000], [{ en: 3000, boy: 690 }, { en: 990, boy: 800 }]), '', 'Sides may be typed in either order');
    const ell = { en: 1500, boy: 3000, kesikEn: 810, kesikBoy: 2010 };
    assert.equal(w.getRemnantFitError([1500, 3000], [ell, { en: 400, boy: 800 }]), '', 'A second piece may come out of the missing corner');
    assert.match(w.getRemnantFitError([1500, 3000], [ell, { en: 900, boy: 900 }]), /iki kalan parça birlikte/);
    assert.match(w.getRemnantFitError([1500, 3000], [{ ...ell, kesikEn: 0 }]), /eksik köşe/);
    assert.match(w.getRemnantFitError([1500, 3000], [{ ...ell, kesikBoy: 3000 }]), /eksik köşe/);

    // --- Warnings ---
    const warned = files => plain(w.buildCypnestImport(files).warnings).join('\n');
    assert.match(warned([file('a.pdf', first)]), /flans-130adet 53\/130/);
    assert.equal(warned([file('a.pdf', first), file('b.pdf', second)]), '', 'The whole job has no missing parts');
    assert.match(warned([file('a.pdf', first), file('kopya.pdf', first), file('b.pdf', second)]), /bir kez sayıldı/);
    assert.match(warned([file('a.pdf', [[10, 10, 'Fatura']]), { name: 'x.pdf', error: 'okunamadı' }]), /CypNest raporu olarak okunamadı[\s\S]*x\.pdf: okunamadı/);

    // --- Into the quote: used sheet from stock, planned remnant, order, cut and DXF ---
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri',bakiye:0,ledgerOpeningBalance:0}];
        db.stoklar=[{id:5,kodu:'STK-5MM-01',cinsi:'ST37',mm:5,en:1500,boy:3000,ebat:'1500x3000',miktar:4,kg:706.4,maliyet:40,sahibiTipi:'biz',sahibi:'Biz'}];
        db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:4,onceki:0,sonraki:4},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:706.4,onceki:0,sonraki:706.4}];`);
    w.renderCariler(); w.startNewQuote(); set('quote-customer', 10);
    w.showCypnestImport([file('a.pdf', first), file('b.pdf', second)]);
    assert.equal(group().source, 'stock:5', 'The matching sheet in stock is chosen');
    assert.equal(d.querySelector('[data-untracked]').hidden, true, 'A stock sheet records its leftover');
    const usedKg = w.roundMoney(176.6 * (2 - 860 / 3000));
    assert.match(d.querySelector('[data-result]').textContent, new RegExp(`244,4 dk kesim · 130 parça · Kullanılan ${String(usedKg).replace('.', ',')} KG · parçalar 178,1 KG · tam plaka 353,2 KG`));
    w.applyCypnestImport();
    const quote = w.saveQuote();
    assert(quote, alerts.at(-1));
    assert.deepEqual(plain(quote.quoteItems.map(line => [line.name, line.note, line.quantity, line.unit, line.unitPrice])), [['Lazer Kesim 5 mm', '130 parça', 244.4, 'dk', 120], ['ST37 5 mm', '', usedKg, 'KG', 40]]);
    assert.deepEqual(plain([quote.quoteItems[1].stockQuantity, quote.quoteItems[1].remnants]), [2, [{ en: 1500, boy: 860, quantity: 1 }]]);
    assert.deepEqual(plain(quote.quoteItems[0].parts), [{ name: 'flans-130adet', quantity: 130 }], 'The part list of the report stays with the cutting line');
    alerts.length = 0; w.saveQuote(); assert.match(alerts.at(-1), /zaten kaydedildi/);
    w.loadQuote(quote.id); alerts.length = 0; w.saveQuote(); assert.match(alerts.at(-1), /zaten kaydedildi/, 'Loading keeps the planned remnant');
    w.approveQuoteAsOrder();
    const order = db().isEmirleri[0];
    assert.equal(w.getAvailableStockQuantity(db().stoklar[0]), 2);
    w.openOrderSheetCut(order.id);
    const cutRow = d.querySelector('#sheet-cut-rows .sheet-cut-row');
    assert.deepEqual([...cutRow.querySelectorAll('label:not([hidden]) > input[type="number"]')].map(input => input.value), ['1500', '860', '1'], 'The cut form opens with the planned remnant');
    const cut = await w.commitSheetCut(w.sheetCutInput());
    assert(cut.success, cut.error);
    const remnant = db().stoklar.find(stock => stock.originCutId);
    assert.deepEqual([remnant.en, remnant.boy, remnant.miktar], [1500, 860, 1]);
    assert.deepEqual(Array.from(w.buildAccountCheckReport().findings, finding => finding.detail), []);

    // The next job can be nested on that remnant and finds it in stock.
    const onRemnant = nestPage('IS3_Result1', { mm: '5,00', time: '10min0s', plate: '860,00mm*1500,00mm', used: '850,00mm*700,00mm', total: 1 }, [[1, 'kapak', '100,00mm*100,00mm', '0,39', '1 / 1']]);
    w.startNewQuote(); set('quote-customer', 10); w.showCypnestImport([file('c.pdf', onRemnant)]);
    assert.equal(group().source, `stock:${remnant.id}`);
    w.closeModal('modal-cypnest');

    // --- Wrong thickness: asked about, and the weight follows the corrected one ---
    const wrong = nestPage('IS4_Result1', { mm: '5,00', time: '20min0s', plate: '1000,00mm*2000,00mm', used: '990,00mm*1000,00mm', total: 10 }, [[1, 'flans-10adet-8mm', '236,00mm*236,00mm', '1,00', '10 / 10']]);
    w.startNewQuote(); set('quote-customer', 10); w.showCypnestImport([file('d.pdf', wrong)]);
    assert.match(d.querySelector('.cypnest-alert').textContent, /8 mm yazıyor, rapor 5 mm/);
    w.applyCypnestImport(); assert.match(alerts.at(-1), /sac cinsini yazın/);
    const untracked = () => !d.querySelector('[data-untracked]').hidden;
    assert.equal(untracked(), true, 'A sheet that is not in stock: the leftover will not be recorded, and the window says so');
    const planned = plain(group().nests[0].remnants); w.removeCypnestRemnant(0, 0, 0); assert.equal(untracked(), false); w.addCypnestRemnant(0, 0); assert.equal(untracked(), false);
    w.updateCypnestRemnant(0, 0, 0, 'en', planned[0].en); w.updateCypnestRemnant(0, 0, 0, 'boy', planned[0].boy); assert.equal(untracked(), true);
    w.updateCypnestGroup(0, 'material', 'ST37');
    accept = false; w.applyCypnestImport();
    assert.equal(w.readQuoteItems().length, 0, 'Nothing is added until the thickness is confirmed');
    accept = true;
    w.updateCypnestGroup(0, 'realThickness', 8);
    assert.equal(w.calculateCypnestGroup(group()).partsKg, 16);
    assert.equal(w.calculateCypnestGroup(group()).fullKg, 125.6);
    w.updateCypnestGroup(0, 'billing', 'parts');
    w.applyCypnestImport();
    assert.deepEqual(plain(w.readQuoteItems().map(line => [line.name, line.quantity])), [['Lazer Kesim 8 mm', 20], ['ST37 8 mm', 16]]);

    // Customer material: only the cutting is charged. A remnant larger than the sheet is refused.
    w.startNewQuote(); set('quote-customer', 10); w.showCypnestImport([file('d.pdf', wrong)]);
    w.updateCypnestGroup(0, 'realThickness', 8); w.updateCypnestGroup(0, 'source', 'customer'); w.applyCypnestImport();
    assert.deepEqual(plain(w.readQuoteItems().map(line => [line.name, line.note])), [['Lazer Kesim 8 mm', '10 parça · malzeme müşteriden']]);
    w.showCypnestImport([file('d.pdf', wrong)]); w.updateCypnestGroup(0, 'material', 'ST37'); w.updateCypnestRemnant(0, 0, 0, 'boy', 5000); w.applyCypnestImport();
    assert.match(alerts.at(-1), /sığmıyor/);

    // Repeated sheets count every time, and names from the file cannot inject markup.
    const repeated = nestPage('IS5_Result1', { mm: '3,00', sheets: 3, time: '6min48s', plate: '1250,00mm*2500,00mm', used: '1230,00mm*2460,00mm', total: 4 }, [[1, '<img src=x>', '500,00mm*100,00mm', '1,00', '4 / 15']]);
    w.showCypnestImport([file('<b>e</b>.pdf', repeated)]);
    assert.deepEqual([w.calculateCypnestGroup(group()).minutes, w.calculateCypnestGroup(group()).pieces], [20.4, 12]);
    assert.match(d.getElementById('cypnest-warnings').textContent, /<img src=x> 12\/15/);
    assert.equal(d.querySelector('#modal-cypnest img, #modal-cypnest b'), null);

    // --- L-shaped leftover and material margin ---
    w.closeModal('modal-cypnest');
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri',bakiye:0,ledgerOpeningBalance:0},{id:11,kodu:'CAR-0011',adi:'Diğer',bakiye:0,ledgerOpeningBalance:0}];
        db.stoklar=[{id:5,kodu:'STK-5MM-01',cinsi:'ST37',mm:5,en:1500,boy:3000,ebat:'1500x3000',miktar:4,kg:706.4,maliyet:30,sahibiTipi:'biz',sahibi:'Biz'}];
        db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:4,onceki:0,sonraki:4},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:706.4,onceki:0,sonraki:706.4}];`);
    w.renderCariler();
    const corner = nestPage('IS6_Result1', { mm: '5,00', time: '1min38s', plate: '1500,00mm*3000,00mm', used: '800,00mm*2000,00mm', total: 4 }, [[1, 'plaka', '800,00mm*500,00mm', '14,38', '4 / 4']]);
    const openCorner = customer => { w.startNewQuote(); w.renderCariler(); set('quote-customer', customer); w.showCypnestImport([file('l.pdf', corner)]); };
    const price = () => d.querySelector('[data-price]').textContent, margin = value => { set('cypnest-margin', value); w.updateCypnestMargin(String(value)); };
    openCorner(10);
    assert.deepEqual([...d.querySelectorAll('.cypnest-remnant input')].map(input => input.type === 'checkbox' ? input.checked : input.value), ['1500', '3000', true, '810', '2010']);
    const cornerKg = w.roundMoney(176.6 * 810 * 2010 / 4500000);
    assert.equal(w.calculateCypnestGroup(group()).usedKg, cornerKg, 'Only the missing corner counts as used');
    w.toggleCypnestNotch(0, 0, 0, false);
    assert.match(d.querySelector('[data-result]').textContent, /plakanın tamamı olamaz/);
    // The leftover can still be cut into two rectangles by hand.
    w.updateCypnestRemnant(0, 0, 0, 'en', 690);
    assert.equal(w.calculateCypnestGroup(group()).usedKg, w.roundMoney(176.6 * (1 - 690 / 1500)));
    w.addCypnestRemnant(0, 0); w.addCypnestRemnant(0, 0);
    assert.equal(group().nests[0].remnants.length, 2);
    assert.equal(w.calculateCypnestGroup(group()).remnants.length, 1, 'An empty piece is ignored');
    openCorner(10);
    assert.match(price(), /30,00\/KG → satış ₺30,00\/KG · %0 kâr/);
    assert.equal(d.getElementById('cypnest-margin-panel').hidden, false);
    assert.equal(d.getElementById('cypnest-keep-margin').checked, true, 'The first margin becomes the default unless unticked');
    alerts.length = 0; margin(-5); w.applyCypnestImport(); assert.match(alerts.at(-1), /%0 ile %1000/);
    margin(25); assert.match(price(), /satış ₺37,50\/KG · %25 kâr/);
    w.applyCypnestImport();
    assert.equal(db().ayarlar.karlilik.malzemeKarOrani, 25);
    const cornerQuote = w.saveQuote(); assert(cornerQuote, alerts.at(-1));
    assert.deepEqual(plain([cornerQuote.quoteItems[1].quantity, cornerQuote.quoteItems[1].unitPrice]), [cornerKg, 37.5]);
    w.approveQuoteAsOrder(); w.openOrderSheetCut(db().isEmirleri[0].id);
    assert.deepEqual([...d.querySelectorAll('#sheet-cut-rows label:not([hidden]) > input')].map(input => input.type === 'checkbox' ? input.checked : input.value), ['1500', '3000', '1', true, '810', '2010'], 'The cut form opens with the L');
    const cornerCut = await w.commitSheetCut(w.sheetCutInput()); assert(cornerCut.success, cornerCut.error);
    const ellStock = db().stoklar.filter(stock => stock.originCutId);
    assert.deepEqual(plain(ellStock.map(stock => [stock.en, stock.boy, stock.kesikEn, stock.kesikBoy, stock.miktar])), [[1500, 3000, 810, 2010, 1]]);
    assert.deepEqual(Array.from(w.buildAccountCheckReport().findings, finding => finding.detail), []);

    // A job nested on the L: never chosen by itself, weighed as an L, and its leftover is typed by hand.
    openCorner(10); assert.equal(group().source, 'stock:5');
    assert.match(d.getElementById('cypnest-groups').textContent, /L şeklinde kalan sac da var/, 'The report prints an L as a whole sheet, so the note also shows next to a chosen whole sheet');
    const owner = db().stoklar[0].sahibiTipi; assert.match(d.getElementById('cypnest-total').textContent, /KG malzeme/);
    db().stoklar[0].sahibiTipi = 'musteri'; w.renderCypnestImport();
    assert.doesNotMatch(d.getElementById('cypnest-total').textContent, /KG malzeme/); assert.doesNotMatch(d.getElementById('cypnest-groups').textContent, /Müşteriye yazılacak/);
    db().stoklar[0].sahibiTipi = owner;
    const whole = db().stoklar[0].miktar; db().stoklar[0].miktar = 0; openCorner(10);
    assert.equal(group().source, 'typed'); assert.match(d.getElementById('cypnest-groups').textContent, /L şeklinde kalan sac da var/);
    w.updateCypnestGroup(0, 'source', `stock:${ellStock[0].id}`);
    assert.deepEqual(plain([group().nests[0].remnants, w.calculateCypnestGroup(group()).usedKg]), [[], ellStock[0].kg]);
    w.addCypnestRemnant(0, 0); w.updateCypnestRemnant(0, 0, 0, 'en', 1500); w.updateCypnestRemnant(0, 0, 0, 'boy', 1200);
    assert.match(d.querySelector('[data-result]').textContent, /sığmıyor/);
    w.updateCypnestRemnant(0, 0, 0, 'boy', 900); assert.equal(w.calculateCypnestGroup(group()).error, '');
    assert(Math.abs(w.calculateCypnestGroup(group()).usedKg - ellStock[0].kg * (1 - 1500 * 900 / (4500000 - 810 * 2010))) < 0.01);
    w.updateCypnestGroup(0, 'source', 'typed'); assert.equal(group().nests[0].remnants[0].kesikEn, 810, 'A whole sheet gets its suggestion back');
    // The report may list the sides the other way round: the corner is turned with the sheet.
    group().plate = [3000, 1500]; w.updateCypnestGroup(0, 'source', `stock:${ellStock[0].id}`); group().nests[0].remnants = [{ en: 900, boy: 1500 }];
    assert.equal(w.calculateCypnestGroup(group()).error, ''); group().nests[0].remnants = [{ en: 1200, boy: 1500 }]; assert.match(w.calculateCypnestGroup(group()).error, /sığmıyor/);
    db().stoklar[0].miktar = whole;

    // The saved margin is offered next time; a one-off margin changes neither the default nor other customers.
    openCorner(11);
    assert.match(price(), /₺37,50\/KG · %25 kâr/);
    assert.equal(d.getElementById('cypnest-keep-margin').checked, false);
    margin(50); w.applyCypnestImport();
    assert.equal(w.readQuoteItems()[1].unitPrice, 45);
    assert.equal(db().ayarlar.karlilik.malzemeKarOrani, 25);
    set('quote-customer', 10); d.getElementById('quote-customer').dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal(w.readQuoteItems()[1].unitPrice, 45, 'A typed margin is not replaced when the customer changes');
    // The last price given to a customer still wins until a margin is typed; emptying the field returns to it.
    db().ayarlar.karlilik.malzemeKarOrani = 60; openCorner(10);
    assert.match(price(), /₺37,50\/KG · müşterinin son fiyatı \(TEK-/);
    margin(40); assert.match(price(), /₺42,00\/KG · %40 kâr/);
    margin(''); assert.match(price(), /müşterinin son fiyatı/);
    w.updateCypnestGroup(0, 'source', 'customer'); assert.equal(d.getElementById('cypnest-margin-panel').hidden, true);
    w.closeModal('modal-cypnest');

    // --- The PDFs stay with the quote and its order ---
    const kept = [], openedReports = [], toasts = []; let reply = { success: true, failed: [] };
    w.eval('showToast = config => window.__toast(config)'); w.__toast = config => toasts.push(config);
    w.electronAPI = { storeCypnestReports: async names => { kept.push([...names]); return reply; }, openCypnestReport: async name => { openedReports.push(name); return { success: false, error: 'Bu PDF bu bilgisayarda yok.' }; } };
    const reportA = `İŞ "A"-${'a'.repeat(12)}.pdf`.replace(/"/g, "'"), reportB = `IS2-${'b'.repeat(12)}.pdf`, settle = () => new Promise(resolve => setTimeout(resolve, 5));
    const importReports = () => { w.setQuoteItems(d.getElementById('quote-item-lines'), []); set('quote-customer', 10);
        w.showCypnestImport([{ ...file('a.pdf', nestPage('SAK_Result1', { mm: '5,00', time: '10min0s', plate: '1500,00mm*3000,00mm', used: '1500,00mm*3000,00mm', total: 3 }, [[1, 'ORNEK <PARCA>', '100,00mm*100,00mm', '0,39', '3 / 3']])), report: reportA },
            { ...file('b.pdf', nestPage('SAK_Result2', { mm: '5,00', time: '20min0s', plate: '1500,00mm*3000,00mm', used: '1500,00mm*3000,00mm', total: 2 }, [[1, 'KAPAK', '100,00mm*100,00mm', '0,39', '2 / 2']])), report: reportB }]);
        w.updateCypnestGroup(0, 'source', 'typed'); w.updateCypnestGroup(0, 'material', 'ST37'); w.applyCypnestImport();
        d.querySelectorAll('#quote-item-lines [data-field="unitPrice"]').forEach(input => { input.value = '20'; }); w.calculateQuote(); };
    importReports(); await settle();
    assert.deepEqual(kept, [], 'Nothing is copied before the quote is saved');
    assert.deepEqual(plain(w.readQuoteItems().map(item => item.reports)), [[reportA, reportB], [reportA, reportB]], 'Deleting one of the lines does not lose the PDF');
    reply = { success: false, failed: [{ name: reportB, error: 'Disk dolu' }] };
    const keptQuote = w.saveQuote(); await settle();
    assert.deepEqual(kept, [[reportA, reportB]]); assert.match(toasts.at(-1).message, /1 PDF kopyalanamadı: Disk dolu/);
    reply = { success: true, failed: [] }; w.saveQuote(); await settle(); assert.deepEqual(kept.at(-1), [reportB], 'Only the missing PDF is tried again');
    w.saveQuote(); await settle(); assert.equal(kept.length, 2);
    const look = selector => { const section = d.querySelector(`${selector} .cypnest-record`); return [[...section.querySelectorAll('.cypnest-record-files button')].map(button => button.textContent.trim()), [...section.querySelectorAll('tr')].map(row => row.textContent)]; };
    const shown = [["İŞ 'A'", 'IS2'], ['ORNEK <PARCA>3 adet', 'KAPAK2 adet']];
    w.showQuoteDetail(keptQuote.id); assert.deepEqual(look('#modal-quote-detail'), shown);
    d.querySelector('#modal-quote-detail .cypnest-record-files button').click(); await settle();
    assert.deepEqual(openedReports, [reportA]); assert.match(alerts.at(-1), /PDF açılamadı: Bu PDF bu bilgisayarda yok/);
    w.loadQuote(keptQuote.id); assert.deepEqual(plain(w.readQuoteItems()[0].reports), [reportA, reportB], 'Editing a saved quote keeps its PDFs');
    w.approveSavedQuoteAsOrder(keptQuote.id); const keptOrder = db().isEmirleri.at(-1); assert.equal(keptOrder.quoteId, keptQuote.id);
    w.openOrderHistory(keptOrder.id); assert.deepEqual(look('#history-cypnest'), shown);
    db().isEmirleri.push({ id: 987654, orderNo: 'IS-ESKI', durum: 'Beklemede', islemTipi: 'lazer', total: 1 }); w.openOrderHistory(987654); assert.equal(d.getElementById('history-cypnest').innerHTML, '', 'An older order shows no leftovers of the previous one');
    db().isEmirleri.pop();
    assert.deepEqual(plain(w.normalizeItemReports(['../x-aaaaaaaaaaaa.pdf', 'x.pdf', 5, reportB, reportB])), [reportB]);
    delete w.electronAPI;

    // --- DXF: one closed outline in millimetres ---
    const dxf = w.buildSheetDXF({ en: 1500, boy: 860 }).split('\r\n');
    const values = code => dxf.flatMap((line, index) => index % 2 === 0 && line === String(code) ? [dxf[index + 1]] : []);
    assert.equal(values(0).filter(entity => entity === 'VERTEX').length, 4);
    assert.deepEqual([Math.max(...values(10).map(Number)), Math.max(...values(20).map(Number)), dxf.at(-2)], [1500, 860, 'EOF'], 'Width along X, length along Y');
    assert.throws(() => w.buildSheetDXF({ en: 0, boy: 100 }), /ölçüsü gerekli/);
    assert.throws(() => w.buildSheetDXF({ en: 100, boy: 100, kesikEn: 100, kesikBoy: 50 }), /Eksik köşe/);
    assert.equal(w.getSheetDXFName({ kodu: 'STK-5MM-01', originCutId: 1, partNo: 2, cinsi: 'Çelik / özel', mm: 5, en: 1500, boy: 860 }), 'STK-5MM-01_Parca2_Celik-ozel_5mm_1500x860.dxf');

    dom.window.close();
    console.log('CypNest: PDF text, part table, durations, straight and L-shaped remnants, warnings, stock match, billing, material margin, thickness correction, kept PDFs, planned cut, account check and DXF passed.');
})().catch(error => { console.error(error); process.exit(1); });
