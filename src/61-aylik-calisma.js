// AK LAZER ERP — Aylık Çalışma: hangi ay kaç dakika kesildi, en çok kime çalışıldı.
// Yalnızca okur; hiçbir kaydı değiştirmez.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const WORK_MONTH_NAMES = Object.freeze(['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']);

function getWorkMonthKey(value) {
    const match = plainText(value).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return match && Number(match[2]) >= 1 && Number(match[2]) <= 12 ? `${match[3]}-${match[2].padStart(2, '0')}` : '';
}

function getWorkMonthLabel(key) {
    const [year, month] = String(key).split('-');
    return WORK_MONTH_NAMES[Number(month) - 1] ? `${WORK_MONTH_NAMES[Number(month) - 1]} ${year}` : 'Tarihi yazılmamış';
}

// One row per finished job. An invoice counts only when it has no job behind it, so nothing is added twice.
function getWorkRows(database = db) {
    const orderIds = new Set((database.isEmirleri || []).map(order => String(order.id)));
    const customerOf = (id, name) => {
        const cari = (database.cariler || []).find(item => id != null && String(item.id) === String(id));
        return { customerKey: cari ? `cari-${cari.id}` : `ad-${normalizeSearchText(name || '')}`, cariId: cari?.id ?? null, customer: cari?.adi || plainText(name) || 'Adı yazılmamış' };
    };
    const cutting = items => items.filter(item => item.unit === 'dk' && Number(item.quantity) > 0)
        .reduce((sum, item) => ({ minutes: sum.minutes + Number(item.quantity), amount: sum.amount + Number(item.amount || 0) }), { minutes: 0, amount: 0 });
    const orders = (database.isEmirleri || []).filter(order => ['Hazır', 'Teslim Edildi'].includes(order.durum)).map(order => {
        const planned = getOrderPlannedMinutes(order), actual = Number(order.gercekSureDk) || 0;
        const priced = cutting(getWorkLineItems(order, '', database));
        return {
            ...customerOf(order.customerId, order.customerName), date: plainText(order.hazirTarihi || order.teslimTarihi || order.tarih),
            month: getWorkMonthKey(order.hazirTarihi || order.teslimTarihi || order.tarih),
            minutes: roundMoney(actual || planned), estimated: !actual && planned > 0,
            pricedMinutes: priced.minutes, pricedAmount: priced.amount, sales: roundMoney(order.subTotal ?? order.total)
        };
    });
    const invoices = (database.faturalar || []).filter(invoice => invoice.tur === 'kesilen' && !orderIds.has(String(invoice.orderId))).map(invoice => {
        const priced = cutting(invoice.documentSnapshot?.items || []);
        return {
            ...customerOf(invoice.cariId, invoice.firma), date: plainText(invoice.faturaTarihi || invoice.tarih),
            month: getWorkMonthKey(invoice.faturaTarihi || invoice.tarih),
            minutes: roundMoney(priced.minutes), estimated: false,
            pricedMinutes: priced.minutes, pricedAmount: priced.amount, sales: getSavedInvoiceAmounts(invoice).subTotal
        };
    });
    return [...orders, ...invoices];
}

function groupWorkRows(rows, keyOf) {
    const groups = new Map();
    rows.forEach(row => {
        const key = keyOf(row);
        if (!groups.has(key)) groups.set(key, { key, customer: row.customer, cariId: row.cariId, jobs: 0, minutes: 0, sales: 0, rows: [] });
        const group = groups.get(key);
        group.jobs += 1;
        group.minutes = roundMoney(group.minutes + row.minutes);
        group.sales = roundMoney(group.sales + row.sales);
        group.rows.push(row);
    });
    return [...groups.values()];
}

function getWorkCustomers(rows, sort = 'minutes') {
    const other = sort === 'sales' ? 'minutes' : 'sales';
    return groupWorkRows(rows, row => row.customerKey).sort((a, b) => b[sort] - a[sort] || b[other] - a[other] || a.customer.localeCompare(b.customer, 'tr'));
}

function formatWorkTime(minutes) {
    if (!(minutes > 0)) return '-';
    const total = Math.round(minutes), hours = Math.floor(total / 60), rest = total % 60;
    return hours ? `${hours.toLocaleString('tr-TR')} saat${rest ? ` ${rest} dk` : ''}` : `${rest || 1} dk`;
}

window.setWorkMonth = function(key) {
    const select = document.getElementById('worktime-month');
    if (![...select.options].some(option => option.value === key)) return;
    select.value = key;
    renderWorkTime();
    document.getElementById('view-worktime').scrollIntoView({ block: 'start' });
};

function renderWorkTime() {
    const select = document.getElementById('worktime-month');
    if (!select) return;
    const allRows = getWorkRows(), thisMonth = getWorkMonthKey(formatTRDate());
    const months = [...new Set([thisMonth, ...allRows.map(row => row.month).filter(Boolean)])].sort().reverse();
    const selected = select.options.length && (select.value === 'all' || months.includes(select.value)) ? select.value : thisMonth;
    select.innerHTML = months.map(key => `<option value="${key}">${getWorkMonthLabel(key)}${key === thisMonth ? ' (bu ay)' : ''}</option>`).join('') + '<option value="all">Bütün aylar</option>';
    select.value = selected;

    const rows = selected === 'all' ? allRows : allRows.filter(row => row.month === selected);
    const sort = document.getElementById('worktime-sort').value === 'sales' ? 'sales' : 'minutes';
    const customers = getWorkCustomers(rows, sort), byTime = getWorkCustomers(rows)[0];
    const total = key => roundMoney(rows.reduce((sum, row) => sum + row[key], 0));
    const minutes = total('minutes'), sales = total('sales'), pricedMinutes = total('pricedMinutes');
    const share = value => minutes > 0 ? Math.round(value / minutes * 100) : 0;
    document.getElementById('worktime-summary').innerHTML =
        financeSummaryCard('Lazer kesim süresi', `${formatPrintQuantity(minutes)} dk`, minutes > 0 ? formatWorkTime(minutes) : 'Süresi yazılmış iş yok')
        + financeSummaryCard('Biten iş', String(rows.length), `${customers.length} müşteri`)
        + financeSummaryCard('En çok çalıştığımız', byTime?.minutes > 0 ? byTime.customer : '-', byTime?.minutes > 0 ? `${formatPrintQuantity(byTime.minutes)} dk · toplam sürenin yüzde ${share(byTime.minutes)} kadarı` : '')
        + financeSummaryCard('Ortalama dakika fiyatı', pricedMinutes > 0 ? formatCurrency(total('pricedAmount') / pricedMinutes) : '-', 'KDV hariç, indirimden önce');

    const estimated = rows.filter(row => row.estimated).length;
    document.getElementById('worktime-note').textContent = `Kesilmiş veya teslim edilmiş işler sayılır. İşi olmadan kesilen faturalar da eklenir.${estimated ? ` ${estimated} işin gerçek süresi yazılmadığı için teklifteki süresi sayıldı.` : ''}`;
    document.getElementById('worktime-tbody').innerHTML = customers.map(group => `<tr>
        <td>${group.cariId != null ? `<button type="button" class="worktime-link" onclick="openCariDetay(${Number(group.cariId)})">${escapeHTML(group.customer)}</button>` : `<strong>${escapeHTML(group.customer)}</strong>`}</td>
        <td class="numeric-column">${group.jobs}</td>
        <td class="numeric-column"><strong>${group.minutes > 0 ? `${formatPrintQuantity(group.minutes)} dk` : '-'}</strong>${group.minutes >= 60 ? `<small>${formatWorkTime(group.minutes)}</small>` : ''}</td>
        <td><div class="worktime-share"><span class="worktime-bar" aria-hidden="true"><i style="width:${share(group.minutes)}%"></i></span><span>%${share(group.minutes)}</span></div></td>
        <td class="numeric-column">${formatCurrency(group.sales)}</td>
    </tr>`).join('') || '<tr><td colspan="5"><div class="finance-empty"><strong>Bu dönemde biten iş yok.</strong>İş emri Kesildi veya Teslim Edildi olunca burada görünür.</div></td></tr>';
    document.getElementById('worktime-total').textContent = rows.length ? `Toplam: ${rows.length} iş · ${formatPrintQuantity(minutes)} dk · ${formatCurrency(sales)} (KDV hariç)` : '';

    document.getElementById('worktime-months-tbody').innerHTML = groupWorkRows(allRows.filter(row => row.month), row => row.month)
        .sort((a, b) => b.key.localeCompare(a.key)).map(group => {
            const top = getWorkCustomers(group.rows)[0];
            return `<tr${group.key === selected ? ' class="is-selected"' : ''}>
                <td><button type="button" class="worktime-link" onclick="setWorkMonth('${group.key}')">${getWorkMonthLabel(group.key)}</button></td>
                <td class="numeric-column">${group.jobs}</td>
                <td class="numeric-column"><strong>${group.minutes > 0 ? `${formatPrintQuantity(group.minutes)} dk` : '-'}</strong></td>
                <td>${top.minutes > 0 ? escapeHTML(top.customer) : '-'}</td>
                <td class="numeric-column">${formatCurrency(group.sales)}</td>
            </tr>`;
        }).join('') || '<tr><td colspan="5"><div class="finance-empty">Henüz biten iş yok.</div></td></tr>';
}
