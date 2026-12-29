// 1.12.0 iş takibi: teslim tarihi ve gecikme, "Hazır" aşaması, gerçek makine süresi, teslim fişi.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://order-tracking.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [];
    w.alert = message => alerts.push(String(message));
    // The app keeps the confirm it finds while loading, so the answer is a variable here.
    const asked = []; let answer = true; w.confirm = message => { asked.push(message); return answer; };
    w.console.warn = () => {};
    const script = d.createElement('script');
    script.textContent = fs.readFileSync('app.js', 'utf8');
    d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));

    const db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value));
    const set = (id, value) => { const el = d.getElementById(id); el.value = String(value); return el; };
    const day = offset => { const date = new Date(); date.setDate(date.getDate() + offset); return w.formatTRDate(date); };
    const iso = offset => { const [a, b, c] = day(offset).split('.'); return `${c}-${b}-${a}`; };
    const order = id => db().isEmirleri.find(item => item.id === id);
    const rows = () => [...d.querySelectorAll('#orders-tbody tr')].map(row => row.textContent.match(/EMR-\d+/)?.[0]).filter(Boolean);
    const options = () => [...d.getElementById('input-order-status').options].map(option => option.value);
    const lastPrint = () => new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document;
    const slipRows = () => [...d.querySelectorAll('#delivery-slip-lines [data-slip-line]')].map(row => [...row.querySelectorAll('[data-field]')].map(el => el.value));

    console.log('Promised days: words on the quote become a date');
    const friday = new Date(2026, 11, 18);
    const term = text => w.getDueDateFromTerm(text, friday);
    assert.deepEqual(['5 iş günü', '3-5 iş günü', '5-7 gün', '1 hafta', '1 İŞ GÜNÜ', '10 gün içinde'].map(term), ['25.12.2026', '25.12.2026', '25.12.2026', '25.12.2026', '21.12.2026', '28.12.2026']);
    assert.deepEqual(['', undefined, 'Stoktan hemen', 'Görüşülecek', '0 gün', '999 gün'].map(term), ['', '', '', '', '', '']);
    assert.deepEqual(['31.02.2026', '1.5.2026', 'yarın', '<b>', null].map(w.normalizeOrderDueDate), ['', '01.05.2026', '', '', '']);

    console.log('Late, today, tomorrow, ready and closed');
    const due = (durum, terminTarihi, extra) => { const result = w.getOrderDue({ durum, terminTarihi, ...extra }); return [result.state, result.label]; };
    assert.deepEqual(due('Üretimde', day(-3)), ['late', '3 gün gecikti']);
    assert.deepEqual(due('Beklemede', day(0)), ['today', 'Bugün']);
    assert.deepEqual(due('Beklemede', day(1)), ['soon', 'Yarın']);
    assert.deepEqual(due('Beklemede', day(9)), ['planned', '9 gün kaldı']);
    assert.deepEqual(due('Beklemede', ''), ['none', 'Tarih yok']);
    assert.deepEqual(due('Hazır', day(-3), { hazirTarihi: `${day(-2)} 09:00:00` }), ['ready', '2 gündür bekliyor'], 'A finished job is not late');
    assert.deepEqual(due('Teslim Edildi', day(-3), { teslimTarihi: day(-1) }), ['closed', '2 gün geç teslim']);
    assert.deepEqual(due('Teslim Edildi', day(3), { teslimTarihi: day(-1) }), ['closed', 'Teslim edildi']);
    assert.equal(due('İptal', day(-3))[0], 'closed');

    w.eval(`db=createEmptyDatabase();
        db.ayarlar.karlilik={makineDakikaMaliyeti:10,iscilikSaatMaliyeti:0};
        db.cariler=[{id:10,kodu:'CAR-0010',adi:'Örnek Müşteri',bakiye:0,ledgerOpeningBalance:0,tel:'0532 111 22 33'}];
        db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'ST37',mm:3,en:1500,boy:3000,ebat:'1500x3000',miktar:10,kg:1059.8,maliyet:40,sahibiTipi:'biz',sahibi:'Biz'}];
        db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:10,onceki:0,sonraki:10},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:1059.8,onceki:0,sonraki:1059.8}];`);
    const parts = [{ name: 'flanş', quantity: 40 }, { name: '<b>kapak</b>', quantity: 12 }];
    const add = (id, extra) => {
        db().isEmirleri.push({ id, orderNo: `EMR-${id}`, tarih: day(-10), customerId: 10, customerName: 'Örnek Müşteri', description: 'Parça kesimi', islemTipi: 'kalemli', durum: 'Beklemede', subTotal: 6000, taxRate: 0, tax: 0, total: 6000,
            quoteItems: [w.calculateQuoteItem({ name: 'Lazer Kesim 3 mm', unit: 'dk', quantity: 50, unitPrice: 120, note: '52 parça', parts })], ...extra });
        const added = order(id); w.applyOrderProfitability(added, {}, 'Tahmini'); return added;
    };
    add(1, { terminTarihi: day(-2) }); add(2, { terminTarihi: day(0), durum: 'Üretimde' }); add(3, { terminTarihi: day(5) }); add(4, { terminTarihi: day(-6), durum: 'Üretimde' }); add(5, {});

    console.log('The list: filters, order, counts and the dashboard card');
    w.renderOrders();
    assert.deepEqual(rows(), ['EMR-5', 'EMR-4', 'EMR-3', 'EMR-2', 'EMR-1'], 'The plain list stays newest first');
    w.setOrderListFilter('late'); assert.deepEqual(rows(), ['EMR-4', 'EMR-1'], 'The latest one is on top');
    assert.deepEqual(plain(w.getFilteredOrdersForReport().map(item => item.id)).sort(), [1, 4], 'Print and Excel take the same list');
    w.setOrderListFilter('approved'); assert.deepEqual(rows(), ['EMR-4', 'EMR-1', 'EMR-2', 'EMR-3', 'EMR-5'], 'Jobs without a date come last; an older "Üretimde" record counts as approved');
    w.setOrderListFilter('ready'); assert.match(d.getElementById('orders-tbody').textContent, /Bu listede iş emri yok/);
    w.setOrderListFilter('all');
    assert.deepEqual([...d.querySelectorAll('#orders-stage-filters span')].map(span => span.textContent), ['5', '0', '5', '0', '0', '2', '1']);
    assert.deepEqual([...d.querySelectorAll('#orders-stage-filters button')].map(button => button.firstChild.textContent.trim()), ['Tümü', 'Fiyat verildi', 'Onaylandı, kesilecek', 'Kesildi, teslim bekliyor', 'Teslim edildi', 'Geciken', 'Bugün yetişecek']);
    assert(!/Beklemede|Üretimde|Hazır/.test(d.getElementById('orders-tbody').textContent), 'Only the names of the four steps are shown');
    set('orders-search', 'onaylandı'); w.renderOrders(); assert.equal(rows().length, 5); set('orders-search', ''); w.renderOrders();
    assert.equal(d.querySelectorAll('#view-orders thead th').length, d.querySelector('#orders-tbody tr').children.length);

    console.log('A given price waits in the same list until the customer answers');
    const addQuote = (id, extra) => { db().teklifler.push({ id, teklifNo: `TEK-${id}`, tarih: day(0), durum: 'Beklemede', islemTipi: 'kalemli', customerId: 10, customerName: 'Örnek Müşteri', description: 'Daire kesimi', subTotal: 900, taxRate: 0, tax: 0, total: 900,
        quoteItems: [w.calculateQuoteItem({ name: 'Lazer Kesim 5 mm', unit: 'dk', quantity: 15, unitPrice: 60 })], ...extra }); return db().teklifler.at(-1); };
    // Id 3 is also the id of a work order.
    const waiting = addQuote(3), reopened = addQuote(702, { durum: 'Revize Edildi' }); addQuote(703, { durum: 'Reddedildi' }); addQuote(704, { durum: 'Onaylandı', orderId: 1, orderNo: 'EMR-1' });
    const listText = () => d.getElementById('orders-tbody').textContent, chip = text => [...d.querySelectorAll('#orders-stage-filters button')].find(button => button.textContent.includes(text));
    const shown = JSON.stringify(db()); w.renderOrders();
    assert.equal(chip('Tümü').querySelector('span').textContent, '7'); assert.equal(chip('Fiyat verildi').querySelector('span').textContent, '2');
    assert.equal(chip('kesilecek').querySelector('span').textContent, '5', 'A price is not a job to cut');
    chip('Fiyat verildi').click();
    assert.deepEqual([...d.querySelectorAll('#orders-tbody tr')].map(row => row.querySelector('.order-code-button').textContent), ['TEK-702', 'TEK-3']);
    assert.match(listText(), /Müşteri cevabı bekleniyor.*Fiyat Verildi.*Onayladı.*Vazgeçti/s); assert(!/Kârlılık|İş Takibi|Kesildi/.test(listText()));
    assert.equal(d.querySelectorAll('#orders-tbody .order-steps i.is-done').length, 2, 'One of four steps each');
    assert.equal(JSON.stringify(db()), shown, 'Showing the list stores nothing');
    const prints = d.querySelectorAll('.print-preview-frame').length;
    w.toggleReportSelection('orders', 'teklif-3', true); assert.equal(d.querySelector('#orders-print-button span').textContent, 'Teklifi Yazdır');
    w.printList('orders'); assert.equal(d.querySelectorAll('.print-preview-frame').length, prints + 1); assert.match(lastPrint().body.textContent, /TEK-3/);
    w.toggleReportSelection('orders', 'teklif-3', false);
    const button = (row, text) => [...d.querySelectorAll('#orders-tbody tr')].find(tr => tr.textContent.includes(row)).querySelector(`button[onclick^="${text}"]`);
    answer = false; button('TEK-3', 'approve').click(); assert.equal(db().isEmirleri.length, 5, 'No answer, no job'); assert.match(asked.at(-1), /TEK-3.*900,00.*onayladı mı/s);
    answer = true; button('TEK-702', 'decline').click(); assert.equal(reopened.durum, 'Reddedildi'); assert.equal(chip('Fiyat verildi').querySelector('span').textContent, '1');
    button('TEK-3', 'approve').click(); assert.equal(waiting.durum, 'Onaylandı'); assert.equal(db().isEmirleri.length, 6); assert.equal(db().isEmirleri[5].quoteId, 3); assert.equal(order(3).orderNo, 'EMR-3', 'The job with the same id is untouched');
    assert.equal(chip('Fiyat verildi').querySelector('span').textContent, '0');

    console.log('The green button asks first; "only a price" saves the quote without a job');
    const fill = price => { w.startNewQuote(); set('quote-customer', 10); set('quote-type', 'kalemli'); w.updateQuoteTypeUI(); w.setQuoteItems(d.getElementById('quote-item-lines'), [{ name: 'Daire', unit: 'adet', quantity: 1, unitPrice: price }]); w.calculateQuote(); };
    const counts = () => [db().teklifler.length, db().isEmirleri.length], [q0, o0] = counts();
    fill(700); answer = false; d.getElementById('btn-approve-quote').click();
    assert.match(asked.at(-1), /Örnek Müşteri.*840,00.*onayladı mı/s); assert.deepEqual(counts(), [q0 + 1, o0]); assert.equal(db().teklifler.at(-1).durum, 'Beklemede');
    fill(800); answer = true; d.getElementById('btn-approve-quote').click(); assert.deepEqual(counts(), [q0 + 2, o0 + 1]); assert.equal(db().teklifler.at(-1).durum, 'Onaylandı');
    const askedBefore = asked.length; fill(810); set('quote-customer', 'internal'); d.getElementById('btn-approve-quote').click();
    assert.equal(asked.length, askedBefore, 'Own work has no customer to ask'); assert.deepEqual(counts(), [q0 + 3, o0 + 2]);
    db().teklifler = []; db().isEmirleri.splice(5); alerts.length = 0; w.setOrderListFilter('all');

    w.renderDashboard();
    assert.equal(d.getElementById('dashboard-alert-orders').hidden, false);
    assert.equal(d.getElementById('dash-order-due-detail').textContent, '2 gecikti · 1 bugün yetişecek');
    assert.match(d.querySelector('#dashboard-pending-tbody tr').textContent, /6 gün gecikti/);
    assert.deepEqual(plain(w.getAttentionOrders().map(item => item.id)), [4, 1, 2, 3, 5]);
    set('orders-search', 'bulunmayan'); w.openUrgentOrders();
    assert.deepEqual(rows(), ['EMR-4', 'EMR-1'], 'An old search does not hide the late jobs');
    w.setOrderListFilter('all');

    console.log('Due date and real minutes are saved without changing the stage or the price');
    const job = order(3), before = plain(job);
    assert.equal(job.costMachineMinutes, 50);
    w.openOrderStatusModal(3);
    assert.deepEqual(options(), ['Beklemede', 'Hazır', 'Teslim Edildi', 'İptal']);
    assert.deepEqual([...d.getElementById('input-order-status').options].map(option => option.textContent), ['Onaylandı', 'Kesildi', 'Teslim Edildi', 'İptal']);
    assert.equal(d.getElementById('input-order-due').value, iso(5));
    assert.match(d.getElementById('order-minutes-hint').textContent, /Teklifte 50 dk/);
    set('input-order-minutes', 65); w.updateOrderTimeHint();
    assert.equal(d.getElementById('order-minutes-hint').textContent, 'Teklifte 50 dk, gerçekte 65 dk · 15 dk uzun (%30)');
    set('input-order-due', iso(2)); w.updateOrderStatus();
    assert.deepEqual([job.durum, job.terminTarihi, job.gercekSureDk, job.costMachineMinutes, job.costMachine], ['Beklemede', day(2), 65, 65, 650]);
    assert.equal(job.grossProfit, before.grossProfit - 150);
    assert.deepEqual([job.total, job.quoteItems[0].quantity, job.costStatus], [6000, 50, 'Tahmini'], 'The customer still pays the quote');
    assert.match(JSON.stringify(db().denetimKayitlari.at(-1)), /Gerçek süre/);
    const historyLength = db().denetimKayitlari.length;
    w.openOrderStatusModal(3); w.updateOrderStatus();
    assert.equal(db().denetimKayitlari.length, historyLength, 'Nothing changed, nothing recorded');
    w.openOrderStatusModal(3); set('input-order-minutes', -4); alerts.length = 0; w.updateOrderStatus();
    assert.match(alerts.at(-1), /dakika olarak/); assert.equal(job.gercekSureDk, 65);
    w.openOrderStatusModal(3); set('input-order-minutes', ''); w.updateOrderStatus();
    assert.deepEqual([job.gercekSureDk, job.costMachineMinutes, job.grossProfit], [undefined, 50, before.grossProfit], 'Clearing the box returns to the estimate');
    w.openOrderProfitability(3);
    set('input-profit-machine-minutes', 40); w.saveOrderProfitability();
    assert.deepEqual([job.gercekSureDk, job.costMachineMinutes, job.costStatus], [40, 40, 'Kesin'], 'Both windows keep the same minutes');

    console.log('Ready: stock stays reserved, can go back, leaves no debt');
    db().isEmirleri.push({ id: 6, orderNo: 'EMR-6', tarih: day(0), customerId: 10, customerName: 'Örnek Müşteri', description: 'Sac', islemTipi: 'lazer', durum: 'Üretimde', minutes: 30, stokId: 5, stokQty: 3, total: 1000, subTotal: 1000 });
    const sheet = db().stoklar[0], cari = db().cariler[0];
    const move = (id, status) => { w.openOrderStatusModal(id); set('input-order-status', status); w.updateOrderStatus(); };
    assert.equal(w.getAvailableStockQuantity(sheet), 7);
    move(6, 'Hazır');
    assert.deepEqual([order(6).durum, w.getAvailableStockQuantity(sheet), sheet.miktar, cari.bakiye], ['Hazır', 7, 10, 0]);
    assert(order(6).hazirTarihi);
    assert.deepEqual((w.openOrderStatusModal(6), options()), ['Hazır', 'Beklemede', 'Teslim Edildi', 'İptal']);
    move(6, 'Beklemede'); assert.deepEqual([order(6).durum, order(6).hazirTarihi], ['Beklemede', undefined]);
    // The row offers the next step; the window opens with it chosen and saves nothing by itself.
    const nextButton = () => [...d.querySelectorAll('#orders-tbody tr')].find(row => row.textContent.includes('EMR-6')).querySelector('.order-next-step');
    assert.equal(nextButton().textContent, 'Kesildi'); nextButton().click();
    assert.deepEqual([d.getElementById('input-order-status').value, order(6).durum], ['Hazır', 'Beklemede']); w.updateOrderStatus();
    assert.equal(nextButton().textContent, 'Teslim Et'); assert.equal([...d.querySelectorAll('#orders-tbody tr')].find(row => row.textContent.includes('EMR-6')).querySelectorAll('.order-steps .is-done').length, 3);
    move(6, 'Beklemede');
    move(6, 'Hazır'); w.setOrderListFilter('ready'); assert.deepEqual(rows(), ['EMR-6']); w.setOrderListFilter('all');

    w.__AKLAZER_REAL_CONFIRM__ = true;
    console.log('Delivery: cancelling the question changes nothing, delivering keeps the minutes');
    w.openOrderStatusModal(6); set('input-order-status', 'Teslim Edildi'); set('input-order-minutes', 45); w.updateOrderStatus();
    const pause = () => new Promise(resolve => setTimeout(resolve, 30));
    await pause(); d.getElementById('confirm-cancel').click(); await pause();
    assert.deepEqual([order(6).durum, order(6).gercekSureDk, sheet.miktar, cari.bakiye], ['Hazır', undefined, 10, 0]);
    w.closeModal('modal-order-status');
    w.openOrderStatusModal(6); set('input-order-status', 'Teslim Edildi'); set('input-order-minutes', 45); w.updateOrderStatus();
    await pause(); d.getElementById('confirm-accept').click(); await pause();
    assert.deepEqual([order(6).durum, order(6).gercekSureDk, order(6).costMachineMinutes, sheet.miktar, cari.bakiye], ['Teslim Edildi', 45, 45, 7, 1000]);
    assert.match(d.body.textContent, /Teslim fişi hazırla/);
    w.__AKLAZER_REAL_CONFIRM__ = false;

    console.log('Delivery slip: real parts, no prices, checked before printing');
    w.openDeliverySlip(1);
    assert.deepEqual(slipRows(), [['flanş', '40', 'adet'], ['<b>kapak</b>', '12', 'adet']]);
    assert.equal(d.getElementById('delivery-slip-total').textContent, '52 adet');
    w.addDeliverySlipLine(); assert.equal(slipRows().length, 3);
    d.querySelectorAll('#delivery-slip-lines [data-field="ad"]')[2].value = 'Eksik'; alerts.length = 0; w.saveDeliverySlip();
    assert.match(alerts.at(-1), /3\. satırda miktarı/); assert.equal(order(1).teslimFisi, undefined);
    w.removeDeliverySlipLine(d.querySelectorAll('#delivery-slip-lines .btn')[2]);
    set('delivery-slip-receiver', 'Ali <i>Usta</i>'); set('delivery-slip-note', 'Kalan 5 adet haftaya');
    w.saveDeliverySlip();
    const page = lastPrint(), text = page.body.textContent;
    assert.match(text, /Teslim Fişi/); assert.match(text, /EMR-1/); assert.match(text, /flanş/); assert.match(text, /<b>kapak<\/b>/); assert.match(text, /52 adet/); assert.match(text, /Kalan 5 adet haftaya/);
    assert.match(text, /irsaliyesi yerine geçmez/); assert.doesNotMatch(text, /₺|6\.000/, 'The slip carries no price');
    assert.equal(page.querySelector('.delivery-lines b, .approval-grid i'), null, 'Names are printed as text');
    w.openDeliverySlip(1); assert.equal(d.getElementById('delivery-slip-receiver').value, 'Ali <i>Usta</i>', 'The saved slip opens again');
    assert.deepEqual(plain(w.getDeliverySlipLines({ islemTipi: 'kalemli', quoteItems: [{ name: 'Kesim', unit: 'dk', quantity: 5, unitPrice: 1, note: '1.250 parça · malzeme müşteriden' }, { name: 'Montaj', unit: 'saat', quantity: 2, unitPrice: 1 }, { name: 'Şase', unit: 'adet', quantity: 3, unitPrice: 1 }] })),
        [{ ad: 'Kesim', miktar: 1250, birim: 'adet' }, { ad: 'Şase', miktar: 3, birim: 'adet' }]);
    order(5).durum = 'İptal'; alerts.length = 0; w.openDeliverySlip(5); assert.match(alerts.at(-1), /İptal edilen/);

    console.log('Quote to order, and a round trip through a backup');
    const quote = { id: 90, teklifNo: 'TEK-90', tarih: day(0), customerId: 10, customerName: 'Örnek Müşteri', description: 'x', islemTipi: 'kalemli', teslimSuresi: '3-5 gün', quoteItems: plain(order(1).quoteItems), subTotal: 6000, total: 6000, durum: 'Beklemede' };
    db().teklifler.push(quote);
    const made = w.convertQuoteToOrder(quote);
    const created = db().isEmirleri.at(-1);
    assert.equal(created.terminTarihi, day(5)); assert.deepEqual(plain(created.quoteItems[0].parts), parts, `${made?.orderNo}`);
    const restored = w.normalizeDBRecord('isEmirleri', { ...plain(order(1)), terminTarihi: '<x>', gercekSureDk: '12.5', teslimFisi: { satirlar: 'bozuk' } });
    assert.deepEqual([restored.terminTarihi, restored.gercekSureDk, restored.teslimFisi], ['', 12.5, undefined]);
    assert.deepEqual(plain(w.normalizeDBRecord('isEmirleri', plain(order(1))).teslimFisi), plain(order(1).teslimFisi));
    assert.deepEqual(Array.from(w.buildAccountCheckReport().findings, finding => finding.detail).filter(detail => /stok|cari/i.test(detail)), []);
    console.log('order_tracking_test: tamam');
    dom.window.close(); process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
