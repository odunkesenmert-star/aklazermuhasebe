// Teklif revizyonu, teklif takibi / hatırlatma ve hazır kalem listesi.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const dom = new JSDOM(fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'http://takip.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [], confirms = [];
    w.alert = message => alerts.push(String(message));
    let accept = true; w.confirm = message => { confirms.push(String(message)); return accept; }; w.console.warn = () => {};
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 100));
    const db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value));
    const set = (id, value) => { d.getElementById(id).value = String(value); };
    const rows = () => [...d.querySelectorAll('#quote-item-lines [data-item-line]')];
    const type = (row, field, value) => { const input = row.querySelector(`[data-field="${field}"]`); input.value = String(value); input.dispatchEvent(new w.Event('input', { bubbles: true })); input.dispatchEvent(new w.Event('change', { bubbles: true })); };
    const line = (name, quantity, unitPrice) => { type(rows()[0], 'name', name); type(rows()[0], 'quantity', quantity); type(rows()[0], 'unitPrice', unitPrice); };

    db().cariler.push({ id: 501, adi: 'Deneme Müşteri', kodu: 'C-501', tip: 'Müşteri', tel: '0532 111 22 33', bakiye: 0 }, { id: 502, adi: 'Başka Müşteri', kodu: 'C-502', tip: 'Müşteri', tel: '-', bakiye: 0 });
    w.renderCariler(); w.navigateTo?.('quotation');
    const fresh = customer => { w.startNewQuote(); set('quote-customer', customer); };

    console.log('Revision: same number, history kept');
    fresh(501); line('Kapı imalatı', 2, 1000); assert.equal(d.getElementById('quote-form-state').textContent, 'Yeni kayıt');
    const quote = w.saveQuote(); assert(quote, alerts.at(-1)); const number = quote.teklifNo, firstTotal = quote.total;
    assert.match(d.getElementById('quote-form-state').textContent, /açık/);
    line('Kapı imalatı', 2, 900); w.saveQuote();
    assert.equal(db().teklifler.length, 1); assert.equal(quote.teklifNo, number); assert.equal(quote.revizyon, 1); assert.equal(quote.total, firstTotal * 0.9);
    assert.equal(quote.revizyonlar.length, 1); assert.equal(quote.revizyonlar[0].veri.total, firstTotal); assert.match(confirms.at(-1), /farklı/);
    line('Kapı imalatı', 2, 800); w.saveQuote();
    assert.equal(quote.revizyon, 2); assert.equal(quote.revizyonlar.length, 2);
    assert(quote.revizyonlar.every(entry => entry.veri.revizyonlar === undefined), 'History is not nested in itself');
    alerts.length = 0; w.saveQuote(); assert.match(alerts.at(-1), /zaten kaydedildi.*Rev\. 2/); assert.equal(quote.revizyon, 2);
    const html = w.eval('getQuoteRevisionsHTML')(quote); assert.match(html, /İlk teklif/); assert.match(html, /Rev\. 1/);
    assert.equal(w.validateAndNormalizeDB(JSON.stringify(db())).teklifler[0].revizyonlar.length, 2, 'History survives saving');

    console.log('Declining the revision saves a new quote; another customer never asks');
    accept = false; line('Kapı imalatı', 5, 700); w.saveQuote(); accept = true;
    assert.equal(db().teklifler.length, 2); assert.notEqual(db().teklifler[1].teklifNo, number); assert.equal(quote.revizyon, 2);
    const asked = confirms.length; set('quote-customer', 502); line('Masa', 1, 500); w.saveQuote();
    assert.equal(confirms.length, asked); assert.equal(db().teklifler.length, 3);

    console.log('Approval of a changed quote revises it; a failed approval takes everything back');
    w.loadQuote(quote.id); line('Kapı imalatı', 2, 750);
    const before = plain(db()); w.eval('window.convertQuoteToOrder__real = convertQuoteToOrder; convertQuoteToOrder = () => null;');
    w.approveQuoteAsOrder(); assert.deepEqual(plain(db().teklifler), before.teklifler); assert.equal(db().denetimKayitlari?.length, before.denetimKayitlari?.length);
    fresh(501); line('Yeni iş', 1, 100); w.approveQuoteAsOrder();
    assert.deepEqual(plain(db().teklifler), before.teklifler); assert.deepEqual(plain(db().ayarlar.numaralandirma), before.ayarlar.numaralandirma, 'The number is not used up');
    w.eval('convertQuoteToOrder = convertQuoteToOrder__real;');
    w.loadQuote(quote.id); line('Kapı imalatı', 2, 750); w.approveQuoteAsOrder();
    const order = db().isEmirleri.at(-1); assert.equal(order.quoteId, quote.id); assert.equal(quote.revizyon, 3); assert.equal(order.revizyonlar, undefined, 'History stays on the quote');
    line('Kapı imalatı', 3, 750); const count = db().teklifler.length; w.saveQuote(); assert.equal(db().teklifler.length, count + 1, 'A quote with a work order is never revised');

    console.log('Follow-up states');
    const ago = days => { const date = new Date(); date.setDate(date.getDate() - days); return w.formatTRDate(date); };
    const make = (id, days, extra = {}) => ({ ...plain(db().teklifler[2]), id, teklifNo: `T-${id}`, tarih: ago(days), gecerlilikGun: 15, durum: 'Kaydedildi', ...extra });
    db().teklifler = [make(1, 0), make(2, 5), make(3, 13), make(4, 15), make(5, 20), make(6, 60), make(7, 5, { durum: 'Reddedildi' }), make(8, 5, { orderId: 9 }), make(9, 5, { hatirlatmaTarihi: ago(1) }), make(10, 5, { customerId: 501, customerName: 'Deneme Müşteri' })];
    const state = Object.fromEntries(w.eval('getQuoteFollowUps()').map(entry => [entry.quote.id, entry.state]));
    assert.deepEqual(state, { 1: 'fresh', 2: 'waiting', 3: 'soon', 4: 'soon', 5: 'expired', 9: 'fresh', 10: 'waiting' });
    w.eval('renderQuoteFollowUpCard()'); assert.equal(d.getElementById('dashboard-alert-quotes').hidden, false); assert.equal(d.getElementById('dash-quote-count').textContent, '5');
    w.openQuoteFollowUps(); assert.equal(d.querySelectorAll('#quote-followup-tbody tr').length, 7);
    w.rejectQuoteFromFollowUp(2); assert.equal(db().teklifler[1].durum, 'Reddedildi'); assert.equal(d.querySelectorAll('#quote-followup-tbody tr').length, 6);

    console.log('Reminder: text, phone and date');
    const sent = []; w.electronAPI = { openWhatsAppMessage: async payload => { sent.push(plain(payload)); return { success: true, phoneMatched: true }; } };
    w.openQuoteReminder(10); const text = d.getElementById('quote-reminder-text').value;
    assert.match(text, /Merhaba Deneme Müşteri/); assert.match(text, /T-10/); assert(text.includes(`${w.addDaysToTRDate(ago(5), 15)} tarihine kadar`));
    await w.sendQuoteReminder('whatsapp'); assert.equal(sent[0].phone, '0532 111 22 33'); assert.equal(sent[0].text, text.trim());
    assert.equal(db().teklifler.at(-1).hatirlatmaTarihi, ago(0)); assert.equal(w.eval('getQuoteFollowUps()').find(entry => entry.quote.id === 10).state, 'fresh');
    w.openQuoteReminder(5); assert.match(d.getElementById('quote-reminder-text').value, /süresi doldu/);
    w.electronAPI.openWhatsAppMessage = async () => ({ success: false, error: 'yok' }); await w.sendQuoteReminder('whatsapp');
    assert.equal(db().teklifler[4].hatirlatmaTarihi, undefined, 'A failed reminder is not recorded');
    delete w.electronAPI;

    console.log('Ready items');
    w.openAyarlarModal(); const itemRows = () => [...d.querySelectorAll('#ready-item-rows [data-ready-item]')]; const standard = itemRows().length; assert(standard > 3);
    w.saveAyarlar(); assert.equal(db().ayarlar.hazirKalemler, undefined, 'Saving other settings leaves the standard list alone');
    w.openAyarlarModal(); w.addReadyItemRow(); const put = (row, field, value) => { row.querySelector(`[data-field="${field}"]`).value = value; };
    put(itemRows().at(-1), 'name', 'Kaynaklı Ayak'); put(itemRows().at(-1), 'unitPrice', 'abc'); alerts.length = 0; w.saveAyarlar(); assert.match(alerts.at(-1), /geçerli bir fiyat/);
    put(itemRows().at(-1), 'unitPrice', '1.250,50'); itemRows()[0].remove(); w.saveAyarlar();
    assert.equal(db().ayarlar.hazirKalemler.length, standard); assert.deepEqual(plain(db().ayarlar.hazirKalemler.at(-1)), { name: 'Kaynaklı Ayak', unit: 'adet', unitPrice: 1250.5 });
    assert.equal(w.validateAndNormalizeDB(JSON.stringify(db())).ayarlar.hazirKalemler.length, standard);
    assert.equal(d.querySelectorAll('#quote-quick-items button').length, 6);
    fresh(501); w.addReadyQuoteItem(standard - 1); assert.equal(rows()[0].querySelector('[data-field="name"]').value, 'Kaynaklı Ayak'); assert.equal(Number(rows()[0].querySelector('[data-field="unitPrice"]').value), 1250.5);
    w.openAyarlarModal(); w.addReadyItemRow(); put(itemRows().at(-1), 'name', 'kaynaklı ayak'); alerts.length = 0; w.saveAyarlar(); assert.match(alerts.at(-1), /iki kez/);

    console.log('A remembered item can be removed from the suggestions');
    const input = rows()[0].querySelector('[data-field="name"]'); input.value = 'Masa'; w.openQuoteItemSuggestions(input);
    const forget = d.querySelector('.quote-item-forget'); assert(forget, 'Remembered items have a remove button'); forget.click();
    assert.equal(db().ayarlar.gizliKalemler.length, 1); input.value = 'Masa'; w.openQuoteItemSuggestions(input); assert.equal(d.querySelector('.quote-item-suggestions:not([hidden]) .quote-item-forget'), null);
    console.log('Teklif takip testi geçti.'); w.close();
})().catch(error => { console.error(error); process.exit(1); });
