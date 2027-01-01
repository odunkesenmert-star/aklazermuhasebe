// AK LAZER ERP — Ortak altyapı: hata gösterimi, bildirimler, onay penceresi, Türkçe tutar girişi, biçimlendirme, tarih, kaçış yardımcıları, pencereler (modal), ekler.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

window.onerror = function(msg, url, line, col, error) {
   const errDiv = document.createElement('div');
   errDiv.style.cssText = 'position:fixed;top:0;left:0;width:100%;background:red;color:white;z-index:9999;padding:20px;font-size:16px;box-shadow: 0 4px 6px rgba(0,0,0,0.3);';
   errDiv.innerHTML = `<strong>Kritik Hata:</strong> ${String(msg).replace(/[<>&"']/g, '')} <br><small>Satır: ${line}</small><br><button onclick="this.parentElement.remove()" style="margin-top:10px;padding:5px 10px;color:black;">Kapat</button>`;
   document.body.appendChild(errDiv);
};

const APP_LOGO_PATH = 'assets/ak-lazer-logo-wide.png';

const APP_ICON_PATH = 'assets/ak-lazer-icon-ui.png';

const SYSTEM_ALERT = window.alert.bind(window);

const SYSTEM_CONFIRM = window.confirm.bind(window);

const IS_AUTOMATED_UI_TEST = /jsdom/i.test(window.navigator?.userAgent || '');

let activeConfirmation = null;

const confirmationQueue = [];

function inferNotificationType(message) {
    const text = plainText(message).toLocaleLowerCase('tr-TR');
    if (/başarı|kaydedildi|oluşturuldu|tamamlandı|geri yüklendi|kesildi/.test(text)) return 'success';
    if (/dikkat|uyarı|emin misiniz|geri alınamaz/.test(text)) return 'warning';
    if (/hata|geçersiz|geçerli bir|başarısız|bulunamadı|zorunlu|seçin|girin|olamaz|izin verilmez|yetersiz|aşamaz|iptal edildi/.test(text)) return 'error';
    return 'info';
}

function dismissToast(element) {
    if (!element || !element.isConnected) return;
    element.classList.add('is-leaving');
    setTimeout(() => element.remove(), 190);
}

function showToast(input, options = {}) {
    const config = typeof input === 'object' && input !== null
        ? { ...input }
        : { message: String(input ?? ''), ...options };
    const message = String(config.message ?? '');
    const type = config.type || inferNotificationType(message);
    const region = document.getElementById('toast-region');
    if (!region) {
        if (IS_AUTOMATED_UI_TEST) SYSTEM_ALERT(message);
        return null;
    }

    // More than two would cover the buttons of the list behind them.
    while (region.children.length >= 2) region.firstElementChild?.remove();

    const toast = document.createElement('section');
    toast.className = `app-toast ${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const header = document.createElement('div');
    header.className = 'toast-header';
    const title = document.createElement('div');
    title.className = 'toast-title';
    title.textContent = config.title || (type === 'success' ? 'İşlem tamamlandı' : type === 'error' ? 'İşlem tamamlanamadı' : type === 'warning' ? 'Dikkat' : 'Bilgi');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Bildirimi kapat');
    close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    close.addEventListener('click', () => dismissToast(toast));
    header.append(title, close);
    toast.appendChild(header);

    if (message) {
        const body = document.createElement('div');
        body.className = 'toast-message';
        body.textContent = message;
        toast.appendChild(body);
    }

    if (Array.isArray(config.impacts) && config.impacts.length) {
        const impactGrid = document.createElement('div');
        impactGrid.className = 'toast-impact-grid';
        config.impacts.forEach(impact => {
            const chip = document.createElement('div');
            chip.className = 'toast-impact-chip';
            const label = document.createElement('span');
            label.textContent = impact.label;
            const value = document.createElement('strong');
            value.textContent = impact.display;
            chip.append(label, value);
            impactGrid.appendChild(chip);
        });
        toast.appendChild(impactGrid);
    }

    if (Array.isArray(config.actions) && config.actions.length) {
        const actions = document.createElement('div');
        actions.className = 'toast-actions';
        config.actions.forEach(action => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'toast-action';
            button.textContent = action.label;
            button.addEventListener('click', () => {
                dismissToast(toast);
                action.onClick?.();
            });
            actions.appendChild(button);
        });
        toast.appendChild(actions);
    }

    region.appendChild(toast);
    const duration = Number(config.duration) || (type === 'error' ? 7000 : 5000);
    if (duration > 0) setTimeout(() => dismissToast(toast), duration);
    return toast;
}

function formatImpactValue(value, unit = 'currency') {
    const numeric = roundMoney(Number(value) || 0);
    if (numeric === 0) return unit === 'currency' ? 'Etkisiz' : `0 ${unit}`;
    const sign = numeric > 0 ? '+' : '-';
    return unit === 'currency'
        ? `${sign}${formatCurrency(Math.abs(numeric))}`
        : `${sign}${Math.abs(numeric).toLocaleString('tr-TR')} ${unit}`;
}

function showImpactSummary(title, impacts, options = {}) {
    const normalizedImpacts = (impacts || [])
        .filter(impact => impact && impact.label)
        .map(impact => ({
            ...impact,
            display: impact.display || formatImpactValue(impact.value, impact.unit || 'currency')
        }));
    return showToast({
        type: 'impact',
        title,
        message: options.message || 'Bağlı kayıtlar otomatik olarak güncellendi.',
        impacts: normalizedImpacts,
        actions: options.actions || [],
        duration: options.duration || 8000
    });
}

function runNextConfirmation() {
    if (activeConfirmation || !confirmationQueue.length) return;
    const request = confirmationQueue.shift();
    const modal = document.getElementById('modal-confirm');
    if (!modal) {
        if (SYSTEM_CONFIRM(request.message)) request.onConfirm?.();
        else if (typeof request.onAlternate === 'function') request.onAlternate();
        else request.onCancel?.();
        runNextConfirmation();
        return;
    }

    activeConfirmation = request;
    document.getElementById('confirm-title').textContent = request.title || 'İşlemi Onaylayın';
    document.getElementById('confirm-message').textContent = request.message;
    const acceptButton = document.getElementById('confirm-accept');
    const cancelButton = document.getElementById('confirm-cancel');
    const alternateButton = document.getElementById('confirm-alternate');
    acceptButton.textContent = request.confirmLabel || 'Onayla';
    cancelButton.textContent = request.cancelLabel || 'Vazgeç';
    // A second action that changes data gets its own button, so Vazgeç and Escape can always mean "do nothing".
    if (alternateButton) {
        alternateButton.hidden = typeof request.onAlternate !== 'function';
        alternateButton.textContent = request.alternateLabel || 'Diğer Seçenek';
    }
    acceptButton.className = request.danger === false ? 'btn btn-primary' : 'btn btn-danger';
    request.returnFocus = document.activeElement;
    modal.classList.add('active');
    setTimeout(() => cancelButton.focus(), 0);
}

function confirmAction(message, onConfirm, options = {}) {
    // Automated tests answer through window.confirm unless they opt into the real dialog.
    if (IS_AUTOMATED_UI_TEST && window.__AKLAZER_REAL_CONFIRM__ !== true) {
        if (SYSTEM_CONFIRM(String(message))) onConfirm?.();
        else if (typeof options.onAlternate === 'function') options.onAlternate();
        else options.onCancel?.();
        return;
    }
    confirmationQueue.push({ message: String(message), onConfirm, ...options });
    runNextConfirmation();
}

window.resolveConfirmation = function(accepted) {
    if (!activeConfirmation) return;
    const request = activeConfirmation;
    activeConfirmation = null;
    document.getElementById('modal-confirm')?.classList.remove('active');
    if (request.returnFocus && typeof request.returnFocus.focus === 'function') request.returnFocus.focus();
    if (accepted === 'alternate') request.onAlternate?.();
    else if (accepted === true) request.onConfirm?.();
    else request.onCancel?.();
    setTimeout(runNextConfirmation, 0);
};

function askConfirmation(message, options = {}) {
    return new Promise(resolve => confirmAction(message, () => resolve(true), { ...options, onCancel: () => resolve(false) }));
}

window.showToast = showToast;

window.showImpactSummary = showImpactSummary;

window.confirmAction = confirmAction;

// --- Turkish money input ---
// A number box reads "30.000" as 30 and "1.500,50" as 1.5005. Money fields are plain text boxes instead,
// and what is typed is rewritten to a plain number when the field is left, so every reader gets 30000 / 1500.5.
const MONEY_INPUT_IDS = new Set([
    'quote-material-price', 'quote-rate', 'quote-kg-price',
    'input-ceksenet-tutar', 'input-fatura-matrah', 'input-fatura-kdv-tutari', 'input-fatura-tutar',
    'input-stok-maliyet', 'input-duzenle-stok-maliyet', 'sheet-purchase-price', 'sheet-purchase-paid',
    'input-islem-tutar', 'quick-sale-total', 'input-gider-tutar', 'input-plan-tutar', 'input-kasa-bakiye',
    'input-ayar-makine-dakika-maliyeti', 'input-ayar-iscilik-saat-maliyeti',
    'input-kasa-hareket-tutar', 'consumable-price', 'fixed-expense-amount', 'monthprofit-sheet-kg', 'debt-promise-amount', 'vat-record-amount', 'monthvat-carry',
    // Weights and sheet sizes are written the same way: 1.500 KG is one and a half tons, not 1,5 KG.
    'input-stok-kg', 'input-stok-en', 'input-stok-boy', 'input-duzenle-stok-kg', 'input-duzenle-stok-en', 'input-duzenle-stok-boy',
    'input-fire-kg', 'input-fire-en', 'input-fire-boy', 'sheet-purchase-weight', 'sheet-purchase-en', 'sheet-purchase-boy',
    'sheet-cut-weight', 'sheet-cut-scrap', 'quick-sale-cut-en', 'quick-sale-cut-boy', 'quick-sale-cut-remaining-kg', 'quick-sale-quantity',
    'quote-material-kg', 'quote-kg-amount',
    'input-personel-maas', 'input-puantaj-mesai-ucret', 'input-puantaj-avans', 'input-puantaj-prim',
    'input-profit-cost-material', 'input-profit-machine-rate', 'input-profit-labor-rate', 'input-profit-external',
    'input-profit-shipping', 'input-profit-other', 'input-profit-scrap'
]);

// Reads Turkish (47.287,50), plain (47287.5) and grouped (30.000) amounts. Returns NaN for anything else.
function parseTRAmount(value) {
    if (typeof value === 'number') return value;
    let text = String(value ?? '').replace(/[\s\u00a0₺]/g, '').replace(/TL$/i, '');
    if (!text) return NaN;
    const negative = text.startsWith('-');
    if (negative) text = text.slice(1);
    // "1500," is an amount whose kuruş is still being typed.
    text = text.replace(/^(\d[\d.,]*)[.,]$/, '$1');
    let normalized;
    if (/^\d+$/.test(text)) normalized = text;
    else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text) && !/^0\./.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(text)) normalized = text.replace(/,/g, '');
    else if (/^\d+,\d+$/.test(text)) normalized = text.replace(',', '.');
    else if (/^\d+\.\d+$/.test(text)) normalized = text;
    else return NaN;
    const number = Number(normalized);
    return Number.isFinite(number) ? (negative ? -number : number) : NaN;
}

function isMoneyInput(element) {
    return element instanceof HTMLInputElement && (MONEY_INPUT_IDS.has(element.id) || element.dataset.money === 'true');
}

function prepareMoneyInput(element) {
    if (!isMoneyInput(element)) return;
    // Some forms switch their amount box back to a number box; turn it into text again on every focus.
    if (element.type === 'number') element.type = 'text';
    element.inputMode = 'decimal';
    element.autocomplete = 'off';
}

// Quote and delivery slip lines are read with parseTRAmount, so they can show the comma people write; other money boxes need the plain number.
function formatMoneyInput(value) {
    return typeof value === 'number' ? String(value).replace('.', ',') : String(value ?? '');
}

function normalizeMoneyInput(element) {
    if (!isMoneyInput(element)) return;
    const raw = element.value.trim();
    if (!raw) return;
    const parsed = parseTRAmount(raw);
    if (!Number.isFinite(parsed)) return;
    // Quantities on documents may carry three decimals (0,333 m²); everything else is kept to two.
    const line = element.closest('.quote-item, .delivery-slip-row');
    const amount = line && ['quantity', 'miktar'].includes(element.dataset.field) ? Math.round(parsed * 1000) / 1000 : roundMoney(parsed);
    const normalized = line || element.id === 'quote-agreed-total' ? formatMoneyInput(amount) : String(amount);
    if (normalized === raw) return;
    element.value = normalized;
    // Live totals listen to "input"; the field's own change handler runs after this capture listener.
    element.dispatchEvent(new Event('input', { bubbles: true }));
}

function formatCurrency(num) {
    const value = Number(num);
    const safeValue = Number.isFinite(value) ? value : 0;
    return `₺${safeValue.toLocaleString('tr-TR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

function roundMoney(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round(number * 100) / 100;
}

function padDatePart(value) {
    return String(value).padStart(2, '0');
}

// Dates are stored as Turkish text (dd.mm.yyyy). They are built explicitly because newer locale data
// (e.g. ICU 79) writes "22.6.2026" for toLocaleDateString('tr-TR') and would mix formats in saved records.
function formatTRDate(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return `${padDatePart(date.getDate())}.${padDatePart(date.getMonth() + 1)}.${date.getFullYear()}`;
}

function formatTRDateTime(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return `${formatTRDate(date)} ${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}:${padDatePart(date.getSeconds())}`;
}

// yyyy-mm-dd in local time, for file names (toISOString would give yesterday's date before 03:00 in Türkiye).
function formatLocalISODate(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

function normalizeLookupText(value) {
    return plainText(value).toLocaleLowerCase('tr-TR');
}

// Atomic saves replace db with a copy, so the archive result is applied to whatever live
// records still carry this unarchived source path, not only to the object captured here.
function getLiveAttachmentsForPath(sourcePath) {
    return DB_ARRAY_KEYS.flatMap(key => getDBArray(key))
        .map(record => record?.ek)
        .filter(item => item && typeof item === 'object' && item.path === sourcePath && !item.archivedPath);
}

function scheduleAttachmentArchive(ek, category, ownerName) {
    if (!ek || ek.archivedPath || !ek.path || !window.electronAPI?.archiveAttachment) return;
    const sourcePath = ek.path;
    const apply = changes => {
        const targets = new Set([ek, ...getLiveAttachmentsForPath(sourcePath)]);
        targets.forEach(item => Object.assign(item, changes));
        saveDB(true);
    };
    window.electronAPI.archiveAttachment({
        sourcePath,
        category: category || 'Belgeler',
        ownerName: ownerName || 'Genel',
        fileName: ek.name || 'belge'
    }).then(result => {
        if (result?.success && result.path) {
            apply({ archivedPath: result.path, archiveStatus: 'Arşivlendi' });
        } else {
            apply({ archiveStatus: 'Arşivlenemedi', archiveError: result?.error || 'Kaynak dosya bulunamadı.' });
            alert(`Belge eki arşivlenemedi: ${ek.name || 'Belge'}\n\n${ek.archiveError}`);
        }
    }).catch(error => {
        apply({ archiveStatus: 'Arşivlenemedi', archiveError: error?.message || String(error) });
        alert(`Belge eki arşivlenemedi: ${ek.name || 'Belge'}\n\n${ek.archiveError}`);
    });
}

function plainText(value) {
    let text = '';
    // An object without a usable toString (e.g. from a crafted backup) must not break rendering.
    try { text = String(value ?? ''); } catch (_) { text = ''; }
    return text.replace(/\s+/g, ' ').trim();
}

function normalizeDocumentNo(value) {
    return plainText(value).toLocaleUpperCase('tr-TR');
}

function escapeHTML(value) {
    return plainText(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJSStringForAttr(value) {
    return JSON.stringify(String(value ?? ''))
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/'/g, '\\u0027')
        .replace(/"/g, '&quot;');
}

function getAttachmentFromInputs(fileInputId, noteInputId) {
    const fileInput = document.getElementById(fileInputId);
    const note = plainText(document.getElementById(noteInputId)?.value || '');
    const file = fileInput?.files?.[0] || null;
    if (!file && !note) return null;

    let filePath = '';
    if (file) {
        try {
            filePath = window.electronAPI?.getPathForFile
                ? window.electronAPI.getPathForFile(file)
                : (file.path || '');
        } catch (error) {
            console.warn('Belge dosya yolu alınamadı:', error?.message || error);
        }
    }

    return {
        name: file ? plainText(file.name) : 'Belge notu',
        path: plainText(filePath),
        note,
        archiveStatus: file && !filePath ? 'Arşivlenemedi' : (file ? 'Bekliyor' : 'Sadece not'),
        addedAt: new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    };
}

function resetAttachmentInputs(fileInputId, noteInputId) {
    const fileInput = document.getElementById(fileInputId);
    const noteInput = document.getElementById(noteInputId);
    if (fileInput) {
        fileInput.value = '';
        if (fileInput._fileSummary) renderFileInputSummary(fileInput);
    }
    if (noteInput) noteInput.value = '';
}

function renderAttachmentBadge(record) {
    if (!record?.ek) return '';
    const filePath = record.ek.archivedPath || record.ek.path || '';
    const title = [record.ek.name, record.ek.note, record.ek.archiveStatus].filter(Boolean).join(' - ');
    if (!filePath) {
        return `<span class="attachment-badge${record.ek.archiveStatus === 'Arşivlenemedi' ? ' attachment-error' : ''}" title="${escapeHTML(title || 'Belge notu')}"><i class="fa-solid fa-paperclip"></i> ${record.ek.note ? 'Not' : 'Ek Hatası'}</span>`;
    }
    return `<button type="button" class="attachment-badge attachment-button" title="${escapeHTML(title || 'Belge eki')}" onclick="openAttachmentPath(${escapeJSStringForAttr(filePath)})"><i class="fa-solid fa-paperclip"></i> Eki Aç</button>`;
}

window.openAttachmentPath = async function(filePath) {
    if (!filePath) return alert('Bu kayıtta açılabilir bir belge dosyası yok.');
    if (!window.electronAPI?.openAttachment) return alert('Belge açma özelliği masaüstü uygulamasında çalışır.');
    const result = await window.electronAPI.openAttachment(filePath);
    if (!result?.success) alert(result?.error || 'Belge dosyası bulunamadı.');
};

function parseDateInputValue(value, endOfDay = false) {
    if (!value) return null;
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (endOfDay) date.setHours(23, 59, 59, 999);
    else date.setHours(0, 0, 0, 0);
    return date;
}

function toDateInputValue(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatDateInputDisplay(value) {
    if (!value) return '';
    const date = parseDateInputValue(value);
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return formatTRDate(date);
}

function refreshDateInputDisplay(root = document) {
    root.querySelectorAll('.account-date-input[type="date"]').forEach(input => {
        const field = input.closest('.account-date-field');
        if (!field) return;
        let trigger = field.querySelector('.account-date-display');
        if (!trigger) {
            trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'account-date-display';
            input.insertAdjacentElement('afterend', trigger);
            trigger.addEventListener('click', () => {
                try {
                    if (typeof input.showPicker === 'function') {
                        input.showPicker();
                    } else {
                        input.focus();
                        input.click();
                    }
                } catch (error) {
                    input.focus();
                    input.click();
                }
            });
        }
        const isEndDate = normalizeLookupText(field.querySelector(':scope > span')?.textContent).includes('bitiş');
        const label = isEndDate ? 'Bitiş tarihi' : 'Başlangıç tarihi';
        const display = formatDateInputDisplay(input.value);
        const visibleValue = display || 'GG.AA.YYYY';
        field.dataset.displayDate = visibleValue;
        trigger.innerHTML = `<span class="account-date-display-value">${visibleValue}</span><i class="fa-regular fa-calendar" aria-hidden="true"></i>`;
        trigger.setAttribute('aria-label', display
            ? `${label}: ${display}. Değiştirmek için takvimi aç`
            : `${label} seçmek için takvimi aç`);
        trigger.title = display ? `${label}: ${display}` : `${label} seç`;
        trigger.classList.toggle('date-empty', !display);
        field.classList.toggle('date-empty', !display);
        input.classList.toggle('date-empty', !display);
    });
}

window.refreshDateInputDisplay = refreshDateInputDisplay;

window.toggleSecondaryPanel = function(button) {
    const panel = button?.closest('.secondary-data-panel');
    if (!panel) return;
    const willExpand = panel.classList.contains('is-collapsed');
    panel.classList.toggle('is-collapsed', !willExpand);
    button.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
    const label = button.querySelector('span');
    if (label) label.textContent = willExpand ? 'Gizle' : 'Göster';
};

function enhanceInnerPageActions() {
    document.querySelectorAll('.view:not(#view-dashboard) button').forEach(button => {
        const label = plainText(button.textContent).toLocaleLowerCase('tr-TR');
        if (label.includes('excel') || label.includes('yazdır')) button.classList.add('btn-secondary-action');
    });
    document.querySelectorAll('.view:not(#view-dashboard) .flex-between.mb-4').forEach(toolbar => {
        toolbar.classList.add('content-page-toolbar');
    });
    document.querySelectorAll('.selection-count').forEach(counter => {
        counter.classList.toggle('is-empty', plainText(counter.textContent) === 'Seçim yok');
    });
}

const INNER_PAGE_LAYOUTS = Object.freeze({
    quicksales: { category: 'Para İşleri', title: 'Hızlı Satış', description: 'Peşin satışları müşteri kartı açmadan kaydedin, tahsilat ve stok hareketlerini birlikte takip edin.', context: 'Satış · Tahsilat · Stok', icon: 'fa-bolt', accent: '37, 99, 235' },
    quotation: {
        category: 'Üretim ve Satış',
        title: 'Teklifler',
        description: 'Satırları listeden seçin ya da kendiniz yazın; teklifi iş emrine dönüştürün.',
        context: 'Hesapla · Kaydet · Onayla',
        icon: 'fa-file-invoice-dollar',
        accent: '255, 51, 102'
    },
    infoslips: { category: 'Üretim ve Satış', title: 'Bilgi Fişleri', description: 'Müşteriye verilecek bilgi fişini elle doldurup yazdırın. Cari, stok ve kasayı etkilemez.', context: 'Yaz · Kaydet · Yazdır', icon: 'fa-receipt', accent: '76, 201, 240' },
    consumables: { category: 'Üretim ve Satış', title: 'Sarf Takibi', description: 'Nozul, koruma camı ve gaz tüpü ne zaman değişti, kaç dakika dayandı, kaça mal oldu.', context: 'Değiştir · Kaydet · Karşılaştır', icon: 'fa-screwdriver-wrench', accent: '255, 159, 67' },
    orders: {
        category: 'Üretim ve Satış',
        title: 'İş Emirleri',
        description: 'Onaylanan işleri üretimden teslimata kadar tek akışta izleyin.',
        context: 'Planla · Üret · Teslim et',
        icon: 'fa-clipboard-list',
        accent: '76, 201, 240'
    },
    accounts: {
        category: 'Para İşleri',
        title: 'Cariler',
        description: 'Müşteri ve tedarikçi bakiyelerini, vadeleri ve tahsilat geçmişini yönetin.',
        context: 'Bakiye · Tahsilat · Vade',
        icon: 'fa-users',
        accent: '6, 214, 160'
    },
    inventory: {
        category: 'Üretim ve Satış',
        title: 'Stoklar',
        description: 'Eldeki sacları, işlere ayrılanları ve boşta kalanları birlikte görün.',
        context: 'Stok · Ayrılan · Hareket',
        icon: 'fa-boxes-stacked',
        accent: '255, 209, 102'
    },
    scraps: {
        category: 'Üretim ve Satış',
        title: 'Kalan Parça / Hurda',
        description: 'Yeniden kullanılabilir parçaları ölçü, sahiplik ve tarih bilgisiyle takip edin.',
        context: 'Parça · Sahiplik · Ölçü',
        icon: 'fa-recycle',
        accent: '6, 214, 160'
    },
    expenses: {
        category: 'Para İşleri',
        title: 'Giderler',
        description: 'İşletme giderlerini kategorileri ve ödeme kaynaklarıyla kontrollü kaydedin.',
        context: 'Kategori · Ödeme · Takip',
        icon: 'fa-money-bill-wave',
        accent: '239, 71, 111'
    },
    collections: {
        category: 'Para İşleri', title: 'Alacak Takibi', description: 'Kimin ne kadar borcu var, kaç gündür bekliyor ve ne zaman ödeyecek, görün.',
        context: 'Borç · Söz · Hatırlatma', icon: 'fa-hand-holding-dollar', accent: '6, 214, 160'
    },
    accountcheck: {
        category: 'Raporlar', title: 'Hesap Kontrolü', description: 'Cari, fatura ve kasa kayıtlarının tutar ve bağlantılarını birlikte kontrol edin.',
        context: 'Cari · Fatura · Kasa', icon: 'fa-scale-balanced', accent: '76, 201, 240'
    },
    monthvat: {
        category: 'Raporlar', title: 'Aylık KDV', description: 'Bu ay ne kadar KDV çıkacak, alışların ne kadar düşürüyor, görün.',
        context: 'Satış · Alış · Devreden', icon: 'fa-percent', accent: '76, 201, 240'
    },
    monthprofit: {
        category: 'Raporlar', title: 'Aylık Kâr', description: 'Dükkân bu ay kazandı mı, masrafı çıkarmak için daha ne kadar iş lazım, görün.',
        context: 'Satış · Gider · Kalan', icon: 'fa-sack-dollar', accent: '6, 214, 160'
    },
    worktime: {
        category: 'Raporlar', title: 'Aylık Çalışma', description: 'Hangi ay kaç dakika kesim yaptığınızı ve en çok kime çalıştığınızı görün.',
        context: 'Süre · Müşteri · Ay', icon: 'fa-stopwatch', accent: '76, 201, 240'
    },
    profitability: {
        category: 'Raporlar',
        title: 'İş Kârlılığı',
        description: 'Her işin KDV\'siz satış tutarını, masrafını ve kârını görün.',
        context: 'Satış · Maliyet · Kâr oranı',
        icon: 'fa-chart-line',
        accent: '76, 201, 240'
    },
    cashbank: {
        category: 'Para İşleri',
        title: 'Kasa / Banka',
        description: 'Nakit ve banka hesaplarının bakiyesini, girişlerini ve çıkışlarını izleyin.',
        context: 'Hesap · Hareket · Bakiye',
        icon: 'fa-building-columns',
        accent: '76, 201, 240'
    },
    personnel: {
        category: 'Yönetim',
        title: 'Personel',
        description: 'Personel kartlarını, çalışma kayıtlarını ve maaş ödemelerini yönetin.',
        context: 'Personel · Çalışma günleri · Maaş',
        icon: 'fa-user-clock',
        accent: '156, 125, 255'
    },
    audit: {
        category: 'Yönetim',
        title: 'Yapılan İşlemler',
        description: 'Programda kim, ne zaman, ne yaptı; tarih sırasıyla görün.',
        context: 'Ara · Filtrele · Dışa aktar',
        icon: 'fa-clock-rotate-left',
        accent: '76, 201, 240'
    },
    cheques: {
        category: 'Para İşleri',
        title: 'Çek / Senet',
        description: 'Alınan ve verilen belgeleri vade, durum, cari ve kasa etkisiyle takip edin.',
        context: 'Belge · Vade · Tahsilat',
        icon: 'fa-money-check-dollar',
        accent: '255, 209, 102'
    },
    invoices: {
        category: 'Para İşleri',
        title: 'Faturalar',
        description: 'Kesilen ve alınan faturaları ilgili cari ve iş emirleriyle birlikte yönetin.',
        context: 'Kesilen · Alınan · İş Emri',
        icon: 'fa-file-invoice',
        accent: '255, 51, 102'
    }
});

const MODAL_PRESENTATION = Object.freeze({
    'modal-sheet-cut': { icon: 'fa-scissors', accent: '37, 99, 235', width: 860, subtitle: 'Kullanılan sacı ve yeniden kullanılacak parçaları birlikte kaydedin.' },
    'modal-cypnest': { icon: 'fa-file-import', accent: '37, 99, 235', width: 980, subtitle: 'Süre ve sac kullanımı rapordan okunur; satırları eklemeden önce kontrol edin.' },
    'modal-quote-followup': { icon: 'fa-file-signature', accent: '37, 99, 235', width: 900, subtitle: 'Cevap bekleyen ve süresi dolan teklifler.' },
    'modal-debt-promise': { icon: 'fa-handshake', accent: '6, 214, 160', width: 560, subtitle: 'Günü gelince Ana Sayfa hatırlatır.' },
    'modal-quote-reminder': { icon: 'fa-comment-dots', accent: '37, 99, 235', width: 640, subtitle: 'Metni kontrol edin; gönderme işlemini WhatsApp içinde siz yaparsınız.' },
    'modal-cypnest-sheets': { icon: 'fa-table-list', accent: '37, 99, 235', width: 820, subtitle: 'Seçilen saclar ve kalan parçalar CypNest\'te açılacak DXF dosyaları olarak bir klasöre yazılır.' },
    'modal-info-slip': { icon: 'fa-receipt', accent: '76, 201, 240', width: 1040, subtitle: 'Elle doldurulur; cari, stok ve kasa kayıtlarını etkilemez.' },
    'modal-vat-record': { icon: 'fa-percent', accent: '76, 201, 240', width: 600, subtitle: 'Yalnız KDV yazılır; cari borç, kasa ve stok değişmez.' },
    'modal-fixed-expense': { icon: 'fa-rotate', accent: '6, 214, 160', width: 640, subtitle: 'Bir kere yazın, her ay beklensin. Kasadan para siz Ödendi deyince düşer.' },
    'modal-consumable': { icon: 'fa-screwdriver-wrench', accent: '255, 159, 67', width: 640, subtitle: 'Yalnızca takip içindir; kasadan para, stoktan malzeme düşmez.' },
    'modal-quick-sale': { icon: 'fa-bolt', accent: '37, 99, 235', width: 700, subtitle: 'Tamamı ödenmiş satışlar için. İsim belirtmek zorunlu değil.' },
    'modal-ceksenet': { icon: 'fa-money-check-dollar', accent: '76, 201, 240', width: 700, subtitle: 'Belge, vade ve tahsilat bilgilerini tek kayıtta yönetin.' },
    'modal-fatura': { icon: 'fa-file-invoice', accent: '255, 51, 102', width: 620, subtitle: 'Faturayı ilgili cari ve varsa teslim edilmiş işle bağlayın.' },
    'modal-cari': { icon: 'fa-user-plus', accent: '6, 214, 160', width: 540, subtitle: 'Yeni müşteri veya tedarikçi hesabını hızlıca oluşturun.' },
    'modal-stok': { icon: 'fa-boxes-stacked', accent: '255, 209, 102', width: 760, subtitle: 'Malzeme sahipliği, ölçü ve miktar bilgilerini girin.' },
    'modal-stok-duzenle': { icon: 'fa-pen-to-square', accent: '255, 209, 102', width: 640, subtitle: 'Mevcut stok kartının temel bilgilerini güncelleyin.' },
    'modal-fire': { icon: 'fa-recycle', accent: '255, 159, 67', width: 640, subtitle: 'Kalan malzeme veya kullanılabilir parçayı kayıt altına alın.' },
    'modal-islem': { icon: 'fa-arrow-right-arrow-left', accent: '76, 201, 240', width: 680, subtitle: 'Cari, kasa ve belge etkisini tek işlemde yönetin.' },
    'modal-cari-detay': { icon: 'fa-address-card', accent: '6, 214, 160', width: 860, subtitle: 'Hesap hareketlerini ve müşteriye ait malzemeleri inceleyin.' },
    'modal-cari-ekstre': { icon: 'fa-list-check', accent: '6, 214, 160', width: 980 },
    'modal-cari-duzenle': { icon: 'fa-user-pen', accent: '6, 214, 160', width: 540, subtitle: 'Cari kart bilgilerini ve aktiflik durumunu güncelleyin.' },
    'modal-gider': { icon: 'fa-receipt', accent: '239, 71, 111', width: 660, subtitle: 'Gideri sınıflandırın ve ödeme yapılan hesabı seçin.' },
    'modal-personel': { icon: 'fa-user-tie', accent: '156, 125, 255', width: 680, subtitle: 'Personel, görev ve ücret bilgilerini düzenleyin.' },
    'modal-puantaj': { icon: 'fa-calendar-check', accent: '156, 125, 255', width: 720, subtitle: 'Dönem, çalışma ve ödeme değerlerini birlikte hesaplayın.' },
    'modal-order-status': { icon: 'fa-list-check', accent: '76, 201, 240', width: 540, subtitle: 'İşin aşamasını, teslim tarihini ve gerçek makine süresini güncelleyin.' },
    'modal-delivery-slip': { icon: 'fa-truck-ramp-box', accent: '76, 201, 240', width: 760, subtitle: 'Fiyat yazmaz. Müşteri malı alırken imzalar.' },
    'modal-order-history': { icon: 'fa-clock-rotate-left', accent: '76, 201, 240', width: 720 },
    'modal-notifications': { icon: 'fa-bell', accent: '255, 209, 102', width: 560, subtitle: 'Bekleyen ve dikkat gerektiren işleri görüntüleyin.' },
    'modal-settlement': { icon: 'fa-hand-holding-dollar', accent: '6, 214, 160', width: 560, subtitle: 'Ödeme sözünü kapatın ve bağlı hesap etkisini uygulayın.' },
    'modal-payment-plan': { icon: 'fa-calendar-days', accent: '76, 201, 240', width: 600, subtitle: 'Tahsilat veya ödeme için tarih ve tutar planlayın.' },
    'modal-kasa-hesap': { icon: 'fa-building-columns', accent: '76, 201, 240', width: 560, subtitle: 'Yeni kasa veya banka hesabının açılış bilgilerini girin.' },
    'modal-kasa-hareket': { icon: 'fa-money-bill-transfer', accent: '76, 201, 240', width: 560, subtitle: 'Seçilen hesaba manuel para giriş veya çıkışı kaydedin.' },
    'modal-fatura-detail': { icon: 'fa-file-lines', accent: '255, 51, 102', width: 560 },
    'modal-quote-detail': { icon: 'fa-file-signature', accent: '255, 51, 102', width: 760 }
});

const modalReturnFocus = new WeakMap();

let modalOpenSequence = 0;

const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

function getModalFormSnapshot(modal) {
    if (!modal) return '';
    return JSON.stringify([...modal.querySelectorAll('input, select, textarea')]
        .filter(control => !control.disabled && control.type !== 'file')
        .map(control => [control.id || control.name, control.type === 'checkbox' ? control.checked : control.value]));
}

function markModalFormClean(modalOrId) {
    const modal = typeof modalOrId === 'string' ? document.getElementById(modalOrId) : modalOrId;
    if (!modal) return;
    modal.dataset.formSnapshot = getModalFormSnapshot(modal);
}

function isModalFormDirty(modal) {
    if (!modal?.querySelector('.modal-content.modal-form-shell') || !modal.dataset.formSnapshot) return false;
    const fileChanged = [...modal.querySelectorAll('input[type="file"]')].some(input => input.files?.length);
    return fileChanged || getModalFormSnapshot(modal) !== modal.dataset.formSnapshot;
}

function requestCloseModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (!isModalFormDirty(modal)) {
        closeModal(id);
        return;
    }
    confirmAction('Bu pencerede kaydedilmemiş değişiklikler var. Değişiklikler silinerek pencere kapatılsın mı?', () => closeModal(id), {
        title: 'Kaydedilmemiş Değişiklikler',
        confirmLabel: 'Değişiklikleri Sil',
        cancelLabel: 'Düzenlemeye Dön'
    });
}

window.requestCloseModal = requestCloseModal;

function clearFieldError(controlOrId) {
    const control = typeof controlOrId === 'string' ? document.getElementById(controlOrId) : controlOrId;
    if (!control) return;
    const errorId = `${control.id || 'field'}-error`;
    document.getElementById(errorId)?.remove();
    control.removeAttribute('aria-invalid');
    if (control.getAttribute('aria-describedby') === errorId) control.removeAttribute('aria-describedby');
}

function setFieldError(controlOrId, message) {
    const control = typeof controlOrId === 'string' ? document.getElementById(controlOrId) : controlOrId;
    if (!control) return false;
    clearFieldError(control);
    const error = document.createElement('span');
    error.id = `${control.id || `field-${Date.now()}`}-error`;
    error.className = 'field-error';
    error.setAttribute('role', 'alert');
    error.textContent = message;
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', error.id);
    (control.closest('.form-group') || control.parentElement)?.appendChild(error);
    return false;
}

function validateModalFields(modalId, rules = []) {
    const modal = document.getElementById(modalId);
    if (!modal) return false;
    modal.querySelector('.form-error-summary')?.remove();
    rules.forEach(rule => clearFieldError(rule.id));
    const invalid = [];
    rules.forEach(rule => {
        const control = document.getElementById(rule.id);
        const valid = control && rule.test(control.value, control);
        if (!valid) {
            setFieldError(control, rule.message);
            invalid.push({ control, message: rule.message });
        }
    });
    if (!invalid.length) return true;
    const summary = document.createElement('div');
    summary.className = 'form-error-summary';
    summary.setAttribute('role', 'alert');
    summary.innerHTML = `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>${invalid.length} alanı kontrol edip yeniden deneyin.</span>`;
    modal.querySelector('.modal-body')?.prepend(summary);
    invalid[0].control?.focus();
    invalid[0].control?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    return false;
}

window.validateModalFields = validateModalFields;

function beginModalSubmit(modalId, loadingLabel = 'Kaydediliyor...') {
    const modal = document.getElementById(modalId);
    if (modal && !modal.querySelector('.modal-submit-action')) enhanceModalLayout(modal);
    const button = modal?.querySelector('.modal-submit-action');
    if (!button || button.dataset.submitting === 'true') return null;
    button.dataset.submitting = 'true';
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('is-loading');
    button.innerHTML = `<i class="fa-solid fa-circle-notch" aria-hidden="true"></i> ${escapeHTML(loadingLabel)}`;
    return () => {
        button.disabled = false;
        button.classList.remove('is-loading');
        button.innerHTML = button.dataset.originalHtml || 'Kaydet';
        delete button.dataset.originalHtml;
        delete button.dataset.submitting;
    };
}

window.beginModalSubmit = beginModalSubmit;

function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
    return `${Math.ceil(bytes / 1024).toLocaleString('tr-TR')} KB`;
}

function renderFileInputSummary(input) {
    const summary = input?._fileSummary;
    if (!input || !summary) return;
    const file = input.files?.[0] || null;
    if (!file) {
        summary.hidden = true;
        summary.innerHTML = '';
        return;
    }
    summary.hidden = false;
    const preview = file.type?.startsWith('image/') ? `<img src="${URL.createObjectURL(file)}" alt="Seçilen dosya önizlemesi" style="width:36px;height:36px;object-fit:cover;border-radius:7px;">` : '<i class="fa-solid fa-file-lines" aria-hidden="true"></i>';
    summary.innerHTML = `<span style="display:flex;align-items:center;gap:8px;min-width:0;">${preview}<span><strong>${escapeHTML(file.name)}</strong><br>${formatFileSize(file.size)}</span></span><button type="button" aria-label="Seçilen dosyayı kaldır" title="Dosyayı kaldır"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>`;
    summary.querySelector('button')?.addEventListener('click', () => {
        input.value = '';
        renderFileInputSummary(input);
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

function enhanceFileInput(input) {
    if (!input || input.dataset.fileEnhanced === 'true') return;
    input.dataset.fileEnhanced = 'true';
    const summary = document.createElement('div');
    summary.className = 'file-input-summary';
    summary.hidden = true;
    input.insertAdjacentElement('afterend', summary);
    input._fileSummary = summary;
    input.addEventListener('change', () => {
        clearFieldError(input);
        const file = input.files?.[0];
        if (file && file.size > MAX_ATTACHMENT_SIZE) {
            input.value = '';
            setFieldError(input, 'Dosya en fazla 10 MB olabilir. Daha küçük bir belge seçin.');
        }
        renderFileInputSummary(input);
    });
}

function enhanceCurrencyInput(input) {
    if (!input || input.dataset.currencyEnhanced === 'true') return;
    const label = input.closest('.form-group')?.querySelector('label')?.textContent || '';
    if (!label.includes('₺')) return;
    input.dataset.currencyEnhanced = 'true';
    const preview = document.createElement('span');
    preview.className = 'currency-input-preview';
    input.insertAdjacentElement('afterend', preview);
    const update = () => {
        const value = input.dataset.turkishMoney==='true'?parseSheetPurchaseDocumentTotal(input.value):Number(input.value);
        preview.textContent = Number.isFinite(value) && input.value !== '' ? `Türkçe gösterim: ${formatCurrency(value)}` : '';
    };
    input.addEventListener('input', update);
    input.addEventListener('blur', update);
    update();
}

function getModalFocusables(modal) {
    return [...modal.querySelectorAll('button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter(element => !element.hidden && element.offsetParent !== null);
}

function enhanceModalLayout(modal) {
    const content = modal?.querySelector('.modal-content');
    if (!content) return;

    const meta = MODAL_PRESENTATION[modal.id] || { icon: 'fa-window-maximize', accent: '76, 201, 240', width: 620 };
    const specialLayout = content.matches('.settings-modal, .profitability-modal, .quote-detail-modal, .stat-detail-modal, .confirm-dialog');
    const header = content.querySelector(':scope > .modal-titlebar, :scope > .flex-between.mb-4');
    const title = header?.querySelector('h3');

    modal.setAttribute('role', modal.getAttribute('role') || 'dialog');
    modal.setAttribute('aria-modal', 'true');
    content.style.setProperty('--modal-accent-rgb', 'var(--primary-rgb)');

    if (title) {
        if (!title.id) title.id = `${modal.id || 'modal'}-title`;
        modal.setAttribute('aria-labelledby', title.id);
    }

    content.querySelectorAll('.btn-close').forEach(button => {
        button.type = 'button';
        if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', 'Pencereyi kapat');
        if (!button.title) button.title = 'Kapat';
        if (button.dataset.safeClose !== 'true' && modal.id !== 'modal-confirm') {
            button.dataset.safeClose = 'true';
            button.removeAttribute('onclick');
            button.addEventListener('click', () => requestCloseModal(modal.id));
        }
    });

    content.querySelectorAll('.form-group .form-control').forEach(control => {
        const label = control.closest('.form-group')?.querySelector('label');
        if (label && control.id && !label.htmlFor) label.htmlFor = control.id;
    });

    if (specialLayout || !header) return;

    content.classList.add('modal-shell');
    if (content.querySelector('.form-control')) content.classList.add('modal-form-shell');
    content.style.setProperty('--modal-max-width', `${meta.width || 620}px`);
    header.classList.add('modal-titlebar');

    if (title && !header.querySelector(':scope > .modal-heading')) {
        const heading = document.createElement('div');
        heading.className = 'modal-heading';

        const icon = document.createElement('span');
        icon.className = 'modal-heading-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = `<i class="fa-solid ${meta.icon}"></i>`;

        let copy = title.parentElement !== header ? title.parentElement : null;
        if (copy) {
            header.insertBefore(heading, copy);
            heading.append(icon, copy);
        } else {
            copy = document.createElement('div');
            copy.className = 'modal-heading-copy';
            header.insertBefore(heading, title);
            heading.append(icon, copy);
            copy.appendChild(title);
        }
        copy.classList.add('modal-heading-copy');

        if (meta.subtitle && !copy.querySelector('.modal-subtitle')) {
            const subtitle = document.createElement('p');
            subtitle.className = 'modal-subtitle';
            subtitle.textContent = meta.subtitle;
            copy.appendChild(subtitle);
        }
    }

    let actions = content.querySelector(':scope > .modal-actions, :scope > form.modal-form-element > .modal-actions');
    if (!actions) {
        const primaryAction = [...content.children].reverse().find(child =>
            child.matches?.('button.btn') && !child.classList.contains('btn-close')
        );
        if (primaryAction) {
            actions = document.createElement('div');
            actions.className = 'modal-actions';
            const cancelButton = document.createElement('button');
            cancelButton.type = 'button';
            cancelButton.className = 'btn btn-outline modal-cancel-action';
            cancelButton.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i> Vazgeç';
            cancelButton.addEventListener('click', () => requestCloseModal(modal.id));
            primaryAction.classList.remove('w-100', 'mt-4');
            primaryAction.classList.add('modal-submit-action');
            actions.append(cancelButton, primaryAction);
            content.appendChild(actions);
        }
    }

    if (!content.querySelector(':scope > .modal-body, :scope > form.modal-form-element > .modal-body')) {
        const body = document.createElement('div');
        body.className = 'modal-body';
        if (content.classList.contains('modal-form-shell')) body.classList.add('modal-form-body');
        const bodyNodes = [...content.children].filter(child => child !== header && child !== actions);
        header.after(body);
        bodyNodes.forEach(child => body.appendChild(child));
    }

    const body = content.querySelector(':scope > .modal-body, :scope > form.modal-form-element > .modal-body');
    actions = content.querySelector(':scope > .modal-actions, :scope > form.modal-form-element > .modal-actions');
    if (content.classList.contains('modal-form-shell') && body && actions && !content.querySelector(':scope > form.modal-form-element')) {
        const form = document.createElement('form');
        form.className = 'modal-form-element';
        form.noValidate = true;
        content.insertBefore(form, body);
        form.append(body, actions);
        const primary = actions.querySelector('.modal-submit-action');
        if (primary) primary.type = 'button';
        form.addEventListener('submit', event => {
            event.preventDefault();
            if (!primary?.disabled) primary?.click();
        });
        form.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.shiftKey || event.target.matches('textarea, button')) return;
            event.preventDefault();
            form.requestSubmit();
        });
    }

    content.querySelectorAll('input[type="file"]').forEach(enhanceFileInput);
    content.querySelectorAll('input[type="number"]').forEach(enhanceCurrencyInput);
    content.querySelectorAll('.form-control').forEach(control => {
        if (control.dataset.inlineValidation === 'true') return;
        control.dataset.inlineValidation = 'true';
        control.addEventListener('input', () => clearFieldError(control));
        control.addEventListener('change', () => clearFieldError(control));
    });
}

function enhanceContentPageLayouts() {
    Object.entries(INNER_PAGE_LAYOUTS).forEach(([page, meta]) => {
        const view = document.getElementById(`view-${page}`);
        if (!view || view.dataset.pageLayoutEnhanced === 'true') return;
        view.dataset.pageLayoutEnhanced = 'true';
        view.style.setProperty('--page-accent-rgb', 'var(--primary-rgb)');

        const intro = document.createElement('section');
        intro.className = 'content-page-intro';
        intro.setAttribute('aria-labelledby', `content-page-title-${page}`);
        intro.innerHTML = `
            <div class="content-page-intro-icon" aria-hidden="true"><i class="fa-solid ${meta.icon}"></i></div>
            <div class="content-page-intro-copy">
                <span class="content-page-kicker">${meta.category}</span>
                <h1 id="content-page-title-${page}">${meta.title}</h1>
                <p>${meta.description}</p>
            </div>
            <span class="content-page-context"><i class="fa-solid fa-route" aria-hidden="true"></i>${meta.context}</span>
        `;
        view.prepend(intro);

        view.querySelectorAll('.glass-panel').forEach(panel => {
            panel.classList.add('content-surface');
            if (panel.querySelector('table.data-table')) {
                panel.classList.add('data-panel');
                panel.querySelector(':scope > .flex-between.mb-4, :scope > .content-page-toolbar')?.classList.add('workspace-panel-toolbar');
            }
        });
        view.querySelectorAll('.accounts-toolbar').forEach(toolbar => toolbar.classList.add('content-control-bar'));
        view.querySelectorAll('.profitability-filter-bar').forEach(toolbar => toolbar.classList.add('content-filter-bar'));

        const redundantHeading = view.querySelector(':scope > .profitability-heading, :scope > .flex-between.mb-4');
        if (redundantHeading?.querySelector('h2')) {
            redundantHeading.classList.add('content-page-action-strip');
            const headingCopy = redundantHeading.querySelector(':scope > div:first-child, :scope > h2');
            if (headingCopy) headingCopy.hidden = true;
        }

        view.querySelectorAll('table.data-table').forEach((table, index) => {
            enhanceTableHeaderScopes(table);
            if (table.closest('.table-scroll-shell')) return;
            const shell = document.createElement('div');
            shell.className = 'table-scroll-shell';
            shell.tabIndex = 0;
            shell.setAttribute('role', 'region');
            shell.setAttribute('aria-label', `${meta.title} veri tablosu${index ? ` ${index + 1}` : ''}`);
            table.parentNode.insertBefore(shell, table);
            shell.appendChild(table);
        });

        view.querySelectorAll('[id$="-page-info"]').forEach(info => {
            info.closest('.flex-between')?.classList.add('pagination-bar');
        });

        view.querySelectorAll('.form-control').forEach(control => {
            const group = control.closest('.form-group');
            const label = group?.querySelector('label');
            if (label && control.id && !label.htmlFor) label.htmlFor = control.id;
        });
    });

    enhanceHighVolumeListControls();
    document.querySelectorAll('.modal-overlay').forEach(enhanceModalLayout);
}

function clearModalErrors(modal) {
    modal.querySelectorAll('.form-error-summary, .field-error').forEach(item => item.remove());
    modal.querySelectorAll('[aria-invalid]').forEach(control => {
        control.removeAttribute('aria-invalid');
        if (/-error$/.test(control.getAttribute('aria-describedby') || '')) control.removeAttribute('aria-describedby');
    });
}

// Puts every box back to the value written in the page itself.
function resetModalFields(modal) {
    modal.querySelectorAll('input, select, textarea').forEach(control => {
        if (control.type === 'checkbox' || control.type === 'radio') control.checked = control.defaultChecked;
        else if (control.tagName === 'SELECT') control.selectedIndex = Math.max(0, [...control.options].findIndex(option => option.defaultSelected));
        else control.value = control.type === 'file' ? '' : control.defaultValue;
    });
}

window.openModal = function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    enhanceModalLayout(el);
    if (!el.classList.contains('active')) {
        modalReturnFocus.set(el, document.activeElement);
        clearModalErrors(el);
        // Messages of the previous step would cover the buttons of this window.
        document.querySelectorAll('#toast-region .app-toast:not(.error)').forEach(toast => toast.remove());
        // These two are opened straight from a button, so a cancelled entry must not come back in the next one.
        if (id === 'modal-cari' || id === 'modal-stok') resetModalFields(el);
        if (id === 'modal-stok') resetNewStockForm();
    }
    el.dataset.modalOrder = String(++modalOpenSequence);
    const activeModalCount = [...document.querySelectorAll('.modal-overlay.active')].filter(modal => modal !== el).length;
    el.style.zIndex = String(1000 + (activeModalCount * 10));
    el.classList.add('active');
    document.body.classList.add('modal-open');
    setTimeout(() => {
        markModalFormClean(el);
        const preferred = el.querySelector('.modal-body .form-control:not([type="hidden"]):not([disabled]), .modal-body button:not([disabled]), .btn-close');
        preferred?.focus();
    }, 0);
}

window.closeModal = function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('active');
    delete el.dataset.modalOrder;
    el.style.removeProperty('z-index');
    if (!document.querySelector('.modal-overlay.active')) document.body.classList.remove('modal-open');
    const returnTarget = modalReturnFocus.get(el);
    modalReturnFocus.delete(el);
    if (returnTarget?.isConnected && typeof returnTarget.focus === 'function') {
        setTimeout(() => returnTarget.focus(), 0);
    }
}

// Helper for DD.MM.YYYY
function parseTRDate(dateStr) {
    if (!dateStr) return new Date(0);
    const text = String(dateStr).trim();
    const match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (match) {
        const [, day, month, year, hour = '0', minute = '0'] = match;
        return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
    }
    return new Date(text);
}

function addDaysToTRDate(dateText, days) {
    const date = parseTRDate(dateText);
    if (!(date instanceof Date) || Number.isNaN(date.getTime()) || date.getTime() === 0) return '';
    date.setDate(date.getDate() + days);
    return formatTRDate(date);
}

function addLog(msg) {
    const el = document.getElementById('debug-log');
    if (el) el.textContent = `> ${plainText(msg)}`;
    if (window.location.search.includes('debug=1')) console.log(msg);
}

function toTRDateFromInput(value) {
    if (!value) return formatTRDate();
    const parsed = parseDateInputValue(value);
    return parsed ? formatTRDate(parsed) : value;
}

function normalizeSearchText(value) {
    return String(value || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').trim();
}
