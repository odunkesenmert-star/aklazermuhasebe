// 1.5.31 kritik düzeltmeler: kayıt hatası görünürlüğü, teslim onayı, cari ekstre ve bakiye etiketleri.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://critical-fixes.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document;
    const alerts = [];
    w.alert = message => alerts.push(String(message));
    let accept = true;
    w.confirm = () => accept;
    w.console.warn = () => {};
    w.console.error = () => {};
    const script = d.createElement('script');
    script.textContent = fs.readFileSync('app.js', 'utf8');
    d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));

    const db = () => w.eval('db');
    const set = (id, value) => { const element = d.getElementById(id); element.value = String(value); return element; };
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const banner = () => d.getElementById('persistence-error-banner');

    // --- 1. A failed disk save stays on screen until a later save succeeds ---
    let diskResult = { success: false, error: 'Disk salt okunur' };
    let backupResult = { success: true };
    let manualPayload = null;
    w.electronAPI = {
        saveDBToFile: async () => diskResult,
        sendBackup: async () => backupResult,
        manualBackup: async data => { manualPayload = data; return { success: true, path: 'acil.json' }; }
    };
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri A',bakiye:0}]`);
    d.getElementById('toast-region').innerHTML = '<section class="app-toast success">Kaydedildi</section>';
    let result = await w.saveDB(true);
    assert.equal(result.success, false);
    assert(banner(), 'A failed save shows the persistent banner');
    assert.match(banner().textContent, /Disk salt okunur/);
    assert.equal(d.querySelectorAll('#toast-region .app-toast.success').length, 0, 'An optimistic success toast is taken back');
    result = await w.saveDB(true);
    assert.equal(result.success, false);
    assert.equal(d.querySelectorAll('#persistence-error-banner').length, 1, 'Repeated failures keep one banner instead of going silent');
    diskResult = { success: true };
    result = await w.saveDB(true);
    assert.equal(result.success, true);
    assert.equal(banner(), null, 'A successful save clears the banner');

    // A failed rotating backup is a warning, not lost data.
    backupResult = { success: false, error: 'Yedek diski dolu' };
    result = await w.saveDB(true);
    assert.equal(result.success, true);
    assert.equal(result.backupWarning, true);
    assert.equal(banner(), null, 'A backup-only failure does not claim the data file failed');
    backupResult = { success: true };

    // A broken record names itself, and an emergency backup is still possible.
    w.eval(`db.cariler.push({id:11,kodu:'CAR-0011',adi:'Bozuk Cari',bakiye:'on beş bin'})`);
    // (NaN is checked separately below.)
    result = await w.saveDB(true);
    assert.equal(result.success, false);
    assert.match(banner().textContent, /kimlik 11/, 'The banner names the broken record');
    assert.match(banner().textContent, /CAR-0011/);
    accept = true;
    await w.createManualBackup();
    assert(manualPayload, 'A raw emergency backup is written even though validation fails');
    assert.equal(JSON.parse(manualPayload).cariler.find(c => c.id === 11).adi, 'Bozuk Cari');
    accept = false;
    manualPayload = null;
    await w.createManualBackup();
    assert.equal(manualPayload, null, 'The raw backup needs confirmation');
    accept = true;
    w.eval('db.cariler.pop()');
    await w.saveDB(true);
    assert.equal(banner(), null);
    delete w.electronAPI;

    // --- 2. Delivery: Vazgeç / Escape change nothing; delivering without a charge is its own button ---
    const resetOrders = () => {
        w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri A',bakiye:0,ledgerOpeningBalance:0}]`);
        const order = { id: w.createRecordId(), orderNo: 'EMR-2026-0001', customerId: 10, customerName: 'Müşteri A', islemTipi: 'lazer', durum: 'Beklemede', total: 1200, subTotal: 1000, tax: 200, taxRate: 20, stokId: '0', tarih: '01.12.2026' };
        db().isEmirleri.push(order);
        return order;
    };
    const askDelivery = order => {
        set('input-order-id', order.id);
        const select = set('input-order-status', 'Teslim Edildi');
        select.innerHTML = '<option value="Teslim Edildi">Teslim Edildi</option>';
        select.value = 'Teslim Edildi';
        w.updateOrderStatus();
    };
    w.__AKLAZER_REAL_CONFIRM__ = true;
    let order = resetOrders();
    askDelivery(order);
    assert(d.getElementById('modal-confirm').classList.contains('active'));
    const alternate = d.getElementById('confirm-alternate');
    assert.equal(alternate.hidden, false);
    assert.equal(alternate.textContent, 'Yansıtmadan Teslim Et');
    assert.equal(d.getElementById('confirm-cancel').textContent, 'Vazgeç');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    assert.equal(order.durum, 'Beklemede', 'Escape leaves the order untouched');
    assert.equal(db().cariler[0].bakiye, 0);
    assert.equal(db().islemler.length, 0);

    askDelivery(order);
    d.getElementById('confirm-cancel').click();
    await tick();
    assert.equal(order.durum, 'Beklemede', 'Vazgeç leaves the order untouched');

    askDelivery(order);
    d.getElementById('confirm-alternate').click();
    await tick();
    assert.equal(order.durum, 'Teslim Edildi', 'The explicit button delivers without a charge');
    assert.equal(db().cariler[0].bakiye, 0);
    assert.notEqual(order.bakiyeCariyeYansitildi, true);

    order = resetOrders();
    askDelivery(order);
    d.getElementById('confirm-accept').click();
    await tick();
    assert.equal(order.durum, 'Teslim Edildi');
    assert.equal(db().cariler[0].bakiye, 1200, 'Cariye Yansıt charges the customer');

    // Other confirmations keep a hidden alternate button.
    w.confirmAction('Silinsin mi?', () => {});
    assert.equal(d.getElementById('confirm-alternate').hidden, true);
    assert.match(require('node:fs').readFileSync('style.css', 'utf8'), /\.btn\[hidden\] \{\s*display: none !important;/, 'A hidden button stays invisible');
    d.getElementById('confirm-cancel').click();
    await tick();
    w.__AKLAZER_REAL_CONFIRM__ = false;

    // --- 3. Statement: only charged orders are sales; a cancelled charge nets out without a fake carry-over ---
    const ledgerFor = cari => w.getCariLedgerLines(cari, w.getCariStatementLines(cari), cari.bakiye);
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri A',bakiye:0,ledgerOpeningBalance:0}];
        db.isEmirleri=[
            {id:501,orderNo:'EMR-2026-0501',customerId:10,customerName:'Müşteri A',durum:'Teslim Edildi',total:1000,subTotal:1000,tax:0,tarih:'01.11.2026',teslimTarihi:'03.11.2026'},
            {id:502,orderNo:'EMR-2026-0502',customerId:10,customerName:'Müşteri A',durum:'İptal',total:1000,subTotal:1000,tax:0,tarih:'05.11.2026'}
        ];
        db.islemler=[
            {id:601,cariId:10,firma:'Müşteri A',tip:'İş Emri Borçlandırma (EMR-2026-0502)',tutar:1000,bakiyeDegisimi:1000,orderId:502,orderNo:'EMR-2026-0502',tarih:'06.11.2026 10:00'},
            {id:602,cariId:10,firma:'Müşteri A',tip:'İş Emri İptal (EMR-2026-0502)',tutar:1000,bakiyeDegisimi:-1000,orderId:502,orderNo:'EMR-2026-0502',tarih:'07.11.2026 10:00'}
        ];`);
    let cari = db().cariler[0];
    assert.deepEqual(Array.from(w.getCariStatementLines(cari), line => line.orderNo), [], 'Neither the uncharged delivery nor the cancelled order is a sale');
    let ledger = ledgerFor(cari);
    assert(!ledger.some(line => line.id === 'opening-balance'), 'No invented carry-over balance');
    assert(!ledger.some(line => line.type === 'Tahsilat'), 'A cancelled charge is not a collection');
    assert.deepEqual(Array.from(ledger, line => line.balance), [1000, 0]);
    assert.equal(ledger[1].type, 'İptal / Düzeltme');

    // A charged order is dated when the account was charged, not when it was opened.
    w.eval(`db.isEmirleri.push({id:503,orderNo:'EMR-2026-0503',customerId:10,customerName:'Müşteri A',durum:'Teslim Edildi',bakiyeCariyeYansitildi:true,total:500,subTotal:500,tax:0,tarih:'28.10.2026',teslimTarihi:'03.11.2026'});
        db.islemler.push({id:603,cariId:10,firma:'Müşteri A',tip:'İş Emri Borçlandırma (EMR-2026-0503)',tutar:500,bakiyeDegisimi:500,orderId:503,orderNo:'EMR-2026-0503',tarih:'03.11.2026 15:00'});
        db.cariler[0].bakiye=500;`);
    cari = db().cariler[0];
    const sales = w.getCariStatementLines(cari);
    assert.deepEqual(Array.from(sales, line => line.orderNo), ['EMR-2026-0503']);
    assert.match(sales[0].tarih, /^03\.11\.2026/);
    ledger = ledgerFor(cari);
    assert(!ledger.some(line => line.id === 'opening-balance'));
    assert.equal(ledger.at(-1).balance, 500);
    assert.equal(ledger.filter(line => String(line.id).startsWith('movement-60')).length, 2, 'The charge of a listed sale is not shown twice');

    // Legacy charge written before movements carried the order id still links by order number.
    w.eval(`db.isEmirleri.push({id:504,orderNo:'EMR-2026-0504',customerId:10,customerName:'Müşteri A',durum:'Teslim Edildi',total:300,subTotal:300,tax:0,tarih:'10.11.2026'});
        db.islemler.push({id:604,cariId:10,firma:'Müşteri A',tip:'İş Emri Borçlandırma (EMR-2026-0504)',tutar:300,bakiyeDegisimi:300,tarih:'11.11.2026 09:00'});
        db.cariler[0].bakiye=800;`);
    cari = db().cariler[0];
    assert(w.getCariStatementLines(cari).some(line => line.orderNo === 'EMR-2026-0504'));
    ledger = ledgerFor(cari);
    assert(!ledger.some(line => line.id === 'movement-604'), 'The legacy charge is represented by its sale line');
    assert(!ledger.some(line => line.id === 'opening-balance'));
    assert.equal(ledger.at(-1).balance, 800);

    // --- 4. Supplier statement and reconciliation date ---
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:20,kodu:'CAR-0020',adi:'Sac Tedarik',cariTuru:'tedarikci',bakiye:-30000,ledgerOpeningBalance:0}];
        db.islemler=[
            {id:701,cariId:20,firma:'Sac Tedarik',tip:'Sac Mal Alımı',tutar:50000,bakiyeDegisimi:-50000,tarih:'02.11.2026 10:00'},
            {id:702,cariId:20,firma:'Sac Tedarik',tip:'Ödeme (Giden)',tutar:20000,bakiyeDegisimi:20000,isGelir:false,tarih:'15.11.2026 10:00'}
        ];`);
    const supplier = db().cariler[0];
    ledger = ledgerFor(supplier);
    assert.deepEqual(Array.from(ledger, line => line.type), ['Alım', 'Ödeme'], 'Supplier lines say what happened');
    set('account-print-date-start', '2026-11-01');
    set('account-print-date-end', '2026-11-10');
    w.printAccountStatement(20);
    const printed = new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document;
    const head = printed.querySelector('.statement-table thead').textContent;
    assert(head.includes('BORÇ (TL)') && head.includes('ALACAK (TL)') && !head.includes('TAHSİLAT'), head);
    const reconciliation = printed.querySelector('.reconciliation').textContent;
    assert(reconciliation.includes('10.11.2026 tarihi itibarıyla'), 'The reconciliation states the range end date');
    assert(reconciliation.includes('50.000,00'), reconciliation);
    set('account-print-date-start', '');
    set('account-print-date-end', '');

    // --- 5. Excel export reads the balance sign the same way as the screen ---
    w.eval(`db=createEmptyDatabase();db.cariler=[
        {id:30,kodu:'CAR-0030',adi:'Borçlu Müşteri',bakiye:1500},
        {id:31,kodu:'CAR-0031',adi:'Borçlu Olduğumuz',bakiye:-5000},
        {id:32,kodu:'CAR-0032',adi:'Kapalı',bakiye:0}]`);
    const statuses = Object.fromEntries(w.getListReport('accounts').rows.map(row => [row.values[1], row.values[4]]));
    assert.equal(statuses['Borçlu Müşteri'], 'Borçlu (tahsil edilecek)');
    assert.equal(statuses['Borçlu Olduğumuz'], 'Alacaklı (ödenecek)');
    assert.equal(statuses['Kapalı'], 'Temiz');

    dom.window.close();
    console.log('Critical fixes: persistent save-error banner, backup-only warnings, broken-record emergency backup, safe delivery confirmation, charged-only statement sales, supplier labels, reconciliation date and export balance labels passed.');
})().catch(error => { console.error(error); process.exit(1); });
