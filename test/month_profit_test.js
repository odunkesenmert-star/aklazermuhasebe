// 1.22.0 Aylık Kâr: tekrar eden giderler, sac maliyeti, ayın kârı ve masrafı çıkarmak için gereken iş.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://month-profit.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [], asked = [];
    let answer = true;
    w.alert = message => alerts.push(String(message));
    w.confirm = message => { asked.push(String(message)); return answer; };
    w.console.warn = () => {};
    const script = d.createElement('script');
    script.textContent = fs.readFileSync('app.js', 'utf8');
    d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));

    const db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value)), $ = id => d.getElementById(id);
    const now = new Date(), pad = value => String(value).padStart(2, '0');
    const key = delta => { const date = new Date(now.getFullYear(), now.getMonth() + delta, 1); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`; };
    const day = (month, number) => `${pad(number)}.${month.slice(5)}.${month.slice(0, 4)}`;
    const M = key(0), P = key(-1), today = w.formatTRDate(now);
    const reset = () => { w.eval(`db=createEmptyDatabase();
        db.cariler=[{id:10,kodu:'CAR-0010',adi:'Örnek Müşteri',bakiye:0,ledgerOpeningBalance:0},{id:11,kodu:'CAR-0011',adi:'Örnek Tedarikçi',cariTuru:'tedarikci',bakiye:0,ledgerOpeningBalance:0}];
        db.kasaHesaplari[0].bakiye=50000;db.kasaHesaplari[0].ledgerOpeningBalance=50000;`); alerts.length = 0; asked.length = 0; };
    const kasa = () => db().kasaHesaplari[0];
    const order = (id, items, extra = {}) => {
        const quoteItems = items.map(w.calculateQuoteItem), total = quoteItems.reduce((sum, item) => sum + item.amount, 0);
        db().isEmirleri.push({ id, orderNo: `EMR-${id}`, tarih: day(M, 1), hazirTarihi: `${day(M, 1)} 10:00:00`, durum: 'Hazır', customerId: 10, customerName: 'Örnek Müşteri', islemTipi: 'kalemli', quoteItems, subTotal: total, taxRate: 0, tax: 0, total, ...extra });
        const saved = db().isEmirleri.at(-1); w.applyOrderProfitability(saved, {}, extra.costStatus || 'Tahmini'); return saved;
    };
    const month = (value = M) => w.getMonthProfit(value);
    const show = (value = M) => { w.renderMonthProfit(); $('monthprofit-month').value = value; w.renderMonthProfit(); };
    const text = id => $(id).textContent.replace(/\s+/g, ' ').trim();
    const fixed = (extra = {}) => { const item = w.normalizeFixedExpense({ id: 900 + db().sabitGiderler.length, ad: 'Kira', kategori: 'Kira', tutar: 12000, kdvOrani: 0, gun: 1, baslangicAy: M, ...extra }); db().sabitGiderler.push(item); return item; };

    console.log('An empty shop: nothing is called a profit');
    reset(); show();
    assert.match(text('monthprofit-verdict'), /henüz kayıt yok/); assert.match(text('monthprofit-fixed-tbody'), /Tekrar eden gider yok/);

    console.log('Sheet cost: written, estimated from the kilo price, or openly unknown');
    order(1, [{ name: 'Lazer Kesim', unit: 'dk', quantity: 100, unitPrice: 50 }, { name: 'Sac', unit: 'KG', quantity: 200, unitPrice: 50 }]);
    let result = month();
    assert.deepEqual([result.sales, result.material, result.unknown, result.estimated], [15000, 0, 1, 0]);
    show(); assert.match(text('monthprofit-warnings'), /1 işin sac maliyeti bilinmiyor/); assert.match(text('monthprofit-verdict'), /hiç gider yazılmamış.*kâr sayılmaz/);
    $('monthprofit-sheet-kg').value = '42,50'; w.saveSheetKgCost();
    assert.equal(db().ayarlar.sacKgMaliyeti, 42.5); result = month();
    assert.deepEqual([result.material, result.unknown, result.estimated], [8500, 0, 1], '200 KG × 42,50');
    $('monthprofit-sheet-kg').value = 'abc'; w.saveSheetKgCost(); assert.equal(db().ayarlar.sacKgMaliyeti, 42.5); assert.match(alerts.pop(), /rakamla/);
    order(2, [{ name: '10 mm sac', unit: 'KG', quantity: 10, mode: 'cost', partsCost: 40, marginPercent: 25 }]);
    assert.equal(month().material, 8900, 'A line with its own cost keeps it: 10 × 40');
    order(3, [{ name: 'Lazer Kesim', unit: 'dk', quantity: 10, unitPrice: 50 }]); order(4, [{ name: 'Sac', unit: 'KG', quantity: 100, unitPrice: 50 }], { costStatus: 'Kesin' });
    result = month(); assert.equal(result.material, 8900, 'Customer sheet and a confirmed cost are not guessed'); assert.equal(result.unknown, 0);
    order(5, [{ name: 'Sac', unit: 'KG', quantity: 10, unitPrice: 50 }], { customerId: 'internal', customerName: 'Kendi İşletmem' });
    assert.deepEqual([month().sales, month().material], [result.sales, 9325], 'Own work costs sheet but is no sale');
    order(6, [{ name: 'Sac', unit: 'KG', quantity: 500, unitPrice: 50 }], { durum: 'Beklemede', hazirTarihi: '' }); order(7, [{ name: 'Sac', unit: 'KG', quantity: 500, unitPrice: 50 }], { durum: 'İptal' });
    assert.equal(month().jobs.length, 5, 'Only finished work counts');
    db().ayarlar.karlilik.makineDakikaMaliyeti = 30; w.applyOrderProfitability(db().isEmirleri[0], {}, 'Tahmini');
    assert.equal(month().material, 9325, 'Machine time is not taken off twice');

    console.log('A new repeating expense: checked, saved, expected');
    reset(); const open = $('monthprofit-month');
    show(); w.openFixedExpenseModal(); w.saveFixedExpense(); assert.equal(db().sabitGiderler.length, 0, 'Empty form is refused');
    const fill = values => Object.entries(values).forEach(([name, value]) => { $(`fixed-expense-${name}`).value = value; });
    fill({ name: 'Elektrik', category: 'Elektrik Faturası', amount: '6.000', tax: '20', day: '32' }); w.saveFixedExpense(); assert.equal(db().sabitGiderler.length, 0, 'There is no 32nd');
    fill({ day: '31' }); const power = w.saveFixedExpense(); assert(power);
    assert.deepEqual([power.tutar, power.kdvOrani, power.gun, power.baslangicAy, power.nakitsiz], [6000, 20, 31, M, false]);
    assert.equal(db().giderler.length, 0); assert.equal(kasa().bakiye, 50000, 'Writing it down pays nothing');
    result = month(); assert.deepEqual([result.expenses, result.waiting, result.profit], [5000, 5000, -5000], 'VAT is left out');
    assert.equal(w.getFixedExpenseDate(power, '2027-02').getDate(), 28);
    assert.match(text('monthprofit-verdict'), /Masrafı çıkarmak için.*5\.000,00.*daha lazım/);

    console.log('Paying opens the filled expense window; the real amount replaces the estimate');
    w.payFixedExpense(power.id, M);
    assert.equal($('input-gider-tutar').value, '6000'); assert.equal($('input-gider-kategori').value, 'Elektrik Faturası'); assert.match($('input-gider-aciklama').value, /^Elektrik · /);
    $('input-gider-tutar').value = '7200'; $('input-gider-kasa').value = String(kasa().id); w.updateExpenseTaxPreview(); w.saveGider();
    const bill = db().giderler[0]; assert.deepEqual([bill.sabitGiderId, bill.sabitGiderAy, bill.tutar], [power.id, M, 7200]);
    assert.equal(kasa().bakiye, 42800); result = month(); assert.deepEqual([result.expenses, result.waiting, result.other.length], [6000, 0, 0], 'Counted once');
    show(); assert.match(text('monthprofit-fixed-tbody'), /Ödendi/); w.payFixedExpense(power.id, M); assert.match(alerts.pop(), /zaten kaydedildi/);
    w.openGiderModal(bill.id); $('input-gider-tutar').value = '6000'; w.updateExpenseTaxPreview(); w.saveGider();
    assert.deepEqual([bill.sabitGiderId, month().expenses], [power.id, 5000], 'Editing keeps the link');
    // Opening the payment and giving up must not mark the next ordinary expense.
    db().sabitGiderler.push(w.normalizeFixedExpense({ id: 950, ad: 'Kira', kategori: 'Kira', tutar: 12000, gun: 1, baslangicAy: M }));
    w.payFixedExpense(950, M); w.closeModal('modal-gider'); w.openGiderModal();
    $('input-gider-kategori').value = 'Yemek / Mutfak'; $('input-gider-tutar').value = '1200'; $('input-gider-kasa').value = String(kasa().id); w.updateExpenseTaxPreview(); w.saveGider();
    assert.equal(db().giderler.at(-1).sabitGiderId, undefined); result = month(); assert.equal(result.other.length, 1); assert.equal(result.expenses, 5000 + 12000 + 1000);
    w.deleteGider(bill.id); assert.equal(month().fixed.find(row => row.item.id === power.id).paid.length, 0, 'A deleted payment is awaited again');

    console.log('Paid on the 4th of the next month, it still belongs to its own month');
    db().giderler = [{ id: 1, tarih: day(M, 1), kategori: 'Kira', tutar: 12000, matrah: 12000, sabitGiderId: 950, sabitGiderAy: P }]; db().sabitGiderler = []; 
    assert.equal(month(P).expenses, 12000); assert.equal(month(M).expenses, 0);

    console.log('This month there is none; removing keeps the past');
    reset(); const rent = fixed({ baslangicAy: key(-2) }); w.skipFixedExpense(rent.id, M, true); assert.equal(month().expenses, 0); assert.equal(month(P).expenses, 12000);
    show(); assert.match(text('monthprofit-fixed-tbody'), /Bu ay yok/); w.skipFixedExpense(rent.id, M, false); assert.equal(month().expenses, 12000);
    answer = false; w.endFixedExpense(rent.id, M); assert.equal(rent.bitisAy, ''); answer = true; w.endFixedExpense(rent.id, M);
    assert.equal(rent.bitisAy, P); assert.equal(month().expenses, 0); assert.equal(month(P).expenses, 12000);
    const fresh = fixed(); w.endFixedExpense(fresh.id, M); assert.equal(db().sabitGiderler.length, 1, 'One that never ran is simply gone');

    console.log('Non-cash share, wages, purchase invoices');
    reset(); fixed({ ad: 'Makine payı', tutar: 3000, nakitsiz: true });
    assert.deepEqual([month().expenses, month().waiting], [3000, 0]); w.payFixedExpense(900, M); assert.match(alerts.pop(), /zaten/);
    db().personeller = [{ id: 70, ad: 'Örnek Usta', maas: 20000 }]; db().personelPuantajlari = [{ id: 71, personelId: 70, donem: M, netMaas: 20000, odendi: false }];
    assert.deepEqual([month().expenses, month().waiting], [23000, 20000]);
    db().personelPuantajlari[0].odendi = true; db().giderler.push({ id: 72, tarih: day(key(1), 3), kategori: 'Personel Maaşı', tutar: 20000, kaynak: 'personel-maas', puantajId: 71 });
    assert.deepEqual([month().expenses, month().waiting, month(key(1)).other.length], [23000, 0, 0], 'A wage belongs to its period');
    db().faturalar = [{ id: 80, tur: 'alinan', faturaNo: 'A-1', cariId: 11, firma: 'Örnek Tedarikçi', matrah: 1000, kdvOrani: 20, kdvTutari: 200, tutar: 1200, tarih: day(M, 1), faturaTarihi: day(M, 1) }];
    show(); assert.equal(month().expenses, 23000); assert.match(text('monthprofit-other-tbody'), /gider sayılmıyor/);
    w.togglePurchaseAsExpense(80); assert.equal(month().expenses, 24000); assert.match(text('monthprofit-other-tbody'), /gider sayılıyor/); w.togglePurchaseAsExpense(80); assert.equal(month().expenses, 23000);

    console.log('Verdict: how much work is still needed, what a minute costs');
    order(1, [{ name: 'Lazer Kesim', unit: 'dk', quantity: 100, unitPrice: 50 }]);
    show(); assert.match(text('monthprofit-verdict'), /18\.000,00 daha lazım.*50,00 üzerinden yaklaşık 360 dk/);
    assert.match(text('monthprofit-summary'), /Bir dakikanın gideri₺230,00/);
    order(2, [{ name: 'Lazer Kesim', unit: 'dk', quantity: 400, unitPrice: 50 }]); show(); assert.match(text('monthprofit-verdict'), /Masraf çıktı, ₺2\.000,00 kaldı/);
    assert.match(text('monthprofit-months-tbody'), /25\.000,00/);

    console.log('Invoices without a job, and one that belongs to a job');
    db().faturalar.push({ id: 81, tur: 'kesilen', faturaNo: 'K-1', cariId: 10, firma: '<b>x</b>', matrah: 4000, kdvOrani: 20, kdvTutari: 800, tutar: 4800, tarih: day(M, 1), faturaTarihi: day(M, 1), documentSnapshot: { version: 1, items: [{ title: 'Sac', quantity: 50, unit: 'KG', unitPrice: 80, amount: 4000 }] } },
        { id: 82, tur: 'kesilen', faturaNo: 'K-2', cariId: 10, firma: 'Örnek Müşteri', orderId: 1, matrah: 5000, kdvTutari: 0, tutar: 5000, tarih: day(M, 1), faturaTarihi: day(M, 1) });
    db().ayarlar.sacKgMaliyeti = 40; result = month(); assert.deepEqual([result.sales, result.material, result.jobs.length], [29000, 2000, 3]);
    show(); assert.equal(d.querySelector('#monthprofit-jobs-tbody b'), null, 'Names are shown as text');

    console.log('The dashboard reminds, and stops once paid');
    reset(); w.renderDashboard(); assert.equal($('dashboard-alert-fixed').hidden, true);
    fixed({ ad: 'Elektrik', gun: now.getDate() }); w.renderDashboard();
    assert.equal($('dashboard-alert-fixed').hidden, false); assert.equal(text('dash-fixed-detail'), 'Elektrik bugün');
    db().giderler.push({ id: 5, tarih: today, tutar: 12000, matrah: 12000, sabitGiderId: 900, sabitGiderAy: M }); w.renderDashboard(); assert.equal($('dashboard-alert-fixed').hidden, true);
    const at = (item, y, m, dd) => { db().giderler = []; db().sabitGiderler = [w.normalizeFixedExpense(item)]; return plain(w.getFixedExpensesDue(new Date(y, m - 1, dd))).map(row => [row.month, row.state, row.daysLeft]); };
    const bill4 = { id: 1, ad: 'Elektrik', tutar: 1, gun: 4, baslangicAy: '2027-01' };
    assert.deepEqual(at(bill4, 2026, 12, 29), []); assert.deepEqual(at({ ...bill4, gun: 1 }, 2026, 12, 30), [['2027-01', 'soon', 2]], 'Seen from the month before');
    assert.deepEqual(at(bill4, 2027, 1, 1), [['2027-01', 'soon', 3]]); assert.deepEqual(at(bill4, 2027, 1, 9), [['2027-01', 'late', -5]]);
    assert.deepEqual(at(bill4, 2027, 2, 2), [['2027-01', 'late', -29], ['2027-02', 'soon', 2]]);

    console.log('Backup round trip, damaged values and an older data file');
    const old = plain(w.createEmptyDatabase()); delete old.sabitGiderler; assert.deepEqual(plain(w.validateAndNormalizeDB(old).sabitGiderler), []);
    const saved = plain(w.validateAndNormalizeDB({ ...plain(w.createEmptyDatabase()), sabitGiderler: [{ id: 5, ad: '<i>Kira</i>', tutar: 100, gun: 45, baslangicAy: '2027-13', atlananAylar: ['2027-01', 'x', '2027-01'], nakitsiz: 'evet' }] })).sabitGiderler[0];
    assert.deepEqual([saved.gun, saved.baslangicAy, saved.atlananAylar, saved.nakitsiz, saved.kategori], [31, '', ['2027-01'], false, 'Diğer']);
    assert.deepEqual(plain(w.validateAndNormalizeDB({ ...plain(w.createEmptyDatabase()), sabitGiderler: [saved] })).sabitGiderler[0], saved);
    assert(d.querySelector('[data-target="monthprofit"]')); assert(open);
    assert.deepEqual(alerts, []);
    console.log('month_profit_test: tamam');
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
