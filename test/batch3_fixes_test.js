// 1.5.32 üçüncü parti: cari sekmesi, ad değişikliği, geçmiş, stok sahibi, personel, formlar, mesajlar ve hız.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://batch3-fixes.local', runScripts: 'dangerously', pretendToBeVisual: true });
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
    const fieldError = id => d.getElementById(id)?.closest('.form-group')?.textContent || '';

    // --- "Tüm Cariler" tab keeps its highlight and every tab keeps its colour ---
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:1,kodu:'CAR-0001',adi:'A',bakiye:10},{id:2,kodu:'CAR-0002',adi:'B',bakiye:-10}]`);
    w.setCariTab('borclu');
    w.setCariTab('tuumu');
    const allTab = d.getElementById('tab-btn-tumumu'), creditTab = d.getElementById('tab-btn-alacakli');
    assert(allTab.classList.contains('btn-primary') && allTab.classList.contains('account-tab-btn'));
    assert(creditTab.classList.contains('btn-outline') && creditTab.classList.contains('account-tab-success'), 'Tab colours survive switching');
    assert.equal(w.eval('cariTabFilter'), 'tumumu');

    // --- Renaming an account updates its own linked records only ---
    w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:1,kodu:'CAR-0001',adi:'Aynı Ad',bakiye:0},{id:2,kodu:'CAR-0002',adi:'Aynı Ad',bakiye:0}];
        db.islemler=[{id:11,cariId:1,firma:'Aynı Ad',tip:'Tahsilat (Gelen)',tutar:1,bakiyeDegisimi:-1},{id:12,cariId:2,firma:'Aynı Ad',tip:'Tahsilat (Gelen)',tutar:1,bakiyeDegisimi:-1}];
        db.isEmirleri=[{id:21,customerId:1,customerName:'Aynı Ad',orderNo:'EMR-1'},{id:22,customerId:2,customerName:'Aynı Ad',orderNo:'EMR-2'}];
        db.teklifler=[{id:31,customerId:1,customerName:'Aynı Ad',teklifNo:'TEK-1'}];
        db.faturalar=[{id:41,tur:'kesilen',cariId:1,firma:'Aynı Ad',faturaNo:'F-1',tutar:1,documentSnapshot:{version:1,customer:{adi:'Aynı Ad'}}}];
        db.cekSenetler=[{id:51,cariId:1,firma:'Aynı Ad',belgeNo:'1'}];
        db.stoklar=[{id:61,kodu:'STK-1',cinsi:'ST37',mm:3,sahibiTipi:'musteri',cariId:1,sahibi:'Aynı Ad'}];`);
    w.renderCariler();
    w.openCariDuzenleModal ? w.openCariDuzenleModal(1) : null;
    set('input-duzenle-id', 1);
    set('input-duzenle-adi', 'Yeni Ad Metal');
    w.updateCari();
    const data = db();
    assert.equal(data.cariler[0].adi, 'Yeni Ad Metal', alerts.at(-1));
    assert.equal(data.islemler[0].firma, 'Yeni Ad Metal');
    assert.equal(data.islemler[1].firma, 'Aynı Ad', 'Another account with the same name keeps its records');
    assert.equal(data.isEmirleri[0].customerName, 'Yeni Ad Metal');
    assert.equal(data.isEmirleri[1].customerName, 'Aynı Ad');
    assert.equal(data.teklifler[0].customerName, 'Yeni Ad Metal');
    assert.equal(data.faturalar[0].firma, 'Yeni Ad Metal');
    assert.equal(data.faturalar[0].documentSnapshot.customer.adi, 'Aynı Ad', 'A printed invoice keeps its frozen name');
    assert.equal(data.cekSenetler[0].firma, 'Yeni Ad Metal');
    assert.equal(data.stoklar[0].sahibi, 'Yeni Ad Metal');

    // --- Account history: a quote is a reference amount, not a debit ---
    w.eval(`db.teklifler=[{id:31,customerId:1,customerName:'Yeni Ad Metal',teklifNo:'TEK-1',total:2500,tarih:'01.12.2026'}]`);
    w.openCariDetay(1);
    const quoteRow = w.eval('window.currentCariHistory').find(row => row.kaynak === 'fiyat');
    assert.equal(quoteRow.tutar, 0);
    assert.equal(quoteRow.bilgiTutar, 2500);
    w.closeModal('modal-cari-ekstre');

    // --- "Kendi İşletmem" only in the quote customer list; our own stock has no customer link ---
    w.renderCariler();
    assert(d.querySelector('#quote-customer option[value="internal"]'));
    for (const id of ['input-stok-cari', 'input-fatura-firma', 'input-ceksenet-cari', 'input-gider-cari']) {
        assert.equal(d.querySelector(`#${id} option[value="internal"]`), null, id);
    }
    set('input-stok-sahibi', 'musteri'); set('input-stok-cari', 1); set('input-stok-sahibi', 'biz');
    set('input-stok-cinsi', 'ST37'); set('input-stok-mm', 3); set('input-stok-en', 1500); set('input-stok-boy', 3000);
    set('input-stok-miktar', 2); set('input-stok-kg', 211.95); set('input-stok-maliyet', 40); set('input-stok-kritik', 0);
    w.saveStok();
    const ownStock = db().stoklar.at(-1);
    assert.equal(ownStock.sahibiTipi, 'biz', alerts.at(-1));
    assert.equal(ownStock.cariId, '', 'Our own stock carries no customer link');

    // --- Pending-work list leaves cancelled orders out ---
    w.eval(`db.isEmirleri=[{id:71,orderNo:'EMR-71',durum:'Beklemede',customerName:'A',total:1},{id:72,orderNo:'EMR-72',durum:'İptal',customerName:'A',total:1},{id:73,orderNo:'EMR-73',durum:'Teslim Edildi',customerName:'A',total:1}]`);
    w.openStatModal('teklif');
    assert.deepEqual(Array.from(w.eval('window.currentStatData'), order => order.orderNo), ['EMR-71']);
    w.closeModal('modal-stat');

    // --- Personnel codes are never reused ---
    w.eval(`db=createEmptyDatabase();db.personeller=[{id:1,kodu:'P-001',ad:'A'},{id:3,kodu:'P-003',ad:'C'}];db.kasaHesaplari=[{id:9,ad:'Kasa',tip:'nakit',bakiye:100000,ledgerOpeningBalance:0}]`);
    assert.equal(w.nextPersonelCode(), 'P-004');
    w.eval(`db.personeller=db.personeller.filter(p=>p.id!==3)`);
    assert.equal(w.nextPersonelCode(), 'P-005', 'A deleted code is not handed out again');

    // --- An advance above the period's earnings is refused; a cancelled payment forgets its date ---
    w.eval(`db.personeller=[{id:1,kodu:'P-001',ad:'Ali Usta',durum:'Aktif',maas:30000,maasTipi:'aylik'}]`);
    const payroll = (fields) => {
        w.openPayrollModal(fields.id || '', 1);
        set('input-puantaj-ay', '2026-11'); set('input-puantaj-gun', 26); set('input-puantaj-izin', 0); set('input-puantaj-eksik', 0);
        set('input-puantaj-mesai-saat', 0); set('input-puantaj-mesai-ucret', 0); set('input-puantaj-prim', 0);
        set('input-puantaj-avans', fields.avans ?? 0);
        d.getElementById('input-puantaj-odendi').checked = !!fields.paid;
        w.populateKasaOptions?.();
        if (fields.paid) set('input-puantaj-kasa', 9);
        w.savePuantaj();
    };
    payroll({ avans: 40000 });
    assert.equal(db().personelPuantajlari.length, 0, 'An advance above gross pay is not saved');
    assert.match(fieldError('input-puantaj-avans'), /hak edişini/);
    payroll({ avans: 5000, paid: true });
    assert.equal(db().personelPuantajlari.length, 1, alerts.at(-1));
    const record = db().personelPuantajlari[0];
    assert.equal(record.netMaas, 25000);
    assert(record.odemeTarihi, 'A paid record has a payment date');
    payroll({ id: record.id, avans: 5000, paid: false });
    assert.equal(db().personelPuantajlari[0].odemeTarihi, '', 'An unpaid record keeps no old payment date');

    // --- Invoice form starts fresh after a save ---
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:1,kodu:'CAR-0001',adi:'Müşteri',bakiye:0,ledgerOpeningBalance:0}]`);
    w.renderCariler();
    w.setInvoiceTab('kesilen'); w.openFaturaModal();
    set('input-fatura-firma', 1); set('input-fatura-tarih', '2026-12-01'); set('input-fatura-vade', '2026-12-31');
    set('input-fatura-kdv-orani', 10); set('input-fatura-matrah', 1000); set('input-fatura-tutar', 1100);
    w.saveFatura();
    assert.equal(db().faturalar.length, 1, alerts.at(-1));
    assert.equal(d.getElementById('input-fatura-kdv-orani').value, '20', 'The next invoice starts from the default VAT rate');
    w.openFaturaModal();
    const today = w.eval('toDateInputValue(new Date())');
    assert.equal(d.getElementById('input-fatura-tarih').value, today, 'The next invoice is dated today');

    // --- A failed approval leaves no orphan quote ---
    // The quote form already checks stock, so the order step is made to fail directly (a defensive guard).
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Müşteri',bakiye:0,ledgerOpeningBalance:0}];`);
    const quoteNo = w.previewSerialNo('teklif');
    const auditCount = w.eval('(db.denetimKayitlari||[]).length');
    w.eval('activeQuoteId=null;activeQuoteFingerprint=""');
    set('quote-type', 'lazer'); w.updateQuoteTypeUI(); w.renderCariler(); set('quote-customer', 10); w.updateQuoteMaterials();
    set('quote-material', '0'); set('quote-minutes', 60); set('quote-rate', 30); set('quote-description', 'Onay denemesi');
    const realConvert = w.convertQuoteToOrder;
    w.convertQuoteToOrder = () => null;
    w.approveQuoteAsOrder();
    w.convertQuoteToOrder = realConvert;
    assert.equal(db().teklifler.length, 0, 'The auto-created quote is taken back');
    assert.equal(w.previewSerialNo('teklif'), quoteNo, 'Its number is free again');
    assert.equal(w.eval('(db.denetimKayitlari||[]).length'), auditCount, 'No audit entry for a quote that does not exist');
    w.approveQuoteAsOrder();
    assert.equal(db().teklifler.length, 1, alerts.at(-1));
    assert.equal(db().isEmirleri.length, 1);
    assert.equal(db().teklifler[0].teklifNo, quoteNo);

    // --- Cheque without a due date does not open as 1970 ---
    w.eval(`db.cekSenetler=[{id:81,tip:'alinan_cek',cariId:10,firma:'Müşteri',belgeNo:'9',tutar:100,durum:'beklemede',vadeTarihi:'',durumGecmisi:[]}]`);
    w.openCekSenetModal(81);
    assert.equal(d.getElementById('input-ceksenet-vade').value, '');

    // --- Old Turkish sheet sizes ---
    const migrated = w.validateAndNormalizeDB({ schemaVersion: 3, stoklar: [{ id: 1, kodu: 'S-1', cinsi: 'ST37', mm: 3, ebat: '1.500x3.000', miktar: 1 }] });
    assert.equal(migrated.stoklar[0].en, 1500);
    assert.equal(migrated.stoklar[0].boy, 3000);

    // --- A message given before a reload is shown after it ---
    w.sessionStorage.setItem('AkLazerPendingNotice', 'Veriler başarıyla geri yüklendi.');
    w.showPendingNotice();
    assert(d.getElementById('toast-region').textContent.includes('Veriler başarıyla geri yüklendi.'));
    assert.equal(w.sessionStorage.getItem('AkLazerPendingNotice'), null);

    // --- A NaN amount stops the save and names its record instead of becoming an empty field ---
    w.eval(`db=createEmptyDatabase();db.cariler=[{id:7,kodu:'CAR-0007',adi:'Bozuk Tutar',bakiye:0}];db.islemler=[{id:70,cariId:7,firma:'Bozuk Tutar',tip:'Tahsilat (Gelen)',tutar:NaN,bakiyeDegisimi:-5}]`);
    const nanSave = await w.saveDB(true);
    assert.equal(nanSave.success, false);
    assert.match(nanSave.error, /islemler kaydında \(kimlik 70[^)]*\) "tutar"/);
    assert.match(d.getElementById('persistence-error-banner')?.textContent || '', /kimlik 70/);
    w.eval('db.islemler[0].tutar=5');
    assert.equal((await w.saveDB(true)).success, true);
    assert.equal(d.getElementById('persistence-error-banner'), null);

    // --- An older save that finishes late does not hide a newer failure ---
    let releaseSlowSave;
    w.electronAPI = { saveDBToFile: () => new Promise(resolve => { releaseSlowSave = () => resolve({ success: true }); }) };
    const slow = w.saveDB(true);
    w.electronAPI = { saveDBToFile: async () => ({ success: false, error: 'Disk dolu' }) };
    await w.saveDB(true);
    assert(d.getElementById('persistence-error-banner'), 'The newer failure shows the banner');
    releaseSlowSave();
    await slow;
    assert(d.getElementById('persistence-error-banner'), 'The older save finishing late keeps the banner');
    w.electronAPI = { saveDBToFile: async () => ({ success: true }) };
    await w.saveDB(true);
    assert.equal(d.getElementById('persistence-error-banner'), null, 'A newer successful save clears it');
    delete w.electronAPI;

    // --- The payment index finds exactly what a full scan finds ---
    w.eval(`db=createEmptyDatabase();
        for(let c=1;c<=20;c++)db.cariler.push({id:c,kodu:'CAR-'+c,adi:'Cari '+c,bakiye:0});
        let id=1000;for(let i=0;i<200;i++){const c=1+(i%20);db.faturalar.push({id:++id,tur:i%7?'kesilen':'alinan',cariId:i%11?c:undefined,firma:'Cari '+c,faturaNo:'F-'+i,tutar:100,paymentTrackingVersion:1,orderId:i%3?500+(i%40):null});}
        for(let i=0;i<1500;i++){const c=1+(i%20);const inv=db.faturalar[i%200];db.islemler.push({id:++id,cariId:i%13?c:undefined,firma:'Cari '+c,tip:['Tahsilat (Gelen)','Ödeme Yaptık (Giden)','Mal Alımı'][i%3],tutar:5,bakiyeDegisimi:-5,paymentInvoiceId:i%4===0?inv.id:null,orderId:i%5===0?inv.orderId:null,reversalOf:i%97===0?1:undefined,reversedBy:i%89===0?2:undefined});}`);
    const index = w.buildInvoicePaymentIndex(db());
    for (const invoice of db().faturalar) {
        const plain = Array.from(w.getInvoicePaymentMovements(invoice, db()), movement => movement.id);
        const indexed = Array.from(w.getInvoicePaymentMovements(invoice, db(), index), movement => movement.id);
        assert.deepEqual(indexed, plain, invoice.faturaNo);
    }

    dom.window.close();
    console.log('Batch 3 fixes: account tabs, identity-safe rename, quote history, in-house option, own-stock links, pending list, personnel codes, advance limit, payment date, invoice form reset, approval rollback, empty cheque date, old sheet sizes, notices after reload and payment index passed.');
})().catch(error => { console.error(error); process.exit(1); });
