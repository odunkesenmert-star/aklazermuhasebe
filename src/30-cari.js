// AK LAZER ERP — Cari kartlar, cari hareketleri, cari geçmişi, ekstre ve mutabakat.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// One reading of the balance sign everywhere: positive = the account owes us, negative = we owe the account.
function getCariBalanceStatusLabel(balance) {
    const value = roundMoney(Number(balance) || 0);
    if (value > 0) return 'Borçlu (tahsil edilecek)';
    if (value < 0) return 'Alacaklı (ödenecek)';
    return 'Temiz';
}

function updateCariStatus(cari) {
    if (!cari) return;
    if (cari.bakiye > 0) cari.durum = 'Müşteri Borçlu';
    else if (cari.bakiye < 0) cari.durum = 'Müşteri Alacaklı';
    else cari.durum = 'Temiz';
}

function findCariByReference(cariId, fallbackName = '', database = db) {
    const cariler = database?.cariler || [];
    if (cariId != null && String(cariId).trim() !== '' && cariId !== 'internal') {
        // An explicit ID must never silently fall back to another account's name.
        return cariler.find(c => String(c.id) === String(cariId)) || null;
    }

    const normalizedName = normalizeLookupText(fallbackName);
    if (!normalizedName) return null;
    const matches = cariler.filter(c => normalizeLookupText(c.adi) === normalizedName);
    return matches.length === 1 ? matches[0] : null;
}

function cariRecordMatches(record, cari) {
    if (!record || !cari) return false;
    const referenceId = record.cariId != null && String(record.cariId).trim() !== ''
        ? record.cariId : record.customerId;
    if (referenceId != null && String(referenceId).trim() !== '') {
        return String(referenceId) === String(cari.id);
    }
    const referenceName = record.firma || record.customerName || '';
    return findCariByReference(referenceId, referenceName)?.id === cari.id;
}

function addCariMovement(cari, movement) {
    if (!cari) return null;

    const delta = roundMoney(movement.bakiyeDegisimi);
    cari.bakiye = roundMoney((Number(cari.bakiye) || 0) + delta);
    updateCariStatus(cari);

    const transaction = {
        id: movement.id || createRecordId(),
        movementNo: generateSerialNo('hareket'),
        tarih: movement.tarih || new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        cariId: cari.id,
        firma: cari.adi,
        tip: movement.tip,
        aciklama: movement.aciklama || '',
        sheetPurchase: movement.sheetPurchase || null,
        sheetPurchasePaymentFor: movement.sheetPurchasePaymentFor || null,
        quickSaleId: movement.quickSaleId || null,
        quickSaleNo: movement.quickSaleNo || '',
        faturaNo: movement.faturaNo || '',
        orderId: movement.orderId || null,
        orderNo: movement.orderNo || '',
        faturaId: movement.faturaId || null,
        paymentInvoiceId: movement.paymentInvoiceId || null,
        tutar: Math.abs(roundMoney(movement.tutar ?? delta)),
        bakiyeDegisimi: delta,
        isSuccess: !!movement.isSuccess,
        isGelir: !!movement.isGelir,
        ek: movement.ek || null,
        reversalOf: movement.reversalOf || null,
        reversedBy: movement.reversedBy || null,
        correctionOf: movement.correctionOf || null,
        correctedBy: movement.correctedBy || null,
        correctionReversal: !!movement.correctionReversal
    };

    db.islemler.push(transaction);
    return transaction;
}

function matchesCariSearch(cari, search) {
    if (!search) return true;
    return normalizeSearchText(cari.adi).includes(search) || normalizeSearchText(codeSearchText(cari)).includes(search);
}

function getFilteredCarilerForReport() {
    // Turkish-aware: "istanbul" finds "İSTANBUL", "isik" finds "IŞIK". The screen list uses the same match.
    const search = normalizeSearchText(document.getElementById('cari-search')?.value || '');
    let cariler = getDBArray('cariler').filter(c => matchesCariSearch(c, search));

    if (cariTabFilter === 'alacakli') {
        cariler = cariler.filter(c => c.bakiye > 0);
    } else if (cariTabFilter === 'borclu') {
        cariler = cariler.filter(c => c.bakiye < 0);
    }

    return cariler;
}

function getCariStatementDate(line) {
    return line.faturaTarihi || line.tarih || '-';
}

function getAccountPrintDateRange() {
    const startValue = document.getElementById('account-print-date-start')?.value || '';
    const endValue = document.getElementById('account-print-date-end')?.value || '';
    return {
        startValue,
        endValue,
        startDate: parseDateInputValue(startValue, false),
        endDate: parseDateInputValue(endValue, true)
    };
}

window.updateAccountDateRangeUI = function(activePreset = '') {
    const labelEl = document.getElementById('account-print-date-label');
    const range = getAccountPrintDateRange();
    if (labelEl) {
        labelEl.textContent = (!range.startValue && !range.endValue)
            ? 'Tüm tarihler yazdırılır.'
            : `Yazdırma aralığı: ${formatDateRangeLabel(range)}`;
    }
    document.querySelectorAll('.account-date-panel-main .account-date-preset').forEach(btn => {
        btn.classList.toggle('active', !!activePreset && btn.getAttribute('onclick')?.includes(`'${activePreset}'`));
    });
    refreshDateInputDisplay();
    updateFilterPanelIndicator(document.querySelector('.account-date-panel-main'));
};

window.clearAccountPrintDateRange = function() {
    const startEl = document.getElementById('account-print-date-start');
    const endEl = document.getElementById('account-print-date-end');
    if (startEl) startEl.value = '';
    if (endEl) endEl.value = '';
    updateAccountDateRangeUI('all');
};

window.setAccountPrintDatePreset = function(preset) {
    if (preset === 'all') {
        clearAccountPrintDateRange();
        return;
    }

    const { start, end } = getDatePresetRange(preset);

    const startEl = document.getElementById('account-print-date-start');
    const endEl = document.getElementById('account-print-date-end');
    if (startEl) startEl.value = toDateInputValue(start);
    if (endEl) endEl.value = toDateInputValue(end);
    updateAccountDateRangeUI(preset);
};

function isDateInRange(dateValue, range) {
    if (!range?.startDate && !range?.endDate) return true;
    const date = parseTRDate(dateValue);
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return true;
    if (range.startDate && date < range.startDate) return false;
    if (range.endDate && date > range.endDate) return false;
    return true;
}

function formatPercentLabel(value) {
    if (value === null || value === undefined || value === '') return '-';
    const number = Number(value);
    if (!Number.isFinite(number)) return '-';
    return `%${number.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;
}

function getOrderStatementAmounts(order) {
    const total = roundMoney(order.total || 0);
    const discountPercent = Number.isFinite(Number(order.discountPercent)) ? Number(order.discountPercent) : 0;
    const discountAmount = roundMoney(order.discountAmount || 0);
    const taxRate = Number.isFinite(Number(order.taxRate)) ? Number(order.taxRate) : null;
    const tax = roundMoney(order.tax || 0);

    let subTotal = Number.isFinite(Number(order.subTotal)) ? roundMoney(order.subTotal) : null;
    if (subTotal === null) {
        subTotal = tax > 0 ? roundMoney(total - tax) : total;
    }

    const gross = Number.isFinite(Number(order.subTotalBeforeDiscount))
        ? roundMoney(order.subTotalBeforeDiscount)
        : roundMoney(subTotal + discountAmount);

    return { gross, discountPercent, discountAmount, subTotal, taxRate, tax, total };
}

// Order charges are found by id, or for older entries by the order number written into the movement.
function isOrderChargeMovement(movement, order) {
    if (!movement || !order || isIncomeMovement(movement)) return false;
    if (movement.orderId != null && String(movement.orderId).trim() !== '') return String(movement.orderId) === String(order.id);
    if (!order.orderNo) return false;
    if (movement.orderNo) return movement.orderNo === order.orderNo;
    const tip = normalizeLookupText(movement.tip);
    return (tip.startsWith('iş emri borçlandırma') || tip.startsWith('iş emri iptal')) && String(movement.tip || '').includes(`(${order.orderNo})`);
}

// An order belongs on the statement only when the account was really charged for it:
// "Yansıtmadan Teslim Et" and cancelled orders never reached the balance.
function getOrderStatementCharge(order, cariMovements) {
    const charges = cariMovements.filter(movement => isOrderChargeMovement(movement, order));
    const net = roundMoney(charges.reduce((sum, movement) => sum + (Number(movement.bakiyeDegisimi) || 0), 0));
    const firstDebit = charges
        .filter(movement => Number(movement.bakiyeDegisimi) > 0)
        .sort((a, b) => parseTRDate(a.tarih) - parseTRDate(b.tarih))[0];
    const charged = order.durum !== 'İptal' && (order.bakiyeCariyeYansitildi === true || order.faturaKesildi === true || net > 0);
    return { charged, date: firstDebit?.tarih || '' };
}

function getCariStatementLines(cari) {
    const matchesCari = item => cariRecordMatches(item, cari);
    const cariMovements = getDBArray('islemler').filter(matchesCari);

    const orderLines = getDBArray('isEmirleri')
        .filter(order => matchesCari(order) && Number(order.total || 0) > 0)
        .map(order => ({ order, charge: getOrderStatementCharge(order, cariMovements) }))
        .filter(({ charge }) => charge.charged)
        .map(({ order, charge }) => {
            const amounts = getOrderStatementAmounts(order);
            return {
                source: 'order',
                sourceId: order.id,
                id: `order-${order.id}`,
                // The sale is dated when the account was charged, not when the order was opened.
                tarih: charge.date || order.faturaTarihi || order.teslimTarihi || order.tarih || '-',
                belge: order.faturaNo ? `Fatura ${order.faturaNo}` : (order.orderNo || 'İş Emri'),
                faturaNo: order.faturaNo || '',
                orderNo: order.orderNo || '',
                aciklama: order.description || (order.islemTipi === 'hammadde' ? `${order.kgAmount || 0} KG hammadde satışı` : 'Teslim edilen iş'),
                ...amounts
            };
        });

    const linkedOrderIds = new Set(orderLines
        .map(line => String(line.id).replace('order-', ''))
        .filter(Boolean));

    const invoiceLines = getDBArray('faturalar')
        .filter(fatura =>
            fatura.tur === 'kesilen' &&
            matchesCari(fatura) &&
            !(fatura.orderId && linkedOrderIds.has(String(fatura.orderId)))
        )
        .map(fatura => {
            const total = roundMoney(fatura.tutar || 0);
            return {
                source: 'invoice',
                sourceId: fatura.id,
                id: `invoice-${fatura.id}`,
                tarih: fatura.tarih || '-',
                belge: fatura.faturaNo ? `Fatura ${fatura.faturaNo}` : 'Kesilen Fatura',
                faturaNo: fatura.faturaNo || '',
                orderNo: fatura.orderNo || '',
                aciklama: fatura.aciklama || 'Kesilen fatura',
                gross: total,
                discountPercent: null,
                discountAmount: 0,
                subTotal: total,
                taxRate: null,
                tax: 0,
                total
            };
        });

    return [...orderLines, ...invoiceLines].sort((a, b) => {
        const dateDiff = parseTRDate(getCariStatementDate(a)) - parseTRDate(getCariStatementDate(b));
        if (dateDiff !== 0) return dateDiff;
        return String(a.belge).localeCompare(String(b.belge), 'tr');
    });
}

function getCariCollectionTotal(cari) {
    return getCariMovementLines(cari, [])
        .filter(movement => movement.delta < 0)
        .reduce((total, collection) => total + roundMoney(collection.tutar || 0), 0);
}

function getCariMovementLines(cari, saleLines = []) {
    const saleOrderIds = new Set(saleLines
        .filter(line => line.source === 'order')
        .map(line => String(line.sourceId)));
    const saleInvoiceIds = new Set(saleLines
        .filter(line => line.source === 'invoice')
        .map(line => String(line.sourceId)));
    const saleOrders = getDBArray('isEmirleri').filter(order => saleOrderIds.has(String(order.id)));

    const cariMovements = getDBArray('islemler')
        .filter(islem => cariRecordMatches(islem, cari));
    // Keep cancellation history in the records, but omit verified, fully offset
    // invoice pairs from the customer statement. Support older unlinked entries.
    const cancelledIds = new Set();
    const activeInvoiceIds = new Set(getDBArray('faturalar').map(invoice => String(invoice.id)));
    for (const cancellation of cariMovements) {
        if (!normalizeLookupText(cancellation.tip).startsWith('fatura silindi') ||
            !cancellation.faturaId || activeInvoiceIds.has(String(cancellation.faturaId))) continue;
        const originals = cariMovements.filter(movement => {
            const type = normalizeLookupText(movement.tip);
            const isInvoice = type.startsWith('kesilen fatura') || type.startsWith('alınan fatura') || type.startsWith('fatura kesildi');
            return isInvoice && (String(movement.id) === String(cancellation.reversalOf) ||
                (movement.faturaId != null ? String(movement.faturaId) === String(cancellation.faturaId) :
                    !!cancellation.faturaNo && movement.faturaNo === cancellation.faturaNo));
        });
        if (originals.length !== 1) continue;
        const original = originals[0];
        if (cancelledIds.has(String(original.id))) continue;
        if (typeof original.bakiyeDegisimi !== 'number' || typeof cancellation.bakiyeDegisimi !== 'number' ||
            roundMoney(original.bakiyeDegisimi + cancellation.bakiyeDegisimi) !== 0) continue;
        cancelledIds.add(String(original.id));
        cancelledIds.add(String(cancellation.id));
    }

    return cariMovements
        .filter(islem => !cancelledIds.has(String(islem.id)))
        .filter(islem => {
            const tip = normalizeLookupText(islem.tip);
            const isCollection = islem.isGelir === true || tip.includes('tahsilat');
            if (isCollection) return true;
            if (islem.orderId && saleOrderIds.has(String(islem.orderId))) return false;
            if (saleOrders.some(order => isOrderChargeMovement(islem, order))) return false;
            if (islem.faturaId && saleInvoiceIds.has(String(islem.faturaId))) return false;
            if (tip.includes('fatura kesildi') || tip.includes('kesilen fatura')) return false;
            // An order charge with no sale line (e.g. the order was later cancelled) stays visible
            // together with its reversal, so the two offset each other instead of inventing a carry-over.
            return true;
        })
        .map(islem => ({
            id: islem.id,
            tarih: islem.tarih || '-',
            tip: islem.tip || 'Cari İşlem',
            aciklama: islem.aciklama || islem.tip || 'Cari işlem',
            movementNo: islem.movementNo || '',
            quickSaleNo: islem.quickSaleNo || '',
            faturaNo: islem.faturaNo || '',
            orderNo: islem.orderNo || '',
            isGelir: islem.isGelir === true,
            reversalOf: islem.reversalOf ?? null,
            tutar: roundMoney(islem.tutar || 0),
            delta: Number.isFinite(Number(islem.bakiyeDegisimi))
                ? roundMoney(islem.bakiyeDegisimi)
                : roundMoney((islem.isGelir === true || normalizeLookupText(islem.tip).includes('tahsilat')) ? -(islem.tutar || 0) : (islem.tutar || 0))
        }))
        .filter(islem => islem.delta !== 0)
        .sort((a, b) => {
            const dateDiff = parseTRDate(a.tarih) - parseTRDate(b.tarih);
            if (dateDiff !== 0) return dateDiff;
            return String(a.id || '').localeCompare(String(b.id || ''), 'tr');
        });
}

// The line label follows what the movement is, not the sign of its amount: for a supplier a purchase
// lowers the balance just like a customer's collection does, yet it is not a collection.
function getStatementMovementType(line) {
    const tip = normalizeLookupText(line.tip);
    const delta = Number(line.delta) || 0;
    if (line.reversalOf != null || tip.includes('iptal') || tip.includes('geri al') || tip.includes('silindi')) return 'İptal / Düzeltme';
    if (line.isGelir === true || tip.includes('tahsilat')) return 'Tahsilat';
    if (tip.includes('ödeme')) return 'Ödeme';
    if (tip.includes('alım') || tip.includes('alınan fatura') || tip.includes('alis') || tip.includes('alış')) return 'Alım';
    if (tip.includes('iş emri borçlandırma') || tip.includes('satış')) return 'Satış';
    return delta < 0 ? 'Cari Alacak' : 'Cari Borç';
}

function getCariLedgerLines(cari, saleLines, currentBalance, dateRange = null) {
    const movementLines = getCariMovementLines(cari, saleLines);
    const allLedgerLines = [
        ...saleLines.map(line => ({
            id: line.id,
            code: line.quickSaleNo || line.faturaNo || line.orderNo || `SAT-${String(line.sourceId || '').slice(-6) || 'KAYIT'}`,
            date: getCariStatementDate(line),
            type: 'Satış',
            description: line.aciklama || 'Satış',
            debit: roundMoney(line.total || 0),
            credit: 0,
            delta: roundMoney(line.total || 0),
            discountPercent: line.discountPercent,
            discountAmount: line.discountAmount,
            taxRate: line.taxRate,
            tax: line.tax
        })),
        ...movementLines.map(line => {
            const isCredit = line.delta < 0;
            return {
                id: `movement-${line.id}`,
                code: line.quickSaleNo || line.faturaNo || line.orderNo || line.movementNo || `HRK-${String(line.id || '').slice(-6) || 'KAYIT'}`,
                date: line.tarih || '-',
                type: getStatementMovementType(line),
                description: line.aciklama || line.tip || 'Cari işlem',
                debit: isCredit ? 0 : Math.abs(roundMoney(line.delta || line.tutar || 0)),
                credit: isCredit ? Math.abs(roundMoney(line.delta || line.tutar || 0)) : 0,
                delta: roundMoney(line.delta || 0),
                discountPercent: null,
                discountAmount: 0,
                taxRate: null,
                tax: 0
            };
        })
    ].sort((a, b) => {
        const dateDiff = parseTRDate(a.date) - parseTRDate(b.date);
        if (dateDiff !== 0) return dateDiff;
        return String(a.id || '').localeCompare(String(b.id || ''), 'tr');
    });

    const ledgerDelta = roundMoney(allLedgerLines.reduce((sum, line) => sum + roundMoney(line.delta || 0), 0));
    const openingBalance = roundMoney((currentBalance || 0) - ledgerDelta);
    const priorDelta = roundMoney(allLedgerLines
        .filter(line => dateRange?.startDate && parseTRDate(line.date) < dateRange.startDate)
        .reduce((sum, line) => sum + roundMoney(line.delta || 0), 0));
    const visibleOpeningBalance = roundMoney(openingBalance + priorDelta);
    const selectedLines = allLedgerLines.filter(line => isDateInRange(line.date, dateRange));
    const allById = new Map(allLedgerLines.map(line => [String(line.id), line]));
    const movementsById = new Map(getDBArray('islemler').map(item => [String(item.id), item]));
    const hiddenIds = new Set();
    const replacements = new Map();
    const parents = new Map();
    const rootOf = id => {
        if (!parents.has(id)) parents.set(id, id);
        if (parents.get(id) !== id) parents.set(id, rootOf(parents.get(id)));
        return parents.get(id);
    };
    const join = (left, right) => parents.set(rootOf(right), rootOf(left));
    // Join only reciprocal, amount-offsetting audit links. A later correction
    // can itself be corrected, so project the whole chain for the print period.
    for (const original of movementsById.values()) {
        if (original.reversedBy == null) continue;
        const reversal = movementsById.get(String(original.reversedBy));
        if (!reversal || String(reversal.reversalOf) !== String(original.id)) continue;
        const originalLine = allById.get(`movement-${original.id}`);
        const reversalLine = allById.get(`movement-${reversal.id}`);
        if (!originalLine || !reversalLine || roundMoney(originalLine.delta + reversalLine.delta) !== 0) continue;
        join(String(originalLine.id), String(reversalLine.id));
        const corrected = movementsById.get(String(original.correctedBy));
        const correctedLine = corrected && allById.get(`movement-${corrected.id}`);
        if (correctedLine && corrected.correctionOf != null &&
            String(corrected.correctionOf) === String(original.id) &&
            String(reversal.correctedBy) === String(corrected.id)) join(String(originalLine.id), String(correctedLine.id));
    }
    const selectedGroups = new Map();
    for (const line of selectedLines) {
        if (!parents.has(String(line.id))) continue;
        const root = rootOf(String(line.id));
        if (!selectedGroups.has(root)) selectedGroups.set(root, []);
        selectedGroups.get(root).push(line);
    }
    for (const group of selectedGroups.values()) {
        if (group.length < 2) continue;
        const delta = roundMoney(group.reduce((sum, line) => sum + line.delta, 0));
        group.forEach(line => hiddenIds.add(String(line.id)));
        if (delta === 0) continue;
        const anchor = [...group].reverse().find(line => !movementsById.get(String(line.id).slice(9))?.reversalOf) || group[group.length - 1];
        const startsInRange = group.some(line => {
            const movement = movementsById.get(String(line.id).slice(9));
            return movement && !movement.reversalOf && !movement.correctionOf;
        });
        hiddenIds.delete(String(anchor.id));
        replacements.set(String(anchor.id), {
            ...anchor,
            description: startsInRange ? anchor.description : 'Tahsilat / ödeme düzeltmesi',
            type: startsInRange ? anchor.type : 'Düzeltme',
            debit: delta > 0 ? delta : 0,
            credit: delta < 0 ? Math.abs(delta) : 0,
            delta
        });
    }
    let ledgerLines = selectedLines.filter(line => !hiddenIds.has(String(line.id)))
        .map(line => replacements.get(String(line.id)) || line);
    const selectedDelta = roundMoney(selectedLines.reduce((sum, line) => sum + line.delta, 0));
    const projectedDelta = roundMoney(ledgerLines.reduce((sum, line) => sum + line.delta, 0));
    if (selectedDelta !== projectedDelta) ledgerLines = selectedLines;

    if (Math.abs(visibleOpeningBalance) >= 0.01) {
        ledgerLines.unshift({
            id: 'opening-balance',
            code: 'DEVİR',
            date: '-',
            type: 'Devir',
            description: dateRange?.startValue ? 'Seçilen tarih öncesi bakiye' : 'Devir Bakiyesi',
            debit: visibleOpeningBalance > 0 ? visibleOpeningBalance : 0,
            credit: visibleOpeningBalance < 0 ? Math.abs(visibleOpeningBalance) : 0,
            delta: visibleOpeningBalance,
            discountPercent: null,
            discountAmount: 0,
            taxRate: null,
            tax: 0
        });
    }

    let runningBalance = 0;
    return ledgerLines.map(line => {
        runningBalance = roundMoney(runningBalance + roundMoney(line.delta || 0));
        return { ...line, balance: runningBalance };
    });
}

// As a reminder it covers the whole account, whatever dates were chosen on the accounts page, and goes without a message.
function printAccountStatement(cariId, { reminder = false } = {}) {
    const cari = getDBArray('cariler').find(c => String(c.id) === String(cariId));
    if (!cari) return alert('Yazdırılacak cari kayıt bulunamadı.');

    const dateRange = reminder ? { startValue: '', endValue: '', startDate: null, endDate: null } : getAccountPrintDateRange();
    if (dateRange.startDate && dateRange.endDate && dateRange.startDate > dateRange.endDate) {
        return alert('Başlangıç tarihi bitiş tarihinden büyük olamaz.');
    }
    const allLines = getCariStatementLines(cari);
    const remainingBalance = roundMoney(cari.bakiye || 0);
    const ledgerLines = getCariLedgerLines(cari, allLines, remainingBalance, dateRange);
    const periodClosingBalance = roundMoney(ledgerLines.length ? (ledgerLines[ledgerLines.length - 1].balance || 0) : 0);
    const totalCollection = roundMoney(ledgerLines
        .reduce((total, line) => total + roundMoney(line.credit || 0), 0));
    const totalDebt = roundMoney(ledgerLines
        .reduce((total, line) => total + roundMoney(line.debit || 0), 0));
    const statementDate = formatTRDate();
    // The closing balance is the balance on the range's last day; say so instead of presenting it as today's.
    const balanceAsOfDate = dateRange.endDate && dateRange.endDate < new Date() ? formatTRDate(dateRange.endDate) : statementDate;
    const isSupplier = (cari.cariTuru || cari.tip) === 'tedarikci';
    const debitHeader = isSupplier ? 'BORÇ (TL)' : 'Borç (TL)';
    const creditHeader = isSupplier ? 'ALACAK (TL)' : 'TAHSİLAT (TL)';
    // Positive balances are the customer's debt to us; negative ones are our debt to them.
    const balanceSide = periodClosingBalance > 0 ? 'borç' : periodClosingBalance < 0 ? 'alacak' : '';
    const balanceTitle = periodClosingBalance > 0 ? 'Kalan Borcunuz' : periodClosingBalance < 0 ? 'Alacağınız' : 'Bakiye';
    const balanceText = formatCurrency(Math.abs(periodClosingBalance));
    const hasOpening = ledgerLines.some(line => line.id === 'opening-balance');
    const emptyRow = `
        <tr>
            <td colspan="5" class="statement-empty">Bu cari için yazdırılacak hareket bulunamadı.</td>
        </tr>
    `;
    const ledgerRows = ledgerLines.map(line => {
        // The customer sees what the line is for; our own movement numbers and account terms stay inside the program.
        const detailParts = [
            ['Cari Borç', 'Cari Alacak', 'Devir'].includes(line.type) ? '' : line.type,
            /^(HRK-|SAT-|DEVİR$)/.test(line.code || '') ? '' : line.code,
            Number(line.taxRate) > 0 ? `KDV ${formatPercentLabel(line.taxRate)}` : '',
            line.discountAmount ? `İndirim ${formatPercentLabel(line.discountPercent)} (-${formatCurrency(line.discountAmount)})` : ''
        ].filter(Boolean);
        return `
        <tr class="${line.id === 'opening-balance' ? 'statement-opening' : ''}">
            <td class="statement-date">${escapeHTML(String(line.date || '-').split(' ')[0])}</td>
            <td>
                <strong class="statement-description-title">${escapeHTML(line.description || line.type || '-')}</strong>
                ${detailParts.length ? `<div class="statement-description-meta">${detailParts.map(part => `<span>${escapeHTML(part)}</span>`).join('<i aria-hidden="true">·</i>')}</div>` : ''}
            </td>
            <td class="number-cell">${line.debit ? escapeHTML(formatCurrency(line.debit)) : '—'}</td>
            <td class="number-cell">${line.credit ? escapeHTML(formatCurrency(line.credit)) : '—'}</td>
            <td class="number-cell statement-balance"><strong>${escapeHTML(formatCurrency(line.balance || 0))}</strong></td>
        </tr>
    `;
    }).join('');

    const contentHTML = `
        ${getPrintBrandHTML('Cari Hesap Ekstresi', getPrintMetaHTML([
            ['Düzenleme', statementDate],
            ['Aralık', formatDateRangeLabel(dateRange)]
        ]), db.ayarlar)}
        ${getPrintPartyHTML('Hesap Sahibi', cari.adi, { ...cari, kodu: '' }, `
            <div class="document-card-label">${escapeHTML(balanceAsOfDate === statementDate ? balanceTitle : `${balanceTitle} (${balanceAsOfDate})`)}</div>
            <div class="statement-balance-value">${escapeHTML(balanceText)}</div>`)}
        <div class="section-heading">
            <h2>Hesap Hareketleri</h2>
        </div>
        <table class="statement-table" aria-label="Cari hesap hareketleri">
            <thead>
                <tr>
                    <th scope="col">Tarih</th>
                    <th scope="col">Açıklama</th>
                    <th scope="col" class="text-right">${debitHeader}</th>
                    <th scope="col" class="text-right">${creditHeader}</th>
                    <th scope="col" class="text-right">Bakiye (TL)</th>
                </tr>
            </thead>
            <tbody>${ledgerLines.length ? ledgerRows : emptyRow}</tbody>
            <tbody class="statement-totals">
                <tr>
                    <th scope="row" colspan="2">GENEL TOPLAM${hasOpening ? ' (DEVİR DAHİL)' : ''}</th>
                    <td class="number-cell">${escapeHTML(formatCurrency(totalDebt))}</td>
                    <td class="number-cell">${escapeHTML(formatCurrency(totalCollection))}</td>
                    <td class="number-cell">${escapeHTML(formatCurrency(periodClosingBalance))}</td>
                </tr>
            </tbody>
        </table>
        ${periodClosingBalance > 0 ? getPrintPaymentBoxHTML() : ''}
        <div class="reconciliation">
            <div class="facts-title">Mutabakat</div>
            <p>Kayıtlarımıza göre ${escapeHTML(balanceAsOfDate)} tarihi itibarıyla ${periodClosingBalance === 0 ? 'hesabınız <strong>kapalıdır (₺0,00)</strong>' : `hesabınız <strong>${escapeHTML(balanceText)} ${escapeHTML(balanceSide)}</strong> bakiyesi vermektedir`}. Mutabık olmadığınız kayıtları 15 gün içinde bildirmenizi rica ederiz; bildirim yapılmazsa bakiye mutabık kabul edilir.</p>
        </div>
        ${getPrintApprovalHTML([
            { label: getCompanyName(), text: 'Ekstreyi düzenleyen', left: 'Kaşe / İmza', right: statementDate },
            { label: 'Cari Hesap Onayı', text: 'Yukarıdaki bakiye ile mutabıkız.', left: 'Yetkili · Kaşe / İmza', right: 'Tarih' }
        ])}
    `;

    // Mostly read on a phone through WhatsApp, so the type is larger than on the other documents.
    openPrintPreview('Cari Hesap Ekstresi', contentHTML, `
        .brand-logo { width: 230px; height: 60px; }
        .company-name { font-size: 13px; }
        .company-contact { font-size: 10.5px; }
        h1 { font-size: 26px; }
        .meta-label { font-size: 8.5px; }
        .meta-value { font-size: 12px; }
        .document-intro-grid { gap: 14px; margin-bottom: 18px; }
        .document-card { padding: 14px 16px; }
        .document-card-label, .facts-title { font-size: 9px; }
        .document-card-value { font-size: 17px; }
        .document-card-detail { font-size: 10.5px; }
        .document-reference { display: flex; flex-direction: column; justify-content: center; border-color: var(--primary); background: var(--primary); text-align: right; }
        .document-reference .document-card-label { color: #c9d9ec; }
        .statement-balance-value { color: #fff; font-size: 25px; font-weight: 700; line-height: 1.15; white-space: nowrap; }
        .section-heading h2 { font-size: 11px; }
        .statement-table { table-layout: fixed; border: 1px solid var(--line); border-collapse: separate; border-spacing: 0; border-radius: 8px; overflow: hidden; font-size: 11.5px; }
        .statement-table th:nth-child(1) { width: 13%; }
        .statement-table th:nth-child(2) { width: 39%; }
        .statement-table th:nth-child(3),
        .statement-table th:nth-child(4),
        .statement-table th:nth-child(5) { width: 16%; }
        .statement-table th, .statement-table td { border: 0; border-bottom: 1px solid var(--line); padding: 10px 9px; vertical-align: middle; }
        .statement-table thead th { background: var(--primary); color: #fff; font-size: 8.8px; letter-spacing: .04em; border-color: var(--primary); }
        .statement-table .number-cell { font-variant-numeric: tabular-nums; }
        .statement-date { white-space: nowrap; }
        .statement-description-title { display: block; color: var(--ink); font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
        .statement-description-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 5px; margin-top: 3px; color: var(--ink-soft); font-size: 9.5px; line-height: 1.4; }
        .statement-description-meta i { font-style: normal; }
        .statement-balance { color: var(--ink); }
        .statement-opening td { background: #edf1f5 !important; }
        .statement-empty { text-align: center; color: var(--muted); padding: 24px; }
        .statement-totals { break-inside: avoid; page-break-inside: avoid; }
        .statement-totals th, .statement-totals td { background: #e8eef5 !important; color: var(--ink); border-top: 2px solid var(--primary); border-bottom: 0; font-size: 11.5px; font-weight: 700; }
        .statement-totals th { font-size: 10px; text-align: right; letter-spacing: 0; }
        .pay-box { margin-top: 16px; padding: 13px 16px; }
        .pay-meta { font-size: 11px; }
        .pay-iban { font-size: 15px; }
        .reconciliation { margin-top: 14px; padding: 0 2px; break-inside: avoid; page-break-inside: avoid; }
        .reconciliation p { margin: 0; color: var(--ink-soft); font-size: 10px; line-height: 1.55; }
        .reconciliation strong { color: var(--primary-dark); }
        .approval-box p { font-size: 10px; }
        .approval-line { font-size: 9px; }
    `, {
        orientation: 'portrait',
        share: {
            phone: cari.tel || cari.telefon || '',
            customerName: cari.adi || '',
            ...(reminder ? { noMessage: true, onShared: () => markDebtReminded(cari.id) } : {}),
            text: `Hesap ekstrenizi iletiyorum.${periodClosingBalance > 0 && balanceAsOfDate === statementDate ? ` Kalan borcunuz: ${balanceText}` : ''}`
        }
    });
}

function printOrderStatement(orderId) {
    const order = getDBArray('isEmirleri').find(o => String(o.id) === String(orderId));
    if (!order) return alert('Yazdırılacak iş emri bulunamadı.');

    const amounts = getOrderStatementAmounts(order);
    const orderDate = order.tarih || formatTRDate();
    const customerCari = findCariByReference(order.customerId, order.customerName);
    const customerName = order.customerName || customerCari?.adi || '-';
    const description = order.description || (order.islemTipi === 'hammadde' ? `${order.kgAmount || 0} KG hammadde satışı` : 'Teslim edilen iş');
    const stock = order.stokId && String(order.stokId) !== '0' ? getDBArray('stoklar').find(item => String(item.id) === String(order.stokId)) : null;
    const quote = getDBArray('teklifler').find(item => String(item.id) === String(order.quoteId));
    const operationMeta = getQuoteOperationMeta(order.islemTipi);
    const material = stock ? `${getStockPrintChips(stock).join(' · ')}${stock.sahibiTipi === 'musteri' ? ' (müşteri malzemesi)' : ''}` : (order.islemTipi === 'hammadde' || operationMeta.materialHidden ? '' : 'Müşteriden');
    const usageText = getOrderStockParts(order).map(getOrderStockUsage).filter(Boolean).map(usage => `${formatPrintQuantity(usage.quantity)} ${usage.unit}`).join(' + ');
    const lineItems = getWorkLineItems(order, description).map(item => ({ ...item }));
    const machineOrder = getMachineLines(order).length > 0 || getQuoteItems(order).length > 0;
    if (!machineOrder && lineItems.length === 1 && !lineItems[0].description && lineItems[0].title !== description) lineItems[0].description = description;
    const deliveredOn = order.teslimTarihi || '';

    const contentHTML = `
        ${getPrintBrandHTML('İş Emri Dökümü', getPrintMetaHTML([
            ['İş Emri No', order.orderNo], ['Tarih', orderDate], ['Durum', order.durum, true], ['Teslim', deliveredOn]
        ]), db.ayarlar, 'Üretim ve teslim')}
        ${getPrintPartyHTML('Müşteri', customerName, customerCari, getPrintFactsHTML('İş Bilgileri', [
            ['İşlem türü', operationMeta.label],
            ['Konu', machineOrder ? getRecordSubject(order) : ''],
            ['Malzeme', material],
            ['Kullanım', usageText],
            ['Kesim süresi', order.islemTipi === 'lazer' && Number(order.minutes) > 0 ? `${formatPrintQuantity(order.minutes)} dk` : ''],
            ['Teklif', quote?.teklifNo || ''],
            ['Teslim süresi', printableText(order.teslimSuresi)],
            ['Planlanan teslim', normalizeOrderDueDate(order.terminTarihi)]
        ]))}
        <div class="section-heading"><h2>Yapılan İşler</h2><span>${lineItems.length} satır</span></div>
        ${getPrintLineItemsHTML(lineItems, 'service-lines')}
        <div class="document-footer-grid">
            <div>${getPrintPaymentBoxHTML(order.orderNo ? `Açıklamaya ${order.orderNo} yazınız.` : '')}</div>
            ${getPrintTotalsHTML(amounts, 'İş emri tutar özeti')}
        </div>
        ${getPrintApprovalHTML([
            { label: 'Teslim Eden', text: getCompanyName(), left: 'Kaşe / İmza', right: deliveredOn || 'Tarih' },
            { label: 'Teslim Alan', text: 'İşi eksiksiz ve hasarsız teslim aldım.', left: 'Yetkili · İmza', right: 'Tarih' }
        ])}
    `;

    openPrintPreview('İş Emri Dökümü', contentHTML, '', {
        share: {
            phone: customerCari?.tel || customerCari?.telefon || '',
            customerName,
            documentNo: order.orderNo || ''
        }
    });
}

function getCariFormPayload(prefix = 'input-cari') {
    const value = suffix => document.getElementById(`${prefix}-${suffix}`)?.value || '';
    return {
        adi: plainText(value('adi')),
        tel: plainText(value('tel')) || '-',
        cariTuru: value('tur') || 'musteri',
        yetkili: plainText(value('yetkili')),
        email: plainText(value('email')).toLocaleLowerCase('tr-TR'),
        adres: plainText(value('adres')),
        vergiDairesi: plainText(value('vergi-dairesi')),
        vergiNo: plainText(value('vergi-no')),
        vadeGun: Math.max(0, parseInt(value('vade'), 10) || 0),
        iban: plainText(value('iban')).replace(/\s+/g, '').toLocaleUpperCase('tr-TR')
    };
}

function setCariFormPayload(prefix, cari = {}) {
    const set = (suffix, value) => {
        const el = document.getElementById(`${prefix}-${suffix}`);
        if (el) el.value = value ?? '';
    };
    set('adi', cari.adi || '');
    set('tel', cari.tel === '-' ? '' : (cari.tel || ''));
    set('tur', cari.cariTuru || 'musteri');
    set('yetkili', cari.yetkili || '');
    set('email', cari.email || '');
    set('adres', cari.adres || '');
    set('vergi-dairesi', cari.vergiDairesi || '');
    set('vergi-no', cari.vergiNo || '');
    set('vade', cari.vadeGun || 0);
    set('iban', cari.iban || '');
}

window.saveCari = function() {
    const unlock = beginModalSubmit('modal-cari');
    if (!unlock) return;
    try {
        const payload = getCariFormPayload('input-cari');
        if (!validateModalFields('modal-cari', [
            { id: 'input-cari-adi', test: value => !!plainText(value), message: 'Firma adı zorunludur.' },
            { id: 'input-cari-email', test: value => !plainText(value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), message: 'Geçerli bir e-posta adresi girin.' }
        ])) return;

        const cari = {
            id: createRecordId(),
            kodu: generateSerialNo('cari'),
            ...payload,
            bakiye: 0,
            ledgerOpeningBalance: 0,
            durum: 'Temiz'
        };
        db.cariler.push(cari);
        addAuditLog('Oluşturuldu', 'Cari', cari.id, `${cari.kodu} / ${cari.adi}`);
        saveDB();
        closeModal('modal-cari');
        renderCariler();
        updateQuoteMaterials();
        setCariFormPayload('input-cari', {});
        showToast({ type: 'success', title: 'Cari oluşturuldu', message: `${payload.adi} hesabı kullanıma hazır.` });
    } catch(e) {
        alert("Cari kaydedilirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
}

window.editCari = function(id) {
    if (getDBArray('cariler').some(c => c.id == id && c.systemRole === 'retail')) return alert('Perakende Müşteri sistem hesabıdır. Satışları Hızlı Satış bölümünden yönetin.');
    const cari = db.cariler.find(c => c.id == id);
    if (!cari) return;

    document.getElementById('input-duzenle-id').value = cari.id;
    setCariFormPayload('input-duzenle', cari);
    document.getElementById('input-duzenle-pasif').checked = !!cari.isPasif;
    
    openModal('modal-cari-duzenle');
}

// Account name copies kept on linked records (movements, orders, quotes, invoices, cheques, plans, stock owners).
// Frozen invoice documents (documentSnapshot) keep the name that was printed.
const CARI_NAME_FIELDS = ['firma', 'customerName', 'sahibi', 'cariAdi', 'musteriAdi'];

function collectCariNamedRecords(cari, oldName) {
    const found = [];
    DB_ARRAY_KEYS.filter(key => key !== 'cariler').forEach(key => {
        getDBArray(key).forEach(record => {
            if (!record || typeof record !== 'object') return;
            const fields = CARI_NAME_FIELDS.filter(field => record[field] === oldName);
            if (!fields.length) return;
            const linkedId = [record.cariId, record.customerId].find(value => value != null && String(value).trim() !== '');
            const linked = linkedId != null ? String(linkedId) === String(cari.id) : cariRecordMatches(record, cari);
            if (linked) fields.forEach(field => found.push({ record, field }));
        });
    });
    return found;
}

window.updateCari = function() {
    const unlock = beginModalSubmit('modal-cari-duzenle', 'Güncelleniyor...');
    if (!unlock) return;
    try {
        const id = document.getElementById('input-duzenle-id').value;
        const payload = getCariFormPayload('input-duzenle');
        const isPasif = document.getElementById('input-duzenle-pasif').checked;
        if (!validateModalFields('modal-cari-duzenle', [
            { id: 'input-duzenle-adi', test: value => !!plainText(value), message: 'Firma adı zorunludur.' },
            { id: 'input-duzenle-email', test: value => !plainText(value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), message: 'Geçerli bir e-posta adresi girin.' }
        ])) return;
        
        const cari = db.cariler.find(c => c.id == id);
        if (cari) {
            if (isPasif && cari.bakiye !== 0) {
                return alert("Dikkat: Bu müşterinin aktif bir bakiyesi (borcu/alacağı) var! Hesap sıfırlanmadan pasife alamazsınız.");
            }

            const oldName = cari.adi;
            // Linked records are found before the rename (by id, or a unique legacy name), so another
            // account with the same name keeps its own records.
            const renamedRecords = oldName !== payload.adi ? collectCariNamedRecords(cari, oldName) : [];

            Object.assign(cari, payload);
            renamedRecords.forEach(({ record, field }) => { record[field] = cari.adi; });
            cari.isPasif = isPasif;
            addAuditLog('Güncellendi', 'Cari', cari.id, `${oldName} -> ${cari.adi} / ${isPasif ? 'Pasif' : 'Aktif'}`);
            saveDB();
            closeModal('modal-cari-duzenle');
            renderCariler();
            updateQuoteMaterials();
        }
    } catch(e) {
        alert("Cari güncellenirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
}

window.deleteCari = function(id) {
    const cari = getDBArray('cariler').find(c => c.id == id);
    if (!cari) return alert('Cari bulunamadı.');

    if (Math.abs(Number(cari.bakiye) || 0) > 0.009) {
        return alert('Bakiyesi bulunan cari silinemez. Önce hesabı kapatın veya cariyi pasife alın.');
    }

    const linkedRecords = [
        ['cari hareketi', getDBArray('islemler').filter(item => item.cariId == id).length],
        ['fatura', getDBArray('faturalar').filter(item => item.cariId == id).length],
        ['iş emri', getDBArray('isEmirleri').filter(item => item.customerId == id).length],
        ['teklif', getDBArray('teklifler').filter(item => item.customerId == id).length],
        ['çek/senet', getDBArray('cekSenetler').filter(item => item.cariId == id).length],
        ['ödeme planı', getDBArray('odemePlanlari').filter(item => item.cariId == id).length],
        ['emanet stok', getDBArray('stoklar').filter(item => item.cariId == id).length],
        ['gider', getDBArray('giderler').filter(item => item.cariId != null && item.cariId !== '' && item.cariId == id).length]
    ].filter(([, count]) => count > 0);

    if (linkedRecords.length) {
        const summary = linkedRecords.map(([label, count]) => `${count} ${label}`).join(', ');
        return alert(`Bu cariye bağlı ${summary} var. Veri bütünlüğü için silinemez; cariyi pasife alın.`);
    }

    confirmAction('Bu müşteri kaydı kalıcı olarak silinsin mi?', () => {
        db.cariler = db.cariler.filter(c => c.id != id);
        addAuditLog('Silindi', 'Cari', cari.id, `${cari.kodu || '-'} / ${cari.adi}`);
        saveDB();
        renderCariler();
        updateQuoteMaterials();
        showToast({ type: 'success', title: 'Cari silindi', message: `${cari.adi} kaydı kaldırıldı.` });
    }, { title: 'Cari Kaydını Sil', confirmLabel: 'Cariyi Sil' });
}

function getCariMovementFormType(islem) {
    const label = String(islem?.tip || '').toLocaleLowerCase('tr-TR');
    if (label.includes('tahsilat')) return 'tahsilat';
    if (label.includes('mal alımı')) return 'mal_alimi';
    if (label.includes('ödeme yaptık')) return 'odeme_yaptik';
    if (label.includes('fatura kesildi')) return 'fatura_kes';
    return '';
}

function canEditCariMovement(islem) {
    if(islem?.sheetPurchase) return !islem.reversedBy;
    const type = getCariMovementFormType(islem);
    return canReverseCariMovement(islem) && ['tahsilat', 'mal_alimi', 'odeme_yaptik'].includes(type);
}

function resetIslemModalState(id, adi) {
    const setValue = (elementId, value = '') => {
        const element = document.getElementById(elementId);
        if (element) element.value = value;
    };
    setValue('input-islem-edit-id');
    setValue('input-islem-cari-id', id);
    setValue('input-islem-firma-adi', adi);
    setValue('input-islem-payment-order-id');
    setValue('input-islem-payment-invoice-id');
    setValue('input-islem-aciklama');
    setValue('input-islem-fatura-no');
    setValue('input-islem-tutar');
    setValue('input-islem-kasa');
    setValue('input-islem-tarih', toDateInputValue(new Date()));
    setValue('input-islem-ek-not');
    resetAttachmentInputs('input-islem-ek', 'input-islem-ek-not');
    resetSheetPurchaseForm();

    const typeSelect = document.getElementById('input-islem-tipi');
    if (typeSelect) {
        [...typeSelect.options].forEach(option => { option.disabled = false; });
        typeSelect.disabled=false;typeSelect.value = 'tahsilat';
    }
    const editNotice = document.getElementById('islem-edit-notice');
    if (editNotice) editNotice.hidden = true;
    const attachmentNote = document.getElementById('islem-existing-attachment-note');
    if (attachmentNote) attachmentNote.hidden = true;
    const saveButton = document.getElementById('btn-islem-save');
    if (saveButton) saveButton.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Kaydet';
}

window.openIslemModal = function(id, adi) {
    if (getDBArray('cariler').some(c => c.id == id && c.systemRole === 'retail')) return openQuickSale();
    resetIslemModalState(id, adi);
    document.getElementById('modal-islem-title').textContent = adi + " - İşlem Ekle";
    const orderSelect = document.getElementById('input-islem-order-id');
    if (orderSelect) {
        orderSelect.value = '';
        renderInvoiceOrderOptions(id);
    }
    populateKasaOptions();
    updateIslemTipiInfo();
    openModal('modal-islem');
}

window.openEditCariMovement = function(id) {
    const original = getDBArray('islemler').find(item => String(item.id) === String(id));
    if (!original) return alert('Düzeltilecek cari hareketi bulunamadı.');
    if(original.sheetPurchase)return openEditSheetPurchase(original);
    if (!canEditCariMovement(original)) {
        const owner = getCariMovementOwner(original);
        return alert(owner
            ? `Bu hareket ${owner} kaydına bağlı. Düzeltmeyi ilgili modülden yapın.`
            : 'Bu hareket düzeltilemez. Geri alınmış veya sistem tarafından oluşturulmuş olabilir.');
    }

    const cari = findCariByReference(original.cariId, original.firma);
    if (!cari) return alert('Cari bulunamadığı için hareket düzeltilemiyor.');
    const type = getCariMovementFormType(original);
    const originalCash = original.kasaHareketId
        ? getDBArray('kasaHareketleri').find(item => String(item.id) === String(original.kasaHareketId))
        : null;
    if (originalCash?.reversedBy) return alert('Bağlı kasa/banka hareketi daha önce geri alındığı için bu kayıt düzeltilemez.');

    openIslemModal(cari.id, cari.adi);
    document.getElementById('input-islem-edit-id').value = original.id;
    document.getElementById('modal-islem-title').textContent = `${cari.adi} - İşlem Düzelt`;
    document.getElementById('input-islem-tipi').value = type;
    document.getElementById('input-islem-aciklama').value = original.aciklama || '';
    document.getElementById('input-islem-tutar').value = roundMoney(original.tutar || 0);
    document.getElementById('input-islem-payment-order-id').value = original.orderId || '';
    populateKasaOptions(originalCash?.kasaId || '');
    document.getElementById('input-islem-kasa').value = originalCash?.kasaId || '';
    document.getElementById('input-islem-ek-not').value = original.ek?.note || '';

    const invoiceOption = document.querySelector('#input-islem-tipi option[value="fatura_kes"]');
    if (invoiceOption) invoiceOption.disabled = true;
    const sheetOption = document.querySelector('#input-islem-tipi option[value="sac_alimi"]');
    if (sheetOption) sheetOption.disabled = true;
    const editNotice = document.getElementById('islem-edit-notice');
    if (editNotice) editNotice.hidden = false;
    const attachmentNote = document.getElementById('islem-existing-attachment-note');
    if (attachmentNote) attachmentNote.hidden = !original.ek;
    const saveButton = document.getElementById('btn-islem-save');
    if (saveButton) saveButton.innerHTML = '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzeltmeyi Kaydet';
    updateIslemTipiInfo();
    // The options renderer also restores unambiguous legacy work-order links.
    if (original.paymentInvoiceId != null) {
        document.getElementById('input-islem-payment-invoice-id').value = original.paymentInvoiceId;
    }
    updatePaymentInvoiceSummary();
    markModalFormClean('modal-islem');
};

function getCurrentIslemCari() {
    const cariId = parseInt(document.getElementById('input-islem-cari-id')?.value || '', 10);
    if (!Number.isFinite(cariId)) return null;
    return getDBArray('cariler').find(c => c.id === cariId) || null;
}

// Back-dated entries keep the time of entry so same-day statement lines stay in recording order.
function getIslemDateTime(value) {
    const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    return `${toTRDateFromInput(value)} ${time}`;
}

function saveCorrectedCariMovement(options = {}) {
    const {
        original, cari, tip, tipText, tutar, bakiyeArtisi,
        aciklama, kasaId, relatedOrder, paymentInvoice, isSuccess, isGelir, ek
    } = options;
    if (!original || !cari) return false;

    const originalCash = original.kasaHareketId
        ? getDBArray('kasaHareketleri').find(item => String(item.id) === String(original.kasaHareketId))
        : null;
    if (original.kasaHareketId && !originalCash) {
        alert('Eski kasa/banka hareketi bulunamadığı için düzeltme yapılamadı.');
        return false;
    }
    if (originalCash?.reversedBy) {
        alert('Eski kasa/banka hareketi daha önce geri alınmış. Düzeltme yapılamadı.');
        return false;
    }

    const originalDelta = roundMoney(Number(original.bakiyeDegisimi) || 0);
    const oldCashDelta = getCashMovementDelta(originalCash);
    const cashBalances = new Map(getDBArray('kasaHesaplari').map(account => [String(account.id), Number(account.bakiye) || 0]));
    const snapshot = {
        cariBalance: Number(cari.bakiye) || 0,
        islemLength: getDBArray('islemler').length,
        cashLength: getDBArray('kasaHareketleri').length,
        auditLength: getDBArray('denetimKayitlari').length,
        reversedBy: original.reversedBy || null,
        correctedBy: original.correctedBy || null,
        cashReversedBy: originalCash?.reversedBy || null
    };

    try {
        const reversal = addCariMovement(cari, {
            tip: `Düzeltme İçin Geri Alma (${original.tip || 'Cari İşlem'})`,
            aciklama: `Hatalı kayıt düzeltme amacıyla ters çevrildi.${original.aciklama ? ` Önceki açıklama: ${original.aciklama}` : ''}`,
            tutar: original.tutar,
            bakiyeDegisimi: -originalDelta,
            isSuccess: false,
            isGelir: false,
            reversalOf: original.id,
            correctionReversal: true
        });
        if (!reversal) throw new Error('Düzeltme için geri alma kaydı oluşturulamadı.');
        original.reversedBy = reversal.id;

        if (originalCash) {
            const cashReversal = reverseCashMovement(originalCash.id, `Cari hareketi düzeltildi: ${original.tip || 'Cari İşlem'}`);
            if (!cashReversal) throw new Error('Eski kasa/banka etkisi geri alınamadı.');
            reversal.kasaHareketId = cashReversal.id;
        }

        const corrected = addCariMovement(cari, {
            tip: tipText,
            aciklama: aciklama || (relatedOrder ? `${relatedOrder.orderNo || 'İş emri'} tahsilatı` : ''),
            tutar,
            bakiyeDegisimi: bakiyeArtisi,
            orderId: relatedOrder?.id || null,
            paymentInvoiceId: paymentInvoice?.id || null,
            orderNo: relatedOrder?.orderNo || '',
            isSuccess,
            isGelir,
            ek,
            correctionOf: original.id
        });
        if (!corrected) throw new Error('Düzeltilmiş cari hareketi oluşturulamadı.');

        let correctedCash = null;
        if (tip === 'tahsilat' || tip === 'odeme_yaptik') {
            correctedCash = addCashMovement(kasaId, {
                tip: tip === 'tahsilat' ? 'giris' : 'cikis',
                tutar,
                aciklama: `${cari.adi} - ${tipText} (Düzeltildi)`,
                kaynak: 'cari-islem-duzeltme',
                refId: corrected.id
            });
            if (!correctedCash) throw new Error('Düzeltilmiş kasa/banka hareketi oluşturulamadı.');
            corrected.kasaHareketId = correctedCash.id;
        }

        original.correctedBy = corrected.id;
        reversal.correctedBy = corrected.id;
        scheduleAttachmentArchive(ek, 'Cari Islemler', cari.adi);
        addAuditLog('Güncellendi', 'Cari İşlem', original.id, `${cari.adi} / ${original.tip || 'Cari İşlem'} ${formatCurrency(original.tutar || 0)} → ${tipText} ${formatCurrency(tutar)}`);
        saveDB();
        closeModal('modal-islem');
        document.getElementById('input-islem-edit-id').value = '';
        resetAttachmentInputs('input-islem-ek', 'input-islem-ek-not');
        renderCariler();
        renderDashboard();
        openCariDetay(cari.id);

        const newCashDelta = getCashMovementDelta(correctedCash);
        const impacts = [{ label: 'Cari', value: roundMoney(bakiyeArtisi - originalDelta) }];
        if (originalCash || correctedCash) impacts.push({ label: 'Kasa', value: roundMoney(newCashDelta - oldCashDelta) });
        showImpactSummary('İşlem düzeltildi', impacts, {
            message: `${formatCurrency(original.tutar || 0)} tutarındaki eski kayıt kapatıldı; ${formatCurrency(tutar)} tutarında düzeltilmiş kayıt oluşturuldu.`
        });
        return true;
    } catch (error) {
        db.islemler.splice(snapshot.islemLength);
        db.kasaHareketleri.splice(snapshot.cashLength);
        db.denetimKayitlari.splice(snapshot.auditLength);
        original.reversedBy = snapshot.reversedBy;
        original.correctedBy = snapshot.correctedBy;
        if (originalCash) originalCash.reversedBy = snapshot.cashReversedBy;
        cari.bakiye = snapshot.cariBalance;
        updateCariStatus(cari);
        getDBArray('kasaHesaplari').forEach(account => {
            if (cashBalances.has(String(account.id))) account.bakiye = cashBalances.get(String(account.id));
        });
        alert(`İşlem düzeltilemedi: ${error.message}`);
        return false;
    }
}

window.saveIslem = function() {
    if(document.getElementById('input-islem-tipi').value==='sac_alimi') return saveSheetPurchase();
    const editId = document.getElementById('input-islem-edit-id')?.value || '';
    const unlock = beginModalSubmit('modal-islem', editId ? 'Düzeltiliyor...' : 'Kaydediliyor...');
    if (!unlock) return;
    try {
        const original = editId ? getDBArray('islemler').find(item => String(item.id) === String(editId)) : null;
        if (editId && !original) return alert('Düzeltilecek cari hareketi bulunamadı.');
        if (original && !canEditCariMovement(original)) return alert('Bu hareket artık düzeltilemez. Listeyi yenileyip tekrar deneyin.');
        const cariId = parseInt(document.getElementById('input-islem-cari-id').value);
        const firmaAdi = document.getElementById('input-islem-firma-adi').value;
        const tip = document.getElementById('input-islem-tipi').value;
        const aciklama = document.getElementById('input-islem-aciklama')?.value || '';
        const faturaNo = document.getElementById('input-islem-fatura-no')?.value || '';
        const kasaId = document.getElementById('input-islem-kasa')?.value || '';
        const tarihInput = document.getElementById('input-islem-tarih')?.value || toDateInputValue(new Date());
        const linkedOrderId = tip === 'fatura_kes' ? (document.getElementById('input-islem-order-id')?.value || '') : '';
        const linkedOrder = linkedOrderId ? getDBArray('isEmirleri').find(o => o.id == linkedOrderId) : null;
        const paymentOrderId = tip === 'tahsilat' ? (document.getElementById('input-islem-payment-order-id')?.value || '') : '';
        const paymentOrder = paymentOrderId ? getDBArray('isEmirleri').find(o => o.id == paymentOrderId) : null;
        const paymentInvoice = getSelectedPaymentInvoice();
        const invoiceOrder = paymentInvoice?.orderId ? getDBArray('isEmirleri').find(order => String(order.id) === String(paymentInvoice.orderId)) : null;
        const relatedOrder = linkedOrder || (paymentInvoice ? invoiceOrder : paymentOrder);
        const tutar = linkedOrder ? roundMoney(linkedOrder.total) : parseFloat(document.getElementById('input-islem-tutar').value);
        const selectedFile = document.getElementById('input-islem-ek')?.files?.[0] || null;
        const newAttachment = getAttachmentFromInputs('input-islem-ek', 'input-islem-ek-not');
        const ek = original?.ek && !selectedFile
            ? { ...original.ek, note: plainText(document.getElementById('input-islem-ek-not')?.value || original.ek.note || '') }
            : (newAttachment || original?.ek || null);

        if (!Number.isFinite(tutar) || tutar <= 0) return alert("Geçerli bir tutar girin!");
        if (!original && financeDay(tarihInput) === null) return alert('Geçerli bir işlem tarihi seçin.');
        if (!original && isFutureFinanceDate(tarihInput)) return alert('İşlem tarihi bugünden ileri olamaz. Gelecekteki ödemeler için Vade Planı kullanın.');
        const islemTarihi = getIslemDateTime(tarihInput);
        if (original && tip === 'fatura_kes') return alert('Fatura hareketleri cari geçmişinden düzeltilemez. Faturalar bölümünü kullanın.');
        if (tip === 'fatura_kes' && !faturaNo.trim()) return alert("Fatura kesmek için Fatura No girmek zorunludur!");
        if (tip === 'fatura_kes' && hasDuplicateInvoiceNo(faturaNo, { tur: 'kesilen' })) return alert('Bu fatura numarası daha önce kullanılmış. Farklı bir fatura numarası girin.');
        if (linkedOrder && linkedOrder.customerId != cariId) return alert("Seçilen iş emri bu cariye ait değil.");
        if (paymentOrder && paymentOrder.customerId != cariId) return alert("Ödeme bağlantısındaki iş emri bu cariye ait değil.");
        if (linkedOrder && linkedOrder.faturaKesildi === true) return alert("Bu iş emrinin faturası daha önce kesilmiş.");
        if ((tip === 'tahsilat' || tip === 'odeme_yaptik') && !kasaId) {
            return alert('Tahsilat veya ödeme için kasa/banka hesabı seçmek zorunludur.');
        }
        if ((tip === 'tahsilat' || tip === 'odeme_yaptik') && !getDBArray('kasaHesaplari').some(kasa => kasa.id == kasaId)) {
            return alert('Seçilen kasa/banka hesabı bulunamadı.');
        }
        if (tip === 'tahsilat' || tip === 'odeme_yaptik') {
            const accountBlock = getCashAccountBlockReason(kasaId);
            if (accountBlock) return alert(accountBlock);
        }
        if (original?.kasaHareketId) {
            const originalBlock = getCashMovementBlockReason(original.kasaHareketId);
            if (originalBlock) return alert(`Eski hareketin hesabı geri alınamıyor. ${originalBlock}`);
        }

        const cari = db.cariler.find(c => c.id === cariId);
        if(!cari) return alert("Cari bulunamadı!");
        if (cari.systemRole === 'retail') return alert('Perakende hesabına kayıt için Hızlı Satış bölümünü kullanın. Veresiye satış için ayrı cari açın.');
        if (document.getElementById('input-islem-payment-invoice-id')?.value && !paymentInvoice) return alert('Seçilen fatura artık bulunamıyor. Fatura seçimini yenileyin.');
        if (paymentInvoice) {
            const expectedType = paymentInvoice.tur === 'kesilen' ? 'tahsilat' : 'odeme_yaptik';
            if (tip !== expectedType || !invoiceMatchesCari(paymentInvoice, cari.id, cari.adi)) return alert('Fatura, seçilen cari ve işlem tipiyle eşleşmiyor.');
            const summary = getInvoicePaymentSummary(paymentInvoice, original?.id);
            if (summary.legacy) return alert('Fatura detayından önceki ödeme bilgisini tamamlayın.');
            if (tutar > summary.remaining) return alert(`Bu faturanın kalan tutarı ${formatCurrency(summary.remaining)}. Fazla tutarı ayrı cari işlemi olarak kaydedin.`);
        }


        let isSuccess = false;
        let tipText = '';
        let bakiyeArtisi = 0;
        let isGelir = false;

        if (tip === 'tahsilat') {
            // Müşteri bize ödeme yaptı → borcu azalır
            tipText = 'Tahsilat (Gelen)';
            bakiyeArtisi = -tutar;
            isSuccess = true;
            isGelir = true;
        } else if (tip === 'fatura_kes') {
            tipText = linkedOrder ? `Fatura Kesildi (${faturaNo} / ${linkedOrder.orderNo})` : `Fatura Kesildi (${faturaNo})`;
            bakiyeArtisi = linkedOrder && linkedOrder.bakiyeCariyeYansitildi === true ? 0 : tutar;
            isSuccess = false;
            isGelir = false;
        } else if (tip === 'mal_alimi') {
            // Firmadan mal aldık → biz borçlandık
            tipText = 'Mal Alımı';
            bakiyeArtisi = -tutar;
            isSuccess = false;
            isGelir = false;
        } else if (tip === 'odeme_yaptik') {
            // Firmaya ödeme yaptık → borcumuz azaldı
            tipText = 'Ödeme Yaptık (Çıkan)';
            bakiyeArtisi = tutar;
            isSuccess = true;
            isGelir = false;
        }

        if (original) {
            return saveCorrectedCariMovement({
                original,
                cari,
                tip,
                tipText,
                tutar,
                bakiyeArtisi,
                aciklama,
                kasaId,
                relatedOrder,
                paymentInvoice,
                isSuccess,
                isGelir,
                ek
            });
        }

        const eskiBakiye = cari.bakiye || 0;
        const hareket = addCariMovement(cari, {
            tip: tipText,
            aciklama: linkedOrder && bakiyeArtisi === 0
                ? `${aciklama || `${linkedOrder.orderNo} faturası`}. Cari borç teslim aşamasında işlendiği için tekrar borç eklenmedi.`
                : (aciklama || (paymentOrder ? `${paymentOrder.orderNo || 'İş emri'} tahsilatı` : '')),
            faturaNo: faturaNo,
            tutar: tutar,
            bakiyeDegisimi: bakiyeArtisi,
            orderId: relatedOrder?.id || null,
            paymentInvoiceId: paymentInvoice?.id || null,
            orderNo: relatedOrder?.orderNo || '',
            isSuccess: isSuccess,
            isGelir: isGelir,
            ek,
            tarih: islemTarihi
        });
        scheduleAttachmentArchive(ek, 'Cari Islemler', cari.adi);

        let cashMovement = null;
        if (tip === 'tahsilat' || tip === 'odeme_yaptik') {
            cashMovement = addCashMovement(kasaId, {
                tip: tip === 'tahsilat' ? 'giris' : 'cikis',
                tutar,
                aciklama: `${cari.adi} - ${tipText}`,
                kaynak: 'cari-islem',
                refId: hareket?.id || null,
                tarih: islemTarihi
            });
            if (!cashMovement) {
                db.islemler = getDBArray('islemler').filter(item => String(item.id) !== String(hareket?.id));
                cari.bakiye = eskiBakiye;
                updateCariStatus(cari);
                return alert('Kasa/banka hareketi oluşturulamadı. İşlem kaydedilmedi.');
            }
            if (hareket) hareket.kasaHareketId = cashMovement.id;
        }

        if (tip === 'fatura_kes') {
            if (!db.faturalar) db.faturalar = [];
            const faturaId = createRecordId();
            if (hareket) hareket.faturaId = faturaId;
            db.faturalar.push({
                id: faturaId,
                tur: 'kesilen',
                faturaNo: faturaNo,
                cariId: cari.id,
                firma: cari.adi,
                aciklama: linkedOrder ? (aciklama || `${linkedOrder.orderNo} faturası`) : aciklama,
                tutar: tutar,
                tarih: toTRDateFromInput(tarihInput),
                faturaTarihi: toTRDateFromInput(tarihInput),
                vadeTarihi: addDaysToTRDate(toTRDateFromInput(tarihInput), Math.max(0, Number(cari.vadeGun) || 0)),
                cariYansitildi: true,
                cariBakiyeDegisimi: bakiyeArtisi,
                cariIslemId: hareket?.id || null,
                orderId: linkedOrder?.id || null,
                orderNo: linkedOrder?.orderNo || '',
                ek,
                paymentTrackingVersion: 1,
                odemeDurumu: 'odenmedi',
                ...(linkedOrder ? { matrah: getOrderStatementAmounts(linkedOrder).subTotal, kdvOrani: getOrderStatementAmounts(linkedOrder).taxRate, kdvTutari: getOrderStatementAmounts(linkedOrder).tax, discountAmount: linkedOrder.discountAmount, discountPercent: linkedOrder.discountPercent } : {}),
                kaynak: linkedOrder ? 'is-emri-faturasi' : 'cari-islem-faturasi'
            });
        }

        if (linkedOrder) {
            linkedOrder.faturaKesildi = true;
            linkedOrder.faturaNo = faturaNo;
            linkedOrder.faturaTarihi = toTRDateFromInput(tarihInput);
            if (bakiyeArtisi !== 0) {
                linkedOrder.bakiyeCariyeYansitildi = true;
            }
        }

        addAuditLog('Oluşturuldu', 'Cari İşlem', hareket?.id, `${cari.adi} / ${tipText} / ${formatCurrency(tutar)}`);

        saveDB();
        closeModal('modal-islem');

        // Formu temizle
        const aciklamaEl = document.getElementById('input-islem-aciklama');
        if (aciklamaEl) aciklamaEl.value = '';
        const faturaNoEl = document.getElementById('input-islem-fatura-no');
        if (faturaNoEl) faturaNoEl.value = '';
        const orderEl = document.getElementById('input-islem-order-id');
        if (orderEl) orderEl.value = '';
        const paymentOrderEl = document.getElementById('input-islem-payment-order-id');
        if (paymentOrderEl) paymentOrderEl.value = '';
        const kasaEl = document.getElementById('input-islem-kasa');
        if (kasaEl) kasaEl.value = '';
        document.getElementById('input-islem-tutar').value = '';
        resetAttachmentInputs('input-islem-ek', 'input-islem-ek-not');

        // Sayfayı yenile — cari listesini ve detayı güncelle
        renderCariler();
        renderDashboard();

        // Kullanıcıya bilgi ver
        const yeniBakiye = cari.bakiye;
        const impacts = [{ label: 'Cari', value: bakiyeArtisi }];
        if (cashMovement) impacts.push({ label: 'Kasa', value: tip === 'tahsilat' ? tutar : -tutar });
        showImpactSummary(`${tipText} kaydedildi`, impacts, {
            message: `${cari.adi}: ${formatCurrency(eskiBakiye)} → ${formatCurrency(yeniBakiye)}`,
            actions: relatedOrder ? [{ label: `${relatedOrder.orderNo || 'İş emri'} bağlantıları`, onClick: () => openOrderHistory(relatedOrder.id) }] : []
        });

    } catch(e) {
        alert("İşlem kaydedilirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
}

window.switchDetayTab = function(tab) {
    document.getElementById('detay-tab-ekstre-content').style.display = tab === 'ekstre' ? 'block' : 'none';
    document.getElementById('detay-tab-stok-content').style.display = tab === 'stok' ? 'block' : 'none';
    document.getElementById('btn-tab-ekstre').classList.toggle('active', tab === 'ekstre');
    document.getElementById('btn-tab-stok').classList.toggle('active', tab === 'stok');
};

window.openDetayModal = function(id) {
    const cari = db.cariler.find(c => c.id === id);
    if (!cari) return;

    document.getElementById('detay-title').textContent = `${cari.adi} - Cari Detay`;
    document.getElementById('detay-bakiye').textContent = formatCurrency(cari.bakiye);
    
    // Status Badge
    const badgeContainer = document.getElementById('detay-badge-container');
    let durumClass = 'success';
    if (cari.bakiye < 0) durumClass = 'warning';
    else if (cari.bakiye > 0) durumClass = 'info';
    badgeContainer.innerHTML = `<span class="badge ${durumClass}" style="padding:8px 16px; font-size:14px;">${escapeHTML(cari.durum)}</span>`;

    const details = document.getElementById('detay-cari-bilgileri');
    if (details) {
        const typeLabel = cari.cariTuru === 'tedarikci' ? 'Tedarikçi' : (['her_ikisi', 'musteri_tedarikci'].includes(cari.cariTuru) ? 'Müşteri + Tedarikçi' : 'Müşteri');
        const facts = [
            ['Cari tipi', typeLabel],
            ['Yetkili', cari.yetkili || '-'],
            ['Telefon', cari.tel || '-'],
            ['E-posta', cari.email || '-'],
            ['Vergi bilgisi', [cari.vergiDairesi, cari.vergiNo].filter(Boolean).join(' / ') || '-'],
            ['Vade', `${Math.max(0, Number(cari.vadeGun) || 0)} gün`],
            ['IBAN', cari.iban || '-'],
            ['Adres', cari.adres || '-']
        ];
        details.innerHTML = facts.map(([label, value]) => `<div class="detail-fact"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`).join('');
    }

    // Transactions
    const tbody = document.getElementById('detay-tbody');
    tbody.innerHTML = '';
    const islemler = db.islemler.filter(i => i.cariId != null ? i.cariId == id : i.firma === cari.adi);
    islemler.reverse().forEach(islem => {
        // Tahsilat = yeşil (ödeme geldi), Fatura = sarı (borç oluştu), Mal alımı = kırmızı, Ödeme yaptık = mavi
        let colorClass = 'text-alert';
        if (islem.isSuccess && islem.isGelir) colorClass = 'text-success'; // Tahsilat
        else if (!islem.isSuccess && !islem.isGelir && islem.tip.includes('Fatura')) colorClass = 'text-warning'; // Fatura
        else if (islem.isSuccess && !islem.isGelir) colorClass = 'text-info'; // Ödeme yaptık
        
        const islemSign = islem.tip.includes('Tahsilat') ? '-' : 
                          (islem.tip.includes('Fatura') ? '+' : 
                          (islem.tip.includes('Mal') ? '-' : '+'));
        
        tbody.innerHTML += `<tr>
            <td>${escapeHTML(islem.tarih)}</td>
            <td><strong>${escapeHTML(islem.tip)}</strong>${islem.movementNo ? '<br><span class="dashboard-muted-text">'+escapeHTML(islem.movementNo)+'</span>' : ''}${islem.aciklama ? `<br><span style="font-size:12px; color:var(--text-muted);">${escapeHTML(islem.aciklama)}</span>` : ''}</td>
            <td class="${colorClass}" style="text-align:right; font-weight:600;">${islemSign}${formatCurrency(islem.tutar)}</td>
        </tr>`;
    });

    // Consignment Stocks
    const stokTbody = document.getElementById('detay-stok-tbody');
    stokTbody.innerHTML = '';
    const carininStoklari = db.stoklar.filter(s => s.cariId == id);
    if (carininStoklari.length === 0) {
        stokTbody.innerHTML = renderTableEmptyState(4, 'Bu müşteriye ait emanet malzeme yok.', 'Müşteriye bağlı stok girişleri burada görünecek.', 'fa-box');
    } else {
        carininStoklari.forEach(s => {
            stokTbody.innerHTML += `<tr>
                <td>${escapeHTML(getStockDisplayCode(s))}</td>
                <td>${escapeHTML(s.cinsi)}</td>
                <td>${escapeHTML(s.mm)} mm</td>
                <td><strong>${s.miktar} Plaka</strong></td>
            </tr>`;
        });
    }

    switchDetayTab('ekstre');
    openModal('modal-cari-detay');
}

let cariTabFilter = 'tumumu';

window.setCariTab = function(tab) {
    // 'tuumu' was the old spelling of the "Tüm Cariler" tab; its button id is tab-btn-tumumu.
    cariTabFilter = ['alacakli', 'borclu'].includes(tab) ? tab : 'tumumu';
    window.pageAccounts = 1;
    // Only the selected state changes; the tab's own colour classes stay.
    ['tumumu', 'alacakli', 'borclu'].forEach(t => {
        const btn = document.getElementById(`tab-btn-${t}`);
        if (!btn) return;
        btn.classList.toggle('btn-primary', t === cariTabFilter);
        btn.classList.toggle('btn-outline', t !== cariTabFilter);
        btn.setAttribute('aria-pressed', String(t === cariTabFilter));
    });
    renderCariler();
};

function getCariMovementOwner(islem) {
    if (!islem) return '';
    if(islem.sheetPurchase || islem.sheetPurchasePaymentFor) return 'Sac Alımı';
    if (islem.quickSaleId) return 'Hızlı Satış';
    if (islem.orderId && !isIncomeMovement(islem)) return 'İş Emri';
    if (islem.faturaId || getDBArray('faturalar').some(item => String(item.cariIslemId) === String(islem.id))) return 'Fatura';
    if (getDBArray('cekSenetler').some(item => String(item.cariIslemId) === String(islem.id))) return 'Çek / Senet';
    if (getDBArray('odemePlanlari').some(item => String(item.cariIslemId) === String(islem.id))) return 'Vade Planı';
    return '';
}

function canReverseCariMovement(islem) {
    if(islem?.sheetPurchase) return !islem.reversedBy;
    return !!islem && !islem.reversedBy && !islem.reversalOf && !getCariMovementOwner(islem);
}

window.reverseCariMovement = function(id) {
    const original = getDBArray('islemler').find(item => String(item.id) === String(id));
    if (!original) return alert('Cari hareketi bulunamadı.');
    if(original.sheetPurchase)return cancelSheetPurchase(original.id);
    if (original.reversedBy) return alert('Bu cari hareketi daha önce geri alınmış.');
    if (original.reversalOf) return alert('Geri alma kaydı yeniden geri alınamaz.');

    const owner = getCariMovementOwner(original);
    if (owner) return alert(`Bu hareket ${owner} kaydına bağlı. İptal veya silme işlemini ilgili modülden yapın.`);

    const cari = findCariByReference(original.cariId, original.firma);
    if (!cari) return alert('Cari bulunamadığı için hareket geri alınamadı.');
    const cashBlock = original.kasaHareketId ? getCashMovementBlockReason(original.kasaHareketId) : '';
    if (cashBlock) return alert(cashBlock);
    confirmAction(`${original.tip || 'Cari işlemi'} geri alınsın mı?\n\nCari ve kasa/banka etkisi geri alınacak.`, () => {
        if (!getDBArray('islemler').includes(original) || !canReverseCariMovement(original) ||
            findCariByReference(original.cariId, original.firma) !== cari) {
            return alert('Bu işlem değişti veya daha önce geri alındı. Listeyi yenileyin.');
        }
        const originalDelta = roundMoney(Number(original.bakiyeDegisimi) || 0);
        const originalCash = original.kasaHareketId
            ? getDBArray('kasaHareketleri').find(item => String(item.id) === String(original.kasaHareketId))
            : null;
        if (original.kasaHareketId && (!originalCash || originalCash.reversedBy)) {
            return alert('Bağlı kasa/banka hareketi bulunamadı veya daha önce geri alındı. İşlem değiştirilmedi.');
        }
        const reversal = addCariMovement(cari, {
            tip: `İşlem Geri Alındı (${original.tip || 'Cari İşlem'})`,
            aciklama: `Hatalı işlem geri alındı.${original.aciklama ? ` Önceki açıklama: ${original.aciklama}` : ''}`,
            tutar: original.tutar,
            bakiyeDegisimi: -originalDelta,
            isSuccess: false,
            isGelir: false,
            reversalOf: original.id
        });

        if (!reversal) return alert('Ters cari hareketi oluşturulamadı.');
        original.reversedBy = reversal.id;

        if (original.kasaHareketId) {
            const cashReversal = reverseCashMovement(original.kasaHareketId, `Cari işlemi geri alındı: ${original.tip || 'Cari İşlem'}`);
            if (!cashReversal) {
                db.islemler = getDBArray('islemler').filter(item => String(item.id) !== String(reversal.id));
                original.reversedBy = null;
                cari.bakiye = roundMoney((Number(cari.bakiye) || 0) + originalDelta);
                updateCariStatus(cari);
                return alert('Kasa/banka hareketi geri alınamadığı için cari işleminde değişiklik yapılmadı.');
            }
            reversal.kasaHareketId = cashReversal.id;
        }

        addAuditLog('Geri Alındı', 'Cari İşlem', original.id, `${cari.adi} / ${original.tip || 'Cari İşlem'} / ${formatCurrency(original.tutar || 0)}`);
        saveDB();
        openCariDetay(cari.id);
        const impacts = [{ label: 'Cari', value: -originalDelta }];
        if (originalCash) impacts.push({ label: 'Kasa', value: originalCash.tip === 'giris' ? -originalCash.tutar : originalCash.tutar });
        showImpactSummary('İşlem geri alındı', impacts, { message: 'Cari ve varsa kasa etkisi geri alındı.' });
    }, { title: 'İşlemi Geri Al', confirmLabel: 'Geri Al' });
};

window.updateIslemTipiInfo = function() {
    const tip = document.getElementById('input-islem-tipi')?.value;
    const infoEl = document.getElementById('islem-tipi-info');
    const faturaContainer = document.getElementById('fatura-no-container');
    const faturaOrderContainer = document.getElementById('islem-fatura-order-container');
    const kasaContainer = document.getElementById('islem-kasa-container');
    if (!infoEl) return;
    const buying=tip==='sac_alimi';document.getElementById('sheet-purchase-fields').hidden=!buying;
    // Corrections are booked on the day they are made so printed periods stay unchanged.
    const dateContainer=document.getElementById('islem-tarih-container');if(dateContainer)dateContainer.hidden=buying||!!document.getElementById('input-islem-edit-id')?.value;
    const amountInput=document.getElementById('input-islem-tutar');if(!buying&&amountInput.dataset.turkishMoney==='true'){const amount=parseSheetPurchaseDocumentTotal(amountInput.value);amountInput.value=Number.isFinite(amount)?String(amount):'';}amountInput.readOnly=false;amountInput.type=buying?'text':'number';amountInput.inputMode=buying?'decimal':'';amountInput.dataset.turkishMoney=buying?'true':'false';document.getElementById('sheet-purchase-amount-help').hidden=!buying;
    document.getElementById('input-islem-tutar-label').textContent=buying?'Kaydedilecek toplam alış tutarı (₺)':'Tutar (₺)';
    if(buying)updateSheetPurchaseSummary();
    const msgs = {
        'tahsilat': '🟢 Müşteri size ödeme yaptı. Müşterinin borcu azalacak.',
        'fatura_kes': '🟡 Teslim edilmiş iş seçerseniz tutar otomatik gelir ve cari borç ikinci kez artmaz. Serbest fatura seçerseniz yeni borç oluşturur.',
        'sac_alimi': 'Alınan sac stoğa girer; alış tutarı tedarikçiye borç olarak kaydedilir.',
        'mal_alimi': '🔴 Firmadan mal/hizmet aldınız. Siz o firmaya borçlandınız.',
        'odeme_yaptik': '🟢 Firmaya ödeme yaptınız. O firmaya olan borcunuz azalacak.'
    };
    infoEl.textContent = msgs[tip] || '';
    infoEl.style.color = (tip === 'mal_alimi' || tip === 'fatura_kes') ? 'var(--warning)' : 'var(--success)';
    // Fatura no alanını sadece fatura_kes için göster
    if (faturaContainer) {
        faturaContainer.style.display = (tip === 'fatura_kes') ? 'block' : 'none';
    }
    if (faturaOrderContainer) {
        faturaOrderContainer.style.display = (tip === 'fatura_kes') ? 'block' : 'none';
    }
    if (kasaContainer) {
        kasaContainer.style.display = (tip === 'tahsilat' || tip === 'odeme_yaptik') ? 'block' : 'none';
    }
    renderPaymentInvoiceOptions();
    updateTahsilatSummary();
};

function renderCariler() {
    const tbody = document.getElementById('accounts-tbody');
    if (!tbody) return;
    
    const cariler = getDBArray('cariler');
    const search = normalizeSearchText(document.getElementById('cari-search')?.value || '');
    
    let filtered = cariler.filter(c => matchesCariSearch(c, search));

    // Tab filtresi
    if (cariTabFilter === 'alacakli') {
        filtered = filtered.filter(c => c.bakiye > 0); // Bize borçlular
    } else if (cariTabFilter === 'borclu') {
        filtered = filtered.filter(c => c.bakiye < 0); // Biz borçluyuz
    }

    filtered = applyListSort('accounts', filtered, {
        name: item => item.adi || '',
        contact: item => item.tel || item.telefon || '',
        balance: item => Number(item.bakiye) || 0,
        status: item => item.isPasif ? 'Pasif' : (Number(item.bakiye) > 0 ? 'Tahsil' : (Number(item.bakiye) < 0 ? 'Ödeme' : 'Kapalı'))
    });

    // Sayfalama (Pagination) - Cariler
    window.pageAccounts = window.pageAccounts || 1;
    const itemsPerPage = getListPageSize('accounts');
    const totalPages = Math.ceil(filtered.length / itemsPerPage) || 1;
    
    if (window.pageAccounts > totalPages) window.pageAccounts = totalPages;
    if (window.pageAccounts < 1) window.pageAccounts = 1;

    const startIndex = (window.pageAccounts - 1) * itemsPerPage;
    const paginatedItems = filtered.slice(startIndex, startIndex + itemsPerPage);

    // Update pagination UI
    const pageInfo = document.getElementById('accounts-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pageAccounts, totalPages, filtered.length, itemsPerPage);

    const btnPrev = document.getElementById('btn-accounts-prev');
    const btnNext = document.getElementById('btn-accounts-next');
    
    if (btnPrev) btnPrev.disabled = window.pageAccounts <= 1;
    if (btnNext) btnNext.disabled = window.pageAccounts >= totalPages;

        tbody.innerHTML = paginatedItems.map(c => {
            const cariName = String(c.adi || 'İsimsiz Cari');
            const initials = cariName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map(part => part.charAt(0).toLocaleUpperCase('tr-TR'))
                .join('') || 'C';
            const phone = String(c.tel || c.telefon || '').trim();
            const hasPhone = !!phone && phone !== '-';
            const balanceClass = c.bakiye > 0 ? 'is-receivable' : (c.bakiye < 0 ? 'is-payable' : 'is-settled');
            const balanceLabel = c.bakiye > 0 ? 'Müşteriden alacağımız' : (c.bakiye < 0 ? 'Bizim ödeyeceğimiz' : 'Bakiye bulunmuyor');
            const balanceIcon = c.bakiye > 0 ? 'fa-arrow-down' : (c.bakiye < 0 ? 'fa-arrow-up' : 'fa-check');
            const statusHTML = c.isPasif
                ? '<span class="status-pill warning"><i class="fa-solid fa-pause" aria-hidden="true"></i> Pasif</span>'
                : `<span class="status-pill ${c.bakiye === 0 ? 'completed' : (c.bakiye > 0 ? 'pending' : 'error')}"><i class="fa-solid ${c.bakiye === 0 ? 'fa-check' : (c.bakiye > 0 ? 'fa-clock' : 'fa-calendar-day')}" aria-hidden="true"></i> ${c.bakiye === 0 ? 'Bakiye Yok' : (c.bakiye > 0 ? 'Tahsil Bekliyor' : 'Ödeme Bekliyor')}</span>`;
            return `
        <tr class="account-list-row ${balanceClass}${c.isPasif ? ' is-passive' : ''}">
            ${renderSelectionCell('accounts', c.id)}
            <td class="account-identity-cell">
                <button type="button" class="account-identity-button" onclick="openCariDetay(${c.id})">
                    <span class="account-avatar" aria-hidden="true">${escapeHTML(initials)}</span>
                    <span class="account-identity-copy">
                        <strong>${escapeHTML(cariName)}</strong>
                        <span><span class="account-code">${escapeHTML(c.kodu || '-')}</span>${c.isPasif ? '<span class="account-passive-note">Pasif kayıt</span>' : ''}</span>
                    </span>
                    <i class="fa-solid fa-chevron-right account-open-icon" aria-hidden="true"></i>
                </button>
            </td>
            <td class="account-contact-cell">
                ${hasPhone
                    ? `<span class="account-contact-value"><i class="fa-solid fa-phone" aria-hidden="true"></i>${escapeHTML(phone)}</span>`
                    : '<span class="account-contact-empty"><i class="fa-solid fa-phone-slash" aria-hidden="true"></i>Telefon eklenmemiş</span>'}
            </td>
            <td class="account-balance-cell ${balanceClass}">
                <strong>${formatCurrency(Math.abs(c.bakiye))}</strong>
                <span><i class="fa-solid ${balanceIcon}" aria-hidden="true"></i>${balanceLabel}</span>
            </td>
            <td class="account-status-cell">
                ${statusHTML}
            </td>
            <td class="account-actions-cell">
                <div class="account-row-actions" role="group" aria-label="Cari işlemleri">
                    <button class="btn table-action-button account-action-add" title="Tahsilat veya ödeme hareketi ekle" onclick="openIslemModal(${c.id}, ${escapeJSStringForAttr(c.adi)})">
                        <span class="account-action-icon" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
                        <span>İşlem Ekle</span>
                    </button>
                    <div class="account-action-secondary-group">
                        <button class="btn table-action-button account-action-edit" aria-label="Cari bilgilerini düzenle" title="Cari bilgilerini düzenle" onclick="editCari('${c.id}')">
                            <i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Düzenle</span>
                        </button>
                        <button class="btn table-action-button account-action-delete" aria-label="Cari hesabını sil" title="Cari hesabını sil" onclick="deleteCari('${c.id}')">
                            <i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>Sil</span>
                        </button>
                    </div>
                </div>
            </td>
        </tr>
    `}).join('') || renderTableEmptyState(6, 'Bu filtrede cari kaydı bulunamadı.', 'Filtreyi temizleyin veya yeni bir cari ekleyin.', 'fa-users');
    updateReportSelectionUI('accounts');
    renderPaymentPlans();

    // Populate all customer dropdowns
    const aktifCariler = cariler.filter(c => !c.isPasif && c.systemRole !== 'retail');
    const cariOptions = aktifCariler.map(c => `<option value="${c.id}">${escapeHTML(c.adi)} (${escapeHTML(c.kodu)})</option>`).join('');
    const internalOption = '<option value="internal" style="font-weight:bold; color:var(--primary);">--- Kendi İşletmem (Firma İçi Üretim) ---</option>';
    // "Kendi İşletmem" only makes sense for a quote (in-house production); stock owners, invoices,
    // cheques, plans and expenses need a real account.
    ['quote-customer', 'input-stok-cari', 'input-duzenle-stok-cari', 'input-fire-cari', 'input-fatura-firma', 'input-ceksenet-cari', 'input-plan-cari', 'input-gider-cari'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            const allowsInternal = id === 'quote-customer';
            const currentVal = el.value;
            el.innerHTML = '<option value="">Seçiniz...</option>' + (allowsInternal ? internalOption : '') + cariOptions;
            if (currentVal && (cariler.some(c => c.id == currentVal) || (allowsInternal && currentVal === 'internal'))) {
                el.value = currentVal;
            }
        }
    });
}

window.prevAccountsPage = function() {
    if (window.pageAccounts > 1) {
        window.pageAccounts--;
        renderCariler();
    }
}

window.nextAccountsPage = function() {
    window.pageAccounts = (window.pageAccounts || 1) + 1;
    renderCariler();
}

window.openCariDetay = function(id) {
    const cari = db.cariler.find(c => c.id == id);
    if (!cari) return;

    renderCariPaymentOverview(cari.id);
    document.getElementById('ekstre-cari-adi').textContent = cari.adi;
    document.getElementById('ekstre-cari-kodu').textContent = cari.kodu;
    
    const bakiyeEl = document.getElementById('ekstre-bakiye-deger');
    bakiyeEl.textContent = formatCurrency(cari.bakiye);
    bakiyeEl.className = 'stat-value ' + (cari.bakiye < 0 ? 'text-error' : 'text-success');

    // Aggregate transactions
    let history = [];

    const orderIds = new Map(getDBArray('isEmirleri').flatMap(order => [[String(order.id), order.id], ...(order.orderNo ? [[order.orderNo, order.id]] : [])]));
    const invoiceIds = new Map(getDBArray('faturalar').map(invoice => [String(invoice.id), invoice.id]));

    // 1. Finansal İşlemler (Tahsilat / Ödeme vb.)
    (db.islemler || []).filter(i => i.cariId != null ? i.cariId == id : i.firma === cari.adi).forEach(islem => {
        const bakiyeDegisimi = typeof islem.bakiyeDegisimi === 'number'
            ? islem.bakiyeDegisimi
            : (islem.isGelir ? -islem.tutar : islem.tutar);
        history.push({
            id: islem.id,
            tarih: islem.tarih,
            tarihObj: parseTRDate(islem.tarih),
            tip: islem.tip,
            aciklama: islem.aciklama || 'Hesap hareketi',
            tutar: bakiyeDegisimi,
            isGelir: islem.isGelir,
            ek: islem.ek || null,
            orderId: orderIds.get(String(islem.orderId ?? '')) ?? orderIds.get(islem.orderNo) ?? null,
            invoiceId: invoiceIds.get(String(islem.faturaId ?? '')) ?? null,
            kaynak: islem.orderId ? 'satis' : 'finans',
            canReverse: canReverseCariMovement(islem),
            canEdit: canEditCariMovement(islem),
            reversed: !!islem.reversedBy,
            corrected: !!islem.correctedBy
        });
    });

    // 2. Stok Malzeme Girişleri
    (db.stoklar || []).filter(s => s.sahibiTipi === 'musteri' && s.cariId == id && !s.originCutId && !s.cutVoided).forEach(stok => {
        // What arrived, not what is left after cutting.
        const arrival = getDBArray('stokHareketleri').find(movement => String(movement.stokId) === String(stok.id) && movement.alan === 'miktar' && movement.tip === 'Stok Girişi');
        history.push({
            tarih: stok.tarih || 'Tarihsiz',
            tarihObj: stok.tarih ? parseTRDate(stok.tarih) : new Date(0), // Undated records sort to the end
            tip: 'Malzeme Geldi',
            aciklama: `${arrival ? arrival.miktar : stok.miktar} adet ${stok.cinsi} (${stok.ebat})`,
            tutar: 0,
            isGelir: null,
            kaynak: 'malzeme'
        });
    });

    // 3. Bekleyen çek/senet kayıtları (tahsil/ödeme olduysa zaten finansal işlem olarak görünür)
    (db.cekSenetler || []).filter(record => record.cariId == id && record.cariYansitildi !== true).forEach(record => {
        history.push({
            tarih: record.vadeTarihi || record.tarih || 'Tarihsiz',
            tarihObj: parseTRDate(record.vadeTarihi || record.tarih),
            tip: `${getCekSenetTypeLabel(record.tip)} - ${getCekSenetStatusLabel(record.durum)}`,
            aciklama: `${record.belgeNo || '-'}${record.banka ? ` / ${record.banka}` : ''}${record.aciklama ? ` - ${record.aciklama}` : ''}`,
            tutar: 0,
            isGelir: null,
            ek: record.ek || null,
            kaynak: 'ceksenet'
        });
    });

    // 4. Teklif / fiyat geçmişi
    (db.teklifler || []).filter(q => q.customerId == id).forEach(quote => {
        history.push({
            tarih: quote.tarih || 'Tarihsiz',
            tarihObj: parseTRDate(quote.tarih),
            tip: `Teklif - ${getQuoteStatusLabel(quote.durum)}`,
            aciklama: `${quote.teklifNo || 'Teklif'} / ${quote.description || quote.islemTipi || '-'} / KDV %${quote.taxRate ?? 20} / İndirim %${quote.discountPercent || 0}`,
            // A quote never changes the balance: show its amount for reference, not as a (+) debit.
            tutar: 0,
            bilgiTutar: Number(quote.total) || 0,
            quoteId: quote.id,
            isGelir: null,
            kaynak: 'fiyat'
        });
    });

    // Sort by date (oldest to newest for building, then we might want newest to oldest for display)
    // Actually newest to oldest is better for reading history.
    history.sort((a, b) => b.tarihObj - a.tarihObj);

    // Save globally for pagination and filtering
    window.currentCariHistory = history;
    window.cariHistoryPage = 1;
    
    // Reset filter
    const filterEl = document.getElementById('ekstre-filter');
    if (filterEl) filterEl.value = 'all';

    renderCariHistory();
    openModal('modal-cari-ekstre');
}

// The quickest way from a balance back to the job, quote or invoice behind it.
function getCariHistoryOpenButton(entry) {
    // Record lookups compare ids strictly, so a numeric id must stay a number.
    const idArg = id => typeof id === 'number' ? id : escapeJSStringForAttr(id);
    const [action, label] = entry.quoteId != null ? [`showQuoteDetail(${idArg(entry.quoteId)})`, 'Teklifi aç']
        : entry.orderId != null ? [`openOrderHistory(${idArg(entry.orderId)})`, 'İşi aç']
        : entry.invoiceId != null ? [`showFaturaDetail(${idArg(entry.invoiceId)})`, 'Faturayı aç'] : [];
    return action ? `<button type="button" class="btn btn-outline cari-history-action" onclick="${action}" aria-label="${label}" title="${label}"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i> Aç</button>` : '';
}

window.renderCariHistory = function() {
    if (!window.currentCariHistory) return;

    const filter = document.getElementById('ekstre-filter') ? document.getElementById('ekstre-filter').value : 'all';
    
    let filteredHistory = window.currentCariHistory;
    if (filter === 'finans') {
        filteredHistory = filteredHistory.filter(h => h.kaynak === 'finans');
    } else if (filter === 'satis') {
        filteredHistory = filteredHistory.filter(h => h.kaynak === 'satis');
    } else if (filter === 'malzeme') {
        filteredHistory = filteredHistory.filter(h => h.kaynak === 'malzeme');
    } else if (filter === 'ceksenet') {
        filteredHistory = filteredHistory.filter(h => h.kaynak === 'ceksenet');
    } else if (filter === 'fiyat') {
        filteredHistory = filteredHistory.filter(h => h.kaynak === 'fiyat');
    }

    const itemsPerPage = getListPageSize('ekstre');
    const totalPages = Math.ceil(filteredHistory.length / itemsPerPage) || 1;
    
    if (window.cariHistoryPage > totalPages) window.cariHistoryPage = totalPages;
    if (window.cariHistoryPage < 1) window.cariHistoryPage = 1;

    const startIndex = (window.cariHistoryPage - 1) * itemsPerPage;
    const paginatedItems = filteredHistory.slice(startIndex, startIndex + itemsPerPage);

    const tbody = document.getElementById('ekstre-tbody');
    tbody.innerHTML = paginatedItems.map(h => `
        <tr>
            <td>${escapeHTML(h.tarih)}</td>
            <td><span class="badge ${h.tutar === 0 ? 'pending' : (h.tutar > 0 ? 'success' : 'warning')}">${escapeHTML(h.tip)}</span></td>
            <td>${escapeHTML(h.aciklama)}${renderAttachmentBadge(h)}</td>
            <td style="text-align:right; font-weight:600; color:${h.tutar === 0 ? 'var(--text-muted)' : (h.tutar > 0 ? 'var(--success)' : 'var(--alert)')}">
                ${h.tutar === 0 ? (h.bilgiTutar ? `${formatCurrency(h.bilgiTutar)} <small>(teklif)</small>` : '-') : formatCurrency(Math.abs(h.tutar))} ${h.tutar > 0 ? '(+)' : (h.tutar < 0 ? '(-)' : '')}
            </td>
            <td style="text-align:right;">
                <div class="cari-history-actions">${getCariHistoryOpenButton(h)}${h.canReverse
                    ? `
                        ${h.canEdit ? `<button type="button" class="btn btn-outline cari-history-action cari-history-edit" onclick="openEditCariMovement(${escapeJSStringForAttr(h.id)})" aria-label="Cari hareketini düzelt" title="Düzelt"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzelt</button>` : ''}
                        <button type="button" class="btn btn-outline cari-history-action cari-history-undo" onclick="reverseCariMovement(${escapeJSStringForAttr(h.id)})" aria-label="Cari hareketini geri al" title="Geri Al"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Geri Al</button>`
                    : (h.corrected ? '<span class="badge info"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzeltildi</span>' : (h.reversed ? '<span class="badge warning">Geri Alındı</span>' : (getCariHistoryOpenButton(h) ? '' : '-')))}</div>
            </td>
        </tr>
    `).join('') || renderTableEmptyState(5, 'Geçmiş hareket bulunamadı.', 'Cari işlemleri kaydedildikçe ekstre burada oluşacak.', 'fa-clock-rotate-left');

    // Update pagination UI
    const pageInfo = document.getElementById('ekstre-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.cariHistoryPage, totalPages, filteredHistory.length, itemsPerPage);

    const btnPrev = document.getElementById('btn-ekstre-prev');
    const btnNext = document.getElementById('btn-ekstre-next');
    
    if (btnPrev) btnPrev.disabled = window.cariHistoryPage <= 1;
    if (btnNext) btnNext.disabled = window.cariHistoryPage >= totalPages;
}

window.filterCariHistory = function() {
    window.cariHistoryPage = 1;
    renderCariHistory();
}

window.prevCariPage = function() {
    if (window.cariHistoryPage > 1) {
        window.cariHistoryPage--;
        renderCariHistory();
    }
}

window.nextCariPage = function() {
    window.cariHistoryPage++;
    renderCariHistory();
}

function isActiveIncomeMovement(islem) {
    return !islem.reversedBy && !islem.reversalOf && isIncomeMovement(islem);
}

function isIncomeMovement(islem) {
    const tip = normalizeLookupText(islem?.tip || '');
    return islem?.isGelir === true || tip.includes('tahsilat') || tip.includes('gelen');
}

function handleCariAmountInput() {
    if(document.getElementById('input-islem-tipi').value!=='sac_alimi')return updateTahsilatSummary();
    document.getElementById('sheet-purchase-total-mode').value='document';
    document.getElementById('sheet-purchase-document-total').value=document.getElementById('input-islem-tutar').value;
    updateSheetPurchaseSummary(true);
}
