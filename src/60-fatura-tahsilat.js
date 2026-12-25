// AK LAZER ERP — Faturalar, fatura ödemeleri, tahsilat takibi ve hatırlatmalar.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

function getInvoiceableOrdersForCari(cariId) {
    return getDBArray('isEmirleri')
        .filter(order =>
            order.customerId == cariId &&
            order.durum === 'Teslim Edildi' &&
            order.total > 0 &&
            order.faturaKesildi !== true
        )
        .sort((a, b) => parseTRDate(b.tarih) - parseTRDate(a.tarih));
}

function hasDuplicateInvoiceNo(value, options = {}) {
    const { excludeId = null, tur = '', cariId = null } = options;
    const normalized = normalizeDocumentNo(value);
    if (!normalized) return false;
    return getDBArray('faturalar').some(item => {
        const itemTur = item.tur || 'kesilen';
        if (excludeId !== null && String(item.id) === String(excludeId)) return false;
        if (tur && itemTur !== tur) return false;
        if (tur === 'alinan' && cariId !== null && item.cariId != cariId) return false;
        return normalizeDocumentNo(item.faturaNo) === normalized;
    });
}

function getFilteredInvoicesForReport() {
    const search = normalizeSearchText(document.getElementById('invoices-search')?.value || '');
    let rows = getDBArray('faturalar');
    if (search) {
        rows = rows.filter(item => [item.faturaNo, item.firma, item.aciklama, item.tarih, item.orderNo]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    return filterByReportDate('invoices', rows);
}

// Read saved invoice amounts consistently, including zero-rate and older records.
function getSavedInvoiceAmounts(invoice, linkedOrder = null) {
    const number = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
    const total = roundMoney(number(invoice.tutar) ?? 0);
    const compatibleOrder = linkedOrder && roundMoney(linkedOrder.total) === total ? linkedOrder : null;
    const storedTax = number(invoice.kdvTutari) ?? number(compatibleOrder?.tax);
    const storedBase = number(invoice.matrah) ?? number(compatibleOrder?.subTotal) ?? (storedTax !== null ? total - storedTax : null);
    const inferredRate = storedBase > 0 ? roundMoney(((storedTax ?? (total - storedBase)) / storedBase) * 100) : null;
    const rate = number(invoice.kdvOrani) ?? number(compatibleOrder?.taxRate) ?? inferredRate ?? 20;
    const subTotal = roundMoney(number(invoice.matrah) ?? number(compatibleOrder?.subTotal) ?? (storedTax !== null ? total - storedTax : total / (1 + rate / 100)));
    const tax = roundMoney(storedTax ?? (total - subTotal));
    const discountAmount = roundMoney(number(invoice.discountAmount) ?? number(compatibleOrder?.discountAmount) ?? 0);
    return { total, subTotal, tax, taxRate: rate, discountAmount,
        discountPercent: number(invoice.discountPercent) ?? number(compatibleOrder?.discountPercent),
        gross: roundMoney(subTotal + discountAmount) };
}

function createInvoiceDocumentSnapshot(invoice, order, cari, issuer, database = db) {
    const line = { ...getSavedInvoiceAmounts(invoice, order), description: invoice.aciklama || order?.description || 'Fatura tutarı', orderNo: invoice.orderNo || order?.orderNo || '' };
    // Freeze the work breakdown with the invoice; later order edits must not change a printed invoice.
    const workItems = order ? getWorkLineItems(order, line.description, database) : [];
    const itemsMatch = workItems.length > 1 && Math.abs(roundMoney(workItems.reduce((sum, item) => sum + item.amount, 0)) - roundMoney(line.gross)) <= 0.01;
    return {
        version: 1,
        line,
        ...(itemsMatch ? { items: workItems.map(item => ({ title: item.title, description: item.description || '', chips: [...(item.chips || [])], quantity: item.quantity ?? null, unit: item.unit || '', unitPrice: item.unitPrice ?? null, amount: item.amount })) } : {}),
        customer: { adi: invoice.firma || cari?.adi || '', kodu: cari?.kodu || '', tel: cari?.tel || cari?.telefon || '', adres: cari?.adres || '', vergiDairesi: cari?.vergiDairesi || '', vergiNo: invoice.vergiNo || cari?.vergiNo || '' },
        issuer: { firmaAdi: issuer?.firmaAdi || 'AK LAZER Fiber Lazer Kesimleri', telefon: issuer?.telefon || '', adres: issuer?.adres || '', eposta: issuer?.eposta || '', web: issuer?.web || '', vergiDairesi: issuer?.vergiDairesi || '', vergiNo: issuer?.vergiNo || '' }
    };
}

function initializeInvoiceDocuments(database) {
    for (const invoice of database.faturalar || []) {
        if (invoice.documentSnapshot?.version === 1) continue;
        const order = (database.isEmirleri || []).find(item => String(item.id) === String(invoice.orderId));
        const cari = (database.cariler || []).find(item => invoice.cariId != null ? String(item.id) === String(invoice.cariId) : item.adi === invoice.firma);
        invoice.documentSnapshot = createInvoiceDocumentSnapshot(invoice, order, cari, database.ayarlar, database);
    }
}

function invoiceMatchesCari(invoice, cariId, name = '', database = db) {
    if (invoice?.cariId != null && String(invoice.cariId).trim() !== '' &&
        cariId != null && String(cariId).trim() !== '') {
        return String(invoice.cariId) === String(cariId);
    }
    const invoiceCari = findCariByReference(invoice?.cariId, invoice?.firma, database);
    const candidateCari = findCariByReference(cariId, name, database);
    return !!invoiceCari && !!candidateCari && String(invoiceCari.id) === String(candidateCari.id);
}

// Built once for a pass over all invoices (save, collections, account check): each invoice then looks up
// only its own candidate movements instead of scanning every movement and every invoice again.
function buildInvoicePaymentIndex(database = db) {
    const add = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
    const byInvoice = new Map(), byOrder = new Map(), invoicesByOrder = new Map(), position = new Map();
    (database.islemler || []).forEach((movement, index) => {
        if (!movement || movement.reversalOf) return;
        position.set(movement, index);
        if (movement.paymentInvoiceId != null) add(byInvoice, String(movement.paymentInvoiceId), movement);
        else if (movement.orderId != null) add(byOrder, String(movement.orderId), movement);
    });
    (database.faturalar || []).forEach(invoice => {
        if (invoice && invoice.orderId != null) add(invoicesByOrder, `${invoice.tur}|${invoice.orderId}`, invoice);
    });
    return { database, byInvoice, byOrder, invoicesByOrder, position };
}

function getInvoicePaymentMovements(invoice, database = db, index = null) {
    if (index && index.database !== database) index = null;
    const invoicesForOrder = invoice.orderId == null ? [] : (index ? (index.invoicesByOrder.get(`${invoice.tur}|${invoice.orderId}`) || []) : (database.faturalar || []))
        .filter(item => item.tur === invoice.tur && String(item.orderId) === String(invoice.orderId) && invoiceMatchesCari(item, invoice.cariId, invoice.firma, database));
    const candidates = index
        ? [...(index.byInvoice.get(String(invoice.id)) || []), ...(invoicesForOrder.length === 1 ? (index.byOrder.get(String(invoice.orderId)) || []) : [])]
            .sort((a, b) => index.position.get(a) - index.position.get(b))
        : (database.islemler || []);
    return candidates.filter(movement => {
        if (movement.reversalOf || !invoiceMatchesCari(invoice, movement.cariId, movement.firma, database)) return false;
        const type = getCariMovementFormType(movement);
        if (invoice.tur === 'kesilen' ? type !== 'tahsilat' : type !== 'odeme_yaptik') return false;
        if (movement.paymentInvoiceId != null) return String(movement.paymentInvoiceId) === String(invoice.id);
        return invoicesForOrder.length === 1 && movement.orderId != null && String(movement.orderId) === String(invoice.orderId);
    });
}

function getInvoicePaymentSummary(invoice, excludeMovementId = '', database = db, index = null) {
    const total = roundMoney(invoice.tutar || 0);
    const movements = getInvoicePaymentMovements(invoice, database, index);
    const active = movements.filter(item => !item.reversedBy && String(item.id) !== String(excludeMovementId));
    const linkedPaid = roundMoney(active.reduce((sum, item) => sum + (Number(item.tutar) || 0), 0));
    const legacy = invoice.paymentTrackingVersion !== 1 && ['odendi', 'kismi'].includes(invoice.odemeDurumu);
    if (legacy) {
        return { status: invoice.odemeDurumu, paid: invoice.odemeDurumu === 'odendi' ? total : null,
            remaining: invoice.odemeDurumu === 'odendi' ? 0 : null, linkedPaid, legacy: true, movements: active };
    }
    const paid = roundMoney((Number(invoice.paymentOpeningAmount) || 0) + linkedPaid);
    const remaining = roundMoney(Math.max(total - paid, 0));
    return { status: remaining === 0 ? 'odendi' : paid > 0 ? 'kismi' : 'odenmedi', paid, remaining, linkedPaid, legacy: false, movements: active };
}

function getInvoicePaymentLabel(invoice) {
    const summary = getInvoicePaymentSummary(invoice);
    return summary.status === 'odendi' ? 'Ödendi' : summary.status === 'kismi' ? 'Kısmi Ödendi' : 'Ödenmedi';
}

function syncInvoicePaymentStates(database) {
    const index = buildInvoicePaymentIndex(database);
    for (const invoice of database.faturalar || []) {
        if (invoice.paymentTrackingVersion !== 1 && !['odendi', 'kismi'].includes(invoice.odemeDurumu) && getInvoicePaymentMovements(invoice, database, index).length) invoice.paymentTrackingVersion = 1;
        if (invoice.paymentTrackingVersion === 1) invoice.odemeDurumu = getInvoicePaymentSummary(invoice, '', database, index).status;
    }
}

function getSelectedPaymentInvoice() {
    const id = document.getElementById('input-islem-payment-invoice-id')?.value;
    return id ? getDBArray('faturalar').find(invoice => String(invoice.id) === String(id)) || null : null;
}

function renderPaymentInvoiceOptions() {
    const select = document.getElementById('input-islem-payment-invoice-id');
    const container = document.getElementById('payment-invoice-container');
    if (!select || !container) return;
    const type = document.getElementById('input-islem-tipi')?.value;
    const isPayment = type === 'tahsilat' || type === 'odeme_yaptik';
    container.hidden = !isPayment;
    if (!isPayment) { select.value = ''; return; }
    const cari = getCurrentIslemCari();
    const previous = select.value;
    const editId = document.getElementById('input-islem-edit-id')?.value || '';
    const orderId = document.getElementById('input-islem-payment-order-id')?.value;
    const invoices = getDBArray('faturalar').filter(invoice => invoiceMatchesCari(invoice, cari?.id, cari?.adi) && invoice.tur === (type === 'tahsilat' ? 'kesilen' : 'alinan'));
    select.innerHTML = '<option value="">Cari hesabına işle — fatura seçilmedi</option>' + invoices.map(invoice => {
        const summary = getInvoicePaymentSummary(invoice, editId);
        const suffix = summary.remaining === null ? 'Ödeme geçmişi tamamlanmalı' : `Kalan ${formatCurrency(summary.remaining)}`;
        const disabled = summary.legacy || summary.remaining === 0;
        return `<option value="${escapeHTML(invoice.id)}"${disabled ? ' disabled' : ''}>${escapeHTML(invoice.faturaNo)} · ${escapeHTML(suffix)}</option>`;
    }).join('');
    if (invoices.some(invoice => String(invoice.id) === previous)) select.value = previous;
    else if (orderId) {
        const linked = invoices.filter(invoice => String(invoice.orderId) === String(orderId));
        if (linked.length === 1) select.value = String(linked[0].id);
    }
    updatePaymentInvoiceSummary();
}

window.selectPaymentInvoice = function() {
    const invoice = getSelectedPaymentInvoice();
    document.getElementById('input-islem-payment-order-id').value = invoice?.orderId || '';
    updatePaymentInvoiceSummary();
};

window.updatePaymentInvoiceSummary = function() {
    const invoice = getSelectedPaymentInvoice();
    const hint = document.getElementById('payment-invoice-summary');
    if (hint) {
        const remaining = invoice ? getInvoicePaymentSummary(invoice, document.getElementById('input-islem-edit-id')?.value).remaining : null;
        hint.textContent = invoice ? `${invoice.faturaNo} · Kalan: ${remaining === null ? 'Ödeme geçmişi tamamlanmalı' : formatCurrency(remaining)}` : 'Fatura seçerseniz ödeme durumu ve kalan tutar birlikte güncellenir.';
    }
    updateTahsilatSummary();
};

window.openInvoicePayment = function(id) {
    const invoice = getDBArray('faturalar').find(item => String(item.id) === String(id));
    const cari = invoice ? findCariByReference(invoice.cariId, invoice.firma) : null;
    if (!invoice || !cari) return alert('Fatura veya cari bulunamadı.');
    const summary = getInvoicePaymentSummary(invoice);
    if (summary.legacy) return showToast({ type: 'info', message: 'Önce fatura detayındaki ödeme geçmişini tamamlayın.' });
    if (summary.remaining <= 0) return showToast({ type: 'info', message: 'Bu faturanın ödemesi tamamlanmış.' });
    closeModal('modal-fatura-detail');
    openIslemModal(cari.id, cari.adi);
    document.getElementById('input-islem-tipi').value = invoice.tur === 'kesilen' ? 'tahsilat' : 'odeme_yaptik';
    updateIslemTipiInfo();
    document.getElementById('input-islem-payment-invoice-id').value = String(invoice.id);
    // A collection saved without choosing an invoice already pays part of it (see applyUnlinkedCollections), so only the rest is offered.
    const open = invoice.tur === 'kesilen' ? getCollectionRows().find(row => row.invoice === invoice)?.payment.remaining ?? 0 : summary.remaining;
    document.getElementById('input-islem-tutar').value = open > 0 ? open : '';
    if (open < summary.remaining) showToast({ type: 'warning', duration: 9000, title: 'Bu cariden gelen başka tahsilat var', message: open > 0
        ? `${formatCurrency(roundMoney(summary.remaining - open))} tutarında faturaya bağlanmamış tahsilat bu faturadan düşüldü; kalan ${formatCurrency(open)}.`
        : 'Faturaya bağlanmamış tahsilatlar bu faturanın tamamını karşılıyor. Yeni bir ödeme aldıysanız tutarı yazın.' });
    document.getElementById('input-islem-aciklama').value = `${invoice.faturaNo} ${invoice.tur === 'kesilen' ? 'tahsilatı' : 'ödemesi'}`;
    updatePaymentInvoiceSummary();
    markModalFormClean('modal-islem');
};

window.saveInvoicePaymentHistory = function(id) {
    const invoice = getDBArray('faturalar').find(item => String(item.id) === String(id));
    if (!invoice || (!getInvoicePaymentSummary(invoice).legacy && invoice.paymentOpeningAmount === undefined)) return;
    const input = document.getElementById('invoice-history-paid');
    const value = input?.value;
    const paid = roundMoney(Number(value));
    const linkedPaid = getInvoicePaymentSummary(invoice).linkedPaid;
    if (value === '' || !Number.isFinite(Number(value)) || paid < linkedPaid || paid > roundMoney(invoice.tutar)) return alert(`Ödenen toplam ${formatCurrency(linkedPaid)} ile ${formatCurrency(invoice.tutar)} arasında olmalı.`);
    invoice.paymentOpeningAmount = roundMoney(paid - linkedPaid);
    invoice.paymentTrackingVersion = 1;
    addAuditLog('Güncellendi', 'Fatura', invoice.id, `${invoice.faturaNo} ödeme geçmişi: ${formatCurrency(paid)}. Cari ve kasa bakiyeleri değiştirilmedi.`);
    saveDB();
    showFaturaDetail(invoice.id);
    showToast({ type: 'success', title: 'Ödeme geçmişi tamamlandı', message: 'Faturanın kalan tutarı güncellendi. Yeni para hareketi oluşturulmadı.' });
};

function getInvoiceDocumentLine(fatura) {
    return fatura.documentSnapshot?.line || {
        ...getSavedInvoiceAmounts(fatura, getDBArray('isEmirleri').find(order => String(order.id) === String(fatura.orderId))),
        description: fatura.aciklama || 'Fatura tutarı', orderNo: fatura.orderNo || ''
    };
}

// Invoices print only their frozen breakdown, and only while it still reproduces the invoiced amount.
function getInvoiceLineItems(fatura, line) {
    const items = Array.isArray(fatura.documentSnapshot?.items) ? fatura.documentSnapshot.items : [];
    const sum = roundMoney(items.reduce((total, item) => total + (Number(item.amount) || 0), 0));
    if (items.length > 1 && Math.abs(sum - roundMoney(line.gross)) <= 0.01) return items;
    return [{ title: line.description, description: '', chips: [], quantity: null, unit: '', unitPrice: null, amount: line.gross }];
}

window.printInvoiceDocument = function(faturaId) {
    const fatura = getDBArray('faturalar').find(f => String(f.id) === String(faturaId));
    if (!fatura) return alert('Yazdırılacak fatura bulunamadı.');

    const line = getInvoiceDocumentLine(fatura);
    const cari = findCariByReference(fatura.cariId, fatura.firma);
    const outgoing = fatura.tur === 'kesilen';
    const title = outgoing ? 'Fatura Belgesi' : 'Alınan Fatura Kaydı';
    const referenceHTML = line.orderNo ? `<div class="document-card-label">İş Emri</div><div class="document-card-value">${escapeHTML(line.orderNo)}</div>` : '';
    const lineItems = getInvoiceLineItems(fatura, line);
    const contentHTML = `
        ${getPrintBrandHTML(title, getPrintMetaHTML([
            ['Fatura No', fatura.faturaNo],
            ['Tarih', fatura.faturaTarihi || fatura.tarih || formatTRDate()],
            ['Vade', fatura.vadeTarihi, true],
            ['Ödeme', getInvoicePaymentLabel(fatura)]
        ]), fatura.documentSnapshot?.issuer, outgoing ? 'Fatura bilgi dökümü' : 'Alış kaydı')}
        ${getPrintPartyHTML(outgoing ? 'Müşteri' : 'Tedarikçi', fatura.documentSnapshot?.customer?.adi || fatura.firma || cari?.adi,
            fatura.documentSnapshot?.customer || { ...cari, vergiNo: fatura.vergiNo || cari?.vergiNo }, referenceHTML)}
        <div class="section-heading"><h2>Fatura İçeriği</h2><span>${lineItems.length} satır</span></div>
        ${getPrintLineItemsHTML(lineItems, 'service-lines')}
        <div class="document-footer-grid">
            <div>${outgoing ? getPrintPaymentBoxHTML(fatura.faturaNo ? `Açıklamaya ${fatura.faturaNo} yazınız.` : '') : ''}</div>
            ${getPrintTotalsHTML(line, 'Fatura tutar özeti')}
        </div>
        <div class="document-footnote">${outgoing ? 'Bilgilendirme amaçlıdır. Resmî fatura yerine geçmez.' : 'Uygulamada kayıtlı alış faturasının bilgi dökümüdür.'}</div>
    `;

    openPrintPreview(title, contentHTML, '', {
        issuer: fatura.documentSnapshot?.issuer,
        share: {
            phone: cari?.tel || cari?.telefon || '',
            customerName: fatura.firma || cari?.adi || '',
            documentNo: fatura.faturaNo || ''
        }
    });
};

function renderInvoiceOrderOptions(cariId) {
    const orderSelect = document.getElementById('input-islem-order-id');
    if (!orderSelect) return;

    const orders = getInvoiceableOrdersForCari(cariId);
    const options = [
        '<option value="">Serbest fatura / iş emri seçme</option>',
        ...orders.map(order => {
            const label = `${order.orderNo || 'İş Emri'} - ${formatCurrency(order.total)} - ${order.description || order.islemTipi || 'Teslim edilen iş'}`;
            return `<option value="${order.id}">${escapeHTML(label)}</option>`;
        })
    ];

    orderSelect.innerHTML = options.join('');
}

window.applySelectedOrderToInvoice = function() {
    const orderId = document.getElementById('input-islem-order-id')?.value;
    const tutarEl = document.getElementById('input-islem-tutar');
    const aciklamaEl = document.getElementById('input-islem-aciklama');
    if (!orderId || !tutarEl) return;

    const order = getDBArray('isEmirleri').find(o => o.id == orderId);
    if (!order) return;

    tutarEl.value = roundMoney(order.total);
    if (aciklamaEl && !plainText(aciklamaEl.value)) {
        aciklamaEl.value = `${order.orderNo || 'İş emri'} faturası - ${order.description || 'Teslim edilen iş'}`;
    }
};

function getTahsilEdilebilirBorc(cari) {
    const invoice = getSelectedPaymentInvoice();
    if (invoice && invoiceMatchesCari(invoice, cari?.id, cari?.adi)) {
        return getInvoicePaymentSummary(invoice, document.getElementById('input-islem-edit-id')?.value).remaining ?? 0;
    }
    let effectiveBalance = Number(cari?.bakiye) || 0;
    const editId = document.getElementById('input-islem-edit-id')?.value || '';
    if (editId) {
        const original = getDBArray('islemler').find(item => String(item.id) === String(editId));
        if (original && String(original.cariId) === String(cari?.id)) {
            effectiveBalance = roundMoney(effectiveBalance - (Number(original.bakiyeDegisimi) || 0));
        }
    }
    return roundMoney(Math.max(effectiveBalance, 0));
}

window.fillFullTahsilatAmount = function() {
    const tutarEl = document.getElementById('input-islem-tutar');
    const cari = getCurrentIslemCari();
    if (!tutarEl || !cari) return;

    const borc = getTahsilEdilebilirBorc(cari);
    tutarEl.value = borc > 0 ? borc : '';
    updateTahsilatSummary();
};

window.updateTahsilatSummary = function() {
    const tip = document.getElementById('input-islem-tipi')?.value;
    const summaryEl = document.getElementById('tahsilat-summary');
    if (!summaryEl) return;

    if (tip !== 'tahsilat') {
        summaryEl.style.display = 'none';
        return;
    }

    const cari = getCurrentIslemCari();
    const borc = getTahsilEdilebilirBorc(cari);
    const tutar = roundMoney(parseFloat(document.getElementById('input-islem-tutar')?.value || '0') || 0);
    const kalan = roundMoney(Math.max(borc - tutar, 0));

    const label = document.getElementById('tahsilat-balance-label');
    if (label) label.textContent = getSelectedPaymentInvoice() ? 'Faturanın Kalan Tutarı' : 'Müşterinin Toplam Borcu';
    const currentEl = document.getElementById('tahsilat-current-balance');
    const enteredEl = document.getElementById('tahsilat-entered-amount');
    const remainingEl = document.getElementById('tahsilat-remaining-balance');

    if (currentEl) currentEl.textContent = formatCurrency(borc);
    if (enteredEl) enteredEl.textContent = formatCurrency(tutar);
    if (remainingEl) {
        remainingEl.textContent = formatCurrency(kalan);
        remainingEl.style.color = kalan === 0 && borc > 0 ? 'var(--success)' : 'var(--text-main)';
    }

    summaryEl.style.display = 'block';
};

window.openOrderCollection = function(orderId) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    const cari = order ? findCariByReference(order.customerId, order.customerName) : null;
    if (!order || !cari) return alert('İş emri veya bağlı cari bulunamadı.');
    const paidTotal = getOrderLinkedRecords(order).payments.reduce((total, item) => total + (Number(item.tutar) || 0), 0);
    const remaining = roundMoney(Math.max((Number(order.total) || 0) - paidTotal, 0));

    navigateToLinkedModule('accounts', () => {
        openIslemModal(cari.id, cari.adi);
        document.getElementById('input-islem-tipi').value = 'tahsilat';
        document.getElementById('input-islem-payment-order-id').value = order.id;
        document.getElementById('input-islem-aciklama').value = `${order.orderNo || 'İş emri'} tahsilatı`;
        document.getElementById('input-islem-tutar').value = remaining > 0 ? remaining : '';
        updateIslemTipiInfo();
        updateTahsilatSummary();
    });
};

window.openOrderInvoice = function(orderId) {
    const order = getDBArray('isEmirleri').find(item => String(item.id) === String(orderId));
    if (!order) return alert('İş emri bulunamadı.');
    const linkedInvoice = getDBArray('faturalar').find(item => String(item.orderId) === String(order.id));
    if (linkedInvoice) {
        navigateToLinkedModule('invoices', () => showFaturaDetail(linkedInvoice.id));
        return;
    }
    if (order.durum !== 'Teslim Edildi') return alert('Fatura oluşturmak için iş emrinin teslim edilmiş olması gerekir.');

    navigateToLinkedModule('invoices', () => {
        invoiceTabFilter = 'kesilen';
        renderCariler();
        renderInvoices();
        openFaturaModal();
        const firmSelect = document.getElementById('input-fatura-firma');
        if (firmSelect) firmSelect.value = String(order.customerId);
        populateInvoiceOrderOptions();
        const orderSelect = document.getElementById('input-fatura-order');
        if (orderSelect) orderSelect.value = String(order.id);
        applyInvoiceOrderSelection();
    });
};

window.setInvoiceTab = function(tab) {
    invoiceTabFilter = tab;
    window.pageInvoices = 1;
    const btnKesilen = document.getElementById('inv-tab-kesilen');
    const btnAlinan = document.getElementById('inv-tab-alinan');
    if (btnKesilen) btnKesilen.className = tab === 'kesilen' ? 'btn btn-primary' : 'btn btn-outline';
    if (btnAlinan) btnAlinan.className = tab === 'alinan' ? 'btn btn-primary' : 'btn btn-outline';
    renderInvoices();
};

function renderInvoices() {
    const tbody = document.getElementById('invoices-tbody');
    if (!tbody) return;

    if (!db.faturalar) db.faturalar = [];
    const faturalar = getFilteredInvoicesForReport();

    const kesilen = faturalar.filter(f => f.tur === 'kesilen');
    const alinan = faturalar.filter(f => f.tur === 'alinan');

    const toplamKesilen = kesilen.reduce((a, f) => a + (f.tutar || 0), 0);
    const toplamAlinan = alinan.reduce((a, f) => a + (f.tutar || 0), 0);

    const elKesilen = document.getElementById('inv-total-kesilen');
    const elAlinan = document.getElementById('inv-total-alinan');
    if (elKesilen) elKesilen.textContent = formatCurrency(toplamKesilen);
    if (elAlinan) elAlinan.textContent = formatCurrency(toplamAlinan);

    const filtered = invoiceTabFilter === 'kesilen' ? kesilen : alinan;
    const reversedFiltered = applyListSort('invoices', [...filtered].reverse(), {
        number: item => item.faturaNo || '',
        date: item => parseTRDate(item.tarih || ''),
        company: item => item.firma || '',
        description: item => item.aciklama || '',
        amount: item => Number(item.tutar) || 0
    });

    // Sayfalama (Pagination) - Faturalar
    window.pageInvoices = window.pageInvoices || 1;
    const itemsPerPage = getListPageSize('invoices');
    const totalPages = Math.ceil(reversedFiltered.length / itemsPerPage) || 1;
    
    if (window.pageInvoices > totalPages) window.pageInvoices = totalPages;
    if (window.pageInvoices < 1) window.pageInvoices = 1;

    const startIndex = (window.pageInvoices - 1) * itemsPerPage;
    const paginatedItems = reversedFiltered.slice(startIndex, startIndex + itemsPerPage);

    // Update pagination UI
    const pageInfo = document.getElementById('invoices-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pageInvoices, totalPages, reversedFiltered.length, itemsPerPage);

    const btnPrev = document.getElementById('btn-invoices-prev');
    const btnNext = document.getElementById('btn-invoices-next');
    
    if (btnPrev) btnPrev.disabled = window.pageInvoices <= 1;
    if (btnNext) btnNext.disabled = window.pageInvoices >= totalPages;

    tbody.innerHTML = paginatedItems.length ? paginatedItems.map(f => `
        <tr style="cursor:pointer;" onclick="showFaturaDetail(${f.id})">
            ${renderSelectionCell('invoices', f.id)}
            <td><span class="badge" style="background:rgba(69,123,157,0.2); color:var(--secondary); border:1px solid var(--secondary);">${escapeHTML(f.faturaNo)}</span></td>
            <td style="color:var(--text-muted);">${escapeHTML(f.tarih)}</td>
            <td><strong>${escapeHTML(f.firma)}</strong></td>
            <td style="color:var(--text-muted); font-size:13px;">${escapeHTML(f.aciklama || '-')}<br><span class="dashboard-muted-text">Vade: ${escapeHTML(f.vadeTarihi || '-')} · ${getInvoicePaymentLabel(f)}</span>${renderAttachmentBadge(f)}</td>
            <td style="text-align:right; font-weight:600; color:${f.tur === 'kesilen' ? 'var(--success)' : 'var(--alert)'};">${f.tur === 'kesilen' ? '+' : '-'}${formatCurrency(f.tutar)}<div class="dashboard-muted-text">Kalan: ${getInvoicePaymentSummary(f).remaining === null ? 'Belirtilmemiş' : formatCurrency(getInvoicePaymentSummary(f).remaining)}</div></td>
            <td style="text-align:right;"><div class="table-actions">
                ${!getInvoicePaymentSummary(f).legacy && getInvoicePaymentSummary(f).remaining > 0 ? `<button class="btn btn-outline table-action-button" aria-label="${f.tur === 'kesilen' ? 'Faturaya tahsilat ekle' : 'Faturaya ödeme ekle'}" onclick="event.stopPropagation(); openInvoicePayment(${f.id})"><i class="fa-solid fa-wallet" aria-hidden="true"></i> ${f.tur === 'kesilen' ? 'Tahsilat' : 'Ödeme'}</button>` : ''}
                <button class="btn btn-outline table-action-button" aria-label="Faturayı yazdır" title="Yazdır" onclick="event.stopPropagation(); printInvoiceDocument(${f.id})"><i class="fa-solid fa-print" aria-hidden="true"></i> Yazdır</button>
                <button class="btn btn-danger table-action-button" aria-label="Faturayı sil" title="Sil" onclick="event.stopPropagation(); deleteFatura(${f.id})"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
            </div></td>
        </tr>
    `).join('') : renderTableEmptyState(7, invoiceTabFilter === 'kesilen' ? 'Henüz kesilen fatura yok.' : 'Henüz alınan fatura yok.', 'Yeni bir fatura eklediğinizde bu listede görünecek.', 'fa-file-invoice');
    updateReportSelectionUI('invoices');
}

window.prevInvoicesPage = function() {
    if (window.pageInvoices > 1) {
        window.pageInvoices--;
        renderInvoices();
    }
}

window.nextInvoicesPage = function() {
    window.pageInvoices = (window.pageInvoices || 1) + 1;
    renderInvoices();
}

window.showFaturaDetail = function(id) {
    const f = (db.faturalar || []).find(x => String(x.id) === String(id));
    if (!f) return;

    const turLabel = f.tur === 'kesilen' ? 'Kesilen Fatura' : 'Alınan Fatura';
    const turIcon = f.tur === 'kesilen' ? 'fa-arrow-up-from-bracket' : 'fa-download';
    const turColor = f.tur === 'kesilen' ? 'var(--success)' : 'var(--alert)';

    const payment = getInvoicePaymentSummary(f);
    const html = `
        <div class="modal-content glass-panel" style="max-width:500px;">
            <div class="flex-between mb-4">
                <h3><i class="fa-solid ${turIcon}" aria-hidden="true"></i> Fatura Detayı</h3>
                <button class="btn-close" onclick="closeModal('modal-fatura-detail')"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <table class="data-table" style="width:100%;">
                <tbody>
                    <tr><td style="color:var(--text-muted); width:140px;">Fatura Türü</td><td><span class="badge ${f.tur === 'kesilen' ? 'success' : ''}" style="${f.tur === 'alinan' ? 'background:rgba(230,57,70,0.2); color:var(--alert); border:1px solid var(--alert);' : ''}">${turLabel}</span></td></tr>
                    <tr><td style="color:var(--text-muted);">Fatura No</td><td><strong>${escapeHTML(f.faturaNo)}</strong></td></tr>
                    <tr><td style="color:var(--text-muted);">Tarih</td><td>${escapeHTML(f.tarih)}</td></tr>
                    <tr><td style="color:var(--text-muted);">Vade / Ödeme</td><td>${escapeHTML(f.vadeTarihi || '-')} · ${getInvoicePaymentLabel(f)}</td></tr>
                    ${f.seriSira ? `<tr><td style="color:var(--text-muted);">Seri / Sıra</td><td>${escapeHTML(f.seriSira)}</td></tr>` : ''}
                    ${f.vergiNo ? `<tr><td style="color:var(--text-muted);">Vergi No</td><td>${escapeHTML(f.vergiNo)}</td></tr>` : ''}
                    <tr><td style="color:var(--text-muted);">Firma / Müşteri</td><td><strong>${escapeHTML(f.firma)}</strong></td></tr>
                    <tr><td style="color:var(--text-muted);">Açıklama</td><td>${escapeHTML(f.aciklama || '-')}</td></tr>
                    ${f.ek ? `<tr><td style="color:var(--text-muted);">Belge Eki</td><td><strong>${escapeHTML(f.ek.name || 'Ek belge')}</strong>${f.ek.note ? `<br><span class="dashboard-muted-text">${escapeHTML(f.ek.note)}</span>` : ''}</td></tr>` : ''}
                    <tr><td style="color:var(--text-muted);">KDV'siz Tutar</td><td>${formatCurrency(getInvoiceDocumentLine(f).subTotal)}</td></tr>
                    <tr><td style="color:var(--text-muted);">KDV (${escapeHTML(getInvoiceDocumentLine(f).taxRate)}%)</td><td>${formatCurrency(getInvoiceDocumentLine(f).tax)}</td></tr>
                    <tr style="border-top:2px solid var(--border);"><td style="font-weight:700; font-size:15px; padding-top:10px;">GENEL TOPLAM</td><td style="font-weight:700; font-size:20px; color:${turColor}; padding-top:10px;">${f.tur === 'kesilen' ? '+' : '-'}${formatCurrency(f.tutar)}</td></tr>
                    <tr><td>${f.tur === 'kesilen' ? 'Tahsil Edilen' : 'Ödenen'}</td><td>${payment.paid === null ? 'Önceki kayıtta tutar belirtilmemiş' : formatCurrency(payment.paid)}</td></tr>
                    <tr><td><strong>Kalan Tutar</strong></td><td><strong>${payment.remaining === null ? 'Belirtilmemiş' : formatCurrency(payment.remaining)}</strong></td></tr>
                </tbody>
            </table>
            ${payment.legacy || f.paymentOpeningAmount !== undefined ? `<div class="form-group" style="margin-top:16px;">
                <label for="invoice-history-paid">Önceki kayıtlarda ödenen toplam (₺)</label>
                <input id="invoice-history-paid" class="form-control" data-money="true" type="number" min="${payment.linkedPaid}" max="${f.tutar}" step="0.01" value="${payment.paid ?? ''}">
                <p class="dashboard-muted-text">Ödeme geçmişini tamamlar. Cari ve kasa bakiyelerini değiştirmez; yeni tahsilat oluşturmaz.</p>
                <button type="button" class="btn btn-outline" onclick="saveInvoicePaymentHistory(${f.id})">Ödeme Geçmişini Tamamla</button>
            </div>` : ''}
            ${payment.movements.length ? `<div style="margin-top:16px;"><strong>Bağlı Ödemeler</strong><div class="table-responsive"><table class="data-table"><thead><tr><th>Tarih</th><th>Tutar</th><th>İşlem</th></tr></thead><tbody>${payment.movements.map(m => `<tr><td>${escapeHTML(m.tarih)}</td><td>${formatCurrency(m.tutar)}</td><td>${canEditCariMovement(m) ? `<button type="button" class="btn btn-outline" onclick="closeModal('modal-fatura-detail'); openEditCariMovement(${m.id})">Düzelt</button>` : ''} ${canReverseCariMovement(m) ? `<button type="button" class="btn btn-outline" onclick="closeModal('modal-fatura-detail'); reverseCariMovement(${m.id})">Geri Al</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
            <div class="modal-actions" style="display:flex; flex-wrap:wrap; gap:8px;">
                ${!payment.legacy && payment.remaining > 0 ? `<button type="button" class="btn btn-primary" onclick="openInvoicePayment(${f.id})">${f.tur === 'kesilen' ? 'Tahsilat Ekle' : 'Ödeme Ekle'}</button>` : ''}
                <button class="btn btn-primary" style="flex:1;" onclick="printInvoiceDocument(${f.id})">
                    <i class="fa-solid fa-print"></i> Yazdır
                </button>
                <button class="btn btn-danger" style="flex:1;" onclick="deleteFatura(${f.id})">
                    <i class="fa-solid fa-trash-can"></i> Sil
                </button>
            </div>
        </div>`;

    let modal = document.getElementById('modal-fatura-detail');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-fatura-detail';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }
    modal.innerHTML = html;
    openModal('modal-fatura-detail');
    modal.onclick = function(e) { if (e.target === modal) closeModal('modal-fatura-detail'); };
};

function getSelectedInvoiceModalOrder() {
    const orderId = document.getElementById('input-fatura-order')?.value || '';
    return orderId ? getDBArray('isEmirleri').find(order => order.id == orderId) : null;
}

// The due date follows the customer and the invoice date until it is written by hand.
window.updateInvoiceDueDate = function() {
    const cari = findCariByReference(document.getElementById('input-fatura-firma')?.value || '');
    const invoiceDateEl = document.getElementById('input-fatura-tarih');
    const dueDateEl = document.getElementById('input-fatura-vade');
    if (!invoiceDateEl?.value || !dueDateEl || dueDateEl.dataset.manual === 'true') return;
    const due = new Date(`${invoiceDateEl.value}T12:00:00`);
    if (Number.isNaN(due.getTime())) return;
    due.setDate(due.getDate() + Math.max(0, Number(cari?.vadeGun) || 0));
    dueDateEl.value = toDateInputValue(due);
    refreshDateInputDisplay();
};

function resetInvoiceForm() {
    ['no', 'firma', 'order', 'aciklama', 'matrah', 'kdv-tutari', 'tutar', 'seri', 'vergi-no', 'tarih', 'vade'].forEach(name => { document.getElementById(`input-fatura-${name}`).value = ''; });
    // The next invoice starts from today and the default rate, not from the previous invoice's values.
    document.getElementById('input-fatura-kdv-orani').value = '20';
    document.getElementById('input-fatura-odeme-durumu').value = 'odenmedi';
    ['matrah', 'kdv-orani', 'tutar'].forEach(name => {
        const element = document.getElementById(`input-fatura-${name}`);
        element.readOnly = false;
        element.classList.remove('form-control-readonly');
    });
    delete document.getElementById('input-fatura-tutar').dataset.invoiceOrderId;
    delete document.getElementById('input-fatura-aciklama').dataset.invoiceOrderDescription;
    delete document.getElementById('input-fatura-vade').dataset.manual;
    resetAttachmentInputs('input-fatura-ek', 'input-fatura-ek-not');
}

window.populateInvoiceOrderOptions = function() {
    const tur = document.getElementById('input-fatura-tur')?.value || invoiceTabFilter;
    const firmaId = document.getElementById('input-fatura-firma')?.value || '';
    const orderSelect = document.getElementById('input-fatura-order');
    const helper = document.getElementById('fatura-order-helper');
    updateInvoiceDueDate();
    if (!orderSelect) return;

    const previousValue = orderSelect.value;
    const orders = tur === 'kesilen' && firmaId && firmaId !== 'internal'
        ? getInvoiceableOrdersForCari(firmaId).filter(order =>
            !getDBArray('faturalar').some(invoice => invoice.orderId != null && invoice.orderId == order.id)
        )
        : [];

    orderSelect.innerHTML = '<option value="">Serbest fatura (iş emrine bağlı değil)</option>' +
        orders.map(order => {
            const description = plainText(order.description || order.aciklama || 'Teslim edilen iş');
            return `<option value="${escapeHTML(order.id)}">${escapeHTML(order.orderNo || 'İş emri')} - ${escapeHTML(description)} - ${escapeHTML(formatCurrency(order.total))}</option>`;
        }).join('');

    if (previousValue && orders.some(order => String(order.id) === String(previousValue))) {
        orderSelect.value = previousValue;
    }

    if (helper) {
        helper.textContent = firmaId && orders.length === 0
            ? 'Bu cari için faturalanmamış teslim edilmiş iş bulunmuyor. Serbest fatura yeni bir cari borç hareketi oluşturur.'
            : 'Serbest fatura yeni bir cari borç hareketi oluşturur.';
    }
    window.applyInvoiceOrderSelection();
};

window.applyInvoiceOrderSelection = function() {
    const linkedOrder = getSelectedInvoiceModalOrder();
    const amountEl = document.getElementById('input-fatura-tutar');
    const baseEl = document.getElementById('input-fatura-matrah');
    const rateEl = document.getElementById('input-fatura-kdv-orani');
    const descriptionEl = document.getElementById('input-fatura-aciklama');
    const helper = document.getElementById('fatura-order-helper');
    if (!amountEl) return;

    amountEl.readOnly = Boolean(linkedOrder);
    amountEl.classList.toggle('form-control-readonly', Boolean(linkedOrder));
    if (baseEl) {
        baseEl.readOnly = Boolean(linkedOrder);
        baseEl.classList.toggle('form-control-readonly', Boolean(linkedOrder));
    }
    if (rateEl) {
        rateEl.readOnly = Boolean(linkedOrder);
        rateEl.classList.toggle('form-control-readonly', Boolean(linkedOrder));
    }

    if (linkedOrder) {
        const linkedTaxRate = linkedOrder.taxRate == null ? 20 : Math.max(0, Number(linkedOrder.taxRate) || 0);
        amountEl.value = roundMoney(linkedOrder.total);
        if (baseEl) baseEl.value = roundMoney(linkedOrder.subTotal ?? (linkedOrder.total / (1 + linkedTaxRate / 100)));
        if (rateEl) rateEl.value = linkedTaxRate;
        amountEl.dataset.invoiceOrderId = String(linkedOrder.id);
        if (descriptionEl) {
            const automaticDescription = plainText(linkedOrder.description || linkedOrder.aciklama || `${linkedOrder.orderNo} teslim edilen iş`);
            descriptionEl.value = automaticDescription;
            descriptionEl.dataset.invoiceOrderDescription = automaticDescription;
        }
        if (helper) {
            helper.textContent = linkedOrder.bakiyeCariyeYansitildi === true
                ? `${linkedOrder.orderNo}: Tutar iş emrinden geldi. Cari borç teslimatta işlendiği için tekrar eklenmeyecek.`
                : `${linkedOrder.orderNo}: Tutar iş emrinden geldi ve fatura ile cari hesaba işlenecek.`;
        }
    } else if (amountEl.dataset.invoiceOrderId) {
        amountEl.value = '';
        delete amountEl.dataset.invoiceOrderId;
        if (descriptionEl?.dataset.invoiceOrderDescription && descriptionEl.value === descriptionEl.dataset.invoiceOrderDescription) {
            descriptionEl.value = '';
        }
        if (descriptionEl) delete descriptionEl.dataset.invoiceOrderDescription;
    }
    updateInvoiceTaxPreview(linkedOrder ? 'matrah' : 'total');
};

window.updateInvoiceTaxPreview = function(source = 'matrah') {
    const baseEl = document.getElementById('input-fatura-matrah');
    const rateEl = document.getElementById('input-fatura-kdv-orani');
    const taxEl = document.getElementById('input-fatura-kdv-tutari');
    const totalEl = document.getElementById('input-fatura-tutar');
    if (!baseEl || !rateEl || !taxEl || !totalEl) return { matrah: 0, kdvOrani: 0, kdvTutari: 0, tutar: 0 };
    // The box being typed in is left alone: rewriting it on every key turned 1500,50 into 50.
    const show = (element, value) => { if (element !== document.activeElement) element.value = value; };
    const linkedOrder = document.getElementById('input-fatura-tur')?.value === 'kesilen' ? getSelectedInvoiceModalOrder() : null;
    if (linkedOrder) {
        // The invoice of a finished job is exactly the job's own amounts, kuruş included.
        const amounts = getOrderStatementAmounts(linkedOrder);
        const tutar = roundMoney(linkedOrder.total), matrah = roundMoney(linkedOrder.subTotal ?? amounts.subTotal), kdvTutari = roundMoney(tutar - matrah);
        const kdvOrani = linkedOrder.taxRate == null ? 20 : Math.max(0, Number(linkedOrder.taxRate) || 0);
        baseEl.value = matrah; rateEl.value = kdvOrani; taxEl.value = kdvTutari; totalEl.value = tutar;
        return { matrah, kdvOrani, kdvTutari, tutar };
    }
    const rate = Math.max(0, Math.min(100, Number(rateEl.value) || 0));
    let base = Math.max(0, parseTRAmount(baseEl.value) || 0);
    let total = Math.max(0, parseTRAmount(totalEl.value) || 0);
    if (source === 'total' && total > 0) base = roundMoney(total / (1 + rate / 100));
    else { base = roundMoney(base); total = roundMoney(base + roundMoney(base * rate / 100)); }
    const tax = roundMoney(total - base);
    show(baseEl, base ? roundMoney(base) : '');
    taxEl.value = tax ? tax : '0';
    show(totalEl, total ? roundMoney(total) : '');
    return { matrah: roundMoney(base), kdvOrani: rate, kdvTutari: tax, tutar: roundMoney(total) };
};

window.updateInvoiceModalMode = function() {
    const tur = document.getElementById('input-fatura-tur')?.value || invoiceTabFilter;
    const orderContainer = document.getElementById('fatura-order-container');
    const flowNote = document.getElementById('fatura-flow-note');
    const amountEl = document.getElementById('input-fatura-tutar');
    const isOutgoing = tur === 'kesilen';

    if (orderContainer) orderContainer.style.display = isOutgoing ? 'block' : 'none';
    if (flowNote) flowNote.style.display = isOutgoing ? 'flex' : 'none';
    if (!isOutgoing && amountEl) {
        amountEl.readOnly = false;
        amountEl.classList.remove('form-control-readonly');
        const baseEl = document.getElementById('input-fatura-matrah');
        if (baseEl) { baseEl.readOnly = false; baseEl.classList.remove('form-control-readonly'); }
    }
    window.populateInvoiceOrderOptions();
};

window.openFaturaModal = function() {
    resetInvoiceForm();
    const turSelect = document.getElementById('input-fatura-tur');
    const turContainer = turSelect?.closest('.form-group');
    if (turSelect) {
        turSelect.value = invoiceTabFilter; // Aktif sekmeye göre otomatik ayarla
    }
    if (turContainer) {
        turContainer.style.display = 'none'; // Tür seçiciyi gizle
    }
    // Modal başlığını güncelle
    const title = document.querySelector('#modal-fatura h3');
    if (title) {
        title.textContent = invoiceTabFilter === 'kesilen' ? 'Yeni Kesilen Fatura Ekle' : 'Yeni Alınan Fatura Ekle';
    }
    const noEl = document.getElementById('input-fatura-no');
    if (noEl && !noEl.value) noEl.placeholder = invoiceTabFilter === 'kesilen' ? previewSerialNo('fatura') : 'Tedarikçinin fatura numarası';
    const invoiceDate = document.getElementById('input-fatura-tarih');
    const dueDate = document.getElementById('input-fatura-vade');
    if (invoiceDate && !invoiceDate.value) invoiceDate.value = toDateInputValue(new Date());
    if (dueDate && !dueDate.value) dueDate.value = toDateInputValue(new Date());
    refreshDateInputDisplay();
    window.updateInvoiceModalMode();
    openModal('modal-fatura');
};

window.saveFatura = function() {
    const unlock = beginModalSubmit('modal-fatura');
    if (!unlock) return;
    try {
        const tur = document.getElementById('input-fatura-tur').value;
        const enteredFaturaNo = document.getElementById('input-fatura-no').value.trim();
        // The series number is only taken once the invoice is really saved, so a failed check leaves no gap.
        // A received invoice carries the supplier's own number and never uses our sales series.
        let faturaNo = enteredFaturaNo || (tur === 'kesilen' ? previewSerialNo('fatura') : '');
        const firmaSelect = document.getElementById('input-fatura-firma');
        const firmaId = firmaSelect.value;
        const firma = firmaSelect.options[firmaSelect.selectedIndex]?.text || '';
        const aciklama = document.getElementById('input-fatura-aciklama').value.trim();
        const linkedOrder = tur === 'kesilen' ? getSelectedInvoiceModalOrder() : null;
        const tax = updateInvoiceTaxPreview(linkedOrder ? 'matrah' : 'total');
        const tutar = linkedOrder ? roundMoney(linkedOrder.total) : tax.tutar;
        const faturaTarihiEl = document.getElementById('input-fatura-tarih');
        const faturaTarihiInput = faturaTarihiEl?.value || toDateInputValue(new Date());
        if (faturaTarihiEl && !faturaTarihiEl.value) faturaTarihiEl.value = faturaTarihiInput;
        const vadeTarihiInput = document.getElementById('input-fatura-vade')?.value || '';
        const odemeDurumu = 'odenmedi';
        const seriSira = plainText(document.getElementById('input-fatura-seri')?.value || '');
        const vergiNo = plainText(document.getElementById('input-fatura-vergi-no')?.value || '');
        const ek = getAttachmentFromInputs('input-fatura-ek', 'input-fatura-ek-not');

        if (!validateModalFields('modal-fatura', [
            { id: 'input-fatura-firma', test: value => !!value && value !== 'internal', message: 'Gerçek bir cari seçin.' },
            { id: 'input-fatura-tarih', test: value => !!value, message: 'Fatura tarihini seçin.' },
            { id: 'input-fatura-matrah', test: value => parseTRAmount(value) > 0, message: 'KDV\'siz tutar sıfırdan büyük olmalı.' },
            { id: 'input-fatura-tutar', test: value => parseTRAmount(value) > 0, message: 'Sıfırdan büyük genel toplam girin.' }
        ])) return;
        if (!firmaId) return;
        if (tur !== 'kesilen' && !enteredFaturaNo) {
            setFieldError('input-fatura-no', 'Tedarikçinin fatura numarasını girin.');
            document.getElementById('input-fatura-no')?.focus();
            return;
        }
        if (firmaId === 'internal') return alert('Fatura için gerçek bir cari seçin. Firma içi üretim faturalandırılamaz.');
        if (!Number.isFinite(tutar) || tutar <= 0) return alert('Geçerli bir tutar girin!');

        const cari = findCariByReference(firmaId, firma);
        if (!cari) return alert(`Cari bulunamadı: ${firma}\n\nFatura kaydedilmedi.`);
        if (hasDuplicateInvoiceNo(faturaNo, { tur, cariId: cari.id })) {
            setFieldError('input-fatura-no', 'Bu fatura numarası daha önce kullanılmış. Farklı bir numara girin.');
            document.getElementById('input-fatura-no')?.focus();
            return;
        }
        if (linkedOrder && linkedOrder.customerId != cari.id) return alert('Seçilen iş emri bu cariye ait değil.');
        if (linkedOrder && linkedOrder.durum !== 'Teslim Edildi') return alert('Sadece teslim edilmiş iş emirleri faturalanabilir.');
        if (linkedOrder && linkedOrder.faturaKesildi === true) return alert('Bu iş emrinin faturası daha önce kesilmiş.');
        if (linkedOrder && getDBArray('faturalar').some(invoice => invoice.orderId != null && invoice.orderId == linkedOrder.id)) {
            return alert('Bu iş emri için daha önce fatura kaydı oluşturulmuş.');
        }

        if (!db.faturalar) db.faturalar = [];
        if (!enteredFaturaNo) faturaNo = generateSerialNo('fatura');
        const faturaId = createRecordId();
        const bakiyeDegisimi = tur === 'kesilen'
            ? (linkedOrder && linkedOrder.bakiyeCariyeYansitildi === true ? 0 : tutar)
            : -tutar;
        const fatura = {
            id: faturaId,
            tur: tur,
            faturaNo: faturaNo,
            cariId: cari.id,
            firma: cari.adi,
            aciklama: aciklama || (linkedOrder ? `${linkedOrder.orderNo} faturası` : ''),
            matrah: linkedOrder ? roundMoney(linkedOrder.subTotal ?? tax.matrah) : tax.matrah,
            kdvOrani: linkedOrder ? Number(linkedOrder.taxRate ?? tax.kdvOrani) : tax.kdvOrani,
            kdvTutari: linkedOrder ? roundMoney(linkedOrder.tax ?? (tutar - tax.matrah)) : tax.kdvTutari,
            tutar: tutar,
            tarih: toTRDateFromInput(faturaTarihiInput),
            faturaTarihi: toTRDateFromInput(faturaTarihiInput),
            vadeTarihi: vadeTarihiInput ? toTRDateFromInput(vadeTarihiInput) : '',
            odemeDurumu,
            paymentTrackingVersion: 1,
            discountAmount: linkedOrder?.discountAmount || 0,
            discountPercent: linkedOrder?.discountPercent ?? null,
            seriSira,
            vergiNo,
            cariYansitildi: true,
            cariBakiyeDegisimi: bakiyeDegisimi,
            orderId: linkedOrder?.id || null,
            orderNo: linkedOrder?.orderNo || '',
            ek,
            kaynak: linkedOrder ? 'is-emri-faturasi' : 'faturalar-modulu'
        };

        const hareket = addCariMovement(cari, {
            tip: tur === 'kesilen'
                ? `Kesilen Fatura (${faturaNo}${linkedOrder ? ` / ${linkedOrder.orderNo}` : ''})`
                : `Alınan Fatura (${faturaNo})`,
            aciklama: linkedOrder && bakiyeDegisimi === 0
                ? `${aciklama || `${linkedOrder.orderNo} faturası`}. Cari borç teslim aşamasında işlendiği için tekrar borç eklenmedi.`
                : (aciklama || (tur === 'kesilen' ? 'Kesilen fatura cari borca işlendi' : 'Alınan fatura cari borca işlendi')),
            faturaNo: faturaNo,
            faturaId: faturaId,
            // The account shows the invoice on its own date, not on the day it was typed in.
            tarih: getIslemDateTime(faturaTarihiInput),
            tutar: tutar,
            bakiyeDegisimi: bakiyeDegisimi,
            orderId: linkedOrder?.id || null,
            orderNo: linkedOrder?.orderNo || '',
            isSuccess: false,
            isGelir: false,
            ek
        });
        fatura.cariIslemId = hareket?.id || null;
        db.faturalar.push(fatura);
        if (linkedOrder) {
            linkedOrder.faturaKesildi = true;
            linkedOrder.faturaNo = faturaNo;
            linkedOrder.faturaTarihi = fatura.faturaTarihi;
            if (bakiyeDegisimi !== 0) linkedOrder.bakiyeCariyeYansitildi = true;
        }
        addAuditLog('Oluşturuldu', 'Fatura', fatura.id, `${fatura.faturaNo} / ${fatura.firma} / ${formatCurrency(fatura.tutar)}`);
        scheduleAttachmentArchive(ek, 'Faturalar', cari.adi);

        saveDB();
        closeModal('modal-fatura');
        renderInvoices();

        // Formu temizle
        resetInvoiceForm();

        showImpactSummary('Fatura kaydedildi', [
            { label: 'Cari', value: bakiyeDegisimi }
        ], {
            message: bakiyeDegisimi === 0
                ? `${cari.adi}: Cari borç teslimatta işlendiği için bakiye değişmedi.`
                : `${cari.adi} yeni bakiye: ${formatCurrency(cari.bakiye)}`,
            actions: linkedOrder ? [{ label: `${linkedOrder.orderNo || 'İş emri'} bağlantıları`, onClick: () => openOrderHistory(linkedOrder.id) }] : []
        });
    } catch(e) {
        alert('Fatura kaydedilirken hata oluştu: ' + e.message);
    } finally {
        unlock();
    }
};

window.deleteFatura = function(id) {
    const fatura = (db.faturalar || []).find(f => f.id === id);
    if (!fatura) return alert('Fatura kaydı bulunamadı.');
    const payment = getInvoicePaymentSummary(fatura);
    if (payment.linkedPaid > 0 || Number(fatura.paymentOpeningAmount) > 0 || payment.legacy) return alert('Ödemesi bulunan fatura silinemez. Önce fatura detayından bağlı ödemeleri geri alın veya hatalı ödeme geçmişini düzeltin.');
    confirmAction('Bu fatura kaydı silinsin mi? Cari etkisi varsa geri alınacak.', () => {
        if (!getDBArray('faturalar').includes(fatura)) return alert('Bu fatura daha önce kaldırıldı.');
        const currentPayment = getInvoicePaymentSummary(fatura);
        if (currentPayment.linkedPaid > 0 || Number(fatura.paymentOpeningAmount) > 0 || currentPayment.legacy) {
            return alert('Faturaya ödeme işlendiği için silme durduruldu. Önce bağlı ödemeleri kontrol edin.');
        }
        const originalBakiyeDegisimi = typeof fatura.cariBakiyeDegisimi === 'number'
            ? fatura.cariBakiyeDegisimi
            : (fatura.tur === 'kesilen' ? fatura.tutar : -fatura.tutar);

        if (fatura.cariYansitildi) {
            const cari = findCariByReference(fatura.cariId, fatura.firma);
            if (!cari) {
                alert(`Cari bulunamadı: ${fatura.firma}\n\nFatura silinmedi; çünkü cari bakiyesi geri alınamadı.`);
                return;
            }

            const originalMovement = getDBArray('islemler').find(item => String(item.id) === String(fatura.cariIslemId));
            if (originalMovement?.reversedBy) return alert('Faturanın cari etkisi daha önce geri alınmış. Hesap kontrolünden kaydı inceleyin.');
            const cancellation = addCariMovement(cari, {
                tip: `Fatura Silindi (${fatura.faturaNo})`,
                aciklama: originalBakiyeDegisimi === 0
                    ? 'Fatura kaydı iptal edildi. Satış teslim aşamasında cari hesaba işlendiği için bakiye değişmedi.'
                    : 'Fatura kaydı silindi, cari etkisi geri alındı.',
                faturaNo: fatura.faturaNo,
                faturaId: fatura.id,
                reversalOf: originalMovement?.id || null,
                orderId: fatura.orderId || null,
                orderNo: fatura.orderNo || '',
                tutar: fatura.tutar,
                bakiyeDegisimi: -originalBakiyeDegisimi,
                isSuccess: false,
                isGelir: false
            });
            if (originalMovement && cancellation) originalMovement.reversedBy = cancellation.id;
        }

        if (fatura.orderId) {
            const order = getDBArray('isEmirleri').find(o => o.id == fatura.orderId);
            if (order) {
                order.faturaKesildi = false;
                order.faturaNo = '';
                order.faturaTarihi = '';
                // The invoice carried the order's receivable; reversing it returns the order to "not reflected".
                if (fatura.cariYansitildi && roundMoney(originalBakiyeDegisimi) !== 0) order.bakiyeCariyeYansitildi = false;
            }
        }

        addAuditLog('Silindi', 'Fatura', fatura.id, `${fatura.faturaNo} / ${fatura.firma} / ${formatCurrency(fatura.tutar)}`);
        db.faturalar = (db.faturalar || []).filter(f => f.id !== id);
        saveDB();
        renderInvoices();
        closeModal('modal-fatura-detail');
        showImpactSummary('Fatura silindi', [{ label: 'Cari', value: -originalBakiyeDegisimi }], {
            message: originalBakiyeDegisimi === 0 ? 'Fatura kaldırıldı; cari bakiye teslimatta işlendiği için değişmedi.' : 'Faturanın cari etkisi geri alındı.'
        });
    }, { title: 'Fatura Kaydını Sil', confirmLabel: 'Faturayı Sil' });
};

// Read-only finance follow-up. These views never allocate payments or repair records.
let collectionsPage = 1;

let activePaymentOverviewCariId = null;

function financeDay(value) {
    const text = String(value || '').trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/) || text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s|$)/);
    if (!match) return null;
    const iso = text.includes('-');
    const [year, month, day] = iso ? [+match[1], +match[2], +match[3]] : [+match[3], +match[2], +match[1]];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return date.getTime() / 86400000;
}

// Money already received or paid cannot be dated after today; future amounts belong in plans.
function isFutureFinanceDate(value) {
    const day = financeDay(value);
    return day !== null && day > financeDay(toDateInputValue(new Date()));
}

function financeCariFor(record, database = db) {
    if (record.cariId != null) return (database.cariler || []).find(c => String(c.id) === String(record.cariId)) || null;
    const matches = (database.cariler || []).filter(c => normalizeLookupText(c.adi) === normalizeLookupText(record.firma));
    return matches.length === 1 ? matches[0] : null;
}

function getCollectionRows(database = db, now = new Date()) {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
    const paymentIndex = buildInvoicePaymentIndex(database);
    const rows = (database.faturalar || []).filter(invoice => invoice.tur === 'kesilen').map(invoice => {
        const payment = getInvoicePaymentSummary(invoice, '', database, paymentIndex);
        const due = financeDay(invoice.vadeTarihi);
        const days = due === null ? null : today - due;
        const status = payment.remaining === null ? 'unknown' : days === null ? 'undated' : days > 0 ? 'overdue' : days === 0 ? 'today' : days >= -7 ? 'soon' : 'future';
        return { invoice, payment, cari: financeCariFor(invoice, database), due, days, status };
    });
    applyUnlinkedCollections(rows, database);
    return rows.filter(row => row.payment.remaining === null || row.payment.remaining > 0);
}

// Cheque collections and collections saved without choosing an invoice still pay the customer's invoices.
// They are applied to the oldest due invoices, but never beyond what the account balance shows as paid,
// because an unlinked collection may also be for work that was charged without an invoice.
function applyUnlinkedCollections(rows, database = db) {
    const countedIds = new Set(rows.flatMap(row => (row.payment.movements || []).map(movement => String(movement.id))));
    const byCari = new Map();
    rows.forEach(row => {
        if (!row.cari || row.payment.remaining === null || row.payment.remaining <= 0) return;
        const key = String(row.cari.id);
        if (!byCari.has(key)) byCari.set(key, []);
        byCari.get(key).push(row);
    });
    if (!byCari.size) return;
    const collections = (database.islemler || [])
        .filter(movement => getCariMovementFormType(movement) === 'tahsilat' || movement.isGelir === true)
        .map(movement => ({ movement, cariId: String(financeCariFor(movement, database)?.id ?? '') }));
    for (const [cariId, cariRows] of byCari) {
        const cari = cariRows[0].cari;
        const unlinked = roundMoney(collections
            .filter(item => item.cariId === cariId)
            .map(item => item.movement)
            .filter(movement => !movement.reversedBy && !movement.reversalOf && !movement.quickSaleId && movement.paymentInvoiceId == null)
            .filter(movement => Number(movement.bakiyeDegisimi) < 0 && !countedIds.has(String(movement.id)))
            .reduce((sum, movement) => sum + Math.abs(Number(movement.bakiyeDegisimi) || 0), 0));
        if (unlinked <= 0) continue;
        const open = roundMoney(cariRows.reduce((sum, row) => sum + row.payment.remaining, 0));
        let credit = roundMoney(Math.min(unlinked, open - Math.max(roundMoney(Number(cari.bakiye) || 0), 0)));
        if (credit <= 0) continue;
        const ordered = [...cariRows].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) ||
            parseTRDate(a.invoice.tarih) - parseTRDate(b.invoice.tarih));
        for (const row of ordered) {
            if (credit <= 0) break;
            const applied = roundMoney(Math.min(credit, row.payment.remaining));
            const remaining = roundMoney(row.payment.remaining - applied);
            row.payment = { ...row.payment, remaining, paid: roundMoney((row.payment.paid || 0) + applied), unlinkedCredit: applied,
                status: remaining === 0 ? 'odendi' : 'kismi' };
            credit = roundMoney(credit - applied);
        }
    }
}

function collectionStatusLabel(row) {
    return ({ unknown: 'Ödeme geçmişi eksik', undated: 'Vade belirtilmedi', overdue: `${row.days} gün gecikti`, today: 'Bugün vadeli', soon: `${-row.days} gün sonra`, future: `${-row.days} gün sonra` })[row.status];
}

function financeSummaryCard(label, value, detail = '') {
    return `<div class="finance-summary-card"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong><small>${escapeHTML(detail)}</small></div>`;
}

function filterCollections() { collectionsPage = 1; renderCollections(); }

function changeCollectionsPage(delta) { collectionsPage += delta; renderCollections(); }

function openCollectionsForCari(id) {
    const cari = getDBArray('cariler').find(c => String(c.id) === String(id));
    if (!cari) return;
    closeModal('modal-cari-ekstre');
    renderCollections();
    document.getElementById('collections-cari').value = String(cari.id);
    document.getElementById('collections-search').value = '';
    document.getElementById('collections-status').value = 'all';
    location.hash = 'collections'; switchView('collections'); filterCollections();
}

function renderCollections() {
    const tbody = document.getElementById('collections-tbody');
    if (!tbody) return;
    const all = getCollectionRows();
    const cariSelect = document.getElementById('collections-cari');
    const selectedCariId = cariSelect.value;
    cariSelect.innerHTML = '<option value="">Tüm müşteriler</option>' + [...getDBArray('cariler')].sort((a,b) => String(a.adi).localeCompare(String(b.adi),'tr')).map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.adi)} · ${escapeHTML(c.kodu || '')}</option>`).join('');
    cariSelect.value = selectedCariId;
    const total = rows => formatCurrency(roundMoney(rows.reduce((sum, r) => sum + (r.payment.remaining ?? 0), 0)));
    const unknown = all.filter(r => r.status === 'unknown').length;
    document.getElementById('collections-summary').innerHTML =
        financeSummaryCard('Açık fatura tutarı', total(all), `${all.length} fatura · ${unknown ? `${unknown} faturanın kalan tutarı bilinmiyor` : 'Tüm açık faturalar'}`) +
        financeSummaryCard('Geciken tutar', total(all.filter(r => r.status === 'overdue')), `${all.filter(r => r.status === 'overdue').length} fatura`) +
        financeSummaryCard('Bugün vadeli', total(all.filter(r => r.status === 'today')), `${all.filter(r => r.status === 'today').length} fatura`) +
        financeSummaryCard('Önümüzdeki 7 gün', total(all.filter(r => r.status === 'soon')), `${all.filter(r => r.status === 'soon').length} fatura`);
    const query = normalizeSearchText(document.getElementById('collections-search').value);
    const filter = document.getElementById('collections-status').value;
    const sort = document.getElementById('collections-sort').value;
    const rows = all.filter(r => (!cariSelect.value || String(r.cari?.id) === cariSelect.value) && (filter === 'all' || r.status === filter) && (!query || normalizeSearchText(`${r.cari?.adi || r.invoice.firma} ${r.cari?.kodu || ''} ${r.invoice.faturaNo}`).includes(query)));
    rows.sort((a, b) => {
        if (sort === 'customer') return String(a.cari?.adi || a.invoice.firma).localeCompare(String(b.cari?.adi || b.invoice.firma), 'tr') || (a.due ?? Infinity) - (b.due ?? Infinity);
        if (sort === 'amount') return (b.payment.remaining ?? -1) - (a.payment.remaining ?? -1);
        return (a.due ?? Infinity) - (b.due ?? Infinity) || String(a.invoice.faturaNo).localeCompare(String(b.invoice.faturaNo), 'tr');
    });
    const pages = Math.max(1, Math.ceil(rows.length / 25));
    collectionsPage = Math.max(1, Math.min(pages, collectionsPage));
    tbody.innerHTML = rows.slice((collectionsPage - 1) * 25, collectionsPage * 25).map(row => {
        const id = escapeJSStringForAttr(row.invoice.id);
        return `<tr><td><strong>${escapeHTML(row.cari?.adi || row.invoice.firma || 'Cari bulunamadı')}</strong><small>${escapeHTML(row.invoice.faturaNo || 'Fatura numarası yok')}${row.cari?.kodu ? ' · ' + escapeHTML(row.cari.kodu) : ''}</small></td>
            <td>${escapeHTML(row.invoice.vadeTarihi || '—')}</td><td><span class="finance-status ${row.status}">${escapeHTML(collectionStatusLabel(row))}</span></td>
            <td>${row.payment.remaining === null ? 'Bilinmiyor' : formatCurrency(row.payment.remaining)}</td><td><div class="finance-row-actions">
            <button type="button" class="btn btn-outline" onclick="showFaturaDetail(${id})">Fatura</button>
            ${row.payment.legacy ? `<button type="button" class="btn btn-outline" onclick="showFaturaDetail(${id})">Geçmişi Tamamla</button>` : `<button type="button" class="btn btn-primary" onclick="openInvoicePayment(${id})"${row.cari ? '' : ' disabled'}>Tahsilat</button>`}
            ${row.payment.remaining !== null && row.cari ? `<button type="button" class="btn btn-outline" onclick="openCollectionReminder(${id})" aria-label="${escapeHTML(row.invoice.faturaNo)} için hatırlatma hazırla"><i class="fa-solid fa-comment" aria-hidden="true"></i> Hatırlat</button>` : ''}
            </div></td></tr>`;
    }).join('') || '<tr><td colspan="5" class="finance-empty"><strong>Bu görünümde açık fatura yok.</strong>Farklı bir vade durumu veya arama deneyebilirsiniz.</td></tr>';
    document.getElementById('collections-page-info').textContent = `${rows.length} fatura${pages > 1 ? ` · Sayfa ${collectionsPage} / ${pages}` : ''}`;
    document.getElementById('collections-prev').disabled = collectionsPage === 1;
    document.getElementById('collections-next').disabled = collectionsPage === pages;
}

function openCollectionReminder(id) {
    const row = getCollectionRows().find(r => String(r.invoice.id) === String(id));
    if (!row || row.payment.remaining === null || !row.cari) return alert('Hatırlatma için cari ve kalan fatura tutarı belirli olmalıdır.');
    const company = db.ayarlar?.firmaAdi || 'AK LAZER';
    const due = row.due !== null ? ` Vade tarihi: ${row.invoice.vadeTarihi}.` : '';
    // Bank details come from Ayarlar > Belge Ayarları, like every printed document.
    const bank = getDocumentSettings();
    const bankHeader = [bank.bankaAdi, bank.hesapSahibi].filter(Boolean).join(' · ');
    const bankBlock = bank.iban ? `\n\n${bankHeader ? `${bankHeader}\n` : ''}IBAN: ${bank.iban}` : '';
    document.getElementById('collection-reminder-text').value = `Merhaba ${row.cari.adi},\n\n${row.invoice.faturaNo || 'Faturanız'} için kayıtlarımızdaki kalan tutar ${formatCurrency(row.payment.remaining)}.${due}\nÖdeme planınız hakkında bilgi paylaşabilir misiniz? Ödemenizi yaptıysanız dekontunuzu iletmenizi rica ederiz.${bankBlock}\n\nTeşekkür ederiz.\n${company}`;
    openModal('modal-collection-reminder');
}

async function copyCollectionReminder() {
    const field = document.getElementById('collection-reminder-text');
    try {
        await navigator.clipboard.writeText(field.value);
        showToast({ type: 'success', title: 'Metin kopyalandı', message: 'Mesajı kontrol ederek istediğiniz uygulamadan gönderebilirsiniz.' });
    } catch (_) {
        field.focus(); field.select();
        showToast({ type: 'info', title: 'Metin seçildi', message: 'Kopyalamak için Ctrl+C veya ⌘C kullanın.' });
    }
}

function renderCariPaymentOverview(id = activePaymentOverviewCariId) {
    const container = document.getElementById('cari-payment-overview');
    const cari = getDBArray('cariler').find(c => String(c.id) === String(id));
    if (!container || !cari) return;
    activePaymentOverviewCariId = cari.id;
    const rows = getCollectionRows().filter(row => row.cari && String(row.cari.id) === String(id));
    const unknown = rows.filter(row => row.payment.remaining === null).length;
    const total = roundMoney(rows.reduce((sum, row) => sum + (row.payment.remaining ?? 0), 0));
    const overdue = roundMoney(rows.filter(row => row.status === 'overdue').reduce((sum, row) => sum + row.payment.remaining, 0));
    const payments = getDBArray('islemler').filter(m => !m.reversedBy && !m.reversalOf && financeCariFor(m)?.id === cari.id && getCariMovementFormType(m) === 'tahsilat');
    payments.sort((a,b) => (parseTRDate(b.tarih).getTime() || 0) - (parseTRDate(a.tarih).getTime() || 0));
    const last = payments[0];
    container.innerHTML = '<div class="finance-summary-grid">' +
        financeSummaryCard('Açık faturalar', formatCurrency(total), `${rows.length} fatura${unknown ? ` · ${unknown} tutar bilinmiyor` : ''}`) +
        financeSummaryCard('Geciken fatura tutarı', formatCurrency(overdue), 'Kalan tutarı bilinen faturalar') +
        financeSummaryCard('Son tahsilat', last ? formatCurrency(last.tutar) : 'Henüz yok', last?.tarih || 'Aktif tahsilat kaydı bulunmuyor') +
        `</div><button type="button" class="btn btn-outline" onclick="openCollectionsForCari(${escapeJSStringForAttr(cari.id)})">Açık Faturaları Gör</button>`;
}

function renderFinanceFollowUp() {
    if (document.getElementById('view-collections')?.classList.contains('active')) renderCollections();
    if (document.getElementById('view-accountcheck')?.classList.contains('active')) renderAccountChecks();
    if (document.getElementById('modal-cari-ekstre')?.classList.contains('active')) renderCariPaymentOverview();
}
