// Alacak takibi: borcun yaşı, ödeme sözü, Ana Sayfa hatırlatması, WhatsApp metni ve gelen kayıtlar.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const dom = new JSDOM(fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'http://alacak.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [], opened = [];
    w.alert = message => { alerts.push(String(message)); }; w.confirm = () => true; w.console.warn = () => {};
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));
    const $ = id => d.getElementById(id), db = () => w.eval('db'), day = offset => { const date = new Date(); date.setDate(date.getDate() + offset); return w.formatTRDate(date); };
    const rows = () => w.getDebtRows(), row = id => rows().find(item => item.cari.id === id), plain = value => JSON.parse(JSON.stringify(value));
    let next = 900;
    const move = (cariId, tip, bakiyeDegisimi, offset, extra = {}) => { const item = { id: ++next, cariId, tip, tutar: Math.abs(bakiyeDegisimi), bakiyeDegisimi, tarih: `${day(offset)} 10:00`, ...extra }; db().islemler.push(item); const cari = db().cariler.find(c => c.id === cariId); if (!extra.reversedBy && !extra.reversalOf) cari.bakiye += bakiyeDegisimi; return item; };
    const cari = (id, adi, extra = {}) => db().cariler.push({ id, adi, kodu: `C-${id}`, tel: '-', cariTuru: 'musteri', bakiye: 0, ledgerOpeningBalance: 0, ...extra });

    cari(1, 'Örnek Kapı', { tel: '0532 111 22 33' }); cari(2, 'Deneme Metal'); cari(3, 'Uydurma Vinç'); cari(4, 'Borçsuz Atölye'); cari(5, 'Alacaklı Sacçı');
    move(1, 'İş Emri Borçlandırma', 700, -50); move(1, 'İş Emri Borçlandırma', 900, -12); move(1, 'Tahsilat (Gelen)', -700, -5);
    move(2, 'Eski Alacak', 1200, -40); move(3, 'İş Emri Borçlandırma', 300, 0); move(5, 'Eski Borç', -800, -60);

    console.log('Age: payments close the oldest debt first');
    assert.deepEqual(plain(rows().map(item => [item.cari.id, item.balance, item.days, item.state])), [[2, 1200, 40, 'old'], [1, 900, 12, 'normal'], [3, 300, 0, 'normal']]);
    assert.equal(w.getDebtAgeText(row(2)), 'En az 40 gün'); assert.equal(w.getDebtAgeText(row(1)), '12 gün'); assert.equal(w.getDebtAgeText(row(3)), 'Bugün');
    move(1, 'İş Emri Borçlandırma', 5000, -90, { reversedBy: 1 }); move(1, 'İptal', -5000, -90, { reversalOf: 1 }); assert.equal(row(1).days, 12, 'Cancelled movements do not count');
    move(1, 'Tahsilat (Gelen)', -100, 0); assert.deepEqual([row(1).balance, row(1).days], [800, 12]);
    db().cariler[2].bakiye = 350; assert.equal(w.getDebtAgeText(row(3)), 'Tarihi belli değil', 'A balance the movements do not explain has no invented age'); db().cariler[2].bakiye = 300;
    db().cariler[0].vadeGun = 10; assert.equal(row(1).state, 'old', 'The agreed term of the customer is used'); db().cariler[0].vadeGun = 0;

    assert.deepEqual(plain(w.getDebtAttention([{ state: 'late' }, { state: 'today' }, { state: 'old' }, { state: 'normal' }])), { count: 3, detail: '1 sözü geçti · 1 bugün ödeyecek · 1 uzun süredir bekliyor' });

    console.log('Page and dashboard');
    w.navigateTo('collections'); await new Promise(resolve => setTimeout(resolve, 60)); w.renderDebts();
    assert.equal(d.querySelectorAll('#debts-tbody tr').length, 3); assert.match($('debts-summary').textContent, /₺2\.300,00.*3 müşteri/);
    assert.equal(d.querySelectorAll('#debts-tbody .debt-phone').length, 2, 'Missing phones can be added from the list');
    $('debts-search').value = 'kapı'; w.filterDebts(); assert.equal(d.querySelectorAll('#debts-tbody tr').length, 1); $('debts-search').value = '';
    w.renderDashboard(); assert.equal($('dashboard-alert-debts').hidden, false); assert.equal($('dash-debt-count').textContent, '1'); assert.match($('dash-debt-detail').textContent, /Deneme Metal 40 gündür bekliyor/);

    console.log('Promise: saved, reminded on its day, closed by the payment');
    const promise = (id, date, amount = '', note = '') => { alerts.length = 0; w.openDebtPromise(id); $('debt-promise-date').value = date === '' ? '' : w.formatLocalISODate(w.parseTRDate(date)); $('debt-promise-amount').value = amount; $('debt-promise-note').value = note; w.saveDebtPromise(); return alerts.at(-1) || ''; };
    assert.match(promise(2, ''), /günü seçin/); assert.match(promise(2, day(-1)), /bugünden önce/); assert.match(promise(2, day(3), '1.500'), /borçtan fazla/); assert.equal(db().cariler[1].odemeSozu, undefined);
    assert.equal(promise(2, day(3), '1.000', 'Hafta sonu'), ''); assert.deepEqual([row(2).state, row(2).promise.left, w.getDebtPromiseText(row(2))], ['promised', 1000, '3 gün sonra ödeyecek']);
    w.renderDashboard(); assert.equal($('dashboard-alert-debts').hidden, true, 'A promised debt is quiet until its day');
    db().cariler[1].odemeSozu.tarih = day(0); assert.equal(row(2).state, 'today'); db().cariler[1].odemeSozu.tarih = day(-2); assert.equal(row(2).state, 'late'); assert.equal(w.getDebtPromiseText(row(2)), 'Sözü 2 gün geçti');
    w.renderDashboard(); assert.match($('dash-debt-detail').textContent, /Deneme Metal sözü geçti/);
    const saved = w.validateAndNormalizeDB(JSON.stringify(db())).cariler.find(item => item.id === 2).odemeSozu; assert.deepEqual([saved.tutar, saved.not], [1000, 'Hafta sonu'], 'It survives saving');
    const broken = JSON.parse(JSON.stringify(db())); broken.cariler[1].odemeSozu = { tarih: 'yarın', tutar: 'x' }; assert.equal(w.validateAndNormalizeDB(JSON.stringify(broken)).cariler[1].odemeSozu, undefined);
    move(2, 'Tahsilat (Gelen)', -400, 0); assert.equal(row(2).promise.left, 600); const last = move(2, 'Tahsilat (Gelen)', -600, 0); assert.equal(row(2).promise, null); assert.equal(row(2).balance, 200);
    last.reversedBy = 5; db().cariler[1].bakiye += 600; assert.equal(row(2).promise.left, 600, 'A cancelled payment brings the promise back');
    w.openDebtPromise(2); assert.equal($('debt-promise-clear').hidden, false); w.clearDebtPromise(); assert.equal(row(2).promise, null); assert.equal(row(2).state, 'old');

    console.log('Reminder: the whole account as a PDF, without a message');
    const share = async () => { d.getElementById('btn-print-preview-whatsapp').click(); await new Promise(resolve => setTimeout(resolve, 20)); };
    $('account-print-date-start').value = w.formatLocalISODate(new Date()); $('account-print-date-end').value = w.formatLocalISODate(new Date());
    w.openDebtReminder(1); assert.equal(opened.length, 0, 'Shown first'); assert.equal(db().cariler[0].sonHatirlatma, undefined);
    alerts.length = 0; await share(); assert.match(alerts.pop(), /masaüstü/); assert.equal(db().cariler[0].sonHatirlatma, undefined, 'Not marked when nothing opened');
    let works = false; w.electronAPI = { sharePDFWhatsApp: async payload => { opened.push(payload); return works ? { success: true, phoneMatched: !!payload.phone } : { success: false, error: 'yok' }; }, saveData: async () => ({ success: true }) };
    await share(); assert.match(alerts.pop(), /hazırlanamadı/); assert.equal(db().cariler[0].sonHatirlatma, undefined); works = true;
    await share(); const file = opened.at(-1); assert.deepEqual([file.phone, file.message, file.title], ['0532 111 22 33', '', 'Cari Hesap Ekstresi']);
    assert(file.html.includes('₺800,00') && file.html.includes(day(-50)), 'All movements, whatever dates the accounts page has'); assert.equal(db().cariler[0].sonHatirlatma, day(0));
    $('account-print-date-start').value = ''; $('account-print-date-end').value = '';
    w.printAccountStatement(1); await share(); assert.match(opened.at(-1).message, /Hesap ekstrenizi iletiyorum/, 'The ordinary statement keeps its message');
    w.openDebtReminder(2); await share(); assert.equal(row(2).state, 'normal', 'A debt reminded today is not asked again at once');
    db().cariler[1].sonHatirlatma = day(-7); assert.equal(row(2).state, 'old'); delete w.electronAPI;

    console.log('Incoming records: promise and phone');
    const prepare = (...islemler) => w.prepareInboxPacket({ surum: 1, kimlik: `soz-${++next}`, islemler });
    let result = prepare({ tip: 'odeme_sozu', cari: 'Örnek Kapı', tarih: day(4), tutar: 500 }); assert(result.candidate, result.error); assert.match(result.entries[0].title, /günü ödeyecek/);
    const after = result.candidate.cariler.find(item => item.id === 1); assert.deepEqual([after.odemeSozu.tutar, after.bakiye], [500, 800]); assert.equal(result.candidate.islemler.length, db().islemler.length, 'A promise is not a payment'); assert.equal(db().cariler[0].odemeSozu, undefined);
    assert.match(prepare({ tip: 'odeme_sozu', cari: 'Borçsuz Atölye', tarih: day(4) }).error, /borç görünmüyor/); assert.match(prepare({ tip: 'odeme_sozu', cari: 'Örnek Kapı', tarih: day(-4) }).error, /önce olamaz/);
    result = prepare({ tip: 'telefon', cari: 'Deneme Metal', telefon: '0533 222 33 44' }); assert.equal(result.candidate.cariler[1].tel, '0533 222 33 44'); assert.equal(result.entries[0].ask, undefined);
    assert.equal(prepare({ tip: 'telefon', cari: 'Örnek Kapı', telefon: '0533 222 33 44' }).entries[0].ask, true, 'Another number is asked before it is replaced'); assert.match(prepare({ tip: 'telefon', cari: 'Deneme Metal', telefon: '12' }).error, /geçersiz/);

    db().cariler[0].adi = '<img src=x onerror=alert(1)>'; w.renderDebts(); w.renderDashboard(); assert(!d.querySelector('#debts-tbody img, #dash-debt-detail img'), 'Names are written as text');
    console.log('Debt follow-up: age, promises, dashboard, reminders and incoming records passed.');
    dom.window.close();
})().catch(error => { console.error(error); process.exit(1); });
