// AK LAZER ERP — Teklifler, makine satırları, iş emirleri, kârlılık.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const QUOTE_OPERATION_TYPES = Object.freeze({
    lazer: Object.freeze({
        label: 'Lazer Kesim',
        shortLabel: 'Lazer',
        badgeClass: '',
        pricing: 'minute',
        summaryLabel: 'Kesim Bedeli:'
    }),
    cnc_plazma: Object.freeze({
        label: 'CNC Plazma',
        shortLabel: 'Plazma',
        badgeClass: 'warning',
        pricing: 'kg',
        summaryLabel: 'CNC Plazma Bedeli:',
        kgAmountLabel: 'Kesilecek Ağırlık (KG)',
        kgPriceLabel: 'KG Plazma Kesim Ücreti (₺)',
        helperText: 'CNC Plazma bedeli, kesilecek toplam ağırlık ile kilogram birim fiyatının çarpımıdır.'
    }),
    bukum: Object.freeze({
        label: 'Büküm',
        shortLabel: 'Büküm',
        badgeClass: 'primary',
        pricing: 'kg',
        summaryLabel: 'Büküm Bedeli:',
        kgAmountLabel: 'Bükülecek Ağırlık (KG)',
        kgPriceLabel: 'KG Büküm Ücreti (₺)',
        helperText: 'Büküm bedeli, toplam ağırlık ile kilogram birim fiyatının çarpımıdır.'
    }),
    hammadde: Object.freeze({
        label: 'Hammadde Satışı',
        shortLabel: 'H. Satış',
        badgeClass: 'success',
        pricing: 'kg',
        summaryLabel: 'Malzeme Bedeli:',
        kgAmountLabel: 'Satılacak Ağırlık (KG)',
        kgPriceLabel: 'KG Satış Fiyatı (₺)',
        helperText: 'Hammadde satış bedeli, satılan ağırlık ile kilogram satış fiyatının çarpımıdır.',
        descriptionHidden: true,
        operationSummaryHidden: true
    }),
    kalemli: Object.freeze({
        label: 'Satır Satır Teklif',
        shortLabel: 'Satırlı',
        badgeClass: 'primary',
        pricing: 'items',
        summaryLabel: 'İşler:',
        descriptionPlaceholder: 'Örn: Konveyör şase işleri (boş bırakılabilir)',
        materialHidden: true
    }),
    makine: Object.freeze({
        label: 'Makine İmalatı',
        shortLabel: 'Makine',
        badgeClass: 'info',
        pricing: 'lines',
        summaryLabel: 'Makine Bedeli:',
        helperText: 'Her makine için sabit fiyat yazın ya da malzeme, işçilik ve kâr oranından fiyat hesaplatın. Maliyetler teklif belgesinde gösterilmez.',
        descriptionPlaceholder: 'Örn: Paketleme hattı (boş bırakılırsa makine adları yazılır)',
        materialHidden: true
    })
});

// Upper bounds keep a typing slip (an extra zero, 1e306) from saving an absurd or overflowing price.
const MACHINE_LINE_LIMITS = Object.freeze({ quantity: 10000, unitPrice: 100000000, partsCost: 100000000, laborHours: 100000, laborRate: 1000000, marginPercent: 1000 });

const MACHINE_LINE_LABELS = Object.freeze({ quantity: 'adet', unitPrice: 'birim fiyat', partsCost: 'malzeme ve parça maliyeti', laborHours: 'işçilik saati', laborRate: 'saat ücreti', marginPercent: 'kâr oranı' });

// A machine line is priced by a typed unit price, or by parts plus labour marked up by the margin.
function calculateMachineLine(line = {}) {
    const amount = value => Math.max(0, roundMoney(value));
    const mode = line.mode === 'cost' ? 'cost' : 'fixed';
    const byCost = mode === 'cost';
    const quantity = amount(line.quantity);
    const partsCost = byCost ? amount(line.partsCost) : 0;
    // Hours keep three decimals: 20 minutes is 0,333 h, and rounding it to 0,33 would undercharge.
    const hours = Number(line.laborHours);
    const laborHours = byCost && Number.isFinite(hours) ? Math.max(0, Math.round(hours * 1000) / 1000) : 0;
    const laborRate = byCost ? amount(line.laborRate) : 0;
    const marginPercent = byCost ? amount(line.marginPercent) : 0;
    const unitCost = byCost ? roundMoney(partsCost + laborHours * laborRate) : null;
    const unitPrice = byCost ? roundMoney(unitCost * (1 + marginPercent / 100)) : amount(line.unitPrice);
    return { name: plainText(line.name).slice(0, 120), quantity, mode, unitPrice, partsCost, laborHours, laborRate, marginPercent, unitCost, amount: roundMoney(unitPrice * quantity) };
}

// Machine lines belong to machine quotes only; stray lines on another type (e.g. a hand-edited backup) are ignored.
function getMachineLines(record) {
    if (getQuoteOperationMeta(record?.islemTipi).pricing !== 'lines' || !Array.isArray(record?.machineLines)) return [];
    return record.machineLines.filter(line => line && typeof line === 'object' && !Array.isArray(line)).map(calculateMachineLine);
}

function getMachineSummaryParts(lines) {
    return lines.filter(line => line.name).map(line => line.quantity > 1 ? `${line.name} (${formatPrintQuantity(line.quantity)} adet)` : line.name);
}

// Machine names for lists and the auto description; a long list ends with "ve N makine daha" instead of a cut name.
function getMachineLinesSummary(lines) {
    return joinSummaryParts(getMachineSummaryParts(lines), 'makine');
}

function joinSummaryParts(parts, noun) {
    const all = parts.join(', ');
    if (all.length <= 200) return all;
    for (let count = parts.length - 1; count >= 1; count -= 1) {
        const text = `${parts.slice(0, count).join(', ')} ve ${parts.length - count} ${noun} daha`;
        if (text.length <= 200) return text;
    }
    return all.slice(0, 200).trim();
}

// The description is filled from the machine names when left empty; only a typed one is a subject of its own.
function getMachineQuoteSubject(record) {
    const lines = getMachineLines(record);
    if (!lines.length) return '';
    const description = printableText(record?.description);
    // v1.5.27–v1.5.29 cut long summaries at 200 characters; those are auto descriptions as well.
    const legacySummary = printableText(getMachineSummaryParts(lines).join(', ').slice(0, 200));
    return description === printableText(getMachineLinesSummary(lines)) || description === legacySummary ? '' : description;
}

// Known costs of cost-priced lines feed the order's estimated profitability; fixed-price lines carry no cost.
function getMachineCostInputs(lines) {
    const costLines = lines.filter(line => line.mode === 'cost');
    const laborHours = roundMoney(costLines.reduce((sum, line) => sum + line.laborHours * line.quantity, 0));
    const laborCost = roundMoney(costLines.reduce((sum, line) => sum + line.laborHours * line.laborRate * line.quantity, 0));
    // Profitability multiplies the hours by one rate rounded to kuruş, which drifts when line rates differ.
    // The rate is rounded down and the remainder is carried as other cost, so the labour total stays exact.
    const laborRate = laborHours > 0 ? Math.floor((laborCost / laborHours) * 100 + 1e-9) / 100 : getProfitabilitySettings().iscilikSaatMaliyeti;
    const remainder = laborHours > 0 ? roundMoney(laborCost - roundMoney(laborHours * laborRate)) : laborCost;
    return {
        costMaterial: roundMoney(costLines.reduce((sum, line) => sum + line.partsCost * line.quantity, 0)),
        costMachineMinutes: 0,
        costLaborHours: laborHours,
        costLaborRate: laborRate,
        costOther: Math.max(0, remainder)
    };
}

function getQuoteOperationMeta(type) {
    return QUOTE_OPERATION_TYPES[type] || QUOTE_OPERATION_TYPES.lazer;
}

function isKgPricedOperation(type) {
    return getQuoteOperationMeta(type).pricing === 'kg';
}

function calculateQuoteAmounts({
    islemTipi = 'lazer',
    minutes = 0,
    rate = 0,
    kgAmount = 0,
    kgPrice = 0,
    materialCostPerUnit = 0,
    stokQty = 0,
    materialAmount = null,
    machineLines = [],
    quoteItems = [],
    agreedTotal = null,
    discountPercent = 0,
    taxRate = 0
} = {}) {
    if (getQuoteOperationMeta(islemTipi).pricing === 'items') {
        const { agreed, ...amounts } = calculateItemAmounts(quoteItems.map(calculateQuoteItem), { discountPercent, taxRate, agreedTotal });
        return amounts;
    }
    let rawOperationCost = 0;
    let rawMaterialCost = 0;

    // Material is billed by weight (KG × KG price) when given; otherwise by whole plates.
    const plateMaterialCost = Number.isFinite(Number(materialAmount)) && materialAmount !== null ? Number(materialAmount) : materialCostPerUnit * stokQty;
    if (islemTipi === 'lazer') {
        rawOperationCost = minutes * rate;
        rawMaterialCost = plateMaterialCost;
    } else if (isKgPricedOperation(islemTipi) && islemTipi !== 'hammadde') {
        rawOperationCost = kgAmount * kgPrice;
        rawMaterialCost = plateMaterialCost;
    } else if (islemTipi === 'hammadde') {
        rawMaterialCost = kgAmount * kgPrice;
    } else if (getQuoteOperationMeta(islemTipi).pricing === 'lines') {
        rawOperationCost = machineLines.reduce((sum, line) => sum + calculateMachineLine(line).amount, 0);
    }

    const operationCost = roundMoney(rawOperationCost);
    const materialCost = roundMoney(rawMaterialCost);
    const subTotalBeforeDiscount = roundMoney(rawOperationCost + rawMaterialCost);
    const discountAmount = roundMoney(subTotalBeforeDiscount * (discountPercent / 100));
    const subTotal = roundMoney(subTotalBeforeDiscount - discountAmount);
    const tax = roundMoney(subTotal * (taxRate / 100));
    const total = roundMoney(subTotal + tax);

    return {
        operationCost,
        materialCost,
        subTotalBeforeDiscount,
        discountAmount,
        subTotal,
        tax,
        total
    };
}

function parsePercent(value, fallback = 0) {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function getProfitabilitySettings() {
    const settings = db?.ayarlar?.karlilik || defaultDB.ayarlar.karlilik;
    return {
        makineDakikaMaliyeti: Math.max(0, roundMoney(settings.makineDakikaMaliyeti)),
        iscilikSaatMaliyeti: Math.max(0, roundMoney(settings.iscilikSaatMaliyeti)),
        malzemeKarOrani: Math.min(1000, Math.max(0, roundMoney(settings.malzemeKarOrani)))
    };
}

function getOrderNetRevenue(order) {
    const subTotal = Number(order?.subTotal);
    if (Number.isFinite(subTotal)) return Math.max(0, roundMoney(subTotal));
    return Math.max(0, roundMoney((Number(order?.total) || 0) - (Number(order?.tax) || 0)));
}

function calculateMaterialCostForOrder(order) {
    if (!order?.stokId || String(order.stokId) === '0') return 0;
    const stok = getDBArray('stoklar').find(item => String(item.id) === String(order.stokId));
    if (!stok || stok.sahibiTipi === 'musteri') return 0;

    const price = Math.max(0, Number(stok.maliyet) || 0);
    if(order.islemTipi === 'hammadde') return roundMoney(price * Math.max(0,Number(order.kgAmount)||0));
    const usedKg=Number(order.stokDusulenKg)>0 ? Number(order.stokDusulenKg) : getStockPlateWeight(stok)*Math.max(0,Number(order.stokQty)||0);
    return roundMoney(price*usedKg);
}

function getOrderCostInputs(order) {
    const settings = getProfitabilitySettings();
    const hasValue = key => order?.[key] !== undefined && order?.[key] !== null && order?.[key] !== '';
    const fromItems = getQuoteItems(order).length ? getQuoteItemsCostInputs(order) : null;
    return {
        costMaterial: hasValue('costMaterial') ? order.costMaterial : (fromItems ? fromItems.costMaterial : calculateMaterialCostForOrder(order)),
        costMachineMinutes: hasValue('costMachineMinutes') ? order.costMachineMinutes : (fromItems ? fromItems.costMachineMinutes : (order?.islemTipi === 'lazer' ? order.minutes : 0)),
        costMachineRate: hasValue('costMachineRate') ? order.costMachineRate : settings.makineDakikaMaliyeti,
        costLaborHours: hasValue('costLaborHours') ? order.costLaborHours : (fromItems?.costLaborHours || 0),
        costLaborRate: hasValue('costLaborRate') ? order.costLaborRate : (fromItems?.costLaborRate ?? settings.iscilikSaatMaliyeti),
        costExternal: hasValue('costExternal') ? order.costExternal : 0,
        costShipping: hasValue('costShipping') ? order.costShipping : 0,
        costOther: hasValue('costOther') ? order.costOther : (fromItems?.costOther || 0),
        costScrapRecovery: hasValue('costScrapRecovery') ? order.costScrapRecovery : 0
    };
}

function calculateOrderProfitability(order, overrides = {}) {
    const inputs = { ...getOrderCostInputs(order), ...overrides };
    Object.keys(inputs).forEach(key => {
        inputs[key] = Math.max(0, roundMoney(inputs[key]));
    });

    const profitNetRevenue = getOrderNetRevenue(order);
    const costMachine = roundMoney(inputs.costMachineMinutes * inputs.costMachineRate);
    const costLabor = roundMoney(inputs.costLaborHours * inputs.costLaborRate);
    const grossCost = roundMoney(
        inputs.costMaterial + costMachine + costLabor +
        inputs.costExternal + inputs.costShipping + inputs.costOther
    );
    const costTotal = Math.max(0, roundMoney(grossCost - inputs.costScrapRecovery));
    const grossProfit = roundMoney(profitNetRevenue - costTotal);
    const profitMargin = profitNetRevenue > 0
        ? roundMoney((grossProfit / profitNetRevenue) * 100)
        : 0;

    return {
        profitNetRevenue,
        ...inputs,
        costMachine,
        costLabor,
        costTotal,
        grossProfit,
        profitMargin
    };
}

function applyOrderProfitability(order, overrides = {}, status = '') {
    if (!order) return null;
    const result = calculateOrderProfitability(order, overrides);
    Object.assign(order, result);
    order.costStatus = status || order.costStatus || 'Tahmini';
    if (!order.costInitializedAt) order.costInitializedAt = formatTRDateTime();
    return result;
}

function getOrderProfitability(order) {
    return calculateOrderProfitability(order);
}

function getProfitabilityStatus(order) {
    return ['Kesin', 'Tahmini', 'Eksik'].includes(order?.costStatus) ? order.costStatus : 'Eksik';
}

function getProfitabilityStatusBadge(order) {
    const status = getProfitabilityStatus(order);
    const badgeClass = status === 'Kesin' ? 'success' : (status === 'Tahmini' ? 'warning' : 'error');
    return `<span class="badge ${badgeClass}">${escapeHTML(status)}</span>`;
}

// Quote and work-order lines rebuilt from their saved pricing; falls back to one line when they do not add up.
function getWorkLineItems(record, fallbackDescription = '', database = db) {
    const meta = getQuoteOperationMeta(record.islemTipi);
    const stock = record.stokId && String(record.stokId) !== '0' ? (database?.stoklar || []).find(item => String(item.id) === String(record.stokId)) : null;
    const customerMaterial = record.islemTipi !== 'hammadde' && (!stock || stock.sahibiTipi === 'musteri');
    const description = printableText(record.description);
    const operationCost = roundMoney(record.operationCost || 0), materialCost = roundMoney(record.materialCost || 0);
    const items = [];
    const machineLines = getMachineLines(record);
    const quoteItems = getQuoteItems(record);
    if (quoteItems.length) {
        // Free lines print as they were written; stock codes, costs and margins stay internal.
        items.push(...quoteItems.map(line => ({ title: line.name || meta.label, description: line.note, chips: [], quantity: line.unit === 'sabit' ? null : line.quantity, unit: line.unit === 'sabit' ? '' : line.unit, unitPrice: line.unit === 'sabit' ? null : line.unitPrice, amount: line.amount })));
    } else if (machineLines.length) {
        // Each machine is its own line; costs and margins stay internal.
        items.push(...machineLines.map(line => ({ title: line.name || meta.label, description: '', chips: [], quantity: line.quantity, unit: 'adet', unitPrice: line.unitPrice, amount: line.amount })));
    } else if (record.islemTipi === 'hammadde') {
        if (materialCost > 0) items.push({ title: 'Hammadde Satışı', description, chips: [printableText(stock?.cinsi), ...getLinePrintChips(stock)].filter(Boolean), quantity: record.kgAmount, unit: 'KG', unitPrice: record.kgPrice, amount: materialCost });
    } else if (operationCost > 0) {
        const byMinute = record.islemTipi === 'lazer';
        items.push({
            title: meta.label, description,
            chips: customerMaterial ? [stock ? ['Müşteri malzemesi', ...getLinePrintChips(stock)].join(' · ') : 'Malzeme müşteriden'] : [],
            quantity: byMinute ? record.minutes : record.kgAmount, unit: byMinute ? 'dk' : 'KG',
            unitPrice: byMinute ? record.rate : record.kgPrice, amount: operationCost
        });
    }
    if (!quoteItems.length && record.islemTipi !== 'hammadde' && materialCost > 0) {
        const quantity = Number(record.stokQty) || 0;
        const kgPrice = Number(record.materialKgPrice);
        const billedKg = Number(record.materialKg);
        if (kgPrice > 0 && billedKg > 0) {
            // Weight-priced material: quantity is the billed KG, the plate count is only context.
            items.push({ title: 'Sac Malzeme', description: 'İşletme stoğundan temin edilir', chips: getLinePrintChips(stock), quantity: billedKg, unit: 'KG', unitPrice: kgPrice, amount: materialCost });
        } else {
            const weightChips = kgPrice > 0 ? [`${formatPrintQuantity(roundMoney(materialCost / kgPrice))} KG`, `${formatCurrency(kgPrice)}/KG`] : [];
            items.push({ title: 'Sac Malzeme', description: 'İşletme stoğundan temin edilir', chips: [...getLinePrintChips(stock), ...weightChips], quantity: quantity || null, unit: 'plaka', unitPrice: quantity ? roundMoney(materialCost / quantity) : null, amount: materialCost });
        }
    }
    const gross = roundMoney(record.subTotalBeforeDiscount ?? (Number(record.subTotal || 0) + Number(record.discountAmount || 0)));
    const sum = roundMoney(items.reduce((total, item) => total + item.amount, 0));
    if (!items.length || (gross > 0 && Math.abs(sum - gross) > 0.01)) {
        return [{ title: description || fallbackDescription || meta.label, description: description && fallbackDescription && description !== fallbackDescription ? fallbackDescription : '', chips: [], quantity: null, unit: '', unitPrice: null, amount: gross || sum }];
    }
    return items;
}

function getFilteredOrdersForReport() {
    const search = normalizeSearchText(document.getElementById('orders-search')?.value || '');
    let rows = getOrderListRows();
    if (search) {
        rows = rows.filter(item => [item.orderNo, item.customerName, item.description, item.durum, getOrderStatusLabel(item.durum), item.quoteNo]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    return filterByReportDate('orders', filterOrdersByStage(rows));
}

function getFilteredProfitabilityOrders() {
    const search = normalizeSearchText(document.getElementById('profitability-search')?.value || '');
    const scope = document.getElementById('profitability-status-filter')?.value || 'delivered';
    let rows = filterByReportDate('profitability', getDBArray('isEmirleri'))
        .filter(order => order.durum !== 'İptal');

    if (search) {
        rows = rows.filter(order =>
            normalizeSearchText(order.orderNo).includes(search) ||
            normalizeSearchText(order.customerName).includes(search) ||
            normalizeSearchText(order.description).includes(search)
        );
    }

    if (scope === 'delivered') rows = rows.filter(order => order.durum === 'Teslim Edildi');
    if (scope === 'incomplete') rows = rows.filter(order => getProfitabilityStatus(order) !== 'Kesin');
    if (scope === 'loss') rows = rows.filter(order => getOrderProfitability(order).grossProfit < 0);
    return rows;
}

function getFilteredQuotesForReport() {
    const search = normalizeSearchText(document.getElementById('quotes-search')?.value || '');
    let rows = getDBArray('teklifler');
    if (search) {
        rows = rows.filter(item => [item.teklifNo, item.customerName, item.description, item.durum]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    return filterByReportDate('quotes', rows);
}

function setQuoteSectionExpanded(section, expanded) {
    if (!section) return;
    section.classList.toggle('is-collapsed', !expanded);
    const button = section.querySelector('.quote-section-toggle');
    if (button) {
        button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        button.setAttribute('aria-label', expanded ? 'Bölümü daralt' : 'Bölümü aç');
    }
}

window.toggleQuoteSection = function(button) {
    const section = button?.closest('.quote-form-section');
    if (!section) return;
    setQuoteSectionExpanded(section, section.classList.contains('is-collapsed'));
};

function enhanceQuoteSections() {
    document.querySelectorAll('.quote-form-section').forEach((section, index) => {
        if (section.dataset.sectionEnhanced === 'true') return;
        section.dataset.sectionEnhanced = 'true';
        section.classList.add('is-collapsible');
        const heading = section.querySelector('.quote-section-heading');
        if (heading) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'quote-section-toggle';
            button.setAttribute('onclick', 'toggleQuoteSection(this)');
            button.innerHTML = '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';
            heading.appendChild(button);
        }
        // The customer and the lines are the quote itself; only the delivery terms start folded.
        setQuoteSectionExpanded(section, index <= 1);
    });
}

const ORDER_STATUS_TRANSITIONS = {
    'Beklemede': ['Hazır', 'Teslim Edildi', 'İptal'],
    'Üretimde': ['Hazır', 'Teslim Edildi', 'İptal'],
    // A finished job can go back to the machine, for example when a piece turns out to be missing.
    'Hazır': ['Beklemede', 'Teslim Edildi', 'İptal'],
    'Teslim Edildi': ['İptal'],
    'İptal': []
};

window.updateQuoteMaterials = function(retainStockId = null) {
    const customerId = document.getElementById('quote-customer').value;
    const islemTipi = document.getElementById('quote-type')?.value || 'lazer';
    const stockField = islemTipi === 'hammadde' ? 'kg' : 'miktar';
    const stockUnit = stockField === 'kg' ? 'KG' : 'adet/plaka';
    const selectMaterial = document.getElementById('quote-material');
    if (!selectMaterial) return;
    const previousValue = selectMaterial.value;
    const savedQuote = getDBArray('teklifler').find(q => q.id === activeQuoteId);
    const retainedId = retainStockId ?? savedQuote?.stokId;
    const reservationOrderId = getQuoteReservationOrderId();
    const visible = stock => !stock.isPasif && !stock.cutVoided &&
        (getAvailableStockQuantity(stock, stockField, reservationOrderId) > 0 || String(stock.id) === String(retainedId));

    selectMaterial.innerHTML = '';
    const defaultOption = document.createElement('option');
    defaultOption.value = '0';
    defaultOption.textContent = 'Malzeme Müşteriden (Sıfır Maliyet)';
    selectMaterial.appendChild(defaultOption);
    
    // Add our materials
    db.stoklar.filter(s => visible(s) && (s.sahibiTipi === 'biz' || !s.sahibiTipi)).forEach(stok => {
        const option = document.createElement('option');
        option.value = stok.id;
        const available = getAvailableStockQuantity(stok, stockField);
        option.textContent = `[${stok.originCutId ? 'KALAN PARÇA' : 'BİZ'}] ${getStockDisplayCode(stok)} ${plainText(stok.cinsi)} (${plainText(stok.mm)}mm · ${plainText(stok.ebat || '')}) - Boşta: ${available} ${stockUnit} - Maliyet ${formatCurrency(stok.maliyet)}/KG`;
        selectMaterial.appendChild(option);
    });

    // Add this customer's materials
    if (customerId) {
        db.stoklar.filter(s => visible(s) && s.sahibiTipi === 'musteri' && s.cariId == customerId).forEach(stok => {
            const option = document.createElement('option');
            option.value = stok.id;
            const available = getAvailableStockQuantity(stok, stockField);
            option.textContent = `[EMANET${stok.originCutId ? ' PARÇA' : ''}] ${getStockDisplayCode(stok)} ${plainText(stok.cinsi)} (${plainText(stok.mm)}mm · ${plainText(stok.ebat || '')}) - Boşta: ${available} ${stockUnit}`;
            selectMaterial.appendChild(option);
        });
    }

    if (Array.from(selectMaterial.options).some(option => option.value === previousValue)) {
        selectMaterial.value = previousValue;
    }
};

let activeQuoteId = null;

let activeQuoteFingerprint = '';

function getQuoteFingerprint(quoteData) {
    // Older quotes have no saved terms; the form shows the current defaults for them, so compare against those.
    const termDefaults = getDocumentSettings();
    return JSON.stringify([
        quoteData.islemTipi,
        String(quoteData.customerId || ''),
        quoteData.description || '',
        Number(quoteData.minutes || 0),
        Number(quoteData.rate || 0),
        Number(quoteData.kgAmount || 0),
        Number(quoteData.kgPrice || 0),
        String(quoteData.stokId || '0'),
        Number(quoteData.stokQty || 0),
        Number(quoteData.discountPercent || 0),
        Number(quoteData.taxRate ?? 20),
        Number(quoteData.total || 0),
        plainText(quoteData.teslimSuresi ?? termDefaults.teslimSuresi).slice(0, 80),
        plainText(quoteData.odemeSekli ?? termDefaults.odemeSekli).slice(0, 80),
        Number(quoteData.gecerlilikGun ?? termDefaults.teklifGecerlilikGun),
        String(quoteData.ozelKosullar || ''),
        // Machine lines exist only on machine quotes.
        ...(getMachineLines(quoteData).length ? [getMachineLines(quoteData).map(line =>
            [line.name, line.quantity, line.mode, line.unitPrice, line.partsCost, line.laborHours, line.laborRate, line.marginPercent])] : []),
        ...(getQuoteItems(quoteData).length ? [getQuoteItems(quoteData).map(line =>
            [line.name, line.note, line.quantity, line.unit, line.mode, line.unitPrice, line.partsCost, line.laborHours, line.laborRate, line.marginPercent, String(line.stokId || ''), line.stockQuantity || 0, ...(line.remnants ? [JSON.stringify(line.remnants)] : []), ...(line.parts ? [JSON.stringify(line.parts)] : []), ...(line.reports ? [JSON.stringify(line.reports)] : [])]), Number(quoteData.agreedTotal || 0)] : [])
    ]);
}

// The fingerprint predates material KG pricing; it is compared only where the saved quote has it, so older quotes still match.
function hasSameMaterialPricing(savedQuote, quoteData) {
    return ['materialKg', 'materialKgPrice'].every(field => savedQuote?.[field] === null || savedQuote?.[field] === undefined
        || roundMoney(savedQuote[field]) === roundMoney(quoteData?.[field]));
}

function findMatchingPendingQuote(fingerprint, quoteData = null) {
    return [...getDBArray('teklifler')].reverse().find(quote =>
        !quote.orderId &&
        quote.durum !== 'Onaylandı' &&
        quote.durum !== 'Reddedildi' &&
        getQuoteFingerprint(quote) === fingerprint &&
        (!quoteData || hasSameMaterialPricing(quote, quoteData))
    ) || null;
}

function createQuoteRecord(quoteData) {
    return {
        id: createRecordId(),
        teklifNo: generateSerialNo('teklif'),
        tarih: formatTRDate(),
        durum: 'Beklemede',
        ...quoteData
    };
}

function convertQuoteToOrder(quote) {
    if (!quote) return null;
    if (quote.orderId) {
        alert('Bu teklif daha önce iş emrine dönüştürülmüş. Aynı iş tekrar yapılacaksa teklif detayındaki “Aynısından Yeni Teklif” düğmesini kullanın.');
        return null;
    }
    if (quote.durum === 'Reddedildi') {
        alert('Reddedilen teklif iş emrine çevrilemez. Müşteri kabul ettiyse önce teklif detayından “Yeniden Aç” düğmesine basın.');
        return null;
    }

    if (String(quote.customerId) !== 'internal' && getDBArray('cariler').find(cari => String(cari.id) === String(quote.customerId))?.isPasif) {
        alert('Bu cari pasif durumda. İş emri açmak için önce Cariler bölümünden cariyi aktif yapın.');
        return null;
    }

    const stockLines = getQuoteItemsStockParts(getQuoteItems(quote));
    const stockLinesError = getStockPartsError(stockLines);
    if (stockLinesError) {
        alert(`İş emri oluşturulamadı: ${stockLinesError}`);
        return null;
    }

    const stockUsage = stockLines.length ? null : getOrderStockUsage({ ...quote, durum: 'Beklemede' });
    if (stockUsage) {
        const stock = getDBArray('stoklar').find(item => String(item.id) === String(quote.stokId));
        if (!stock) {
            alert('Teklifte seçilen stok kaydı bulunamadı. İş emri oluşturulmadı.');
            return null;
        }
        try { validateStockUsage(stock,stockUsage.field,stockUsage.quantity); } catch(error){alert(error.message);return null;}
        const available = getAvailableStockQuantity(stock, stockUsage.field);
        if (stockUsage.quantity > available) {
            const physical = Number(stock[stockUsage.field]) || 0;
            const reserved = getReservedStockQuantity(stock.id, stockUsage.field);
            alert(`İş emri oluşturulamadı: ${stock.cinsi || 'Malzeme'} için ${stockUsage.quantity} ${stockUsage.unit} gerekiyor. Stokta ${physical}, ayrılan ${reserved}, boşta ${available} ${stockUsage.unit}.`);
            return null;
        }
    }

    const orderNo = generateSerialNo('isEmri');
    const order = {
        ...quote,
        ...(Array.isArray(quote.quoteItems) ? { quoteItems: getQuoteItems(quote), stockLines } : {}),
        id: createRecordId(),
        orderNo,
        tarih: formatTRDate(),
        quoteId: quote.id,
        durum: 'Beklemede',
        stokRezerveMiktar: stockUsage?.quantity || 0,
        stokRezerveAlan: stockUsage?.field || '',
        stokRezervasyonTarihi: stockUsage || stockLines.length ? formatTRDateTime() : '',
        // "5 iş günü" on the quote becomes a date the shop can follow; it can be changed under İş Takibi.
        terminTarihi: getDueDateFromTerm(quote.teslimSuresi),
        statusHistory: [{ status: 'Beklemede', date: formatTRDateTime() }]
    };
    ['teklifNo', 'revizyonlar', 'ilkTarih', 'hatirlatmaTarihi'].forEach(field => delete order[field]);
    applyOrderProfitability(order, {}, 'Tahmini');
    db.isEmirleri.push(order);

    quote.durum = 'Onaylandı';
    quote.orderId = order.id;
    quote.orderNo = orderNo;
    quote.onayTarihi = formatTRDateTime();
    return order;
}

window.saveQuote = function() {
    const quoteData = getQuoteData();
    if (!quoteData) return;
    let saved;
    resolveQuoteForSave(quoteData, (quote, how, undo, remember) => {
        remember(quote);
        saved = quote;
        updateQuoteFormHeading();
        storeCypnestReports(quote);
        if (how === 'same') return alert(`Bu teklif zaten kaydedildi: ${getQuoteDisplayNo(quote)}`);
        addQuoteSaveAudit(quote, how);
        saveDB();
        alert(how === 'revised' ? `Teklif güncellendi ve kaydedildi: ${getQuoteDisplayNo(quote)}` : `Teklif kaydedildi: ${quote.teklifNo}`);
    });
    return saved;
}

// Giving a price is not a job yet: the green button asks before it opens a work order.
window.confirmQuoteApproval = function() {
    const quoteData = getQuoteData();
    if (!quoteData) return;
    if (String(quoteData.customerId) === 'internal') return approveQuoteAsOrder();
    confirmAction(`${quoteData.customerName} · ${formatCurrency(quoteData.total)}\n\nMüşteri bu fiyatı onayladı mı? Sadece fiyat verdiyseniz teklif olarak kaydedin; cevabı İş Emirleri listesinde beklenir.`,
        () => approveQuoteAsOrder(), { title: 'Müşteri Onayladı mı?', confirmLabel: 'Evet, İş Emri Aç', alternateLabel: 'Hayır, Sadece Fiyat Verdim', danger: false, onAlternate: () => saveQuote() });
};

window.approveQuoteAsOrder = function() {
    const quoteData = getQuoteData();
    if (!quoteData) return;
    resolveQuoteForSave(quoteData, (quote, how, undo, remember) => {
        addQuoteSaveAudit(quote, how, 'otomatik kayıt');
        const order = convertQuoteToOrder(quote);
        // If the work order cannot be opened (stock, customer...), the automatic save is taken back as well,
        // so a failed approval leaves neither an orphan quote nor an unwanted revision behind.
        if (!order) return undo();
        remember(quote);
        updateQuoteFormHeading();
        storeCypnestReports(quote);
        addAuditLog('Onaylandı', 'Teklif', quote.id, `${getQuoteDisplayNo(quote)} -> ${order.orderNo}`);
        addAuditLog('Oluşturuldu', 'İş Emri', order.id, `${order.orderNo} / ${quote.teklifNo}`);
        saveDB();
        alert(`Teklif otomatik kaydedildi: ${getQuoteDisplayNo(quote)}\nİş Emri Oluşturuldu: ${order.orderNo}${order.terminTarihi ? `\nTeslim tarihi: ${order.terminTarihi}` : ''}`);
    });
}

window.approveSavedQuoteAsOrder = function(id) {
    const quote = getDBArray('teklifler').find(q => q.id === id);
    if (!quote) return alert('Teklif bulunamadı.');
    const order = convertQuoteToOrder(quote);
    if (!order) return;

    activeQuoteId = quote.id;
    activeQuoteFingerprint = getQuoteFingerprint(quote);
    addAuditLog('Onaylandı', 'Teklif', quote.id, `${quote.teklifNo} -> ${order.orderNo}`);
    addAuditLog('Oluşturuldu', 'İş Emri', order.id, `${order.orderNo} / ${quote.teklifNo}`);
    saveDB();
    closeModal('modal-quote-detail');
    alert(`İş emri oluşturuldu: ${order.orderNo}${order.terminTarihi ? `\nTeslim tarihi: ${order.terminTarihi}` : ''}`);
};

window.setQuoteStatus = function(id, status) {
    const quote = getDBArray('teklifler').find(q => q.id === id);
    if (!quote) return;
    if (!['Revize Edildi', 'Reddedildi'].includes(status)) return;
    if (quote.orderId) return alert(`Bu teklif ${quote.orderNo || 'bir iş emrine'} dönüştürüldü. Durumunu değiştirmek yerine iş emrini yönetin.`);
    quote.durum = status;
    quote.durumTarihi = formatTRDateTime();
    saveDB();
    closeModal('modal-quote-detail');
};

// Material prices are remembered per material grade and thickness, not per stock card:
// every purchase opens a new card, but the customer is quoted for the same sheet.
function getMaterialPriceKey(stock) {
    const name = normalizeLookupText(stock?.cinsi);
    const thickness = thicknessCodeKey(stock?.mm);
    return name && thickness ? `${name}|${thickness}` : '';
}

// Suggested KG sale price: the customer's latest quoted price for this material, else cost plus the default margin.
function getMaterialPriceSuggestion(customerId, stock, excludeQuoteId = null) {
    if (!stock || stock.sahibiTipi === 'musteri') return null;
    const cost = getStockCostPerKg(stock);
    if (String(customerId) === 'internal') return { price: cost, cost, source: 'cost' };
    const key = getMaterialPriceKey(stock);
    const quotedPrice = quote => quote.materialKey === key && Number(quote.materialKgPrice) > 0 ? Number(quote.materialKgPrice)
        : getQuoteItems(quote).find(item => item.materialKey === key && item.unit === 'KG' && item.unitPrice > 0)?.unitPrice;
    const previous = customerId && key ? [...getDBArray('teklifler')].reverse().find(quote =>
        String(quote.customerId) === String(customerId) && String(quote.id) !== String(excludeQuoteId) && quotedPrice(quote) > 0) : null;
    if (previous) return { price: roundMoney(quotedPrice(previous)), cost, source: 'last', teklifNo: previous.teklifNo || '', tarih: previous.tarih || '' };
    const margin = getProfitabilitySettings().malzemeKarOrani;
    return { price: roundMoney(cost * (1 + margin / 100)), cost, source: 'margin', margin };
}

function getQuoteMaterialPriceInput(type) {
    return document.getElementById(type === 'hammadde' ? 'quote-kg-price' : 'quote-material-price');
}

// KG sale price used for our own sheet in lazer/plasma/bending quotes; hammadde uses its own KG price field.
function getQuoteMaterialKgPrice(type, stock, customerId) {
    if (!stock || stock.sahibiTipi === 'musteri' || type === 'hammadde') return null;
    const raw = document.getElementById('quote-material-price')?.value;
    if (raw !== undefined && raw !== null && plainText(raw) !== '') return Number(raw);
    return getMaterialPriceSuggestion(customerId, stock, activeQuoteId)?.price ?? getStockCostPerKg(stock);
}

// Material weight typed by the user (usually the parts' weight); null means bill the whole plates.
function getQuoteManualMaterialKg(type, stock) {
    if (!stock || stock.sahibiTipi === 'musteri' || type === 'hammadde') return null;
    const input = document.getElementById('quote-material-kg');
    return input?.dataset.manual === 'true' && plainText(input.value) !== '' ? Number(input.value) : null;
}

function getQuoteFullPlateKg(stock) {
    const plates = Math.max(0, Number(document.getElementById('quote-material-qty')?.value) || 0);
    return roundMoney(getStockPlateWeight(stock) * plates);
}

function getQuoteMaterialKg(type, stock) {
    if (!stock || stock.sahibiTipi === 'musteri' || type === 'hammadde') return null;
    return getQuoteManualMaterialKg(type, stock) ?? getQuoteFullPlateKg(stock);
}

window.syncQuoteMaterialKg = function() {
    const type = document.getElementById('quote-type')?.value || 'lazer';
    const stock = getQuoteFormStock();
    const input = document.getElementById('quote-material-kg');
    if (!input || input.dataset.manual === 'true') return;
    input.value = stock && stock.sahibiTipi !== 'musteri' && type !== 'hammadde' ? getQuoteFullPlateKg(stock) : '';
};

window.markQuoteMaterialKgManual = function() {
    const input = document.getElementById('quote-material-kg');
    if (input) input.dataset.manual = plainText(input.value) === '' ? 'false' : 'true';
    if (input?.dataset.manual === 'false') syncQuoteMaterialKg();
    markQuoteMaterialPriceManual(false);
};

function renderQuoteMaterialPriceHint(type, stock, suggestion) {
    const hint = document.getElementById(type === 'hammadde' ? 'quote-kg-price-hint' : 'quote-material-price-hint');
    const other = document.getElementById(type === 'hammadde' ? 'quote-material-price-hint' : 'quote-kg-price-hint');
    if (other) other.hidden = true;
    if (!hint) return;
    if (!suggestion) { hint.hidden = true; hint.textContent = ''; hint.classList.remove('is-warning'); return; }
    const price = Number(getQuoteMaterialPriceInput(type)?.value);
    const parts = [`Maliyet ${formatCurrency(suggestion.cost)}/KG`];
    const belowCost = Number.isFinite(price) && price < suggestion.cost;
    if (Number.isFinite(price) && suggestion.cost > 0) {
        const marginPercent = roundMoney(((price - suggestion.cost) / suggestion.cost) * 100);
        parts.push(`${belowCost ? 'Zarar' : 'Kâr'} %${Math.abs(marginPercent).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} (${formatCurrency(Math.abs(price - suggestion.cost))}/KG)`);
    }
    const customerName = document.getElementById('quote-customer')?.selectedOptions?.[0]?.textContent || 'Bu müşteri';
    parts.push(suggestion.source === 'last'
        ? `Öneri: ${plainText(customerName).replace(/\s*\(.*\)$/, '')} için son fiyat ${formatCurrency(suggestion.price)}/KG${suggestion.teklifNo ? ` (${suggestion.teklifNo}${suggestion.tarih ? `, ${suggestion.tarih}` : ''})` : ''}`
        : suggestion.source === 'cost' ? 'Firma içi iş: maliyet fiyatı' : `Öneri: maliyet + %${suggestion.margin.toLocaleString('tr-TR')} = ${formatCurrency(suggestion.price)}/KG`);
    if (belowCost) parts.push('Fiyat maliyetin altında');
    const billedKg = getQuoteMaterialKg(type, stock);
    if (billedKg !== null && Number.isFinite(billedKg) && Number.isFinite(price)) {
        const plates = Math.max(0, Number(document.getElementById('quote-material-qty')?.value) || 0);
        const fullKg = getQuoteFullPlateKg(stock);
        parts.push(`Malzeme bedeli: ${formatPrintQuantity(billedKg)} KG × ${formatCurrency(price)}`);
        parts.push(getQuoteManualMaterialKg(type, stock) === null ? 'Tam plaka ağırlığı faturalanıyor; parça ağırlığını KG alanına yazabilirsiniz' : `${formatPrintQuantity(plates)} plaka = ${formatPrintQuantity(fullKg)} KG`);
    }
    hint.textContent = parts.join(' · ');
    hint.classList.toggle('is-warning', belowCost);
    hint.hidden = false;
}

window.updateQuoteMaterialPrice = function(reset = false) {
    const type = document.getElementById('quote-type')?.value || 'lazer';
    const stock = getQuoteFormStock();
    const ownStock = !!stock && stock.sahibiTipi !== 'musteri';
    const group = document.getElementById('quote-material-price-group');
    if (group) group.hidden = !ownStock || type === 'hammadde';
    const input = getQuoteMaterialPriceInput(type);
    const suggestion = ownStock ? getMaterialPriceSuggestion(document.getElementById('quote-customer')?.value || '', stock, activeQuoteId) : null;
    if (input && suggestion && (reset || input.dataset.manual !== 'true' || !plainText(input.value))) {
        input.value = suggestion.price;
        input.dataset.manual = 'false';
    }
    const kgInput = document.getElementById('quote-material-kg');
    if (kgInput && reset) kgInput.dataset.manual = 'false';
    syncQuoteMaterialKg();
    renderQuoteMaterialPriceHint(type, stock, suggestion);
};

window.markQuoteMaterialPriceManual = function(markPrice = true) {
    const type = document.getElementById('quote-type')?.value || 'lazer';
    const input = getQuoteMaterialPriceInput(type);
    if (input && markPrice !== false) input.dataset.manual = 'true';
    const stock = getQuoteFormStock();
    renderQuoteMaterialPriceHint(type, stock, stock && stock.sahibiTipi !== 'musteri' ? getMaterialPriceSuggestion(document.getElementById('quote-customer')?.value || '', stock, activeQuoteId) : null);
    calculateQuote();
};

// Fill empty quote term fields from settings; a value the user typed is never overwritten.
function applyQuoteTermDefaults(force = false) {
    const defaults = getDocumentSettings();
    [['quote-teslim-suresi', defaults.teslimSuresi], ['quote-odeme-sekli', defaults.odemeSekli], ['quote-gecerlilik-gun', defaults.teklifGecerlilikGun]]
        .forEach(([id, value]) => { const el = document.getElementById(id); if (el && (force || !plainText(el.value))) el.value = value ?? ''; });
}

// Per-quote terms as entered on the form; a missing field falls back to the document settings.
function readQuoteTermFields() {
    const defaults = getDocumentSettings();
    const value = id => document.getElementById(id)?.value;
    const days = value('quote-gecerlilik-gun');
    return {
        teslimSuresi: plainText(value('quote-teslim-suresi') ?? defaults.teslimSuresi).slice(0, 80),
        odemeSekli: plainText(value('quote-odeme-sekli') ?? defaults.odemeSekli).slice(0, 80),
        gecerlilikGun: days === undefined || days === null || plainText(days) === '' ? defaults.teklifGecerlilikGun : Number(days),
        ozelKosullar: String(value('quote-ozel-kosullar') ?? '').split(/\r?\n/).map(plainText).filter(Boolean)
    };
}

// Customer, discount, VAT and term checks shared by every quote form. Returns null after telling the user what is wrong.
function checkQuoteCommonFields({ customerId, discountPercent, taxRate, gecerlilikGun, ozelKosullar }) {
    const reject = message => { alert(message); return null; };
    if (!customerId) return reject('Lütfen müşteri seçin!');
    const cari = customerId === 'internal' ? null : db.cariler.find(c => c.id == customerId);
    if (customerId !== 'internal' && !cari) return reject('Seçilen cari bulunamadı. Cari listesini yenileyip tekrar deneyin.');
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) return reject('İndirim oranı %0 ile %100 arasında olmalıdır.');
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) return reject('KDV oranı %0 ile %100 arasında olmalıdır.');
    if (!Number.isSafeInteger(gecerlilikGun) || gecerlilikGun < 1 || gecerlilikGun > 365) return reject('Teklif geçerlilik süresi 1 ile 365 gün arasında olmalıdır.');
    if (ozelKosullar.length > 8 || ozelKosullar.some(item => item.length > 220)) return reject('Teklife özel en fazla 8 koşul girin; her koşul en fazla 220 karakter olabilir.');
    return { cari, customerName: customerId === 'internal' ? 'Kendi İşletmem (Firma İçi Üretim)' : cari.adi };
}

function getQuoteData() {
    const islemTipi = document.getElementById('quote-type') ? document.getElementById('quote-type').value : 'lazer';
    const operationMeta = getQuoteOperationMeta(islemTipi);
    if (operationMeta.pricing === 'items') return getItemsQuoteData();
    const byMachineLines = operationMeta.pricing === 'lines';
    const customerId = document.getElementById('quote-customer').value;
    const description = plainText(document.getElementById('quote-description').value);
    const readNumber = (id, fallback = 0) => {
        const raw = document.getElementById(id)?.value;
        if (raw === undefined || raw === null || plainText(raw) === '') return fallback;
        return Number(raw);
    };
    // Hidden fields of other operation types must not leak into a machine quote.
    const minutes = byMachineLines ? 0 : readNumber('quote-minutes');
    const rate = byMachineLines ? 0 : readNumber('quote-rate');
    const kgAmount = byMachineLines ? 0 : readNumber('quote-kg-amount');
    const kgPrice = byMachineLines ? 0 : readNumber('quote-kg-price');

    const materialSelect = document.getElementById('quote-material');
    const stokId = materialSelect && !operationMeta.materialHidden ? materialSelect.value : "0";
    const stokQty = operationMeta.materialHidden ? 0 : readNumber('quote-material-qty');
    const discountPercent = readNumber('quote-discount');
    const taxRate = readNumber('quote-tax-rate', 20);
    const { teslimSuresi, odemeSekli, gecerlilikGun, ozelKosullar } = readQuoteTermFields();

    if (!customerId) {
        alert("Lütfen müşteri seçin!");
        return null;
    }

    const cari = customerId === 'internal' ? null : db.cariler.find(c => c.id == customerId);
    if (customerId !== 'internal' && !cari) {
        alert('Seçilen cari bulunamadı. Cari listesini yenileyip tekrar deneyin.');
        return null;
    }

    const numericValues = [minutes, rate, kgAmount, kgPrice, stokQty, discountPercent, taxRate];
    if (!numericValues.every(Number.isFinite)) {
        alert('Teklif alanlarına geçerli sayılar girin.');
        return null;
    }
    if ([minutes, rate, kgAmount, kgPrice, stokQty].some(value => value < 0)) {
        alert('Süre, miktar ve birim fiyatlar negatif olamaz.');
        return null;
    }
    if (discountPercent < 0 || discountPercent > 100) {
        alert('İndirim oranı %0 ile %100 arasında olmalıdır.');
        return null;
    }
    if (taxRate < 0 || taxRate > 100) {
        alert('KDV oranı %0 ile %100 arasında olmalıdır.');
        return null;
    }
    if (!Number.isSafeInteger(gecerlilikGun) || gecerlilikGun < 1 || gecerlilikGun > 365) {
        alert('Teklif geçerlilik süresi 1 ile 365 gün arasında olmalıdır.');
        return null;
    }
    if (ozelKosullar.length > 8 || ozelKosullar.some(item => item.length > 220)) {
        alert('Teklife özel en fazla 8 koşul girin; her koşul en fazla 220 karakter olabilir.');
        return null;
    }

    const machineLines = byMachineLines ? readQuoteMachineLines() : [];
    if (byMachineLines && !machineLines.length) {
        alert('En az bir makine satırı ekleyin.');
        return null;
    }
    for (const [index, line] of machineLines.entries()) {
        const label = `${index + 1}. makine`;
        const prices = line.mode === 'cost' ? [line.partsCost, line.laborHours, line.laborRate, line.marginPercent] : [line.unitPrice];
        if (!plainText(line.name)) {
            alert(`${label} için makine adını yazın.`);
            return null;
        }
        if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
            alert(`${label}: adet 1 veya daha büyük bir tam sayı olmalıdır.`);
            return null;
        }
        if (!prices.every(Number.isFinite) || prices.some(value => value < 0)) {
            alert(`${label}: fiyat ve maliyet alanlarına sıfır veya daha büyük sayılar girin.`);
            return null;
        }
        const overLimit = (line.mode === 'cost' ? ['quantity', 'partsCost', 'laborHours', 'laborRate', 'marginPercent'] : ['quantity', 'unitPrice'])
            .find(field => line[field] > MACHINE_LINE_LIMITS[field]);
        if (overLimit) {
            const max = MACHINE_LINE_LIMITS[overLimit];
            const maxText = ['unitPrice', 'partsCost', 'laborRate'].includes(overLimit) ? formatCurrency(max) : (overLimit === 'marginPercent' ? `%${formatPrintQuantity(max)}` : formatPrintQuantity(max));
            alert(`${label}: ${MACHINE_LINE_LABELS[overLimit]} en fazla ${maxText} olabilir.`);
            return null;
        }
        const priced = calculateMachineLine(line);
        if (priced.unitPrice <= 0) {
            alert(`${label}: birim fiyat sıfırdan büyük olmalıdır.`);
            return null;
        }
        if (priced.unitPrice > MACHINE_LINE_LIMITS.unitPrice) {
            alert(`${label}: hesaplanan birim fiyat en fazla ${formatCurrency(MACHINE_LINE_LIMITS.unitPrice)} olabilir; maliyet ve kâr oranını kontrol edin.`);
            return null;
        }
    }
    const pricedMachineLines = machineLines.map(calculateMachineLine);

    const stok = db.stoklar.find(s => s.id == stokId);
    if (stokId !== '0' && !stok) {
        alert('Seçilen stok kaydı bulunamadı. Malzeme listesini yenileyip tekrar deneyin.');
        return null;
    }
    
    // Stok miktarı kontrolü
    if (stok) {
        const requiredQty = (islemTipi === 'hammadde') ? kgAmount : stokQty;
        const stockField = islemTipi === 'hammadde' ? 'kg' : 'miktar';
        const excludeOrderId = getQuoteReservationOrderId();
        try { if(requiredQty>0)validateStockUsage(stok,stockField,requiredQty,excludeOrderId); } catch(error){alert(error.message);return null;}
        const availableQty = getAvailableStockQuantity(stok, stockField, excludeOrderId);
        const physicalQty = Number(stok[stockField]) || 0;
        const reservedQty = getReservedStockQuantity(stok.id, stockField, excludeOrderId);
        const unitLabel = islemTipi === 'hammadde' ? 'KG' : 'adet/plaka';
        if (requiredQty > availableQty) {
            alert(`Yetersiz Stok! Stokta: ${physicalQty}, ayrılan: ${reservedQty}, boşta: ${availableQty} ${unitLabel}. Lütfen miktarı düşürün.`);
            return null;
        }
    }

    const materialKgPrice = getQuoteMaterialKgPrice(islemTipi, stok, customerId);
    if (materialKgPrice !== null && (!Number.isFinite(materialKgPrice) || materialKgPrice < 0)) {
        alert('Malzeme satış fiyatı (₺/KG) sıfır veya daha büyük bir sayı olmalıdır.');
        return null;
    }
    if (stok && stok.sahibiTipi!=='musteri' && (Number(stok.maliyet)>0 || materialKgPrice>0) && stokQty>0 && islemTipi!=='hammadde' && !getStockPlateWeight(stok)) { alert('Malzeme bedeli için stok kartındaki toplam KG ve plaka adedini tamamlayın.');return null; }
    const materialCostPerUnit = materialKgPrice === null ? getStockPlateCost(stok) : roundMoney(materialKgPrice * getStockPlateWeight(stok));
    const ownMaterial = !!stok && stok.sahibiTipi !== 'musteri';
    const quotedKgPrice = ownMaterial ? (islemTipi === 'hammadde' ? kgPrice : materialKgPrice) : null;
    const manualMaterialKg = getQuoteManualMaterialKg(islemTipi, stok);
    if (manualMaterialKg !== null && (!Number.isFinite(manualMaterialKg) || manualMaterialKg < 0)) {
        alert('Satılan malzeme ağırlığı (KG) sıfır veya daha büyük bir sayı olmalıdır.');
        return null;
    }
    const materialKg = ownMaterial && islemTipi !== 'hammadde' ? (manualMaterialKg ?? roundMoney(getStockPlateWeight(stok) * stokQty)) : null;
    const amounts = calculateQuoteAmounts({
        islemTipi,
        minutes,
        rate,
        kgAmount,
        kgPrice,
        materialCostPerUnit,
        stokQty,
        materialAmount: manualMaterialKg !== null && materialKgPrice !== null ? roundMoney(manualMaterialKg * materialKgPrice) : null,
        machineLines: pricedMachineLines,
        discountPercent,
        taxRate
    });
    const {
        operationCost,
        materialCost,
        subTotalBeforeDiscount,
        discountAmount,
        subTotal,
        tax,
        total
    } = amounts;
    if (subTotalBeforeDiscount <= 0) {
        alert('Teklif toplamı sıfırdan büyük olmalıdır. Süre, miktar veya birim fiyatı kontrol edin.');
        return null;
    }
    if (total <= 0) {
        alert('İndirimden sonra teklif toplamı sıfırdan büyük olmalıdır.');
        return null;
    }
    // Beyond this kuruş precision is no longer reliable; a total this large is a typing slip.
    if (total > 100000000000) {
        alert('Teklif toplamı 100 milyar ₺ sınırını aşıyor. Süre, miktar ve fiyatları kontrol edin.');
        return null;
    }

    const customerName = customerId === 'internal'
        ? "Kendi İşletmem (Firma İçi Üretim)"
        : cari.adi;

    return {
        islemTipi,
        customerId,
        customerName: customerName,
        description: byMachineLines ? description || getMachineLinesSummary(pricedMachineLines) : description,
        minutes,
        rate,
        kgAmount,
        kgPrice,
        stokId,
        stokQty,
        operationCost,
        materialCost,
        subTotalBeforeDiscount,
        subTotal,
        tax,
        discountPercent,
        discountAmount,
        taxRate,
        total,
        teslimSuresi,
        odemeSekli,
        gecerlilikGun,
        ozelKosullar: ozelKosullar.join('\n'),
        materialKgPrice: quotedKgPrice === null ? null : roundMoney(quotedKgPrice),
        materialKg: materialKg === null ? null : roundMoney(materialKg),
        materialCostKg: ownMaterial ? getStockCostPerKg(stok) : null,
        materialKey: ownMaterial ? getMaterialPriceKey(stok) : '',
        ...(byMachineLines ? { machineLines: pricedMachineLines, ...getMachineCostInputs(pricedMachineLines) } : {})
    };
}

function printQuoteDocument(quoteData) {
    if (!quoteData) return;

    const quoteCari = findCariByReference(quoteData.customerId, quoteData.customerName);
    const settings = getDocumentSettings();
    const tipLabel = getQuoteOperationMeta(quoteData.islemTipi).label;
    const taxRate = quoteData.taxRate ?? 20;
    const subTotal = quoteData.subTotal ?? Math.max(0, (quoteData.total || 0) - (quoteData.tax || 0));
    const documentDate = quoteData.tarih || formatTRDate();
    const validityDays = Number.isSafeInteger(Number(quoteData.gecerlilikGun)) && Number(quoteData.gecerlilikGun) > 0 ? Number(quoteData.gecerlilikGun) : settings.teklifGecerlilikGun;
    const validUntil = addDaysToTRDate(documentDate, validityDays);
    const fallbackDescription = quoteData.islemTipi === 'hammadde' ? `${quoteData.kgAmount || 0} KG hammadde satışı` : tipLabel;
    const lineItems = getWorkLineItems(quoteData, fallbackDescription);
    const deliveryTime = printableText(quoteData.teslimSuresi ?? settings.teslimSuresi);
    const paymentTerms = printableText(quoteData.odemeSekli ?? settings.odemeSekli);
    // Machine quotes print their own conditions; the general ones are written for cutting jobs.
    const conditions = getQuoteOperationMeta(quoteData.islemTipi).pricing === 'lines' ? settings.makineTeklifKosullari : settings.teklifKosullari;
    const terms = [
        `Fiyatlar teklif tarihinden itibaren ${validityDays} gün geçerlidir${validUntil ? `; son geçerlilik tarihi ${validUntil}` : ''}.`,
        ...conditions.split('\n'),
        ...String(quoteData.ozelKosullar || '').split('\n')
    ];
    const phone = printableText(db.ayarlar?.telefon);

    const contentHTML = `
        ${getPrintBrandHTML('Fiyat Teklifi', getPrintMetaHTML([
            ...(quoteData.teklifNo ? [['Teklif No', getQuoteDisplayNo(quoteData)]] : []),
            ['Teklif Tarihi', documentDate],
            ['Geçerlilik', validUntil, true],
            ['Hazırlayan', settings.hazirlayan]
        ]), db.ayarlar, 'Müşteri teklifi')}
        ${getPrintPartyHTML('Teklif Verilen', quoteData.customerName || quoteCari?.adi, quoteCari, getPrintFactsHTML('Teklif Bilgileri', [
            ['Konu', getRecordSubject(quoteData)],
            ['Teslim süresi', deliveryTime],
            ['Teslim şekli', settings.teslimSekli],
            ['Ödeme', paymentTerms],
            ['Birim fiyatlar', 'KDV hariç, TL']
        ]))}
        <div class="section-heading">
            <h2>Teklif İçeriği</h2>
            <span>${lineItems.length} satır</span>
        </div>
        ${getPrintLineItemsHTML(lineItems, 'quote-lines')}
        <div class="document-footer-grid quote-footer">
            <div>
                ${getPrintTermsHTML('Teklif Koşulları', terms)}
                ${getPrintPaymentBoxHTML(quoteData.teklifNo ? 'Açıklamaya teklif numarasını yazınız.' : '')}
            </div>
            ${getPrintTotalsHTML({ ...quoteData, subTotal, taxRate }, 'Teklif tutar özeti')}
        </div>
        ${getPrintApprovalHTML([
            { label: 'Teklifi Hazırlayan', text: getCompanyName(), left: 'Kaşe / İmza', right: documentDate },
            { label: 'Müşteri Onayı', text: 'Bu teklifi yukarıdaki koşullarla kabul ediyoruz.', left: 'Yetkili · Kaşe / İmza', right: 'Tarih' }
        ])}
        <div class="doc-thanks">Bizi tercih ettiğiniz için teşekkür ederiz.${phone ? ` Sorularınız için <strong>${escapeHTML(formatPrintPhone(phone))}</strong>` : ''}</div>
    `;

    openPrintPreview('Fiyat Teklifi', contentHTML, '', {
        share: {
            phone: quoteCari?.tel || quoteCari?.telefon || '',
            customerName: quoteData.customerName || quoteCari?.adi || '',
            documentNo: quoteData.teklifNo || ''
        }
    });
}

window.printCurrentQuote = function() {
    const quoteData = getQuoteData();
    if (!quoteData) return;
    printQuoteDocument(quoteData);
};

// The same job again: the form is filled from the old quote, but it is saved as a new one.
window.loadQuoteAsNew = function(id) {
    loadQuote(id);
    activeQuoteId = null;
    activeQuoteFingerprint = '';
    updateQuoteFormHeading();
};

window.printQuoteById = function(id) {
    const quote = db.teklifler.find(q => q.id === id);
    if (!quote) return alert('Yazdırılacak teklif bulunamadı.');
    printQuoteDocument(quote);
};

window.loadQuote = function(id) {
    const quote = db.teklifler.find(q => q.id === id);
    if (!quote) return;

    document.getElementById('quote-type').value = quote.islemTipi || 'lazer';
    updateQuoteTypeUI();
    document.getElementById('quote-customer').value = quote.customerId;
    const machineLines = getMachineLines(quote);
    // Always replaced, so machine rows of a previously loaded quote cannot reappear on this one.
    setQuoteMachineLines(machineLines);
    const quoteItems = getQuoteItems(quote);
    setQuoteItems(document.getElementById('quote-item-lines'), quoteItems);
    const agreedInput = document.getElementById('quote-agreed-total');
    if (agreedInput) agreedInput.value = Number(quote.agreedTotal) > 0 ? quote.agreedTotal : '';
    // An auto-filled description is left empty so it follows later changes to the machine names.
    document.getElementById('quote-description').value = machineLines.length || quoteItems.length ? getRecordSubject(quote) : (quote.description || '');
    document.getElementById('quote-minutes').value = quote.minutes || 0;
    // Line quotes store 0 for prices they do not use; only a one-type quote can really mean 0.
    const oneType = !['items', 'lines'].includes(getQuoteOperationMeta(quote.islemTipi).pricing);
    document.getElementById('quote-rate').value = oneType ? quote.rate ?? 120 : 120;
    document.getElementById('quote-kg-amount').value = quote.kgAmount || 0;
    document.getElementById('quote-kg-price').value = oneType ? quote.kgPrice ?? 50 : 50;
    
    // Keep the saved material selectable even when this order consumed it.
    updateQuoteMaterials(quote.stokId);
    document.getElementById('quote-material').value = quote.stokId || "0";
    document.getElementById('quote-material-qty').value = quote.stokQty || 1;
    // Older quotes have no KG sale price; derive the one that reproduces their saved material amount.
    const loadedStock = getDBArray('stoklar').find(item => String(item.id) === String(quote.stokId));
    const plateWeight = getStockPlateWeight(loadedStock);
    const savedKgPrice = Number(quote.materialKgPrice) > 0 ? Number(quote.materialKgPrice)
        : (plateWeight > 0 && Number(quote.stokQty) > 0 ? roundMoney(Number(quote.materialCost || 0) / (plateWeight * Number(quote.stokQty))) : '');
    const materialPriceInput = document.getElementById('quote-material-price');
    if (materialPriceInput) { materialPriceInput.value = quote.islemTipi === 'hammadde' ? '' : savedKgPrice; materialPriceInput.dataset.manual = 'true'; }
    // A saved weight different from the full plates means the quote was priced by parts' weight.
    const materialKgInput = document.getElementById('quote-material-kg');
    const fullPlateKg = roundMoney(plateWeight * (Number(quote.stokQty) || 0));
    if (materialKgInput) {
        const weightPriced = Number.isFinite(Number(quote.materialKg)) && quote.materialKg !== null && Math.abs(Number(quote.materialKg) - fullPlateKg) > 0.005;
        materialKgInput.value = weightPriced ? quote.materialKg : fullPlateKg || '';
        materialKgInput.dataset.manual = weightPriced ? 'true' : 'false';
    }
    document.getElementById('quote-kg-price').dataset.manual = 'true';
    document.getElementById('quote-discount').value = Number(quote.agreedTotal) > 0 ? 0 : quote.discountPercent ?? 0;
    document.getElementById('quote-tax-rate').value = quote.taxRate ?? 20;
    const termDefaults = getDocumentSettings();
    document.getElementById('quote-teslim-suresi').value = quote.teslimSuresi ?? termDefaults.teslimSuresi;
    document.getElementById('quote-odeme-sekli').value = quote.odemeSekli ?? termDefaults.odemeSekli;
    document.getElementById('quote-gecerlilik-gun').value = quote.gecerlilikGun ?? termDefaults.teklifGecerlilikGun;
    const specialTermsInput = document.getElementById('quote-ozel-kosullar');
    if (specialTermsInput) specialTermsInput.value = quote.ozelKosullar || '';

    activeQuoteId = quote.id;
    activeQuoteFingerprint = getQuoteFingerprint(quote);
    updateQuoteFormHeading();
    updateQuoteMaterialPrice(false);
    
    // Auto calculate to update the UI
    document.getElementById('btn-calculate').click();
    
    // Switch to Quotation view if not already
    const quoteNavItem = Array.from(document.querySelectorAll('.nav-item')).find(n => n.getAttribute('data-target') === 'quotation');
    if (quoteNavItem) quoteNavItem.click();
}

function renderQuoteHistory() {
    const list = document.getElementById('quote-history-list');
    if (!list) return;
    
    const quotes = [...getFilteredQuotesForReport()].reverse();
    window.pageQuoteHistory = window.pageQuoteHistory || 1;
    const itemsPerPage = getListPageSize('quotes');
    const totalPages = Math.ceil(quotes.length / itemsPerPage) || 1;
    window.pageQuoteHistory = Math.min(Math.max(window.pageQuoteHistory, 1), totalPages);
    const startIndex = (window.pageQuoteHistory - 1) * itemsPerPage;
    const paginatedQuotes = quotes.slice(startIndex, startIndex + itemsPerPage);
    const pageInfo = document.getElementById('quotes-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pageQuoteHistory, totalPages, quotes.length, itemsPerPage);
    const previousButton = document.getElementById('btn-quotes-prev');
    const nextButton = document.getElementById('btn-quotes-next');
    if (previousButton) previousButton.disabled = window.pageQuoteHistory <= 1;
    if (nextButton) nextButton.disabled = window.pageQuoteHistory >= totalPages;

    if (quotes.length === 0) {
        list.innerHTML = '<p style="color:var(--text-muted);text-align:center;">Henüz kaydedilen teklif yok.</p>';
        return;
    }
    
    list.innerHTML = paginatedQuotes.map(q => {
        const operationMeta = getQuoteOperationMeta(q.islemTipi);
        const tipLabel = operationMeta.shortLabel;
        return `
        <div class="glass-panel quote-history-item" style="padding:12px; margin-bottom:8px; font-size:13px; cursor:pointer;" onclick="showQuoteDetail(${q.id})">
            <div class="flex-between">
                <strong>${escapeHTML(getQuoteDisplayNo(q))} - ${escapeHTML(q.customerName)}</strong>
                <span>${escapeHTML(q.tarih)}</span>
            </div>
            <div style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top:2px;">
                <span class="badge ${operationMeta.badgeClass}" style="font-size:12px; margin-right:4px;">${tipLabel}</span>
                ${escapeHTML(q.description || 'İş Tanımı Yok')}
            </div>
            <div class="flex-between" style="margin-top:4px;">
                <span class="text-primary" style="font-weight:bold;">${formatCurrency(q.total)}</span>
                <span>
                    <span class="badge ${q.durum === 'Onaylandı' ? 'success' : (q.durum === 'Reddedildi' ? 'alert' : 'warning')}" style="font-size:12px;">${escapeHTML(getQuoteStatusLabel(q.durum))}</span>
                    ${q.discountPercent > 0 ? `<span class="badge warning" style="font-size:12px;">${formatPercentLabel(q.discountPercent)} İndirim</span>` : ''}
                </span>
            </div>
        </div>
    `}).join('');
}

window.showQuoteDetail = function(id) {
    const q = (db.teklifler || []).find(t => t.id === id);
    if (!q) return;

    const tipLabel = getQuoteOperationMeta(q.islemTipi).label;
    const statusClass = q.durum === 'Onaylandı' ? 'success' : (q.durum === 'Reddedildi' ? 'alert' : 'warning');
    const detailItems = [
        { label: 'İşlem türü', value: tipLabel },
        { label: 'Malzeme bedeli', value: formatCurrency(q.materialCost || 0) },
        { label: 'KDV oranı', value: `%${q.taxRate ?? 20}` }
    ];

    const machineLines = getMachineLines(q);
    const quoteItems = getQuoteItems(q);
    if (quoteItems.length) {
        detailItems.splice(1, 1, ...quoteItems.map(line => ({
            label: line.name,
            value: escapeHTML(`${line.unit === 'sabit' ? '' : `${formatPrintQuantity(line.quantity)} ${line.unit} × ${formatCurrency(line.unitPrice)} = `}${formatCurrency(line.amount)}${line.stokId ? ` · stoktan ${formatPrintQuantity(line.stockQuantity)} ${line.stockField === 'kg' ? 'KG' : 'plaka'}` : ''}${line.mode === 'cost' ? ` · maliyet ${formatCurrency(line.unitCost)}` : ''}`)
        })));
        if (Number(q.agreedTotal) > 0) detailItems.push({ label: 'Anlaşılan tutar', value: formatCurrency(q.agreedTotal) });
    } else if (machineLines.length) {
        // Machine lines replace the material amount; values are escaped because they render as HTML.
        detailItems.splice(1, 1, ...machineLines.map(line => ({
            label: line.name || 'Makine',
            value: escapeHTML(`${formatPrintQuantity(line.quantity)} adet × ${formatCurrency(line.unitPrice)} = ${formatCurrency(line.amount)}${line.mode === 'cost' ? ` · maliyet ${formatCurrency(line.unitCost)}` : ''}`)
        })));
    } else if (getQuoteOperationMeta(q.islemTipi).pricing === 'lines') {
        detailItems.splice(1, 1, { label: 'Makineler', value: 'Kayıtlı makine satırı yok' });
    } else if (q.islemTipi === 'lazer') {
        detailItems.splice(1, 0,
            { label: 'Kesim süresi', value: `${q.minutes || 0} dakika` },
            { label: 'Dakika ücreti', value: formatCurrency(q.rate || 0) }
        );
    } else {
        detailItems.splice(1, 0,
            { label: 'Ağırlık', value: `${q.kgAmount || 0} KG` },
            { label: 'KG birim fiyatı', value: formatCurrency(q.kgPrice || 0) }
        );
    }

    if (q.stokId && q.stokId !== "0") {
        const stok = db.stoklar.find(s => s.id == q.stokId);
        if (stok) {
            detailItems.push({
                label: 'Malzeme',
                value: `${escapeHTML(stok.cinsi)} (${escapeHTML(stok.mm)} mm) · ${escapeHTML(q.stokQty || 0)} adet/plaka`
            });
        }
    }

    if (q.discountPercent > 0) {
        detailItems.push({ label: 'İndirim', value: `${formatPercentLabel(q.discountPercent)} · ${formatCurrency(q.discountAmount || 0)}` });
    }
    if (plainText(q.ozelKosullar)) {
        detailItems.push({ label: 'Özel koşullar', value: escapeHTML(String(q.ozelKosullar).split('\n').join(' · ')) });
    }

    const detailCards = detailItems.map(item => `
        <div class="quote-detail-fact">
            <span>${escapeHTML(item.label)}</span>
            <strong>${item.value}</strong>
        </div>
    `).join('');
    const linkedOrder = q.orderNo && getDBArray('isEmirleri').find(order => String(order.id) === String(q.orderId));
    const orderAction = q.orderNo
        ? `<button class="btn btn-outline quote-detail-primary-action" type="button" ${linkedOrder ? `onclick="closeModal('modal-quote-detail'); openOrderHistory(${linkedOrder.id})"` : 'disabled'}><i class="fa-solid fa-circle-check"></i><span>${linkedOrder ? 'İş Emrini Aç' : 'İş emri oluşturuldu'}<small>${escapeHTML(q.orderNo)}</small></span></button>`
        : q.durum === 'Reddedildi'
            ? `<button class="btn btn-outline quote-detail-primary-action" type="button" disabled><i class="fa-solid fa-ban"></i><span>Reddedildi<small>Müşteri kabul ettiyse aşağıdan yeniden açın</small></span></button>`
            : `<button class="btn btn-primary quote-detail-primary-action" type="button" onclick="approveSavedQuoteAsOrder(${q.id})"><i class="fa-solid fa-check"></i><span>İş Emrine Çevir<small>Onayla ve üretime aktar</small></span></button>`;

    const html = `
        <div class="modal-content glass-panel quote-detail-modal">
            <div class="quote-detail-header">
                <div>
                    <span class="quote-detail-kicker">Teklif detayı</span>
                    <h3>${escapeHTML(q.customerName || 'Müşteri belirtilmedi')}</h3>
                    <div class="quote-detail-meta">
                        <span><i class="fa-solid fa-hashtag"></i>${escapeHTML(getQuoteDisplayNo(q))}</span>
                        <span><i class="fa-regular fa-calendar"></i>${escapeHTML(q.tarih || '-')}</span>
                    </div>
                </div>
                <div class="quote-detail-header-actions">
                    <span class="badge ${statusClass}">${escapeHTML(getQuoteStatusLabel(q.durum))}</span>
                    <button class="btn-close" type="button" aria-label="Teklif detayını kapat" onclick="closeModal('modal-quote-detail')"><i class="fa-solid fa-xmark"></i></button>
                </div>
            </div>
            ${(machineLines.length || quoteItems.length ? getRecordSubject(q) : q.description) ? `<div class="quote-detail-description"><span>İş açıklaması</span><p>${escapeHTML(machineLines.length || quoteItems.length ? getRecordSubject(q) : q.description)}</p></div>` : ''}
            <div class="quote-detail-facts">${detailCards}</div>
            ${getCypnestRecordHTML(q)}
            <div class="quote-detail-total">
                <span>Genel toplam<small>KDV dahil teklif tutarı</small></span>
                <strong>${formatCurrency(q.total)}</strong>
            </div>
            ${getQuoteRevisionsHTML(q)}
            <div class="quote-detail-actions">
                ${orderAction}
                <button class="btn btn-outline" type="button" onclick="loadQuote(${q.id}); closeModal('modal-quote-detail');"><i class="fa-solid fa-pen"></i> Düzenle</button>
                ${q.orderId ? `<button class="btn btn-outline" type="button" onclick="loadQuoteAsNew(${q.id}); closeModal('modal-quote-detail');"><i class="fa-regular fa-copy"></i> Aynısından Yeni Teklif</button>` : ''}
                ${getQuoteOperationMeta(q.islemTipi).pricing === 'items' ? '' : `<button class="btn btn-outline" type="button" onclick="loadQuoteAsItems(${q.id}); closeModal('modal-quote-detail');"><i class="fa-solid fa-table-list"></i> Satır Satır Aç</button>`}
                <button class="btn btn-outline" type="button" onclick="printQuoteById(${q.id})"><i class="fa-solid fa-print"></i> Yazdır</button>
            </div>
            ${q.orderId ? '' : `<div class="quote-detail-status-actions" aria-label="Teklif durumu işlemleri">
                <span>Durumu güncelle</span>
                ${q.durum === 'Reddedildi' ? `<button class="btn btn-outline" type="button" onclick="setQuoteStatus(${q.id}, 'Revize Edildi'); showQuoteDetail(${q.id})"><i class="fa-solid fa-rotate-left"></i> Yeniden Aç</button>` : `<button class="btn btn-danger" type="button" onclick="setQuoteStatus(${q.id}, 'Reddedildi')"><i class="fa-solid fa-ban"></i> Reddet</button>`}
            </div>`}
        </div>`;
    
    let modal = document.getElementById('modal-quote-detail');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-quote-detail';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }
    modal.innerHTML = html;
    openModal('modal-quote-detail');
    modal.onclick = function(e) { if (e.target === modal) closeModal('modal-quote-detail'); };
}

function renderOrders() {
    try {
        const tbody = document.getElementById('orders-tbody');
        if (!tbody) return;
        
        updateNotifications(); // Update bell badge
        
        const orders = getFilteredOrdersForReport();
        renderOrderListFilters();
        // Filtered lists answer "what comes first", so the nearest promised day is on top.
        const listed = [...orders].reverse();
        if (orderListFilter !== 'all') listed.sort(compareOrdersByDue);
        const reversedOrders = applyListSort('orders', listed, {
            due: item => { const due = getOrderDue(item).date; return due ? parseTRDate(due) : null; },
            number: item => item.orderNo || '',
            customer: item => item.customerName || '',
            description: item => item.description || item.islemTipi || '',
            amount: item => Number(item.total) || 0,
            status: item => item.durum || ''
        });

        // Sayfalama (Pagination) - İş Emirleri
        window.pageOrders = window.pageOrders || 1;
        const itemsPerPage = getListPageSize('orders');
        const totalPages = Math.ceil(reversedOrders.length / itemsPerPage) || 1;
        
        if (window.pageOrders > totalPages) window.pageOrders = totalPages;
        if (window.pageOrders < 1) window.pageOrders = 1;

        const startIndex = (window.pageOrders - 1) * itemsPerPage;
        const paginatedItems = reversedOrders.slice(startIndex, startIndex + itemsPerPage);

        // Update pagination UI
        const pageInfo = document.getElementById('orders-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageOrders, totalPages, reversedOrders.length, itemsPerPage);

        const btnPrev = document.getElementById('btn-orders-prev');
        const btnNext = document.getElementById('btn-orders-next');
        
        if (btnPrev) btnPrev.disabled = window.pageOrders <= 1;
        if (btnNext) btnNext.disabled = window.pageOrders >= totalPages;

        tbody.innerHTML = paginatedItems.length ? paginatedItems.map(o => {
            const operationMeta = getQuoteOperationMeta(o.islemTipi);
            return `
            <tr>
                ${renderSelectionCell('orders', o.id)}
                <td style="width:100px;"><button type="button" class="order-code-button" ${o.quoteRowId ? `onclick="showQuoteDetail(${o.quoteRowId})" title="Teklifi aç"` : `onclick="openOrderHistory(${o.id})" title="İş emri detayını aç"`}>${escapeHTML(o.orderNo || '-')}</button></td>
                <td><strong>${escapeHTML(o.customerName || '-')}</strong></td>
                <td style="color:var(--text-muted); font-size:13px;">
                    <span class="badge ${operationMeta.badgeClass}" style="margin-right:6px; font-size:12px;">${operationMeta.shortLabel}</span>
                    ${o.islemTipi === 'hammadde' ? `${escapeHTML(o.kgAmount || 0)} KG Satış` : escapeHTML(o.description || '-')}
                </td>
                <td>${getOrderDueHTML(o)}</td>
                <td style="text-align:right; font-weight:600; color:var(--success);">${formatCurrency(o.total)}</td>
                <td style="text-align:center;">${getOrderStatusBadge(o.durum)}${getOrderStepsHTML(o)}</td>
                <td style="text-align:right;">
                    <div class="order-action-stack">
                        ${o.quoteRowId ? getQuotedRowActionsHTML(o.quoteRowId) : `${getOrderNextStepButton(o)}
                        <button class="btn btn-outline order-row-action-button" aria-label="Kârlılık detayını aç" title="İş emri kârlılık detayını aç" onclick="openOrderProfitability(${o.id})"><i class="fa-solid fa-chart-line" aria-hidden="true"></i><span>Kârlılık</span></button>
                        ${o.durum !== 'İptal' && getOrderStockParts(o).some(part => sheetCutOrderUsage(part)?.field === 'miktar') ? `<button type="button" class="btn btn-outline order-row-action-button" aria-label="Sac kesimi ve kalan parça" title="Sac kesimi ve kalan parça" onclick="openOrderSheetCut(${o.id})"><i class="fa-solid fa-scissors" aria-hidden="true"></i><span>Kesim</span></button>` : ''}
                        ${o.durum === 'Hazır' || o.durum === 'Teslim Edildi' ? `<button type="button" class="btn btn-outline order-row-action-button" aria-label="Teslim fişi hazırla" title="Teslim fişi hazırla ve yazdır" onclick="openDeliverySlip(${o.id})"><i class="fa-solid fa-truck-ramp-box" aria-hidden="true"></i><span>Teslim Fişi</span></button>` : ''}
                        <button class="btn btn-outline order-row-action-button" aria-label="İş takibi: durum, teslim tarihi ve gerçek süre" title="Durum, teslim tarihi ve gerçek süre" onclick="openOrderStatusModal(${o.id})"><i class="fa-solid fa-list-check" aria-hidden="true"></i><span>İş Takibi</span></button>`}
                    </div>
                </td>
            </tr>
        `;
        }).join('') : (orderListFilter === 'all' ? renderTableEmptyState(8, 'Henüz iş emri kaydı yok.', 'Fiyat verdiğiniz ve onaylanan işler burada görünecek.', 'fa-clipboard-list') : renderTableEmptyState(8, 'Bu listede iş emri yok.', 'Hepsini görmek için Tümü düğmesine basın.', 'fa-clipboard-check'));
        updateReportSelectionUI('orders');
    } catch(e) {
        console.error("renderOrders error:", e);
    }
}

window.prevOrdersPage = function() {
    if (window.pageOrders > 1) {
        window.pageOrders--;
        renderOrders();
    }
}

window.nextOrdersPage = function() {
    window.pageOrders = (window.pageOrders || 1) + 1;
    renderOrders();
}

function formatProfitPercent(value) {
    const safeValue = Number.isFinite(Number(value)) ? Number(value) : 0;
    return `%${safeValue.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function renderProfitability() {
    const tbody = document.getElementById('profitability-tbody');
    if (!tbody) return;

    const rows = getFilteredProfitabilityOrders();
    const summary = rows.reduce((totals, order) => {
        const result = getOrderProfitability(order);
        totals.revenue += result.profitNetRevenue;
        totals.cost += result.costTotal;
        totals.profit += result.grossProfit;
        if (getProfitabilityStatus(order) !== 'Kesin') totals.incomplete += 1;
        return totals;
    }, { revenue: 0, cost: 0, profit: 0, incomplete: 0 });
    summary.revenue = roundMoney(summary.revenue);
    summary.cost = roundMoney(summary.cost);
    summary.profit = roundMoney(summary.profit);
    summary.margin = summary.revenue > 0 ? roundMoney((summary.profit / summary.revenue) * 100) : 0;

    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };
    setText('profit-stat-revenue', formatCurrency(summary.revenue));
    setText('profit-stat-cost', formatCurrency(summary.cost));
    setText('profit-stat-profit', formatCurrency(summary.profit));
    setText('profit-stat-margin', formatProfitPercent(summary.margin));
    setText('profit-stat-incomplete', String(summary.incomplete));
    const profitCard = document.getElementById('profit-stat-profit-card');
    if (profitCard) {
        profitCard.classList.toggle('profit-negative', summary.profit < 0);
        profitCard.classList.toggle('profit-positive', summary.profit >= 0);
    }

    const reversedRows = applyListSort('profitability', [...rows].reverse(), {
        number: item => item.orderNo || '',
        date: item => parseTRDate(getReportDateValue('profitability', item) || ''),
        customer: item => item.customerName || '',
        revenue: item => getOrderProfitability(item).profitNetRevenue,
        cost: item => getOrderProfitability(item).costTotal,
        profit: item => getOrderProfitability(item).grossProfit,
        margin: item => getOrderProfitability(item).profitMargin,
        status: item => getProfitabilityStatus(item)
    });
    window.pageProfitability = window.pageProfitability || 1;
    const itemsPerPage = getListPageSize('profitability');
    const totalPages = Math.ceil(reversedRows.length / itemsPerPage) || 1;
    window.pageProfitability = Math.min(Math.max(window.pageProfitability, 1), totalPages);
    const startIndex = (window.pageProfitability - 1) * itemsPerPage;
    const paginatedRows = reversedRows.slice(startIndex, startIndex + itemsPerPage);

    setText('profitability-page-info', formatListPagination(window.pageProfitability, totalPages, reversedRows.length, itemsPerPage));
    const prevButton = document.getElementById('btn-profitability-prev');
    const nextButton = document.getElementById('btn-profitability-next');
    if (prevButton) prevButton.disabled = window.pageProfitability <= 1;
    if (nextButton) nextButton.disabled = window.pageProfitability >= totalPages;

    tbody.innerHTML = paginatedRows.length ? paginatedRows.map(order => {
        const result = getOrderProfitability(order);
        const profitClass = result.grossProfit < 0 ? 'profit-value-negative' : 'profit-value-positive';
        const description = order.islemTipi === 'hammadde'
            ? `${order.kgAmount || 0} KG hammadde satışı`
            : (order.description || '-');
        return `
            <tr>
                ${renderSelectionCell('profitability', order.id)}
                <td><strong>${escapeHTML(order.orderNo || '-')}</strong><small class="profitability-row-sub">${escapeHTML(getOrderStatusLabel(order.durum))}</small></td>
                <td>${escapeHTML(getReportDateValue('profitability', order) || '-')}</td>
                <td><strong>${escapeHTML(order.customerName || '-')}</strong><small class="profitability-row-sub">${escapeHTML(description)}</small></td>
                <td class="profitability-number">${formatCurrency(result.profitNetRevenue)}</td>
                <td class="profitability-number">${formatCurrency(result.costTotal)}</td>
                <td class="profitability-number ${profitClass}">${formatCurrency(result.grossProfit)}</td>
                <td class="profitability-number ${profitClass}">${formatProfitPercent(result.profitMargin)}</td>
                <td>${getProfitabilityStatusBadge(order)}</td>
                <td><button class="btn btn-outline table-action-button profitability-detail-btn" aria-label="Kârlılık detayını aç" title="Kârlılık detayını aç" onclick="openOrderProfitability(${order.id})"><i class="fa-solid fa-chart-line" aria-hidden="true"></i> Detay</button></td>
            </tr>
        `;
    }).join('') : '<tr><td colspan="10" class="profitability-empty"><i class="fa-solid fa-chart-line"></i><strong>Bu kapsamda iş emri bulunamadı.</strong><span>Tarih veya rapor kapsamını değiştirin.</span></td></tr>';
    updateReportSelectionUI('profitability');
}

window.renderProfitability = renderProfitability;

window.prevProfitabilityPage = function() {
    if ((window.pageProfitability || 1) > 1) {
        window.pageProfitability--;
        renderProfitability();
    }
};

window.nextProfitabilityPage = function() {
    window.pageProfitability = (window.pageProfitability || 1) + 1;
    renderProfitability();
};

function getProfitabilityFormValues() {
    const read = id => Number(document.getElementById(id)?.value || 0);
    return {
        costMaterial: read('input-profit-cost-material'),
        costMachineMinutes: read('input-profit-machine-minutes'),
        costMachineRate: read('input-profit-machine-rate'),
        costLaborHours: read('input-profit-labor-hours'),
        costLaborRate: read('input-profit-labor-rate'),
        costExternal: read('input-profit-external'),
        costShipping: read('input-profit-shipping'),
        costOther: read('input-profit-other'),
        costScrapRecovery: read('input-profit-scrap')
    };
}

window.openOrderProfitability = function(id) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(id));
    if (!order) return alert('İş emri bulunamadı.');
    const result = getOrderProfitability(order);
    const setValue = (elementId, value) => {
        const element = document.getElementById(elementId);
        if (element) element.value = value;
    };

    setValue('input-profitability-order-id', order.id);
    setValue('input-profit-cost-material', result.costMaterial);
    setValue('input-profit-machine-minutes', result.costMachineMinutes);
    setValue('input-profit-machine-rate', result.costMachineRate);
    setValue('input-profit-labor-hours', result.costLaborHours);
    setValue('input-profit-labor-rate', result.costLaborRate);
    setValue('input-profit-external', result.costExternal);
    setValue('input-profit-shipping', result.costShipping);
    setValue('input-profit-other', result.costOther);
    setValue('input-profit-scrap', result.costScrapRecovery);

    const title = document.getElementById('profitability-modal-order-no');
    const customer = document.getElementById('profitability-modal-customer');
    const revenue = document.getElementById('profitability-modal-revenue');
    const status = document.getElementById('profitability-modal-status');
    if (title) title.textContent = `${order.orderNo || 'İş Emri'} Kârlılığı`;
    if (customer) customer.textContent = `${order.customerName || '-'} / ${order.description || (order.islemTipi === 'hammadde' ? 'Hammadde satışı' : '-')}`;
    if (revenue) revenue.textContent = formatCurrency(result.profitNetRevenue);
    if (status) {
        status.textContent = getProfitabilityStatus(order);
        status.dataset.status = getProfitabilityStatus(order);
    }

    const stock = getDBArray('stoklar').find(item => String(item.id) === String(getOrderStockParts(order)[0]?.stokId));
    const materialHelp = document.getElementById('profitability-material-help');
    if (materialHelp) {
        materialHelp.textContent = stock?.sahibiTipi === 'musteri'
            ? 'Müşteri malzemesi olduğu için otomatik maliyet sıfırdır.'
            : (stock ? `${stock.cinsi || 'Stok'} birim maliyetinden başlangıç değeri oluşturuldu.` : 'Bağlı stok bulunmadığı için maliyeti manuel girin.');
    }
    document.getElementById('profitability-minutes-help').textContent = getOrderTimeSummary(order);
    window.updateProfitabilityPreview();
    openModal('modal-order-profitability');
};

window.updateProfitabilityPreview = function() {
    const orderId = document.getElementById('input-profitability-order-id')?.value;
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    if (!order) return;
    const result = calculateOrderProfitability(order, getProfitabilityFormValues());
    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };
    setText('profit-preview-machine', formatCurrency(result.costMachine));
    setText('profit-preview-labor', formatCurrency(result.costLabor));
    setText('profit-preview-total-cost', formatCurrency(result.costTotal));
    setText('profit-preview-gross-profit', formatCurrency(result.grossProfit));
    setText('profit-preview-margin', formatProfitPercent(result.profitMargin));
    ['profit-preview-gross-profit', 'profit-preview-margin'].forEach(id => {
        const element = document.getElementById(id);
        if (!element) return;
        element.classList.toggle('profit-value-negative', result.grossProfit < 0);
        element.classList.toggle('profit-value-positive', result.grossProfit >= 0);
    });
};

window.saveOrderProfitability = function() {
    const orderId = document.getElementById('input-profitability-order-id')?.value;
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    if (!order) return alert('İş emri bulunamadı.');
    const values = getProfitabilityFormValues();
    const numericValues = Object.values(values);
    if (!numericValues.every(Number.isFinite) || numericValues.some(value => value < 0)) {
        return alert('Maliyet alanlarına sıfır veya pozitif geçerli sayılar girin.');
    }

    const grossCost = roundMoney(
        values.costMaterial +
        (values.costMachineMinutes * values.costMachineRate) +
        (values.costLaborHours * values.costLaborRate) +
        values.costExternal + values.costShipping + values.costOther
    );
    if (values.costScrapRecovery > grossCost) {
        return alert('Hurdadan gelen para toplam maliyetten büyük olamaz.');
    }

    // Minutes corrected here are the real machine time as well, so both windows always show the same number.
    if (Number(order.gercekSureDk) > 0 || values.costMachineMinutes !== getOrderProfitability(order).costMachineMinutes) {
        if (values.costMachineMinutes > 0) order.gercekSureDk = roundMoney(values.costMachineMinutes);
        else delete order.gercekSureDk;
    }
    applyOrderProfitability(order, values, 'Kesin');
    order.costUpdatedAt = formatTRDateTime();
    order.costConfirmedAt = order.costUpdatedAt;
    addAuditLog('Maliyet onaylandı', 'İş Emri Maliyeti', order.id, `${order.orderNo || '-'} / Maliyet: ${formatCurrency(order.costTotal)} / Kâr: ${formatCurrency(order.grossProfit)}`);
    saveDB();
    closeModal('modal-order-profitability');
    renderOrders();
    renderProfitability();
    alert(`${order.orderNo || 'İş emri'} maliyeti onaylandı.`);
};

window.openOrderStatusModal = function(id, nextStatus = '') {
    const order = db.isEmirleri.find(o => o.id === id);
    if (!order) return;
    document.getElementById('input-order-id').value = id;
    const currentStatus = order.durum || 'Beklemede';
    const statusSelect = document.getElementById('input-order-status');
    const allowedStatuses = [currentStatus, ...(ORDER_STATUS_TRANSITIONS[currentStatus] || [])];
    statusSelect.innerHTML = allowedStatuses.map(status => `<option value="${escapeHTML(status)}">${escapeHTML(getOrderStatusLabel(status))}</option>`).join('');
    statusSelect.value = allowedStatuses.includes(nextStatus) ? nextStatus : currentStatus;
    document.getElementById('order-status-title').textContent = `İş Takibi · ${order.orderNo || 'İş emri'}`;
    const cancelled = currentStatus === 'İptal', fields = document.getElementById('order-tracking-fields');
    fields.dataset.orderId = String(order.id);
    fields.hidden = cancelled;
    const due = normalizeOrderDueDate(order.terminTarihi);
    document.getElementById('input-order-due').value = due ? toDateInputValue(parseTRDate(due)) : '';
    document.getElementById('input-order-minutes').value = Number(order.gercekSureDk) > 0 ? order.gercekSureDk : '';
    updateOrderTimeHint();
    openModal('modal-order-status');
    // A finished cut is the moment the real minutes are known.
    if (nextStatus === 'Hazır') setTimeout(() => document.getElementById('input-order-minutes').focus(), 60);
}

function getOrderLinkedRecords(order) {
    const quote = getDBArray('teklifler').find(item =>
        String(item.id) === String(order.quoteId) || String(item.orderId) === String(order.id)
    ) || null;
    const cari = findCariByReference(order.customerId, order.customerName);
    // An order made of lines may use several sheets; the linked-record card opens the first one.
    const linkedStockId = getOrderStockParts(order)[0]?.stokId;
    const stock = linkedStockId ? getDBArray('stoklar').find(item => String(item.id) === String(linkedStockId)) || null : null;
    const invoice = getDBArray('faturalar').find(item => String(item.orderId) === String(order.id)) || null;
    const payments = getDBArray('islemler').filter(item =>
        String(item.orderId) === String(order.id) && isIncomeMovement(item) && !item.reversedBy
    );
    return { quote, cari, stock, invoice, payments };
}

window.openOrderLinkedRecord = function(orderId, type) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    if (!order) return alert('İş emri bulunamadı.');
    const linked = getOrderLinkedRecords(order);
    if (type === 'quote' && linked.quote) return navigateToLinkedModule('quotation', () => showQuoteDetail(linked.quote.id));
    if (type === 'cari' && linked.cari) return navigateToLinkedModule('accounts', () => openCariDetay(linked.cari.id));
    if (type === 'stock' && linked.stock) return navigateToLinkedModule('inventory', () => openStokDuzenleModal(linked.stock.id));
    if (type === 'invoice') return openOrderInvoice(order.id);
    if (type === 'payment') {
        if (!linked.payments.length) return openOrderCollection(order.id);
        return navigateToLinkedModule('accounts', () => {
            openCariDetay(linked.cari?.id || order.customerId);
            showToast({ type: 'info', title: `${order.orderNo || 'İş emri'} tahsilatları`, message: `${linked.payments.length} bağlı tahsilat cari ekstresinde gösteriliyor.` });
        });
    }
    alert('Bu iş emrinde seçilen türde bağlı kayıt bulunmuyor.');
};

function renderOrderLinkedRecords(order) {
    const container = document.getElementById('history-linked-records');
    if (!container) return;
    const linked = getOrderLinkedRecords(order);
    const paidTotal = linked.payments.reduce((total, item) => total + (Number(item.tutar) || 0), 0);
    const cards = [
        { type: 'quote', icon: 'fa-file-invoice-dollar', label: 'Teklif', value: linked.quote?.teklifNo || 'Bağlı teklif yok', enabled: !!linked.quote },
        { type: 'cari', icon: 'fa-user-tie', label: 'Cari', value: linked.cari?.adi || order.customerName || 'Cari bulunamadı', enabled: !!linked.cari },
        { type: 'stock', icon: 'fa-boxes-stacked', label: 'Stok', value: linked.stock ? `${getStockDisplayCode(linked.stock)} ${linked.stock.cinsi || ''}`.trim() : 'Müşteri malzemesi', enabled: !!linked.stock },
        { type: 'invoice', icon: 'fa-file-invoice', label: 'Fatura', value: linked.invoice?.faturaNo || (order.durum === 'Teslim Edildi' ? 'Fatura oluştur' : 'Teslimat bekleniyor'), enabled: !!linked.invoice || order.durum === 'Teslim Edildi', action: !linked.invoice },
        { type: 'payment', icon: 'fa-money-bill-transfer', label: 'Ödeme', value: linked.payments.length ? `${formatCurrency(paidTotal)} tahsil edildi` : 'Tahsilat ekle', enabled: !!linked.cari, action: !linked.payments.length }
    ];

    container.replaceChildren();
    cards.forEach(card => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `order-linked-card${card.action ? ' is-action' : ''}`;
        button.disabled = !card.enabled;
        button.setAttribute('aria-label', `${card.label}: ${card.value}`);
        const label = document.createElement('span');
        const icon = document.createElement('i');
        icon.className = `fa-solid ${card.icon}`;
        icon.setAttribute('aria-hidden', 'true');
        label.append(icon, document.createTextNode(card.label));
        const value = document.createElement('strong');
        value.textContent = card.value;
        button.append(label, value);
        if (card.enabled) button.addEventListener('click', () => openOrderLinkedRecord(order.id, card.type));
        container.appendChild(button);
    });
}

window.openOrderHistory = function(id) {
    const order = db.isEmirleri.find(o => o.id === id);
    if (!order) return;

    document.getElementById('history-order-no').textContent = order.orderNo;
    document.getElementById('history-customer-name').textContent = order.customerName || 'Bilinmeyen Müşteri';
    renderOrderLinkedRecords(order);
    document.getElementById('history-cypnest').innerHTML = getCypnestRecordHTML(order);

    const matInfoContainer = document.getElementById('history-material-info');
    const matDetailsText = document.getElementById('history-material-details');
    
    let infoText = '';
    
    if (isKgPricedOperation(order.islemTipi)) {
        infoText += `<span style="display:inline-block; margin-bottom:6px; color:var(--success);">İşlem Hacmi: <strong>${order.kgAmount || 0} KG</strong> (Birim: ${formatCurrency(order.kgPrice || 0)})</span><br>`;
    }
    const orderMachineLines = getMachineLines(order);
    orderMachineLines.forEach(line => {
        infoText += `<span style="display:inline-block; margin-bottom:6px;">${escapeHTML(line.name || 'Makine')}: <strong>${escapeHTML(formatPrintQuantity(line.quantity))} adet</strong> × ${escapeHTML(formatCurrency(line.unitPrice))}</span><br>`;
    });
    const orderItems = getQuoteItems(order);
    orderItems.forEach(line => {
        infoText += `<span style="display:inline-block; margin-bottom:6px;">${escapeHTML(line.name)}: <strong>${escapeHTML(line.unit === 'sabit' ? formatCurrency(line.amount) : `${formatPrintQuantity(line.quantity)} ${line.unit}`)}</strong>${line.unit === 'sabit' ? '' : ` × ${escapeHTML(formatCurrency(line.unitPrice))}`}</span><br>`;
    });
    if (orderItems.length) getOrderStockParts(order).forEach(part => {
        const stock = getDBArray('stoklar').find(item => String(item.id) === String(part.stokId));
        const usage = getOrderStockUsage(part);
        if (stock && usage) infoText += `<span style="color:var(--primary);">${escapeHTML(getStockDisplayCode(stock))} ${escapeHTML(stock.cinsi || '-')} (${escapeHTML(stock.mm || '-')}mm)</span> &nbsp;&mdash;&nbsp; ${part.stokDusuldu ? 'Stoktan düşülen' : 'Düşülecek stok'}: <strong style="color:var(--warning);">${escapeHTML(`${formatPrintQuantity(usage.quantity)} ${usage.unit}`)}</strong><br>`;
    });
    const materialTitle = document.getElementById('history-material-title');
    if (materialTitle) materialTitle.textContent = orderItems.length ? 'Yapılan İşler ve Malzeme' : (orderMachineLines.length ? 'Makineler' : 'Malzeme Bilgisi');
    
    if (order.stokId && order.stokId !== "0") {
        const stok = db.stoklar.find(s => s.id == order.stokId);
        if (stok) {
            const stockUsage = order.islemTipi === 'hammadde'
                ? `${order.kgAmount || 0} KG`
                : `${order.stokQty || 0} Adet/Plaka`;
            infoText += `<span style="color:var(--primary);">${escapeHTML(stok.cinsi || '-')} (${escapeHTML(stok.mm || '-')}mm)</span> &nbsp;&mdash;&nbsp; Ebat: ${escapeHTML(stok.ebat || '-')} &nbsp;&mdash;&nbsp; Düşülecek Stok: <strong style="color:var(--warning);">${escapeHTML(stockUsage)}</strong> ${stok.sahibiTipi === 'musteri' ? '<span class="badge" style="background:rgba(233,196,106,0.2); color:var(--warning);">Emanet</span>' : ''}`;
        }
    }
    
    const timeText = getOrderTimeSummary(order), dueText = normalizeOrderDueDate(order.terminTarihi);
    if (dueText) infoText += `<br><span>Teslim tarihi: <strong>${escapeHTML(dueText)}</strong> · ${escapeHTML(getOrderDue(order).label)}</span>`;
    if (timeText) infoText += `<br><span>Makine süresi: ${escapeHTML(timeText)}</span>`;
    if (infoText !== '') {
        matDetailsText.innerHTML = infoText;
        matInfoContainer.style.display = 'block';
    } else {
        matInfoContainer.style.display = 'none';
    }

    let historyHTML = '';
    
    if (order.statusHistory && order.statusHistory.length > 0) {
        historyHTML = order.statusHistory.map(h => `
            <tr>
                <td style="color:var(--text-muted);">${escapeHTML(h.date || '-')}</td>
                <td>${getOrderStatusBadge(h.status || '-')}</td>
            </tr>
        `).join('');
    } else {
        // Fallback for old orders without history tracking
        historyHTML = `
            <tr>
                <td style="color:var(--text-muted);">${escapeHTML(order.tarih || '-')}</td>
                <td><span class="badge warning">Onaylandı</span></td>
            </tr>
            <tr>
                <td style="color:var(--text-muted);">${formatTRDate()}</td>
                <td>${getOrderStatusBadge(order.durum, ' (Güncel)')}</td>
            </tr>
        `;
    }

    document.getElementById('history-tbody').innerHTML = historyHTML;
    openModal('modal-order-history');
}

function getPendingOrderStock(stockParts) {
    return stockParts.filter(part => !part.stokDusuldu).map(part => ({ part, usage: getOrderStockUsage(part) })).filter(entry => entry.usage);
}

// Why an order cannot move to a status; empty when it can. Nothing is changed here.
function getOrderStatusChangeError(order, newStatus) {
    const oldStatus = order.durum || 'Beklemede';
    const allowedTransitions = ORDER_STATUS_TRANSITIONS[oldStatus] || [];
    if (!allowedTransitions.includes(newStatus)) return `"${getOrderStatusLabel(oldStatus)}" adımından "${getOrderStatusLabel(newStatus)}" adımına geçilemez.`;

    const movingToDelivered = newStatus === 'Teslim Edildi' && oldStatus !== 'Teslim Edildi';
    const cancellingOrder = newStatus === 'İptal';

    if (cancellingOrder && getActiveSheetCutForOrder(order.id)) return 'Bu işin kalan parçaları kayıtlı. Önce Kesim Geçmişi bölümünden kesimi geri alın.';
    if (cancellingOrder) {
        const linkedInvoice = getDBArray('faturalar').find(fatura => String(fatura.orderId) === String(order.id));
        if (linkedInvoice) return `Bu iş emrine ${linkedInvoice.faturaNo || 'bir fatura'} bağlı. İş emrini iptal etmeden önce bağlı faturayı Faturalar bölümünden silin veya iptal edin.`;
    }

    // Every sheet the order still has to take; all of them are checked before anything is changed.
    const stockParts = getOrderStockParts(order);
    const pendingParts = movingToDelivered ? getPendingOrderStock(stockParts) : [];
    for (const { part, usage } of pendingParts) {
        const stok = db.stoklar.find(s => s.id == part.stokId);
        if (stok) {
            const deductQty = usage.quantity;
            const deductField = usage.field;
            if (stok.originCutId && (deductField !== 'miktar' || !Number.isInteger(deductQty))) return 'Kalan parçalar tam adetle kullanılır. Bölmek için Kesim / Kalan Parça işlemini kullanın.';
            const availableQty = getAvailableStockQuantity(stok, deductField, order.id);
            const physicalQty = Number(stok[deductField]) || 0;
            const reservedForOthers = getReservedStockQuantity(stok.id, deductField, order.id);
            const unitLabel = usage.unit;
            if (deductQty > availableQty) {
                return `Stok yetersiz${stockParts.length > 1 ? ` (${getStockDisplayCode(stok)})` : ''}: Bu iş için ${deductQty} ${unitLabel} gerekiyor. Stokta ${physicalQty}, diğer işlere ayrılan ${reservedForOthers}, boşta ${availableQty} ${unitLabel}.`;
            }
        }
    }
    return '';
}

// Moves an order to a status with its account and stock effects, without reading a form or saving.
// Returns the effects, or null after telling the user why the order was left as it was.
function applyOrderStatusChange(order, newStatus, { reflectToCari = false, tracking = null, date = '' } = {}) {
    // alert() returns its message box, which must not pass for a list of effects.
    const refuse = message => { alert(message); return null; };
    const oldStatus = order.durum || 'Beklemede';
    const tutar = roundMoney(order.total);
    const isInternalOrder = order.customerId === 'internal';
    const movingToDelivered = newStatus === 'Teslim Edildi' && oldStatus !== 'Teslim Edildi';
    const cancellingOrder = newStatus === 'İptal';
    const stockParts = getOrderStockParts(order);
    const pendingParts = movingToDelivered ? getPendingOrderStock(stockParts) : [];
    if (cancellingOrder && getActiveSheetCutForOrder(order.id)) return refuse('Önce Kesim Geçmişi bölümünden kesimi geri alın.');
    const deductions = [];
    for (const { part, usage } of pendingParts) {
        const stok = db.stoklar.find(s => String(s.id) === String(part.stokId));
        try { deductions.push({ part, stok, usage, secondary: validateStockUsage(stok, usage.field, usage.quantity, order.id) }); }
        catch(error){return refuse(error.message);}
    }
    if(cancellingOrder&&stockParts.some(part=>part.stokDusuldu&&!db.stoklar.some(s=>String(s.id)===String(part.stokId))))return refuse('Stok kaydı eksik; iptal işlemi uygulanmadı.');
    let cariYansitilacak = null;
    if (movingToDelivered && !order.bakiyeCariyeYansitildi && reflectToCari && !isInternalOrder) {
        cariYansitilacak = findCariByReference(order.customerId, order.customerName);
        if (!cariYansitilacak) return refuse(`Cari bulunamadı: ${order.customerName || 'Bilinmeyen müşteri'}\n\nİş emri durumu değiştirilmedi.`);
    }

    let cariIptalEdilecek = null;
    if (cancellingOrder && order.bakiyeCariyeYansitildi === true && !isInternalOrder) {
        cariIptalEdilecek = findCariByReference(order.customerId, order.customerName);
        if (!cariIptalEdilecek) return refuse(`Cari bulunamadı: ${order.customerName || 'Bilinmeyen müşteri'}\n\nİş emri iptal edilmedi; cari etkisi geri alınamadı.`);
    }

    const impacts = [];
    const trackingChanges = applyOrderTracking(order, tracking);
    order.durum = newStatus;
    if (newStatus === 'Hazır') order.hazirTarihi = date ? `${date} ${formatTRDateTime().split(' ')[1]}` : formatTRDateTime();
    else if (newStatus === 'Beklemede') delete order.hazirTarihi;
    if (!order.statusHistory) order.statusHistory = [{ status: oldStatus, date: `${order.tarih} 00:00` }];
    order.statusHistory.push({
        status: newStatus,
        date: `${date || formatTRDate()} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`
    });

    if (movingToDelivered) {
        applyOrderProfitability(order, {}, getProfitabilityStatus(order));
        order.teslimTarihi = date || formatTRDate();
        order.stokRezervasyonKapatmaTarihi = formatTRDateTime();
    }

    if (cariYansitilacak) {
        const hareket = addCariMovement(cariYansitilacak, {
            tip: `İş Emri Borçlandırma (${order.orderNo})`, aciklama: `Durum: ${getOrderStatusLabel(newStatus)}`,
            tutar, bakiyeDegisimi: tutar, orderId: order.id, orderNo: order.orderNo,
            ...(date ? { tarih: `${date} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` } : {}),
            isSuccess: false, isGelir: false
        });
        order.bakiyeCariyeYansitildi = true;
        order.cariIslemId = hareket?.id || null;
        order.cariYansimaTarihi = formatTRDateTime();
        impacts.push({ label: 'Cari', value: tutar });
    }

    const stockImpactLabel = stock => stockParts.length > 1 ? `Stok ${getStockDisplayCode(stock)}` : 'Stok';
    for (const { part, stok, usage, secondary } of deductions) {
        const deductField = usage.field, deductQty = usage.quantity;
        const oncekiStok = Number(stok[deductField]) || 0;
        part.stockTrackingVersion=2;
        if(secondary) {
            const movementId=changeSheetStock(stok,secondary.field,-secondary.quantity,'İş Emri Teslim',order.orderNo);
            if(secondary.field==='kg'){part.stokDusulenKg=secondary.quantity;part.stockKgMovementId=movementId;}
            else{part.stokDusulenPlaka=secondary.quantity;part.stockPlateMovementId=movementId;}
        }
        stok[deductField] = roundMoney(oncekiStok - deductQty);
        part.stokDusuldu = true;
        part.stokDusulenMiktar = deductQty;
        part.stokDusulenAlan = deductField;
        addStokMovement(stok, {
            tip: 'İş Emri Teslim', alan: deductField, miktar: -deductQty,
            onceki: oncekiStok, sonraki: stok[deductField],
            aciklama: `${order.orderNo || 'İş emri'} teslim edildi`, ref: order.orderNo || ''
        });
        impacts.push({ label: stockImpactLabel(stok), value: -deductQty, unit: deductField === 'kg' ? 'KG' : 'adet' });
    }

    if (cancellingOrder && order.bakiyeCariyeYansitildi === true && cariIptalEdilecek) {
        addCariMovement(cariIptalEdilecek, {
            tip: `İş Emri İptal (${order.orderNo})`, aciklama: 'İş emri iptal edildi, borç geri alındı',
            tutar, bakiyeDegisimi: -tutar, orderId: order.id, orderNo: order.orderNo,
            isSuccess: false, isGelir: false
        });
        order.bakiyeCariyeYansitildi = false;
        order.cariIslemId = null;
        impacts.push({ label: 'Cari', value: -tutar });
    }

    for (const part of cancellingOrder ? stockParts.filter(item => item.stokDusuldu === true) : []) {
        const restoreStok = db.stoklar.find(s => s.id == part.stokId);
        if (restoreStok) {
            if (Number(part.stokDusulenKg) > 0) part.stockKgReversalId=changeSheetStock(restoreStok,'kg',part.stokDusulenKg,'İş Emri İptal',order.orderNo);
            if (Number(part.stokDusulenPlaka) > 0) part.stockPlateReversalId=changeSheetStock(restoreStok,'miktar',part.stokDusulenPlaka,'İş Emri İptal',order.orderNo);
            part.stokDusulenPlaka=0;
            part.stokDusulenKg = 0;
            const restoreField = part.stokDusulenAlan || getOrderStockField(part);
            const oncekiStok = Number(restoreStok[restoreField]) || 0;
            const restoreQty = part.stokDusulenMiktar || 0;
            restoreStok[restoreField] = roundMoney(oncekiStok + restoreQty);
            addStokMovement(restoreStok, {
                tip: 'İş Emri İptal', alan: restoreField, miktar: restoreQty,
                onceki: oncekiStok, sonraki: restoreStok[restoreField],
                aciklama: `${order.orderNo || 'İş emri'} iptal edildi, stok geri alındı`, ref: order.orderNo || ''
            });
            impacts.push({ label: stockImpactLabel(restoreStok), value: restoreQty, unit: restoreField === 'kg' ? 'KG' : 'adet' });
        }
        part.stokDusuldu = false;
        part.stokDusulenMiktar = 0;
        part.stokDusulenAlan = '';
    }
    if (cancellingOrder) order.stokRezervasyonKapatmaTarihi = formatTRDateTime();

    addAuditLog('Durum Değişti', 'İş Emri', order.id, `${[order.orderNo || '-', `${getOrderStatusLabel(oldStatus)} -> ${getOrderStatusLabel(newStatus)}`, ...trackingChanges].join(' / ')}`);
    return impacts;
}

window.updateOrderStatus = function() {
    const id = parseInt(document.getElementById('input-order-id').value);
    const newStatus = document.getElementById('input-order-status').value;
    const order = db.isEmirleri.find(o => o.id === id);
    if (!order) return alert('İş emri bulunamadı.');

    const oldStatus = order.durum || 'Beklemede';
    const tracking = newStatus === 'İptal' ? null : readOrderTrackingForm(order);
    if (tracking?.error) return alert(tracking.error);
    if (oldStatus === newStatus) {
        const changes = applyOrderTracking(order, tracking);
        closeModal('modal-order-status');
        if (!changes.length) return;
        addAuditLog('Güncellendi', 'İş Emri', order.id, `${order.orderNo || '-'} / ${changes.join(' / ')}`);
        saveDB();
        renderOrders();
        showToast({ type: 'success', title: `${order.orderNo || 'İş emri'} güncellendi`, message: changes.join(' · ') });
        return;
    }
    const changeError = getOrderStatusChangeError(order, newStatus);
    if (changeError) return alert(changeError);
    const isInternalOrder = order.customerId === 'internal';
    const movingToDelivered = newStatus === 'Teslim Edildi' && oldStatus !== 'Teslim Edildi';

    const completeStatusUpdate = reflectToCari => {
        if (quickSaleSaving || sheetCutSaving || !getDBArray('isEmirleri').includes(order) || (order.durum || 'Beklemede') !== oldStatus) return alert('Kayıt değişti. İş emrini yeniden açın.');
        const impacts = applyOrderStatusChange(order, newStatus, { reflectToCari, tracking });
        if (!impacts) return;
        saveDB();
        renderStoklar();
        closeModal('modal-order-status');
        showImpactSummary(`${order.orderNo || 'İş emri'}: ${getOrderStatusLabel(newStatus)}`, impacts, {
            message: impacts.length ? 'İş emri ve bağlı kayıtlar güncellendi.' : 'İş emri durumu güncellendi; cari, kasa veya stok etkisi oluşmadı.',
            actions: [
                ...(newStatus === 'Hazır' || movingToDelivered ? [{ label: 'Teslim fişi hazırla', onClick: () => openDeliverySlip(order.id) }] : []),
                { label: 'Bağlı kayıtları aç', onClick: () => openOrderHistory(order.id) }
            ]
        });
    };

    if (movingToDelivered && !order.bakiyeCariyeYansitildi && !isInternalOrder) {
        confirmAction(`Müşterinin (${order.customerName}) cari hesabına ${formatCurrency(order.total)} borç eklensin mi?`,
            () => completeStatusUpdate(true), {
                title: 'Teslimatın Cari Etkisi',
                confirmLabel: 'Cariye Yansıt',
                // Vazgeç / Escape leave the order untouched; delivering without a debit is an explicit choice.
                cancelLabel: 'Vazgeç',
                alternateLabel: 'Yansıtmadan Teslim Et',
                danger: false,
                onAlternate: () => completeStatusUpdate(false)
            });
        return;
    }
    completeStatusUpdate(false);
}

let quoteMachineLineSeq = 0;

function getQuoteMachineLineHTML(line = {}) {
    const id = `quote-machine-${++quoteMachineLineSeq}`;
    const byCost = line.mode === 'cost';
    const value = field => line[field] === undefined || line[field] === null ? '' : escapeHTML(line[field]);
    // A fixed-price line keeps no costs; switching it to cost mode starts from the default labour rate.
    const costValue = field => byCost ? value(field) : '';
    const laborRate = byCost ? value('laborRate') : escapeHTML(getProfitabilitySettings().iscilikSaatMaliyeti);
    const numberInput = (field, label, attributes, current) => `<div class="form-group"><label for="${id}-${field}">${label}</label><input type="number" id="${id}-${field}" class="form-control" data-field="${field}"${['unitPrice', 'partsCost', 'laborRate'].includes(field) ? ' data-money="true"' : ''} ${attributes} value="${current}" oninput="calculateQuote()"></div>`;
    return `<div class="quote-machine-line" data-machine-line>
        <div class="quote-machine-line-head">
            <span class="quote-machine-line-index" aria-hidden="true"></span>
            <div class="form-group quote-machine-name"><label for="${id}-name">Makine adı</label><input type="text" id="${id}-name" class="form-control" data-field="name" maxlength="120" placeholder="Örn: Paketleme makinesi" value="${value('name')}" oninput="calculateQuote()"></div>
            ${numberInput('quantity', 'Adet', 'min="1" step="1"', line.quantity === undefined ? '1' : value('quantity'))}
            <div class="form-group"><label for="${id}-mode">Fiyat modu</label><select id="${id}-mode" class="form-control" data-field="mode" onchange="updateQuoteMachineMode(this)"><option value="fixed"${byCost ? '' : ' selected'}>Sabit fiyat</option><option value="cost"${byCost ? ' selected' : ''}>Maliyetten hesapla</option></select></div>
            <button type="button" class="quote-machine-remove" onclick="removeQuoteMachineLine(this)" aria-label="Makine satırını sil" title="Satırı sil"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
        </div>
        <div class="quote-machine-prices" data-mode-panel="fixed"${byCost ? ' hidden' : ''}>
            ${numberInput('unitPrice', 'Birim fiyat (₺, KDV hariç)', 'min="0" step="0.01" placeholder="Örn: 250000"', value('unitPrice'))}
        </div>
        <div class="quote-machine-prices is-cost" data-mode-panel="cost"${byCost ? '' : ' hidden'}>
            ${numberInput('partsCost', 'Malzeme ve parça (₺)', 'min="0" step="0.01"', costValue('partsCost'))}
            ${numberInput('laborHours', 'İşçilik (saat)', 'min="0" step="0.25"', costValue('laborHours'))}
            ${numberInput('laborRate', 'Saat ücreti (₺)', 'min="0" step="0.01"', laborRate)}
            ${numberInput('marginPercent', 'Kâr (%)', 'min="0" step="0.01"', byCost ? value('marginPercent') : '0')}
        </div>
        <p class="quote-machine-line-total" data-line-output aria-live="polite"></p>
    </div>`;
}

function readQuoteMachineLines() {
    return [...document.querySelectorAll('#quote-machine-lines [data-machine-line]')].map(row => {
        const field = name => row.querySelector(`[data-field="${name}"]`)?.value ?? '';
        const number = name => plainText(field(name)) === '' ? 0 : Number(field(name));
        const money = name => plainText(field(name)) === '' ? 0 : parseTRAmount(field(name));
        return {
            name: plainText(field('name')),
            quantity: number('quantity'),
            mode: field('mode') === 'cost' ? 'cost' : 'fixed',
            unitPrice: money('unitPrice'),
            partsCost: money('partsCost'),
            laborHours: number('laborHours'),
            laborRate: money('laborRate'),
            marginPercent: number('marginPercent')
        };
    });
}

function setQuoteMachineLines(lines = []) {
    const container = document.getElementById('quote-machine-lines');
    if (!container) return;
    container.innerHTML = (lines.length ? lines : [{}]).map(line => getQuoteMachineLineHTML(line)).join('');
    updateQuoteMachineLinePreview();
}

function updateQuoteMachineLinePreview() {
    const lines = readQuoteMachineLines();
    document.querySelectorAll('#quote-machine-lines [data-machine-line]').forEach((row, index) => {
        const indexLabel = row.querySelector('.quote-machine-line-index');
        if (indexLabel) indexLabel.textContent = String(index + 1);
        const output = row.querySelector('[data-line-output]');
        if (!output) return;
        const line = calculateMachineLine(lines[index]);
        const total = `${formatPrintQuantity(line.quantity)} adet × ${formatCurrency(line.unitPrice)} = ${formatCurrency(line.amount)}`;
        output.textContent = line.mode === 'cost'
            ? `Birim maliyet ${formatCurrency(line.unitCost)} + %${line.marginPercent.toLocaleString('tr-TR')} kâr → ${total}`
            : total;
    });
}

window.addQuoteMachineLine = function() {
    const container = document.getElementById('quote-machine-lines');
    if (!container) return;
    container.insertAdjacentHTML('beforeend', getQuoteMachineLineHTML());
    calculateQuote();
    container.querySelector('[data-machine-line]:last-child [data-field="name"]')?.focus();
};

window.removeQuoteMachineLine = function(button) {
    button?.closest('[data-machine-line]')?.remove();
    if (!document.querySelector('#quote-machine-lines [data-machine-line]')) setQuoteMachineLines([]);
    calculateQuote();
};

window.updateQuoteMachineMode = function(select) {
    select?.closest('[data-machine-line]')?.querySelectorAll('[data-mode-panel]').forEach(panel => {
        panel.hidden = panel.dataset.modePanel !== select.value;
    });
    calculateQuote();
};

window.updateQuoteTypeUI = function() {
    const type = document.getElementById('quote-type').value;
    const operationMeta = getQuoteOperationMeta(type);
    const lazerFields = document.getElementById('quote-lazer-fields');
    const kgFields = document.getElementById('quote-kg-fields');
    const descContainer = document.getElementById('quote-desc-container');
    const cutLabel = document.getElementById('summary-cut-label');

    const usesKgPricing = operationMeta.pricing === 'kg';
    const usesMachineLines = operationMeta.pricing === 'lines';
    const usesItems = operationMeta.pricing === 'items';
    lazerFields.style.display = usesKgPricing || usesMachineLines || usesItems ? 'none' : 'flex';
    ['quote-item-fields', 'quote-agreed-group'].forEach(id => { const element = document.getElementById(id); if (element) element.hidden = !usesItems; });
    // The lines are added up while typing, so only the older forms still need the button.
    const calculateButton = document.getElementById('btn-calculate');
    if (calculateButton) calculateButton.hidden = usesItems;
    document.querySelector('.quotation-layout')?.classList.toggle('is-items', usesItems);
    const itemContainer = document.getElementById('quote-item-lines');
    if (usesItems && itemContainer && !itemContainer.children.length) setQuoteItems(itemContainer, []);
    const discountInput = document.getElementById('quote-discount');
    if (discountInput && !usesItems) discountInput.disabled = false;
    kgFields.style.display = usesKgPricing ? 'flex' : 'none';
    const machineFields = document.getElementById('quote-machine-fields');
    if (machineFields) machineFields.hidden = !usesMachineLines;
    if (usesMachineLines && !document.querySelector('#quote-machine-lines [data-machine-line]')) setQuoteMachineLines([]);
    ['quote-material-group', 'quote-material-qty-row'].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.hidden = !!operationMeta.materialHidden;
    });
    const materialSummary = document.getElementById('summary-mat-container');
    if (materialSummary) materialSummary.style.display = operationMeta.materialHidden && !usesItems ? 'none' : 'flex';
    const descriptionInput = document.getElementById('quote-description');
    if (descriptionInput) descriptionInput.placeholder = operationMeta.descriptionPlaceholder || 'Örn: 50 adet flanş kesimi';
    descContainer.style.display = operationMeta.descriptionHidden ? 'none' : 'block';
    cutLabel.textContent = operationMeta.summaryLabel;
    document.getElementById('summary-cut-container').style.display = operationMeta.operationSummaryHidden ? 'none' : 'flex';

    if (usesKgPricing) {
        document.getElementById('label-kg-amount').textContent = operationMeta.kgAmountLabel;
        document.getElementById('label-kg-price').textContent = operationMeta.kgPriceLabel;
    }

    const helper = document.getElementById('quote-pricing-helper');
    if (helper) {
        helper.textContent = operationMeta.helperText || '';
        helper.hidden = !operationMeta.helperText;
    }

    updateQuoteMaterials();
    updateQuoteMaterialPrice(false);
    calculateQuote();
};

window.calculateQuote = function() {
    const type = document.getElementById('quote-type') ? document.getElementById('quote-type').value : 'lazer';
    
    const inputMinutes = document.getElementById('quote-minutes');
    const inputRate = document.getElementById('quote-rate');
    const inputKgAmount = document.getElementById('quote-kg-amount');
    const inputKgPrice = document.getElementById('quote-kg-price');
    
    const selectMaterial = document.getElementById('quote-material');
    const inputMaterialQty = document.getElementById('quote-material-qty');
    const inputDiscount = document.getElementById('quote-discount');
    const selectTax = document.getElementById('quote-tax-rate');
    const operationMeta = getQuoteOperationMeta(type);

    const stokId = selectMaterial && !operationMeta.materialHidden ? selectMaterial.value : "0";
    const stok = db.stoklar.find(s => s.id == stokId);
    
    const readPreviewNumber = (input, fallback = 0) => {
        const raw = input?.value;
        if (raw === undefined || raw === null || plainText(raw) === '') return fallback;
        const value = Number(raw);
        return Number.isFinite(value) ? value : fallback;
    };
    const previewKgPrice = getQuoteMaterialKgPrice(type, stok, document.getElementById('quote-customer')?.value || '');
    const materialCostPerUnit = previewKgPrice === null || !Number.isFinite(previewKgPrice)
        ? getStockPlateCost(stok)
        : roundMoney(Math.max(0, previewKgPrice) * getStockPlateWeight(stok));
    const materialQty = operationMeta.materialHidden ? 0 : readPreviewNumber(inputMaterialQty);
    const discountPercent = readPreviewNumber(inputDiscount);
    const taxRatePercent = readPreviewNumber(selectTax, 20);
    const previewManualKg = getQuoteManualMaterialKg(type, stok);
    const amounts = operationMeta.pricing === 'items' ? calculateItemsQuotePreview() : calculateQuoteAmounts({
        islemTipi: type,
        minutes: readPreviewNumber(inputMinutes),
        rate: readPreviewNumber(inputRate),
        kgAmount: readPreviewNumber(inputKgAmount),
        kgPrice: readPreviewNumber(inputKgPrice),
        materialCostPerUnit,
        stokQty: materialQty,
        materialAmount: previewManualKg !== null && Number.isFinite(previewManualKg) && Number.isFinite(previewKgPrice) && previewKgPrice !== null ? roundMoney(Math.max(0, previewManualKg) * Math.max(0, previewKgPrice)) : null,
        machineLines: operationMeta.pricing === 'lines' ? readQuoteMachineLines() : [],
        discountPercent,
        taxRate: taxRatePercent
    });
    if (operationMeta.pricing === 'lines') updateQuoteMachineLinePreview();
    const {
        operationCost,
        materialCost,
        discountAmount,
        subTotal,
        tax,
        total
    } = amounts;

    if(document.getElementById('summary-cut')) document.getElementById('summary-cut').textContent = formatCurrency(operationCost);
    if(document.getElementById('summary-mat')) document.getElementById('summary-mat').textContent = formatCurrency(materialCost);
    // Lines without a stock link are all counted as work; the material row appears once a stock sheet is used.
    if (operationMeta.pricing === 'items') document.getElementById('summary-mat-container').style.display = materialCost > 0 ? 'flex' : 'none';
    if(document.getElementById('summary-discount')) document.getElementById('summary-discount').textContent = `−${formatCurrency(discountAmount)}`;
    const discountRow = document.getElementById('summary-discount-container');
    if (discountRow) discountRow.hidden = !(discountAmount > 0);
    if(document.getElementById('summary-sub')) document.getElementById('summary-sub').textContent = formatCurrency(subTotal);
    if(document.getElementById('summary-tax')) document.getElementById('summary-tax').textContent = formatCurrency(tax);
    if(document.getElementById('summary-tax-label')) document.getElementById('summary-tax-label').textContent = `KDV (%${taxRatePercent}):`;
    if(document.getElementById('summary-total')) document.getElementById('summary-total').textContent = formatCurrency(total);
};
