// AK LAZER ERP — Aylık KDV: satışın KDV'si, alışın KDV'si, devreden ve ödenecek tutar.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// A bookkeeping aid, not a tax return: it can only know the documents that were entered.
const MONTH_VAT_ROW_LIMIT = 100;

function normalizeVatRecord(record) {
    const text = (value, length) => typeof value === 'string' || typeof value === 'number' ? plainText(value).slice(0, length) : '';
    return { ...record, tarih: text(record.tarih, 10), firma: text(record.firma, 120), belgeNo: text(record.belgeNo, 60), aciklama: text(record.aciklama, 200), kdvTutari: Math.max(0, roundMoney(record.kdvTutari)) };
}

function normalizeVatCarries(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([key, amount]) => isMonthKey(key) && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0).map(([key, amount]) => [key, roundMoney(amount)]));
}

// Every document with VAT once: a purchase entered both as an invoice and as an expense counts one time.
function getVatRows(database = db) {
    const rows = [], seen = new Set();
    const add = (side, date, tax, row) => { if (tax > 0) rows.push({ side, month: getWorkMonthKey(date), date: String(date || '').split(' ')[0], tax: roundMoney(tax), ...row }); };
    const addPurchase = (number, date, tax, row) => {
        const key = normalizeDocumentNo(number);
        if (!(tax > 0) || (key && seen.has(key))) return;
        add('alis', date, tax, row);
        if (key) seen.add(key);
    };
    (database.faturalar || []).forEach(invoice => {
        const order = invoice.orderId == null ? null : (database.isEmirleri || []).find(item => String(item.id) === String(invoice.orderId));
        const amounts = getSavedInvoiceAmounts(invoice, order), date = invoice.faturaTarihi || invoice.tarih;
        const row = { source: 'fatura', id: invoice.id, name: plainText(invoice.firma), label: plainText(invoice.faturaNo) || 'Numarasız fatura', guessed: invoice.kdvTutari == null && invoice.matrah == null && invoice.kdvOrani == null && !order };
        if (invoice.tur === 'alinan') addPurchase(invoice.faturaNo, date, amounts.tax, row);
        else add('satis', date, amounts.tax, row);
    });
    (database.hizliSatislar || []).filter(sale => sale.status === 'active').forEach(sale => add('satis', sale.tarih, Number(sale.kdvTutari), { source: 'hizli', id: sale.id, name: 'Hızlı satış', label: sale.satisNo || '' }));
    (database.giderler || []).forEach(expense => addPurchase(expense.belgeNo, expense.tarih, Number(expense.kdvTutari), { source: 'gider', id: expense.id, name: plainText(expense.cariAdi) || plainText(expense.kategori), label: ['Gider', plainText(expense.belgeNo)].filter(Boolean).join(' · ') }));
    (database.kdvKayitlari || []).forEach(record => addPurchase(record.belgeNo, record.tarih, record.kdvTutari, { source: 'kdv', id: record.id, name: record.firma, label: [record.belgeNo, record.aciklama].filter(Boolean).join(' · ') || 'Yalnız KDV' }));
    return rows;
}

// Finished jobs with VAT whose invoice is not entered yet; they are shown but never added to the sum.
function getUninvoicedVatOrders(month, database = db) {
    const invoiced = new Set((database.faturalar || []).filter(invoice => invoice.orderId != null).map(invoice => String(invoice.orderId)));
    return (database.isEmirleri || []).filter(order => ['Hazır', 'Teslim Edildi'].includes(order.durum) && String(order.customerId) !== 'internal' && Number(order.tax) > 0
        && order.faturaKesildi !== true && !invoiced.has(String(order.id)) && getWorkMonthKey(order.teslimTarihi || order.hazirTarihi || order.tarih) === month);
}

// What is left over in one month reduces the next one. An amount typed for a month (from the accountant) replaces the calculated one.
function getMonthVat(month, database = db, rows = getVatRows(database)) {
    const typed = normalizeVatCarries(database.ayarlar?.kdvDevirleri), total = (key, side) => roundMoney(rows.filter(row => row.month === key && row.side === side).reduce((sum, row) => sum + row.tax, 0));
    const first = [month, ...rows.map(row => row.month), ...Object.keys(typed)].filter(key => isMonthKey(key) && key <= month).sort()[0];
    let carry = 0;
    for (let key = first; ; key = shiftMonthKey(key, 1)) {
        const carryIn = typed[key] ?? carry, sales = total(key, 'satis'), purchases = total(key, 'alis'), result = roundMoney(sales - purchases - carryIn);
        carry = Math.max(0, -result);
        if (key >= month) return { month, sales, purchases, carryIn, carryTyped: typed[key] !== undefined, payable: Math.max(0, result), carryOut: carry, rows: rows.filter(row => row.month === month) };
    }
}

function getMonthVatMonths(rows, database = db) {
    const thisMonth = getWorkMonthKey(formatTRDate());
    const delivered = (database.isEmirleri || []).filter(order => Number(order.tax) > 0).map(order => getWorkMonthKey(order.teslimTarihi || order.hazirTarihi || order.tarih));
    return [...new Set([thisMonth, shiftMonthKey(thisMonth, -1), ...rows.map(row => row.month), ...delivered])].filter(isMonthKey).sort().reverse();
}

function getMonthVatVerdict(result) {
    const missing = result.purchases === 0 ? ' Bu ay alış KDV\'si yazılmamış; yazdıkça bu rakam düşer.' : '';
    if (!result.sales && !result.purchases && !result.carryIn) return { tone: '', title: 'Bu ay KDV\'li kayıt yok', detail: 'Fatura veya gider girildikçe burada hesaplanır.' };
    if (result.payable > 0) return { tone: 'is-bad', title: `${formatCurrency(result.payable)} KDV ödenecek görünüyor`, detail: `Yalnızca programa girilen belgelerden hesaplanır.${missing}` };
    return { tone: 'is-good', title: 'Bu ay KDV ödemesi görünmüyor', detail: result.carryOut > 0 ? `${formatCurrency(result.carryOut)} sonraki aya devrediyor.` : 'Alış ve satış KDV\'si eşit.' };
}

function renderMonthVat() {
    const select = document.getElementById('monthvat-month');
    if (!select) return;
    const rows = getVatRows(), months = getMonthVatMonths(rows), thisMonth = getWorkMonthKey(formatTRDate());
    const selected = months.includes(select.value) ? select.value : thisMonth;
    select.innerHTML = months.map(key => `<option value="${key}">${getWorkMonthLabel(key)}${key === thisMonth ? ' (bu ay)' : ''}</option>`).join('');
    select.value = selected;
    const result = getMonthVat(selected, db, rows), verdict = getMonthVatVerdict(result), box = document.getElementById('monthvat-verdict'), carryInput = document.getElementById('monthvat-carry');
    if (document.activeElement !== carryInput) carryInput.value = result.carryTyped ? String(result.carryIn) : '';
    carryInput.placeholder = result.carryTyped ? '' : `Hesaplanan: ${formatCurrency(result.carryIn)}`;
    box.className = `monthprofit-verdict ${verdict.tone}`;
    box.innerHTML = `<strong>${escapeHTML(verdict.title)}</strong><span>${escapeHTML(verdict.detail)}</span>`;
    const count = side => `${result.rows.filter(row => row.side === side).length} belge`;
    document.getElementById('monthvat-summary').innerHTML = financeSummaryCard('Sattığınızın KDV\'si', formatCurrency(result.sales), count('satis'))
        + financeSummaryCard('Aldığınızın KDV\'si', formatCurrency(result.purchases), count('alis'))
        + financeSummaryCard('Önceki aydan devreden', formatCurrency(result.carryIn), result.carryTyped ? 'Sizin yazdığınız' : 'Kayıtlardan')
        + (result.carryOut > 0 ? financeSummaryCard('Sonraki aya devreden', formatCurrency(result.carryOut), 'Ödeme görünmüyor') : financeSummaryCard('Ödenecek', formatCurrency(result.payable), 'Satış − alış − devreden'));

    const notes = [], waiting = getUninvoicedVatOrders(selected), guessed = result.rows.filter(row => row.guessed).length;
    if (waiting.length) notes.push(`Faturası girilmemiş ${waiting.length} iş var (${waiting.slice(0, 3).map(order => `${order.orderNo} ${plainText(order.customerName)}`).join(', ')}${waiting.length > 3 ? '…' : ''}). KDV'si ${formatCurrency(roundMoney(waiting.reduce((sum, order) => sum + Number(order.tax), 0)))}; faturası girilince hesaba katılır.`);
    if (guessed) notes.push(`${guessed} faturada KDV ayrı yazılmamış; %20 dahil sayıldı.`);
    notes.push('Sac alışları ve eski borçların KDV\'si ayrı tutulmaz. Faturası elinizdeyse "Alış KDV\'si ekle" ile yazın; cari ve kasa değişmez. Kesin rakamı muhasebeciniz hesaplar.');
    document.getElementById('monthvat-notes').innerHTML = notes.map(text => `<p class="finance-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${escapeHTML(text)}</p>`).join('');

    const list = (side, empty) => {
        const items = result.rows.filter(row => row.side === side).sort((a, b) => parseTRDate(b.date) - parseTRDate(a.date));
        return items.slice(0, MONTH_VAT_ROW_LIMIT).map(row => `<tr><td><strong>${escapeHTML(row.name || '-')}</strong><small>${escapeHTML(row.label)}</small></td><td>${escapeHTML(row.date)}</td>
            <td class="numeric-column">${escapeHTML(formatCurrency(row.tax))}</td><td>${row.source === 'kdv' ? `<button type="button" class="btn btn-outline" onclick="deleteVatRecord(${escapeJSStringForAttr(row.id)})">Sil</button>` : ''}</td></tr>`).join('')
            + (items.length > MONTH_VAT_ROW_LIMIT ? `<tr><td colspan="4">ve ${items.length - MONTH_VAT_ROW_LIMIT} belge daha; hepsi toplama dahil.</td></tr>` : '') || `<tr><td colspan="4"><div class="finance-empty">${empty}</div></td></tr>`;
    };
    document.getElementById('monthvat-purchases-tbody').innerHTML = list('alis', 'Bu ay alış KDV\'si yazılmamış.');
    document.getElementById('monthvat-sales-tbody').innerHTML = list('satis', 'Bu ay KDV\'li satış faturası yok.');
    document.getElementById('monthvat-months-tbody').innerHTML = months.filter(key => key <= thisMonth).slice(0, 36).map(key => {
        const row = key === selected ? result : getMonthVat(key, db, rows);
        return `<tr${key === selected ? ' class="is-selected"' : ''}><td><button type="button" class="worktime-link" onclick="setMonthVatMonth('${key}')">${getWorkMonthLabel(key)}</button></td>
            <td class="numeric-column">${formatCurrency(row.sales)}</td><td class="numeric-column">${formatCurrency(row.purchases)}</td><td class="numeric-column">${formatCurrency(row.carryOut)}</td><td class="numeric-column"><strong>${formatCurrency(row.payable)}</strong></td></tr>`;
    }).join('');
}

window.setMonthVatMonth = function(key) {
    const select = document.getElementById('monthvat-month');
    if (![...select.options].some(option => option.value === key)) return;
    select.value = key;
    renderMonthVat();
    document.getElementById('view-monthvat').scrollIntoView({ block: 'start' });
};

window.saveVatCarry = function() {
    const input = document.getElementById('monthvat-carry'), month = document.getElementById('monthvat-month').value, text = plainText(input.value), value = text ? parseTRAmount(text) : null;
    if (!isMonthKey(month)) return;
    const carries = normalizeVatCarries(db.ayarlar.kdvDevirleri), before = carries[month];
    if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1e9)) { alert('Devreden KDV\'yi rakamla yazın. Örnek: 1.250,50'); input.value = before ?? ''; return; }
    if (value === null) delete carries[month]; else carries[month] = roundMoney(value);
    if (carries[month] === before) return;
    db.ayarlar.kdvDevirleri = carries;
    addAuditLog('Güncellendi', 'Ayar', 'kdv-devir', `${getWorkMonthLabel(month)} devreden KDV ${value === null ? 'kayıtlardan hesaplansın' : formatCurrency(value)}`);
    saveDB();
    input.blur();
    renderMonthVat();
};

window.openVatModal = function() {
    ['company', 'number', 'amount', 'note'].forEach(name => { document.getElementById(`vat-record-${name}`).value = ''; });
    document.getElementById('vat-record-date').value = toDateInputValue(new Date());
    openModal('modal-vat-record');
};

// Only the VAT of a purchase: no account, cash or stock is touched. Throws a readable reason; the date is GG.AA.YYYY.
function createVatRecord({ date, company, number, amount, note }) {
    const firma = plainText(company), key = normalizeDocumentNo(number), tax = roundMoney(amount);
    if (!firma) throw new Error('Kimden aldığınızı yazın.');
    if (financeDay(date) === null) throw new Error('Fatura tarihini seçin.');
    if (isFutureFinanceDate(date)) throw new Error('Fatura tarihi bugünden ileri olamaz.');
    if (!(tax > 0 && tax <= 1e9)) throw new Error('KDV tutarını yazın.');
    if (key) {
        const invoice = getDBArray('faturalar').find(item => item.tur === 'alinan' && normalizeDocumentNo(item.faturaNo) === key), expense = getDBArray('giderler').find(item => normalizeDocumentNo(item.belgeNo) === key);
        const record = getDBArray('kdvKayitlari').find(item => normalizeDocumentNo(item.belgeNo) === key);
        if (invoice || expense || record) throw new Error(`${plainText(number)} numaralı belge zaten kayıtlı (${plainText(invoice?.firma || expense?.cariAdi || expense?.kategori || record?.firma)}). KDV'si iki kere yazılmaz.`);
    }
    const saved = normalizeVatRecord({ id: createRecordId(), tarih: date, firma, belgeNo: number, aciklama: note, kdvTutari: tax });
    if (!Array.isArray(db.kdvKayitlari)) db.kdvKayitlari = [];
    db.kdvKayitlari.push(saved);
    addAuditLog('Oluşturuldu', 'Alış KDV', saved.id, `${saved.firma} / ${saved.belgeNo || '-'} / ${formatCurrency(saved.kdvTutari)}`);
    return saved;
}

window.saveVatRecord = function() {
    const unlock = beginModalSubmit('modal-vat-record');
    if (!unlock) return null;
    try {
        const value = name => document.getElementById(`vat-record-${name}`).value;
        const saved = createVatRecord({ date: value('date') ? toTRDateFromInput(value('date')) : '', company: value('company'), number: value('number'), amount: parseTRAmount(value('amount')), note: value('note') });
        saveDB();
        closeModal('modal-vat-record');
        renderMonthVat();
        document.getElementById('monthvat-month').value = getWorkMonthKey(saved.tarih);
        renderMonthVat();
        showToast({ type: 'success', title: 'Alış KDV\'si yazıldı', message: `${saved.firma} · ${formatCurrency(saved.kdvTutari)}. Cari ve kasa değişmedi.` });
        return saved;
    } catch (error) {
        alert(error.message);
        return null;
    } finally {
        unlock();
    }
};

window.deleteVatRecord = function(id) {
    const record = getDBArray('kdvKayitlari').find(item => String(item.id) === String(id));
    if (!record) return alert('Kayıt bulunamadı. Listeyi yenileyin.');
    confirmAction(`${record.firma} · ${formatCurrency(record.kdvTutari)} alış KDV'si silinsin mi?`, () => {
        db.kdvKayitlari = getDBArray('kdvKayitlari').filter(item => String(item.id) !== String(id));
        addAuditLog('Silindi', 'Alış KDV', record.id, `${record.firma} / ${formatCurrency(record.kdvTutari)}`);
        saveDB();
        renderMonthVat();
    }, { title: 'Alış KDV\'sini Sil', confirmLabel: 'Sil' });
};
