// AK LAZER ERP — Alacak takibi: kimin ne kadar borcu var, kaç gündür bekliyor, ne zaman ödeyeceğini söyledi.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// Works from the account balance, so jobs without an invoice and debts from before the program are included.
const DEBT_OLD_DAYS = 30;

const DEBT_REMINDER_REST_DAYS = 7;

const DEBT_STATES = Object.freeze(['late', 'today', 'old', 'promised', 'normal']);

// Active movements per account id; the accounts are looked up once, not again for every movement.
function getBalanceMovementsByCari(database = db) {
    const known = new Set((database.cariler || []).map(cari => String(cari.id))), byCari = new Map();
    (database.islemler || []).forEach(movement => {
        if (movement.reversedBy || movement.reversalOf || !Number(movement.bakiyeDegisimi)) return;
        const key = movement.cariId != null ? String(movement.cariId) : String(financeCariFor(movement, database)?.id ?? '');
        if (!known.has(key)) return;
        if (!byCari.has(key)) byCari.set(key, []);
        byCari.get(key).push(movement);
    });
    return byCari;
}

function getPaidTotal(movements) {
    return roundMoney(movements.reduce((sum, movement) => sum + Math.max(0, -Number(movement.bakiyeDegisimi) || 0), 0));
}

// Payments close the oldest debt first, so what is still open belongs to the newest debts.
function getOldestOpenDebt(balance, movements) {
    const debts = movements.filter(movement => Number(movement.bakiyeDegisimi) > 0)
        .map(movement => ({ movement, time: parseTRDate(movement.tarih).getTime() || 0 })).sort((a, b) => b.time - a.time);
    let open = roundMoney(balance), oldest = null;
    for (const { movement } of debts) {
        if (open <= 0) break;
        oldest = movement;
        open = roundMoney(open - Number(movement.bakiyeDegisimi));
    }
    return open > 0 ? null : oldest;
}

function normalizeDebtFollowUp(cari) {
    const promise = cari.odemeSozu;
    if (promise !== undefined) {
        const amount = roundMoney(promise?.tutar), day = financeDay(promise?.tarih);
        if (day === null || !(amount > 0)) delete cari.odemeSozu;
        else cari.odemeSozu = { tarih: plainText(promise.tarih), tutar: amount, not: plainText(promise.not).slice(0, 200), odenenBasi: Math.max(0, roundMoney(promise.odenenBasi)), kayit: plainText(promise.kayit) };
    }
    if (cari.sonHatirlatma !== undefined && financeDay(cari.sonHatirlatma) === null) delete cari.sonHatirlatma;
}

function getDebtRows(database = db, now = new Date()) {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
    const byCari = getBalanceMovementsByCari(database);
    return (database.cariler || []).filter(cari => roundMoney(cari.bakiye) > 0).map(cari => {
        const balance = roundMoney(cari.bakiye), movements = byCari.get(String(cari.id)) || [], oldest = getOldestOpenDebt(balance, movements);
        const since = oldest ? financeDay(oldest.tarih) : null, days = since === null ? null : Math.max(0, today - since);
        let promise = null;
        if (cari.odemeSozu) {
            const left = roundMoney(Math.min(balance, cari.odemeSozu.tutar - (getPaidTotal(movements) - cari.odemeSozu.odenenBasi)));
            if (left > 0) promise = { ...cari.odemeSozu, left, daysLeft: financeDay(cari.odemeSozu.tarih) - today };
        }
        const reminded = financeDay(cari.sonHatirlatma), rested = reminded === null || today - reminded >= DEBT_REMINDER_REST_DAYS;
        const limit = Number(cari.vadeGun) > 0 ? Number(cari.vadeGun) : DEBT_OLD_DAYS;
        const state = promise ? (promise.daysLeft < 0 ? 'late' : promise.daysLeft === 0 ? 'today' : 'promised') : days !== null && days > limit && rested ? 'old' : 'normal';
        // A debt carried over from before the program is older than the day it was written down.
        return { cari, balance, days, atLeast: /^eski alacak/i.test(String(oldest?.tip || '')), promise, state };
    }).sort((a, b) => DEBT_STATES.indexOf(a.state) - DEBT_STATES.indexOf(b.state) || b.balance - a.balance);
}

function getDebtAgeText({ days, atLeast }) {
    if (days === null) return 'Tarihi belli değil';
    if (atLeast) return days === 0 ? 'Eski borç' : `En az ${days} gün`;
    return days === 0 ? 'Bugün' : `${days} gün`;
}

function getDebtPromiseText({ promise }) {
    if (!promise) return '';
    const when = promise.daysLeft < 0 ? `sözü ${-promise.daysLeft} gün geçti` : promise.daysLeft === 0 ? 'bugün ödeyecek' : promise.daysLeft === 1 ? 'yarın ödeyecek' : `${promise.daysLeft} gün sonra ödeyecek`;
    return when.charAt(0).toLocaleUpperCase('tr-TR') + when.slice(1);
}

function getDebtAttention(all = getDebtRows()) {
    const rows = all.filter(row => ['late', 'today', 'old'].includes(row.state));
    const text = row => `${row.cari.adi} ${row.state === 'late' ? 'sözü geçti' : row.state === 'today' ? 'bugün ödeyecek' : `${row.days} gündür bekliyor`}`;
    const count = state => rows.filter(row => row.state === state).length;
    const parts = [[count('late'), 'sözü geçti'], [count('today'), 'bugün ödeyecek'], [count('old'), 'uzun süredir bekliyor']].filter(([value]) => value);
    return { count: rows.length, detail: rows.length === 1 ? text(rows[0]) : parts.map(([value, label]) => `${value} ${label}`).join(' · ') };
}

function renderDebts() {
    const body = document.getElementById('debts-tbody');
    if (!body) return;
    const all = getDebtRows(), sum = rows => formatCurrency(roundMoney(rows.reduce((total, row) => total + row.balance, 0)));
    const attention = getDebtAttention(all), old = all.filter(row => row.days > DEBT_OLD_DAYS), promised = all.filter(row => row.promise);
    document.getElementById('debts-summary').innerHTML =
        financeSummaryCard('Toplam alacağınız', sum(all), `${all.length} müşteri`) +
        financeSummaryCard('Bugün aranacaklar', String(attention.count), attention.detail || 'Aranacak kimse yok') +
        financeSummaryCard(`${DEBT_OLD_DAYS} günden eski`, sum(old), `${old.length} müşteri`) +
        financeSummaryCard('Ödeme sözü verilen', formatCurrency(roundMoney(promised.reduce((total, row) => total + row.promise.left, 0))), `${promised.length} müşteri`);
    const query = normalizeSearchText(document.getElementById('debts-search').value);
    const rows = all.filter(row => !query || normalizeSearchText(`${row.cari.adi} ${row.cari.kodu || ''} ${row.cari.yetkili || ''}`).includes(query));
    const badge = { late: 'overdue', today: 'today', old: 'review', promised: 'success' };
    body.innerHTML = rows.map(row => {
        const { cari, promise } = row, id = escapeJSStringForAttr(cari.id), phone = cari.tel && cari.tel !== '-' ? cari.tel : '', retail = cari.systemRole === 'retail';
        return `<tr><td><strong>${escapeHTML(cari.adi)}</strong>${phone ? `<small>${escapeHTML(phone)}</small>` : retail ? '' : `<button type="button" class="debt-phone" onclick="editCari(${id})">Telefon ekle</button>`}</td>
            <td class="number-cell"><strong>${escapeHTML(formatCurrency(row.balance))}</strong></td>
            <td><span class="finance-status ${row.state === 'old' ? 'review' : ''}">${escapeHTML(getDebtAgeText(row))}</span>${cari.sonHatirlatma ? `<small>Son hatırlatma: ${escapeHTML(cari.sonHatirlatma)}</small>` : ''}</td>
            <td>${promise ? `<span class="finance-status ${badge[row.state]}">${escapeHTML(getDebtPromiseText(row))}</span><small>${escapeHTML(promise.tarih)} · ${escapeHTML(formatCurrency(promise.left))}${promise.not ? ` · ${escapeHTML(promise.not)}` : ''}</small>` : '—'}</td>
            <td><div class="finance-row-actions">${retail ? '' : `<button type="button" class="btn btn-primary" onclick="openDebtReminder(${id})">Hatırlat</button>
                <button type="button" class="btn btn-outline" onclick="openDebtPromise(${id})">Söz verdi</button>`}
                <button type="button" class="btn btn-outline" onclick="openIslemModal(${id}, ${escapeJSStringForAttr(cari.adi)})">Ödedi</button>
                <button type="button" class="btn btn-outline" onclick="openCariDetay(${id})">Hesabı</button></div></td></tr>`;
    }).join('') || `<tr><td colspan="5" class="finance-empty"><strong>${all.length ? 'Aramanıza uyan borçlu yok.' : 'Kimsenin size borcu yok.'}</strong></td></tr>`;
}

window.filterDebts = () => renderDebts();

window.openDebts = function() {
    document.getElementById('debts-search').value = '';
    navigateTo('collections');
};

function refreshDebts() {
    renderDebts();
    renderDashboard();
}

function findDebtCari(id) {
    return getDBArray('cariler').find(cari => String(cari.id) === String(id));
}

window.openDebtPromise = function(id) {
    const row = getDebtRows().find(item => String(item.cari.id) === String(id));
    if (!row) return alert('Bu müşterinin size borcu görünmüyor.');
    const set = (field, value) => { document.getElementById(`debt-promise-${field}`).value = value; };
    set('cari', row.cari.id);
    set('date', row.promise ? toDateInputValue(parseTRDate(row.promise.tarih)) : '');
    set('amount', row.promise ? formatMoneyInput(row.promise.left) : '');
    set('note', row.promise?.not || '');
    document.getElementById('debt-promise-title').textContent = `${row.cari.adi} ne zaman ödeyecek?`;
    document.getElementById('debt-promise-balance').textContent = `Borcu ${formatCurrency(row.balance)}`;
    document.getElementById('debt-promise-clear').hidden = !row.promise;
    openModal('modal-debt-promise');
};

// Returns an explanation when the promise cannot be saved. The date is GG.AA.YYYY.
function setDebtPromise(cari, { date, amount, note }) {
    const balance = roundMoney(cari.bakiye), day = financeDay(date), now = new Date();
    if (!(balance > 0)) return `${cari.adi} hesabında bize borç görünmüyor.`;
    if (day === null) return 'Ödeyeceği günü seçin.';
    if (day < Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) return 'Ödeyeceği gün bugünden önce olamaz.';
    const tutar = amount === null ? balance : roundMoney(amount);
    if (!(tutar > 0)) return 'Tutar sıfırdan büyük olmalıdır.';
    if (tutar > balance) return `Söz verilen tutar borçtan fazla. Borcu ${formatCurrency(balance)}.`;
    cari.odemeSozu = { tarih: date, tutar, not: plainText(note).slice(0, 200), odenenBasi: getPaidTotal(getBalanceMovementsByCari().get(String(cari.id)) || []), kayit: formatTRDate() };
    addAuditLog('Güncellendi', 'Cari', cari.id, `${cari.adi} / Ödeme sözü ${date} / ${formatCurrency(tutar)}`);
    return '';
}

window.saveDebtPromise = function() {
    const value = field => document.getElementById(`debt-promise-${field}`).value, cari = findDebtCari(value('cari'));
    if (!cari) return alert('Müşteri bulunamadı.');
    const typed = plainText(value('amount'));
    const problem = setDebtPromise(cari, { date: value('date') ? toTRDateFromInput(value('date')) : '', amount: typed ? parseTRAmount(typed) : null, note: value('note') });
    if (problem) return alert(problem);
    saveDB();
    closeModal('modal-debt-promise');
    refreshDebts();
    showToast({ type: 'success', title: 'Söz kaydedildi', message: `${cari.adi} · ${cari.odemeSozu.tarih}. Günü gelince Ana Sayfa hatırlatır.` });
};

window.clearDebtPromise = function() {
    const cari = findDebtCari(document.getElementById('debt-promise-cari').value);
    if (!cari) return;
    delete cari.odemeSozu;
    addAuditLog('Güncellendi', 'Cari', cari.id, `${cari.adi} / Ödeme sözü kaldırıldı`);
    saveDB();
    closeModal('modal-debt-promise');
    refreshDebts();
};

// The account statement speaks for itself: movements, what is left and the bank details. No message is written for the user.
window.openDebtReminder = function(id) {
    const cari = findDebtCari(id);
    if (!cari) return alert('Müşteri bulunamadı.');
    printAccountStatement(cari.id, { reminder: true });
};

function markDebtReminded(id) {
    const cari = findDebtCari(id);
    if (!cari) return;
    cari.sonHatirlatma = formatTRDate();
    saveDB();
    refreshDebts();
}
