// Aylık KDV: satış ve alış KDV'si, devreden, tekrar eden belge, yalnız KDV kaydı ve gelen kayıtlar.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const dom = new JSDOM(fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'http://kdv.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [];
    w.alert = message => { alerts.push(String(message)); }; w.confirm = () => true; w.console.warn = () => {};
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));
    const $ = id => d.getElementById(id), db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value)), text = id => $(id).textContent.replace(/\s+/g, ' ');
    const now = new Date(), key = delta => w.getWorkMonthKey(w.formatTRDate(new Date(now.getFullYear(), now.getMonth() + delta, 1))), M = key(0), P = key(-1), PP = key(-2), on = month => `01.${month.slice(5)}.${month.slice(0, 4)}`;
    let next = 100;
    const reset = () => { w.eval(`db=createEmptyDatabase();db.cariler=[{id:1,kodu:'C-1',adi:'Deneme Alıcı',bakiye:0,ledgerOpeningBalance:0},{id:2,kodu:'C-2',adi:'Deneme Satıcı',cariTuru:'tedarikci',bakiye:-700,ledgerOpeningBalance:-700}]`); alerts.length = 0; };
    const invoice = (tur, month, tax, extra = {}) => db().faturalar.push({ id: ++next, tur, faturaNo: `F-${next}`, cariId: tur === 'alinan' ? 2 : 1, firma: tur === 'alinan' ? 'Deneme Satıcı' : 'Deneme Alıcı', matrah: tax * 5, kdvOrani: 20, kdvTutari: tax, tutar: tax * 6, tarih: on(month), ...extra });
    const vat = month => { const { sales, purchases, carryIn, payable, carryOut } = plain(w.getMonthVat(month)); return [sales, purchases, carryIn, payable, carryOut]; };
    const show = (month = M) => { w.renderMonthVat(); $('monthvat-month').value = month; w.renderMonthVat(); };

    console.log('Sales, purchases and what is carried over');
    reset(); show(); assert.match(text('monthvat-verdict'), /KDV'li kayıt yok/); assert.deepEqual(vat(M), [0, 0, 0, 0, 0]);
    invoice('kesilen', PP, 300); invoice('alinan', PP, 1000); invoice('kesilen', P, 400); invoice('kesilen', M, 900); invoice('alinan', M, 50);
    assert.deepEqual(vat(PP), [300, 1000, 0, 0, 700]); assert.deepEqual(vat(P), [400, 0, 700, 0, 300]); assert.deepEqual(vat(M), [900, 50, 300, 550, 0]);
    show(); assert.match(text('monthvat-verdict'), /₺550,00 KDV ödenecek/); assert.match(text('monthvat-summary'), /devreden₺300,00Kayıtlardan/); assert.equal($('monthvat-months-tbody').rows.length, 3);
    show(P); assert.match(text('monthvat-verdict'), /ödemesi görünmüyor₺300,00 sonraki aya/); show();

    console.log('The accountant\'s carried amount replaces the calculated one');
    $('monthvat-carry').value = '1.200,50'; w.saveVatCarry(); assert.deepEqual(vat(M), [900, 50, 1200.5, 0, 350.5]); assert.match(text('monthvat-summary'), /Sizin yazdığınız/); assert.deepEqual(vat(P), [400, 0, 700, 0, 300], 'Earlier months stay');
    $('monthvat-carry').value = 'abc'; w.saveVatCarry(); assert.match(alerts.pop(), /rakamla/); assert.equal(vat(M)[2], 1200.5);
    $('monthvat-carry').value = '0'; w.saveVatCarry(); assert.deepEqual(vat(M), [900, 50, 0, 850, 0], 'Zero is an answer, empty is not'); $('monthvat-carry').value = ''; w.saveVatCarry(); assert.equal(vat(M)[2], 300);

    console.log('Every kind of document once; old and cancelled records');
    reset(); invoice('alinan', M, 200, { faturaNo: 'ABC-1' });
    db().giderler.push({ id: 1, tarih: on(M), kategori: 'Elektrik', belgeNo: 'abc-1', matrah: 1000, kdvTutari: 200, tutar: 1200 }, { id: 2, tarih: on(M), kategori: 'Oksijen', belgeNo: '', matrah: 100, kdvTutari: 20, tutar: 120 }, { id: 3, tarih: on(M), kategori: 'Kira', matrah: 900, kdvTutari: 0, tutar: 900 });
    db().hizliSatislar.push({ id: 1, status: 'active', satisNo: 'S-1', tarih: `${on(M)} 10:00`, kdvTutari: 30, matrah: 150, tutar: 180 }, { id: 2, status: 'cancelled', satisNo: 'S-2', tarih: on(M), kdvTutari: 99, matrah: 1, tutar: 100 });
    assert.deepEqual(vat(M), [30, 220, 0, 0, 190], 'The same document number is not counted twice');
    invoice('kesilen', M, 0, { matrah: undefined, kdvOrani: undefined, kdvTutari: undefined, tutar: 120 }); show(); assert.equal(vat(M)[0], 50); assert.match(text('monthvat-notes'), /1 faturada KDV ayrı yazılmamış/);

    console.log('A job whose invoice is missing is shown, not added');
    reset(); db().isEmirleri.push({ id: 7, orderNo: 'EMR-7', customerId: 1, customerName: 'Deneme Alıcı', durum: 'Teslim Edildi', teslimTarihi: `${on(M)} 11:00`, tarih: on(M), subTotal: 1000, taxRate: 20, tax: 200, total: 1200 }, { id: 8, orderNo: 'EMR-8', customerId: 1, customerName: 'Deneme Alıcı', durum: 'İptal', tarih: on(M), subTotal: 1000, taxRate: 20, tax: 200, total: 1200 });
    show(); assert.equal(vat(M)[0], 0); assert.match(text('monthvat-notes'), /girilmemiş 1 iş var \(EMR-7 Deneme Alıcı\).*₺200,00/); invoice('kesilen', M, 200, { orderId: 7 }); show(); assert.equal(vat(M)[0], 200); assert.doesNotMatch(text('monthvat-notes'), /girilmemiş/);

    console.log('Only the VAT of a purchase: account and cash stay');
    const fill = (company, amount, number = '', date = w.formatLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1))) => { w.openVatModal(); $('vat-record-company').value = company; $('vat-record-amount').value = amount; $('vat-record-number').value = number; $('vat-record-date').value = date; return w.saveVatRecord(); };
    const before = plain([db().cariler, db().kasaHesaplari, db().islemler, db().kasaHareketleri]);
    assert.equal(fill('', '100'), null); assert.match(alerts.pop(), /Kimden/); assert.equal(fill('Deneme Satıcı', 'x'), null); assert.match(alerts.pop(), /tutarını/); assert.equal(fill('Deneme Satıcı', '10', '', '2999-01-01'), null); assert.match(alerts.pop(), /ileri olamaz/);
    const saved = fill('Deneme Satıcı', '1.500,25', 'SAC-9'); assert(saved, alerts.at(-1)); assert.equal(vat(M)[1], 1500.25); assert.deepEqual(plain([db().cariler, db().kasaHesaplari, db().islemler, db().kasaHareketleri]), before);
    assert.equal(fill('Başka', '5', 'sac-9'), null); assert.match(alerts.pop(), /zaten kayıtlı \(Deneme Satıcı\)/); assert.equal(db().kdvKayitlari.length, 1); w.closeModal('modal-vat-record');
    invoice('alinan', M, 1500.25, { faturaNo: 'SAC-9' }); assert.equal(vat(M)[1], 1500.25, 'Entering the full invoice later does not double it'); db().faturalar.pop();
    const kept = plain(w.validateAndNormalizeDB(JSON.stringify({ ...plain(db()), ayarlar: { ...plain(db().ayarlar), kdvDevirleri: { [M]: 5, x: 3, [P]: -1 } } }))); assert.equal(kept.kdvKayitlari[0].kdvTutari, 1500.25); assert.deepEqual(kept.ayarlar.kdvDevirleri, { [M]: 5 });
    const old = plain(db()); delete old.kdvKayitlari; assert.deepEqual(plain(w.validateAndNormalizeDB(JSON.stringify(old)).kdvKayitlari), []);
    assert.equal(w.buildAccountCheckReport().findings.filter(item => /KDV/.test(item.title)).length, 0);

    const packet = (...islemler) => w.prepareInboxPacket({ surum: 1, kimlik: `kdv-${++next}`, islemler });
    let result = packet({ tip: 'alis_kdv', firma: 'Deneme Gaz', belgeNo: 'G-1', tarih: on(M), kdv: 80 }); assert(result.candidate, result.error); assert.equal(result.candidate.kdvKayitlari.length, 2); assert.deepEqual(plain(result.candidate.cariler.map(item => item.bakiye)), [0, -700]); assert.equal(db().kdvKayitlari.length, 1);
    assert.match(packet({ tip: 'alis_kdv', firma: 'Deneme Gaz', belgeNo: 'SAC-9', tarih: on(M), kdv: 80 }).error, /zaten kayıtlı/);
    db().kdvKayitlari[0].firma = '<b>x</b>'; show(); assert(!d.querySelector('#monthvat-purchases-tbody b'), 'Names are written as text');
    w.deleteVatRecord(saved.id); assert.equal(db().kdvKayitlari.length, 0); assert.equal(vat(M)[1], 0);
    console.log('Monthly VAT: totals, carry-over, duplicates, missing invoices and VAT-only purchases passed.');
    dom.window.close();
})().catch(error => { console.error(error); process.exit(1); });
