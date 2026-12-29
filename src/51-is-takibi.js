// AK LAZER ERP — İş takibi: teslim tarihi ve gecikme, "Hazır" aşaması, gerçek makine süresi ve teslim fişi.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const OPEN_ORDER_STATUSES = Object.freeze(['Beklemede', 'Üretimde', 'Hazır']);

// A job goes through four steps: priced (the quote), approved, cut, delivered. The records keep their older names,
// so existing data and backups stay valid; "Üretimde" only exists in older records and counts as approved.
const ORDER_STATUS_LABELS = Object.freeze({ 'Beklemede': 'Onaylandı', 'Üretimde': 'Onaylandı', 'Hazır': 'Kesildi' });

const ORDER_STEPS = Object.freeze(['Fiyat verildi', 'Onaylandı', 'Kesildi', 'Teslim edildi']);

// A quote waiting for the customer's answer is listed among the jobs under this name. It is never stored.
const QUOTED_ROW_STATUS = 'Fiyat Verildi';

const ORDER_STATUS_BADGES = Object.freeze({ [QUOTED_ROW_STATUS]: 'primary', 'Beklemede': 'warning', 'Üretimde': 'primary', 'Hazır': 'info', 'Teslim Edildi': 'success', 'İptal': 'error' });

const DELIVERY_SLIP_NOTICE = 'Bu belge malın teslim alındığını gösterir; fatura veya sevk irsaliyesi yerine geçmez.';

const DELIVERY_SLIP_UNITS = Object.freeze(['adet', 'takım', 'plaka', 'KG', 'm', 'm²']);

const DELIVERY_SLIP_MAX_LINES = 200;

let orderListFilter = 'all';

function isOpenOrder(order) {
    return OPEN_ORDER_STATUSES.includes(order?.durum || 'Beklemede');
}

function getOrderStatusLabel(status) {
    return ORDER_STATUS_LABELS[status || 'Beklemede'] || status;
}

function getQuoteStatusLabel(status) {
    return !status || status === 'Beklemede' ? 'Fiyat Verildi' : status;
}

function getOrderStatusBadge(status, suffix = '') {
    return `<span class="badge ${ORDER_STATUS_BADGES[status || 'Beklemede'] || 'warning'}">${escapeHTML(getOrderStatusLabel(status))}${escapeHTML(suffix)}</span>`;
}

function getOrderStepsHTML(order) {
    const status = order?.durum || 'Beklemede';
    if (status === 'İptal') return '';
    const done = status === 'Teslim Edildi' ? 4 : status === 'Hazır' ? 3 : status === QUOTED_ROW_STATUS ? 1 : 2;
    return `<span class="order-steps" role="img" aria-label="4 adımın ${done} tanesi tamam" title="${ORDER_STEPS.map((step, index) => `${index < done ? '✓' : '○'} ${step}`).join('  ')}">${ORDER_STEPS.map((step, index) => `<i${index < done ? ' class="is-done"' : ''}></i>`).join('')}</span>`;
}

function getOrderNextStepButton(order) {
    const next = getOrderNextStep(order);
    return next ? `<button type="button" class="btn btn-primary order-row-action-button order-next-step" title="${next.title}" onclick="openOrderStatusModal(${order.id}, '${next.status}')"><i class="fa-solid ${next.icon}" aria-hidden="true"></i><span>${next.label}</span></button>` : '';
}

// The one thing that comes next for a job, offered as a button in its row.
function getOrderNextStep(order) {
    const status = order?.durum || 'Beklemede';
    if (status === 'Hazır') return { status: 'Teslim Edildi', label: 'Teslim Et', icon: 'fa-truck-ramp-box', title: 'Müşteri teslim aldı' };
    return ['Beklemede', 'Üretimde'].includes(status) ? { status: 'Hazır', label: 'Kesildi', icon: 'fa-check', title: 'Kesim bitti, teslim bekliyor' } : null;
}

// --- Due date ---
function normalizeOrderDueDate(value) {
    const text = plainText(value);
    if (!/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(text)) return '';
    const date = parseTRDate(text), [day, month] = text.split('.').map(Number);
    // 31.02.2026 would silently roll over to March.
    return date.getDate() === day && date.getMonth() + 1 === month ? formatTRDate(date) : '';
}

// "5-7 iş günü" → the last promised day. Working days skip Saturday and Sunday; public holidays are not known.
function getDueDateFromTerm(term, from = new Date()) {
    const match = plainText(term).toLocaleLowerCase('tr-TR').match(/(\d{1,3})(?:\s*(?:-|–|ila|ile)\s*(\d{1,3}))?\s*(iş\s*gün|gün|hafta)/);
    if (!match) return '';
    const count = Math.max(Number(match[1]), Number(match[2] || 0)), workingDays = match[3].startsWith('iş');
    if (!count || count > 365) return '';
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    let left = match[3] === 'hafta' ? count * 7 : count;
    while (left > 0) {
        date.setDate(date.getDate() + 1);
        if (!workingDays || (date.getDay() !== 0 && date.getDay() !== 6)) left -= 1;
    }
    return formatTRDate(date);
}

function getCalendarDay(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

// Where an order stands against its promised day. A finished job waiting for pickup is not late production.
function getOrderDue(order, now = new Date()) {
    const status = order?.durum || 'Beklemede', dueText = normalizeOrderDueDate(order?.terminTarihi), today = getCalendarDay(now);
    const due = dueText ? getCalendarDay(parseTRDate(dueText)) : null;
    if (status === 'İptal') return { state: 'closed', date: '', label: '' };
    if (status === QUOTED_ROW_STATUS) return { state: 'quoted', date: '', label: 'Müşteri cevabı bekleniyor' };
    if (status === 'Teslim Edildi') {
        const delivered = normalizeOrderDueDate(order.teslimTarihi);
        const delay = due !== null && delivered ? getCalendarDay(parseTRDate(delivered)) - due : 0;
        return { state: 'closed', date: delivered, label: delay > 0 ? `${delay} gün geç teslim` : 'Teslim edildi' };
    }
    if (status === 'Hazır') {
        const readyText = plainText(order.hazirTarihi).split(' ')[0];
        const waiting = normalizeOrderDueDate(readyText) ? today - getCalendarDay(parseTRDate(readyText)) : 0;
        return { state: 'ready', date: dueText, label: waiting > 0 ? `${waiting} gündür bekliyor` : 'Teslimi bekliyor' };
    }
    if (due === null) return { state: 'none', date: '', label: 'Tarih yok' };
    const days = due - today;
    if (days < 0) return { state: 'late', date: dueText, days, label: `${-days} gün gecikti` };
    if (days === 0) return { state: 'today', date: dueText, days, label: 'Bugün' };
    return { state: days <= 3 ? 'soon' : 'planned', date: dueText, days, label: days === 1 ? 'Yarın' : `${days} gün kaldı` };
}

function getOrderDueHTML(order) {
    const due = getOrderDue(order);
    if (!due.date && !due.label) return '-';
    return `<span class="order-due is-${due.state}">${due.date ? `<strong>${escapeHTML(due.date)}</strong>` : ''}<small>${escapeHTML(due.label)}</small></span>`;
}

function compareOrdersByDue(a, b) {
    const time = order => { const text = normalizeOrderDueDate(order.terminTarihi); return text ? parseTRDate(text).getTime() : Infinity; };
    const left = time(a), right = time(b);
    return left === right ? 0 : left - right;
}

const ORDER_LIST_FILTERS = Object.freeze({
    all: { label: 'Tümü', test: () => true },
    quoted: { label: 'Fiyat verildi', test: order => order.durum === QUOTED_ROW_STATUS },
    approved: { label: 'Onaylandı, kesilecek', test: order => ['Beklemede', 'Üretimde'].includes(order.durum || 'Beklemede') },
    ready: { label: 'Kesildi, teslim bekliyor', test: order => order.durum === 'Hazır' },
    delivered: { label: 'Teslim edildi', test: order => order.durum === 'Teslim Edildi' },
    late: { label: 'Geciken', onlyWhenUsed: true, test: order => getOrderDue(order).state === 'late' },
    today: { label: 'Bugün yetişecek', onlyWhenUsed: true, test: order => getOrderDue(order).state === 'today' }
});

function getPendingQuotes() {
    return getDBArray('teklifler').filter(quote => !quote.orderId && !['Onaylandı', 'Reddedildi'].includes(quote.durum));
}

// Jobs and unanswered quotes in one list. The quote rows are throwaway copies with an id of their own,
// so nothing that looks up a work order by id can mistake one for the other.
function getOrderListRows() {
    return [...getDBArray('isEmirleri'), ...getPendingQuotes().map(quote => ({ ...quote, id: `teklif-${quote.id}`, quoteRowId: quote.id, orderNo: getQuoteDisplayNo(quote), durum: QUOTED_ROW_STATUS }))];
}

function getQuotedRowId(rowId) {
    return Number(/^teklif-(\d+)$/.exec(String(rowId))?.[1]) || null;
}

window.approveQuoteFromOrders = function(id) {
    const quote = getPendingQuotes().find(item => item.id === id);
    if (!quote) return alert('Teklif bu sırada değişti. Listeyi yenileyin.');
    confirmAction(`${getQuoteDisplayNo(quote)} · ${quote.customerName || 'Müşteri'} · ${formatCurrency(quote.total)}\n\nMüşteri bu fiyatı onayladı mı? Onayladıysa iş emri açılır.`,
        () => approveSavedQuoteAsOrder(id), { title: 'Müşteri Onayladı mı?', confirmLabel: 'Evet, Onayladı', danger: false });
};

window.declineQuoteFromOrders = function(id) {
    const quote = getPendingQuotes().find(item => item.id === id);
    if (!quote) return alert('Teklif bu sırada değişti. Listeyi yenileyin.');
    confirmAction(`${getQuoteDisplayNo(quote)} · ${quote.customerName || 'Müşteri'} · ${formatCurrency(quote.total)}\n\nMüşteri vazgeçti mi? Teklif silinmez; Reddedildi olarak Teklifler sayfasında kalır.`,
        () => setQuoteStatus(id, 'Reddedildi'), { title: 'Müşteri Vazgeçti mi?', confirmLabel: 'Evet, Vazgeçti', cancelLabel: 'Hayır, Bekliyor', danger: false });
};

function getQuotedRowActionsHTML(id) {
    const button = (action, tone, icon, label, title) => `<button type="button" class="btn ${tone} order-row-action-button" title="${title}" onclick="${action}(${id})"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span></button>`;
    return button('approveQuoteFromOrders', 'btn-primary', 'fa-check', 'Onayladı', 'Müşteri fiyatı onayladı, iş emri aç')
        + button('declineQuoteFromOrders', 'btn-outline', 'fa-ban', 'Vazgeçti', 'Müşteri vazgeçti')
        + button('showQuoteDetail', 'btn-outline', 'fa-file-lines', 'Teklif', 'Teklifi aç');
}

function filterOrdersByStage(rows) {
    return orderListFilter === 'all' ? rows : rows.filter(ORDER_LIST_FILTERS[orderListFilter].test);
}

function renderOrderListFilters() {
    const container = document.getElementById('orders-stage-filters');
    if (!container) return;
    const orders = getOrderListRows();
    const chips = Object.entries(ORDER_LIST_FILTERS).map(([key, { label, test, onlyWhenUsed }]) => {
        const count = key === 'all' ? orders.length : orders.filter(test).length, active = key === orderListFilter;
        if (onlyWhenUsed && !count && !active) return '';
        return `<button type="button" class="order-stage-filter${active ? ' active' : ''}${key === 'late' && count ? ' has-late' : ''}" aria-pressed="${active}" onclick="setOrderListFilter('${key}')">${label} <span>${count}</span></button>`;
    });
    container.innerHTML = chips.join('');
}

window.setOrderListFilter = function(key) {
    if (!ORDER_LIST_FILTERS[key]) return;
    orderListFilter = key;
    window.pageOrders = 1;
    renderOrders();
};

window.openOrdersByStage = function(key) {
    // An old search or date range would hide the very jobs the card is counting.
    const search = document.getElementById('orders-search');
    if (search) search.value = '';
    clearReportDateRange('orders');
    setOrderListFilter(key);
    navigateTo('orders');
};

function getUrgentOrders() {
    const orders = getDBArray('isEmirleri');
    return { late: orders.filter(ORDER_LIST_FILTERS.late.test), today: orders.filter(ORDER_LIST_FILTERS.today.test) };
}

// The bell: jobs nobody has started yet, and jobs whose promised day is today or has passed.
function getAttentionOrders() {
    return getDBArray('isEmirleri').filter(order => order.durum === 'Beklemede' || ['late', 'today'].includes(getOrderDue(order).state)).sort(compareOrdersByDue);
}

window.openUrgentOrders = function() {
    openOrdersByStage(getUrgentOrders().late.length ? 'late' : 'today');
};

// --- Machine time ---
// Minutes the customer was quoted; the real time never changes the price, only the cost of the job.
function getOrderPlannedMinutes(order) {
    const items = getQuoteItems(order);
    if (items.length) return getQuoteItemsCostInputs(order).costMachineMinutes;
    return order?.islemTipi === 'lazer' ? Math.max(0, roundMoney(order.minutes)) : 0;
}

function getOrderTimeSummary(order) {
    const planned = getOrderPlannedMinutes(order), actual = Number(order?.gercekSureDk) || 0;
    const minutes = value => `${formatPrintQuantity(value)} dk`;
    if (!actual) return planned > 0 ? `Teklifte ${minutes(planned)}, gerçek süre yazılmadı` : '';
    if (!planned) return `Gerçek süre ${minutes(actual)}`;
    const difference = roundMoney(actual - planned);
    const change = !difference ? 'teklifle aynı' : `${minutes(Math.abs(difference))} ${difference > 0 ? 'uzun' : 'kısa'} (%${formatPrintQuantity(Math.round(Math.abs(difference) / planned * 100))})`;
    return `Teklifte ${minutes(planned)}, gerçekte ${minutes(actual)} · ${change}`;
}

function setOrderActualMinutes(order, minutes) {
    const had = Number(order.gercekSureDk) > 0;
    if (minutes > 0) order.gercekSureDk = roundMoney(minutes);
    else delete order.gercekSureDk;
    if (minutes > 0 || had) applyOrderProfitability(order, { costMachineMinutes: minutes > 0 ? minutes : getOrderPlannedMinutes(order) }, getProfitabilityStatus(order));
}

// The tracking fields of the window, only when the window was opened for this very order.
function readOrderTrackingForm(order) {
    const form = document.getElementById('order-tracking-fields');
    if (!form || form.dataset.orderId !== String(order.id)) return null;
    const minutesText = plainText(document.getElementById('input-order-minutes').value);
    const minutes = minutesText === '' ? 0 : Number(minutesText);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 100000) return { error: 'Gerçek süreyi dakika olarak yazın.' };
    const dateInput = document.getElementById('input-order-due');
    if (dateInput.validity?.badInput) return { error: 'Teslim tarihini eksiksiz yazın.' };
    const dateValue = dateInput.value;
    return { minutes: roundMoney(minutes), dueDate: dateValue ? toTRDateFromInput(dateValue) : '' };
}

// Applies the window's fields and returns what changed, for the history of changes.
function applyOrderTracking(order, tracking) {
    if (!tracking) return [];
    const changes = [], oldDue = normalizeOrderDueDate(order.terminTarihi), oldMinutes = Number(order.gercekSureDk) || 0;
    if (tracking.dueDate !== oldDue) {
        order.terminTarihi = tracking.dueDate;
        changes.push(`Teslim tarihi: ${oldDue || 'yok'} → ${tracking.dueDate || 'yok'}`);
    }
    if (tracking.minutes !== oldMinutes) {
        setOrderActualMinutes(order, tracking.minutes);
        changes.push(`Gerçek süre: ${oldMinutes ? `${formatPrintQuantity(oldMinutes)} dk` : 'yok'} → ${tracking.minutes ? `${formatPrintQuantity(tracking.minutes)} dk` : 'yok'}`);
    }
    return changes;
}

window.updateOrderTimeHint = function() {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === document.getElementById('order-tracking-fields').dataset.orderId);
    const minutes = Number(document.getElementById('input-order-minutes').value) || 0;
    document.getElementById('order-minutes-hint').textContent = order ? getOrderTimeSummary({ ...order, gercekSureDk: minutes }) : '';
};

// --- Delivery slip ---
// Pieces of a cutting line, taken from the CypNest report, so the slip can list what is really handed over.
function normalizeItemParts(parts) {
    return (Array.isArray(parts) ? parts : []).slice(0, DELIVERY_SLIP_MAX_LINES)
        .map(part => ({ name: plainText(part?.name).slice(0, 120), quantity: Math.max(0, Math.round(Number(part?.quantity) || 0)) }))
        .filter(part => part.name && part.quantity > 0);
}

function normalizeDeliverySlip(slip) {
    if (!slip || typeof slip !== 'object' || Array.isArray(slip)) return null;
    const lines = (Array.isArray(slip.satirlar) ? slip.satirlar : []).slice(0, DELIVERY_SLIP_MAX_LINES).map(line => ({
        ad: plainText(line?.ad).slice(0, 120),
        miktar: Math.max(0, Math.round((Number(line?.miktar) || 0) * 1000) / 1000),
        birim: DELIVERY_SLIP_UNITS.includes(line?.birim) ? line.birim : 'adet'
    })).filter(line => line.ad);
    return lines.length ? { tarih: normalizeOrderDueDate(slip.tarih) || formatTRDate(), teslimAlan: plainText(slip.teslimAlan).slice(0, 120), not: plainText(slip.not).slice(0, 500), satirlar: lines } : null;
}

// Suggested lines: real parts where they are known. Minutes, services and the sheet itself are not handed over.
function getDeliverySlipLines(order) {
    const line = (ad, miktar = '', birim = 'adet') => ({ ad, miktar, birim });
    const items = getQuoteItems(order);
    const goods = items.filter(item => !item.stokId && !['saat', 'sabit'].includes(item.unit));
    const lines = (goods.length ? goods : items).flatMap(item => {
        if (item.parts?.length) return item.parts.map(part => line(part.name, part.quantity));
        if (DELIVERY_SLIP_UNITS.includes(item.unit)) return [line(item.name, item.quantity, item.unit)];
        // Orders made before the part list was kept still carry the count in the note: "50 parça".
        const pieces = item.unit === 'dk' ? item.note.match(/^([\d.]+) parça/)?.[1].replace(/\./g, '') : '';
        return [line(item.name, pieces ? Number(pieces) : '')];
    });
    if (lines.length) return lines;
    const machines = getMachineLines(order);
    if (machines.length) return machines.map(machine => line(machine.name || 'Makine', machine.quantity));
    const name = plainText(order.description) || getQuoteOperationMeta(order.islemTipi).label;
    return [isKgPricedOperation(order.islemTipi) && Number(order.kgAmount) > 0 ? line(name, Number(order.kgAmount), 'KG') : line(name)];
}

function getDeliverySlipRowHTML({ ad = '', miktar = '', birim = 'adet' } = {}) {
    return `<div class="delivery-slip-row" data-slip-line>
        <input type="text" class="form-control" data-field="ad" maxlength="120" aria-label="Parça veya ürün" placeholder="Parça veya ürün adı" value="${escapeHTML(ad)}">
        <input type="text" inputmode="decimal" autocomplete="off" class="form-control" data-field="miktar" data-money="true" aria-label="Miktar" placeholder="Miktar" value="${escapeHTML(formatMoneyInput(miktar))}" oninput="updateDeliverySlipTotal()">
        <select class="form-control" data-field="birim" aria-label="Birim" onchange="updateDeliverySlipTotal()">${DELIVERY_SLIP_UNITS.map(unit => `<option value="${unit}"${unit === birim ? ' selected' : ''}>${unit}</option>`).join('')}</select>
        <button type="button" class="btn btn-outline" aria-label="Satırı sil" title="Satırı sil" onclick="removeDeliverySlipLine(this)"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
    </div>`;
}

function readDeliverySlipLines() {
    return [...document.querySelectorAll('#delivery-slip-lines [data-slip-line]')].map(row => {
        const value = field => row.querySelector(`[data-field="${field}"]`).value;
        return { ad: plainText(value('ad')), miktar: plainText(value('miktar')) === '' ? 0 : parseTRAmount(value('miktar')), birim: value('birim') };
    }).filter(line => line.ad || line.miktar);
}

function getDeliverySlipTotalText(lines) {
    const totals = new Map();
    lines.forEach(line => totals.set(line.birim, Math.round(((totals.get(line.birim) || 0) + (line.miktar || 0)) * 1000) / 1000));
    return [...totals].filter(([, quantity]) => quantity > 0).map(([unit, quantity]) => `${formatPrintQuantity(quantity)} ${unit}`).join(' · ');
}

window.updateDeliverySlipTotal = function() {
    document.getElementById('delivery-slip-total').textContent = getDeliverySlipTotalText(readDeliverySlipLines()) || '-';
};

window.addDeliverySlipLine = function() {
    const container = document.getElementById('delivery-slip-lines');
    if (container.children.length >= DELIVERY_SLIP_MAX_LINES) return alert(`En fazla ${DELIVERY_SLIP_MAX_LINES} satır yazabilirsiniz.`);
    container.insertAdjacentHTML('beforeend', getDeliverySlipRowHTML());
    container.lastElementChild.querySelector('input').focus();
};

window.removeDeliverySlipLine = function(button) {
    button.closest('[data-slip-line]').remove();
    updateDeliverySlipTotal();
};

window.openDeliverySlip = function(orderId) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    if (!order) return alert('İş emri bulunamadı.');
    if (order.durum === 'İptal') return alert('İptal edilen iş emri için teslim fişi hazırlanamaz.');
    const saved = normalizeDeliverySlip(order.teslimFisi);
    document.getElementById('delivery-slip-order-id').value = order.id;
    document.getElementById('delivery-slip-title').textContent = `Teslim Fişi · ${order.orderNo || 'İş emri'}`;
    document.getElementById('delivery-slip-customer').textContent = order.customerName || '-';
    document.getElementById('delivery-slip-date').value = toDateInputValue(parseTRDate(saved?.tarih || normalizeOrderDueDate(order.teslimTarihi) || formatTRDate()));
    document.getElementById('delivery-slip-receiver').value = saved?.teslimAlan || '';
    document.getElementById('delivery-slip-note').value = saved?.not || '';
    document.getElementById('delivery-slip-lines').innerHTML = (saved?.satirlar || getDeliverySlipLines(order)).map(getDeliverySlipRowHTML).join('');
    updateDeliverySlipTotal();
    openModal('modal-delivery-slip');
};

window.saveDeliverySlip = function() {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === document.getElementById('delivery-slip-order-id').value);
    if (!order || order.durum === 'İptal') return alert('İş emri bulunamadı veya iptal edilmiş.');
    const lines = readDeliverySlipLines(), date = document.getElementById('delivery-slip-date').value;
    if (!date) return alert('Teslim fişinin tarihini seçin.');
    if (!lines.length) return alert('Teslim fişine en az bir satır yazın.');
    const wrong = lines.findIndex(line => !line.ad || !Number.isFinite(line.miktar) || line.miktar <= 0);
    if (wrong >= 0) return alert(`${wrong + 1}. satırda ${lines[wrong].ad ? 'miktarı' : 'parça adını'} yazın.`);
    order.teslimFisi = normalizeDeliverySlip({
        tarih: toTRDateFromInput(date), satirlar: lines,
        teslimAlan: document.getElementById('delivery-slip-receiver').value, not: document.getElementById('delivery-slip-note').value
    });
    addAuditLog('Hazırlandı', 'Teslim Fişi', order.id, `${order.orderNo || '-'} / ${getDeliverySlipTotalText(order.teslimFisi.satirlar)}`);
    saveDB();
    closeModal('modal-delivery-slip');
    printDeliverySlip(order.id);
    return order.teslimFisi;
};

function printDeliverySlip(orderId) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    const slip = normalizeDeliverySlip(order?.teslimFisi);
    if (!slip) return alert('Önce teslim fişini hazırlayın.');
    const cari = findCariByReference(order.customerId, order.customerName);
    const items = slip.satirlar.map(line => ({ title: line.ad, description: '', chips: [], quantity: line.miktar, unit: line.birim }));
    openPrintPreview('Teslim Fişi', `
        ${getPrintBrandHTML('Teslim Fişi', getPrintMetaHTML([['İş Emri No', order.orderNo], ['Teslim Tarihi', slip.tarih, true]]), db.ayarlar, 'Mal teslimi')}
        ${getPrintPartyHTML('Müşteri', order.customerName || cari?.adi || '-', cari || {})}
        <div class="section-heading"><h2>Teslim Edilenler</h2><span>${items.length} satır</span></div>
        ${getPrintLineItemsHTML(items, 'delivery-lines', { prices: false })}
        <div class="delivery-total"><span>Toplam</span><strong>${escapeHTML(getDeliverySlipTotalText(slip.satirlar))}</strong></div>
        ${slip.not ? `<div class="terms"><div class="facts-title">Not</div><p>${escapeHTML(slip.not)}</p></div>` : ''}
        ${getPrintApprovalHTML([
            { label: 'Teslim Eden', text: getCompanyName(), left: 'Ad Soyad / İmza', right: slip.tarih },
            { label: 'Teslim Alan', text: [slip.teslimAlan, 'Yukarıdaki parçaları eksiksiz ve hasarsız teslim aldım.'].filter(Boolean).join(' — '), left: 'Ad Soyad / İmza', right: 'Tarih' }
        ])}
        <div class="delivery-notice">${escapeHTML(DELIVERY_SLIP_NOTICE)}</div>
    `, `.delivery-total { display: flex; justify-content: flex-end; gap: 18px; margin: 10px 0 18px; font-size: 12px; } .delivery-notice { margin-top: 16px; text-align: center; font-size: 9px; color: var(--ink-soft); }`, {
        share: { phone: cari?.tel || cari?.telefon || '', customerName: order.customerName || '', documentNo: order.orderNo || '' }
    });
}

window.printDeliverySlip = printDeliverySlip;
