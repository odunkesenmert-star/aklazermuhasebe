// AK LAZER ERP — Aylık Kâr: dükkân bu ay kazandı mı, masrafı çıkarmak için daha ne kadar iş lazım.
// Her ay tekrar eden giderler burada tanımlanır; ödendiğinde normal gider kaydı olur.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const FIXED_EXPENSE_SOON_DAYS = 3;
const MONTH_PROFIT_ROW_LIMIT = 100;

// Set while the expense window is open for a repeating expense, so the saved expense knows its month.
let pendingFixedExpense = null;

function isMonthKey(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value ?? ''));
}

function shiftMonthKey(key, delta) {
    const [year, month] = key.split('-').map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}`;
}

function normalizeFixedExpense(record) {
    const text = (value, length) => typeof value === 'string' || typeof value === 'number' ? plainText(value).slice(0, length) : '';
    return {
        ...record,
        ad: text(record.ad, 80),
        kategori: text(record.kategori, 60) || 'Diğer',
        tutar: Math.max(0, roundMoney(record.tutar)),
        kdvOrani: Math.min(100, Math.max(0, roundMoney(record.kdvOrani))),
        gun: Math.min(31, Math.max(1, Math.round(Number(record.gun)) || 1)),
        baslangicAy: isMonthKey(record.baslangicAy) ? record.baslangicAy : '',
        bitisAy: isMonthKey(record.bitisAy) ? record.bitisAy : '',
        nakitsiz: record.nakitsiz === true,
        atlananAylar: Array.isArray(record.atlananAylar) ? [...new Set(record.atlananAylar.filter(isMonthKey))] : []
    };
}

function isFixedExpenseActive(item, month) {
    return (!item.baslangicAy || month >= item.baslangicAy) && (!item.bitisAy || month <= item.bitisAy);
}

// The 31st falls on the last day of a shorter month.
function getFixedExpenseDate(item, month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(year, number - 1, Math.min(item.gun, new Date(year, number, 0).getDate()));
}

// Which month an expense belongs to: the repeating expense's month or the salary period, otherwise its own date.
function getExpenseMonth(expense, database = db) {
    if (isMonthKey(expense.sabitGiderAy)) return expense.sabitGiderAy;
    if (expense.kaynak === 'personel-maas') {
        const period = (database.personelPuantajlari || []).find(item => String(item.id) === String(expense.puantajId))?.donem;
        if (isMonthKey(period)) return period;
    }
    return getWorkMonthKey(expense.tarih);
}

function getExpenseNet(expense) {
    return roundMoney(expense.matrah ?? expense.tutar);
}

function getFixedExpenseRows(month, database = db, now = new Date()) {
    const today = getCalendarDay(now);
    return (database.sabitGiderler || []).filter(item => isFixedExpenseActive(item, month)).map(item => {
        const paid = (database.giderler || []).filter(expense => String(expense.sabitGiderId) === String(item.id) && expense.sabitGiderAy === month);
        const date = getFixedExpenseDate(item, month), daysLeft = getCalendarDay(date) - today;
        const state = item.nakitsiz ? 'noncash' : paid.length ? 'paid' : item.atlananAylar.includes(month) ? 'skipped' : daysLeft < 0 ? 'late' : daysLeft <= FIXED_EXPENSE_SOON_DAYS ? 'soon' : 'waiting';
        const net = state === 'paid' ? roundMoney(paid.reduce((sum, expense) => sum + getExpenseNet(expense), 0))
            : state === 'skipped' ? 0 : calculateExpenseTax(item.tutar, 'dahil', item.kdvOrani).matrah;
        return { item, state, paid, date, daysLeft, net };
    }).sort((a, b) => a.date - b.date || a.item.ad.localeCompare(b.item.ad, 'tr'));
}

function getFixedExpensesDue(now = new Date()) {
    const month = getWorkMonthKey(formatTRDate(now));
    // Last month's forgotten bill still has to be paid; early next month's comes near at the end of this one.
    return [-1, 0, 1].flatMap(delta => { const key = shiftMonthKey(month, delta); return getFixedExpenseRows(key, db, now).map(row => ({ ...row, month: key })); })
        .filter(row => ['late', 'soon'].includes(row.state));
}

function getSheetKgCost(database = db) {
    const value = Number(database.ayarlar?.sacKgMaliyeti);
    return Number.isFinite(value) && value > 0 ? roundMoney(value) : 0;
}

// What the shop paid for the material of one job. Machine time and labour are left out on purpose:
// rent, power and wages are already counted among the month's expenses.
function getJobMaterial(items, known, kgCost, costConfirmed = false) {
    if (costConfirmed) return { material: known, state: 'known' };
    const open = items.filter(item => item.mode !== 'cost' && !(item.stokId && item.stockQuantity > 0));
    const openKg = open.filter(item => item.unit === 'KG').reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    if (openKg > 0) return kgCost > 0 ? { material: roundMoney(known + openKg * kgCost), state: 'estimated' } : { material: known, state: 'unknown' };
    if (known > 0) return { material: known, state: 'known' };
    return { material: 0, state: open.some(item => !['dk', 'saat', 'sabit', ''].includes(item.unit || '')) ? 'unknown' : 'none' };
}

function getMonthProfitJobs(database = db) {
    const kgCost = getSheetKgCost(database), orderIds = new Set((database.isEmirleri || []).map(order => String(order.id)));
    const orders = (database.isEmirleri || []).filter(order => ['Hazır', 'Teslim Edildi'].includes(order.durum)).map(order => {
        const cost = getOrderProfitability(order), items = getQuoteItems(order), internal = String(order.customerId) === 'internal';
        const known = Math.max(0, roundMoney(cost.costMaterial + cost.costExternal + cost.costShipping + cost.costOther - cost.costScrapRecovery));
        // A material cost typed by hand already covers the weight lines.
        const typed = items.length > 0 && Math.abs(cost.costMaterial - getQuoteItemsCostInputs(order).costMaterial) > 0.01;
        return {
            month: getWorkMonthKey(order.hazirTarihi || order.teslimTarihi || order.tarih), label: order.orderNo || 'İş emri', customer: plainText(order.customerName),
            open: `openOrderHistory(${Number(order.id)})`, internal, sales: internal ? 0 : roundMoney(order.subTotal ?? order.total),
            ...getJobMaterial(items, known, kgCost, typed || getProfitabilityStatus(order) === 'Kesin')
        };
    });
    const invoices = (database.faturalar || []).filter(invoice => invoice.tur === 'kesilen' && !orderIds.has(String(invoice.orderId))).map(invoice => {
        const items = Array.isArray(invoice.documentSnapshot?.items) ? invoice.documentSnapshot.items : [];
        return {
            month: getWorkMonthKey(invoice.faturaTarihi || invoice.tarih), label: invoice.faturaNo || 'Fatura', customer: plainText(invoice.firma),
            open: "navigateTo('invoices')", internal: false, sales: getSavedInvoiceAmounts(invoice).subTotal,
            ...(items.length ? getJobMaterial(items, 0, kgCost) : { material: 0, state: 'unknown' })
        };
    });
    const quick = (database.hizliSatislar || []).filter(sale => sale.status === 'active').map(sale => {
        const stock = (database.stoklar || []).find(item => sale.stokId && String(item.id) === String(sale.stokId));
        const kg = !stock ? 0 : sale.stokAlan === 'kg' ? Number(sale.stokMiktar) || 0 : Number(sale.stockKg) || getStockPlateWeight(stock) * (Number(sale.stokMiktar) || 0);
        const material = stock ? roundMoney(kg * getStockCostPerKg(stock)) : 0;
        return {
            month: getWorkMonthKey(sale.tarih), label: sale.satisNo || 'Hızlı satış', customer: 'Hızlı satış', open: "navigateTo('quicksales')", internal: false,
            sales: roundMoney(sale.matrah), material, state: material > 0 ? 'known' : 'unknown'
        };
    });
    return [...orders, ...invoices, ...quick];
}

// Purchase invoices are not a cost by themselves: sheets reach the month through the jobs, a machine is an
// investment. Only the ones the user marks (oxygen, repair...) are counted.
function getMonthPurchases(month, database = db) {
    return (database.faturalar || []).filter(invoice => invoice.tur === 'alinan' && getWorkMonthKey(invoice.faturaTarihi || invoice.tarih) === month)
        .map(invoice => ({ invoice, net: getSavedInvoiceAmounts(invoice).subTotal, counted: invoice.giderSayilir === true }));
}

function getMonthProfit(month, database = db, jobs = getMonthProfitJobs(database), workRows = getWorkRows(database)) {
    const sum = (rows, key) => roundMoney(rows.reduce((total, row) => total + row[key], 0));
    const monthJobs = jobs.filter(job => job.month === month), work = workRows.filter(row => row.month === month);
    const fixed = getFixedExpenseRows(month, database), fixedPaid = new Set(fixed.flatMap(row => row.paid.map(expense => expense.id)));
    const other = (database.giderler || []).filter(expense => !fixedPaid.has(expense.id) && getExpenseMonth(expense, database) === month).map(expense => ({ expense, net: getExpenseNet(expense) }));
    const wages = (database.personelPuantajlari || []).filter(record => record.donem === month && !record.odendi && Number(record.netMaas) > 0).map(record => ({ record, net: roundMoney(record.netMaas) }));
    const purchases = getMonthPurchases(month, database), counted = purchases.filter(row => row.counted);
    const sales = sum(monthJobs, 'sales'), material = sum(monthJobs, 'material');
    const waiting = roundMoney(sum(fixed.filter(row => ['late', 'soon', 'waiting'].includes(row.state)), 'net') + sum(wages, 'net'));
    const expenses = roundMoney(sum(fixed, 'net') + sum(other, 'net') + sum(wages, 'net') + sum(counted, 'net'));
    return {
        month, jobs: monthJobs, fixed, other, wages, purchases, sales, material, expenses, waiting,
        profit: roundMoney(sales - material - expenses), minutes: sum(work, 'minutes'),
        pricedMinutes: sum(work, 'pricedMinutes'), pricedAmount: sum(work, 'pricedAmount'),
        unknown: monthJobs.filter(job => job.state === 'unknown').length, estimated: monthJobs.filter(job => job.state === 'estimated').length
    };
}

function getMonthProfitMonths(jobs, database = db) {
    const thisMonth = getWorkMonthKey(formatTRDate());
    const keys = [thisMonth, ...jobs.map(job => job.month), ...(database.giderler || []).map(expense => getExpenseMonth(expense, database)),
        ...(database.faturalar || []).filter(invoice => invoice.tur === 'alinan').map(invoice => getWorkMonthKey(invoice.faturaTarihi || invoice.tarih)),
        ...(database.personelPuantajlari || []).map(record => record.donem)].filter(isMonthKey);
    // A repeating expense fills every month since it began.
    (database.sabitGiderler || []).forEach(item => { for (let key = item.baslangicAy, guard = 0; key && key <= thisMonth && guard < 240; key = shiftMonthKey(key, 1), guard += 1) if (isFixedExpenseActive(item, key)) keys.push(key); });
    return [...new Set([...keys, shiftMonthKey(thisMonth, 1)])].sort().reverse();
}

function getMonthProfitVerdict(result, averagePrice) {
    if (!result.sales && !result.expenses) return { tone: '', title: 'Bu ay için henüz kayıt yok', detail: 'Aşağıdan kira, elektrik, maaş gibi her ay ödediklerinizi ekleyin.' };
    if (!result.expenses) return { tone: '', title: 'Bu ay hiç gider yazılmamış', detail: `İşlerden ${formatCurrency(result.sales - result.material)} kalmış görünüyor. Giderler yazılmadan bu rakam kâr sayılmaz.` };
    if (result.profit >= 0) return { tone: 'is-good', title: `Masraf çıktı, ${formatCurrency(result.profit)} kaldı`, detail: result.waiting > 0 ? `Henüz ödenmemiş ${formatCurrency(result.waiting)} gider de hesaba katıldı.` : 'Yazılan bütün giderler düşüldü.' };
    const minutes = averagePrice > 0 ? Math.ceil(-result.profit / averagePrice) : 0;
    return { tone: 'is-bad', title: `Masrafı çıkarmak için ${formatCurrency(-result.profit)} daha lazım`, detail: minutes ? `Dakikası ${formatCurrency(averagePrice)} üzerinden yaklaşık ${formatPrintQuantity(minutes)} dk kesim eder.` : 'Sac parası düşüldükten sonra kalması gereken tutar.' };
}

const FIXED_EXPENSE_STATES = Object.freeze({ paid: ['success', 'Ödendi'], late: ['error', 'Günü geçti'], soon: ['warning', 'Günü yaklaştı'], waiting: ['info', 'Bekliyor'], skipped: ['primary', 'Bu ay yok'], noncash: ['info', 'Hesaba katılıyor'] });
const JOB_MATERIAL_NOTES = Object.freeze({ estimated: 'Kilosu yazdığınız fiyattan', unknown: 'Maliyeti bilinmiyor', none: 'Sac satırı yok', known: '' });

function renderMonthProfit() {
    const select = document.getElementById('monthprofit-month');
    if (!select) return;
    const jobs = getMonthProfitJobs(), workRows = getWorkRows(), months = getMonthProfitMonths(jobs), thisMonth = getWorkMonthKey(formatTRDate());
    const selected = select.options.length && months.includes(select.value) ? select.value : thisMonth;
    select.innerHTML = months.map(key => `<option value="${key}">${getWorkMonthLabel(key)}${key === thisMonth ? ' (bu ay)' : ''}</option>`).join('');
    select.value = selected;
    const kgInput = document.getElementById('monthprofit-sheet-kg'), kgCost = getSheetKgCost();
    if (document.activeElement !== kgInput) kgInput.value = kgCost > 0 ? String(kgCost) : '';

    const result = getMonthProfit(selected, db, jobs, workRows);
    const allPricedMinutes = workRows.reduce((total, row) => total + row.pricedMinutes, 0), allPriced = workRows.reduce((total, row) => total + row.pricedAmount, 0);
    const averagePrice = result.pricedMinutes > 0 ? roundMoney(result.pricedAmount / result.pricedMinutes) : allPricedMinutes > 0 ? roundMoney(allPriced / allPricedMinutes) : 0;
    const verdict = getMonthProfitVerdict(result, averagePrice), verdictBox = document.getElementById('monthprofit-verdict');
    verdictBox.className = `monthprofit-verdict ${verdict.tone}`;
    verdictBox.innerHTML = `<strong>${escapeHTML(verdict.title)}</strong><span>${escapeHTML(verdict.detail)}</span>`;
    document.getElementById('monthprofit-summary').innerHTML =
        financeSummaryCard('Satış', formatCurrency(result.sales), `${result.jobs.length} iş · KDV hariç`)
        + financeSummaryCard('Sac ve malzeme', formatCurrency(result.material), result.unknown ? `${result.unknown} işin maliyeti bilinmiyor` : result.estimated ? 'Bir kısmı kilo fiyatından' : '')
        + financeSummaryCard('Dükkân gideri', formatCurrency(result.expenses), result.waiting > 0 ? `${formatCurrency(result.waiting)} kadarı henüz ödenmedi` : 'KDV hariç')
        + financeSummaryCard('Bir dakikanın gideri', result.minutes > 0 && result.expenses > 0 ? formatCurrency(result.expenses / result.minutes) : '-', result.minutes > 0 ? `${formatPrintQuantity(result.minutes)} dk kesime bölündü, sac hariç` : 'Bu ay biten kesim yok');

    const warnings = [];
    if (result.unknown) warnings.push(kgCost > 0 ? `${result.unknown} işin sac veya malzeme maliyeti yazılmamış; kâr olduğundan yüksek görünür.` : `${result.unknown} işin sac maliyeti bilinmiyor. Sacın kilosunun size kaça geldiğini yukarıya yazarsanız kilolu satırlar hesaba katılır.`);
    if (result.purchases.some(row => !row.counted)) warnings.push('Bu ayın alış faturaları kendiliğinden gider sayılmaz: sac, işlerin içinde hesaplanır; makine yatırımdır. Oksijen, tamir gibi alışlar için aşağıdan Gider Say düğmesine basın.');
    document.getElementById('monthprofit-warnings').innerHTML = warnings.map(text => `<p class="finance-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${escapeHTML(text)}</p>`).join('');

    document.getElementById('monthprofit-fixed-tbody').innerHTML = result.fixed.map(({ item, state, paid, date, daysLeft, net }) => {
        const id = Number(item.id), [tone, label] = FIXED_EXPENSE_STATES[state], open = ['late', 'soon', 'waiting'].includes(state);
        const when = state === 'paid' ? paid.map(expense => expense.tarih).join(', ') : state === 'noncash' ? '-' : `${formatTRDate(date)}${state === 'soon' ? daysLeft === 0 ? ' · bugün' : ` · ${daysLeft} gün kaldı` : ''}`;
        return `<tr>
            <td><strong>${escapeHTML(item.ad)}</strong><small>${escapeHTML(item.kategori)}</small></td>
            <td>${escapeHTML(when)}</td>
            <td class="numeric-column"><strong>${formatCurrency(net)}</strong></td>
            <td><span class="badge ${tone}">${label}</span></td>
            <td><div class="finance-row-actions">
                ${open ? `<button type="button" class="btn btn-primary" onclick="payFixedExpense(${id}, '${selected}')">Ödendi</button><button type="button" class="btn btn-outline" onclick="skipFixedExpense(${id}, '${selected}', true)">Bu ay yok</button>` : ''}
                ${state === 'skipped' ? `<button type="button" class="btn btn-outline" onclick="skipFixedExpense(${id}, '${selected}', false)">Geri al</button>` : ''}
                <button type="button" class="btn btn-outline" onclick="openFixedExpenseModal(${id})">Düzenle</button>
                <button type="button" class="btn btn-outline" aria-label="${escapeHTML(item.ad)} giderini kaldır" title="Kaldır" onclick="endFixedExpense(${id}, '${selected}')"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
            </div></td></tr>`;
    }).join('') || '<tr><td colspan="5"><div class="finance-empty"><strong>Tekrar eden gider yok.</strong>Kira, elektrik, muhasebeci, maaş ve internet gibi her ay ödediklerinizi bir kere ekleyin.</div></td></tr>';

    const others = [
        ...result.other.map(({ expense, net }) => ({ name: plainText(expense.aciklama) || plainText(expense.kategori) || 'Gider', kind: plainText(expense.kategori) || 'Gider', date: expense.tarih, net, action: '' })),
        ...result.wages.map(({ record, net }) => ({ name: `${getPersonelDisplayName(record.personelId)} maaşı`, kind: 'Henüz ödenmedi', date: '', net, action: '' })),
        ...result.purchases.map(({ invoice, net, counted }) => ({
            name: plainText(invoice.firma) || 'Alış faturası', kind: `Alış faturası · ${counted ? 'gider sayılıyor' : 'gider sayılmıyor'}`, date: invoice.faturaTarihi || invoice.tarih, net, muted: !counted,
            action: `<button type="button" class="btn btn-outline" onclick="togglePurchaseAsExpense(${Number(invoice.id)})">${counted ? 'Gider Sayma' : 'Gider Say'}</button>`
        }))
    ];
    document.getElementById('monthprofit-other-tbody').innerHTML = others.slice(0, MONTH_PROFIT_ROW_LIMIT).map(row => `<tr${row.muted ? ' class="is-muted"' : ''}>
        <td><strong>${escapeHTML(row.name)}</strong><small>${escapeHTML(row.kind)}</small></td><td>${escapeHTML(row.date || '-')}</td>
        <td class="numeric-column">${formatCurrency(row.net)}</td><td><div class="finance-row-actions">${row.action}</div></td></tr>`).join('')
        + (others.length > MONTH_PROFIT_ROW_LIMIT ? `<tr><td colspan="4">ve ${others.length - MONTH_PROFIT_ROW_LIMIT} kayıt daha; hepsi toplama dahil.</td></tr>` : '')
        || '<tr><td colspan="4"><div class="finance-empty">Bu ay başka gider veya alış faturası yok.</div></td></tr>';

    document.getElementById('monthprofit-jobs-tbody').innerHTML = result.jobs.slice(0, MONTH_PROFIT_ROW_LIMIT).map(job => `<tr>
        <td><button type="button" class="worktime-link" onclick="${job.open}">${escapeHTML(job.label)}</button><small>${escapeHTML(job.internal ? 'Kendi işiniz, satış sayılmaz' : job.customer)}</small></td>
        <td class="numeric-column">${formatCurrency(job.sales)}</td>
        <td class="numeric-column">${job.state === 'unknown' && !job.material ? '?' : formatCurrency(job.material)}${JOB_MATERIAL_NOTES[job.state] ? `<small>${JOB_MATERIAL_NOTES[job.state]}</small>` : ''}</td>
        <td class="numeric-column"><strong>${formatCurrency(job.sales - job.material)}</strong></td></tr>`).join('')
        + (result.jobs.length > MONTH_PROFIT_ROW_LIMIT ? `<tr><td colspan="4">ve ${result.jobs.length - MONTH_PROFIT_ROW_LIMIT} iş daha; hepsi toplama dahil.</td></tr>` : '')
        || '<tr><td colspan="4"><div class="finance-empty">Bu ay biten iş yok. İş emri Kesildi veya Teslim Edildi olunca burada görünür.</div></td></tr>';

    document.getElementById('monthprofit-months-tbody').innerHTML = months.filter(key => key <= thisMonth).slice(0, 36).map(key => {
        const row = key === selected ? result : getMonthProfit(key, db, jobs, workRows);
        return `<tr${key === selected ? ' class="is-selected"' : ''}>
            <td><button type="button" class="worktime-link" onclick="setMonthProfitMonth('${key}')">${getWorkMonthLabel(key)}</button></td>
            <td class="numeric-column">${formatCurrency(row.sales)}</td><td class="numeric-column">${formatCurrency(row.material)}</td>
            <td class="numeric-column">${row.expenses ? formatCurrency(row.expenses) : 'Yazılmamış'}</td>
            <td class="numeric-column"><strong class="${row.profit < 0 ? 'text-alert' : ''}">${row.expenses ? formatCurrency(row.profit) : '-'}</strong></td></tr>`;
    }).join('');
}

window.setMonthProfitMonth = function(key) {
    const select = document.getElementById('monthprofit-month');
    if (![...select.options].some(option => option.value === key)) return;
    select.value = key;
    renderMonthProfit();
    document.getElementById('view-monthprofit').scrollIntoView({ block: 'start' });
};

window.saveSheetKgCost = function() {
    const input = document.getElementById('monthprofit-sheet-kg'), text = plainText(input.value), value = text ? parseTRAmount(text) : 0;
    if (!Number.isFinite(value) || value < 0 || value > 100000) { alert('Sacın kilo fiyatını rakamla yazın. Örnek: 42,50'); input.value = getSheetKgCost() || ''; return; }
    if (roundMoney(value) === getSheetKgCost()) return;
    db.ayarlar.sacKgMaliyeti = roundMoney(value);
    addAuditLog('Güncellendi', 'Ayar', 'ayarlar', `Sacın kilo maliyeti ${formatCurrency(value)}`);
    saveDB();
    renderMonthProfit();
};

window.togglePurchaseAsExpense = function(id) {
    const invoice = getDBArray('faturalar').find(item => String(item.id) === String(id) && item.tur === 'alinan');
    if (!invoice) return alert('Alış faturası bulunamadı.');
    if (invoice.giderSayilir === true) delete invoice.giderSayilir; else invoice.giderSayilir = true;
    addAuditLog('Güncellendi', 'Fatura', invoice.id, `${invoice.faturaNo || '-'} / ${invoice.giderSayilir ? 'Aylık Kâr hesabında gider sayılıyor' : 'Aylık Kâr hesabında gider sayılmıyor'}`);
    saveDB();
    renderMonthProfit();
};

// --- Repeating expenses ---
function findFixedExpense(id) {
    return getDBArray('sabitGiderler').find(item => String(item.id) === String(id)) || null;
}

window.openFixedExpenseModal = function(id = null) {
    const item = id === null ? null : findFixedExpense(id);
    if (id !== null && !item) return alert('Gider bulunamadı. Listeyi yenileyin.');
    const setValue = (name, value) => { document.getElementById(`fixed-expense-${name}`).value = value; };
    document.getElementById('fixed-expense-title').textContent = item ? 'Tekrar Eden Gideri Düzenle' : 'Tekrar Eden Gider Ekle';
    setValue('id', item?.id ?? '');
    setValue('name', item?.ad || '');
    setValue('category', item?.kategori || '');
    setValue('amount', item ? String(item.tutar) : '');
    setValue('tax', String(item?.kdvOrani ?? 0));
    setValue('day', item?.gun ?? '');
    setValue('start', item ? item.baslangicAy : getWorkMonthKey(formatTRDate()));
    document.getElementById('fixed-expense-noncash').checked = item?.nakitsiz === true;
    openModal('modal-fixed-expense');
};

window.saveFixedExpense = function() {
    const unlock = beginModalSubmit('modal-fixed-expense');
    if (!unlock) return null;
    try {
        const value = name => document.getElementById(`fixed-expense-${name}`).value;
        const day = Number(value('day')), noncash = document.getElementById('fixed-expense-noncash').checked;
        if (!validateModalFields('modal-fixed-expense', [
            { id: 'fixed-expense-name', test: text => !!plainText(text), message: 'Ne ödediğinizi yazın.' },
            { id: 'fixed-expense-amount', test: text => parseTRAmount(text) > 0, message: 'Aylık tutarı yazın. Değişiyorsa yaklaşık yazabilirsiniz.' },
            { id: 'fixed-expense-day', test: () => noncash || Number.isInteger(day) && day >= 1 && day <= 31, message: 'Ayın kaçında ödendiğini 1 ile 31 arasında yazın.' },
            { id: 'fixed-expense-start', test: text => isMonthKey(text), message: 'Hangi aydan başlayacağını seçin.' }
        ])) return null;
        const id = value('id'), existing = id ? findFixedExpense(id) : null;
        if (id && !existing) { alert('Gider bulunamadı. Listeyi yenileyin.'); return null; }
        if (existing?.bitisAy && value('start') > existing.bitisAy) { alert('Başlangıç ayı, giderin kaldırıldığı aydan sonra olamaz.'); return null; }
        const fields = normalizeFixedExpense({
            ad: value('name'), kategori: value('category'), tutar: parseTRAmount(value('amount')), kdvOrani: Number(value('tax')), gun: noncash ? day || 1 : day,
            baslangicAy: value('start'), bitisAy: existing?.bitisAy, nakitsiz: noncash, atlananAylar: existing?.atlananAylar
        });
        if (!Array.isArray(db.sabitGiderler)) db.sabitGiderler = [];
        const saved = existing ? Object.assign(existing, fields) : { id: createRecordId(), ...fields };
        if (!existing) db.sabitGiderler.push(saved);
        addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Tekrar Eden Gider', saved.id, `${saved.ad} / ${formatCurrency(saved.tutar)}`);
        saveDB();
        closeModal('modal-fixed-expense');
        renderMonthProfit();
        showToast({ type: 'success', title: `${saved.ad} kaydedildi`, message: noncash ? 'Kasadan para düşmez, yalnızca kâr hesabına katılır.' : 'Günü yaklaşınca Ana Sayfa hatırlatır. Kasadan para, siz Ödendi deyince düşer.' });
        return saved;
    } finally {
        unlock();
    }
};

// Paying opens the ordinary expense window, filled in; the real amount and account are confirmed there.
window.payFixedExpense = function(id, month) {
    const item = findFixedExpense(id), row = item && isMonthKey(month) ? getFixedExpenseRows(month).find(entry => entry.item === item) : null;
    if (!row) return alert('Gider bulunamadı. Listeyi yenileyin.');
    if (['paid', 'noncash'].includes(row.state)) return alert('Bu gider bu ay için zaten kaydedildi.');
    openGiderModal();
    const setValue = (name, value) => { document.getElementById(`input-gider-${name}`).value = value; };
    setValue('kategori', item.kategori);
    setValue('aciklama', `${item.ad} · ${getWorkMonthLabel(month)}`);
    setValue('tutar', String(item.tutar));
    setValue('kdv-tipi', item.kdvOrani > 0 ? 'dahil' : 'yok');
    setValue('kdv-orani', String(item.kdvOrani));
    updateExpenseTaxPreview();
    pendingFixedExpense = { sabitGiderId: item.id, sabitGiderAy: month };
};

window.skipFixedExpense = function(id, month, skipped) {
    const item = findFixedExpense(id);
    if (!item || !isMonthKey(month)) return alert('Gider bulunamadı. Listeyi yenileyin.');
    item.atlananAylar = item.atlananAylar.filter(key => key !== month).concat(skipped ? [month] : []);
    addAuditLog('Güncellendi', 'Tekrar Eden Gider', item.id, `${item.ad} / ${getWorkMonthLabel(month)}: ${skipped ? 'bu ay yok' : 'yeniden bekleniyor'}`);
    saveDB();
    renderMonthProfit();
};

// Earlier months keep the expense, so an old month's profit does not change afterwards.
window.endFixedExpense = function(id, month) {
    const item = findFixedExpense(id);
    if (!item || !isMonthKey(month)) return alert('Gider bulunamadı. Listeyi yenileyin.');
    const hasPast = item.baslangicAy < month;
    confirmAction(`${item.ad} ${hasPast ? `${getWorkMonthLabel(month)} ayından itibaren` : ''} kaldırılsın mı? ${hasPast ? 'Önceki aylar olduğu gibi kalır. ' : ''}Ödenmiş gider kayıtları silinmez.`, () => {
        const current = findFixedExpense(id);
        if (!current) return alert('Bu gider daha önce kaldırıldı.');
        if (hasPast) current.bitisAy = shiftMonthKey(month, -1);
        else db.sabitGiderler = getDBArray('sabitGiderler').filter(entry => entry !== current);
        addAuditLog(hasPast ? 'Güncellendi' : 'Silindi', 'Tekrar Eden Gider', item.id, `${item.ad} / ${getWorkMonthLabel(month)} ayından itibaren kaldırıldı`);
        saveDB();
        renderMonthProfit();
    }, { title: 'Tekrar Eden Gideri Kaldır', confirmLabel: 'Kaldır' });
};

window.openDueFixedExpenses = function() {
    const first = getFixedExpensesDue()[0];
    navigateTo('monthprofit');
    if (first) setTimeout(() => setMonthProfitMonth(first.month), 80);
};
