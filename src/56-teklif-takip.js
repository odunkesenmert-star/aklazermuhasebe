// AK LAZER ERP — Teklif revizyonları, teklif takibi ve hatırlatma, hazır kalem listesi.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// --- Revisions: a changed quote keeps its number; every earlier state stays readable and printable ---
function getQuoteDisplayNo(quote) {
    return `${quote?.teklifNo || 'Teklif'}${Number(quote?.revizyon) > 0 ? ` · Rev. ${quote.revizyon}` : ''}`;
}

function getQuoteRevisions(quote) {
    return (Array.isArray(quote?.revizyonlar) ? quote.revizyonlar : []).filter(entry => entry && typeof entry === 'object' && entry.veri && typeof entry.veri === 'object' && !Array.isArray(entry.veri));
}

// Replaces the content of a saved quote and returns a function that puts everything back.
function reviseQuote(quote, quoteData) {
    const original = JSON.parse(JSON.stringify(quote));
    const { revizyonlar, ...previous } = original;
    const restore = content => {
        Object.keys(quote).forEach(key => delete quote[key]);
        Object.assign(quote, content);
    };
    restore({
        ...quoteData,
        id: original.id, teklifNo: original.teklifNo,
        tarih: formatTRDate(), ilkTarih: original.ilkTarih || original.tarih,
        durum: 'Revize Edildi', durumTarihi: formatTRDateTime(),
        revizyon: (Number(original.revizyon) || 0) + 1,
        revizyonlar: [...getQuoteRevisions(original), { revizyon: Number(original.revizyon) || 0, kapanis: formatTRDateTime(), veri: previous }]
    });
    return () => restore(original);
}

// Finds what the form content should be saved as: the quote it already is, a new revision, or a new quote.
// `proceed` receives the quote, how it was saved, and an undo for a step that fails afterwards.
function resolveQuoteForSave(quoteData, proceed) {
    const fingerprint = getQuoteFingerprint(quoteData);
    const quotes = getDBArray('teklifler');
    const remember = quote => { activeQuoteId = quote.id; activeQuoteFingerprint = fingerprint; };
    const same = quotes.find(quote => quote.id === activeQuoteId && activeQuoteFingerprint === fingerprint && hasSameMaterialPricing(quote, quoteData))
        || findMatchingPendingQuote(fingerprint, quoteData);
    if (same) return proceed(same, 'same', () => {}, remember);

    const auditCount = getDBArray('denetimKayitlari').length;
    const undoAudit = () => { if (Array.isArray(db.denetimKayitlari)) db.denetimKayitlari.length = auditCount; };
    const saveAsNew = () => {
        const numbering = JSON.parse(JSON.stringify(db.ayarlar?.numaralandirma ?? null));
        const created = createQuoteRecord(quoteData);
        db.teklifler.push(created);
        proceed(created, 'new', () => {
            db.teklifler = getDBArray('teklifler').filter(item => item !== created);
            if (db.ayarlar && numbering !== null) db.ayarlar.numaralandirma = numbering;
            undoAudit();
        }, remember);
    };
    const active = quotes.find(quote => quote.id === activeQuoteId && !quote.orderId && String(quote.customerId) === String(quoteData.customerId));
    if (!active) return saveAsNew();
    const next = (Number(active.revizyon) || 0) + 1;
    // The form keeps the last quote on screen, so a different job for the same customer looks like a change of it.
    confirmAction(`Formdaki bilgiler ${getQuoteDisplayNo(active)} teklifinden farklı (${formatCurrency(active.total)} → ${formatCurrency(quoteData.total)}). Aynı işin değişikliğiyse revizyon, başka bir işse yeni teklif olarak kaydedin.`, () => {
        if (!getDBArray('teklifler').includes(active) || active.orderId) return alert('Teklif bu sırada değişti. Listeden yeniden açın.');
        const undo = reviseQuote(active, quoteData);
        proceed(active, 'revised', () => { undo(); undoAudit(); }, remember);
    }, { title: 'Teklif Nasıl Kaydedilsin?', confirmLabel: `Revizyon ${next} olarak kaydet`, alternateLabel: 'Yeni teklif olarak kaydet', danger: false, onAlternate: saveAsNew });
}

function addQuoteSaveAudit(quote, how, note = '') {
    if (how === 'new') addAuditLog('Oluşturuldu', 'Teklif', quote.id, `${quote.teklifNo} / ${note || formatCurrency(quote.total)}`);
    if (how === 'revised') addAuditLog('Güncellendi', 'Teklif', quote.id, `${getQuoteDisplayNo(quote)} / ${formatCurrency(quote.total)}`);
}

function getQuoteRevisionsHTML(quote) {
    const revisions = getQuoteRevisions(quote);
    if (!revisions.length) return '';
    return `<div class="quote-revisions"><span>Önceki sürümler</span>${revisions.map((entry, index) => `<div>
        <strong>${entry.revizyon ? `Rev. ${escapeHTML(entry.revizyon)}` : 'İlk teklif'}</strong><span>${escapeHTML(entry.veri.tarih || '-')}</span><span>${escapeHTML(formatCurrency(entry.veri.total))}</span>
        <button type="button" class="quote-item-link" onclick="printQuoteRevision(${escapeJSStringForAttr(quote.id)}, ${index})">Yazdır</button></div>`).reverse().join('')}</div>`;
}

window.printQuoteRevision = function(id, index) {
    const quote = getDBArray('teklifler').find(item => String(item.id) === String(id));
    const entry = getQuoteRevisions(quote)[index];
    if (!entry) return alert('Teklif sürümü bulunamadı.');
    printQuoteDocument({ ...entry.veri, teklifNo: quote.teklifNo, revizyon: entry.revizyon });
};

// Shows whether the form is a fresh quote or an edit of a saved one.
function updateQuoteFormHeading() {
    const kicker = document.getElementById('quote-form-state');
    if (!kicker) return;
    const active = getDBArray('teklifler').find(quote => quote.id === activeQuoteId);
    document.getElementById('quote-form-title').textContent = active ? 'Teklifi Düzenle' : 'Yeni Teklif Hazırla';
    kicker.textContent = !active ? 'Yeni kayıt' : `${getQuoteDisplayNo(active)}${active.orderId ? ' · iş emrine dönüştü' : ' açık'}`;
}

// --- Follow-up: quotes that still wait for an answer ---
const QUOTE_SOON_DAYS = 3;

const QUOTE_WAITING_DAYS = 3;

const QUOTE_EXPIRED_KEEP_DAYS = 30;

function getQuoteFollowUps(now = new Date()) {
    const day = date => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
    const today = day(now);
    return getDBArray('teklifler').filter(quote => !quote.orderId && !['Onaylandı', 'Reddedildi'].includes(quote.durum) && String(quote.customerId) !== 'internal').map(quote => {
        const start = parseTRDate(quote.tarih);
        if (!plainText(quote.tarih) || Number.isNaN(start.getTime())) return null;
        const validDays = Number(quote.gecerlilikGun) > 0 ? Number(quote.gecerlilikGun) : getDocumentSettings().teklifGecerlilikGun;
        const daysLeft = day(start) + validDays - today;
        const contacted = plainText(quote.hatirlatmaTarihi) ? parseTRDate(quote.hatirlatmaTarihi) : start;
        const silentDays = today - day(Number.isNaN(contacted.getTime()) ? start : contacted);
        const state = daysLeft < 0 ? 'expired' : daysLeft <= QUOTE_SOON_DAYS ? 'soon' : silentDays >= QUOTE_WAITING_DAYS ? 'waiting' : 'fresh';
        return { quote, daysLeft, silentDays, state };
    }).filter(entry => entry && entry.daysLeft >= -QUOTE_EXPIRED_KEEP_DAYS)
        .sort((a, b) => ['soon', 'waiting', 'expired', 'fresh'].indexOf(a.state) - ['soon', 'waiting', 'expired', 'fresh'].indexOf(b.state) || a.daysLeft - b.daysLeft);
}

function getQuoteFollowUpLabel({ quote, state, daysLeft, silentDays }) {
    if (state === 'expired') return `Süresi ${-daysLeft} gün önce doldu`;
    if (state === 'soon') return daysLeft === 0 ? 'Bugün son gün' : `${daysLeft} gün kaldı`;
    return silentDays > 0 ? `${silentDays} gündür cevap yok` : plainText(quote.hatirlatmaTarihi) ? 'Bugün hatırlatıldı' : 'Bugün hazırlandı';
}

function renderQuoteFollowUpCard() {
    const card = document.getElementById('dashboard-alert-quotes');
    if (!card) return;
    const entries = getQuoteFollowUps();
    const count = state => entries.filter(entry => entry.state === state).length;
    const parts = [[count('soon'), 'süresi doluyor'], [count('waiting'), 'cevap bekliyor'], [count('expired'), 'süresi doldu']].filter(([value]) => value);
    const attention = parts.reduce((sum, [value]) => sum + value, 0);
    card.hidden = attention === 0;
    document.getElementById('dash-quote-count').textContent = attention;
    document.getElementById('dash-quote-detail').textContent = parts.map(([value, label]) => `${value} ${label}`).join(' · ');
}

window.openQuoteFollowUps = function() {
    renderQuoteFollowUps();
    openModal('modal-quote-followup');
};

function renderQuoteFollowUps() {
    const body = document.getElementById('quote-followup-tbody');
    if (!body) return;
    const badge = { soon: 'overdue', waiting: 'review', expired: 'overdue', fresh: 'success' };
    body.innerHTML = getQuoteFollowUps().map(entry => {
        const { quote } = entry, id = escapeJSStringForAttr(quote.id);
        return `<tr><td><strong>${escapeHTML(quote.customerName || '-')}</strong><small>${escapeHTML(getQuoteDisplayNo(quote))} · ${escapeHTML(quote.tarih)}</small></td>
            <td class="number-cell">${escapeHTML(formatCurrency(quote.total))}</td>
            <td><span class="finance-status ${badge[entry.state]}">${escapeHTML(getQuoteFollowUpLabel(entry))}</span>${plainText(quote.hatirlatmaTarihi) ? `<small>Son hatırlatma: ${escapeHTML(quote.hatirlatmaTarihi)}</small>` : ''}</td>
            <td><div class="finance-row-actions"><button type="button" class="btn btn-primary" onclick="openQuoteReminder(${id})">Hatırlat</button>
                <button type="button" class="btn btn-outline" onclick="closeModal('modal-quote-followup'); showQuoteDetail(${id})">Aç</button>
                <button type="button" class="btn btn-outline" onclick="rejectQuoteFromFollowUp(${id})">Olmadı</button></div></td></tr>`;
    }).join('') || '<tr><td colspan="4" class="finance-empty"><strong>Cevap bekleyen teklif yok.</strong></td></tr>';
}

window.rejectQuoteFromFollowUp = function(id) {
    const quote = getDBArray('teklifler').find(item => String(item.id) === String(id));
    if (!quote) return;
    confirmAction(`${getQuoteDisplayNo(quote)} (${quote.customerName}) reddedildi olarak işaretlensin mi?`, () => {
        setQuoteStatus(quote.id, 'Reddedildi');
        renderQuoteFollowUps();
        renderQuoteFollowUpCard();
    }, { title: 'Teklif Olmadı', confirmLabel: 'Reddedildi Yap' });
};

window.openQuoteReminder = function(id) {
    const quote = getDBArray('teklifler').find(item => String(item.id) === String(id));
    if (!quote) return alert('Teklif bulunamadı.');
    const entry = getQuoteFollowUps().find(item => item.quote === quote);
    const lastDay = addDaysToTRDate(quote.tarih, Number(quote.gecerlilikGun) > 0 ? Number(quote.gecerlilikGun) : getDocumentSettings().teklifGecerlilikGun);
    const subject = getRecordSubject(quote);
    const validity = entry?.state === 'expired' ? 'Teklifimizin geçerlilik süresi doldu; ilgileniyorsanız fiyatı güncelleyebiliriz.' : `Teklifimiz ${lastDay} tarihine kadar geçerlidir.`;
    document.getElementById('quote-reminder-id').value = quote.id;
    document.getElementById('quote-reminder-text').value = `Merhaba ${quote.customerName},\n\n${quote.tarih} tarihli ${getQuoteDisplayNo(quote)} numaralı${subject ? ` "${subject}" konulu` : ''} teklifimizi değerlendirebildiniz mi?\nToplam: ${formatCurrency(quote.total)} (KDV dahil)\n${validity}\n\nSorularınız varsa yardımcı olmak isteriz.\n${getCompanyName()}`;
    openModal('modal-quote-reminder');
};

// The message is only prepared: WhatsApp opens with the text written, and the user presses send there.
window.sendQuoteReminder = async function(channel) {
    const quote = getDBArray('teklifler').find(item => String(item.id) === document.getElementById('quote-reminder-id').value);
    if (!quote) return alert('Teklif bulunamadı.');
    const text = document.getElementById('quote-reminder-text').value.trim();
    if (!text) return alert('Mesaj metni boş olamaz.');
    if (channel === 'whatsapp') {
        if (!window.electronAPI?.openWhatsAppMessage) return alert('WhatsApp yalnızca masaüstü uygulamasında açılır. Metni kopyalayabilirsiniz.');
        const cari = findCariByReference(quote.customerId, quote.customerName);
        const result = await window.electronAPI.openWhatsAppMessage({ phone: cari?.tel || cari?.telefon || '', text });
        if (!result?.success) return alert(`WhatsApp açılamadı: ${result?.error || 'Bilinmeyen hata'}`);
        showToast({ type: result.phoneMatched ? 'success' : 'warning', title: 'WhatsApp açıldı', message: result.phoneMatched ? 'Mesajı kontrol edip WhatsApp\'ta gönderin.' : 'Müşterinin telefonu kayıtlı değil; kişiyi WhatsApp\'ta seçin.' });
    } else {
        try { await navigator.clipboard.writeText(text); showToast({ type: 'success', title: 'Metin kopyalandı', message: 'İstediğiniz uygulamaya yapıştırabilirsiniz.' }); }
        catch (_) { return alert('Metin kopyalanamadı. Metni seçip Ctrl+C ile kopyalayın.'); }
    }
    quote.hatirlatmaTarihi = formatTRDate();
    saveDB();
    closeModal('modal-quote-reminder');
    renderQuoteFollowUps();
    renderQuoteFollowUpCard();
};

// --- Ready-made items: the user's own list, managed in Ayarlar ---
const READY_ITEM_LIMIT = 100;

function normalizeReadyItems(items) {
    const seen = new Set();
    return items.filter(item => item && typeof item === 'object').map(item => ({
        name: plainText(item.name).slice(0, 120), unit: QUOTE_ITEM_UNITS.includes(item.unit) ? item.unit : 'adet', unitPrice: Math.max(0, roundMoney(item.unitPrice)) || null
    })).filter(item => {
        const key = getReadyItemKey(item);
        if (!item.name || seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0, READY_ITEM_LIMIT);
}

function getReadyItemKey(item) {
    return `${normalizeSearchText(item.name)}|${item.unit}`;
}

// Until the user edits the list it holds the standard services.
function getReadyItems() {
    const saved = db?.ayarlar?.hazirKalemler;
    return Array.isArray(saved) ? normalizeReadyItems(saved) : QUOTE_SERVICE_ITEMS.map(item => ({ name: item.name, unit: item.unit, unitPrice: item.fallbackPrice || null }));
}

function getHiddenItemKeys() {
    return new Set(Array.isArray(db?.ayarlar?.gizliKalemler) ? db.ayarlar.gizliKalemler.map(String) : []);
}

window.forgetQuoteItem = function(event, index) {
    event.preventDefault();
    event.stopPropagation();
    const entry = openItemSuggestions[index];
    if (!entry?.item) return;
    db.ayarlar.gizliKalemler = [...getHiddenItemKeys(), getReadyItemKey(entry.item)];
    saveDB(true);
    const input = event.target.closest('.quote-item-name').querySelector('[data-field="name"]');
    openQuoteItemSuggestions(input);
    showToast({ type: 'success', title: 'Listeden kaldırıldı', message: `"${entry.label}" artık önerilmez. Kayıtlı teklifler değişmedi.` });
};

function renderQuickQuoteItems() {
    const container = document.getElementById('quote-quick-items');
    if (!container) return;
    container.innerHTML = getReadyItems().slice(0, 6).map((item, index) => `<button type="button" class="btn btn-outline" data-ready-index="${index}" onclick="addReadyQuoteItem(${index})">+ ${escapeHTML(item.name)}</button>`).join('');
}

window.addReadyQuoteItem = function(index) {
    const item = getReadyItems()[index];
    if (item) addQuoteService(item.name, 'quote-item-lines', item.unit);
};

function getReadyItemRowHTML(item = {}) {
    return `<div class="ready-item-row" data-ready-item>
        <input type="text" class="form-control" data-field="name" maxlength="120" aria-label="Ürün veya hizmet adı" placeholder="Örn: Kaynaklı ayak" value="${escapeHTML(item.name || '')}">
        <select class="form-control" data-field="unit" aria-label="Birim">${QUOTE_ITEM_UNITS.map(unit => `<option value="${unit}"${unit === (item.unit || 'adet') ? ' selected' : ''}>${unit}</option>`).join('')}</select>
        <input type="text" inputmode="decimal" class="form-control quote-item-number" data-field="unitPrice" data-money="true" aria-label="Birim fiyat (₺)" placeholder="Boşsa son fiyat" value="${escapeHTML(item.unitPrice || '')}">
        <button type="button" class="btn btn-outline" aria-label="Satırı sil" title="Satırı sil" onclick="this.closest('[data-ready-item]').remove()"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button></div>`;
}

function renderReadyItemSettings() {
    const container = document.getElementById('ready-item-rows');
    if (container) container.innerHTML = getReadyItems().map(getReadyItemRowHTML).join('');
}

window.addReadyItemRow = function() {
    const container = document.getElementById('ready-item-rows');
    if (container.children.length >= READY_ITEM_LIMIT) return alert(`En fazla ${READY_ITEM_LIMIT} hazır iş ekleyebilirsiniz.`);
    container.insertAdjacentHTML('beforeend', getReadyItemRowHTML());
    container.lastElementChild.querySelector('input').focus();
};

// Returns the edited list, undefined while the standard list is untouched, or null after telling the user which row is wrong.
function readReadyItemSettings() {
    const container = document.getElementById('ready-item-rows');
    if (!container) return undefined;
    const items = [];
    for (const [index, row] of [...container.querySelectorAll('[data-ready-item]')].entries()) {
        const value = field => row.querySelector(`[data-field="${field}"]`).value;
        const name = plainText(value('name')), price = plainText(value('unitPrice'));
        if (!name && !price) continue;
        const unitPrice = price ? parseTRAmount(price) : null;
        const problem = !name ? 'adını yazın' : unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0) ? 'geçerli bir fiyat yazın ya da boş bırakın' : '';
        if (problem) { setSettingsTab('items'); alert(`Hazır İşler, ${index + 1}. satır: ${problem}.`); return null; }
        items.push({ name, unit: value('unit'), unitPrice });
    }
    const cleaned = normalizeReadyItems(items);
    if (cleaned.length !== items.length) { setSettingsTab('items'); alert('Hazır kalemlerde aynı ad ve birim iki kez yazılmış.'); return null; }
    // Saving another setting must not freeze the standard prices as the user's own.
    if (!Array.isArray(db.ayarlar?.hazirKalemler) && JSON.stringify(cleaned) === JSON.stringify(normalizeReadyItems(getReadyItems()))) return undefined;
    return cleaned;
}
