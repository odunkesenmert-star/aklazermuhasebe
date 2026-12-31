// 1.23.0 Gelen kayıtlar: program açıkken gelen kayıt formlara dokunmadan, yalnızca onayla ve bir kere işlenir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

(async () => {
    const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dom = new JSDOM(html, { url: 'http://inbox.local', runScripts: 'dangerously', pretendToBeVisual: true });
    const w = dom.window, d = w.document, alerts = [], disk = [], backups = [], closed = [];
    let files = [], saveOk = true, backupOk = true, closeOk = true, onSave = null;
    w.alert = message => alerts.push(String(message)); w.confirm = () => true; w.console.warn = () => {};
    w.electronAPI = {
        loadDBFromFile: async () => ({ success: false, missing: true }), getBackupStatus: async () => ({ success: true }),
        saveDBToFile: async data => { await onSave?.(); if (!saveOk) return { success: false, error: 'Disk dolu' }; disk.push(data); return { success: true }; },
        sendBackup: async data => { if (!backupOk) return { success: false, error: 'Yedek yok' }; backups.push(data); return { success: true }; },
        readInbox: async () => ({ success: true, files: files.map(file => ({ ...file })) }),
        closeInboxFile: async (name, result) => { if (!closeOk) return { success: false, error: 'Dosya açık' }; closed.push([name, result]); files = files.filter(file => file.name !== name); return { success: true }; }
    };
    const script = d.createElement('script'); script.textContent = fs.readFileSync('app.js', 'utf8'); d.body.append(script);
    await new Promise(resolve => setTimeout(resolve, 200));

    const db = () => w.eval('db'), plain = value => JSON.parse(JSON.stringify(value)), $ = id => d.getElementById(id), text = id => $(id).textContent.replace(/\s+/g, ' ').trim();
    const reset = async () => {
        w.eval(`db=createEmptyDatabase();db.cariler=[{id:10,kodu:'CAR-0010',adi:'Örnek Müşteri',bakiye:2400,ledgerOpeningBalance:2400},{id:11,kodu:'CAR-0011',adi:'Örnek Tedarikçi',bakiye:-500,ledgerOpeningBalance:-500},{id:12,kodu:'CAR-0012',adi:'Pasif Firma',isPasif:true,bakiye:0,ledgerOpeningBalance:0}];
            db.kasaHesaplari[0].bakiye=1000;db.kasaHesaplari[0].ledgerOpeningBalance=1000;inboxItems=[];inboxLastSeen=new Map();inboxCollapsed=false;`);
        files = []; for (const list of [alerts, disk, backups, closed]) list.length = 0; saveOk = backupOk = closeOk = true; onSave = null; w.renderAll();
        assert.equal(w.buildAccountCheckReport().findings.length, 0);
    };
    let number = 0;
    const packet = (islemler, extra = {}) => ({ surum: 1, kimlik: `deneme-${++number}`, islemler, ...extra });
    const put = (value, name = `k${++number}.json`) => { files.push({ name, data: typeof value === 'string' ? value : JSON.stringify(value) }); return name; };
    const reason = operations => { const before = JSON.stringify(db()), live = db(), result = w.prepareInboxPacket(Array.isArray(operations) ? packet(operations) : operations); assert.equal(db(), live); assert.equal(JSON.stringify(db()), before, 'Preparing never touches the records'); return result.error || ''; };
    const run = async operations => { const name = put(packet(operations)); await w.checkInbox(); assert.equal($('inbox-panel').hidden, false); assert.equal(w.eval('inboxItems[0].error'), ''); await w.applyInboxItem(); assert.deepEqual(closed.at(-1), [name, 'islendi']); assert.equal(w.buildAccountCheckReport().findings.length, 0); };
    const line = (extra = {}) => ({ ad: 'Lazer Kesim', miktar: 2, birim: 'plaka', fiyat: 1500, ...extra });
    const pay = (extra = {}) => ({ tip: 'tahsilat', cari: 'Örnek Müşteri', tutar: 2400, hesap: 'banka', ...extra });
    const yesterday = w.formatTRDate(new Date(Date.now() - 86400000)), today = w.formatTRDate();

    console.log('A payment is shown first, saved only on approval, and never twice');
    await reset(); assert.equal($('inbox-panel').hidden, true);
    const first = packet([pay({ oncekiBakiye: 2400, aciklama: '<b>Eski</b> borç' })]); let name = put(first);
    await w.checkInbox(); await w.checkInbox();
    assert.match(text('inbox-entries'), /Örnek Müşteri · Tahsilat ₺2\.400,00.*Banka Hesabı hesabına girer.*Önce: borcu ₺2\.400,00.*Sonra: hesabı temiz/);
    assert.equal(db().islemler.length, 0); assert.equal(disk.length, 0);
    const before = JSON.stringify(db());
    await w.applyInboxItem();
    assert.deepEqual([db().cariler[0].bakiye, db().kasaHesaplari[1].bakiye, db().islemler.length, db().kasaHareketleri.length], [0, 2400, 1, 1]);
    assert.equal(db().islemler[0].kasaHareketId, db().kasaHareketleri[0].id); assert.equal(db().islemler[0].tip, 'Tahsilat (Gelen)');
    assert.equal(backups[0], before, 'The state before the change is backed up first'); assert.equal(JSON.parse(disk.at(-1)).cariler[0].bakiye, 0);
    assert.deepEqual(closed, [[name, 'islendi']]); assert.equal($('inbox-panel').hidden, true); assert.equal(w.buildAccountCheckReport().findings.length, 0);
    assert.match(reason(first), /daha önce işlendi/);
    name = put(first); await w.checkInbox(); assert.deepEqual(closed.at(-1), [name, 'islendi']); assert.equal(db().islemler.length, 1); assert.equal($('inbox-panel').hidden, true);

    console.log('Half-typed forms survive');
    await reset(); w.switchView('quotation'); w.startNewQuote();
    $('quote-customer').value = '10'; $('quote-description').value = 'yarım kalan yazı'; $('quote-agreed-total').value = '777';
    w.eval("setQuoteItems(document.getElementById('quote-item-lines'),[{name:'Büküm',quantity:3,unit:'adet',unitPrice:55}])");
    w.openIslemModal(11, 'Örnek Tedarikçi'); $('input-islem-tutar').value = '123'; $('input-islem-aciklama').value = 'yarım'; $('input-islem-tutar').focus();
    const form = () => JSON.stringify([...d.querySelectorAll('#view-quotation input,#view-quotation select,#view-quotation textarea,#modal-islem input,#modal-islem select')].map(el => [el.id || el.dataset.field, el.value]));
    const typed = form();
    await run([{ tip: 'cari', ad: 'Yeni Firma', telefon: '0500' }, pay()]);
    assert.equal(form(), typed); assert.equal(d.activeElement.id, 'input-islem-tutar'); assert($('modal-islem').classList.contains('active'));
    assert([...$('quote-customer').options].some(option => option.textContent.includes('Yeni Firma')), 'The new account can be chosen at once');
    assert([...d.body.children].every(el => !el.inert)); w.closeModal('modal-islem'); assert.equal(w.eval('activeQuoteId'), null);

    console.log('A whole job in one packet: quote, order, cut, delivery, payment');
    await reset(); const report = 'is-0123456789ab.pdf';
    await run([{ tip: 'is_emri', cari: 'Örnek Müşteri', kdv: 0, anlasilan: 5400, toplam: 5400, tarih: yesterday, satirlar: [line({ parcalar: [{ ad: 'Flanş', adet: 7 }], raporlar: [report], not: '2 tabaka' }), line({ miktar: 1, fiyat: 2500 })] },
        { tip: 'kesildi', isEmri: 'son', dakika: 45.5, tarih: yesterday }, { tip: 'teslim', isEmri: 'son', toplam: 5400, tarih: yesterday }, pay({ tutar: 5000, hesap: 'Nakit Kasa' })]);
    const order = db().isEmirleri[0], quote = db().teklifler[0];
    assert.deepEqual([order.durum, order.total, order.discountAmount, order.tarih, order.teslimTarihi, order.gercekSureDk, order.bakiyeCariyeYansitildi], ['Teslim Edildi', 5400, 100, yesterday, yesterday, 45.5, true]);
    assert(order.hazirTarihi.startsWith(yesterday)); assert(db().islemler[0].tarih.startsWith(yesterday)); assert.deepEqual(plain(order.quoteItems[0].parts), [{ name: 'Flanş', quantity: 7 }]); assert.deepEqual(plain(order.quoteItems[0].reports), [report]);
    assert.deepEqual([quote.durum, quote.orderId, quote.orderNo], ['Onaylandı', order.id, order.orderNo]); assert.deepEqual([db().cariler[0].bakiye, db().kasaHesaplari[0].bakiye], [2800, 6000]);

    console.log('Quote, revision and approval of a saved quote');
    await reset(); await run([{ tip: 'teklif', cari: 'örnek müşteri', kdv: 20, toplam: 3600, satirlar: [line()] }]);
    const no = db().teklifler[0].teklifNo; assert.equal(db().isEmirleri.length, 0);
    await run([{ tip: 'teklif', revize: no, cari: 'Örnek Müşteri', kdv: 0, toplam: 3000, satirlar: [line()] }]); assert.deepEqual([db().teklifler.length, db().teklifler[0].revizyon, db().teklifler[0].total], [1, 1, 3000]);
    assert.match(reason([{ tip: 'teklif', revize: no, cari: 'Örnek Tedarikçi', kdv: 0, toplam: 3000, satirlar: [line()] }]), /başka bir carinin/);
    assert.match(reason([{ tip: 'is_emri', teklifNo: no, toplam: 3001 }]), /Toplam tutmuyor/); await run([{ tip: 'is_emri', teklifNo: no, toplam: 3000 }]);
    assert.match(reason([{ tip: 'is_emri', teklifNo: no, toplam: 3000 }]), /daha önce iş emrine/); assert.equal(db().isEmirleri.length, 1);

    console.log('Supplier payment and expense');
    await reset(); await run([{ tip: 'odeme', cari: 'Örnek Tedarikçi', tutar: 500, hesap: 'nakit' }, { tip: 'gider', kategori: 'Elektrik', tutar: 120, kdvTipi: 'dahil', kdv: 20, hesap: 'nakit', belgeNo: 'F-1' }]);
    assert.deepEqual([db().cariler[1].bakiye, db().kasaHesaplari[0].bakiye, db().giderler[0].matrah, db().giderler[0].kdvTutari], [0, 380, 100, 20]); assert.equal(db().giderler[0].kasaHareketId, db().kasaHareketleri[1].id);

    console.log('Debts from before the program: the account changes, cash does not');
    await reset(); const cashBefore = JSON.stringify([db().kasaHesaplari, db().kasaHareketleri]);
    await run([{ tip: 'eski_borc', cari: 'Örnek Müşteri', yon: 'bize_borclu', tutar: 700, oncekiBakiye: 2400 }, { tip: 'eski_borc', cari: 'Örnek Tedarikçi', yon: 'biz_borcluyuz', tutar: 250.5, tarih: yesterday, aciklama: 'Eski fatura' }]);
    assert.deepEqual([db().cariler[0].bakiye, db().cariler[1].bakiye], [3100, -750.5]); assert.equal(JSON.stringify([db().kasaHesaplari, db().kasaHareketleri]), cashBefore);
    assert.deepEqual(plain(db().islemler.map(item => [item.tip, item.tutar, item.bakiyeDegisimi, item.aciklama, item.isSuccess])), [['Eski Alacak', 700, 700, 'Önceki işlerden kalan borç', false], ['Eski Borç', 250.5, -250.5, 'Eski fatura', false]]); assert(db().islemler[1].tarih.startsWith(yesterday));
    assert.match(reason([{ tip: 'eski_borc', cari: 'Örnek Müşteri', tutar: 5 }]), /kime ait/); assert.match(reason([{ tip: 'eski_borc', cari: 'Örnek Müşteri', yon: 'bize_borclu', tutar: 5, oncekiBakiye: 1 }]), /beklenenden farklı/);

    console.log('Refused with a reason, and all or nothing');
    await reset(); const job = extra => ({ tip: 'is_emri', cari: 'Örnek Müşteri', kdv: 0, toplam: 3000, satirlar: [line()], ...extra });
    for (const [operations, expected] of [
        [[pay({ cari: 'Yok Böyle' })], /tek bir cari bulunamadı/], [[pay({ cari: 'Pasif Firma' })], /pasif/], [[pay({ oncekiBakiye: 4000 })], /beklenenden farklı/], [[pay({ tutar: '2400' })], /sıfırdan büyük/], [[pay({ tutar: -5 })], /sıfırdan büyük/],
        [[pay({ hesap: 'kasa x' })], /kasa\/banka/], [[pay({ tarih: '31.02.2026' })], /Tarih geçersiz/], [[pay({ tarih: '01.01.2099' })], /ileri olamaz/], [[pay({ tutra: 1 })], /"tutra" alanı/], [[pay({ isEmri: 'EMR-0' })], /ait değil/],
        [[{ tip: 'sil', cari: 'Örnek Müşteri' }], /işlemi yapılamaz/], [[{ tip: 'constructor' }], /yapılamaz/], [[null], /yapılamaz/], [[], /1 ile 20/], [{ surum: 2 }, /başka bir sürümü/], [{ surum: 1, islemler: [pay()] }, /kimliği/], [null, /okunamadı/],
        [[job({ satirlar: [line({ birim: 'tabaka' })] })], /"tabaka" birimi yok/], [[job({ toplam: 2900 })], /Toplam tutmuyor/], [[job({ toplam: undefined })], /Beklenen toplam/], [[job({ kdv: undefined })], /KDV oranı/], [[job({ satirlar: [] })], /En az bir satır/], [[job({ anlasilan: 9999 })], /yüksek/], [[job({ satirlar: [line({ raporlar: ['../x.pdf'] })] })], /raporu adı/],
        [[{ tip: 'cari', ad: 'ÖRNEK MÜŞTERİ' }], /zaten kayıtlı/], [[{ tip: 'teslim', isEmri: 'son', toplam: 1 }], /İş emri bulunamadı/], [[{ tip: 'gider', kategori: 'Kira', tutar: 10, hesap: 'nakit' }], /KDV bilgisi/],
        [[pay(), pay({ cari: 'Yok' })], /bulunamadı/], [[job(), { tip: 'teslim', isEmri: 'son', toplam: 3000 }, { tip: 'kesildi', isEmri: 'son' }], /geçilemez/]
    ]) assert.match(reason(operations), expected);
    assert.equal(alerts.length, 0, 'The reason goes to the card, not to a message box'); assert.equal(db().denetimKayitlari.length, 0);
    assert.equal(reason([pay()]), ''); w.alert('x'); assert.equal(alerts.pop(), 'x', 'Messages work again afterwards');

    console.log('Broken, half-written and refused files');
    await reset(); name = put('{"surum":1,'); await w.checkInbox(); assert.equal($('inbox-panel').hidden, true, 'It may still be being written'); await w.checkInbox();
    assert.match(text('inbox-entries'), /okunamadı/); assert.equal($('inbox-apply').hidden, true); await w.applyInboxItem(); assert.equal(disk.length, 0); assert.equal(text('inbox-reject-label'), 'Kaldır');
    closeOk = false; await w.rejectInboxItem(); assert.match(alerts.pop(), /Dosya açık/); assert.equal($('inbox-panel').hidden, false); closeOk = true;
    await w.rejectInboxItem(); assert.deepEqual(closed, [[name, 'reddedildi']]); assert.equal($('inbox-panel').hidden, true);
    put(packet([{ tip: 'cari', ad: '<img src=x onerror=alert(1)>' }])); await w.checkInbox(); assert.equal($('inbox-entries').querySelector('img'), null); await w.rejectInboxItem(); assert.equal(db().cariler.length, 3); assert.equal(disk.length, 0);

    console.log('Nothing changes when the disk or the backup fails, or the records moved on');
    put(packet([pay()])); put(packet([{ tip: 'cari', ad: 'İkinci' }])); await w.checkInbox(); assert.equal(text('inbox-count'), '1 / 2'); const safe = JSON.stringify(db());
    saveOk = false; await w.applyInboxItem(); assert.match(alerts.pop(), /hiçbir şey değişmedi: Disk dolu/); assert.equal(JSON.stringify(db()), safe); saveOk = true;
    backupOk = false; await w.applyInboxItem(); assert.match(alerts.pop(), /Önce yedek alınamadı/); assert.equal(JSON.stringify(db()), safe); assert.equal(disk.length, 0); backupOk = true;
    w.addCariMovement(db().cariler[0], { tip: 'Düzeltme', bakiyeDegisimi: 200 }); await w.applyInboxItem(); assert.match(alerts.pop(), /bu arada değişti/); assert.equal(disk.length, 0); assert.match(text('inbox-entries'), /Önce: borcu ₺2\.600,00/);
    onSave = async () => { assert($('view-quotation').closest('body > *').inert, 'The screen is held while saving'); assert.equal(await w.applyInboxItem(), undefined); };
    await w.applyInboxItem(); onSave = null; assert.equal(db().cariler[0].bakiye, 200); assert.equal(db().islemler.length, 2, 'Two quick presses save once');
    w.collapseInbox(true); assert.equal($('inbox-panel').hidden, true); assert.match(text('inbox-pill'), /1 yeni kayıt bekliyor/); put(packet([pay({ tutar: 200 })])); await w.checkInbox(); assert.equal($('inbox-panel').hidden, false, 'A new record opens the card again');
    closeOk = false; await w.applyInboxItem(); assert.equal(db().cariler.length, 4); await w.checkInbox(); closeOk = true; await w.checkInbox(); assert.equal(db().cariler.length, 4, 'A file that stayed behind is not applied again'); assert.match(text('inbox-entries'), /200,00/);

    console.log('Automatic mode: right records are saved unasked, doubtful ones still wait');
    await reset(); const idle = () => w.eval('inboxLastInput=0');
    assert.equal(db().ayarlar.gelenKayitSormadan === true, false, 'Off until the user turns it on'); w.eval('db.ayarlar.gelenKayitSormadan=true');
    name = put(packet([pay({ tutar: 400 })])); d.dispatchEvent(new w.Event('keydown', { bubbles: true })); w.eval('inboxLastInput=Date.now()');
    await w.checkInbox(); assert.equal(disk.length, 0, 'It waits while the user is typing'); assert.equal($('inbox-panel').hidden, true); idle();
    await w.checkInbox(); assert.deepEqual([db().cariler[0].bakiye, db().islemler.length, closed.at(-1)[1]], [2000, 1, 'islendi']); assert.match($('toast-region').textContent, /Kayıt işlendi/); assert.equal(backups.length > 0, true);
    name = put(packet([pay({ tutar: 2500 })])); put(packet([{ tip: 'cari', ad: 'Sırada Bekleyen' }])); await w.checkInbox(); await w.checkInbox();
    assert.equal(db().islemler.length, 1); assert.equal($('inbox-panel').hidden, false); assert.match(text('inbox-entries'), /borcundan ₺500,00 fazla/); assert.equal(db().cariler.length, 3, 'Later records keep their turn');
    await w.applyInboxItem(); assert.equal(db().cariler[0].bakiye, -500); await w.checkInbox(); assert.equal(db().cariler.length, 4);
    put(packet([pay({ cari: 'Yok' })])); await w.checkInbox(); assert.match(text('inbox-title'), /işlenemez/); await w.rejectInboxItem();
    saveOk = false; put(packet([{ tip: 'cari', ad: 'Yazılamayan' }])); await w.checkInbox(); assert.match(alerts.pop(), /hiçbir şey değişmedi/); await w.checkInbox(); assert.equal(alerts.length, 0, 'It is not tried again and again'); assert.equal($('inbox-panel').hidden, false); saveOk = true; await w.applyInboxItem(); assert.equal(db().cariler.length, 5);
    w.eval("quickSaleSaving=true"); put(packet([{ tip: 'cari', ad: 'Meşgulken' }])); await w.checkInbox(); assert.equal(db().cariler.length, 5); w.eval("quickSaleSaving=false"); await w.checkInbox(); assert.equal(db().cariler.length, 6);
    assert.match(reason({ ...packet([pay({ tutar: 1 })]), gelenKayitSormadan: true }), /tanınmıyor/); assert.equal(w.buildAccountCheckReport().findings.length, 0);
    for (const wanted of [false, true]) { w.openAyarlarModal(); assert.equal($('input-ayar-gelen-kayit').checked, !wanted); $('input-ayar-gelen-kayit').checked = wanted; w.setInboxAutomatic(wanted); await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(JSON.parse(disk.at(-1)).ayarlar.gelenKayitSormadan, wanted); w.saveAyarlar(); assert.equal(db().ayarlar.gelenKayitSormadan, wanted, 'The settings page turns it on and off'); }

    console.log('Inbox: approval, untouched forms, one-time saving, reasons, rollback and backup checks passed.');
    w.close();
})().catch(error => { console.error(error); process.exit(1); });
