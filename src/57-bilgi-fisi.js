// AK LAZER ERP — Bilgi fişi: elle doldurulan, müşteriye verilen bilgi amaçlı çıktı. Cari, stok ve kasayı etkilemez.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const INFO_SLIP_NOTICE = 'Bu belge yalnızca bilgi amaçlıdır; mali değeri yoktur, fatura veya fiş yerine geçmez.';

const INFO_SLIP_TAX_RATES = Object.freeze([0, 10, 20]);

let infoSlipPage = 1;

function getInfoSlipItems(slip) {
    return (Array.isArray(slip?.items) ? slip.items : [])
        .filter(line => line && typeof line === 'object' && !Array.isArray(line))
        // A slip never touches stock, even if a crafted backup puts a stock link on its lines.
        .map(line => calculateQuoteItem({ ...line, stokId: '' }));
}

function normalizeInfoSlip(slip) {
    const items = getInfoSlipItems(slip);
    const taxRate = INFO_SLIP_TAX_RATES.includes(Number(slip.taxRate)) ? Number(slip.taxRate) : 0;
    const amounts = calculateItemAmounts(items, { taxRate });
    return {
        ...slip,
        alici: plainText(slip.alici).slice(0, 120), telefon: plainText(slip.telefon).slice(0, 30), not: plainText(slip.not).slice(0, 500),
        fiyatGoster: slip.fiyatGoster !== false,
        items, taxRate, subTotal: amounts.subTotal, tax: amounts.tax, total: amounts.total
    };
}

function getFilteredInfoSlips() {
    const query = normalizeSearchText(document.getElementById('info-slip-search')?.value || '');
    return getDBArray('bilgiFisleri')
        .filter(slip => !query || normalizeSearchText([slip.fisNo, slip.alici, slip.tarih, slip.not, ...getInfoSlipItems(slip).map(item => item.name)].join(' ')).includes(query))
        .sort((a, b) => parseTRDate(b.tarih) - parseTRDate(a.tarih) || b.id - a.id);
}

function renderInfoSlips() {
    const body = document.getElementById('info-slip-tbody');
    if (!body) return;
    const rows = getFilteredInfoSlips();
    const pages = Math.max(1, Math.ceil(rows.length / 25));
    infoSlipPage = Math.min(pages, Math.max(1, infoSlipPage));
    body.innerHTML = rows.slice((infoSlipPage - 1) * 25, infoSlipPage * 25).map(slip => {
        const items = getInfoSlipItems(slip);
        const id = escapeJSStringForAttr(slip.id);
        return `<tr><td><strong>${escapeHTML(slip.fisNo || '-')}</strong><small>${escapeHTML(slip.tarih || '-')}</small></td>
            <td><strong>${escapeHTML(slip.alici || 'İsim yazılmadı')}</strong><small>${escapeHTML(getQuoteItemsSummary(items))}</small></td>
            <td class="number-cell">${slip.fiyatGoster === false ? 'Fiyatsız' : escapeHTML(formatCurrency(slip.total))}</td>
            <td><div class="finance-row-actions">
                <button type="button" class="btn btn-outline" onclick="printInfoSlip(${id})"><i class="fa-solid fa-print" aria-hidden="true"></i> Yazdır</button>
                <button type="button" class="btn btn-outline" onclick="openInfoSlipModal(${id})">Düzenle</button>
                <button type="button" class="btn btn-outline" onclick="openInfoSlipModal(${id}, true)">Kopyala</button>
                <button type="button" class="btn btn-outline" aria-label="${escapeHTML(slip.fisNo)} fişini sil" title="Sil" onclick="deleteInfoSlip(${id})"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
            </div></td></tr>`;
    }).join('') || '<tr><td colspan="4" class="finance-empty"><strong>Bilgi fişi yok.</strong>Yeni Bilgi Fişi düğmesiyle ilk fişi hazırlayın.</td></tr>';
    document.getElementById('info-slip-page-info').textContent = `${rows.length} fiş${pages > 1 ? ` · Sayfa ${infoSlipPage} / ${pages}` : ''}`;
    document.getElementById('info-slip-prev').disabled = infoSlipPage === 1;
    document.getElementById('info-slip-next').disabled = infoSlipPage === pages;
}

window.filterInfoSlips = function() { infoSlipPage = 1; renderInfoSlips(); };

window.changeInfoSlipPage = function(delta) { infoSlipPage += delta; renderInfoSlips(); };

window.openInfoSlipModal = function(id = null, asCopy = false) {
    const slip = id === null ? null : getDBArray('bilgiFisleri').find(item => String(item.id) === String(id));
    if (id !== null && !slip) return alert('Bilgi fişi bulunamadı.');
    const editing = !!slip && !asCopy;
    const setValue = (field, value) => { document.getElementById(`info-slip-${field}`).value = value; };
    document.getElementById('info-slip-title').textContent = editing ? `Bilgi Fişi · ${slip.fisNo}` : 'Yeni Bilgi Fişi';
    setValue('id', editing ? slip.id : '');
    setValue('recipient', slip?.alici || '');
    setValue('phone', slip?.telefon || '');
    setValue('date', toDateInputValue(editing ? parseTRDate(slip.tarih) : new Date()));
    setValue('tax', String(slip?.taxRate || 0));
    setValue('note', slip?.not || '');
    document.getElementById('info-slip-prices').checked = slip?.fiyatGoster !== false;
    document.getElementById('info-slip-recipients').innerHTML = getDBArray('cariler').filter(cari => !cari.isPasif && cari.systemRole !== 'retail')
        .map(cari => `<option value="${escapeHTML(cari.adi)}"></option>`).join('');
    setQuoteItems(document.getElementById('info-slip-lines'), getInfoSlipItems(slip));
    calculateInfoSlip();
    refreshDateInputDisplay();
    openModal('modal-info-slip');
};

// Picking an existing account fills its phone for sharing; the slip itself is not posted to that account.
window.fillInfoSlipPhone = function() {
    const name = normalizeLookupText(document.getElementById('info-slip-recipient').value);
    const matches = getDBArray('cariler').filter(cari => normalizeLookupText(cari.adi) === name);
    const phone = document.getElementById('info-slip-phone');
    if (matches.length === 1 && !plainText(phone.value)) phone.value = matches[0].tel || matches[0].telefon || '';
};

function readInfoSlipForm() {
    const value = field => document.getElementById(`info-slip-${field}`).value;
    return {
        id: value('id'), alici: plainText(value('recipient')), telefon: plainText(value('phone')), date: value('date'),
        taxRate: Number(value('tax')) || 0, not: plainText(value('note')), fiyatGoster: document.getElementById('info-slip-prices').checked,
        lines: readQuoteItems(document.getElementById('info-slip-lines'))
    };
}

function calculateInfoSlip() {
    const container = document.getElementById('info-slip-lines');
    if (!container) return;
    const form = readInfoSlipForm();
    container.dataset.hidePrices = String(!form.fiyatGoster);
    updateQuoteItemPreview(container);
    const amounts = calculateItemAmounts(form.lines.map(calculateQuoteItem), { taxRate: form.taxRate });
    document.getElementById('info-slip-total').textContent = !form.fiyatGoster ? 'Fiyatlar belgede gösterilmeyecek'
        : `${form.taxRate ? `${formatCurrency(amounts.subTotal)} + KDV ${formatCurrency(amounts.tax)} = ` : ''}${formatCurrency(amounts.total)}`;
}

window.calculateInfoSlip = calculateInfoSlip;

window.saveInfoSlip = function(printAfter = false) {
    const unlock = beginModalSubmit('modal-info-slip');
    if (!unlock) return null;
    try {
        const form = readInfoSlipForm();
        if (!validateModalFields('modal-info-slip', [
            { id: 'info-slip-date', test: value => !!value, message: 'Fiş tarihini seçin.' }
        ])) return null;
        if (!form.lines.length) { alert('En az bir satır yazın.'); return null; }
        const lineError = getQuoteItemsError(form.lines);
        if (lineError) { alert(lineError); return null; }
        const existing = form.id ? getDBArray('bilgiFisleri').find(item => String(item.id) === String(form.id)) : null;
        if (form.id && !existing) { alert('Bilgi fişi bulunamadı. Listeyi yenileyin.'); return null; }
        const { lines, date, id, ...fields } = form;
        const slip = normalizeInfoSlip({ ...fields, items: lines, tarih: toTRDateFromInput(date) });
        if (slip.fiyatGoster && slip.total <= 0) { alert('Fiyatlı fişte toplam sıfırdan büyük olmalıdır. Fiyat yazmayacaksanız "Fiyatları göster" seçeneğini kapatın.'); return null; }
        if (!Array.isArray(db.bilgiFisleri)) db.bilgiFisleri = [];
        const saved = existing ? Object.assign(existing, slip) : { id: createRecordId(), fisNo: generateSerialNo('bilgiFisi'), ...slip };
        if (!existing) db.bilgiFisleri.push(saved);
        addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Bilgi Fişi', saved.id, `${saved.fisNo} / ${saved.alici || 'İsimsiz'}`);
        saveDB();
        closeModal('modal-info-slip');
        renderInfoSlips();
        showToast({ type: 'success', title: 'Bilgi fişi kaydedildi', message: `${saved.fisNo} · Cari, stok ve kasa etkilenmedi.` });
        if (printAfter) printInfoSlip(saved.id);
        return saved;
    } finally {
        unlock();
    }
};

window.deleteInfoSlip = function(id) {
    const slip = getDBArray('bilgiFisleri').find(item => String(item.id) === String(id));
    if (!slip) return alert('Bilgi fişi bulunamadı.');
    confirmAction(`${slip.fisNo} silinsin mi? Cari, stok ve kasa kayıtları etkilenmez.`, () => {
        db.bilgiFisleri = getDBArray('bilgiFisleri').filter(item => item !== slip);
        addAuditLog('Silindi', 'Bilgi Fişi', slip.id, `${slip.fisNo} / ${slip.alici || 'İsimsiz'}`);
        saveDB();
        renderInfoSlips();
    }, { title: 'Bilgi Fişini Sil', confirmLabel: 'Fişi Sil' });
};

window.printInfoSlip = function(id) {
    const slip = getDBArray('bilgiFisleri').find(item => String(item.id) === String(id));
    if (!slip) return alert('Yazdırılacak bilgi fişi bulunamadı.');
    const showPrices = slip.fiyatGoster !== false;
    const items = getInfoSlipItems(slip).map(item => ({
        title: item.name, description: item.note, chips: [], quantity: item.unit === 'sabit' ? null : item.quantity, unit: item.unit === 'sabit' ? '' : item.unit,
        unitPrice: item.unit === 'sabit' ? null : item.unitPrice, amount: item.amount
    }));
    const taxRows = slip.taxRate ? `<tr><td>Ara Toplam</td><td>${escapeHTML(formatCurrency(slip.subTotal))}</td></tr><tr><td>KDV (${escapeHTML(formatPercentLabel(slip.taxRate))})</td><td>${escapeHTML(formatCurrency(slip.tax))}</td></tr>` : '';
    openPrintPreview('Bilgi Fişi', `
        ${getPrintBrandHTML('Bilgi Fişi', getPrintMetaHTML([['Fiş No', slip.fisNo], ['Tarih', slip.tarih, true]]), db.ayarlar, 'Bilgilendirme')}
        ${getPrintPartyHTML('Sayın', slip.alici || '—', { tel: slip.telefon })}
        <div class="section-heading"><h2>İçerik</h2><span>${items.length} satır</span></div>
        ${getPrintLineItemsHTML(items, 'info-slip-items', { prices: showPrices, amountNote: slip.taxRate ? '(KDV hariç)' : '' })}
        <div class="document-footer-grid">
            <div>${slip.not ? `<div class="terms"><div class="facts-title">Not</div><p>${escapeHTML(slip.not)}</p></div>` : ''}</div>
            ${showPrices ? `<div class="totals-block"><table class="totals-panel" aria-label="Bilgi fişi toplamı"><tbody>${taxRows}<tr class="total-row"><td>Toplam</td><td>${escapeHTML(formatCurrency(slip.total))}</td></tr></tbody></table></div>` : ''}
        </div>
        <div class="info-slip-notice">${escapeHTML(INFO_SLIP_NOTICE)}</div>
    `, '.info-slip-notice { margin-top: 18px; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 8px; text-align: center; font-size: 10px; font-weight: 700; color: var(--ink); }', {
        share: { phone: slip.telefon || '', customerName: slip.alici || '', documentNo: slip.fisNo }
    });
};
