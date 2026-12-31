// AK LAZER ERP — Kalemli teklif: serbest satır modeli, satır düzenleyicisi, fiyat önerileri ve iş emrinin stok satırları.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const QUOTE_ITEM_UNITS = Object.freeze(['dk', 'saat', 'adet', 'KG', 'm', 'm²', 'plaka', 'takım', 'sabit']);

const QUOTE_ITEM_LIMITS = Object.freeze({ lines: 60, quantity: 1000000, unitPrice: 100000000, stockQuantity: 1000000 });

// Ready-made services. Their price comes from the last quote that used them; `legacy` reads the older one-type quotes.
const QUOTE_SERVICE_ITEMS = Object.freeze([
    { name: 'Lazer Kesim', unit: 'dk', fallbackPrice: 120, legacy: { type: 'lazer', field: 'rate' } },
    { name: 'CNC Plazma Kesim', unit: 'KG', legacy: { type: 'cnc_plazma', field: 'kgPrice' } },
    { name: 'Büküm', unit: 'KG', legacy: { type: 'bukum', field: 'kgPrice' } },
    { name: 'Kaynak', unit: 'saat' },
    { name: 'Montaj', unit: 'sabit' },
    { name: 'Nakliye', unit: 'sabit' }
].map(Object.freeze));

// One free line: any name, any unit, any price. The price is typed, or built from parts + labour + margin.
// A line may reserve sheets from stock; what is billed and what is taken from stock are separate numbers.
function calculateQuoteItem(line = {}) {
    const priced = calculateMachineLine(line);
    const unit = QUOTE_ITEM_UNITS.includes(line.unit) ? line.unit : 'adet';
    const rawQuantity = Number(line.quantity);
    const quantity = unit === 'sabit' ? 1 : (Number.isFinite(rawQuantity) ? Math.max(0, Math.round(rawQuantity * 1000) / 1000) : 0);
    const stokId = line.stokId && String(line.stokId) !== '0' ? line.stokId : '';
    const item = {
        name: priced.name,
        note: plainText(line.note).slice(0, 200),
        quantity,
        unit,
        unitPrice: priced.unitPrice,
        amount: roundMoney(priced.unitPrice * quantity),
        mode: priced.mode
    };
    if (priced.mode === 'cost') {
        Object.assign(item, { partsCost: priced.partsCost, laborHours: priced.laborHours, laborRate: priced.laborRate, marginPercent: priced.marginPercent, unitCost: priced.unitCost });
    }
    const parts = normalizeItemParts(line.parts);
    if (parts.length) item.parts = parts;
    const reports = normalizeItemReports(line.reports);
    if (reports.length) item.reports = reports;
    if (stokId) {
        Object.assign(item, {
            stokId,
            stockField: line.stockField === 'kg' ? 'kg' : 'miktar',
            stockQuantity: Math.max(0, roundMoney(line.stockQuantity)),
            materialKey: plainText(line.materialKey)
        });
        const remnants = normalizeRemnants(line.remnants);
        if (remnants.length) item.remnants = remnants;
    }
    return item;
}

// Sheet sizes are written without a thousands separator: 1500×860, not 1.500×860.
function formatSheetSide(value) {
    return String(roundMoney(value)).replace('.', ',');
}

// Pieces expected to be left over from the sheets of a line; they prepare the sheet-cut form of the order.
function normalizeRemnants(remnants) {
    return (Array.isArray(remnants) ? remnants : []).slice(0, 50)
        .map(piece => {
            const [en, boy, kesikEn, kesikBoy] = ['en', 'boy', 'kesikEn', 'kesikBoy'].map(field => roundMoney(piece?.[field]));
            const notch = kesikEn > 0 && kesikEn < en && kesikBoy > 0 && kesikBoy < boy ? { kesikEn, kesikBoy } : {};
            return { en, boy, ...notch, quantity: Math.round(Number(piece?.quantity) || 0) };
        })
        .filter(piece => piece.en > 0 && piece.boy > 0 && piece.quantity > 0);
}

function getQuoteItems(record) {
    if (getQuoteOperationMeta(record?.islemTipi).pricing !== 'items' || !Array.isArray(record?.quoteItems)) return [];
    return record.quoteItems.filter(line => line && typeof line === 'object' && !Array.isArray(line)).map(calculateQuoteItem);
}

function getQuoteItemsSummary(items, noun = 'satır') {
    return joinSummaryParts(items.filter(item => item.name).map(item => item.name), noun);
}

// Subject printed on documents: only a description the user typed, not the automatic list of line names.
function getRecordSubject(record) {
    const items = getQuoteItems(record);
    if (!items.length) return getMachineQuoteSubject(record);
    const description = printableText(record?.description);
    // Records written before 1.15.0 end with "… kalem daha".
    return ['satır', 'kalem'].some(noun => description === printableText(getQuoteItemsSummary(items, noun))) ? '' : description;
}

// "Bu iş 18.000 ₺ olsun": the agreed total (KDV included) is kept exactly and the difference becomes the discount.
function calculateAgreedAmounts(gross, taxRate, agreedTotal) {
    const plainTax = roundMoney(gross * taxRate / 100);
    const subTotal = roundMoney(agreedTotal / (1 + taxRate / 100));
    const discountAmount = roundMoney(gross - subTotal);
    if (Math.abs(discountAmount) <= 0.01) return { discountAmount: 0, discountPercent: 0, subTotal: gross, tax: plainTax, total: roundMoney(gross + plainTax), agreed: true };
    if (discountAmount < 0) return null;
    return {
        discountAmount,
        discountPercent: gross > 0 ? roundMoney(discountAmount / gross * 100) : 0,
        subTotal,
        tax: roundMoney(agreedTotal - subTotal),
        total: roundMoney(agreedTotal),
        agreed: true
    };
}

function calculateItemAmounts(items, { discountPercent = 0, taxRate = 0, agreedTotal = null } = {}) {
    const sum = predicate => roundMoney(items.filter(predicate).reduce((total, item) => total + item.amount, 0));
    const materialCost = sum(item => !!item.stokId);
    const operationCost = sum(item => !item.stokId);
    const gross = roundMoney(materialCost + operationCost);
    const agreed = agreedTotal > 0 ? calculateAgreedAmounts(gross, taxRate, agreedTotal) : null;
    const discountAmount = roundMoney(gross * discountPercent / 100);
    const subTotal = roundMoney(gross - discountAmount);
    const tax = roundMoney(subTotal * taxRate / 100);
    return {
        operationCost, materialCost, subTotalBeforeDiscount: gross,
        ...(agreed || { discountAmount, discountPercent, subTotal, tax, total: roundMoney(subTotal + tax), agreed: false })
    };
}

// Estimated cost of an order made of lines: own sheets at purchase cost, cost-priced lines, cutting minutes.
function getQuoteItemsCostInputs(record) {
    const items = getQuoteItems(record);
    const costs = getMachineCostInputs(items);
    const stockCost = getQuoteItemsStockParts(items).reduce((sum, part) => {
        const stock = getDBArray('stoklar').find(item => String(item.id) === String(part.stokId));
        if (!stock || stock.sahibiTipi === 'musteri') return sum;
        const kg = part.stockField === 'kg' ? part.kgAmount : getStockPlateWeight(stock) * part.stokQty;
        return sum + roundMoney(getStockCostPerKg(stock) * kg);
    }, 0);
    return {
        ...costs,
        costMaterial: roundMoney(costs.costMaterial + stockCost),
        costMachineMinutes: roundMoney(items.filter(item => item.unit === 'dk' && item.mode !== 'cost').reduce((sum, item) => sum + item.quantity, 0))
    };
}

// --- Order stock parts ---
// An order takes one or more sheets from stock. Each part carries the same stock fields an older one-type
// order keeps on itself, so reservation, delivery, cancellation and sheet cutting work on "a part" everywhere.
function getQuoteItemsStockParts(items) {
    const parts = new Map();
    items.filter(item => item.stokId && item.stockQuantity > 0).forEach(item => {
        const key = String(item.stokId);
        if (!parts.has(key)) parts.set(key, { stokId: item.stokId, stockField: item.stockField, stokQty: 0, kgAmount: 0 });
        const part = parts.get(key);
        const amountField = part.stockField === 'kg' ? 'kgAmount' : 'stokQty';
        part[amountField] = roundMoney(part[amountField] + item.stockQuantity);
        if (item.remnants?.length) part.remnants = [...(part.remnants || []), ...item.remnants];
    });
    return [...parts.values()];
}

function getOrderStockParts(order) {
    if (!order) return [];
    if (getQuoteOperationMeta(order.islemTipi).pricing === 'items') return Array.isArray(order.stockLines) ? order.stockLines : [];
    return order.stokId && String(order.stokId) !== '0' ? [order] : [];
}

function getOrderStockPart(order, stockId) {
    return getOrderStockParts(order).find(part => String(part.stokId) === String(stockId)) || null;
}

function normalizeOrderStockPart(part) {
    const normalized = { ...part, stockField: part.stockField === 'kg' ? 'kg' : 'miktar' };
    ['stokQty', 'kgAmount', 'stokDusulenMiktar', 'stokDusulenKg', 'stokDusulenPlaka'].forEach(field => {
        if (normalized[field] !== undefined) normalized[field] = Math.max(0, roundMoney(normalized[field]));
    });
    if (normalized.remnants !== undefined) normalized.remnants = normalizeRemnants(normalized.remnants);
    return normalized;
}

// True when a quote or order points at the stock card, on itself or on any of its lines.
function recordUsesStock(record, stockId) {
    const same = value => value !== undefined && value !== null && String(value) === String(stockId);
    return same(record?.stokId) || getOrderStockParts(record).some(part => same(part.stokId)) || getQuoteItems(record).some(item => same(item.stokId));
}

function getStockPartsError(parts, excludeOrderId = null) {
    for (const part of parts) {
        const stock = getDBArray('stoklar').find(item => String(item.id) === String(part.stokId));
        if (!stock) return 'Satırda seçilen stok kaydı bulunamadı. Malzemeyi yeniden seçin.';
        const usage = getOrderStockUsage(part);
        const label = `${getStockDisplayCode(stock)} ${plainText(stock.cinsi)} ${plainText(stock.mm)} mm`.trim();
        if (stock.originCutId && usage.field !== 'miktar') return `${label}: kalan parçalar tam adetle kullanılır.`;
        const available = getAvailableStockQuantity(stock, usage.field, excludeOrderId);
        if (usage.quantity > available) {
            return `${label} için stok yetersiz: ${formatPrintQuantity(usage.quantity)} ${usage.unit} isteniyor, boşta ${formatPrintQuantity(available)} ${usage.unit}. Miktarı düşürün ya da satırın stok bağını kaldırın.`;
        }
        try { validateStockUsage(stock, usage.field, usage.quantity, excludeOrderId); }
        catch (error) { return `${label}: ${error.message}`; }
    }
    return '';
}

// --- Price memory: every saved line teaches the list its name, unit and price ---
function getQuoteItemHistory(customerId) {
    const own = new Map(), general = new Map();
    const remember = (sameCustomer, entry) => {
        const key = `${normalizeSearchText(entry.name)}|${entry.unit}`;
        if (!general.has(key)) general.set(key, entry);
        if (sameCustomer && !own.has(key)) own.set(key, entry);
    };
    [...getDBArray('teklifler')].reverse().forEach(quote => {
        const sameCustomer = !!customerId && String(quote.customerId) === String(customerId);
        getQuoteItems(quote).filter(item => item.name && !item.stokId && item.unitPrice > 0).forEach(item =>
            remember(sameCustomer, { ...item, tarih: quote.tarih || '' }));
        QUOTE_SERVICE_ITEMS.filter(service => service.legacy?.type === quote.islemTipi && Number(quote[service.legacy.field]) > 0).forEach(service =>
            remember(sameCustomer, { name: service.name, unit: service.unit, unitPrice: roundMoney(quote[service.legacy.field]), tarih: quote.tarih || '' }));
    });
    [...getDBArray('bilgiFisleri')].reverse().forEach(slip => getInfoSlipItems(slip).filter(item => item.name && item.unitPrice > 0)
        .forEach(item => remember(false, { ...item, tarih: slip.tarih || '' })));
    return { own, general };
}

function findRememberedItem(history, name, unit) {
    const key = `${normalizeSearchText(name)}|${unit}`;
    if (history.own.has(key)) return { ...history.own.get(key), source: 'customer' };
    return history.general.has(key) ? { ...history.general.get(key), source: 'general' } : null;
}

function suggestQuoteItemPrice(customerId, item, history = getQuoteItemHistory(customerId)) {
    if (item.stokId) {
        const stock = getDBArray('stoklar').find(record => String(record.id) === String(item.stokId));
        const suggestion = getMaterialPriceSuggestion(customerId, stock, activeQuoteId);
        if (!suggestion || !(suggestion.price > 0)) return null;
        if (item.unit === 'KG') return suggestion.price;
        return item.unit === 'plaka' ? roundMoney(suggestion.price * getStockPlateWeight(stock)) || null : null;
    }
    // This customer's last price, then the price on the ready-made list, then the last price given to anyone.
    const remembered = findRememberedItem(history, item.name, item.unit);
    if (remembered?.source === 'customer') return remembered.unitPrice;
    const ready = getReadyItems().find(entry => getReadyItemKey(entry) === getReadyItemKey(item));
    if (ready?.unitPrice && Array.isArray(db.ayarlar?.hazirKalemler)) return ready.unitPrice;
    if (remembered) return remembered.unitPrice;
    const service = QUOTE_SERVICE_ITEMS.find(entry => entry.unit === item.unit && normalizeSearchText(entry.name) === normalizeSearchText(item.name));
    return service?.fallbackPrice || null;
}

function getStockItemField(stock) {
    return Number(stock?.miktar) > 0 || !(Number(stock?.kg) > 0) ? 'miktar' : 'kg';
}

function buildStockQuoteItem(stock, customerId) {
    const stockField = getStockItemField(stock);
    const plateWeight = getStockPlateWeight(stock);
    const customerOwned = stock.sahibiTipi === 'musteri';
    const thickness = Number(stock.mm) > 0 ? ` ${formatPrintQuantity(stock.mm)} mm` : '';
    const item = {
        name: `${customerOwned ? 'Müşteri malzemesi ' : ''}${plainText(stock.cinsi)}${thickness}`,
        unit: customerOwned || (stockField === 'miktar' && !(plateWeight > 0)) ? 'plaka' : 'KG',
        stokId: stock.id, stockField, stockQuantity: 1, materialKey: getMaterialPriceKey(stock)
    };
    item.quantity = item.unit === 'KG' && stockField === 'miktar' ? roundMoney(plateWeight) : 1;
    item.unitPrice = customerOwned ? 0 : suggestQuoteItemPrice(customerId, item);
    return item;
}

function getQuoteItemSuggestions(customerId, allowStock = true) {
    const history = getQuoteItemHistory(customerId);
    const priceText = (price, unit) => price > 0 ? `${formatCurrency(price)}${unit === 'sabit' ? '' : ` / ${unit}`}` : 'Fiyatı siz yazın';
    const readyItems = getReadyItems(), hidden = getHiddenItemKeys();
    const services = readyItems.map(service => {
        const item = { name: service.name, unit: service.unit, quantity: service.unit === 'sabit' ? 1 : '' };
        const unitPrice = suggestQuoteItemPrice(customerId, item, history);
        return { group: 'Hazır işler', label: service.name, detail: priceText(unitPrice, service.unit), item: { ...item, unitPrice } };
    });
    const serviceKeys = new Set([...readyItems.map(getReadyItemKey), ...hidden]);
    const remembered = [...new Map([...history.own, ...[...history.general].filter(([key]) => !history.own.has(key))])]
        .filter(([key]) => !serviceKeys.has(key))
        .map(([, entry]) => ({
            group: 'Daha önce kullandıklarım', removable: true, label: entry.name, detail: `${priceText(entry.unitPrice, entry.unit)}${entry.tarih ? ` · ${entry.tarih}` : ''}`,
            item: { name: entry.name, note: entry.note || '', unit: entry.unit, quantity: entry.unit === 'sabit' ? 1 : '', unitPrice: entry.unitPrice }
        }));
    const excludeOrderId = allowStock ? getQuoteReservationOrderId() : null;
    const stocks = !allowStock ? [] : getDBArray('stoklar')
        .filter(stock => !stock.isPasif && !stock.cutVoided && (stock.sahibiTipi !== 'musteri' || (customerId && String(stock.cariId) === String(customerId))))
        .map(stock => ({ stock, field: getStockItemField(stock) }))
        .map(entry => ({ ...entry, available: getAvailableStockQuantity(entry.stock, entry.field, excludeOrderId) }))
        .filter(entry => entry.available > 0)
        .map(({ stock, field, available }) => ({
            group: 'Stoktan malzeme',
            label: `${plainText(stock.cinsi)} ${plainText(stock.mm)} mm · ${plainText(stock.ebat || '')}`,
            detail: `${stock.sahibiTipi === 'musteri' ? 'Emanet · ' : stock.originCutId ? 'Kalan parça · ' : ''}${getStockDisplayCode(stock)} · ${formatPrintQuantity(available)} ${field === 'kg' ? 'KG' : 'plaka'} kullanılabilir`,
            search: codeSearchText(stock),
            stokId: stock.id
        }));
    return [...services, ...remembered, ...stocks];
}

// --- Line editor, shared by the quote form and the information slip ---
let quoteItemSeq = 0;

let openItemSuggestions = [];

function getItemEditorContext(element) {
    const container = element?.closest?.('[data-item-lines]') || element;
    const forQuote = container?.dataset?.itemLines === 'quote';
    return { container, forQuote, customerId: forQuote ? document.getElementById('quote-customer')?.value || '' : '' };
}

function notifyItemLinesChanged(container) {
    if (container?.dataset?.itemLines === 'quote') calculateQuote();
    else calculateInfoSlip();
}

function getQuoteItemRowHTML(line = {}) {
    const id = `item-line-${++quoteItemSeq}`;
    const byCost = line.mode === 'cost';
    const text = value => value === undefined || value === null ? '' : escapeHTML(value);
    const unit = QUOTE_ITEM_UNITS.includes(line.unit) ? line.unit : 'adet';
    const cost = (field, label, fallback = '') => `<div class="form-group"><label for="${id}-${field}">${label}</label><input type="text" inputmode="decimal" id="${id}-${field}" class="form-control" data-field="${field}" data-money="true" value="${byCost ? escapeHTML(formatMoneyInput(line[field])) : fallback}" oninput="quoteItemChanged(this)"></div>`;
    return `<div class="quote-item" data-item-line data-mode="${byCost ? 'cost' : 'fixed'}" data-stok-id="${text(line.stokId)}" data-stock-field="${line.stockField === 'kg' ? 'kg' : 'miktar'}" data-material-key="${text(line.materialKey)}" data-remnants="${text(line.remnants?.length ? JSON.stringify(line.remnants) : '')}" data-parts="${text(line.parts?.length ? JSON.stringify(line.parts) : '')}" data-reports="${text(line.reports?.length ? JSON.stringify(line.reports) : '')}" onkeydown="handleQuoteItemRowKey(event)">
        <div class="quote-item-main">
            <span class="quote-item-index" aria-hidden="true"></span>
            <div class="quote-item-name">
                <input type="text" id="${id}-name" class="form-control" data-field="name" maxlength="120" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${id}-list" aria-label="Ürün veya hizmet" placeholder="Listeden seçin ya da yazın" value="${text(line.name)}" onfocus="openQuoteItemSuggestions(this)" onclick="openQuoteItemSuggestions(this)" oninput="openQuoteItemSuggestions(this); quoteItemChanged(this)" onkeydown="handleQuoteItemKey(event)" onblur="closeQuoteItemSuggestions(this)">
                <div class="quote-item-suggestions" id="${id}-list" role="listbox" hidden></div>
            </div>
            <input type="text" inputmode="decimal" class="form-control quote-item-number" data-field="quantity" data-money="true" aria-label="Miktar" placeholder="0" value="${unit === 'sabit' ? '1' : escapeHTML(formatMoneyInput(line.quantity))}"${unit === 'sabit' ? ' readonly' : ''} oninput="markQuoteItemQuantity(this)">
            <select class="form-control" data-field="unit" aria-label="Birim" onchange="updateQuoteItemUnit(this)">${QUOTE_ITEM_UNITS.map(option => `<option value="${option}"${option === unit ? ' selected' : ''}>${option}</option>`).join('')}</select>
            <input type="text" inputmode="decimal" class="form-control quote-item-number" data-field="unitPrice" data-money="true" aria-label="Birim fiyat (₺, KDV hariç)" placeholder="0,00" value="${escapeHTML(formatMoneyInput(line.unitPrice))}"${byCost ? ' readonly' : ''} oninput="markQuoteItemPrice(this)">
            <output class="quote-item-amount" data-line-output aria-live="polite">₺0,00</output>
            <div class="quote-item-actions">
                <button type="button" onclick="duplicateQuoteItem(this)" aria-label="Satırı kopyala" title="Satırı kopyala"><i class="fa-regular fa-copy" aria-hidden="true"></i></button>
                <button type="button" class="is-danger" onclick="removeQuoteItem(this)" aria-label="Satırı sil" title="Satırı sil"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
            </div>
        </div>
        <div class="quote-item-stock" data-stock-panel${line.stokId ? '' : ' hidden'}>
            <i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i>
            <span data-stock-text></span>
            <label>Stoktan ayrılacak <input type="text" inputmode="decimal" class="form-control" data-field="stockQuantity" data-money="true" value="${escapeHTML(formatMoneyInput(line.stockQuantity ?? 1))}" oninput="syncQuoteItemStock(this)"> <span data-stock-unit></span></label>
            <button type="button" class="quote-item-link" onclick="unlinkQuoteItemStock(this)">Stok bağını kaldır</button>
        </div>
        <div class="quote-item-cost" data-cost-panel${byCost ? '' : ' hidden'}>
            ${cost('partsCost', 'Malzeme ve parça (₺)')}
            <div class="form-group"><label for="${id}-laborHours">İşçilik (saat)</label><input type="number" id="${id}-laborHours" class="form-control" data-field="laborHours" min="0" step="any" value="${byCost ? text(line.laborHours) : ''}" oninput="quoteItemChanged(this)"></div>
            ${cost('laborRate', 'Saat ücreti (₺)', escapeHTML(getProfitabilitySettings().iscilikSaatMaliyeti))}
            <div class="form-group"><label for="${id}-marginPercent">Kâr (%)</label><input type="number" id="${id}-marginPercent" class="form-control" data-field="marginPercent" min="0" step="any" value="${byCost ? text(line.marginPercent) : '0'}" oninput="quoteItemChanged(this)"></div>
        </div>
        <div class="quote-item-note" data-note-panel${line.note ? '' : ' hidden'}><input type="text" class="form-control" data-field="note" maxlength="200" aria-label="Satır açıklaması" placeholder="Belgede satırın altında görünecek açıklama" value="${text(line.note)}" oninput="quoteItemChanged(this)"></div>
        <div class="quote-item-tools">
            <button type="button" class="quote-item-link" data-note-toggle onclick="toggleQuoteItemNote(this)"${line.note ? ' hidden' : ''}>+ Açıklama</button>
            <button type="button" class="quote-item-link" data-cost-toggle onclick="toggleQuoteItemCost(this)">${byCost ? 'Fiyatı kendim yazayım' : 'Maliyetten hesapla'}</button>
            <span class="quote-item-hint" data-line-hint></span>
        </div>
    </div>`;
}

function readQuoteItemRow(row) {
    const field = name => row.querySelector(`[data-field="${name}"]`)?.value ?? '';
    const number = name => plainText(field(name)) === '' ? 0 : Number(field(name));
    // Money is read with the Turkish reader so the live total is right while typing 30.000 as well.
    const money = name => plainText(field(name)) === '' ? 0 : parseTRAmount(field(name));
    const line = {
        name: plainText(field('name')), note: plainText(field('note')),
        quantity: money('quantity'), unit: field('unit'),
        mode: row.dataset.mode === 'cost' ? 'cost' : 'fixed',
        unitPrice: money('unitPrice')
    };
    if (line.mode === 'cost') Object.assign(line, { partsCost: money('partsCost'), laborHours: number('laborHours'), laborRate: money('laborRate'), marginPercent: number('marginPercent') });
    if (row.dataset.stokId) Object.assign(line, { stokId: row.dataset.stokId, stockField: row.dataset.stockField, stockQuantity: money('stockQuantity'), materialKey: row.dataset.materialKey || '' });
    if (row.dataset.stokId && row.dataset.remnants) line.remnants = JSON.parse(row.dataset.remnants);
    if (row.dataset.parts) line.parts = JSON.parse(row.dataset.parts);
    if (row.dataset.reports) line.reports = JSON.parse(row.dataset.reports);
    return line;
}

function getQuoteItemRows(container) {
    return [...(container?.querySelectorAll('[data-item-line]') || [])];
}

// An untouched row (no name, price, stock or cost) is just an empty place to write in, not a line.
function isBlankQuoteItem(line) {
    return !line.name && !line.note && !line.stokId && line.mode !== 'cost' && line.unitPrice === 0;
}

function readQuoteItems(container = document.getElementById('quote-item-lines')) {
    return getQuoteItemRows(container).map(readQuoteItemRow).filter(line => !isBlankQuoteItem(line));
}

function setQuoteItems(container, lines = [], manual = true) {
    if (!container) return;
    container.innerHTML = (lines.length ? lines : [{}]).map(getQuoteItemRowHTML).join('');
    if (manual && lines.length) getQuoteItemRows(container).forEach(row => { row.dataset.priceManual = 'true'; row.dataset.quantityManual = 'true'; });
    updateQuoteItemPreview(container);
}

function updateQuoteItemPreview(container) {
    getQuoteItemRows(container).forEach((row, index) => {
        const line = readQuoteItemRow(row);
        const item = calculateQuoteItem(line);
        row.querySelector('.quote-item-index').textContent = String(index + 1);
        row.querySelector('[data-line-output]').textContent = formatCurrency(item.amount);
        if (item.mode === 'cost') row.querySelector('[data-field="unitPrice"]').value = formatMoneyInput(item.unitPrice || '');
        const hint = row.querySelector('[data-line-hint]');
        let message = item.mode === 'cost' ? `Birim maliyet ${formatCurrency(item.unitCost)} + %${formatPrintQuantity(item.marginPercent)} kâr` : '';
        let warning = false;
        const stock = item.stokId ? getDBArray('stoklar').find(record => String(record.id) === String(item.stokId)) : null;
        if (item.stokId) {
            const unitText = item.stockField === 'kg' ? 'KG' : 'plaka';
            row.querySelector('[data-stock-unit]').textContent = unitText;
            row.querySelector('[data-stock-text]').textContent = stock ? `${getStockDisplayCode(stock)} · ${plainText(stock.ebat || '')}${item.remnants ? ` · kalacak: ${item.remnants.map(piece => `${piece.quantity > 1 ? `${piece.quantity} × ` : ''}${formatSheetSide(piece.en)}×${formatSheetSide(piece.boy)} mm${isNotchedSheet(piece) ? ' L' : ''}`).join(', ')}` : ''}` : 'Stok kaydı bulunamadı';
            const cost = stock && stock.sahibiTipi !== 'musteri' ? getStockCostPerKg(stock) : 0;
            if (cost > 0 && item.unit === 'KG' && item.unitPrice > 0 && item.mode !== 'cost') {
                const margin = roundMoney((item.unitPrice / cost - 1) * 100);
                warning = item.unitPrice < cost;
                message = warning ? `Alış maliyetinin (${formatCurrency(cost)}/KG) altında` : `Alış ${formatCurrency(cost)}/KG · kâr %${formatPrintQuantity(margin)}`;
            }
        }
        if (!isBlankQuoteItem(line) && item.quantity <= 0) { message = 'Miktarı yazın'; warning = true; }
        else if (item.name && item.unitPrice === 0 && stock?.sahibiTipi !== 'musteri' && container.dataset.hidePrices !== 'true') { message = 'Fiyat 0 ₺ — belgede bedelsiz görünür'; warning = true; }
        hint.textContent = message;
        hint.classList.toggle('is-warning', warning);
    });
}

window.quoteItemChanged = function(element) {
    notifyItemLinesChanged(getItemEditorContext(element).container);
};

window.markQuoteItemPrice = function(input) {
    // An emptied price asks for the suggestion again when the unit or customer changes.
    input.closest('[data-item-line]').dataset.priceManual = plainText(input.value) ? 'true' : 'false';
    quoteItemChanged(input);
};

window.markQuoteItemQuantity = function(input) {
    input.closest('[data-item-line]').dataset.quantityManual = plainText(input.value) ? 'true' : 'false';
    quoteItemChanged(input);
};

function applySuggestedItemPrice(row, customerId, history) {
    if (row.dataset.priceManual === 'true' || row.dataset.mode === 'cost') return;
    const line = readQuoteItemRow(row);
    if (!line.name) return;
    const price = suggestQuoteItemPrice(customerId, line, history);
    row.querySelector('[data-field="unitPrice"]').value = formatMoneyInput(price);
}

window.updateQuoteItemUnit = function(select) {
    const row = select.closest('[data-item-line]');
    const quantity = row.querySelector('[data-field="quantity"]');
    quantity.readOnly = select.value === 'sabit';
    if (select.value === 'sabit') quantity.value = '1';
    // A price typed for another unit (₺/KG) must not silently become the price of this one (₺/adet).
    row.dataset.priceManual = 'false';
    row.dataset.quantityManual = 'false';
    syncStockQuantityToBilled(row);
    applySuggestedItemPrice(row, getItemEditorContext(select).customerId);
    quoteItemChanged(select);
};

// Billed KG or plates follow the plates taken from stock until the user writes the quantity by hand.
function syncStockQuantityToBilled(row) {
    if (!row.dataset.stokId || row.dataset.quantityManual === 'true') return;
    const stock = getDBArray('stoklar').find(record => String(record.id) === String(row.dataset.stokId));
    const taken = parseTRAmount(row.querySelector('[data-field="stockQuantity"]').value) || 0;
    const unit = row.querySelector('[data-field="unit"]').value;
    const quantity = row.querySelector('[data-field="quantity"]');
    if (unit === 'KG') quantity.value = formatMoneyInput(row.dataset.stockField === 'kg' ? taken || '' : roundMoney(getStockPlateWeight(stock) * taken) || '');
    else if (unit === 'plaka' && row.dataset.stockField === 'miktar') quantity.value = formatMoneyInput(taken || '');
}

window.syncQuoteItemStock = function(input) {
    syncStockQuantityToBilled(input.closest('[data-item-line]'));
    quoteItemChanged(input);
};

window.unlinkQuoteItemStock = function(button) {
    const row = button.closest('[data-item-line]');
    row.dataset.stokId = '';
    row.dataset.materialKey = '';
    row.querySelector('[data-stock-panel]').hidden = true;
    quoteItemChanged(row);
};

window.toggleQuoteItemNote = function(button) {
    const panel = button.closest('[data-item-line]').querySelector('[data-note-panel]');
    panel.hidden = false;
    button.hidden = true;
    panel.querySelector('input').focus();
};

window.toggleQuoteItemCost = function(button) {
    const row = button.closest('[data-item-line]');
    const byCost = row.dataset.mode !== 'cost';
    row.dataset.mode = byCost ? 'cost' : 'fixed';
    row.dataset.priceManual = 'true';
    row.querySelector('[data-cost-panel]').hidden = !byCost;
    row.querySelector('[data-field="unitPrice"]').readOnly = byCost;
    button.textContent = byCost ? 'Fiyatı kendim yazayım' : 'Maliyetten hesapla';
    quoteItemChanged(row);
};

window.addQuoteItem = function(containerId = 'quote-item-lines', line = {}) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    const rows = getQuoteItemRows(container);
    if (rows.length >= QUOTE_ITEM_LIMITS.lines) { alert(`En fazla ${QUOTE_ITEM_LIMITS.lines} satır ekleyebilirsiniz.`); return null; }
    // A ready-made line fills the empty row that is already waiting instead of leaving a gap above it.
    const last = rows.at(-1);
    if (Object.keys(line).length && last && isBlankQuoteItem(readQuoteItemRow(last))) last.remove();
    container.insertAdjacentHTML('beforeend', getQuoteItemRowHTML(line));
    notifyItemLinesChanged(container);
    const row = container.lastElementChild;
    row.querySelector(`[data-field="${line.name ? (line.unit === 'sabit' ? 'unitPrice' : 'quantity') : 'name'}"]`).focus();
    return row;
};

window.addQuoteService = function(name, containerId = 'quote-item-lines', unit = '') {
    const { customerId } = getItemEditorContext(document.getElementById(containerId));
    const suggestion = getQuoteItemSuggestions(customerId, false).find(entry => entry.group === 'Hazır işler' && entry.label === name && (!unit || entry.item.unit === unit));
    if (suggestion) addQuoteItem(containerId, suggestion.item);
};

window.removeQuoteItem = function(button) {
    const { container } = getItemEditorContext(button);
    button.closest('[data-item-line]').remove();
    if (!getQuoteItemRows(container).length) setQuoteItems(container, []);
    notifyItemLinesChanged(container);
};

window.duplicateQuoteItem = function(button) {
    const { container } = getItemEditorContext(button);
    if (getQuoteItemRows(container).length >= QUOTE_ITEM_LIMITS.lines) return alert(`En fazla ${QUOTE_ITEM_LIMITS.lines} satır ekleyebilirsiniz.`);
    const row = button.closest('[data-item-line]');
    row.insertAdjacentHTML('afterend', getQuoteItemRowHTML(readQuoteItemRow(row)));
    Object.assign(row.nextElementSibling.dataset, { priceManual: 'true', quantityManual: 'true' });
    notifyItemLinesChanged(container);
};

window.refreshQuoteItemPrices = function() {
    const container = document.getElementById('quote-item-lines');
    const { customerId } = getItemEditorContext(container);
    const history = getQuoteItemHistory(customerId);
    getQuoteItemRows(container).forEach(row => applySuggestedItemPrice(row, customerId, history));
};

// --- Suggestion list under the name box ---
window.openQuoteItemSuggestions = function(input) {
    const { forQuote, customerId } = getItemEditorContext(input);
    const list = input.parentElement.querySelector('.quote-item-suggestions');
    const row = input.closest('[data-item-line]');
    // A name that was picked or loaded shows the whole list again; typing filters it.
    const typed = normalizeSearchText(input.value);
    const words = input.dataset.picked === input.value ? [] : typed.split(/\s+/).filter(Boolean);
    openItemSuggestions = getQuoteItemSuggestions(customerId, forQuote)
        .filter(entry => { const text = normalizeSearchText(`${entry.label} ${entry.detail} ${entry.search || ''}`); return words.every(word => text.includes(word)); });
    if (words.length) {
        // Names that begin with the typed text come first inside their group ("nak" → Nakliye before Kaynak).
        const groups = [...new Set(openItemSuggestions.map(entry => entry.group))];
        const rank = entry => groups.indexOf(entry.group) * 2 + (normalizeSearchText(entry.label).startsWith(typed) ? 0 : 1);
        openItemSuggestions.sort((a, b) => rank(a) - rank(b));
    }
    openItemSuggestions = openItemSuggestions.slice(0, 80);
    if (!openItemSuggestions.length) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    let group = '';
    list.innerHTML = openItemSuggestions.map((entry, index) => {
        const heading = entry.group !== group ? `<div class="quote-item-group" role="presentation">${escapeHTML(entry.group)}</div>` : '';
        group = entry.group;
        return `${heading}<div class="quote-item-option" role="presentation"><button type="button" role="option" tabindex="-1" id="${list.id}-${index}" data-index="${index}" aria-selected="false" onmousedown="event.preventDefault()" onclick="pickQuoteItemSuggestion(this)"><strong>${escapeHTML(entry.label)}</strong><small>${escapeHTML(entry.detail)}</small></button>${entry.removable ? `<button type="button" class="quote-item-forget" tabindex="-1" aria-label="${escapeHTML(entry.label)} satırını listeden kaldır" title="Listeden kaldır" onmousedown="event.preventDefault()" onclick="forgetQuoteItem(event, ${index})"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>` : ''}</div>`;
    }).join('');
    document.querySelectorAll('.quote-item-suggestions').forEach(other => { if (other !== list) other.hidden = true; });
    list.hidden = false;
    row.classList.add('is-choosing');
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
};

window.closeQuoteItemSuggestions = function(input) {
    const list = input.parentElement?.querySelector('.quote-item-suggestions');
    if (!list) return;
    list.hidden = true;
    input.closest('[data-item-line]')?.classList.remove('is-choosing');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
};

window.pickQuoteItemSuggestion = function(option) {
    const entry = openItemSuggestions[Number(option.dataset.index)];
    const row = option.closest('[data-item-line]');
    if (!entry || !row) return;
    const { container, customerId } = getItemEditorContext(row);
    const stock = entry.stokId ? getDBArray('stoklar').find(record => String(record.id) === String(entry.stokId)) : null;
    const current = readQuoteItemRow(row);
    const item = stock ? buildStockQuoteItem(stock, customerId) : { ...entry.item };
    // A quantity already written stays when the unit is the same.
    if (!stock && item.unit === current.unit && current.quantity > 0) item.quantity = current.quantity;
    row.insertAdjacentHTML('afterend', getQuoteItemRowHTML(item));
    const replacement = row.nextElementSibling;
    row.remove();
    replacement.querySelector('[data-field="name"]').dataset.picked = item.name;
    notifyItemLinesChanged(container);
    const next = stock ? 'stockQuantity' : (item.unit === 'sabit' ? 'unitPrice' : 'quantity');
    const field = replacement.querySelector(`[data-field="${next}"]`);
    field.focus();
    field.select?.();
};

window.handleQuoteItemKey = function(event) {
    const input = event.target;
    const list = input.parentElement.querySelector('.quote-item-suggestions');
    const options = list.hidden ? [] : [...list.querySelectorAll('[role="option"]')];
    const active = options.findIndex(option => option.getAttribute('aria-selected') === 'true');
    if (event.key === 'Escape' && options.length) {
        event.preventDefault();
        event.stopPropagation();
        closeQuoteItemSuggestions(input);
    } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (active >= 0) pickQuoteItemSuggestion(options[active]);
        else { closeQuoteItemSuggestions(input); input.closest('[data-item-line]').querySelector('[data-field="quantity"]').focus(); }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!options.length) return openQuoteItemSuggestions(input);
        const next = event.key === 'ArrowDown' ? (active + 1) % options.length : (active <= 0 ? options.length : active) - 1;
        options.forEach((option, index) => option.setAttribute('aria-selected', String(index === next)));
        input.setAttribute('aria-activedescendant', options[next].id);
        options[next].scrollIntoView?.({ block: 'nearest' });
    }
};

// Enter walks through the line (stock → quantity → price → next line) instead of submitting the form.
window.handleQuoteItemRowKey = function(event) {
    const field = event.target.dataset?.field;
    if (event.key !== 'Enter' || !field || !event.target.matches('input')) return;
    event.preventDefault();
    event.stopPropagation();
    const row = event.target.closest('[data-item-line]');
    const priceField = row.querySelector('[data-field="unitPrice"]');
    if (field === 'stockQuantity') return row.querySelector('[data-field="quantity"]').focus();
    if (field === 'quantity' && !priceField.readOnly) { priceField.focus(); priceField.select(); return; }
    if (!['quantity', 'unitPrice'].includes(field)) return;
    const next = row.nextElementSibling;
    if (next) next.querySelector('[data-field="name"]').focus();
    else addQuoteItem(getItemEditorContext(row).container.id);
};

// --- Reading and checking the lines ---
function getQuoteItemsError(lines) {
    for (const [index, line] of lines.entries()) {
        const label = `${index + 1}. satır`;
        const numbers = [line.quantity, line.unitPrice, ...(line.mode === 'cost' ? [line.partsCost, line.laborHours, line.laborRate, line.marginPercent] : []), ...(line.stokId ? [line.stockQuantity] : [])];
        if (!line.name) return `${label}: ürün veya hizmet adını yazın.`;
        if (!numbers.every(Number.isFinite) || numbers.some(value => value < 0)) return `${label} (${line.name}): miktar ve fiyatlara sıfır veya daha büyük sayılar girin.`;
        const item = calculateQuoteItem(line);
        if (item.quantity <= 0) return `${label} (${line.name}): miktar sıfırdan büyük olmalıdır.`;
        if (item.quantity > QUOTE_ITEM_LIMITS.quantity) return `${label} (${line.name}): miktar en fazla ${formatPrintQuantity(QUOTE_ITEM_LIMITS.quantity)} olabilir.`;
        if (item.unitPrice > QUOTE_ITEM_LIMITS.unitPrice) return `${label} (${line.name}): birim fiyat en fazla ${formatCurrency(QUOTE_ITEM_LIMITS.unitPrice)} olabilir.`;
    }
    return '';
}

function getQuoteAgreedTotal() {
    const raw = plainText(document.getElementById('quote-agreed-total')?.value);
    return raw ? parseTRAmount(raw) : null;
}

function getItemsQuoteData() {
    return buildItemsQuoteData({
        customerId: document.getElementById('quote-customer').value,
        discountPercent: Number(document.getElementById('quote-discount').value || 0),
        taxRate: Number(document.getElementById('quote-tax-rate').value || 0),
        terms: readQuoteTermFields(),
        lines: readQuoteItems(),
        agreedTotal: getQuoteAgreedTotal(),
        description: document.getElementById('quote-description').value,
        reservationOrderId: getQuoteReservationOrderId()
    });
}

// Checks and prices a quote without touching the form. Returns null after telling the user what is wrong.
function buildItemsQuoteData({ customerId, discountPercent, taxRate, terms, lines, agreedTotal = null, description = '', reservationOrderId = null }) {
    const common = checkQuoteCommonFields({ customerId, discountPercent, taxRate, ...terms });
    if (!common) return null;

    if (!lines.length) { alert('En az bir satır ekleyin: listeden seçin ya da ürün adını yazın.'); return null; }
    const lineError = getQuoteItemsError(lines);
    if (lineError) { alert(lineError); return null; }
    const quoteItems = lines.map(calculateQuoteItem);
    const foreignStock = quoteItems.find(item => {
        const stock = item.stokId && getDBArray('stoklar').find(record => String(record.id) === String(item.stokId));
        return stock?.sahibiTipi === 'musteri' && String(stock.cariId) !== String(customerId);
    });
    if (foreignStock) { alert(`"${foreignStock.name}" başka bir müşterinin emanet malzemesi. Satırı değiştirin.`); return null; }
    const stockError = getStockPartsError(getQuoteItemsStockParts(quoteItems), reservationOrderId);
    if (stockError) { alert(stockError); return null; }

    if (agreedTotal !== null && !(agreedTotal > 0)) { alert('Anlaşılan tutar için sıfırdan büyük bir tutar yazın ya da alanı boş bırakın.'); return null; }
    const amounts = calculateItemAmounts(quoteItems, { discountPercent, taxRate, agreedTotal });
    if (amounts.subTotalBeforeDiscount <= 0) { alert('Teklif toplamı sıfırdan büyük olmalıdır. Miktar ve birim fiyatları kontrol edin.'); return null; }
    if (agreedTotal !== null && !amounts.agreed) {
        alert(`Anlaşılan tutar (${formatCurrency(agreedTotal)}) satırların toplamından yüksek (${formatCurrency(amounts.total)}). Satır fiyatlarını yükseltin veya alanı boşaltın.`);
        return null;
    }
    if (amounts.total <= 0) { alert('İndirimden sonra teklif toplamı sıfırdan büyük olmalıdır.'); return null; }
    if (amounts.total > 100000000000) { alert('Teklif toplamı 100 milyar ₺ sınırını aşıyor. Miktar ve fiyatları kontrol edin.'); return null; }

    const { agreed, ...totals } = amounts;
    return {
        islemTipi: 'kalemli',
        customerId,
        customerName: common.customerName,
        description: plainText(description) || getQuoteItemsSummary(quoteItems),
        minutes: 0, rate: 0, kgAmount: 0, kgPrice: 0, stokId: '0', stokQty: 0,
        ...totals,
        taxRate,
        agreedTotal: agreed ? roundMoney(agreedTotal) : null,
        teslimSuresi: terms.teslimSuresi,
        odemeSekli: terms.odemeSekli,
        gecerlilikGun: terms.gecerlilikGun,
        ozelKosullar: terms.ozelKosullar.join('\n'),
        quoteItems
    };
}

function calculateItemsQuotePreview() {
    const container = document.getElementById('quote-item-lines');
    updateQuoteItemPreview(container);
    const items = readQuoteItems(container).map(calculateQuoteItem);
    const discountPercent = Math.min(100, Math.max(0, Number(document.getElementById('quote-discount')?.value) || 0));
    const taxRate = Number(document.getElementById('quote-tax-rate')?.value) || 0;
    const agreedTotal = getQuoteAgreedTotal();
    const amounts = calculateItemAmounts(items, { discountPercent, taxRate, agreedTotal });
    const discountInput = document.getElementById('quote-discount');
    if (discountInput) discountInput.disabled = agreedTotal !== null;
    const hint = document.getElementById('quote-agreed-hint');
    if (hint) {
        const tooHigh = agreedTotal !== null && !amounts.agreed;
        hint.textContent = agreedTotal === null ? 'Yazarsanız aradaki fark indirim olarak düşülür.'
            : tooHigh ? 'Satırların toplamından yüksek; satır fiyatlarını yükseltin.'
                : amounts.discountAmount > 0 ? `${formatCurrency(amounts.discountAmount)} indirim (%${formatPrintQuantity(amounts.discountPercent)}) yapılır.` : 'Satırların toplamıyla aynı.';
        hint.classList.toggle('is-warning', tooHigh);
    }
    return amounts;
}

// Empties the form for the next customer; saved quotes are not touched.
window.startNewQuote = function() {
    activeQuoteId = null;
    activeQuoteFingerprint = '';
    ['quote-customer', 'quote-description', 'quote-agreed-total', 'quote-ozel-kosullar'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    document.getElementById('quote-discount').value = '0';
    document.getElementById('quote-tax-rate').value = '20';
    document.getElementById('quote-rate').value = '120';
    document.getElementById('quote-kg-price').value = '50';
    document.getElementById('quote-type').value = 'kalemli';
    setQuoteItems(document.getElementById('quote-item-lines'), []);
    applyQuoteTermDefaults(true);
    updateQuoteTypeUI();
    updateQuoteFormHeading();
    document.getElementById('quote-customer').focus();
};

// Opens an older one-type quote as free lines, so it can be extended with other work and saved as a revision.
window.loadQuoteAsItems = function(id) {
    const quote = getDBArray('teklifler').find(item => item.id === id);
    if (!quote) return;
    loadQuote(id);
    const stock = getDBArray('stoklar').find(item => String(item.id) === String(quote.stokId));
    const lines = getWorkLineItems(quote).map(item => {
        const unit = QUOTE_ITEM_UNITS.includes(item.unit) ? item.unit : 'sabit';
        const material = !!stock && (item.title === 'Sac Malzeme' || quote.islemTipi === 'hammadde');
        const byWeight = quote.islemTipi === 'hammadde';
        return {
            name: material ? buildStockQuoteItem(stock, quote.customerId).name : item.title,
            quantity: item.quantity ?? 1, unit, unitPrice: item.unitPrice ?? item.amount,
            ...(material ? { stokId: stock.id, stockField: byWeight ? 'kg' : 'miktar', stockQuantity: byWeight ? quote.kgAmount : quote.stokQty, materialKey: getMaterialPriceKey(stock) } : {})
        };
    });
    // The customer's own sheet, or one quoted for free, has no price line; the job still uses it and the total must not change.
    if (stock && Number(quote.stokQty) > 0 && !lines.some(line => line.stokId)) lines.push({ ...buildStockQuoteItem(stock, quote.customerId), quantity: quote.stokQty, unit: 'plaka', unitPrice: 0, stockQuantity: quote.stokQty });
    document.getElementById('quote-type').value = 'kalemli';
    setQuoteItems(document.getElementById('quote-item-lines'), lines);
    activeQuoteFingerprint = '';
    updateQuoteTypeUI();
};
