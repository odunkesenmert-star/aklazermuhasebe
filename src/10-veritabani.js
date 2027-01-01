// AK LAZER ERP — Veri yapısı, sürüm geçişleri, doğrulama, kayıt (saveDB), yedekleme, numaralandırma, denetim kaydı, kod dönüşümleri.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// --- Database & Local Storage Logic ---
const DB_KEY = 'AkLazerDB';

const CURRENT_SCHEMA_VERSION = 9;

const defaultNumberingSettings = {
    sacKesim: { prefix: 'KES', next: 1, pad: 4, useYear: true },
    bilgiFisi: { prefix: 'BLG', next: 1, pad: 4, useYear: true },
    hizliSatis: { prefix: 'SAT', next: 1, pad: 4, useYear: true },
    hareket: { prefix: 'HRK', next: 1, pad: 4, useYear: true },
    cari: { prefix: 'CAR', next: 1, pad: 4, useYear: false },
    stok: { prefix: 'STK', next: 1, pad: 2, useYear: false },
    teklif: { prefix: 'TEK', next: 1, pad: 4, useYear: true },
    isEmri: { prefix: 'EMR', next: 1, pad: 4, useYear: true },
    fatura: { prefix: 'FTR', next: 1, pad: 4, useYear: true },
    cekSenet: { prefix: 'CS', next: 1, pad: 4, useYear: true },
    odemePlani: { prefix: 'VP', next: 1, pad: 4, useYear: true },
    kasa: { prefix: 'KASA', next: 2, pad: 3, useYear: false }
};

// Printed-document defaults. Bank details keep the account used before they became editable.
const DEFAULT_DOCUMENT_SETTINGS = Object.freeze({
    bankaAdi: 'ZİRAAT BANKASI',
    hesapSahibi: 'MERT ODUNKESEN',
    iban: 'TR04 0001 0090 1065 8664 4050 01',
    teklifGecerlilikGun: 15,
    teslimSuresi: '',
    teslimSekli: '',
    odemeSekli: '',
    hazirlayan: '',
    teklifKosullari: [
        'Kesim, onaylanan DXF / teknik çizime göre yapılır; çizim değişikliği yeni teklif gerektirir.',
        'Teslim süresi sipariş onayı ve çizimlerin tamamlanmasından sonra başlar.',
        'Müşteri malzemesiyle yapılan işlerde fire ve kalan parçalar müşteriye teslim edilir.'
    ].join('\n'),
    makineTeklifKosullari: ''
});

const defaultDB = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    codeMigration: {version:9, mappings:[]},
    sacKesimleri: [],
    hizliSatislar: [],
    cariler: [],
    stoklar: [],
    islemler: [],
    teklifler: [],
    bilgiFisleri: [],
    sarflar: [],
    sabitGiderler: [],
    kdvKayitlari: [],
    giderler: [],
    faturalar: [],
    isEmirleri: [],
    fireler: [],
    personeller: [],
    personelPuantajlari: [],
    cekSenetler: [],
    odemePlanlari: [],
    kasaHesaplari: [
        { id: 1, kodu: 'KASA-001', ad: 'Nakit Kasa', tip: 'nakit', bakiye: 0, tarih: '01.01.2026' },
        { id: 2, kodu: 'BANKA-001', ad: 'Banka Hesabı', tip: 'banka', bakiye: 0, tarih: '01.01.2026' }
    ],
    kasaHareketleri: [],
    stokHareketleri: [],
    denetimKayitlari: [],
    ayarlar: {
        firmaAdi: 'AK LAZER Fiber Lazer Kesimleri',
        telefon: '',
        adres: '',
        eposta: '',
        web: '',
        vergiDairesi: '',
        vergiNo: '',
        belge: { ...DEFAULT_DOCUMENT_SETTINGS },
        numaralandirma: defaultNumberingSettings,
        karlilik: { makineDakikaMaliyeti: 0, iscilikSaatMaliyeti: 0, malzemeKarOrani: 0 }
    }
};

const DB_ARRAY_KEYS = ['sacKesimleri', 'hizliSatislar', 'cariler', 'stoklar', 'islemler', 'teklifler', 'bilgiFisleri', 'sarflar', 'sabitGiderler', 'kdvKayitlari', 'giderler', 'faturalar', 'isEmirleri', 'fireler', 'personeller', 'personelPuantajlari', 'cekSenetler', 'odemePlanlari', 'kasaHesaplari', 'kasaHareketleri', 'stokHareketleri', 'denetimKayitlari'];

function createEmptyDatabase() {
    const fresh = JSON.parse(JSON.stringify(defaultDB));
    DB_ARRAY_KEYS.forEach(key => { fresh[key] = []; });
    fresh.kasaHesaplari = JSON.parse(JSON.stringify(defaultDB.kasaHesaplari));
    fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
    return fresh;
}

const DB_NUMERIC_FIELDS = {
    bilgiFisleri: ['taxRate', 'subTotal', 'tax', 'total'],
    sarflar: ['adet', 'birimFiyat'],
    sabitGiderler: ['tutar', 'kdvOrani', 'gun'],
    kdvKayitlari: ['kdvTutari'],
    hizliSatislar: ['tutar', 'kdvOrani', 'kdvTutari', 'matrah', 'stokMiktar'],
    cariler: ['bakiye', 'ledgerOpeningBalance'],
    stoklar: ['miktar', 'kg', 'en', 'boy', 'kesikEn', 'kesikBoy', 'maliyet', 'kritikSeviye'],
    islemler: ['tutar', 'bakiyeDegisimi'],
    teklifler: ['minutes', 'rate', 'kgAmount', 'kgPrice', 'stokQty', 'operationCost', 'materialCost', 'subTotalBeforeDiscount', 'discountPercent', 'discountAmount', 'subTotal', 'taxRate', 'tax', 'total', 'materialKgPrice', 'materialCostKg', 'materialKg'],
    giderler: ['tutar', 'matrah', 'kdvOrani', 'kdvTutari'],
    faturalar: ['matrah', 'kdvOrani', 'kdvTutari', 'tutar', 'cariBakiyeDegisimi'],
    isEmirleri: [
        'minutes', 'rate', 'kgAmount', 'kgPrice', 'stokQty', 'operationCost', 'materialCost', 'materialKgPrice', 'materialCostKg', 'materialKg',
        'subTotalBeforeDiscount', 'discountPercent', 'discountAmount', 'subTotal', 'taxRate', 'tax', 'total',
        'profitNetRevenue', 'costMaterial', 'costMachineMinutes', 'costMachineRate', 'costMachine',
        'costLaborHours', 'costLaborRate', 'costLabor', 'costExternal', 'costShipping', 'costOther',
        'costScrapRecovery', 'costTotal', 'grossProfit', 'profitMargin', 'gercekSureDk'
    ],
    fireler: ['miktar', 'kg', 'mm', 'en', 'boy'],
    personeller: ['maas', 'varsayilanCalismaGunu'],
    personelPuantajlari: ['geldiGun', 'izinGun', 'eksikGun', 'mesaiSaat', 'mesaiSaatUcreti', 'avans', 'prim', 'brutMaas', 'kesinti', 'ekOdeme', 'netMaas'],
    cekSenetler: ['tutar', 'cariBakiyeDegisimi'],
    odemePlanlari: ['tutar'],
    kasaHesaplari: ['bakiye', 'ledgerOpeningBalance'],
    kasaHareketleri: ['tutar']
};

// Names the record a validation error is about, so the one bad entry can be found and fixed.
function describeRecordForError(record = {}) {
    const label = ['kodu', 'orderNo', 'teklifNo', 'fisNo', 'faturaNo', 'satisNo', 'kesimNo', 'movementNo', 'adi', 'aciklama']
        .map(field => plainText(record[field]))
        .find(Boolean);
    const parts = [];
    if (record.id !== undefined && record.id !== null && record.id !== '') parts.push(`kimlik ${plainText(record.id)}`);
    if (label) parts.push(label.slice(0, 60));
    return parts.length ? ` (${parts.join(', ')})` : '';
}

function normalizeDBRecord(key, item) {
    const record = { ...item };
    (DB_NUMERIC_FIELDS[key] || []).forEach(field => {
        if (record[field] === undefined || record[field] === null || plainText(record[field]) === '') return;
        const parsed = Number(record[field]);
        if (!Number.isFinite(parsed)) {
            throw new Error(`${key} kaydında${describeRecordForError(record)} "${field}" alanı geçerli bir sayı değil.`);
        }
        record[field] = roundMoney(parsed);
    });

    if (record.id !== undefined && record.id !== null && record.id !== '') {
        const numericId = Number(record.id);
        if (Number.isSafeInteger(numericId) && numericId > 0) {
            record.id = numericId;
        } else {
            throw new Error(`${key} kaydında${describeRecordForError(record)} geçersiz kimlik bulundu.`);
        }
    }
    if (key === 'stoklar') {
        ['miktar', 'kg', 'maliyet', 'kritikSeviye'].forEach(field => {
            record[field] = Math.max(0, roundMoney(record[field]));
        });
    }
    if (key === 'bilgiFisleri') Object.assign(record, normalizeInfoSlip(record));
    if (key === 'sarflar') Object.assign(record, normalizeConsumable(record));
    if (key === 'sabitGiderler') Object.assign(record, normalizeFixedExpense(record));
    if (key === 'kdvKayitlari') Object.assign(record, normalizeVatRecord(record));
    if (key === 'teklifler' || key === 'isEmirleri') {
        // Imported quotes and orders: machine lines must be a list of line objects, special terms plain text.
        if (record.machineLines !== undefined) {
            record.machineLines = Array.isArray(record.machineLines)
                ? record.machineLines.filter(line => line && typeof line === 'object' && !Array.isArray(line)).map(calculateMachineLine)
                : [];
        }
        if (record.quoteItems !== undefined) record.quoteItems = getQuoteItems(record);
        if (record.terminTarihi !== undefined) record.terminTarihi = normalizeOrderDueDate(record.terminTarihi);
        if (record.teslimFisi !== undefined) {
            record.teslimFisi = normalizeDeliverySlip(record.teslimFisi);
            if (!record.teslimFisi) delete record.teslimFisi;
        }
        if (record.revizyonlar !== undefined) record.revizyonlar = getQuoteRevisions(record);
        if (record.stockLines !== undefined) {
            record.stockLines = Array.isArray(record.stockLines)
                ? record.stockLines.filter(part => part && typeof part === 'object' && !Array.isArray(part) && part.stokId).map(normalizeOrderStockPart)
                : [];
        }
        if (record.ozelKosullar !== undefined) {
            record.ozelKosullar = typeof record.ozelKosullar === 'string'
                ? record.ozelKosullar.split(/\r?\n/).map(plainText).filter(Boolean).slice(0, 8).join('\n')
                : '';
        }
    }
    return record;
}

function mergeNumberingSettings(rawSettings = {}) {
    const merged = JSON.parse(JSON.stringify(defaultNumberingSettings));
    Object.keys(merged).forEach(key => {
        if (rawSettings[key] && typeof rawSettings[key] === 'object' && !Array.isArray(rawSettings[key])) {
            merged[key] = { ...merged[key], ...rawSettings[key] };
        }
        merged[key].prefix = plainText(merged[key].prefix || defaultNumberingSettings[key].prefix).toUpperCase();
        merged[key].next = Math.max(1, parseInt(merged[key].next, 10) || defaultNumberingSettings[key].next);
        merged[key].pad = Math.max(1, parseInt(merged[key].pad, 10) || defaultNumberingSettings[key].pad);
        merged[key].useYear = !!merged[key].useYear;
        merged[key].series = Object.fromEntries(Object.entries(merged[key].series || {}).filter(([bucket, next]) => typeof bucket === 'string' && Number.isSafeInteger(next) && next > 0));
    });
    return merged;
}

const NUMBERING_RECORD_SOURCES = Object.freeze({
    hareket: Object.freeze({ collection: 'islemler', field: 'movementNo' }),
    cari: Object.freeze({ collection: 'cariler', field: 'kodu' }),
    sacKesim: Object.freeze({ collection: 'sacKesimleri', field: 'kesimNo' }),
    hizliSatis: Object.freeze({ collection: 'hizliSatislar', field: 'satisNo' }),
    stok: Object.freeze({ collection: 'stoklar', field: 'kodu' }),
    teklif: Object.freeze({ collection: 'teklifler', field: 'teklifNo' }),
    bilgiFisi: Object.freeze({ collection: 'bilgiFisleri', field: 'fisNo' }),
    isEmri: Object.freeze({ collection: 'isEmirleri', field: 'orderNo' }),
    fatura: Object.freeze({ collection: 'faturalar', field: 'faturaNo' }),
    cekSenet: Object.freeze({ collection: 'cekSenetler', field: 'belgeNo' }),
    odemePlani: Object.freeze({ collection: 'odemePlanlari', field: 'planNo' }),
    kasa: Object.freeze({ collection: 'kasaHesaplari', field: 'kodu' })
});

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getSerialSequence(value, config) {
    const serial = plainText(value).toUpperCase();
    if (!serial) return null;
    const prefix = escapeRegExp(plainText(config.prefix).toUpperCase());
    const yearPart = config.useYear ? `-${new Date().getFullYear()}` : '';
    const match = serial.match(new RegExp(`^${prefix}${yearPart}-(\\d+)$`));
    if (!match) return null;
    const sequence = Number(match[1]);
    return Number.isSafeInteger(sequence) && sequence > 0 ? sequence : null;
}

function reconcileNumberingSettings(database, settings) {
    const reconciled = mergeNumberingSettings(settings);
    for (const [type, config] of Object.entries(reconciled)) {
        if (type === 'stok') {
            const pattern = new RegExp('^(' + escapeRegExp(config.prefix) + '-[0-9.]+MM)-(\\d+)$');
            for (const stock of database.stoklar || []) for (const code of [stock.kodu, ...getCodeAliases(stock)]) {
                const match = String(code || '').match(pattern);
                if (match) config.series[match[1]] = Math.max(config.series[match[1]] || 1, Number(match[2]) + 1);
            }
            continue;
        }
        const bucket = numberingBucket(config), next = nextDisplaySequence(database, type, config, bucket);
        config.series[bucket] = next; config.next = next; config.activeSeries = bucket;
    }
    return reconciled;
}

function assertUniqueRecordIds(database) {
    DB_ARRAY_KEYS.forEach(key => {
        const seen = new Set();
        database[key].forEach(record => {
            if (record.id === undefined || record.id === null || record.id === '') return;
            if (seen.has(record.id)) {
                throw new Error(`${key} kayıtlarında yinelenen kimlik bulundu: ${record.id}`);
            }
            seen.add(record.id);
        });
    });
}

function migrateDatabase(rawData) {
    const migrated = JSON.parse(JSON.stringify(rawData));
    const version = Math.max(1, parseInt(migrated.schemaVersion, 10) || 1);

    if (version < 2) {
        if (!Array.isArray(migrated.denetimKayitlari)) migrated.denetimKayitlari = [];
    }

    if (version < 3) {
        if (!migrated.ayarlar || typeof migrated.ayarlar !== 'object') migrated.ayarlar = {};
        if (!migrated.ayarlar.karlilik || typeof migrated.ayarlar.karlilik !== 'object') {
            migrated.ayarlar.karlilik = { makineDakikaMaliyeti: 0, iscilikSaatMaliyeti: 0 };
        }
        if (Array.isArray(migrated.isEmirleri)) {
            migrated.isEmirleri.forEach(order => {
                if (order && !order.costStatus) order.costStatus = 'Eksik';
            });
        }
    }

    if (version < 4) {
        if (Array.isArray(migrated.stoklar)) {
            migrated.stoklar.forEach(stok => {
                const match = String(stok?.ebat || '').match(/^\s*([\d.,]+)\s*[xX×]\s*([\d.,]+)\s*$/);
                // "1.500x3.000" is 1500 × 3000 mm in Turkish notation, not 1.5 × 3.
                if (stok && stok.en === undefined) stok.en = match ? parseTRAmount(match[1]) || 0 : 0;
                if (stok && stok.boy === undefined) stok.boy = match ? parseTRAmount(match[2]) || 0 : 0;
            });
        }
        if (Array.isArray(migrated.cekSenetler)) {
            migrated.cekSenetler.forEach(record => {
                if (record && !Array.isArray(record.durumGecmisi)) {
                    record.durumGecmisi = [{
                        durum: record.durum || 'beklemede',
                        tarih: record.tarih || formatTRDateTime(),
                        aciklama: 'Eski kayıttan aktarılan durum'
                    }];
                }
            });
        }
    }

    if (version < 7) migrateStockKgCosts(migrated);
    if (version < 8) migrateStockIdentity(migrated);
    if (version < 9) migrateReadableCodes(migrated);
    migrated.schemaVersion = CURRENT_SCHEMA_VERSION;
    return migrated;
}

// The migration step copies the data through JSON, which silently turns NaN and Infinity into null.
// A broken amount must stop the save and name its record instead of being written as an empty field.
function assertNoBrokenNumbers(source) {
    DB_ARRAY_KEYS.forEach(key => {
        if (!Array.isArray(source[key])) return;
        source[key].forEach(record => {
            if (!record || typeof record !== 'object') return;
            (DB_NUMERIC_FIELDS[key] || []).forEach(field => {
                if (typeof record[field] === 'number' && !Number.isFinite(record[field])) {
                    throw new Error(`${key} kaydında${describeRecordForError(record)} "${field}" alanı geçerli bir sayı değil.`);
                }
            });
        });
    });
}

function validateAndNormalizeDB(rawData, requireRecords = false) {
    const source = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('Yedek dosyası geçerli bir veri objesi değil.');
    }
    assertNoBrokenNumbers(source);
    // Looked at before migration, which stamps every object with a schema version.
    const hasRecognizedBackupShape = DB_ARRAY_KEYS.some(key => Array.isArray(source[key]));
    if (requireRecords && !hasRecognizedBackupShape) {
        throw new Error('Yedek dosyasında tanınan AK LAZER veri yapısı bulunamadı.');
    }
    const parsed = migrateDatabase(source);

    const normalized = JSON.parse(JSON.stringify(defaultDB));
    DB_ARRAY_KEYS.forEach(key => {
        normalized[key] = Array.isArray(parsed[key])
            ? parsed[key]
                .filter(item => item && typeof item === 'object' && !Array.isArray(item))
                .map(item => normalizeDBRecord(key, item))
            : [];
    });
    for (const cut of normalized.sacKesimleri) {
        if (!Array.isArray(cut.pieces) || !Array.isArray(cut.movements) || !['active','cancelled'].includes(cut.status)) throw new Error('Sac kesimi kaydının parça veya durum bilgisi eksik.');
    }
    if (!normalized.kasaHesaplari.length) {
        normalized.kasaHesaplari = JSON.parse(JSON.stringify(defaultDB.kasaHesaplari));
    }

    normalized.codeMigration = {version:9, mappings:(Array.isArray(parsed.codeMigration?.mappings) ? parsed.codeMigration.mappings : []).filter(m => m && ['stok','cari'].includes(m.type)).map(m => ({type:m.type,id:m.id,from:plainText(m.from),to:plainText(m.to)}))};
    normalized.ayarlar = parsed.ayarlar && typeof parsed.ayarlar === 'object' && !Array.isArray(parsed.ayarlar)
        ? { ...defaultDB.ayarlar, ...parsed.ayarlar }
        : { ...defaultDB.ayarlar };
    normalized.ayarlar.numaralandirma = reconcileNumberingSettings(
        normalized,
        parsed.ayarlar?.numaralandirma
    );
    normalized.ayarlar.karlilik = {
        ...defaultDB.ayarlar.karlilik,
        ...(parsed.ayarlar?.karlilik && typeof parsed.ayarlar.karlilik === 'object' ? parsed.ayarlar.karlilik : {})
    };
    ['makineDakikaMaliyeti', 'iscilikSaatMaliyeti'].forEach(field => {
        normalized.ayarlar.karlilik[field] = Math.max(0, roundMoney(normalized.ayarlar.karlilik[field]));
    });
    normalized.ayarlar.karlilik.malzemeKarOrani = Math.min(1000, Math.max(0, roundMoney(normalized.ayarlar.karlilik.malzemeKarOrani)));
    normalized.ayarlar.belge = getDocumentSettings(normalized.ayarlar);
    if (normalized.ayarlar.hazirKalemler !== undefined) normalized.ayarlar.hazirKalemler = Array.isArray(normalized.ayarlar.hazirKalemler) ? normalizeReadyItems(normalized.ayarlar.hazirKalemler) : undefined;
    normalized.ayarlar.kdvDevirleri = normalizeVatCarries(normalized.ayarlar.kdvDevirleri);
    normalized.ayarlar.gelenKayitSormadan = normalized.ayarlar.gelenKayitSormadan === true;
    if (normalized.ayarlar.gizliKalemler !== undefined) normalized.ayarlar.gizliKalemler = Array.isArray(normalized.ayarlar.gizliKalemler) ? normalized.ayarlar.gizliKalemler.filter(key => typeof key === 'string').slice(-500) : [];
    initializeInvoiceDocuments(normalized);
    syncInvoicePaymentStates(normalized);
    normalized.schemaVersion = CURRENT_SCHEMA_VERSION;
    assertUniqueRecordIds(normalized);
    normalized.cariler.forEach(updateCariStatus);
    normalized.cariler.forEach(normalizeDebtFollowUp);

    return normalized;
}

let storedDBAtStartup = null;

let db;

let startupHasValidLocalDB = false;

let startupPersistenceBlocked = false;

let startupHydrationPending = !!window.electronAPI?.loadDBFromFile;

let persistenceErrorShown = false;

// A failed save must stay on screen until a later save succeeds: a 5-second toast is easy to miss,
// and every following save fails the same way while the user keeps working.
// fileUnreadable: nothing of the user is in memory, so saving again or an emergency backup would only copy an empty program.
function showPersistenceBanner(message, fileUnreadable = false) {
    if (typeof document === 'undefined' || !document?.body) return null;
    let banner = document.getElementById('persistence-error-banner');
    if (!banner) {
        banner = document.createElement('section');
        banner.id = 'persistence-error-banner';
        banner.className = 'persistence-banner';
        banner.setAttribute('role', 'alert');
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-triangle-exclamation';
        icon.setAttribute('aria-hidden', 'true');
        const text = document.createElement('div');
        text.className = 'persistence-banner-text';
        const actions = document.createElement('div');
        actions.className = 'persistence-banner-actions';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary';
        retry.dataset.action = 'retry';
        retry.textContent = 'Tekrar Kaydet';
        retry.addEventListener('click', () => saveDB(true));
        const backup = document.createElement('button');
        backup.type = 'button';
        backup.className = 'btn btn-primary';
        backup.dataset.action = 'backup';
        backup.textContent = 'Acil Yedek Al';
        backup.addEventListener('click', () => window.createManualBackup?.());
        actions.append(retry, backup);
        banner.append(icon, text, actions);
        document.body.prepend(banner);
    }
    const text = banner.querySelector('.persistence-banner-text');
    text.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = fileUnreadable ? 'Kayıtlarınız açılamadı.' : 'Son değişiklikler diske kaydedilemedi.';
    const detail = document.createElement('span');
    detail.textContent = fileUnreadable ? ` ${message}` : ` ${message} Sorun giderilene kadar yaptığınız değişiklikler uygulama kapanınca kaybolabilir. Kapatmadan önce "Acil Yedek Al" ile yedek alın.`;
    text.append(title, detail);
    banner.querySelector('.persistence-banner-actions').style.display = fileUnreadable ? 'none' : '';
    return banner;
}

function hidePersistenceBanner() {
    if (typeof document === 'undefined' || !document) return;
    document.getElementById('persistence-error-banner')?.remove();
}

// A toast shown just before a reload vanishes with the page; carry the message over and show it after.
const PENDING_NOTICE_KEY = 'AkLazerPendingNotice';

function reloadWithNotice(message) {
    try { sessionStorage.setItem(PENDING_NOTICE_KEY, String(message)); } catch (_) { alert(message); }
    location.reload();
}

function showPendingNotice() {
    let message = '';
    try { message = sessionStorage.getItem(PENDING_NOTICE_KEY) || ''; sessionStorage.removeItem(PENDING_NOTICE_KEY); } catch (_) { return; }
    if (message) showToast({ type: 'success', title: 'İşlem tamamlandı', message, duration: 8000 });
}

let lastBackupWarningAt = 0;

function reportBackupWarning(message) {
    console.warn('Otomatik yedek uyarısı:', message);
    if (typeof document === 'undefined' || !document) return;
    addLog(message);
    // Routine saves happen on every change; repeat the warning at most once a minute.
    if (Date.now() - lastBackupWarningAt < 60000) return;
    lastBackupWarningAt = Date.now();
    showToast({ type: 'warning', title: 'Otomatik yedek alınamadı', message, duration: 12000 });
}

function reportPersistenceError(message) {
    console.error('Kalıcı kayıt hatası:', message);
    // The window may already be closed when a late save settles.
    if (typeof document === 'undefined' || !document) return;
    addLog(`Kalıcı kayıt hatası: ${message}`);
    // Success toasts shown for this change were optimistic; take them back.
    const removeSuccess = () => document?.querySelectorAll('#toast-region .app-toast.success, #toast-region .app-toast.impact').forEach(toast => toast.remove());
    removeSuccess();
    // The form that asked for this save shows its own message just after it returns.
    setTimeout(() => { try { removeSuccess(); } catch (_) {} }, 0);
    showPersistenceBanner(message);
    if (persistenceErrorShown) return;
    persistenceErrorShown = true;
    if (IS_AUTOMATED_UI_TEST) setTimeout(() => alert(`DİKKAT: Veriler kalıcı dosyaya yazılamadı.\n\n${message}\n\nUygulamayı kapatmadan önce manuel yedek alın.`), 0);
}

async function triggerAutoBackup(data = '', options = {}) {
    if (!data || !window.electronAPI?.sendBackup) return { success: true, skipped: true };
    try {
        const result = await window.electronAPI.sendBackup(data, options);
        if (!result?.skipped) applyBackupStatus(result?.backupStatus || (result?.success
            ? { success: true, lastSuccessAt: new Date().toISOString(), kind: options.safety === true ? 'safety' : 'auto', available: true }
            : { ...backupStatusView, success: false, error: result?.error || 'Yedekleme tamamlanamadı.' }));
        return result;
    } catch (error) {
        applyBackupStatus({ ...backupStatusView, success: false, error: error?.message || 'Yedekleme tamamlanamadı.' });
        throw error;
    }
}

// Saves can finish out of order (the disk write is asynchronous). Only a save that started after the
// latest failure may clear the warning; an older save finishing late must not hide a newer failure.
let saveSequence = 0;

let lastFailedSaveSequence = 0;

function saveDB(skipRender = false) {
    const sequence = ++saveSequence;
    const markFailed = () => { lastFailedSaveSequence = Math.max(lastFailedSaveSequence, sequence); };
    let data = '';
    let persistencePromise = Promise.resolve({ success: true, localOnly: true });
    try {
        if (startupHydrationPending) {
            return Promise.resolve({ success: false, error: 'Kayıtlar henüz yükleniyor. Yükleme tamamlandığında tekrar deneyin.' });
        }
        if (startupPersistenceBlocked) {
            throw new Error('Diskteki veri okunamadığı için otomatik kayıt güvenlik amacıyla durduruldu. Yedek geri yükleyin veya uygulamayı yeniden başlatın.');
        }
        initializeInvoiceDocuments(db);
        syncInvoicePaymentStates(db);
        const normalized = validateAndNormalizeDB(db);
        db.ayarlar.numaralandirma = normalized.ayarlar.numaralandirma;
        data = JSON.stringify(normalized);
        let cacheWarning = '';
        try {
            localStorage.setItem(DB_KEY, data);
        } catch (error) {
            cacheWarning = error?.message || String(error);
        }
        const hasDiskPersistence = !!window.electronAPI?.saveDBToFile;
        if (cacheWarning && !hasDiskPersistence) {
            throw new Error(`Yerel kayıt güncellenemedi: ${cacheWarning}`);
        }
        // The data file and the rotating backup are separate: a failed backup is not lost data.
        const backupTask = triggerAutoBackup(data).catch(error => ({ success: false, error: error?.message || String(error) }));
        const diskTask = hasDiskPersistence ? window.electronAPI.saveDBToFile(data) : Promise.resolve({ success: true, localOnly: true });
        persistencePromise = Promise.all([diskTask, backupTask]).then(([diskResult, backupResult]) => {
            if (diskResult && diskResult.success === false && !diskResult.skipped) throw new Error(diskResult.error || 'Dosya yazma işlemi başarısız.');
            if (sequence > lastFailedSaveSequence) {
                persistenceErrorShown = false;
                hidePersistenceBanner();
            }
            const backupFailed = backupResult && backupResult.success === false && !backupResult.skipped;
            if (backupFailed) reportBackupWarning(`Veriler kaydedildi ancak otomatik yedek alınamadı: ${backupResult.error || 'Bilinmeyen hata'}`);
            if (cacheWarning) {
                console.warn('Yerel veri önbelleği güncellenemedi; kalıcı disk kaydı kullanılıyor:', cacheWarning);
                return { success: true, cacheWarning: true, ...(backupFailed ? { backupWarning: true } : {}) };
            }
            return backupFailed ? { success: true, backupWarning: true } : { success: true };
        }).catch(error => {
            markFailed();
            reportPersistenceError(error?.message || String(error));
            return { success: false, error: error?.message || String(error) };
        });
    } catch(e) {
        markFailed();
        reportPersistenceError(e?.message || String(e));
        persistencePromise = Promise.resolve({ success: false, error: e?.message || String(e) });
    }
    // Only render what is visible or common
    if (!skipRender && typeof renderAll === 'function') {
        renderAll();
    }
    return persistencePromise;
}

async function replaceDatabaseSafely(candidate) {
    let normalized;
    let data;
    try {
        normalized = validateAndNormalizeDB(candidate);
        data = JSON.stringify(normalized);
    } catch (error) {
        return { success: false, error: error?.message || String(error) };
    }

    if (window.electronAPI?.saveDBToFile) {
        try {
            const fileResult = await window.electronAPI.saveDBToFile(data);
            if (fileResult?.success === false) {
                return { success: false, error: fileResult.error || 'Kalıcı veri dosyası yazılamadı.' };
            }
        } catch (error) {
            return { success: false, error: error?.message || String(error) };
        }
    }

    let cacheWarning = '';
    try {
        localStorage.setItem(DB_KEY, data);
    } catch (error) {
        cacheWarning = error?.message || String(error);
        if (!window.electronAPI?.saveDBToFile) {
            return { success: false, error: `Yerel kayıt güncellenemedi: ${cacheWarning}` };
        }
    }

    db = normalized;
    startupHasValidLocalDB = true;
    startupPersistenceBlocked = false;
    persistenceErrorShown = false;

    try {
        const backupResult = await triggerAutoBackup(data);
        if (backupResult?.success === false) {
            reportBackupWarning(`Yeni veri kaydedildi ancak otomatik yedek alınamadı: ${backupResult.error || 'Bilinmeyen hata'}`);
            return { success: true, backupWarning: true, cacheWarning: !!cacheWarning };
        }
    } catch (error) {
        reportBackupWarning(`Yeni veri kaydedildi ancak otomatik yedek alınamadı: ${error?.message || String(error)}`);
        return { success: true, backupWarning: true, cacheWarning: !!cacheWarning };
    }

    return { success: true, cacheWarning: !!cacheWarning };
}

async function createSafetyBackup(data) {
    try {
        const result = await triggerAutoBackup(data, { safety: true });
        return result?.success === false
            ? { success: false, error: result.error || 'Bilinmeyen yedekleme hatası' }
            : { success: true };
    } catch (error) {
        return { success: false, error: error?.message || String(error) };
    }
}

// Global data guard
function getDBArray(key) {
    if (!db || !db[key]) return [];
    return Array.isArray(db[key]) ? db[key] : [];
}

let lastRecordId = 0;

function createRecordId() {
    const timeBasedId = Date.now() * 1000;
    lastRecordId = Math.max(lastRecordId + 1, timeBasedId);
    return lastRecordId;
}

function getNumberingConfig(type) {
    if (!db.ayarlar) db.ayarlar = { ...defaultDB.ayarlar };
    if (!db.ayarlar.numaralandirma) db.ayarlar.numaralandirma = mergeNumberingSettings();
    db.ayarlar.numaralandirma = mergeNumberingSettings(db.ayarlar.numaralandirma);
    return db.ayarlar.numaralandirma[type] || mergeNumberingSettings()[type];
}

function formatSerialNo(type, increment = false) {
    return formatDatabaseSerial(db, type, increment);
}

function previewSerialNo(type) { return formatSerialNo(type, false); }

function generateSerialNo(type) { return formatSerialNo(type, true); }

function createAuditLogRecord(action, entityType, entityId, detail = '') {
    return {
        id: createRecordId(),
        action: plainText(action || 'İşlem'),
        entityType: plainText(entityType || 'Genel'),
        entityId: entityId ?? null,
        detail: plainText(detail || ''),
        actor: 'Yerel Kullanıcı',
        tarih: new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };
}

function addAuditLog(action, entityType, entityId, detail = '') {
    if (!Array.isArray(db.denetimKayitlari)) db.denetimKayitlari = [];
    const record = createAuditLogRecord(action, entityType, entityId, detail);
    db.denetimKayitlari.push(record);
    return record;
}

function getAuditActionPresentation(action) {
    const value = normalizeLookupText(action);
    if (value.includes('silindi')) return { className: 'is-delete', icon: 'fa-trash-can' };
    if (value.includes('geri alındı') || value.includes('ters')) return { className: 'is-reversal', icon: 'fa-rotate-left' };
    if (value.includes('oluşturuldu')) return { className: 'is-create', icon: 'fa-plus' };
    if (value.includes('güncellendi') || value.includes('değişti')) return { className: 'is-update', icon: 'fa-pen' };
    if (value.includes('onaylandı') || value.includes('kapatıldı') || value.includes('kesinleştirildi')) return { className: 'is-success', icon: 'fa-check' };
    return { className: 'is-neutral', icon: 'fa-circle' };
}

function syncAuditFilterOptions(records = []) {
    const configs = [
        ['audit-entity-filter', records.map(record => plainText(record.entityType || 'Genel'))],
        ['audit-action-filter', records.map(record => plainText(record.action || 'İşlem'))]
    ];
    configs.forEach(([id, values]) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value || 'all';
        const unique = [...new Set(values.filter(Boolean))].sort((left, right) => left.localeCompare(right, 'tr'));
        select.innerHTML = `<option value="all">Tümü</option>${unique.map(value => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join('')}`;
        select.value = unique.includes(current) ? current : 'all';
    });
}

function getFilteredAuditRecordsForReport() {
    const search = normalizeLookupText(document.getElementById('audit-search')?.value || '');
    const entityFilter = document.getElementById('audit-entity-filter')?.value || 'all';
    const actionFilter = document.getElementById('audit-action-filter')?.value || 'all';
    let records = filterByReportDate('audit', getDBArray('denetimKayitlari'));
    if (search) {
        records = records.filter(record => [record.action, record.entityType, record.detail, record.actor, record.tarih]
            .some(value => normalizeLookupText(value).includes(search)));
    }
    if (entityFilter !== 'all') records = records.filter(record => record.entityType === entityFilter);
    if (actionFilter !== 'all') records = records.filter(record => record.action === actionFilter);
    return records;
}

function getSortedAuditRecords() {
    const rows = getFilteredAuditRecordsForReport();
    const sorted = applyListSort('audit', rows, {
        date: record => parseTRDate(record.tarih || ''),
        action: record => record.action || '',
        entity: record => record.entityType || '',
        detail: record => record.detail || '',
        actor: record => record.actor || ''
    });
    return LIST_SORT_STATE.audit ? sorted : sorted.reverse();
}

window.renderAuditTrail = function() {
    const tbody = document.getElementById('audit-tbody');
    if (!tbody) return;
    const allRecords = getDBArray('denetimKayitlari');
    syncAuditFilterOptions(allRecords);
    const rows = getSortedAuditRecords();
    const pageSize = getListPageSize('audit');
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    window.pageAudit = Math.min(Math.max(Number(window.pageAudit) || 1, 1), totalPages);
    const startIndex = (window.pageAudit - 1) * pageSize;
    const paginated = rows.slice(startIndex, startIndex + pageSize);
    const today = formatTRDate();

    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
    };
    setText('audit-stat-total', allRecords.length);
    setText('audit-stat-today', allRecords.filter(record => formatTRDate(parseTRDate(record.tarih || '')) === today).length);
    setText('audit-stat-reversed', allRecords.filter(record => normalizeLookupText(record.action).includes('geri alındı')).length);
    setText('audit-stat-modules', new Set(allRecords.map(record => record.entityType).filter(Boolean)).size);
    setText('audit-page-info', formatListPagination(window.pageAudit, totalPages, rows.length, pageSize));

    const previousButton = document.getElementById('btn-audit-prev');
    const nextButton = document.getElementById('btn-audit-next');
    if (previousButton) previousButton.disabled = window.pageAudit <= 1;
    if (nextButton) nextButton.disabled = window.pageAudit >= totalPages;

    tbody.innerHTML = paginated.length ? paginated.map(record => {
        const presentation = getAuditActionPresentation(record.action);
        return `<tr>
            ${renderSelectionCell('audit', record.id)}
            <td class="audit-date-cell"><strong>${escapeHTML(record.tarih || '-')}</strong><small>#${escapeHTML(record.id)}</small></td>
            <td><span class="audit-action-badge ${presentation.className}"><i class="fa-solid ${presentation.icon}" aria-hidden="true"></i>${escapeHTML(record.action || 'İşlem')}</span></td>
            <td><span class="audit-entity-badge">${escapeHTML(record.entityType || 'Genel')}</span></td>
            <td class="audit-detail-cell">${escapeHTML(record.detail || 'Açıklama bulunmuyor')}</td>
            <td class="audit-actor-cell"><i class="fa-solid fa-desktop" aria-hidden="true"></i>${escapeHTML(record.actor || 'Yerel Kullanıcı')}</td>
        </tr>`;
    }).join('') : renderTableEmptyState(6, 'İşlem kaydı bulunamadı', 'Filtreleri temizleyin veya yeni bir işlem gerçekleştirin.', 'fa-clock-rotate-left');

    updateReportSelectionUI('audit');
    enhanceSortableTableHeaders('audit');
};

window.clearAuditFilters = function() {
    const search = document.getElementById('audit-search');
    const entity = document.getElementById('audit-entity-filter');
    const action = document.getElementById('audit-action-filter');
    if (search) search.value = '';
    if (entity) entity.value = 'all';
    if (action) action.value = 'all';
    clearReportDateRange('audit');
};

let startupHydrationPromise = null;

function hydrateDBFromFileIfNeeded() {
    if (startupHydrationPromise) return startupHydrationPromise;

    startupHydrationPromise = (async () => {
        if (!window.electronAPI?.loadDBFromFile) {
            startupHydrationPending = false;
            if (startupHasValidLocalDB) {
                try { await backupBeforeReadableCodes(storedDBAtStartup); } catch(error) { startupPersistenceBlocked=true; return {success:false,error:error.message}; }
                return { success: true, source: 'local-storage' };
            }
            const saveResult = await saveDB(true);
            return saveResult.success
                ? { success: true, source: 'browser-default' }
                : saveResult;
        }

        try {
            const response = await window.electronAPI.loadDBFromFile();
            if (response && response.success && response.data) {
                try { await backupBeforeReadableCodes(response.data); }
                catch (backupError) { backupError.safetyBackupFailed = true; throw backupError; }
                db = validateAndNormalizeDB(response.data);
                try {
                    localStorage.setItem(DB_KEY, JSON.stringify(db));
                } catch (error) {
                    console.warn('Disk verisi yüklendi ancak yerel önbellek güncellenemedi:', error);
                }
                startupHasValidLocalDB = true;
                startupPersistenceBlocked = false;
                startupHydrationPending = false;
                renderAll();
                return { success: true, source: 'disk' };
            }
            if (response?.missing) {
                startupHydrationPending = false;
                if (startupHasValidLocalDB) await backupBeforeReadableCodes(storedDBAtStartup);
                const source = startupHasValidLocalDB ? 'local-storage-migrated' : 'new-install';
                const saveResult = await saveDB(true);
                return saveResult.success
                    ? { success: true, source, cacheWarning: !!saveResult.cacheWarning }
                    : saveResult;
            }
            throw new Error(response?.error || 'Kalıcı veri dosyası okunamadı.');
        } catch (error) {
            startupHydrationPending = false;
            startupPersistenceBlocked = true;
            console.error('Dosya verisi yüklenemedi:', error);
            // A message that fades away would leave an empty program behind that looks healthy.
            // The file itself may be fine: only the safety copy before the code migration could not be written.
            const advice = error.safetyBackupFailed
                ? 'Veri dosyası okundu, ancak düzenleme öncesi güvenlik yedeği alınamadığı için veriler değiştirilmedi ve otomatik kayıt durduruldu. Belgeler > AkLazerYedek klasörünün yazılabilir olduğunu ve diskte yer bulunduğunu kontrol edip uygulamayı yeniden başlatın. Yedek geri yüklemeniz gerekmez.'
                : /EBUSY|EPERM|EACCES/.test(error.message || '')
                    ? 'Veri dosyası şu anda okunamıyor; başka bir program kullanıyor olabilir. Üzerine yazılmadı. Yeni kayıt girmeyin, programı kapatıp yeniden açın.'
                    : 'Kayıtlı veri dosyası okunamadı ve üzerine yazılmadı. Yeni kayıt girmeyin; Ayarlar bölümünden sağlam bir yedek geri yükleyin.';
            showPersistenceBanner(`${advice} (${error.message})`, true);
            alert(`DİKKAT: ${advice}\n\n${error.message}`);
            return { success: false, error: error.message };
        }
    })();

    return startupHydrationPromise;
}

window.createManualBackup = async function() {
    if (window.electronAPI && window.electronAPI.manualBackup) {
        let data;
        try {
            const normalized = validateAndNormalizeDB(db);
            db.ayarlar.numaralandirma = normalized.ayarlar.numaralandirma;
            data = JSON.stringify(normalized);
        } catch (error) {
            // A bad record must not also block the one way out: offer the data exactly as it is in memory.
            const reason = error?.message || String(error);
            const rawBackup = await askConfirmation(`Veride doğrulanamayan bir kayıt var: ${reason}\n\nVeriler olduğu gibi (ham) yedeklensin mi? Bu acil yedek hatalı kaydı da içerir; geri yüklemeden önce o kaydın düzeltilmesi gerekebilir.`, {
                title: 'Acil Yedek',
                confirmLabel: 'Ham Yedek Al',
                danger: false
            });
            if (!rawBackup) return;
            try {
                data = JSON.stringify(db);
            } catch (rawError) {
                return alert(`Yedeklenecek veri hazırlanamadı: ${rawError?.message || String(rawError)}`);
            }
        }
        
        let response;
        try { response = await window.electronAPI.manualBackup(data); }
        catch (error) { response = { success: false, error: error?.message || 'Yedekleme tamamlanamadı.' }; }
        if (!response?.canceled) applyBackupStatus(response?.backupStatus || (response?.success
            ? { success: true, lastSuccessAt: new Date().toISOString(), kind: 'manual', available: true }
            : { ...backupStatusView, success: false, error: response?.error || 'Yedekleme tamamlanamadı.' }));
        if (response && response.success) {
            alert(`Yedek dosyası başarıyla kaydedildi:\n${response.path}`);
        } else if (response && !response.canceled) {
            alert("Yedekleme sırasında hata oluştu: " + response.error);
        }
    } else {
        alert("Bu özellik sadece masaüstü uygulamasında çalışır.");
    }
}

window.restoreBackupFile = async function() {
    if (window.electronAPI && window.electronAPI.restoreBackup) {
        const confirm1 = await askConfirmation("Geri yükleme işlemi çalışan verilerin yerine seçtiğiniz yedeği koyacaktır. Devam etmek istiyor musunuz?", {
            title: 'Yedekten Geri Yükle',
            confirmLabel: 'Devam Et'
        });
        if (!confirm1) return;

        const confirm2 = await askConfirmation("Son onay: Sistem önce mevcut verilerin güvenlik yedeğini alacak, ardından seçtiğiniz yedeği yükleyecek.", {
            title: 'Geri Yüklemeyi Onaylayın',
            confirmLabel: 'Yedeği Yükle'
        });
        if (!confirm2) return;

        let currentData = '';
        try {
            currentData = JSON.stringify(validateAndNormalizeDB(db));
        } catch (error) {
            return alert(`Mevcut veri doğrulanamadı. Geri yükleme güvenlik amacıyla durduruldu.\n\n${error?.message || String(error)}`);
        }
        if (currentData) {
            const backupResult = await createSafetyBackup(currentData);
            if (!backupResult.success) {
                return alert('Geri yükleme öncesi güvenlik yedeği alınamadı. Mevcut verileri korumak için işlem iptal edildi.');
            }
        }

        const response = await window.electronAPI.restoreBackup();
        if (response && response.success && response.data) {
            try {
                const parsedData = validateAndNormalizeDB(response.data, true);
                const saveResult = await replaceDatabaseSafely(parsedData);
                if (!saveResult.success) return alert(`Yedek doğrulandı ancak kalıcı dosyaya yazılamadı. Mevcut veriler değiştirilmedi.\n\n${saveResult.error || ''}`);
                reloadWithNotice("Veriler başarıyla geri yüklendi.");
            } catch (e) {
                alert("Geçersiz yedek dosyası! İşlem iptal edildi.\nHata: " + e.message);
            }
        } else if (response && !response.canceled) {
            alert("Geri yükleme hatası: " + response.error);
        }
    } else {
        alert("Bu özellik sadece masaüstü uygulamasında çalışır.");
    }
}

window.confirmSafeReset = async function() {
    const inputVal = document.getElementById('input-safe-reset').value;
    if (inputVal === 'SIFIRLA') {
        let currentData = '';
        try {
            currentData = JSON.stringify(validateAndNormalizeDB(db));
        } catch (error) {
            return alert(`Mevcut veri doğrulanamadı. Sıfırlama güvenlik amacıyla durduruldu.\n\n${error?.message || String(error)}`);
        }
        if (currentData) {
            const backupResult = await createSafetyBackup(currentData);
            if (!backupResult.success) return alert('Sıfırlama öncesi yedek alınamadı. Güvenlik için sıfırlama iptal edildi.');
        }
        const freshDB = createEmptyDatabase();
        freshDB.denetimKayitlari.push(createAuditLogRecord('Sıfırlandı', 'Veritabanı', 'all', 'Kullanıcı onayıyla tüm işletme kayıtları temizlendi.'));
        const saveResult = await replaceDatabaseSafely(freshDB);
        if (!saveResult.success) return alert(`Yeni boş veritabanı kalıcı dosyaya yazılamadı. Mevcut veriler değiştirilmedi.\n\n${saveResult.error || ''}`);
        reloadWithNotice("Tüm veriler sıfırlandı.");
    }
}

function rememberDisplayCode(record, code) {
    if (code && code !== record.kodu) record.codeAliases = [...new Set([...getCodeAliases(record), code])];
}

function numberingBucket(config, year = new Date().getFullYear()) {
    return config.prefix + (config.useYear ? '-' + year : '');
}

function nextDisplaySequence(database, type, config, bucket) {
    const source = NUMBERING_RECORD_SOURCES[type];
    const pattern = new RegExp('^' + escapeRegExp(bucket) + '-(\\d+)$');
    let next = Number(config.series?.[bucket]) || 1;
    // Import the older single counter only for the series it actually belongs to.
    if (!config.activeSeries || config.activeSeries === bucket) next = Math.max(next, config.next || 1);
    for (const record of database[source.collection] || []) {
        for (const code of [record[source.field], ...getCodeAliases(record)]) {
            const match = String(code || '').match(pattern);
            if (match && Number.isSafeInteger(Number(match[1]))) next = Math.max(next, Number(match[1]) + 1);
        }
    }
    if (!Number.isSafeInteger(next) || next < 1 || next >= Number.MAX_SAFE_INTEGER) throw Error('Numara sınırına ulaşıldı.');
    return next;
}

function formatDatabaseSerial(database, type, increment = false, prefixOverride = '') {
    database.ayarlar ||= {};
    const settings = mergeNumberingSettings(database.ayarlar.numaralandirma);
    const config = settings[type];
    if (!config || type === 'stok') throw Error('Stok kodu için sac kalınlığı gereklidir.');
    if (prefixOverride) config.prefix = prefixOverride;
    const bucket = numberingBucket(config), next = nextDisplaySequence(database, type, config, bucket);
    const code = bucket + '-' + String(next).padStart(config.pad, '0');
    if (increment) {
        config.series[bucket] = next + 1;
        config.activeSeries = bucket;
        config.next = next + 1;
        database.ayarlar.numaralandirma = settings;
    }
    return code;
}

function migrateReadableCodes(database) {
    database.ayarlar ||= {};
    const old = mergeNumberingSettings(database.ayarlar.numaralandirma);
    for (const [type, defaults] of Object.entries(defaultNumberingSettings)) {
        const config = old[type], previousBucket = numberingBucket(config);
        config.series[previousBucket] = Math.max(config.series[previousBucket] || 1, config.next);
        Object.assign(config, {prefix:defaults.prefix, pad:defaults.pad, useYear:defaults.useYear});
        if (previousBucket !== numberingBucket(config)) { config.activeSeries = previousBucket; config.next = 1; }
    }
    database.ayarlar.numaralandirma = old;
    const mappings = [], roots = new Map();
    const sortedStocks = [...(database.stoklar || [])].sort((a,b) => Number(a.id)-Number(b.id));
    for (const stock of sortedStocks) {
        if (stock.originCutId) continue;
        const key = thicknessCodeKey(stock.mm);
        if (!key) { stock.codeReviewRequired = true; continue; }
        const from = stock.kodu || '', family = key + '|' + (from || 'id:' + stock.id);
        const alreadyFormatted = new RegExp('^STK-' + escapeRegExp(key) + 'MM-\\d+$').test(from);
        const to = roots.get(family) || (alreadyFormatted ? from : stockCodeForThickness(key, true, database));
        roots.set(family, to); stock.kodu = to; stock.codeReviewRequired = false;
        rememberDisplayCode(stock, from);
        if (from !== to) mappings.push({type:'stok', id:stock.id, from, to});
    }
    for (const stock of sortedStocks) {
        if (!stock.originCutId) continue;
        const root = getRootSheetStock(stock, database);
        if (!root || root.codeReviewRequired) { stock.codeReviewRequired = true; continue; }
        const from = stock.kodu || '';
        stock.kodu = root.kodu; stock.rootStockId = root.id; stock.codeReviewRequired = false;
        rememberDisplayCode(stock, from);
        stock.codeAliases = [...new Set([...getCodeAliases(stock), ...getCodeAliases(root)])];
        if (from !== stock.kodu) mappings.push({type:'stok', id:stock.id, from, to:stock.kodu});
    }
    for (const cari of [...(database.cariler || [])].sort((a,b) => Number(a.id)-Number(b.id))) {
        if (/^CAR-\d+$/.test(cari.kodu || '')) continue;
        const from = cari.kodu || '';
        cari.kodu = formatDatabaseSerial(database, 'cari', true);
        rememberDisplayCode(cari, from);
        mappings.push({type:'cari', id:cari.id, from, to:cari.kodu});
    }
    database.codeMigration = {version:9, mappings};
}

async function backupBeforeReadableCodes(data) {
    const raw = typeof data === 'string' ? JSON.parse(data) : data;
    if (!raw || Number(raw.schemaVersion) >= 9 || !((raw.stoklar || []).length || (raw.cariler || []).length)) return;
    const original = typeof data === 'string' ? data : JSON.stringify(data);
    if (window.electronAPI?.sendBackup) {
        const result = await createSafetyBackup(original);
        if (!result.success) throw Error('Kod düzenlemesi öncesi güvenlik yedeği alınamadı. Veriler değiştirilmedi. ' + (result.error || ''));
    } else {
        localStorage.setItem(DB_KEY + '-before-readable-codes', original);
    }
}
