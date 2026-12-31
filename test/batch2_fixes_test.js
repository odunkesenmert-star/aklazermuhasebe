// 1.5.31 ikinci parti: hatırlatma IBAN'ı, faturasız tahsilatlar, numara boşluğu, personel, Türkçe tutar, arama, malzeme adı.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://batch2-fixes.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document;
    const alerts = [];
    w.alert = message => alerts.push(String(message));
    w.confirm = () => true;
    w.console.warn = () => {};
    const script = d.createElement('script');
    script.textContent = fs.readFileSync('app.js', 'utf8');
    d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));

    const db = () => w.eval('db');
    const set = (id, value) => { const element = d.getElementById(id); element.value = String(value); return element; };
    const now = new Date(2026, 11, 21, 12);

    // --- Reminder uses the bank details from Ayarlar ---
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:1,kodu:'CAR-0001',adi:'Yapı Metal',bakiye:600,ledgerOpeningBalance:0}];
        db.faturalar=[{id:10,tur:'kesilen',cariId:1,firma:'Yapı Metal',faturaNo:'FTR-2026-0010',tutar:600,tarih:'01.12.2026',vadeTarihi:'10.12.2026',paymentTrackingVersion:1}];
        db.ayarlar.belge={bankaAdi:'Örnek Bankası',hesapSahibi:'AK LAZER LTD',iban:'TR00 0000 0000 0000 0000 0000 99'};`);
    const sent = [];
    w.electronAPI = { sharePDFWhatsApp: async payload => { sent.push(payload); return { success: true, phoneMatched: true }; } };
    const remind = async () => { w.openDebtReminder(1); d.getElementById('btn-print-preview-whatsapp').click(); await new Promise(resolve => setTimeout(resolve, 20)); return sent.at(-1).html; };
    let statement = await remind();
    assert(statement.includes('Örnek Bankası') && statement.includes('TR00 0000 0000 0000 0000 0000 99'), 'The statement carries the bank details');
    assert(!statement.includes('TR04 0001'), 'No hard-coded IBAN');
    w.eval(`db.ayarlar.belge.iban=''`);
    statement = await remind();
    assert(!statement.includes('IBAN'), 'Without an IBAN no bank block is written');
    delete w.electronAPI; d.getElementById('print-preview-overlay')?.closePreview?.();

    // --- Unlinked collections (cheques, collections without an invoice) pay invoices ---
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:1,kodu:'CAR-0001',adi:'Çekle Ödeyen',bakiye:0,ledgerOpeningBalance:0},{id:2,kodu:'CAR-0002',adi:'Kısmi',bakiye:4000,ledgerOpeningBalance:0},{id:3,kodu:'CAR-0003',adi:'Faturasız İş',bakiye:500,ledgerOpeningBalance:0}];
        db.faturalar=[
            {id:10,tur:'kesilen',cariId:1,firma:'Çekle Ödeyen',faturaNo:'F-10',tutar:10000,tarih:'01.11.2026',vadeTarihi:'01.12.2026',paymentTrackingVersion:1},
            {id:20,tur:'kesilen',cariId:2,firma:'Kısmi',faturaNo:'F-20',tutar:5000,tarih:'01.10.2026',vadeTarihi:'01.11.2026',paymentTrackingVersion:1},
            {id:21,tur:'kesilen',cariId:2,firma:'Kısmi',faturaNo:'F-21',tutar:5000,tarih:'01.11.2026',vadeTarihi:'01.12.2026',paymentTrackingVersion:1},
            {id:30,tur:'kesilen',cariId:3,firma:'Faturasız İş',faturaNo:'F-30',tutar:500,tarih:'01.11.2026',vadeTarihi:'01.12.2026',paymentTrackingVersion:1}];
        db.islemler=[
            {id:101,cariId:1,firma:'Çekle Ödeyen',tip:'Alınan Çek Tahsil Edildi',tutar:10000,bakiyeDegisimi:-10000,isGelir:true,tarih:'05.12.2026 10:00'},
            {id:201,cariId:2,firma:'Kısmi',tip:'Tahsilat (Gelen)',tutar:6000,bakiyeDegisimi:-6000,isGelir:true,tarih:'05.12.2026 10:00'},
            {id:301,cariId:3,firma:'Faturasız İş',tip:'İş Emri Borçlandırma (EMR-1)',tutar:1000,bakiyeDegisimi:1000,orderId:9,tarih:'02.11.2026 10:00'},
            {id:302,cariId:3,firma:'Faturasız İş',tip:'Tahsilat (Gelen)',tutar:1000,bakiyeDegisimi:-1000,isGelir:true,tarih:'03.11.2026 10:00'}];`);
    const rows = w.getCollectionRows(db(), now);
    assert(!rows.some(row => row.invoice.id === 10), 'A cheque collection settles the overdue invoice');
    assert(!rows.some(row => row.invoice.id === 20), 'The oldest invoice is paid first');
    assert.equal(rows.find(row => row.invoice.id === 21).payment.remaining, 4000, 'Open invoices never exceed the account balance');
    assert.equal(rows.find(row => row.invoice.id === 30).payment.remaining, 500, 'A collection for work without an invoice does not close another invoice');

    // --- Invoice and cheque numbers are not used up by a failed save ---
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:1,kodu:'CAR-0001',adi:'Müşteri',bakiye:0,ledgerOpeningBalance:0},{id:2,kodu:'CAR-0002',adi:'Tedarikçi',cariTuru:'tedarikci',bakiye:0,ledgerOpeningBalance:0}];`);
    w.renderCariler();
    const firstNo = w.previewSerialNo('fatura');
    const openInvoice = type => {
        w.setInvoiceTab(type); w.openFaturaModal();
        set('input-fatura-tur', type); w.updateInvoiceModalMode();
        set('input-fatura-no', ''); set('input-fatura-tarih', '2026-12-01');
    };
    openInvoice('kesilen');
    set('input-fatura-firma', 1); set('input-fatura-matrah', 0); set('input-fatura-tutar', 0);
    w.saveFatura();
    assert.equal(db().faturalar.length, 0);
    assert.equal(w.previewSerialNo('fatura'), firstNo, 'A rejected invoice leaves the series untouched');
    openInvoice('alinan');
    assert.equal(d.getElementById('input-fatura-no').placeholder, 'Tedarikçinin fatura numarası');
    set('input-fatura-firma', 2); set('input-fatura-kdv-orani', 0); set('input-fatura-matrah', 1000); set('input-fatura-tutar', 1000);
    w.saveFatura();
    assert.equal(db().faturalar.length, 0, 'A received invoice needs the supplier number');
    assert.equal(w.previewSerialNo('fatura'), firstNo, 'A received invoice never takes our sales number');
    openInvoice('kesilen');
    set('input-fatura-firma', 1); set('input-fatura-kdv-orani', 0); set('input-fatura-matrah', 1000); set('input-fatura-tutar', 1000);
    w.saveFatura();
    assert.equal(db().faturalar.length, 1, alerts.at(-1));
    assert.equal(db().faturalar[0].faturaNo, firstNo, 'The saved invoice gets the number that was shown');

    w.eval(`db.kasaHesaplari=[{id:1,ad:'Kasa',tip:'nakit',bakiye:0,ledgerOpeningBalance:0}]`);
    const cheque = (no, bank, amount = 500) => {
        w.openCekSenetModal(); set('input-ceksenet-tip', 'alinan_cek'); w.updateCekSenetStatusOptions(); w.populateKasaOptions();
        set('input-ceksenet-cari', 1); set('input-ceksenet-no', no); set('input-ceksenet-banka', bank);
        set('input-ceksenet-vade', '2027-01-15'); set('input-ceksenet-tutar', amount); set('input-ceksenet-durum', 'beklemede');
        w.saveCekSenet();
    };
    cheque('0012345', 'Ziraat');
    cheque('0012345', 'Garanti');
    assert.equal(db().cekSenetler.length, 2, 'The same serial number from another bank is a different cheque');
    cheque('0012345', 'ziraat');
    assert.equal(db().cekSenetler.length, 2, 'The same number from the same bank is still refused');
    const chequeNo = w.previewSerialNo('cekSenet');
    cheque('', 'Ziraat', 0);
    assert.equal(w.previewSerialNo('cekSenet'), chequeNo, 'A rejected cheque leaves the series untouched');
    cheque('', 'Ziraat', 750);
    assert.equal(db().cekSenetler.at(-1).belgeNo, chequeNo);

    // --- Personnel ---
    w.eval(`db=createEmptyDatabase();
        db.personeller=[{id:1,kodu:'P-001',ad:'Ali Usta',durum:'Ayrıldı',maas:30000},{id:2,kodu:'P-002',ad:'Veli Usta',durum:'Aktif',maas:30000}];
        db.giderler=[{id:5,kategori:'Personel Maaşı',tutar:30000,tarih:'01.12.2026',aciklama:'Maaş'},{id:6,kategori:'Personel',tutar:1000,tarih:'01.12.2026',aciklama:'Eski kayıt'},{id:7,kategori:'Kira',tutar:5000,tarih:'01.12.2026',aciklama:'Kira'}];`);
    w.renderExpenses();
    assert.equal(d.getElementById('expense-stat-personel').textContent, '₺31.000,00', 'Payroll expenses count as personnel expenses');
    w.populatePayrollPersonelOptions(1);
    assert.equal(d.getElementById('input-puantaj-personel').value, '1', 'A departed employee stays selectable for their own record');
    w.populatePayrollPersonelOptions('');
    assert(![...d.getElementById('input-puantaj-personel').options].some(option => option.value === '1'), 'Departed staff are not offered for new records');

    // --- Turkish money input ---
    const cases = { '30.000': 30000, '1.500,50': 1500.5, '1500,50': 1500.5, '1500.50': 1500.5, '47.287': 47287, '12.5': 12.5, '0.125': 0.125, '1.000.000': 1000000, '₺ 1.200': 1200 };
    for (const [text, expected] of Object.entries(cases)) assert.equal(w.parseTRAmount(text), expected, text);
    assert(Number.isNaN(w.parseTRAmount('1.2.3')));
    const salary = d.getElementById('input-personel-maas');
    salary.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
    assert.equal(salary.type, 'text');
    let liveValue = '';
    salary.addEventListener('input', () => { liveValue = salary.value; });
    salary.value = '30.000';
    salary.dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal(salary.value, '30000', 'A grouped salary is read as thirty thousand');
    assert.equal(liveValue, '30000', 'Live totals are refreshed');
    const advance = d.getElementById('input-puantaj-avans');
    advance.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
    advance.value = '1.500,50';
    advance.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(advance.value, '1500.5');
    const quantity = d.getElementById('input-stok-miktar');
    quantity.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
    assert.equal(quantity.type, 'number', 'Quantities are not money fields');

    // --- Turkish search ---
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:1,kodu:'CAR-0001',adi:'İSTANBUL METAL',bakiye:0},{id:2,kodu:'CAR-0002',adi:'IŞIK Çelik',bakiye:0},{id:3,kodu:'CAR-0003',adi:'Ankara Sac',bakiye:0}];
        db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'GALVANİZ',mm:3,miktar:2,kg:100}];`);
    const names = search => { set('cari-search', search); return Array.from(w.getFilteredCarilerForReport(), c => c.adi); };
    assert.deepEqual(names('istanbul'), ['İSTANBUL METAL']);
    assert.deepEqual(names('isik'), ['IŞIK Çelik']);
    assert.deepEqual(names('ışık'), ['IŞIK Çelik']);
    set('cari-search', 'istanbul'); w.renderCariler();
    assert(d.getElementById('cari-tbody')?.textContent.includes('İSTANBUL METAL') ?? true);
    set('stok-search', 'galvaniz');
    assert.equal(w.getFilteredStoklarForReport().length, 1);
    set('cari-search', ''); set('stok-search', '');

    // --- Material names ---
    for (const [name, density] of [['INOX', 7900], ['304L', 7900], ['316Ti', 7900], ['S235JR', 7850], ['S355J2', 7850], ['GALVANIZ', 7850], ['SIYAH SAC', 7850], ['ALÜMİNYUM', 2700], ['ST-52', 7850]]) {
        assert.equal(w.sheetDensity(name), density, name);
    }
    assert.throws(() => w.sheetDensity('Pirinç'), /tanınmadı/);

    dom.window.close();
    console.log('Batch 2 fixes: reminder bank details, unlinked collections, gap-free invoice and cheque numbers, bank-aware cheque numbers, personnel expenses and departed staff, Turkish money input, Turkish search and material grades passed.');
})().catch(error => { console.error(error); process.exit(1); });
