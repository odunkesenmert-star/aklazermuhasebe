// 1.6.0 kalemli teklif: serbest satırlar, çoklu stok, anlaşılan toplam, fiyat hafızası ve bilgi fişi.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://itemized-quote.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [];
    w.alert = message => alerts.push(String(message));
    let accept = true;
    w.confirm = () => accept;
    w.console.warn = () => {};
    const script = d.createElement('script');
    script.textContent = fs.readFileSync('app.js', 'utf8');
    d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));

    const db = () => w.eval('db');
    const plain = value => JSON.parse(JSON.stringify(value));
    const set = (id, value) => { const el = d.getElementById(id); el.value = String(value); return el; };
    const lines = () => d.getElementById('quote-item-lines');
    const rows = (container = lines()) => [...container.querySelectorAll('[data-item-line]')];
    const cell = (row, name) => row.querySelector(`[data-field="${name}"]`);
    const type = (row, name, value) => { const el = cell(row, name); el.value = String(value); el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    const lastPrint = () => new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document;
    const findings = () => Array.from(w.buildAccountCheckReport().findings, item => `${item.severity}: ${item.title} ${item.detail}`);
    const stock = id => db().stoklar.find(item => item.id === id);
    const status = (order, value) => { set('input-order-id', order.id); const el = d.getElementById('input-order-status'); el.innerHTML = `<option>${value}</option>`; el.value = value; w.updateOrderStatus(); };
    const pick = (row, text) => { const input = cell(row, 'name'); input.value = text; w.openQuoteItemSuggestions(input); const option = row.querySelector('[role="option"]'); assert(option, `Öneri yok: ${text}`); w.pickQuoteItemSuggestion(option); };
    const reset = () => {
        alerts.length = 0;
        w.eval(`db=createEmptyDatabase();
            db.cariler=[{id:10,kodu:'CAR-0010',adi:'Yapıser',bakiye:0,ledgerOpeningBalance:0,tel:'0532 111 22 33'},{id:11,kodu:'CAR-0011',adi:'Diğer',bakiye:0,ledgerOpeningBalance:0}];
            db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'ST37',mm:3,en:1500,boy:3000,ebat:'1500x3000',miktar:10,kg:1059.8,maliyet:40,sahibiTipi:'biz',sahibi:'Biz'},
                {id:6,kodu:'STK-5MM-01',cinsi:'ST52',mm:5,en:1500,boy:3000,ebat:'1500x3000',miktar:4,kg:706.4,maliyet:45,sahibiTipi:'biz',sahibi:'Biz'},
                {id:7,kodu:'STK-2MM-01',cinsi:'Emanet sac',mm:2,en:1000,boy:2000,ebat:'1000x2000',miktar:3,kg:94.2,maliyet:0,sahibiTipi:'musteri',cariId:11,sahibi:'Diğer'}];
            let m=100;for(const s of db.stoklar)for(const alan of ['miktar','kg'])db.stokHareketleri.push({id:++m,stokId:s.id,stokKodu:s.kodu,tip:'Stok Girişi',alan,miktar:s[alan],onceki:0,sonraki:s[alan],tarih:'01.12.2026'});`);
        w.renderCariler();
        w.startNewQuote();
        set('quote-customer', 10);
    };

    // --- Totals: free units, fixed lines, agreed totals to the kuruş ---
    const item = fields => w.calculateQuoteItem(fields);
    assert.equal(item({ name: 'Lazer', quantity: 45, unit: 'dk', unitPrice: 120 }).amount, 5400);
    assert.equal(item({ name: 'Nakliye', quantity: 7, unit: 'sabit', unitPrice: 2000 }).amount, 2000, 'A fixed line is charged once');
    assert.equal(item({ name: 'x', quantity: 1, unit: 'bilinmeyen', unitPrice: 1 }).unit, 'adet');
    assert.equal(item({ name: 'Şase', quantity: 2, unit: 'adet', mode: 'cost', partsCost: 1000, laborHours: 2, laborRate: 250, marginPercent: 20 }).amount, 3600);
    const priced = [item({ name: 'a', quantity: 1, unit: 'adet', unitPrice: 18326 })];
    for (const target of [18000, 17999.99, 15000.01, 1]) {
        const amounts = w.calculateItemAmounts(priced, { taxRate: 20, agreedTotal: target });
        assert.equal(amounts.total, target);
        assert.equal(w.roundMoney(amounts.subTotal + amounts.tax), target);
        assert.equal(w.roundMoney(amounts.subTotalBeforeDiscount - amounts.discountAmount), amounts.subTotal);
    }
    assert.equal(w.calculateItemAmounts(priced, { taxRate: 20, agreedTotal: 30000 }).agreed, false, 'A higher total is not turned into a negative discount');

    // --- The form: pick from the list, write freely, mix units ---
    reset();
    assert.equal(d.getElementById('quote-type').value, 'kalemli', 'New quotes open as free lines');
    assert.equal(rows().length, 1);
    pick(rows()[0], 'lazer');
    assert.equal(cell(rows()[0], 'unitPrice').value, '120');
    type(rows()[0], 'quantity', 45);
    w.addQuoteItem();
    pick(rows()[1], 'st37 3');
    assert.equal(cell(rows()[1], 'unit').value, 'KG');
    assert.equal(cell(rows()[1], 'quantity').value, '105.98', 'One plate is filled in as its weight');
    type(rows()[1], 'stockQuantity', 2);
    assert.equal(cell(rows()[1], 'quantity').value, '211.96', 'Billed KG follows the plates');
    type(rows()[1], 'unitPrice', 48);
    w.addQuoteItem();
    pick(rows()[2], 'st52');
    type(rows()[2], 'quantity', 60);
    type(rows()[2], 'stockQuantity', 1);
    assert.equal(cell(rows()[2], 'quantity').value, '60', 'A weight written by hand is kept');
    type(rows()[2], 'unitPrice', 55);
    w.addQuoteItem();
    type(rows()[3], 'name', 'Özel boya <b>RAL</b>');
    type(rows()[3], 'quantity', 50);
    type(rows()[3], 'unitPrice', '1.250');
    w.addQuoteService('Nakliye');
    type(rows()[4], 'unitPrice', '2.000,50');
    assert.equal(d.getElementById('summary-sub').textContent, '₺83.374,58', 'Live total reads Turkish prices while typing');
    assert.match(rows()[1].textContent, /Alış ₺40,00\/KG · kâr %20/);
    const quote = w.saveQuote();
    assert(quote, alerts.at(-1));
    assert.deepEqual(plain(quote.quoteItems.map(line => [line.name, line.quantity, line.unit, line.amount])), [
        ['Lazer Kesim', 45, 'dk', 5400], ['ST37 3 mm', 211.96, 'KG', 10174.08], ['ST52 5 mm', 60, 'KG', 3300],
        ['Özel boya <b>RAL</b>', 50, 'adet', 62500], ['Nakliye', 1, 'sabit', 2000.5]]);
    assert.equal(quote.subTotal, 83374.58);
    assert.equal(quote.materialCost, 13474.08);
    alerts.length = 0;
    w.saveQuote();
    assert.equal(db().teklifler.length, 1, 'An unchanged quote is not saved twice');
    assert.match(alerts.at(-1), /zaten kaydedildi/);

    // Printed quote: what was written, no stock code, purchase cost or markup.
    w.printQuoteById(quote.id);
    let page = lastPrint();
    assert.deepEqual([...page.querySelectorAll('.doc-lines .line-title')].map(el => el.textContent), ['Lazer Kesim', 'ST37 3 mm', 'ST52 5 mm', 'Özel boya <b>RAL</b>', 'Nakliye']);
    assert.equal(page.querySelector('.doc-lines b'), null, 'Names cannot inject markup');
    assert(!/STK-|kâr|Alış|40,00/.test(page.querySelector('.doc-lines').textContent));
    assert(!page.body.textContent.includes('Konu'), 'The automatic list of names is not printed as a subject');

    // --- Order: both sheets are reserved, delivered and returned with their weight ---
    w.approveSavedQuoteAsOrder(quote.id);
    const order = db().isEmirleri[0];
    assert(order, alerts.at(-1));
    assert.deepEqual([w.getAvailableStockQuantity(stock(5)), w.getAvailableStockQuantity(stock(6))], [8, 3]);
    assert.equal(order.costMaterial, w.roundMoney(211.96 * 40 + 176.6 * 45), 'Profitability uses the purchase cost of the taken plates');
    assert.equal(order.costMachineMinutes, 45);
    accept = false;
    w.deleteStok(6);
    assert.match(alerts.at(-1), /1 iş emri, 1 teklif/);
    accept = true;
    status(order, 'Üretimde');
    status(order, 'Teslim Edildi');
    assert.equal(order.durum, 'Teslim Edildi', alerts.at(-1));
    assert.deepEqual([stock(5).miktar, stock(5).kg, stock(6).miktar, stock(6).kg], [8, 847.84, 3, 529.8]);
    assert.equal(db().cariler[0].bakiye, quote.total);
    assert.deepEqual(findings(), []);
    w.printOrderStatement(order.id);
    page = lastPrint();
    assert.equal(page.querySelectorAll('.doc-lines tbody tr').length, 5);
    assert.match(page.body.textContent, /2 adet\/plaka \+ 1 adet\/plaka/);
    const saved = plain(w.validateAndNormalizeDB(db()));
    assert.deepEqual(saved.isEmirleri[0].stockLines.map(part => [part.stokId, part.stokDusuldu, part.stokDusulenMiktar]), [[5, true, 2], [6, true, 1]].map(([id, ...rest]) => [saved.isEmirleri[0].stockLines.find(part => String(part.stokId) === String(id)).stokId, ...rest]));
    status(order, 'İptal');
    assert.equal(order.durum, 'İptal', alerts.at(-1));
    assert.deepEqual([stock(5).miktar, stock(5).kg, stock(6).miktar, stock(6).kg, db().cariler[0].bakiye], [10, 1059.8, 4, 706.4, 0]);
    assert.deepEqual(findings(), []);

    // --- Nothing changes when one of the sheets is not available ---
    const addStockQuote = (plates5, plates6) => {
        w.startNewQuote(); set('quote-customer', 10);
        pick(rows()[0], 'st37 3'); type(rows()[0], 'stockQuantity', plates5); type(rows()[0], 'unitPrice', 50);
        w.addQuoteItem(); pick(rows()[1], 'st52'); type(rows()[1], 'stockQuantity', plates6); type(rows()[1], 'unitPrice', 60);
    };
    reset();
    addStockQuote(2, 5);
    assert.equal(w.saveQuote(), undefined);
    assert.match(alerts.at(-1), /STK-5MM-01.*5 adet\/plaka isteniyor, kullanılabilir 4/);
    addStockQuote(2, 3);
    w.approveQuoteAsOrder();
    const blocked = db().isEmirleri[0];
    status(blocked, 'Üretimde');
    stock(6).miktar = 2; stock(6).kg = 353.2;
    status(blocked, 'Teslim Edildi');
    assert.equal(blocked.durum, 'Üretimde');
    assert.deepEqual([stock(5).miktar, db().cariler[0].bakiye], [10, 0], 'The first sheet is untouched when the second is missing');

    // The same sheet on two lines is reserved once, with the summed quantity.
    reset();
    w.startNewQuote(); set('quote-customer', 10);
    pick(rows()[0], 'st37 3'); type(rows()[0], 'stockQuantity', 6); w.duplicateQuoteItem(rows()[0].querySelector('button'));
    assert.equal(w.saveQuote(), undefined);
    assert.match(alerts.at(-1), /12 adet\/plaka isteniyor, kullanılabilir 10/);

    // --- Sheet cutting works on one sheet of the order; delivery then takes only the other one ---
    reset();
    addStockQuote(1, 1);
    w.approveQuoteAsOrder();
    const cutOrder = db().isEmirleri[0];
    const result = await w.commitSheetCut({ token: 't1', stockId: 5, orderId: cutOrder.id, quantity: 1, weight: 105.98, scrapKg: 0, note: '', pieces: [{ en: 1500, boy: 1000, quantity: 1 }] });
    assert(result.success, result.error);
    let live = db().isEmirleri[0];
    assert.deepEqual([stock(5).miktar, stock(6).miktar], [9, 4]);
    assert.deepEqual([w.getAvailableStockQuantity(stock(5)), w.getAvailableStockQuantity(stock(6))], [9, 3], 'The other sheet stays reserved');
    status(live, 'Üretimde'); status(live, 'Teslim Edildi');
    assert.deepEqual([stock(5).miktar, stock(6).miktar], [9, 3], 'The cut plate is not deducted twice');
    assert.deepEqual(findings(), []);
    status(live, 'İptal');
    assert.equal(live.durum, 'Teslim Edildi', 'The cut must be undone before cancelling');
    const undo = await w.commitSheetCut(null, result.cut.id);
    assert(undo.success, undo.error);
    live = db().isEmirleri[0];
    status(live, 'İptal');
    assert.deepEqual([stock(5).miktar, stock(5).kg, stock(6).miktar, stock(6).kg], [10, 1059.8, 4, 706.4]);
    assert.deepEqual(findings(), []);

    // --- Agreed total, loading back and invoicing ---
    reset();
    w.addQuoteService('Lazer Kesim'); type(rows()[0], 'quantity', 100); type(rows()[0], 'unitPrice', 130);
    w.addQuoteItem(); type(rows()[1], 'name', 'Kaynaklı ayak'); type(rows()[1], 'quantity', 4); type(rows()[1], 'unitPrice', 600);
    set('quote-agreed-total', '18.000'); w.calculateQuote();
    assert.equal(d.getElementById('summary-total').textContent, '₺18.000,00');
    assert.equal(d.getElementById('quote-discount').disabled, true);
    const agreed = w.saveQuote();
    assert.deepEqual([agreed.total, agreed.subTotal, agreed.discountAmount, agreed.agreedTotal], [18000, 15000, 400, 18000], alerts.at(-1));
    set('quote-agreed-total', '20.000');
    assert.equal(w.saveQuote(), undefined);
    assert.match(alerts.at(-1), /satırların toplamından yüksek/);
    w.startNewQuote();
    assert.equal(rows().length, 1);
    w.loadQuote(agreed.id);
    assert.equal(d.getElementById('quote-agreed-total').value, '18000');
    assert.equal(d.getElementById('quote-description').value, '');
    alerts.length = 0; w.saveQuote();
    assert.match(alerts.at(-1), /zaten kaydedildi/);
    w.approveQuoteAsOrder();
    const agreedOrder = db().isEmirleri[0];
    status(agreedOrder, 'Üretimde'); status(agreedOrder, 'Teslim Edildi');
    w.setInvoiceTab('kesilen'); w.renderCariler(); set('input-fatura-firma', 10); w.populateInvoiceOrderOptions(); set('input-fatura-order', agreedOrder.id); w.applyInvoiceOrderSelection(); set('input-fatura-tarih', '2026-12-10'); w.saveFatura();
    const invoice = db().faturalar[0];
    assert.equal(invoice?.tutar, 18000, alerts.at(-1));
    assert.deepEqual(plain(invoice.documentSnapshot.items.map(line => [line.title, line.unit])), [['Lazer Kesim', 'dk'], ['Kaynaklı ayak', 'adet']]);
    assert.equal(db().cariler[0].bakiye, 18000, 'Invoicing a delivered order does not charge twice');
    assert.deepEqual(findings(), []);

    // --- Prices are remembered per customer; a price never survives a unit change ---
    w.startNewQuote(); set('quote-customer', 10);
    w.addQuoteService('Lazer Kesim');
    assert.equal(cell(rows()[0], 'unitPrice').value, '130', 'Last price of this customer');
    set('quote-customer', 11); w.refreshQuoteItemPrices();
    pick(rows()[0], 'kaynaklı');
    assert.deepEqual([cell(rows()[0], 'unit').value, cell(rows()[0], 'unitPrice').value], ['adet', '600'], 'A line written once appears in the list');
    type(rows()[0], 'unit', 'KG');
    assert.equal(cell(rows()[0], 'unitPrice').value, '');
    const names = w.getQuoteItemSuggestions('11', true).filter(entry => entry.group === 'Stoktan malzeme').map(entry => entry.label);
    assert(names.some(name => name.startsWith('Emanet sac')));
    assert(!w.getQuoteItemSuggestions('10', true).some(entry => entry.label.startsWith('Emanet sac')), 'Another customer\'s sheet is never offered');

    // --- Keyboard use of the list ---
    w.startNewQuote(); set('quote-customer', 10);
    const name = cell(rows()[0], 'name');
    name.value = 'nak'; w.openQuoteItemSuggestions(name);
    const key = value => name.dispatchEvent(new w.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
    key('ArrowDown'); key('Enter');
    assert.deepEqual([cell(rows()[0], 'name').value, cell(rows()[0], 'quantity').readOnly], ['Nakliye', true]);

    // --- Input checks ---
    const rejected = (fields, pattern) => {
        w.startNewQuote(); set('quote-customer', 10);
        Object.entries(fields).forEach(([field, value]) => type(rows()[0], field, value));
        const before = db().teklifler.length;
        w.saveQuote();
        assert.equal(db().teklifler.length, before);
        assert.match(alerts.at(-1), pattern);
    };
    rejected({}, /En az bir satır/);
    rejected({ unitPrice: 100, quantity: 1 }, /ürün veya hizmet adını/);
    rejected({ name: 'A', unitPrice: 100 }, /miktar sıfırdan büyük/);
    rejected({ name: 'A', quantity: 1, unitPrice: 'abc' }, /sıfır veya daha büyük sayılar/);
    rejected({ name: 'A', quantity: 1, unitPrice: 0 }, /toplamı sıfırdan büyük/);

    // --- An older one-type quote opens as lines with the same total ---
    w.eval(`db.teklifler.push({id:900,teklifNo:'TEK-ESKI',tarih:'01.10.2026',islemTipi:'lazer',customerId:10,customerName:'Yapıser',description:'Eski iş',minutes:30,rate:100,stokId:5,stokQty:1,materialKg:105.98,materialKgPrice:50,operationCost:3000,materialCost:5299,subTotalBeforeDiscount:8299,discountPercent:0,discountAmount:0,subTotal:8299,taxRate:20,tax:1659.8,total:9958.8})`);
    w.loadQuote(900);
    assert.equal(d.getElementById('quote-type').value, 'lazer', 'Older quotes still open in their own form');
    w.loadQuoteAsItems(900);
    assert.equal(rows().length, 2);
    const converted = w.saveQuote();
    assert.deepEqual([converted.islemTipi, converted.total, converted.quoteItems[1].stockQuantity], ['kalemli', 9958.8, 1], alerts.at(-1));

    // --- Crafted backup lines are cleaned ---
    const cleaned = w.validateAndNormalizeDB({ teklifler: [{ id: 1, islemTipi: 'kalemli', quoteItems: [null, 'x', { name: { a: 1 }, quantity: -5, unit: '<b>', unitPrice: 'on' }] }], isEmirleri: [{ id: 2, islemTipi: 'kalemli', stockLines: 'x' }], bilgiFisleri: [{ id: 3, items: 'x', taxRate: 99 }] });
    assert.deepEqual([cleaned.teklifler[0].quoteItems.length, cleaned.teklifler[0].quoteItems[0].unit, cleaned.teklifler[0].quoteItems[0].amount, cleaned.isEmirleri[0].stockLines.length, cleaned.bilgiFisleri[0].items.length, cleaned.bilgiFisleri[0].taxRate], [1, 'adet', 0, 0, 0, 0]);

    // --- Information slip: written by hand, printed, and without any accounting effect ---
    reset();
    const effects = () => JSON.stringify([db().cariler, db().stoklar, db().islemler, db().kasaHareketleri, db().kasaHesaplari, db().stokHareketleri]);
    const before = effects();
    const slipRows = () => rows(d.getElementById('info-slip-lines'));
    w.openInfoSlipModal();
    set('info-slip-recipient', 'Yapıser'); w.fillInfoSlipPhone();
    assert.equal(d.getElementById('info-slip-phone').value, '0532 111 22 33');
    type(slipRows()[0], 'name', 'Lazer kesim <img src=x>'); type(slipRows()[0], 'quantity', 3); type(slipRows()[0], 'unitPrice', '1.500,50');
    assert.equal(d.getElementById('info-slip-total').textContent, '₺4.501,50');
    w.openQuoteItemSuggestions(cell(slipRows()[0], 'name'));
    assert(!d.getElementById('info-slip-lines').textContent.includes('Stoktan malzeme'), 'A slip never offers stock');
    const slip = w.saveInfoSlip(true);
    assert.match(slip.fisNo, /^BLG-\d{4}-0001$/);
    assert.equal(slip.total, 4501.5);
    page = lastPrint();
    assert.match(page.querySelector('.info-slip-notice').textContent, /mali değeri yoktur, fatura veya fiş yerine geçmez/);
    assert.equal(page.querySelector('.doc-lines img'), null);
    assert(page.querySelector('.doc-lines').textContent.includes('₺4.501,50'));
    w.openInfoSlipModal(slip.id);
    d.getElementById('info-slip-prices').checked = false; set('info-slip-note', 'Teslim edildi');
    w.saveInfoSlip();
    assert.equal(db().bilgiFisleri.length, 1, 'Editing keeps one slip');
    w.printInfoSlip(slip.id);
    page = lastPrint();
    assert(!page.querySelector('.doc-lines').textContent.includes('₺') && !page.querySelector('.totals-block'), 'A slip can be printed without prices');
    w.openInfoSlipModal(slip.id, true);
    d.getElementById('info-slip-prices').checked = true; set('info-slip-tax', 20);
    w.saveInfoSlip();
    assert.deepEqual(plain(db().bilgiFisleri.map(entry => [entry.fisNo.slice(-4), entry.total])), [['0001', 4501.5], ['0002', 5401.8]]);
    w.renderInfoSlips();
    assert.equal(d.querySelectorAll('#info-slip-tbody tr').length, 2);
    assert.equal(d.querySelector('#info-slip-tbody img'), null);
    accept = false; w.deleteInfoSlip(slip.id); assert.equal(db().bilgiFisleri.length, 2);
    accept = true; w.deleteInfoSlip(slip.id); assert.equal(db().bilgiFisleri.length, 1);
    assert.equal(effects(), before, 'Customers, stock and cash are untouched');
    assert.equal(w.validateAndNormalizeDB(db()).bilgiFisleri[0].total, 5401.8);

    dom.window.close();
    console.log('Itemized quotes: free lines, units, agreed totals, suggestions, multi-sheet reservation, delivery, cancellation, cutting, invoicing, older quotes, crafted data and information slips passed.');
})().catch(error => { console.error(error); process.exit(1); });
