// AK LAZER ERP — Sarf Takibi: nozul, koruma camı, gaz tüpü ne zaman değişti, kaç dakika dayandı, kaça mal oldu.
// Yalnızca takip kaydıdır; kasa, cari, stok ve gider kayıtlarını etkilemez.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

const CONSUMABLE_KINDS = Object.freeze({
    nozul: 'Nozul', altCam: 'Alt koruma camı', ustCam: 'Üst koruma camı', seramik: 'Seramik',
    oksijen: 'Oksijen tüpü', azot: 'Azot tüpü', diger: 'Diğer'
});

const CONSUMABLE_REASONS = Object.freeze({
    asinma: 'Normal aşındı', carpma: 'Kafa saca değdi', curuf: 'Cüruf yapıştı', kirildi: 'Kırıldı, çatladı', bitti: 'Bitti'
});

let consumablePage = 1;

function normalizeConsumable(record) {
    const date = parseTRDate(record.tarih);
    const text = (value, length) => typeof value === 'string' || typeof value === 'number' ? plainText(value).slice(0, length) : '';
    return {
        ...record,
        tarih: /^\d{1,2}\.\d{1,2}\.\d{4}/.test(text(record.tarih, 30)) && !Number.isNaN(date.getTime()) ? text(record.tarih, 30) : '',
        tur: Object.hasOwn(CONSUMABLE_KINDS, record.tur) ? record.tur : 'diger',
        ad: text(record.ad, 60),
        adet: Math.min(999, Math.max(1, Math.round(Number(record.adet)) || 1)),
        birimFiyat: Math.max(0, roundMoney(record.birimFiyat)),
        neden: Object.hasOwn(CONSUMABLE_REASONS, record.neden) ? record.neden : '',
        not: text(record.not, 300)
    };
}

// "Diğer" holds unrelated things, so each written name is followed on its own.
function getConsumableGroupKey(record) {
    return record.tur === 'diger' ? `diger-${normalizeSearchText(record.ad)}` : record.tur;
}

function getConsumableLabel(record) {
    return record.tur === 'diger' ? record.ad || CONSUMABLE_KINDS.diger : CONSUMABLE_KINDS[record.tur];
}

function getConsumableCost(record) {
    return roundMoney(record.adet * record.birimFiyat);
}

function sortConsumables(records) {
    return [...records].sort((a, b) => parseTRDate(a.tarih) - parseTRDate(b.tarih) || a.id - b.id);
}

// Finished work with the moment it ended. A job that has only a day counts at the end of that day.
function getConsumableWorkTimes(workRows = getWorkRows()) {
    return workRows.filter(row => row.minutes > 0 && row.month).map(row => {
        const time = parseTRDate(row.date);
        if (!/\d:\d/.test(row.date)) time.setHours(23, 59, 59, 999);
        return { time: time.getTime(), minutes: row.minutes };
    });
}

function getMinutesBetween(work, from, to = Infinity) {
    return roundMoney(work.reduce((sum, row) => row.time >= from && row.time < to ? sum + row.minutes : sum, 0));
}

// One summary per kind. The first record only starts the clock, so the average needs a second change.
function getConsumableGroups(records = getDBArray('sarflar'), work = getConsumableWorkTimes()) {
    const groups = new Map();
    sortConsumables(records).forEach(record => {
        const key = getConsumableGroupKey(record);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(record);
    });
    return [...groups.entries()].map(([key, changes]) => {
        const times = changes.map(record => parseTRDate(record.tarih).getTime());
        const lives = new Map(changes.slice(1).map((record, index) => [record.id, roundMoney(getMinutesBetween(work, times[index], times[index + 1]) / record.adet)]));
        const used = changes.slice(1).reduce((sum, record) => sum + record.adet, 0);
        return {
            key, last: changes.at(-1), label: getConsumableLabel(changes.at(-1)), lives,
            count: changes.reduce((sum, record) => sum + record.adet, 0),
            minutesSince: getMinutesBetween(work, times.at(-1)),
            average: used ? roundMoney(getMinutesBetween(work, times[0], times.at(-1)) / used) : 0
        };
    }).sort((a, b) => {
        const order = Object.keys(CONSUMABLE_KINDS);
        return order.indexOf(a.last.tur) - order.indexOf(b.last.tur) || a.label.localeCompare(b.label, 'tr');
    });
}

function formatConsumableMinutes(minutes) {
    return minutes > 0 ? `${formatPrintQuantity(Math.round(minutes))} dk` : '-';
}

function renderConsumables() {
    const select = document.getElementById('consumable-month');
    if (!select) return;
    const records = getDBArray('sarflar'), workRows = getWorkRows(), work = getConsumableWorkTimes(workRows), groups = getConsumableGroups(records, work);
    const thisMonth = getWorkMonthKey(formatTRDate());
    const months = [...new Set([thisMonth, ...records.map(record => getWorkMonthKey(record.tarih)).filter(Boolean)])].sort().reverse();
    const selected = select.options.length && (select.value === 'all' || months.includes(select.value)) ? select.value : thisMonth;
    select.innerHTML = months.map(key => `<option value="${key}">${getWorkMonthLabel(key)}${key === thisMonth ? ' (bu ay)' : ''}</option>`).join('') + '<option value="all">Bütün aylar</option>';
    select.value = selected;

    const rows = sortConsumables(selected === 'all' ? records : records.filter(record => getWorkMonthKey(record.tarih) === selected)).reverse();
    const cost = roundMoney(rows.reduce((sum, record) => sum + getConsumableCost(record), 0));
    // For "all months" only the time since the first record counts; earlier work had no consumables written down.
    const firstTime = records.length ? parseTRDate(sortConsumables(records)[0].tarih).getTime() : Infinity;
    const minutes = selected === 'all' ? getMinutesBetween(work, firstTime)
        : roundMoney(workRows.filter(row => row.month === selected).reduce((sum, row) => sum + row.minutes, 0));
    const nozzles = rows.filter(record => record.tur === 'nozul'), pieces = list => list.reduce((sum, record) => sum + record.adet, 0);
    const hits = pieces(nozzles.filter(record => record.neden === 'carpma'));
    const nozzleGroup = groups.find(group => group.key === 'nozul');
    const unpriced = rows.filter(record => !(record.birimFiyat > 0)).length;
    document.getElementById('consumable-summary').innerHTML =
        financeSummaryCard('Sarf harcaması', formatCurrency(cost), unpriced ? `${unpriced} kaydın fiyatı yazılmamış` : 'KDV hariç')
        + financeSummaryCard('Dakika başına sarf', cost > 0 && minutes > 0 ? formatCurrency(cost / minutes) : '-', minutes > 0 ? `${formatPrintQuantity(minutes)} dk kesim yapıldı` : 'Bu dönemde biten kesim yok')
        + financeSummaryCard('Değişen nozul', String(pieces(nozzles)), hits ? `${hits} tanesi kafa saca değdiği için` : '')
        + financeSummaryCard('Nozulun ortalama ömrü', formatConsumableMinutes(nozzleGroup?.average), nozzleGroup?.average > 0 ? 'Bütün kayıtlara göre' : 'İkinci değişimden sonra hesaplanır');

    document.getElementById('consumable-status-tbody').innerHTML = groups.map(group => {
        const over = group.average > 0 && group.minutesSince > group.average;
        return `<tr>
            <td><strong>${escapeHTML(group.label)}</strong>${group.last.tur !== 'diger' && group.last.ad ? `<small>${escapeHTML(group.last.ad)}</small>` : ''}</td>
            <td>${escapeHTML(group.last.tarih.slice(0, 16) || '-')}</td>
            <td class="numeric-column"><strong>${formatConsumableMinutes(group.minutesSince)}</strong>${over ? '<small>Ortalamasını geçti</small>' : ''}</td>
            <td class="numeric-column">${formatConsumableMinutes(group.average)}</td>
            <td class="numeric-column">${group.count}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="5"><div class="finance-empty"><strong>Henüz sarf kaydı yok.</strong>Nozulu, camı veya tüpü değiştirdiğinizde yukarıdaki düğmeye basın.</div></td></tr>';

    const lives = new Map(groups.flatMap(group => [...group.lives]));
    const pages = Math.max(1, Math.ceil(rows.length / 25));
    consumablePage = Math.min(pages, Math.max(1, consumablePage));
    document.getElementById('consumable-tbody').innerHTML = rows.slice((consumablePage - 1) * 25, consumablePage * 25).map(record => {
        const id = escapeJSStringForAttr(record.id), label = getConsumableLabel(record);
        const details = [record.tur !== 'diger' ? record.ad : '', record.not].filter(Boolean).join(' · ');
        return `<tr>
            <td>${escapeHTML(record.tarih.slice(0, 16) || '-')}</td>
            <td><strong>${record.adet > 1 ? `${record.adet} × ` : ''}${escapeHTML(label)}</strong>${details ? `<small>${escapeHTML(details)}</small>` : ''}</td>
            <td>${escapeHTML(CONSUMABLE_REASONS[record.neden] || '-')}</td>
            <td class="numeric-column">${formatConsumableMinutes(lives.get(record.id))}</td>
            <td class="numeric-column">${record.birimFiyat > 0 ? formatCurrency(getConsumableCost(record)) : '-'}</td>
            <td><div class="finance-row-actions">
                <button type="button" class="btn btn-outline" onclick="openConsumableModal('', ${id})">Düzenle</button>
                <button type="button" class="btn btn-outline" aria-label="${escapeHTML(label)} kaydını sil" title="Sil" onclick="deleteConsumable(${id})"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
            </div></td></tr>`;
    }).join('') || '<tr><td colspan="6"><div class="finance-empty">Bu dönemde değişen sarf yok.</div></td></tr>';
    document.getElementById('consumable-page-info').textContent = `${rows.length} kayıt${pages > 1 ? ` · Sayfa ${consumablePage} / ${pages}` : ''}`;
    document.getElementById('consumable-prev').disabled = consumablePage === 1;
    document.getElementById('consumable-next').disabled = consumablePage === pages;
}

window.filterConsumables = function() { consumablePage = 1; renderConsumables(); };

window.changeConsumablePage = function(delta) { consumablePage += delta; renderConsumables(); };

// A new record starts with the kind's last price and size, so most changes need only "Kaydet".
window.fillConsumableDefaults = function() {
    const field = name => document.getElementById(`consumable-${name}`);
    const last = sortConsumables(getDBArray('sarflar').filter(record => record.tur === field('kind').value)).at(-1);
    const other = field('kind').value === 'diger', tube = ['oksijen', 'azot'].includes(field('kind').value);
    field('name-label').textContent = other ? 'Ne değişti *' : 'Çeşidi veya ölçüsü';
    field('name').placeholder = other ? 'Örn: Lens' : 'Örn: 1.2 çift cidarlı';
    if (field('id').value) return;
    field('name').value = other ? '' : last?.ad || '';
    field('price').value = !other && last?.birimFiyat > 0 ? String(last.birimFiyat) : '';
    field('reason').value = tube ? 'bitti' : '';
};

window.openConsumableModal = function(kind = 'nozul', id = null) {
    const record = id === null ? null : getDBArray('sarflar').find(item => String(item.id) === String(id));
    if (id !== null && !record) return alert('Sarf kaydı bulunamadı.');
    const setValue = (name, value) => { document.getElementById(`consumable-${name}`).value = value; };
    const when = record ? parseTRDate(record.tarih) : new Date();
    document.getElementById('consumable-title').textContent = record ? 'Sarf Kaydını Düzenle' : 'Sarf Değişti';
    document.getElementById('consumable-kind').innerHTML = Object.entries(CONSUMABLE_KINDS).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
    document.getElementById('consumable-reason').innerHTML = '<option value="">Belirtmek istemiyorum</option>' + Object.entries(CONSUMABLE_REASONS).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
    setValue('id', record?.id ?? '');
    setValue('kind', record?.tur || (Object.hasOwn(CONSUMABLE_KINDS, kind) ? kind : 'nozul'));
    setValue('date', !record || record.tarih ? toDateInputValue(when) : '');
    setValue('time', !record || record.tarih ? `${padDatePart(when.getHours())}:${padDatePart(when.getMinutes())}` : '');
    setValue('count', record?.adet || 1);
    setValue('name', record?.ad || '');
    setValue('price', record?.birimFiyat > 0 ? String(record.birimFiyat) : '');
    setValue('reason', record?.neden || '');
    setValue('note', record?.not || '');
    fillConsumableDefaults();
    openModal('modal-consumable');
};

window.saveConsumable = function() {
    const unlock = beginModalSubmit('modal-consumable');
    if (!unlock) return null;
    try {
        const value = name => document.getElementById(`consumable-${name}`).value;
        const price = plainText(value('price'));
        const time = /^\d{2}:\d{2}/.test(value('time')) ? value('time').slice(0, 5) : '';
        const date = value('date') ? `${toTRDateFromInput(value('date'))} ${time || '00:00'}` : '';
        if (!validateModalFields('modal-consumable', [
            { id: 'consumable-date', test: text => !!text && parseTRDate(date) <= new Date(), message: 'Bugünü veya geçmiş bir günü seçin; ileri bir saat olamaz.' },
            { id: 'consumable-time', test: () => !!time, message: 'Saati yazın.' },
            { id: 'consumable-count', test: text => Number.isInteger(Number(text)) && Number(text) >= 1 && Number(text) <= 999, message: 'Adedi 1 veya daha büyük bir tam sayı yazın.' },
            { id: 'consumable-name', test: text => value('kind') !== 'diger' || !!plainText(text), message: 'Neyin değiştiğini yazın.' },
            { id: 'consumable-price', test: () => !price || parseTRAmount(price) >= 0, message: 'Fiyatı rakamla yazın veya boş bırakın.' }
        ])) return null;
        const id = value('id'), existing = id ? getDBArray('sarflar').find(item => String(item.id) === String(id)) : null;
        if (id && !existing) { alert('Sarf kaydı bulunamadı. Listeyi yenileyin.'); return null; }
        const fields = normalizeConsumable({
            tarih: date, tur: value('kind'), ad: value('name'), adet: Number(value('count')),
            birimFiyat: price ? parseTRAmount(price) : 0, neden: value('reason'), not: value('note')
        });
        if (!Array.isArray(db.sarflar)) db.sarflar = [];
        const saved = existing ? Object.assign(existing, fields) : { id: createRecordId(), ...fields };
        if (!existing) db.sarflar.push(saved);
        const label = getConsumableLabel(saved);
        addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Sarf', saved.id, `${saved.adet} ${label} / ${saved.tarih}`);
        saveDB();
        closeModal('modal-consumable');
        // Show the month the record went to, otherwise an older change seems to vanish.
        const month = document.getElementById('consumable-month');
        renderConsumables();
        if (month.value !== 'all' && month.value !== getWorkMonthKey(saved.tarih)) { month.value = getWorkMonthKey(saved.tarih); filterConsumables(); }
        const life = getConsumableGroups().find(group => group.key === getConsumableGroupKey(saved))?.lives.get(saved.id);
        showToast({ type: 'success', title: `${label} kaydedildi`, message: life > 0 ? `Önceki ${formatConsumableMinutes(life)} dayanmış.` : 'Kasa ve stok etkilenmedi.' });
        return saved;
    } finally {
        unlock();
    }
};

window.deleteConsumable = function(id) {
    const record = getDBArray('sarflar').find(item => String(item.id) === String(id));
    if (!record) return alert('Sarf kaydı bulunamadı.');
    const label = getConsumableLabel(record);
    confirmAction(`${record.tarih.slice(0, 16)} tarihli ${label} kaydı silinsin mi? Kasa, cari ve stok etkilenmez.`, () => {
        db.sarflar = getDBArray('sarflar').filter(item => item !== record);
        addAuditLog('Silindi', 'Sarf', record.id, `${record.adet} ${label} / ${record.tarih}`);
        saveDB();
        renderConsumables();
    }, { title: 'Sarf Kaydını Sil', confirmLabel: 'Kaydı Sil' });
};
