// AK LAZER ERP — Gelen kayıtlar: program açıkken klasöre bırakılan kayıtlar gösterilir, kullanıcı İşle deyince yazılır.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// A packet is prepared on a copy of the records with the same functions the forms use, never through a form,
// so whatever is half typed on the screen stays. There is no delete here on purpose.
const INBOX_POLL_MS = 4000;

const INBOX_AUDIT_TYPE = 'Gelen Kayıt';

const INBOX_QUOTE_FIELDS = ['cari', 'satirlar', 'kdv', 'indirim', 'anlasilan', 'toplam', 'aciklama', 'teslimSuresi', 'odemeSekli', 'gecerlilikGun', 'kosullar', 'tarih'];

const INBOX_FIELDS = Object.freeze({
    cari: ['ad', 'telefon', 'tur', 'yetkili', 'eposta', 'adres', 'vergiDairesi', 'vergiNo', 'vade', 'iban'],
    teklif: [...INBOX_QUOTE_FIELDS, 'revize'],
    is_emri: [...INBOX_QUOTE_FIELDS, 'teklifNo'],
    kesildi: ['isEmri', 'dakika', 'tarih'],
    teslim: ['isEmri', 'toplam', 'tarih'],
    tahsilat: ['cari', 'tutar', 'hesap', 'tarih', 'aciklama', 'isEmri', 'oncekiBakiye'],
    odeme: ['cari', 'tutar', 'hesap', 'tarih', 'aciklama', 'oncekiBakiye'],
    eski_borc: ['cari', 'yon', 'tutar', 'tarih', 'aciklama', 'oncekiBakiye'],
    odeme_sozu: ['cari', 'tarih', 'tutar', 'not'],
    telefon: ['cari', 'telefon'],
    alis_kdv: ['firma', 'belgeNo', 'tarih', 'kdv', 'aciklama'],
    gider: ['kategori', 'tutar', 'kdvTipi', 'kdv', 'hesap', 'tarih', 'belgeNo', 'aciklama', 'cari']
});

const INBOX_LINE_FIELDS = Object.freeze(['ad', 'not', 'miktar', 'birim', 'fiyat', 'parcalar', 'raporlar']);

// Saving holds the screen for a moment; without a pause in typing a letter could be lost.
const INBOX_QUIET_MS = 3000;

let inboxLastInput = 0;

// Files that are shown on the card even in automatic mode, because saving them has failed once.
const inboxHeldFiles = new Set();

let inboxItems = [];

let inboxCollapsed = false;

let inboxBusy = false;

// Content seen at the last look: a file that is still being written is not reported as broken.
let inboxLastSeen = new Map();

function inboxCheckFields(record, allowed, label) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error(`${label} okunamadı.`);
    const unknown = Object.keys(record).find(key => !allowed.includes(key));
    if (unknown) throw new Error(`${label}: "${plainText(unknown).slice(0, 40)}" alanı tanınmıyor.`);
}

function inboxAmount(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value) || roundMoney(value) <= 0 || value > 1e11) throw new Error(`${label} sıfırdan büyük bir sayı olmalıdır.`);
    return roundMoney(value);
}

// Returns the day as GG.AA.YYYY; without a date it is today.
function inboxDate(value) {
    if (value === undefined) return formatTRDate();
    const day = financeDay(value);
    if (typeof value !== 'string' || day === null) throw new Error('Tarih geçersiz. Örnek: 31.12.2026');
    if (isFutureFinanceDate(value)) throw new Error('Tarih bugünden ileri olamaz.');
    return toTRDateFromInput(new Date(day * 86400000).toISOString().slice(0, 10));
}

function inboxDateNote(date) {
    return date === formatTRDate() ? '' : ` · ${date}`;
}

function inboxDateTime(date) {
    return `${date} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
}

function inboxCari(name) {
    const text = plainText(name), cari = findCariByReference(null, text);
    if (!cari) throw new Error(`"${text || '?'}" adında tek bir cari bulunamadı.`);
    if (cari.isPasif) throw new Error(`${cari.adi} pasif. Önce Cariler bölümünden aktif yapın.`);
    if (cari.systemRole === 'retail') throw new Error('Perakende hesabına kayıt için Hızlı Satış bölümünü kullanın.');
    return cari;
}

// "nakit" and "banka" are enough while there is only one active account of that kind.
function inboxAccount(value) {
    const key = normalizeLookupText(value), active = getDBArray('kasaHesaplari').filter(isCashAccountActive);
    const named = active.filter(account => normalizeLookupText(account.ad) === key);
    const found = named.length ? named : active.filter(account => ['nakit', 'banka'].includes(key) && (account.tip === 'banka' ? 'banka' : 'nakit') === key);
    if (found.length !== 1) throw new Error(`"${plainText(value) || '?'}" için tek bir aktif kasa/banka hesabı bulunamadı.`);
    return found[0];
}

function inboxOrder(value, context) {
    const order = value === 'son' ? context.order : getDBArray('isEmirleri').find(item => item.orderNo === value);
    if (!order) throw new Error(`İş emri bulunamadı: ${plainText(value) || '?'}`);
    return order;
}

function inboxBalanceText(balance) {
    const value = roundMoney(balance);
    return value > 0 ? `borcu ${formatCurrency(value)}` : value < 0 ? `bizim borcumuz ${formatCurrency(-value)}` : 'hesabı temiz';
}

function inboxQuoteData(input) {
    const cari = inboxCari(input.cari), defaults = getDocumentSettings();
    if (!Array.isArray(input.satirlar)) throw new Error('Teklifin satırları yok.');
    if (input.satirlar.length > QUOTE_ITEM_LIMITS.lines) throw new Error(`En fazla ${QUOTE_ITEM_LIMITS.lines} satır yazılabilir.`);
    const lines = input.satirlar.map((line, index) => {
        const label = `${index + 1}. satır`;
        inboxCheckFields(line, INBOX_LINE_FIELDS, label);
        // The form would quietly turn an unknown unit into "adet".
        if (!QUOTE_ITEM_UNITS.includes(line.birim)) throw new Error(`${label}: "${plainText(line.birim) || '?'}" birimi yok. Kullanılabilenler: ${QUOTE_ITEM_UNITS.join(', ')}.`);
        const reports = line.raporlar ?? [], parts = line.parcalar ?? [];
        if (!Array.isArray(reports) || normalizeItemReports(reports).length !== reports.length) throw new Error(`${label}: CypNest raporu adı geçersiz.`);
        const readyParts = (Array.isArray(parts) ? parts : [null]).map(part => ({ name: part?.ad, quantity: part?.adet }));
        if (normalizeItemParts(readyParts).length !== readyParts.length) throw new Error(`${label}: parça listesi geçersiz.`);
        return { name: plainText(line.ad), note: line.not, quantity: line.miktar, unit: line.birim, unitPrice: line.fiyat, parts: readyParts, reports };
    });
    const data = buildItemsQuoteData({
        customerId: String(cari.id), lines, agreedTotal: input.anlasilan ?? null, description: input.aciklama ?? '',
        discountPercent: input.indirim ?? 0, taxRate: input.kdv,
        terms: {
            teslimSuresi: plainText(input.teslimSuresi ?? defaults.teslimSuresi).slice(0, 80),
            odemeSekli: plainText(input.odemeSekli ?? defaults.odemeSekli).slice(0, 80),
            gecerlilikGun: input.gecerlilikGun ?? defaults.teklifGecerlilikGun,
            ozelKosullar: (Array.isArray(input.kosullar) ? input.kosullar : []).map(plainText).filter(Boolean)
        }
    });
    if (data) inboxExpectTotal(input.toplam, data.total);
    return data;
}

// The sender writes the total it expects; a different calculation must never be saved quietly.
function inboxExpectTotal(expected, total) {
    if (inboxAmount(expected, 'Beklenen toplam') !== roundMoney(total)) throw new Error(`Toplam tutmuyor: beklenen ${formatCurrency(expected)}, hesaplanan ${formatCurrency(total)}.`);
}

function inboxQuoteDetails(quote) {
    return [
        ...getQuoteItems(quote).map(item => `${item.name}: ${formatPrintQuantity(item.quantity)} ${item.unit} × ${formatCurrency(item.unitPrice)} = ${formatCurrency(item.amount)}`),
        ...(quote.discountAmount > 0 ? [`İskonto: −${formatCurrency(quote.discountAmount)}`] : []),
        quote.taxRate > 0 ? `KDV %${formatPrintQuantity(quote.taxRate)}: ${formatCurrency(quote.tax)}` : 'KDV yok'
    ];
}

function inboxSaveQuote(input, date) {
    const data = inboxQuoteData(input);
    if (!data) return null;
    let quote;
    if (input.revize !== undefined) {
        quote = getDBArray('teklifler').find(item => item.teklifNo === input.revize);
        if (!quote) throw new Error(`Teklif bulunamadı: ${plainText(input.revize)}`);
        if (quote.orderId) throw new Error(`${quote.teklifNo} iş emrine dönüşmüş; değiştirilemez.`);
        if (String(quote.customerId) !== data.customerId) throw new Error(`${quote.teklifNo} başka bir carinin teklifi.`);
        reviseQuote(quote, data);
        addQuoteSaveAudit(quote, 'revised');
    } else {
        quote = createQuoteRecord(data);
        db.teklifler.push(quote);
        addQuoteSaveAudit(quote, 'new');
    }
    quote.tarih = date;
    return quote;
}

function inboxPreviousBalance(cari, expected) {
    const balance = roundMoney(cari.bakiye);
    if (expected !== undefined && expected !== balance) throw new Error(`${cari.adi} hesabı beklenenden farklı: şu an ${inboxBalanceText(balance)}.`);
    return balance;
}

function inboxMoney(input, incoming) {
    const cari = inboxCari(input.cari), account = inboxAccount(input.hesap), date = inboxDate(input.tarih), tutar = inboxAmount(input.tutar, 'Tutar');
    const before = inboxPreviousBalance(cari, input.oncekiBakiye), order = input.isEmri === undefined ? null : getDBArray('isEmirleri').find(item => item.orderNo === input.isEmri);
    if (input.isEmri !== undefined && (!order || String(order.customerId) !== String(cari.id))) throw new Error('Ödemenin iş emri bu cariye ait değil.');
    const tip = incoming ? 'Tahsilat (Gelen)' : 'Ödeme Yaptık (Çıkan)', tarih = inboxDateTime(date);
    const movement = addCariMovement(cari, {
        tip, tarih, tutar, bakiyeDegisimi: incoming ? -tutar : tutar, isSuccess: true, isGelir: incoming,
        aciklama: plainText(input.aciklama).slice(0, 300) || (order ? `${order.orderNo} tahsilatı` : ''),
        orderId: order?.id || null, orderNo: order?.orderNo || ''
    });
    const cash = addCashMovement(account.id, { tip: incoming ? 'giris' : 'cikis', tutar, tarih, aciklama: `${cari.adi} - ${tip}`, kaynak: 'cari-islem', refId: movement.id });
    if (!cash) throw new Error('Kasa/banka hareketi oluşturulamadı.');
    movement.kasaHareketId = cash.id;
    const excess = roundMoney(incoming ? -cari.bakiye : cari.bakiye);
    const warning = excess > 0 ? `Dikkat: ${incoming ? 'ödeme, müşterinin borcundan' : 'ödeme, bizim borcumuzdan'} ${formatCurrency(Math.min(excess, tutar))} fazla` : '';
    addAuditLog('Oluşturuldu', 'Cari İşlem', movement.id, `${cari.adi} / ${tip} / ${formatCurrency(tutar)}`);
    return { title: `${cari.adi} · ${incoming ? 'Tahsilat' : 'Ödeme'} ${formatCurrency(tutar)}`,
        details: [`${account.ad} hesabına ${incoming ? 'girer' : 'çıkış yazılır'}${inboxDateNote(date)}`, `Önce: ${inboxBalanceText(before)}`, `Sonra: ${inboxBalanceText(cari.bakiye)}`, ...(warning ? [warning] : [])], ...(warning ? { ask: true } : {}) };
}

const INBOX_ACTIONS = Object.freeze({
    cari(input) {
        const adi = plainText(input.ad), tur = input.tur ?? 'musteri', email = plainText(input.eposta).toLocaleLowerCase('tr-TR');
        if (!adi) throw new Error('Cari adı yok.');
        if (!['musteri', 'tedarikci', 'her_ikisi'].includes(tur)) throw new Error('Cari türü geçersiz.');
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('E-posta adresi geçersiz.');
        if (getDBArray('cariler').some(item => normalizeLookupText(item.adi) === normalizeLookupText(adi))) throw new Error(`${adi} zaten kayıtlı.`);
        const cari = {
            id: createRecordId(), kodu: generateSerialNo('cari'), adi, tel: plainText(input.telefon) || '-', cariTuru: tur,
            yetkili: plainText(input.yetkili), email, adres: plainText(input.adres), vergiDairesi: plainText(input.vergiDairesi), vergiNo: plainText(input.vergiNo),
            vadeGun: Math.max(0, parseInt(input.vade, 10) || 0), iban: plainText(input.iban).replace(/\s+/g, '').toLocaleUpperCase('tr-TR'),
            bakiye: 0, ledgerOpeningBalance: 0, durum: 'Temiz'
        };
        db.cariler.push(cari);
        addAuditLog('Oluşturuldu', 'Cari', cari.id, `${cari.kodu} / ${cari.adi}`);
        return { title: `Yeni cari: ${adi}`, details: [cari.kodu, ...(cari.tel === '-' ? [] : [cari.tel])] };
    },
    teklif(input) {
        const date = inboxDate(input.tarih), quote = inboxSaveQuote(input, date);
        return quote && { title: `${quote.customerName} · Teklif ${formatCurrency(quote.total)}`, details: [`${getQuoteDisplayNo(quote)}${inboxDateNote(date)}`, ...inboxQuoteDetails(quote)] };
    },
    is_emri(input, context) {
        const date = inboxDate(input.tarih);
        let quote;
        if (input.teklifNo !== undefined) {
            if (Object.keys(input).some(key => !['teklifNo', 'toplam', 'tarih'].includes(key))) throw new Error('Kayıtlı teklif iş emrine çevrilirken yalnızca toplam ve tarih yazılır.');
            quote = getDBArray('teklifler').find(item => item.teklifNo === input.teklifNo);
            if (!quote) throw new Error(`Teklif bulunamadı: ${plainText(input.teklifNo)}`);
            inboxExpectTotal(input.toplam, quote.total);
        } else quote = inboxSaveQuote(input, date);
        const order = quote && convertQuoteToOrder(quote);
        if (!order) return null;
        order.tarih = date;
        addAuditLog('Onaylandı', 'Teklif', quote.id, `${getQuoteDisplayNo(quote)} -> ${order.orderNo}`);
        addAuditLog('Oluşturuldu', 'İş Emri', order.id, `${order.orderNo} / ${quote.teklifNo}`);
        context.order = order;
        return { title: `${order.customerName} · İş emri ${formatCurrency(order.total)}`, details: [`${order.orderNo}${inboxDateNote(date)}`, ...inboxQuoteDetails(order)] };
    },
    kesildi(input, context) {
        const order = inboxOrder(input.isEmri, context), date = inboxDate(input.tarih), minutes = input.dakika ?? (Number(order.gercekSureDk) || 0);
        if (typeof minutes !== 'number' || !(minutes >= 0) || minutes > 100000) throw new Error('Kesim süresi dakika olarak yazılmalıdır.');
        inboxMoveOrder(order, 'Hazır', { date, tracking: { minutes: roundMoney(minutes), dueDate: normalizeOrderDueDate(order.terminTarihi) } });
        return { title: `${order.orderNo} · Kesildi`, details: [`${order.customerName}${inboxDateNote(date)}`, ...(minutes > 0 ? [`Kesim süresi ${formatPrintQuantity(minutes)} dk`] : [])] };
    },
    teslim(input, context) {
        const order = inboxOrder(input.isEmri, context), date = inboxDate(input.tarih);
        inboxExpectTotal(input.toplam, order.total);
        const debit = order.customerId !== 'internal' && !order.bakiyeCariyeYansitildi;
        inboxMoveOrder(order, 'Teslim Edildi', { date, reflectToCari: true });
        const cari = order.customerId === 'internal' ? null : findCariByReference(order.customerId, order.customerName);
        return { title: `${order.orderNo} · Teslim edildi`, details: [`${order.customerName}${inboxDateNote(date)}`,
            ...(debit ? [`Hesabına ${formatCurrency(order.total)} borç yazılır`] : []), ...(cari ? [`Sonra: ${inboxBalanceText(cari.bakiye)}`] : [])] };
    },
    tahsilat: input => inboxMoney(input, true),
    odeme: input => inboxMoney(input, false),
    // A debt from before the program was used: it changes the account only, no cash and no sale of this month.
    eski_borc(input) {
        const cari = inboxCari(input.cari), date = inboxDate(input.tarih), tutar = inboxAmount(input.tutar, 'Tutar'), before = inboxPreviousBalance(cari, input.oncekiBakiye);
        if (!['bize_borclu', 'biz_borcluyuz'].includes(input.yon)) throw new Error('Borcun kime ait olduğu yazılmamış.');
        const owedToUs = input.yon === 'bize_borclu', tip = owedToUs ? 'Eski Alacak' : 'Eski Borç';
        const movement = addCariMovement(cari, { tip, tarih: inboxDateTime(date), tutar, bakiyeDegisimi: owedToUs ? tutar : -tutar, aciklama: plainText(input.aciklama).slice(0, 300) || 'Önceki işlerden kalan borç' });
        addAuditLog('Oluşturuldu', 'Cari İşlem', movement.id, `${cari.adi} / ${tip} / ${formatCurrency(tutar)}`);
        return { title: `${cari.adi} · ${owedToUs ? 'Bize eski borcu' : 'Bizim eski borcumuz'} ${formatCurrency(tutar)}`,
            details: [`Kasa ve banka değişmez${inboxDateNote(date)}`, `Önce: ${inboxBalanceText(before)}`, `Sonra: ${inboxBalanceText(cari.bakiye)}`] };
    },
    // Nothing is paid yet: only the day the customer named is kept, for the reminder.
    odeme_sozu(input) {
        const cari = inboxCari(input.cari), problem = setDebtPromise(cari, { date: input.tarih, amount: input.tutar === undefined ? null : inboxAmount(input.tutar, 'Tutar'), note: input.not });
        if (problem) throw new Error(problem);
        return { title: `${cari.adi} · ${cari.odemeSozu.tarih} günü ödeyecek`, details: [`Söz verdiği tutar ${formatCurrency(cari.odemeSozu.tutar)}`, `Hesabı değişmez: ${inboxBalanceText(cari.bakiye)}`] };
    },
    // The VAT of a purchase only, for a debt that is already in the account.
    alis_kdv(input) {
        const saved = createVatRecord({ date: inboxDate(input.tarih), company: input.firma, number: input.belgeNo, amount: inboxAmount(input.kdv, 'KDV'), note: input.aciklama });
        return { title: `Alış KDV'si · ${saved.firma} ${formatCurrency(saved.kdvTutari)}`, details: [`${getWorkMonthLabel(getWorkMonthKey(saved.tarih))}${saved.belgeNo ? ` · ${saved.belgeNo}` : ''}`, 'Cari ve kasa değişmez'] };
    },
    telefon(input) {
        const cari = inboxCari(input.cari), tel = plainText(input.telefon), old = cari.tel && cari.tel !== '-' ? cari.tel : '';
        if (!/^[\d\s()+-]+$/.test(tel) || !/^\d{10,13}$/.test(tel.replace(/\D/g, ''))) throw new Error('Telefon numarası geçersiz.');
        cari.tel = tel;
        addAuditLog('Güncellendi', 'Cari', cari.id, `${cari.adi} / Telefon`);
        return { title: `${cari.adi} · Telefon ${tel}`, details: old && old !== tel ? [`Dikkat: kayıtlı numara ${old} idi`] : ['Telefonu yoktu'], ...(old && old !== tel ? { ask: true } : {}) };
    },
    gider(input) {
        const kategori = plainText(input.kategori), aciklama = plainText(input.aciklama).slice(0, 300), date = inboxDate(input.tarih), account = inboxAccount(input.hesap);
        const amount = inboxAmount(input.tutar, 'Tutar'), cari = input.cari === undefined ? null : inboxCari(input.cari);
        if (!kategori) throw new Error('Gider kategorisi yok.');
        if (!['dahil', 'haric', 'yok'].includes(input.kdvTipi) || (input.kdvTipi !== 'yok' && !(typeof input.kdv === 'number' && input.kdv > 0 && input.kdv <= 100))) throw new Error('Giderin KDV bilgisi eksik.');
        const tax = calculateExpenseTax(amount, input.kdvTipi, input.kdv);
        const gider = {
            id: createRecordId(), tarih: date, kategori, aciklama, belgeNo: plainText(input.belgeNo), belgeTutari: amount, kdvTipi: input.kdvTipi, kdvOrani: tax.kdvOrani,
            matrah: tax.matrah, kdvTutari: tax.kdvTutari, tutar: tax.toplam, kasaId: String(account.id), cariId: cari ? String(cari.id) : null, cariAdi: cari?.adi || '', ek: null
        };
        const cash = addCashMovement(account.id, { tip: 'cikis', tutar: gider.tutar, aciklama: `${kategori} - ${aciklama || gider.belgeNo || 'Gider ödemesi'}`, kaynak: 'gider', refId: gider.id, tarih: `${date} 00:00` });
        if (!cash) throw new Error('Gider ödemesi kasa/banka hesabına yazılamadı.');
        gider.kasaHareketId = cash.id;
        db.giderler.push(gider);
        addAuditLog('Oluşturuldu', 'Gider', gider.id, `${kategori} / ${formatCurrency(gider.tutar)}`);
        return { title: `Gider · ${kategori} ${formatCurrency(gider.tutar)}`, details: [`${account.ad} hesabından çıkar${inboxDateNote(date)}`, ...(aciklama ? [aciklama] : []), ...(tax.kdvTutari > 0 ? [`İçindeki KDV: ${formatCurrency(tax.kdvTutari)}`] : [])] };
    }
});

function inboxMoveOrder(order, status, options) {
    const error = getOrderStatusChangeError(order, status);
    if (error) throw new Error(`${order.orderNo}: ${error}`);
    if (!applyOrderStatusChange(order, status, options)) throw new Error(`${order.orderNo} güncellenemedi.`);
}

function isInboxPacketDone(id) {
    return getDBArray('denetimKayitlari').some(record => record.entityType === INBOX_AUDIT_TYPE && String(record.entityId) === String(id));
}

// Works on a copy: the live records are put back before this returns, whatever happens. All of a packet or none of it.
function prepareInboxPacket(packet) {
    const live = db, showAlert = window.alert;
    let complaint = '';
    try {
        inboxCheckFields(packet, ['surum', 'kimlik', 'islemler'], 'Kayıt dosyası');
        if (packet.surum !== 1) throw new Error('Bu kayıt dosyası programın başka bir sürümü için hazırlanmış.');
        if (typeof packet.kimlik !== 'string' || !/^[\w.-]{4,100}$/.test(packet.kimlik)) throw new Error('Kayıt dosyasının kimliği yok.');
        if (isInboxPacketDone(packet.kimlik)) throw new Error('Bu kayıt daha önce işlendi.');
        if (!Array.isArray(packet.islemler) || !packet.islemler.length || packet.islemler.length > 20) throw new Error('Bir dosyada 1 ile 20 arasında işlem olmalıdır.');
        const known = new Set(buildAccountCheckReport(live).findings.map(finding => JSON.stringify(finding)));
        db = JSON.parse(JSON.stringify(live));
        // The shared checks speak through alert(); here their message becomes the reason on the card.
        window.alert = message => { complaint = complaint || String(message ?? ''); };
        const context = {}, entries = packet.islemler.map(operation => {
            const type = operation?.tip, action = Object.hasOwn(INBOX_ACTIONS, type) ? INBOX_ACTIONS[type] : null;
            if (!action) throw new Error(`"${plainText(type).slice(0, 40) || '?'}" işlemi yapılamaz.`);
            const { tip, ...input } = operation;
            inboxCheckFields(input, INBOX_FIELDS[type], `"${type}" işlemi`);
            const entry = action(input, context);
            if (complaint || !entry) throw new Error(complaint || 'Kayıt hazırlanamadı.');
            return entry;
        });
        addAuditLog('İşlendi', INBOX_AUDIT_TYPE, packet.kimlik, entries.map(entry => entry.title).join(' / ').slice(0, 1000));
        const candidate = validateAndNormalizeDB(db);
        const broken = buildAccountCheckReport(candidate).findings.find(finding => !known.has(JSON.stringify(finding)));
        if (broken) throw new Error(`Hesap kontrolü bu kaydı uygun bulmadı: ${plainText(broken.title)}`);
        return { entries, candidate };
    } catch (error) {
        return { error: complaint || error?.message || String(error) };
    } finally {
        db = live;
        window.alert = showAlert;
    }
}

function readInboxFile(file) {
    const view = { name: file.name, data: file.data };
    if (file.error) return { ...view, error: file.error };
    let packet;
    try { packet = JSON.parse(file.data); }
    catch (_) { return { ...view, broken: true, error: 'Kayıt dosyası okunamadı; dosya bozuk veya eksik.' }; }
    const prepared = prepareInboxPacket(packet);
    return { ...view, packet, entries: prepared.entries || [], error: prepared.error || '' };
}

function getInboxSignature(item) {
    return JSON.stringify([item?.name, item?.data, item?.entries, item?.error]);
}

// The setting is only changed on the settings page; a record file can never turn it on.
function isInboxAutomatic(item) {
    return db.ayarlar?.gelenKayitSormadan === true && !item.error && !item.entries.some(entry => entry.ask) && !inboxHeldFiles.has(item.name);
}

function renderInbox() {
    const panel = document.getElementById('inbox-panel'), pill = document.getElementById('inbox-pill'), item = inboxItems[0] && !isInboxAutomatic(inboxItems[0]) ? inboxItems[0] : null;
    if (!panel || !pill) return;
    panel.hidden = !item || inboxCollapsed;
    pill.hidden = !item || !inboxCollapsed;
    if (!item) return;
    document.getElementById('inbox-pill-text').textContent = `${inboxItems.length} yeni kayıt bekliyor`;
    document.getElementById('inbox-title').textContent = item.error ? 'Bu kayıt işlenemez' : 'Yeni kayıt geldi';
    document.getElementById('inbox-count').textContent = inboxItems.length > 1 ? `1 / ${inboxItems.length}` : '';
    const list = document.getElementById('inbox-entries');
    list.replaceChildren(...(item.error ? [{ title: item.error, details: [`Dosya: ${item.name}`] }] : item.entries).map(entry => {
        const row = document.createElement('li'), title = document.createElement('strong');
        title.textContent = entry.title;
        row.append(title, ...entry.details.map(detail => { const line = document.createElement('span'); line.textContent = detail; return line; }));
        return row;
    }));
    panel.classList.toggle('is-error', !!item.error);
    const apply = document.getElementById('inbox-apply');
    apply.hidden = !!item.error;
    apply.disabled = inboxBusy;
    document.getElementById('inbox-reject').disabled = inboxBusy;
    document.getElementById('inbox-reject-label').textContent = item.error ? 'Kaldır' : 'Reddet';
}

async function closeInboxFile(name, result) {
    try {
        const response = await window.electronAPI.closeInboxFile(name, result);
        return response?.success ? '' : (response?.error || 'Dosya taşınamadı.');
    } catch (error) { return error?.message || String(error); }
}

async function checkInbox() {
    if (inboxBusy || startupHydrationPending || startupPersistenceBlocked || !window.electronAPI?.readInbox) return;
    let response;
    try { response = await window.electronAPI.readInbox(); }
    catch (_) { return; }
    // A record may have been applied while the folder was being read.
    if (inboxBusy || !response?.success) return;
    const seen = new Map(), items = [];
    for (const file of response.files) {
        const item = readInboxFile(file);
        seen.set(file.name, file.data);
        if (item.packet && isInboxPacketDone(item.packet.kimlik)) { await closeInboxFile(file.name, 'islendi'); continue; }
        if (!item.broken || inboxLastSeen.get(file.name) === file.data) items.push(item);
    }
    inboxLastSeen = seen;
    if (inboxBusy) return;
    const fresh = items.some(item => !inboxItems.some(shown => shown.name === item.name));
    if (items.map(getInboxSignature).join() !== inboxItems.map(getInboxSignature).join()) {
        inboxItems = items;
        if (fresh) inboxCollapsed = false;
    }
    renderInbox();
    // Always in the order they came: a record that needs an answer keeps the later ones waiting.
    if (inboxItems.length && isInboxAutomatic(inboxItems[0]) && Date.now() - inboxLastInput >= INBOX_QUIET_MS && !isInboxBlocked()) await saveInboxItem(true);
}

function isInboxBlocked() {
    return quickSaleSaving || sheetCutSaving || !!activeConfirmation || startupPersistenceBlocked;
}

window.collapseInbox = function(collapsed) {
    inboxCollapsed = collapsed;
    renderInbox();
};

window.applyInboxItem = () => saveInboxItem(false);

async function saveInboxItem(automatic) {
    const shown = inboxItems[0];
    if (!shown || shown.error || inboxBusy) return;
    if (isInboxBlocked()) return alert('Önce ekrandaki soruyu veya süren kaydı bitirin, sonra İşle deyin.');
    const prepared = prepareInboxPacket(shown.packet), current = { ...shown, entries: prepared.entries || [], error: prepared.error || '' };
    if (getInboxSignature(current) !== getInboxSignature(shown)) {
        inboxItems[0] = current;
        renderInbox();
        return automatic ? undefined : alert('Kayıtlar bu arada değişti. Karttaki son hâline bakıp yeniden karar verin.');
    }
    // Nothing may change between the copy and the save; the screen is held as in a quick sale, forms keep their content.
    inboxBusy = quickSaleSaving = true;
    renderInbox();
    const focused = document.activeElement;
    const surfaces = [...document.body.children].filter(el => !['SCRIPT', 'STYLE'].includes(el.tagName)).map(el => [el, el.inert]);
    surfaces.forEach(([el]) => { el.inert = true; });
    let result;
    try {
        const backup = await triggerAutoBackup(JSON.stringify(db));
        if (backup?.success === false) throw new Error(`Önce yedek alınamadı: ${backup.error || 'Bilinmeyen hata'}`);
        result = await replaceDatabaseSafely(prepared.candidate);
    } catch (error) { result = { success: false, error: error?.message || String(error) }; }
    finally {
        surfaces.forEach(([el, inert]) => { el.inert = inert; });
        quickSaleSaving = false;
        if (focused?.isConnected && focused !== document.body) focused.focus({ preventScroll: true });
    }
    if (!result.success) {
        inboxBusy = false;
        inboxHeldFiles.add(shown.name);
        renderInbox();
        return alert(`Kayıt işlenemedi, hiçbir şey değişmedi: ${result.error}`);
    }
    inboxItems.shift();
    renderAll();
    renderMonthProfit();
    // Even if the file stays, its number is in the history of changes, so it cannot be applied twice.
    await closeInboxFile(shown.name, 'islendi');
    inboxBusy = false;
    renderInbox();
    showToast({ type: 'success', title: 'Kayıt işlendi', message: shown.entries.map(entry => entry.title).join('\n'), duration: automatic ? 12000 : undefined });
}

window.rejectInboxItem = async function() {
    const shown = inboxItems[0];
    if (!shown || inboxBusy) return;
    inboxBusy = true;
    renderInbox();
    const error = await closeInboxFile(shown.name, 'reddedildi');
    inboxBusy = false;
    if (!error) inboxItems.shift();
    renderInbox();
    if (error) return alert(`Kayıt kaldırılamadı: ${error}`);
    showToast({ type: 'info', title: 'Kayıt reddedildi', message: 'Hiçbir şey değişmedi.' });
};

// Saved at once: this settings page has no save button.
window.setInboxAutomatic = function(enabled) {
    db.ayarlar.gelenKayitSormadan = enabled === true;
    addAuditLog('Güncellendi', 'Ayar', 'gelen-kayit', enabled ? 'Gelen kayıtlar sormadan işlensin' : 'Gelen kayıtlar sorulsun');
    saveDB();
    showToast({ type: 'success', title: 'Ayar kaydedildi', message: enabled ? 'Doğru kayıtlar bundan sonra sormadan işlenir.' : 'Gelen kayıtlar bundan sonra size sorulur.' });
};

function startInboxWatch() {
    if (!window.electronAPI?.readInbox) return;
    // Pressing a button of the card must not take the cursor out of the field that is being filled.
    ['inbox-panel', 'inbox-pill'].forEach(id => document.getElementById(id)?.addEventListener('mousedown', event => event.preventDefault()));
    ['keydown', 'pointerdown', 'input'].forEach(type => document.addEventListener(type, () => { inboxLastInput = Date.now(); }, true));
    checkInbox();
    setInterval(checkInbox, INBOX_POLL_MS);
}
