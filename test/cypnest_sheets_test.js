// Stoktaki sacların CypNest sac listesine aktarılması: gruplama, seçim, yön, DXF klasörü, Excel dosyasının yapısı.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { JSDOM } = require('jsdom');

// Reads a stored ZIP through its central directory, checking every checksum on the way.
function readZip(bytes, crc32) {
    const b = Buffer.from(bytes), files = {}; const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); let at = b.readUInt32LE(end + 16);
    for (let left = b.readUInt16LE(end + 10); left--;) {
        assert.equal(b.readUInt32LE(at), 0x02014b50); assert.equal(b.readUInt16LE(at + 10), 0);
        const size = b.readUInt32LE(at + 24), nameLength = b.readUInt16LE(at + 28), local = b.readUInt32LE(at + 42), name = b.toString('utf8', at + 46, at + 46 + nameLength);
        assert.equal(b.readUInt32LE(local), 0x04034b50); const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28), data = b.subarray(start, start + size);
        assert.equal(b.readUInt32LE(at + 16), crc32(data), name); files[name] = data.toString('utf8'); at += 46 + nameLength;
    }
    assert.equal(at, end); return files;
}
function readRows(files, window) {
    const parse = xml => { const doc = new window.DOMParser().parseFromString(xml, 'application/xml'); assert.equal(doc.querySelector('parsererror'), null); return doc; };
    Object.values(files).forEach(parse);
    const strings = [...parse(files['xl/sharedStrings.xml']).querySelectorAll('si')].map(si => si.textContent);
    return [...parse(files['xl/worksheets/sheet1.xml']).querySelectorAll('row')].map(row => [...row.querySelectorAll('c')].map(cell => cell.getAttribute('t') === 's' ? strings[Number(cell.textContent)] : Number(cell.textContent)));
}

(async () => {
    const dom = new JSDOM(fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'http://saclar.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [], saved = [];
    w.alert = message => alerts.push(String(message)); w.confirm = () => true; w.console.warn = () => {};
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));
    w.downloadTextFile = (name, content, type) => saved.push({ name, content, type });
    const db = () => w.eval('db');

    console.log('CRC-32 matches the standard check value'); const crc32 = data => w.getCRC32(data);
    assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
    w.openCypnestSheetExport(); assert.match(alerts.at(-1), /Aktarılacak sac yok/);

    const sheet = (id, extra) => ({ id, kodu: `STK-${id}`, cinsi: 'ST37', mm: 5, en: 1500, boy: 3000, ebat: '1500x3000', miktar: 4, kg: 700, maliyet: 30, sahibi: 'Biz', sahibiTipi: 'biz', tarih: '01.12.2026', ...extra });
    db().stoklar = [sheet(1), sheet(2, { originCutId: 9, partNo: 1, boy: 860, ebat: '1500x860', miktar: 1 }), sheet(3, { cinsi: 'Çelik & <özel>', mm: 1.5, miktar: 2 }),
        sheet(4, { sahibiTipi: 'musteri', sahibi: 'Örnek Ltd.', cariId: 7, miktar: 3 }), sheet(5, { miktar: 0 }), sheet(6, { en: 0, boy: 0, ebat: '-' }), sheet(7, { isPasif: true }), sheet(8, { cutVoided: true })];

    console.log('Groups, default choice and reserved sheets');
    db().isEmirleri = [{ id: 90, orderNo: 'IS-90', durum: 'Onaylandı', stokId: 1, stokMiktar: 1, stockLines: [{ stokId: 1, miktar: 1, kg: 0 }] }];
    const free = w.getAvailableStockQuantity(db().stoklar[0], 'miktar');
    w.openCypnestSheetExport(); const select = d.getElementById('cypnest-sheet-group');
    assert.deepEqual([...select.options].map(option => option.textContent), ['1,5 mm Çelik & <özel> — 1 kayıt', '5 mm ST37 — 3 kayıt']);
    select.value = [...select.options][1].value; w.renderCypnestSheetExport();
    const boxes = [...d.querySelectorAll('#cypnest-sheet-rows [data-sheet-id]')]; assert.deepEqual(boxes.map(box => [box.dataset.sheetId, box.checked]), [['1', true], ['4', false], ['2', true]]);
    assert.equal(d.getElementById('cypnest-sheet-total').textContent, `2 satır · ${free + 1} sac`);

    console.log('One DXF per stock row, with the quantity in its name');
    await w.saveCypnestPlateFolder(); assert.match(alerts.at(-1), /masaüstü uygulamasında/);
    const sent = [], toasts = []; let reply = { success: true, path: 'C:\\Belgeler\\CypNest\\5mm' };
    w.electronAPI = { saveCypnestPlates: async payload => { sent.push(payload); return reply; } };
    w.eval('showToast = config => window.__toast(config)'); w.__toast = config => toasts.push(config);
    const plate = file => { const pairs = file.content.split('\r\n'), at = pairs.indexOf('$EXTMAX'); return [file.name, Number(pairs[at + 2]), Number(pairs[at + 4])]; };
    await w.saveCypnestPlateFolder(); assert.equal(sent[0].title, '5mm_ST37');
    assert.deepEqual([...sent[0].files].map(plate), [[`STK-1_${free}adet_ST37_5mm_1500x3000.dxf`, 1500, 3000], ['STK-2_Parca1_1adet_ST37_5mm_1500x860.dxf', 1500, 860]]);
    assert.match(toasts.at(-1).message, /Import Remnant File/); assert.equal(d.getElementById('modal-cypnest-sheets').classList.contains('active'), false);
    const odd = extra => ({ stock: sheet(1, extra), available: 2 }), names = [...w.getCypnestPlateFiles([odd({}), odd({}), odd({ kodu: '..\\Çelik/ş' }), odd({ kodu: '' })])].map(file => file.name);
    assert.deepEqual(names, ['STK-1_2adet_ST37_5mm_1500x3000.dxf', 'STK-1_2adet_ST37_5mm_1500x3000_2.dxf', 'Celik-s_2adet_ST37_5mm_1500x3000.dxf', '2adet_ST37_5mm_1500x3000.dxf']);
    w.openCypnestSheetExport(); reply = { success: false, error: 'Disk dolu' }; await w.saveCypnestPlateFolder(); assert.match(alerts.at(-1), /Disk dolu/);
    assert.equal(d.getElementById('modal-cypnest-sheets').classList.contains('active'), true); assert.equal(d.getElementById('cypnest-sheet-save').disabled, false);

    console.log('The Excel file holds what CypNest expects');
    w.downloadCypnestSheetList(); const { name, content } = saved.at(-1); assert.match(name, /^CypNest-Sac-Listesi_5mm_ST37_\d{4}-\d\d-\d\d\.xlsx$/);
    const files = readZip(content, crc32); assert.match(files['xl/workbook.xml'], /<sheet name="ImportSheet"/);
    assert.deepEqual(readRows(files, w), [['PlateName', 'X', 'Y', 'Gap', 'Amount'], ['STK-1 5mm ST37', 1500, 3000, 1, free], ['STK-2-P1 5mm ST37 KALAN', 1500, 860, 1, 1]]);
    assert.equal(db().ayarlar.cypnestKenarBoslugu, undefined);

    console.log('Margin is checked and remembered; special characters stay valid');
    w.openCypnestSheetExport(); assert.equal(select.value.startsWith('5|'), true, 'The last choice is kept');
    const count = saved.length, margin = d.getElementById('cypnest-sheet-margin');
    for (const wrong of ['', '-1', 'abc', '101']) { margin.value = wrong; w.downloadCypnestSheetList(); assert.match(alerts.at(-1), /Kenar boşluğu/); }
    d.querySelectorAll('#cypnest-sheet-rows input').forEach(box => { box.checked = false; }); w.downloadCypnestSheetList(); assert.match(alerts.at(-1), /en az bir sac/); alerts.length = 0; await w.saveCypnestPlateFolder(); assert.match(alerts.at(-1), /en az bir sac/); assert.equal(saved.length, count);
    select.value = [...select.options][0].value; w.renderCypnestSheetExport(); margin.value = '2,5'; w.downloadCypnestSheetList();
    assert.deepEqual(readRows(readZip(saved.at(-1).content, crc32), w)[1], ['STK-3 1.5mm Celik & <ozel>', 1500, 3000, 2.5, 2]);
    assert.equal(w.validateAndNormalizeDB(JSON.stringify(db())).ayarlar.cypnestKenarBoslugu, 2.5); w.openCypnestSheetExport(); assert.equal(margin.value, '2.5');

    console.log('An L-shaped sheet keeps its shape in the DXF and never enters the Excel list');
    db().stoklar = [sheet(1), sheet(2, { originCutId: 9, partNo: 1, miktar: 1, kesikEn: 1000, kesikBoy: 1500 })]; db().isEmirleri = [];
    w.openCypnestSheetExport(); assert.match(d.getElementById('cypnest-sheet-rows').textContent, /L şeklinde, eksik köşe 1000 × 1500/);
    reply = { success: true, path: 'x' }; await w.saveCypnestPlateFolder(); const drawn = sent.at(-1).files[1]; assert.equal(drawn.name, 'STK-2_Parca1_1adet_ST37_5mm_1500x3000-L.dxf');
    const pairs = drawn.content.split('\r\n'), corners = []; for (let i = 0; i < pairs.length - 1; i += 2) if (pairs[i].trim() === '0' && pairs[i + 1] === 'VERTEX') corners.push([Number(pairs[i + 5]), Number(pairs[i + 7])]);
    assert.deepEqual(corners, [[0, 0], [500, 0], [500, 1500], [1500, 1500], [1500, 3000], [0, 3000]]);
    w.openCypnestSheetExport(); w.downloadCypnestSheetList(); assert.equal(readRows(readZip(saved.at(-1).content, crc32), w).length, 2); assert.match(toasts.at(-1).message, /L şeklindeki 1 sac listeye yazılmadı/);
    w.openCypnestSheetExport(); d.querySelector('#cypnest-sheet-rows [data-sheet-id="1"]').checked = false; const before = saved.length; w.downloadCypnestSheetList(); assert.match(alerts.at(-1), /DXF klasörünü kullanın/); assert.equal(saved.length, before);

    console.log('CypNest sac listesi testi geçti.'); w.close();
})().catch(error => { console.error(error); process.exit(1); });
