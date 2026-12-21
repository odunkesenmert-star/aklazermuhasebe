// AK LAZER ERP — Kasa / banka, ödeme planları, çek / senet.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

function addCashMovement(kasaId, movement = {}) {
    if (!kasaId) return null;
    if (!Array.isArray(db.kasaHareketleri)) db.kasaHareketleri = [];
    const kasa = getDBArray('kasaHesaplari').find(k => k.id == kasaId);
    // A passive account must keep its zero balance, including reversals of its old movements.
    if (!kasa || !isCashAccountActive(kasa)) return null;

    const tutar = roundMoney(movement.tutar);
    if (tutar <= 0) return null;
    const direction = movement.tip === 'cikis' ? 'cikis' : 'giris';
    const delta = direction === 'giris' ? tutar : -tutar;
    kasa.bakiye = roundMoney((Number(kasa.bakiye) || 0) + delta);

    const record = {
        id: createRecordId(),
        kasaId: kasa.id,
        kasaAdi: kasa.ad,
        tip: direction,
        tutar,
        aciklama: movement.aciklama || '',
        kaynak: movement.kaynak || '',
        refId: movement.refId || null,
        tarih: movement.tarih || new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    };
    db.kasaHareketleri.push(record);
    return record;
}

function reverseCashMovement(movementId, reason = 'İşlem geri alındı') {
    const original = getDBArray('kasaHareketleri').find(item => String(item.id) === String(movementId));
    if (!original) return null;
    if (original.reversedBy) {
        return getDBArray('kasaHareketleri').find(item => String(item.id) === String(original.reversedBy)) || null;
    }

    const reversal = addCashMovement(original.kasaId, {
        tip: original.tip === 'giris' ? 'cikis' : 'giris',
        tutar: original.tutar,
        aciklama: `${reason} (${original.aciklama || original.kaynak || 'Kasa hareketi'})`,
        kaynak: `${original.kaynak || 'kasa'}-ters-kayit`,
        refId: original.id
    });
    if (reversal) original.reversedBy = reversal.id;
    return reversal;
}

function getCashAccountReferences(accountId) {
    const ignoredCollections = new Set(['kasaHesaplari', 'kasaHareketleri', 'denetimKayitlari']);
    return DB_ARRAY_KEYS
        .filter(key => !ignoredCollections.has(key))
        .flatMap(key => getDBArray(key)
            .filter(item => String(item?.kasaId || '') === String(accountId))
            .map(item => ({ collection: key, id: item.id })));
}

function getCashAccountUsage(accountId) {
    return {
        movements: getDBArray('kasaHareketleri').filter(item => String(item.kasaId) === String(accountId)),
        references: getCashAccountReferences(accountId)
    };
}

function isCashAccountActive(account) {
    return account?.isPasif !== true;
}

// Explains why money cannot move on an account; empty when the account can be used.
function getCashAccountBlockReason(kasaId) {
    const account = getDBArray('kasaHesaplari').find(item => String(item.id) === String(kasaId));
    if (!account) return 'Kasa/banka hesabı bulunamadı.';
    if (!isCashAccountActive(account)) return `${account.ad || 'Hesap'} pasif. Bu hesapla işlem yapmak için önce Kasa / Banka bölümünden hesabı aktifleştirin.`;
    return '';
}

function getCashMovementBlockReason(movementId) {
    const movement = getDBArray('kasaHareketleri').find(item => String(item.id) === String(movementId));
    return movement ? getCashAccountBlockReason(movement.kasaId) : '';
}

// Cheque serial numbers are only unique within one bank: two banks can issue the same number.
function hasDuplicateCekSenetNo(value, excludeId = null, bank = '') {
    const normalized = normalizeDocumentNo(value);
    if (!normalized) return false;
    const bankKey = normalizeLookupText(bank);
    return getDBArray('cekSenetler').some(item =>
        (excludeId === null || String(item.id) !== String(excludeId)) &&
        normalizeDocumentNo(item.belgeNo) === normalized &&
        normalizeLookupText(item.banka) === bankKey
    );
}

function getFilteredCekSenetlerForReport() {
    const searchVal = normalizeLookupText(document.getElementById('ceksenet-search')?.value || '');
    const statusFilter = document.getElementById('ceksenet-status-filter')?.value || 'all';
    let rows = getDBArray('cekSenetler');

    if (searchVal) {
        rows = rows.filter(record =>
            normalizeLookupText(record.firma).includes(searchVal) ||
            normalizeLookupText(record.belgeNo).includes(searchVal) ||
            normalizeLookupText(record.banka).includes(searchVal) ||
            normalizeLookupText(record.aciklama).includes(searchVal)
        );
    }

    if (statusFilter !== 'all') {
        rows = rows.filter(record => record.durum === statusFilter);
    }

    return filterByReportDate('cheques', rows);
}

function getCashMovementDelta(movement) {
    if (!movement) return 0;
    const amount = roundMoney(Number(movement.tutar) || 0);
    return movement.tip === 'cikis' ? -amount : amount;
}

function getCekSenetDueAlerts() {
    const { start, end } = getTodayBounds();
    const sevenDaysEnd = new Date(end);
    sevenDaysEnd.setDate(sevenDaysEnd.getDate() + 7);

    const pending = getDBArray('cekSenetler')
        .filter(record => record.durum === 'beklemede')
        .map(record => ({ ...record, dueDate: parseTRDate(record.vadeTarihi || record.tarih) }))
        .filter(record => record.dueDate instanceof Date && !Number.isNaN(record.dueDate.getTime()));

    return {
        overdue: pending.filter(record => record.dueDate < start),
        today: pending.filter(record => record.dueDate >= start && record.dueDate <= end),
        week: pending.filter(record => record.dueDate > end && record.dueDate <= sevenDaysEnd)
    };
}

function getPaymentPlanDueAlerts() {
    const { start, end } = getTodayBounds();
    const sevenDaysEnd = new Date(end);
    sevenDaysEnd.setDate(sevenDaysEnd.getDate() + 7);
    const pending = getDBArray('odemePlanlari')
        .filter(plan => plan.durum === 'beklemede')
        .map(plan => ({ ...plan, dueDate: parseTRDate(plan.vadeTarihi || plan.tarih) }))
        .filter(plan => plan.dueDate instanceof Date && !Number.isNaN(plan.dueDate.getTime()));
    return {
        overdue: pending.filter(plan => plan.dueDate < start),
        today: pending.filter(plan => plan.dueDate >= start && plan.dueDate <= end),
        week: pending.filter(plan => plan.dueDate > end && plan.dueDate <= sevenDaysEnd)
    };
}

function populateKasaOptions(selectedId = '') {
    const optionMap = {
        'input-islem-kasa': 'Kasa/banka seçin...',
        'input-kasa-hareket-hesap': 'Hesap seçin...',
        'input-gider-kasa': 'Kasa/banka seçin...',
        'input-plan-kasa': 'Ödeme sırasında seçilecek',
        'input-puantaj-kasa': 'Kasa/banka seçin...',
        'input-ceksenet-kasa': 'Durum kapatılırken seçilecek',
        'input-settlement-kasa': 'Kasa/banka seçin...'
    };
    Object.entries(optionMap).forEach(([id, placeholder]) => {
        const el = document.getElementById(id);
        if (el) {
            const current = selectedId || el.value;
            // Only a record's own saved account may appear while passive; a leftover form choice may not.
            const accountOptions = getDBArray('kasaHesaplari')
                .filter(kasa => isCashAccountActive(kasa) || (selectedId && String(kasa.id) === String(selectedId)))
                .map(kasa => `<option value="${kasa.id}">${escapeHTML(kasa.ad)} (${escapeHTML(kasa.kodu || '-')}) - ${formatCurrency(kasa.bakiye || 0)}${isCashAccountActive(kasa) ? '' : ' · Pasif'}</option>`)
                .join('');
            el.innerHTML = `<option value="">${placeholder}</option>` + accountOptions;
            if (current) el.value = current;
        }
    });
}

function renderCashBank() {
    const accountBody = document.getElementById('cash-accounts-tbody');
    const movementBody = document.getElementById('cash-movements-tbody');
    if (!accountBody && !movementBody) return;

    const accounts = getDBArray('kasaHesaplari');
    const totalCash = accounts.filter(a => a.tip === 'nakit').reduce((sum, a) => sum + (Number(a.bakiye) || 0), 0);
    const totalBank = accounts.filter(a => a.tip === 'banka').reduce((sum, a) => sum + (Number(a.bakiye) || 0), 0);
    const total = totalCash + totalBank;
    const statMap = [
        ['cash-stat-total', total],
        ['cash-stat-cash', totalCash],
        ['cash-stat-bank', totalBank]
    ];
    statMap.forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = formatCurrency(value);
    });

    if (accountBody) {
        const orderedAccounts = [...accounts].sort((a, b) => Number(a.isPasif === true) - Number(b.isPasif === true));
        accountBody.innerHTML = orderedAccounts.map(account => {
            const usage = getCashAccountUsage(account.id);
            const canDelete = (Number(account.bakiye) || 0) === 0 && usage.movements.length === 0 && usage.references.length === 0;
            return `
            <tr class="cash-account-row ${isCashAccountActive(account) ? '' : 'is-passive'}">
                <td><span class="badge">${escapeHTML(account.kodu || '-')}</span></td>
                <td><strong>${escapeHTML(account.ad || '-')}</strong></td>
                <td><span class="badge ${account.tip === 'banka' ? 'primary' : 'success'}">${account.tip === 'banka' ? 'Banka' : 'Nakit'}</span></td>
                <td style="text-align:right; font-weight:700; color:${(Number(account.bakiye) || 0) < 0 ? 'var(--alert)' : 'var(--success)'};">${formatCurrency(account.bakiye || 0)}</td>
                <td><span class="badge ${isCashAccountActive(account) ? 'success' : 'neutral'}">${isCashAccountActive(account) ? 'Aktif' : 'Pasif'}</span></td>
                <td style="text-align:right;"><div class="table-actions account-row-actions">
                    <button class="btn btn-outline table-action-button" onclick="openKasaHesapModal('${account.id}')" aria-label="${escapeHTML(account.ad || 'Hesap')} hesabını düzenle" title="Düzenle"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzenle</button>
                    <button class="btn btn-outline table-action-button" onclick="toggleKasaHesapStatus('${account.id}')" aria-label="${escapeHTML(account.ad || 'Hesap')} hesabını ${isCashAccountActive(account) ? 'pasife al' : 'aktifleştir'}" title="${isCashAccountActive(account) ? 'Pasife Al' : 'Aktifleştir'}"><i class="fa-solid ${isCashAccountActive(account) ? 'fa-box-archive' : 'fa-rotate-left'}" aria-hidden="true"></i> ${isCashAccountActive(account) ? 'Pasife Al' : 'Aktifleştir'}</button>
                    ${canDelete ? `<button class="btn btn-danger table-action-button" onclick="deleteKasaHesap('${account.id}')" aria-label="${escapeHTML(account.ad || 'Hesap')} hesabını sil" title="Sil"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>` : ''}
                </div></td>
            </tr>
        `}).join('') || renderTableEmptyState(6, 'Kasa veya banka hesabı yok.', 'İlk hesabı ekleyerek finans hareketlerini takip etmeye başlayın.', 'fa-building-columns');
    }

    if (movementBody) {
        const search = normalizeLookupText(document.getElementById('cash-movements-search')?.value || '');
        let movements = [...getDBArray('kasaHareketleri')].reverse();
        if (search) {
            movements = movements.filter(item => [item.kasaAdi, item.aciklama, item.kaynak, item.tarih, item.tip]
                .some(value => normalizeLookupText(value).includes(search)));
        }
        window.pageCashMovements = window.pageCashMovements || 1;
        const itemsPerPage = getListPageSize('cash-movements');
        const totalPages = Math.ceil(movements.length / itemsPerPage) || 1;
        window.pageCashMovements = Math.min(Math.max(window.pageCashMovements, 1), totalPages);
        const startIndex = (window.pageCashMovements - 1) * itemsPerPage;
        const paginatedMovements = movements.slice(startIndex, startIndex + itemsPerPage);
        const pageInfo = document.getElementById('cash-movements-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageCashMovements, totalPages, movements.length, itemsPerPage);
        const previousButton = document.getElementById('btn-cash-movements-prev');
        const nextButton = document.getElementById('btn-cash-movements-next');
        if (previousButton) previousButton.disabled = window.pageCashMovements <= 1;
        if (nextButton) nextButton.disabled = window.pageCashMovements >= totalPages;
        movementBody.innerHTML = paginatedMovements.map(record => {
            const isReversal = String(record.kaynak || '').endsWith('-ters-kayit');
            const canUndo = record.kaynak === 'manuel' && !record.reversedBy && !isReversal;
            const statusLabel = record.reversedBy ? 'Geri Alındı' : (isReversal ? 'Ters Kayıt' : (record.kaynak === 'manuel' ? 'Manuel' : 'Bağlı Kayıt'));
            const statusClass = record.reversedBy ? 'neutral' : (isReversal ? 'warning' : (record.kaynak === 'manuel' ? 'info' : 'success'));
            return `
            <tr>
                <td>${escapeHTML(record.tarih || '-')}</td>
                <td>${escapeHTML(record.kasaAdi || '-')}</td>
                <td><span class="badge ${record.tip === 'giris' ? 'success' : 'alert'}">${record.tip === 'giris' ? 'Giriş' : 'Çıkış'}</span></td>
                <td>${escapeHTML(record.aciklama || record.kaynak || '-')}</td>
                <td style="text-align:right; font-weight:700; color:${record.tip === 'giris' ? 'var(--success)' : 'var(--alert)'};">${record.tip === 'giris' ? '+' : '-'}${formatCurrency(record.tutar || 0)}</td>
                <td><span class="badge ${statusClass}">${statusLabel}</span></td>
                <td style="text-align:right;"><div class="table-actions">
                    ${canUndo ? `<button class="btn btn-outline table-action-button cash-undo-button" onclick="undoManualCashMovement('${record.id}')" aria-label="Manuel kasa hareketini geri al" title="Geri Al"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Geri Al</button>` : '<span class="cash-movement-locked" title="Bağlı kayıt kendi modülünden düzeltilir"><i class="fa-solid fa-lock" aria-hidden="true"></i></span>'}
                </div></td>
            </tr>
        `}).join('') || renderTableEmptyState(7, 'Henüz kasa hareketi yok.', 'Tahsilat ve ödeme hareketleri burada görünecek.', 'fa-money-bill-transfer');
    }
    populateKasaOptions();
}

let pendingSettlementAction = null;

function ensureSettlementModal() {
    if (document.getElementById('modal-settlement')) return;
    const modal = document.createElement('div');
    modal.id = 'modal-settlement';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
        <div class="modal-content glass-panel" style="max-width:520px;">
            <div class="flex-between mb-4">
                <h3 id="settlement-title">Ödeme / Tahsilat</h3>
                <button class="btn-close" onclick="closeSettlementModal()"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <p id="settlement-message" class="muted-copy" style="margin-bottom:18px;"></p>
            <div class="form-group">
                <label>Kasa / Banka *</label>
                <select id="input-settlement-kasa" class="form-control"></select>
            </div>
            <button class="btn btn-primary w-100 mt-4" onclick="confirmSettlement()">İşlemi Tamamla</button>
        </div>`;
    document.body.appendChild(modal);
}

function openSettlementModal({ title, message, defaultKasaId = '', onConfirm }) {
    ensureSettlementModal();
    pendingSettlementAction = typeof onConfirm === 'function' ? onConfirm : null;
    document.getElementById('settlement-title').textContent = title || 'Ödeme / Tahsilat';
    document.getElementById('settlement-message').textContent = message || 'İşlemin yansıtılacağı hesabı seçin.';
    populateKasaOptions(defaultKasaId);
    const select = document.getElementById('input-settlement-kasa');
    if (select && defaultKasaId) select.value = String(defaultKasaId);
    openModal('modal-settlement');
}

window.closeSettlementModal = function() {
    pendingSettlementAction = null;
    closeModal('modal-settlement');
};

window.confirmSettlement = function() {
    const kasaId = document.getElementById('input-settlement-kasa')?.value || '';
    if (!kasaId) return alert('Kasa/banka hesabı seçin.');
    const account = getDBArray('kasaHesaplari').find(item => String(item.id) === String(kasaId));
    if (!isCashAccountActive(account)) return alert('Pasif hesapla yeni tahsilat veya ödeme yapılamaz. Aktif bir hesap seçin.');
    const action = pendingSettlementAction;
    if (!action) return closeSettlementModal();
    pendingSettlementAction = null;
    action(kasaId);
    closeModal('modal-settlement');
};

function renderPaymentPlans() {
    const tbody = document.getElementById('payment-plans-tbody');
    if (!tbody) return;
    const search = normalizeLookupText(document.getElementById('payment-plans-search')?.value || '');
    let records = [...getDBArray('odemePlanlari')].sort((a, b) => parseTRDate(a.vadeTarihi) - parseTRDate(b.vadeTarihi));
    if (search) {
        records = records.filter(item => [item.firma, item.planNo, item.aciklama, item.vadeTarihi, item.durum, item.tip]
            .some(value => normalizeLookupText(value).includes(search)));
    }
    window.pagePaymentPlans = window.pagePaymentPlans || 1;
    const itemsPerPage = getListPageSize('payment-plans');
    const totalPages = Math.ceil(records.length / itemsPerPage) || 1;
    window.pagePaymentPlans = Math.min(Math.max(window.pagePaymentPlans, 1), totalPages);
    const startIndex = (window.pagePaymentPlans - 1) * itemsPerPage;
    const paginatedRecords = records.slice(startIndex, startIndex + itemsPerPage);
    const pageInfo = document.getElementById('payment-plans-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pagePaymentPlans, totalPages, records.length, itemsPerPage);
    const previousButton = document.getElementById('btn-payment-plans-prev');
    const nextButton = document.getElementById('btn-payment-plans-next');
    if (previousButton) previousButton.disabled = window.pagePaymentPlans <= 1;
    if (nextButton) nextButton.disabled = window.pagePaymentPlans >= totalPages;
    tbody.innerHTML = paginatedRecords.map(plan => {
        const due = parseTRDate(plan.vadeTarihi);
        const isOverdue = plan.durum === 'beklemede' && due < getTodayBounds().start;
        return `
            <tr>
                <td>${escapeHTML(plan.vadeTarihi || '-')}</td>
                <td><strong>${escapeHTML(plan.firma || '-')}</strong><br><span class="dashboard-muted-text">${escapeHTML(plan.planNo || '-')}</span></td>
                <td><span class="badge ${plan.tip === 'tahsilat' ? 'success' : 'alert'}">${plan.tip === 'tahsilat' ? 'Tahsilat' : 'Ödeme'}</span></td>
                <td>${escapeHTML(plan.aciklama || '-')}</td>
                <td style="text-align:right; font-weight:700;">${formatCurrency(plan.tutar || 0)}</td>
                <td><span class="badge ${plan.durum === 'odendi' ? 'success' : (isOverdue ? 'alert' : 'warning')}">${plan.durum === 'odendi' ? 'Ödendi' : (isOverdue ? 'Gecikti' : 'Bekliyor')}</span></td>
                <td style="text-align:right;"><div class="table-actions">
                    ${plan.durum === 'beklemede' ? `<button class="btn btn-outline table-action-button" onclick="openPaymentPlanModal('', '${plan.id}')"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzenle</button><button class="btn btn-outline table-action-button" onclick="openPaymentPlanSettlement('${plan.id}')"><i class="fa-solid fa-check" aria-hidden="true"></i> Ödendi İşle</button>` : `<button class="btn btn-outline table-action-button" onclick="undoPaymentPlanSettlement('${plan.id}')"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Ödemeyi Geri Al</button>`}
                    <button class="btn btn-danger table-action-button" onclick="deletePaymentPlan('${plan.id}')"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
                </div></td>
            </tr>
        `;
    }).join('') || renderTableEmptyState(7, 'Vade planı bulunamadı.', 'Yaklaşan tahsilat ve ödemeler için bir vade kaydı ekleyin.', 'fa-calendar-day');
}

function ensurePaymentPlanModal() {
    if (document.getElementById('modal-payment-plan')) return;
    const modal = document.createElement('div');
    modal.id = 'modal-payment-plan';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content glass-panel" style="max-width:560px;">
            <input type="hidden" id="input-plan-id">
            <div class="flex-between mb-4">
                <h3 id="modal-plan-title">Vade Planı Ekle</h3>
                <button class="btn-close" onclick="closeModal('modal-payment-plan')"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="form-group"><label>Cari</label><select id="input-plan-cari" class="form-control"></select></div>
            <div class="form-row">
                <div class="form-group"><label>Tip</label><select id="input-plan-tip" class="form-control"><option value="tahsilat">Müşteriden Tahsilat</option><option value="odeme">Firmaya Ödeme</option></select></div>
                <div class="form-group"><label>Vade Tarihi</label><input id="input-plan-vade" type="date" class="form-control account-date-input"></div>
            </div>
            <div class="form-group"><label>Açıklama</label><input id="input-plan-aciklama" class="form-control" placeholder="Örn: Kalan ödeme sözü"></div>
            <div class="form-group"><label>Tutar</label><input id="input-plan-tutar" type="number" class="form-control" placeholder="0"></div>
            <div class="form-group"><label>Tercih Edilen Kasa / Banka</label><select id="input-plan-kasa" class="form-control"></select></div>
            <button id="btn-plan-save" class="btn btn-primary w-100 mt-4" onclick="savePaymentPlan()">Kaydet</button>
        </div>`;
    document.body.appendChild(modal);
}

window.openPaymentPlanModal = function(cariId = '', planId = '') {
    ensurePaymentPlanModal();
    const plan = planId ? getDBArray('odemePlanlari').find(item => String(item.id) === String(planId)) : null;
    if (plan && plan.durum !== 'beklemede') {
        return showToast({ type: 'warning', title: 'Ödenmiş plan doğrudan düzenlenemez', message: 'Önce “Ödemeyi Geri Al” ile planı beklemeye alın.' });
    }
    const select = document.getElementById('input-plan-cari');
    const selectedCariId = plan?.cariId || cariId;
    select.innerHTML = '<option value="">Cari seçin...</option>' + getDBArray('cariler')
        .filter(c => !c.isPasif || String(c.id) === String(selectedCariId))
        .map(c => `<option value="${c.id}">${escapeHTML(c.adi)} (${escapeHTML(c.kodu || '-')})</option>`).join('');
    document.getElementById('input-plan-id').value = plan?.id || '';
    if (selectedCariId) select.value = selectedCariId;
    document.getElementById('input-plan-tip').value = plan?.tip || 'tahsilat';
    document.getElementById('input-plan-vade').value = plan ? toDateInputValue(parseTRDate(plan.vadeTarihi)) : toDateInputValue(new Date());
    document.getElementById('input-plan-aciklama').value = plan?.aciklama || '';
    document.getElementById('input-plan-tutar').value = plan?.tutar || '';
    document.getElementById('modal-plan-title').textContent = plan ? 'Vade Planını Düzenle' : 'Vade Planı Ekle';
    document.getElementById('btn-plan-save').textContent = plan ? 'Değişiklikleri Kaydet' : 'Planı Kaydet';
    populateKasaOptions(plan?.kasaId || '');
    if (plan?.kasaId) document.getElementById('input-plan-kasa').value = plan.kasaId;
    refreshDateInputDisplay();
    openModal('modal-payment-plan');
};

window.savePaymentPlan = function() {
    const unlock = beginModalSubmit('modal-payment-plan');
    if (!unlock) return;
    try {
    const id = document.getElementById('input-plan-id')?.value || '';
    const existing = id ? getDBArray('odemePlanlari').find(item => String(item.id) === String(id)) : null;
    const cariId = document.getElementById('input-plan-cari')?.value || '';
    const cari = findCariByReference(cariId);
    const tip = document.getElementById('input-plan-tip')?.value || 'tahsilat';
    const vade = toTRDateFromInput(document.getElementById('input-plan-vade')?.value || '');
    const aciklama = plainText(document.getElementById('input-plan-aciklama')?.value || '');
    const tutar = roundMoney(parseFloat(document.getElementById('input-plan-tutar')?.value || '0') || 0);
    const kasaId = document.getElementById('input-plan-kasa')?.value || '';
    if (!validateModalFields('modal-payment-plan', [
        { id: 'input-plan-cari', test: value => !!findCariByReference(value), message: 'Vade planı için cari seçin.' },
        { id: 'input-plan-vade', test: value => !!value, message: 'Vade tarihini seçin.' },
        { id: 'input-plan-tutar', test: value => Number(value) > 0, message: 'Sıfırdan büyük geçerli bir tutar girin.' }
    ])) return;
    if (!cari) return;
    if (existing && existing.durum !== 'beklemede') return alert('Ödenmiş plan doğrudan düzenlenemez. Önce ödemeyi geri alın.');
    const plan = existing || {
        id: createRecordId(),
        planNo: generateSerialNo('odemePlani'),
        durum: 'beklemede',
        tarih: formatTRDate()
    };
    Object.assign(plan, {
        cariId: cari.id,
        firma: cari.adi,
        tip,
        vadeTarihi: vade,
        aciklama,
        tutar,
        kasaId: kasaId || null
    });
    if (!existing) db.odemePlanlari.push(plan);
    addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Vade Planı', plan.id, `${plan.planNo} / ${plan.firma} / ${formatCurrency(plan.tutar)}`);
    saveDB();
    closeModal('modal-payment-plan');
    renderPaymentPlans();
    showToast({ type: 'success', title: existing ? 'Vade planı güncellendi' : 'Vade planı oluşturuldu', message: `${plan.planNo} / ${plan.firma}` });
    } finally {
        unlock();
    }
};

window.openPaymentPlanSettlement = function(id) {
    const plan = getDBArray('odemePlanlari').find(p => String(p.id) === String(id));
    if (!plan || plan.durum !== 'beklemede') return;
    openSettlementModal({
        title: plan.tip === 'tahsilat' ? 'Vade Tahsilatı' : 'Vade Ödemesi',
        message: `${plan.firma} / ${formatCurrency(plan.tutar)}. İşlemin yansıtılacağı hesabı seçin.`,
        defaultKasaId: plan.kasaId || '',
        onConfirm: kasaId => markPaymentPlanPaid(id, kasaId)
    });
};

window.markPaymentPlanPaid = function(id, kasaId = '') {
    const plan = getDBArray('odemePlanlari').find(p => String(p.id) === String(id));
    if (!plan || plan.durum !== 'beklemede') return;
    const cari = findCariByReference(plan.cariId, plan.firma);
    if (!cari) return alert('Cari bulunamadı, vade kapatılamadı.');
    const kasa = getDBArray('kasaHesaplari').find(item => item.id == kasaId);
    if (!kasa) return alert('Kasa/banka hesabı seçilmeden vade kapatılamaz.');
    if (!isCashAccountActive(kasa)) return alert('Pasif hesapla vade kapatılamaz. Aktif bir hesap seçin.');
    const delta = plan.tip === 'tahsilat' ? -plan.tutar : plan.tutar;
    const hareket = addCariMovement(cari, {
        tip: plan.tip === 'tahsilat' ? `Vade Tahsilatı (${plan.planNo})` : `Vade Ödemesi (${plan.planNo})`,
        aciklama: plan.aciklama || 'Vade planı kapatıldı',
        tutar: plan.tutar,
        bakiyeDegisimi: delta,
        isSuccess: true,
        isGelir: plan.tip === 'tahsilat'
    });
    const cashMovement = addCashMovement(kasa.id, {
        tip: plan.tip === 'tahsilat' ? 'giris' : 'cikis',
        tutar: plan.tutar,
        aciklama: `${plan.firma} - ${plan.planNo}`,
        kaynak: 'vade-plani',
        refId: plan.id
    });
    plan.durum = 'odendi';
    plan.kapanisTarihi = formatTRDateTime();
    plan.cariIslemId = hareket?.id || null;
    plan.kasaId = kasa.id;
    plan.kasaHareketId = cashMovement?.id || null;
    addAuditLog('Kapatıldı', 'Vade Planı', plan.id, `${plan.planNo} / ${plan.firma} / ${formatCurrency(plan.tutar)}`);
    saveDB();
    renderPaymentPlans();
    showImpactSummary(plan.tip === 'tahsilat' ? 'Vade tahsil edildi' : 'Vade ödemesi yapıldı', [
        { label: 'Cari', value: delta },
        { label: 'Kasa', value: plan.tip === 'tahsilat' ? plan.tutar : -plan.tutar }
    ], { message: `${plan.planNo} / ${plan.firma}` });
};

window.undoPaymentPlanSettlement = function(id) {
    const plan = getDBArray('odemePlanlari').find(item => String(item.id) === String(id));
    if (!plan) return alert('Vade planı bulunamadı.');
    if (plan.durum !== 'odendi') return alert('Yalnızca kapatılmış bir vade planı geri alınabilir.');
    const cari = findCariByReference(plan.cariId, plan.firma);
    if (!cari) return alert('Cari bulunamadığı için ödeme geri alınamadı.');
    confirmAction(`${plan.planNo} numaralı ${formatCurrency(plan.tutar)} tutarlı ödeme/tahsilat geri alınsın mı?\n\nCari ve kasa etkileri ters kayıtla düzeltilecek; plan yeniden beklemeye alınacak.`, () => {
        if (!getDBArray('odemePlanlari').includes(plan) || plan.durum !== 'odendi' || findCariByReference(plan.cariId, plan.firma) !== cari) {
            return alert('Vade planı değişti veya daha önce geri alındı. Listeyi yenileyin.');
        }
        const originalDelta = plan.tip === 'tahsilat' ? -plan.tutar : plan.tutar;
        const originalCariMovement = getDBArray('islemler').find(item => String(item.id) === String(plan.cariIslemId));
        const originalCash = getDBArray('kasaHareketleri').find(item => String(item.id) === String(plan.kasaHareketId));
        if ((plan.cariIslemId && (!originalCariMovement || originalCariMovement.reversedBy)) ||
            (plan.kasaHareketId && (!originalCash || originalCash.reversedBy))) return alert('Bağlı ödeme hareketi eksik veya daha önce geri alınmış. Plan değiştirilmedi.');
        const undoBlock = plan.kasaHareketId ? getCashMovementBlockReason(plan.kasaHareketId) : '';
        if (undoBlock) return alert(undoBlock);
        const cashReversal = plan.kasaHareketId ? reverseCashMovement(plan.kasaHareketId, `Vade ödemesi geri alındı: ${plan.planNo}`) : null;
        if (plan.kasaHareketId && !cashReversal) return alert('Kasa/banka ters kaydı oluşturulamadı.');
        const cariReversal = addCariMovement(cari, {
            tip: `Vade Ödemesi Geri Alındı (${plan.planNo})`,
            aciklama: 'Vade planı yeniden beklemeye alındı.',
            tutar: plan.tutar,
            bakiyeDegisimi: -originalDelta,
            isSuccess: false,
            isGelir: false,
            reversalOf: originalCariMovement?.id || null
        });
        if (originalCariMovement && cariReversal) originalCariMovement.reversedBy = cariReversal.id;
        if (cariReversal && cashReversal) cariReversal.kasaHareketId = cashReversal.id;
        plan.sonGeriAlmaTarihi = formatTRDateTime();
        plan.durum = 'beklemede';
        plan.kapanisTarihi = null;
        plan.cariIslemId = null;
        plan.kasaHareketId = null;
        addAuditLog('Geri Alındı', 'Vade Planı Ödemesi', plan.id, `${plan.planNo} / ${plan.firma} / ${formatCurrency(plan.tutar)}`);
        saveDB();
        renderPaymentPlans();
        showImpactSummary('Vade ödemesi geri alındı', [
            { label: 'Cari', value: -originalDelta },
            { label: 'Kasa', value: plan.tip === 'tahsilat' ? -plan.tutar : plan.tutar }
        ], { message: 'Plan yeniden beklemede; artık düzenlenebilir.' });
    }, { title: 'Vade Ödemesini Geri Al', confirmLabel: 'Ters Kayıt Oluştur' });
};

window.deletePaymentPlan = function(id) {
    const plan = getDBArray('odemePlanlari').find(p => String(p.id) === String(id));
    if (!plan) return alert('Vade planı bulunamadı.');
    confirmAction('Bu vade planı silinsin mi? Ödenmiş bir plansa cari ve kasa etkileri ters kayıtla düzeltilecek.', () => {
        if (!getDBArray('odemePlanlari').includes(plan)) return alert('Bu vade planı daha önce kaldırıldı.');
        const originalDelta = plan.tip === 'tahsilat' ? -plan.tutar : plan.tutar;
        if (plan.durum === 'odendi') {
            const cari = findCariByReference(plan.cariId, plan.firma);
            if (!cari) return alert('Cari bulunamadığı için ödenmiş vade planı silinemedi.');
            const originalCariMovement = getDBArray('islemler').find(item => String(item.id) === String(plan.cariIslemId));
            const originalCash = getDBArray('kasaHareketleri').find(item => String(item.id) === String(plan.kasaHareketId));
            if ((plan.cariIslemId && (!originalCariMovement || originalCariMovement.reversedBy)) ||
                (plan.kasaHareketId && (!originalCash || originalCash.reversedBy))) return alert('Bağlı ödeme hareketi eksik veya daha önce geri alınmış. Plan silinmedi.');
            const deleteBlock = plan.kasaHareketId ? getCashMovementBlockReason(plan.kasaHareketId) : '';
            if (deleteBlock) return alert(deleteBlock);
            const cashReversal = plan.kasaHareketId ? reverseCashMovement(plan.kasaHareketId, `Vade planı silindi: ${plan.planNo}`) : null;
            if (plan.kasaHareketId && !cashReversal) return alert('Kasa/banka hareketi geri alınamadığı için plan silinmedi.');
            const cariReversal = addCariMovement(cari, {
                tip: `Vade Planı Silindi (${plan.planNo})`,
                aciklama: 'Ödenmiş vade planı silindi; cari etkisi ters kayıtla geri alındı.',
                tutar: plan.tutar,
                bakiyeDegisimi: -originalDelta,
                isSuccess: false,
                isGelir: false,
                reversalOf: originalCariMovement?.id || null
            });
            if (originalCariMovement && cariReversal) originalCariMovement.reversedBy = cariReversal.id;
            if (cariReversal && cashReversal) cariReversal.kasaHareketId = cashReversal.id;
        }
        addAuditLog('Silindi', 'Vade Planı', plan.id, `${plan.planNo} / ${plan.firma} / ${plan.durum}`);
        db.odemePlanlari = getDBArray('odemePlanlari').filter(p => String(p.id) !== String(id));
        saveDB();
        renderPaymentPlans();
        const impacts = plan.durum === 'odendi'
            ? [
                { label: 'Cari', value: -originalDelta },
                { label: 'Kasa', value: plan.tip === 'tahsilat' ? -plan.tutar : plan.tutar }
            ]
            : [];
        showImpactSummary('Vade planı silindi', impacts, { message: plan.durum === 'odendi' ? 'Ödenmiş planın etkileri ters kayıtla düzeltildi.' : 'Bekleyen vade planı kaldırıldı.' });
    }, { title: 'Vade Planını Sil', confirmLabel: 'Planı Sil' });
};

function ensureKasaModals() {
    if (!document.getElementById('modal-kasa-hesap')) {
        const modal = document.createElement('div');
        modal.id = 'modal-kasa-hesap';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content glass-panel" style="max-width:520px;">
                <input type="hidden" id="input-kasa-id">
                <div class="flex-between mb-4">
                    <h3 id="modal-kasa-hesap-title">Kasa / Banka Hesabı Ekle</h3>
                    <button class="btn-close" onclick="closeModal('modal-kasa-hesap')"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="form-group"><label>Hesap Adı</label><input id="input-kasa-ad" class="form-control" placeholder="Örn: İş Bankası"></div>
                <div class="form-group"><label>Tip</label><select id="input-kasa-tip" class="form-control"><option value="nakit">Nakit Kasa</option><option value="banka">Banka</option></select></div>
                <div id="kasa-opening-balance-group" class="form-group"><label>Açılış Bakiyesi</label><input id="input-kasa-bakiye" type="number" class="form-control" placeholder="0"><small class="field-help">Açılış bakiyesi ayrı bir hareket olarak kaydedilir; kayıt geçmişi korunur.</small></div>
                <button id="btn-kasa-hesap-save" class="btn btn-primary w-100 mt-4" onclick="saveKasaHesap()">Kaydet</button>
            </div>`;
        document.body.appendChild(modal);
    }
    if (!document.getElementById('modal-kasa-hareket')) {
        const modal = document.createElement('div');
        modal.id = 'modal-kasa-hareket';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content glass-panel" style="max-width:520px;">
                <div class="flex-between mb-4">
                    <h3>Kasa / Banka Hareketi</h3>
                    <button class="btn-close" onclick="closeModal('modal-kasa-hareket')"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="form-group"><label>Hesap</label><select id="input-kasa-hareket-hesap" class="form-control"></select></div>
                <div class="form-group"><label>Tip</label><select id="input-kasa-hareket-tip" class="form-control"><option value="giris">Giriş</option><option value="cikis">Çıkış</option></select></div>
                <div class="form-group"><label>İşlem Tarihi</label><input id="input-kasa-hareket-tarih" type="date" class="form-control account-date-input"></div>
                <div class="form-group"><label>Açıklama</label><input id="input-kasa-hareket-aciklama" class="form-control" placeholder="Örn: Elden tahsilat"></div>
                <div class="form-group"><label>Tutar</label><input id="input-kasa-hareket-tutar" type="number" class="form-control" placeholder="0"></div>
                <div class="modal-impact-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span>Yanlış girilen manuel hareketler silinmez; hareket listesinden ters kayıtla geri alınır.</span></div>
                <button class="btn btn-primary w-100 mt-4" onclick="saveKasaHareket()">Kaydet</button>
            </div>`;
        document.body.appendChild(modal);
    }
}

window.openKasaHesapModal = function(id = '') {
    ensureKasaModals();
    const account = id ? getDBArray('kasaHesaplari').find(item => String(item.id) === String(id)) : null;
    document.getElementById('input-kasa-id').value = account?.id || '';
    document.getElementById('input-kasa-ad').value = account?.ad || '';
    document.getElementById('input-kasa-tip').value = account?.tip || 'nakit';
    document.getElementById('input-kasa-bakiye').value = '';
    document.getElementById('modal-kasa-hesap-title').textContent = account ? 'Kasa / Banka Hesabını Düzenle' : 'Kasa / Banka Hesabı Ekle';
    document.getElementById('btn-kasa-hesap-save').textContent = account ? 'Değişiklikleri Kaydet' : 'Hesabı Kaydet';
    document.getElementById('kasa-opening-balance-group').hidden = !!account;
    openModal('modal-kasa-hesap');
};

window.saveKasaHesap = function() {
    const unlock = beginModalSubmit('modal-kasa-hesap');
    if (!unlock) return;
    try {
    const id = document.getElementById('input-kasa-id')?.value || '';
    const existing = id ? getDBArray('kasaHesaplari').find(item => String(item.id) === String(id)) : null;
    const ad = plainText(document.getElementById('input-kasa-ad')?.value || '');
    const tip = document.getElementById('input-kasa-tip')?.value || 'nakit';
    const rawBakiye = parseFloat(document.getElementById('input-kasa-bakiye')?.value || '0');
    const bakiye = roundMoney(rawBakiye || 0);
    if (!validateModalFields('modal-kasa-hesap', [
        { id: 'input-kasa-ad', test: value => !!plainText(value), message: 'Hesap adı zorunludur.' },
        { id: 'input-kasa-bakiye', test: () => !!existing || Number.isFinite(rawBakiye), message: 'Geçerli bir açılış bakiyesi girin.' }
    ])) return;

    if (existing) {
        const oldName = existing.ad;
        existing.ad = ad;
        existing.tip = tip;
        existing.guncellemeTarihi = formatTRDateTime();
        getDBArray('kasaHareketleri')
            .filter(item => String(item.kasaId) === String(existing.id))
            .forEach(item => { item.kasaAdi = ad; });
        addAuditLog('Güncellendi', 'Kasa / Banka Hesabı', existing.id, `${oldName} -> ${ad}`);
        saveDB();
        closeModal('modal-kasa-hesap');
        renderCashBank();
        showToast({ type: 'success', title: 'Hesap güncellendi', message: `${ad} bilgileri kaydedildi.` });
        return;
    }

    const account = { id: createRecordId(), kodu: generateSerialNo('kasa'), ad, tip, bakiye, ledgerOpeningBalance: 0, isPasif: false, tarih: formatTRDate() };
    db.kasaHesaplari.push(account);
    if (bakiye !== 0) {
        db.kasaHareketleri.push({ id: createRecordId(), kasaId: account.id, kasaAdi: account.ad, tip: bakiye >= 0 ? 'giris' : 'cikis', tutar: Math.abs(bakiye), aciklama: 'Açılış bakiyesi', kaynak: 'kasa-acilis', tarih: formatTRDateTime() });
    }
    addAuditLog('Oluşturuldu', 'Kasa / Banka Hesabı', account.id, `${account.kodu} / ${account.ad} / ${formatCurrency(account.bakiye)}`);
    saveDB();
    closeModal('modal-kasa-hesap');
    renderCashBank();
    showImpactSummary('Kasa / banka hesabı oluşturuldu', bakiye === 0 ? [] : [{ label: 'Kasa', value: bakiye }], { message: `${account.kodu} / ${account.ad}` });
    } finally {
        unlock();
    }
};

window.toggleKasaHesapStatus = function(id) {
    const account = getDBArray('kasaHesaplari').find(item => String(item.id) === String(id));
    if (!account) return alert('Kasa/banka hesabı bulunamadı.');
    if (!isCashAccountActive(account)) {
        account.isPasif = false;
        account.aktiflestirmeTarihi = formatTRDateTime();
        addAuditLog('Aktifleştirildi', 'Kasa / Banka Hesabı', account.id, `${account.kodu} / ${account.ad}`);
        saveDB();
        renderCashBank();
        return showToast({ type: 'success', title: 'Hesap aktifleştirildi', message: `${account.ad} yeniden seçim listelerinde kullanılabilir.` });
    }
    if (roundMoney(account.bakiye || 0) !== 0) {
        return showToast({ type: 'warning', title: 'Hesap pasife alınamadı', message: `Önce ${formatCurrency(account.bakiye || 0)} bakiyeyi kapatın veya hatalı hareketi geri alın.` });
    }
    const activeCount = getDBArray('kasaHesaplari').filter(isCashAccountActive).length;
    if (activeCount <= 1) return alert('En az bir aktif kasa/banka hesabı kalmalıdır.');
    confirmAction(`${account.ad} pasife alınsın mı?\n\nGeçmiş hareketler korunacak; hesap yeni işlemlerde seçilemeyecek.`, () => {
        account.isPasif = true;
        account.pasifTarihi = formatTRDateTime();
        addAuditLog('Pasife Alındı', 'Kasa / Banka Hesabı', account.id, `${account.kodu} / ${account.ad}`);
        saveDB();
        renderCashBank();
        showToast({ type: 'success', title: 'Hesap pasife alındı', message: 'Geçmiş hareketler ve denetim izi korundu.' });
    }, { title: 'Hesabı Pasife Al', confirmLabel: 'Pasife Al' });
};

window.deleteKasaHesap = function(id) {
    const account = getDBArray('kasaHesaplari').find(item => String(item.id) === String(id));
    if (!account) return alert('Kasa/banka hesabı bulunamadı.');
    const usage = getCashAccountUsage(account.id);
    if (roundMoney(account.bakiye || 0) !== 0 || usage.movements.length || usage.references.length) {
        return showToast({ type: 'warning', title: 'Hesap silinemez', message: 'Bakiyesi veya işlem geçmişi olan hesaplar silinmez; bakiye kapatıldıktan sonra pasife alınır.' });
    }
    if (isCashAccountActive(account) && getDBArray('kasaHesaplari').filter(isCashAccountActive).length <= 1) {
        return alert('En az bir aktif kasa/banka hesabı kalmalıdır.');
    }
    confirmAction(`${account.ad} kalıcı olarak silinsin mi?\n\nBu hesap hiç kullanılmadığı için kayıt geçmişi etkilenmeyecek.`, () => {
        db.kasaHesaplari = getDBArray('kasaHesaplari').filter(item => String(item.id) !== String(account.id));
        addAuditLog('Silindi', 'Kasa / Banka Hesabı', account.id, `${account.kodu} / ${account.ad}`);
        saveDB();
        renderCashBank();
        showToast({ type: 'success', title: 'Kullanılmayan hesap silindi', message: `${account.ad} kaldırıldı.` });
    }, { title: 'Kullanılmayan Hesabı Sil', confirmLabel: 'Hesabı Sil' });
};

window.openKasaHareketModal = function() {
    ensureKasaModals();
    populateKasaOptions();
    const firstActiveAccount = getDBArray('kasaHesaplari').find(isCashAccountActive);
    document.getElementById('input-kasa-hareket-hesap').value = firstActiveAccount?.id || '';
    document.getElementById('input-kasa-hareket-tip').value = 'giris';
    document.getElementById('input-kasa-hareket-tarih').value = toDateInputValue(new Date());
    document.getElementById('input-kasa-hareket-aciklama').value = '';
    document.getElementById('input-kasa-hareket-tutar').value = '';
    refreshDateInputDisplay();
    openModal('modal-kasa-hareket');
};

window.saveKasaHareket = function() {
    const unlock = beginModalSubmit('modal-kasa-hareket');
    if (!unlock) return;
    try {
    const kasaId = document.getElementById('input-kasa-hareket-hesap')?.value || '';
    const tip = document.getElementById('input-kasa-hareket-tip')?.value || 'giris';
    const tarihValue = document.getElementById('input-kasa-hareket-tarih')?.value || '';
    const aciklama = plainText(document.getElementById('input-kasa-hareket-aciklama')?.value || '');
    const tutar = parseFloat(document.getElementById('input-kasa-hareket-tutar')?.value || '0');
    if (!kasaId) return alert('Kasa/banka hesabı seçin.');
    if (!tarihValue) return alert('İşlem tarihini seçin.');
    if (!Number.isFinite(tutar) || tutar <= 0) return alert('Geçerli tutar girin.');
    const account = getDBArray('kasaHesaplari').find(item => String(item.id) === String(kasaId));
    if (!account || !isCashAccountActive(account)) return alert('Aktif bir kasa/banka hesabı seçin.');
    const movement = addCashMovement(kasaId, { tip, tutar, aciklama, kaynak: 'manuel', tarih: toTRDateFromInput(tarihValue) });
    if (!movement) return alert('Kasa/banka hareketi oluşturulamadı.');
    addAuditLog('Oluşturuldu', 'Manuel Kasa Hareketi', movement.id, `${movement.kasaAdi} / ${tip === 'giris' ? 'Giriş' : 'Çıkış'} / ${formatCurrency(tutar)}`);
    saveDB();
    document.getElementById('input-kasa-hareket-tutar').value = '';
    closeModal('modal-kasa-hareket');
    renderCashBank();
    showImpactSummary('Kasa hareketi kaydedildi', [
        { label: 'Kasa', value: tip === 'giris' ? tutar : -tutar }
    ], { message: aciklama || (tip === 'giris' ? 'Manuel para girişi' : 'Manuel para çıkışı') });
    } finally {
        unlock();
    }
};

window.undoManualCashMovement = function(id) {
    const movement = getDBArray('kasaHareketleri').find(item => String(item.id) === String(id));
    if (!movement) return alert('Kasa/banka hareketi bulunamadı.');
    if (movement.kaynak !== 'manuel') return alert('Bağlı hareketler oluşturulduğu modülden düzeltilmelidir.');
    if (movement.reversedBy) return alert('Bu hareket daha önce geri alınmış.');
    const accountBlock = getCashAccountBlockReason(movement.kasaId);
    if (accountBlock) return alert(accountBlock);
    confirmAction(`${movement.kasaAdi || 'Hesap'} üzerindeki ${formatCurrency(movement.tutar || 0)} tutarlı ${movement.tip === 'giris' ? 'giriş' : 'çıkış'} geri alınsın mı?\n\nHareket silinmeyecek; denetim izi için ters kayıt oluşturulacak.`, () => {
        if (!getDBArray('kasaHareketleri').includes(movement) || movement.reversedBy) return alert('Bu hareket daha önce geri alındı veya değişti.');
        const reversal = reverseCashMovement(movement.id, 'Manuel kasa hareketi geri alındı');
        if (!reversal) return alert('Ters kasa hareketi oluşturulamadı.');
        addAuditLog('Geri Alındı', 'Manuel Kasa Hareketi', movement.id, `${movement.kasaAdi} / ${formatCurrency(movement.tutar || 0)}`);
        saveDB();
        renderCashBank();
        showImpactSummary('Manuel kasa hareketi geri alındı', [
            { label: 'Kasa', value: movement.tip === 'giris' ? -movement.tutar : movement.tutar }
        ], { message: 'Orijinal hareket ve ters kayıt birlikte korunuyor.' });
    }, { title: 'Manuel Hareketi Geri Al', confirmLabel: 'Ters Kayıt Oluştur' });
};

const CEK_SENET_STATUS = {
    beklemede: { label: 'Beklemede', badge: 'warning' },
    tahsil_edildi: { label: 'Tahsil Edildi', badge: 'success' },
    odendi: { label: 'Ödendi', badge: 'success' },
    karsiliksiz: { label: 'Karşılıksız', badge: 'error' },
    iptal: { label: 'İptal', badge: 'info' }
};

function getCekSenetTypeLabel(type) {
    return CEK_SENET_TYPES[type]?.label || 'Çek / Senet';
}

function getCekSenetStatusLabel(status) {
    return CEK_SENET_STATUS[status]?.label || 'Beklemede';
}

function getCekSenetStatusBadge(status) {
    return CEK_SENET_STATUS[status]?.badge || 'warning';
}

function getCekSenetDirection(record) {
    return CEK_SENET_TYPES[record?.tip]?.direction || 'incoming';
}

function isCekSenetSettled(record) {
    const direction = getCekSenetDirection(record);
    return direction === 'incoming'
        ? record?.durum === 'tahsil_edildi'
        : record?.durum === 'odendi';
}

function getCekSenetCariDelta(record) {
    const tutar = roundMoney(record?.tutar || 0);
    if (!tutar) return 0;
    return getCekSenetDirection(record) === 'incoming' ? -tutar : tutar;
}

function populateCekSenetCariOptions(selectedId = '') {
    const select = document.getElementById('input-ceksenet-cari');
    if (!select) return;
    const current = selectedId || select.value;
    select.innerHTML = '<option value="">Cari seçin...</option>' + getDBArray('cariler')
        .filter(c => !c.isPasif || String(c.id) === String(current))
        .map(c => `<option value="${c.id}">${escapeHTML(c.adi)} (${escapeHTML(c.kodu || '-')})</option>`)
        .join('');
    if (current && getDBArray('cariler').some(c => c.id == current)) select.value = current;
}

function syncCekSenetCariEffect(record, kasaId = '') {
    if (!record) return false;
    const cari = findCariByReference(record.cariId, record.firma);
    if (!cari) return false;

    const shouldReflect = isCekSenetSettled(record);
    const alreadyReflected = record.cariYansitildi === true;
    const delta = getCekSenetCariDelta(record);

    if (shouldReflect && !alreadyReflected) {
        const kasa = getDBArray('kasaHesaplari').find(item => item.id == (kasaId || record.kasaId));
        if (!kasa || !isCashAccountActive(kasa)) return false;
        const hareket = addCariMovement(cari, {
            tip: `${getCekSenetTypeLabel(record.tip)} ${getCekSenetStatusLabel(record.durum)}`,
            aciklama: `${record.belgeNo || 'Belge'}${record.vadeTarihi ? ` / Vade: ${record.vadeTarihi}` : ''}${record.aciklama ? ` - ${record.aciklama}` : ''}`,
            tutar: record.tutar,
            bakiyeDegisimi: delta,
            isSuccess: true,
            isGelir: getCekSenetDirection(record) === 'incoming',
            ek: record.ek || null
        });
        const cashMovement = addCashMovement(kasa.id, {
            tip: getCekSenetDirection(record) === 'incoming' ? 'giris' : 'cikis',
            tutar: record.tutar,
            aciklama: `${record.firma} - ${record.belgeNo || getCekSenetTypeLabel(record.tip)}`,
            kaynak: 'cek-senet',
            refId: record.id
        });
        record.cariYansitildi = true;
        record.cariBakiyeDegisimi = delta;
        record.cariIslemId = hareket?.id || null;
        record.kasaId = kasa.id;
        record.kasaHareketId = cashMovement?.id || null;
    } else if (!shouldReflect && alreadyReflected) {
        if (record.kasaHareketId && getCashMovementBlockReason(record.kasaHareketId)) return false;
        const oldDelta = typeof record.cariBakiyeDegisimi === 'number' ? record.cariBakiyeDegisimi : delta;
        // Link the reversal so the settled movement cannot be undone a second time from the account history.
        const original = getDBArray('islemler').find(item => String(item.id) === String(record.cariIslemId) && !item.reversedBy);
        const reversal = addCariMovement(cari, {
            tip: `${getCekSenetTypeLabel(record.tip)} Geri Alındı`,
            aciklama: `${record.belgeNo || 'Belge'} durumu ${getCekSenetStatusLabel(record.durum)} yapıldı; cari etkisi geri alındı.`,
            tutar: record.tutar,
            bakiyeDegisimi: -oldDelta,
            isSuccess: false,
            isGelir: false,
            reversalOf: original?.id || null,
            ek: record.ek || null
        });
        if (original && reversal) original.reversedBy = reversal.id;
        record.cariYansitildi = false;
        record.cariBakiyeDegisimi = 0;
        record.cariIslemId = null;
        if (record.kasaHareketId) {
            reverseCashMovement(record.kasaHareketId, `${record.belgeNo || 'Çek/senet'} durumu geri alındı`);
        }
        record.kasaHareketId = null;
    }
    return true;
}

window.openCekSenetModal = function(id = '') {
    const record = id ? getDBArray('cekSenetler').find(item => String(item.id) === String(id)) : null;
    if (record?.cariYansitildi) {
        return showToast({ type: 'warning', title: 'Kapatılmış belge doğrudan düzenlenemez', message: 'Önce durumunu Beklemede veya İptal yaparak finans etkisini geri alın.' });
    }
    ['input-ceksenet-no', 'input-ceksenet-banka', 'input-ceksenet-kesideci', 'input-ceksenet-lehtar', 'input-ceksenet-seri', 'input-ceksenet-iban', 'input-ceksenet-teslim', 'input-ceksenet-tutar', 'input-ceksenet-aciklama', 'input-ceksenet-ek-not'].forEach(fieldId => {
        const field = document.getElementById(fieldId);
        if (field) field.value = '';
    });
    resetAttachmentInputs('input-ceksenet-ek', 'input-ceksenet-ek-not');
    document.getElementById('input-ceksenet-id').value = record?.id || '';
    document.getElementById('input-ceksenet-tip').value = record?.tip || 'alinan_cek';
    populateCekSenetCariOptions(record?.cariId || '');
    updateCekSenetStatusOptions();
    document.getElementById('input-ceksenet-durum').value = record?.durum || 'beklemede';
    document.getElementById('input-ceksenet-cari').value = record?.cariId || '';
    document.getElementById('input-ceksenet-no').value = record?.belgeNo || '';
    document.getElementById('input-ceksenet-banka').value = record?.banka || '';
    document.getElementById('input-ceksenet-kesideci').value = record?.kesideci || '';
    document.getElementById('input-ceksenet-lehtar').value = record?.lehtar || '';
    document.getElementById('input-ceksenet-seri').value = record?.seriNo || '';
    document.getElementById('input-ceksenet-iban').value = record?.hesapIban || '';
    document.getElementById('input-ceksenet-ciro').value = record?.ciroDurumu || 'ciro_yok';
    document.getElementById('input-ceksenet-teslim').value = record?.teslimAlan || '';
    document.getElementById('input-ceksenet-tutar').value = record?.tutar || '';
    document.getElementById('input-ceksenet-aciklama').value = record?.aciklama || '';
    document.getElementById('input-ceksenet-ek-not').value = record?.ek?.note || '';
    document.getElementById('modal-ceksenet-title').textContent = record ? 'Çek / Senet Kaydını Düzenle' : 'Çek / Senet Ekle';
    document.getElementById('btn-ceksenet-save').textContent = record ? 'Değişiklikleri Kaydet' : 'Kaydet';
    const noEl = document.getElementById('input-ceksenet-no');
    if (noEl && !noEl.value) noEl.placeholder = previewSerialNo('cekSenet');
    const vadeEl = document.getElementById('input-ceksenet-vade');
    // parseTRDate('') is 01.01.1970; a record without a due date opens with an empty field instead.
    if (vadeEl) vadeEl.value = record ? (plainText(record.vadeTarihi) ? toDateInputValue(parseTRDate(record.vadeTarihi)) : '') : toDateInputValue(new Date());
    populateKasaOptions(record?.kasaId || '');
    if (record?.kasaId) document.getElementById('input-ceksenet-kasa').value = record.kasaId;
    refreshDateInputDisplay();
    openModal('modal-ceksenet');
};

window.updateCekSenetStatusOptions = function() {
    const type = document.getElementById('input-ceksenet-tip')?.value || 'alinan_cek';
    const statusEl = document.getElementById('input-ceksenet-durum');
    const infoEl = document.getElementById('ceksenet-info');
    if (!statusEl) return;

    const direction = CEK_SENET_TYPES[type]?.direction || 'incoming';
    const current = statusEl.value;
    const settledOption = direction === 'incoming'
        ? '<option value="tahsil_edildi">Tahsil Edildi</option>'
        : '<option value="odendi">Ödendi</option>';
    statusEl.innerHTML = `
        <option value="beklemede">Beklemede</option>
        ${settledOption}
        ${direction === 'incoming' ? '<option value="karsiliksiz">Karşılıksız</option>' : ''}
        <option value="iptal">İptal</option>
    `;
    statusEl.value = [...statusEl.options].some(opt => opt.value === current) ? current : 'beklemede';

    if (infoEl) {
        infoEl.textContent = direction === 'incoming'
            ? 'Alınan çek/senet beklemedeyken sadece takip edilir; tahsil edildi yapınca cari borç azalır.'
            : 'Verilen çek/senet beklemedeyken sadece takip edilir; ödendi yapınca bizim borcumuz azalır.';
    }
};

window.saveCekSenet = function() {
    const unlock = beginModalSubmit('modal-ceksenet');
    if (!unlock) return;
    try {
    const id = document.getElementById('input-ceksenet-id')?.value || '';
    const existing = id ? getDBArray('cekSenetler').find(item => String(item.id) === String(id)) : null;
    if (existing?.cariYansitildi) return alert('Kapatılmış çek/senet doğrudan düzenlenemez. Önce durumunu beklemeye alın.');
    const tip = document.getElementById('input-ceksenet-tip')?.value || 'alinan_cek';
    const cariId = document.getElementById('input-ceksenet-cari')?.value || '';
    const cari = findCariByReference(cariId);
    const enteredBelgeNo = plainText(document.getElementById('input-ceksenet-no')?.value || '');
    // The series number is taken only when the record is saved; a failed check leaves no gap.
    let belgeNo = enteredBelgeNo || previewSerialNo('cekSenet');
    const banka = plainText(document.getElementById('input-ceksenet-banka')?.value || '');
    const vadeValue = document.getElementById('input-ceksenet-vade')?.value || '';
    const tutar = roundMoney(parseFloat(document.getElementById('input-ceksenet-tutar')?.value || '0') || 0);
    const durum = document.getElementById('input-ceksenet-durum')?.value || 'beklemede';
    const kasaId = document.getElementById('input-ceksenet-kasa')?.value || '';
    const aciklama = plainText(document.getElementById('input-ceksenet-aciklama')?.value || '');
    const kesideci = plainText(document.getElementById('input-ceksenet-kesideci')?.value || '');
    const lehtar = plainText(document.getElementById('input-ceksenet-lehtar')?.value || '');
    const seriNo = plainText(document.getElementById('input-ceksenet-seri')?.value || '');
    const hesapIban = plainText(document.getElementById('input-ceksenet-iban')?.value || '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
    const ciroDurumu = document.getElementById('input-ceksenet-ciro')?.value || 'ciro_yok';
    const teslimAlan = plainText(document.getElementById('input-ceksenet-teslim')?.value || '');
    const attachmentInput = document.getElementById('input-ceksenet-ek');
    const attachmentNote = plainText(document.getElementById('input-ceksenet-ek-not')?.value || '');
    const hasNewAttachment = !!attachmentInput?.files?.[0];
    const newAttachment = getAttachmentFromInputs('input-ceksenet-ek', 'input-ceksenet-ek-not');
    const ek = existing?.ek && !hasNewAttachment ? { ...existing.ek, note: attachmentNote } : newAttachment;

    if (!validateModalFields('modal-ceksenet', [
        { id: 'input-ceksenet-cari', test: value => !!findCariByReference(value), message: 'Çek/senet için cari seçin.' },
        { id: 'input-ceksenet-vade', test: value => !!value, message: 'Vade tarihini seçin.' },
        { id: 'input-ceksenet-tutar', test: value => Number(value) > 0, message: 'Sıfırdan büyük geçerli bir tutar girin.' }
    ])) return;
    if (!cari) return;
    if (hasDuplicateCekSenetNo(belgeNo, existing?.id || null, banka)) {
        setFieldError('input-ceksenet-no', 'Bu çek/senet numarası aynı banka için daha önce kullanılmış. Farklı bir numara girin.');
        document.getElementById('input-ceksenet-no')?.focus();
        return;
    }
    const willSettle = (CEK_SENET_TYPES[tip]?.direction === 'incoming' && durum === 'tahsil_edildi') || (CEK_SENET_TYPES[tip]?.direction === 'outgoing' && durum === 'odendi');
    if (willSettle && !getDBArray('kasaHesaplari').some(item => item.id == kasaId)) {
        setFieldError('input-ceksenet-kasa', 'Tahsil edilen veya ödenen çek/senet için kasa/banka hesabı seçin.');
        document.getElementById('input-ceksenet-kasa')?.focus();
        return;
    }
    if (willSettle && getCashAccountBlockReason(kasaId)) {
        setFieldError('input-ceksenet-kasa', getCashAccountBlockReason(kasaId));
        document.getElementById('input-ceksenet-kasa')?.focus();
        return;
    }
    const recordBefore = existing ? JSON.parse(JSON.stringify(existing)) : null;
    if (!enteredBelgeNo) belgeNo = generateSerialNo('cekSenet');

    const oldStatus = existing?.durum || '';
    const record = existing || {
        id: createRecordId(),
        tarih: formatTRDate(),
        durumGecmisi: [],
        cariYansitildi: false,
        cariBakiyeDegisimi: 0
    };
    Object.assign(record, {
        tip,
        cariId: cari.id,
        firma: cari.adi,
        belgeNo,
        banka,
        kesideci,
        lehtar,
        seriNo,
        hesapIban,
        ciroDurumu,
        teslimAlan,
        vadeTarihi: toTRDateFromInput(vadeValue),
        tutar,
        durum,
        kasaId: kasaId || null,
        aciklama,
        ek
    });
    if (!Array.isArray(record.durumGecmisi)) record.durumGecmisi = [];
    if (!existing || oldStatus !== durum) {
        record.durumGecmisi.push({ durum, tarih: formatTRDateTime(), aciklama: existing ? 'Belge düzenlenirken durum güncellendi' : 'Belge oluşturuldu' });
    }

    if (!existing) db.cekSenetler.push(record);
    syncCekSenetCariEffect(record, kasaId);
    // Never keep a settled status whose account and cash effect was not written.
    if (isCekSenetSettled(record) !== !!record.cariYansitildi) {
        if (existing) {
            Object.keys(existing).forEach(key => { if (!(key in recordBefore)) delete existing[key]; });
            Object.assign(existing, recordBefore);
        } else db.cekSenetler = getDBArray('cekSenetler').filter(item => item !== record);
        return alert('Çek/senet kapatılamadı: cari veya kasa/banka etkisi yazılamadı. Aktif bir hesap seçip tekrar deneyin.');
    }
    if (!existing || hasNewAttachment) scheduleAttachmentArchive(ek, 'Cek Senet', cari.adi);
    addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Çek / Senet', record.id, `${record.belgeNo} / ${record.firma} / ${getCekSenetStatusLabel(record.durum)}`);
    saveDB();
    closeModal('modal-ceksenet');
    renderCekSenetler();

    ['input-ceksenet-no', 'input-ceksenet-banka', 'input-ceksenet-kesideci', 'input-ceksenet-lehtar', 'input-ceksenet-seri', 'input-ceksenet-iban', 'input-ceksenet-teslim', 'input-ceksenet-tutar', 'input-ceksenet-aciklama', 'input-ceksenet-ek-not'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const ekEl = document.getElementById('input-ceksenet-ek');
    if (ekEl) ekEl.value = '';
    const cariEl = document.getElementById('input-ceksenet-cari');
    if (cariEl) cariEl.value = '';
    document.getElementById('input-ceksenet-id').value = '';
    if (record.cariYansitildi) {
        showImpactSummary(`${getCekSenetTypeLabel(tip)} ${existing ? 'güncellendi' : 'kaydedildi'}`, [
            { label: 'Cari', value: record.cariBakiyeDegisimi },
            { label: 'Kasa', value: getCekSenetDirection(record) === 'incoming' ? tutar : -tutar }
        ], { message: `${getCekSenetStatusLabel(durum)} / ${cari.adi}` });
    } else {
        showToast({ type: 'success', title: `${getCekSenetTypeLabel(tip)} ${existing ? 'güncellendi' : 'kaydedildi'}`, message: `${getCekSenetStatusLabel(durum)} / ${cari.adi}` });
    }
    } finally {
        unlock();
    }
};

window.updateCekSenetStatus = function(id, status) {
    const record = getDBArray('cekSenetler').find(item => item.id == id);
    if (!record) return;
    const oldStatus = record.durum;
    if (oldStatus === status) return;
    const nextRecord = { ...record, durum: status };
    if (isCekSenetSettled(nextRecord) && !record.cariYansitildi) {
        renderCekSenetler();
        openSettlementModal({
            title: getCekSenetDirection(record) === 'incoming' ? 'Çek / Senet Tahsilatı' : 'Çek / Senet Ödemesi',
            message: `${record.firma} / ${record.belgeNo || '-'} / ${formatCurrency(record.tutar)}. Hesabı seçin.`,
            defaultKasaId: record.kasaId || '',
            onConfirm: kasaId => {
                record.durum = status;
                if (!syncCekSenetCariEffect(record, kasaId)) {
                    record.durum = oldStatus;
                    return alert('Çek/senet işlemi kasa veya cari bulunamadığı için tamamlanamadı.');
                }
                addAuditLog('Durum Değişti', 'Çek / Senet', record.id, `${getCekSenetStatusLabel(oldStatus)} -> ${getCekSenetStatusLabel(status)}`);
                if (!Array.isArray(record.durumGecmisi)) record.durumGecmisi = [];
                record.durumGecmisi.push({ durum: status, tarih: formatTRDateTime(), aciklama: `${getCekSenetStatusLabel(oldStatus)} durumundan değiştirildi` });
                saveDB();
                showImpactSummary(getCekSenetDirection(record) === 'incoming' ? 'Çek / senet tahsil edildi' : 'Çek / senet ödendi', [
                    { label: 'Cari', value: record.cariBakiyeDegisimi },
                    { label: 'Kasa', value: getCekSenetDirection(record) === 'incoming' ? record.tutar : -record.tutar }
                ], { message: `${record.belgeNo || '-'} / ${record.firma}` });
            }
        });
        return;
    }
    if (record.cariYansitildi && !isCekSenetSettled(nextRecord)) {
        const accountBlock = record.kasaHareketId ? getCashMovementBlockReason(record.kasaHareketId) : '';
        if (accountBlock) { renderCekSenetler(); return alert(`Çek/senet tahsilatı geri alınamıyor. ${accountBlock}`); }
    }
    record.durum = status;
    const wasReflected = record.cariYansitildi === true;
    const oldDelta = Number(record.cariBakiyeDegisimi) || getCekSenetCariDelta(record);
    if (!syncCekSenetCariEffect(record) && wasReflected) {
        record.durum = oldStatus;
        renderCekSenetler();
        return alert('Çek/senet etkisi geri alınamadı. Cari ve kasa/banka hesabını kontrol edin.');
    }
    addAuditLog('Durum Değişti', 'Çek / Senet', record.id, `${getCekSenetStatusLabel(oldStatus)} -> ${getCekSenetStatusLabel(status)}`);
    if (!Array.isArray(record.durumGecmisi)) record.durumGecmisi = [];
    record.durumGecmisi.push({ durum: status, tarih: formatTRDateTime(), aciklama: `${getCekSenetStatusLabel(oldStatus)} durumundan değiştirildi` });
    saveDB();
    if (wasReflected && !record.cariYansitildi) {
        showImpactSummary('Çek / senet etkisi geri alındı', [
            { label: 'Cari', value: -oldDelta },
            { label: 'Kasa', value: getCekSenetDirection(record) === 'incoming' ? -record.tutar : record.tutar }
        ], { message: `${record.belgeNo || '-'} durumu ${getCekSenetStatusLabel(status)} olarak güncellendi.` });
    } else {
        showToast({ type: 'success', title: 'Çek / senet güncellendi', message: `${record.belgeNo || '-'} / ${getCekSenetStatusLabel(status)}` });
    }
};

window.showCekSenetHistory = function(id) {
    const record = getDBArray('cekSenetler').find(item => item.id == id);
    if (!record) return alert('Çek/senet kaydı bulunamadı.');
    let modal = document.getElementById('modal-ceksenet-history');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-ceksenet-history';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }
    const history = Array.isArray(record.durumGecmisi) && record.durumGecmisi.length
        ? record.durumGecmisi.slice().reverse()
        : [{ durum: record.durum || 'beklemede', tarih: record.tarih || '-', aciklama: 'Mevcut durum' }];
    modal.innerHTML = `<div class="modal-content glass-panel">
        <div class="flex-between mb-4"><h3>Belge ve Durum Tarihçesi</h3><button type="button" class="btn-close" onclick="closeModal('modal-ceksenet-history')"><i class="fa-solid fa-xmark"></i></button></div>
        <div class="modal-impact-note" style="margin-bottom:14px;"><i class="fa-solid fa-money-check-dollar"></i><span><strong>${escapeHTML(record.belgeNo || '-')}</strong> · ${escapeHTML(record.firma || '-')} · ${formatCurrency(record.tutar || 0)}</span></div>
        <div class="history-timeline">${history.map(item => `<div class="history-timeline-item"><span class="history-timeline-icon"><i class="fa-solid fa-clock-rotate-left"></i></span><span><strong>${escapeHTML(getCekSenetStatusLabel(item.durum))}</strong><small>${escapeHTML(item.tarih || '-')} · ${escapeHTML(item.aciklama || 'Durum güncellendi')}</small></span></div>`).join('')}</div>
        <div class="modal-impact-note" style="margin-top:14px;"><i class="fa-solid fa-link"></i><span>${record.kesideci ? `Keşideci: ${escapeHTML(record.kesideci)} · ` : ''}${record.lehtar ? `Lehtar: ${escapeHTML(record.lehtar)} · ` : ''}${record.seriNo ? `Seri: ${escapeHTML(record.seriNo)} · ` : ''}${record.teslimAlan ? `Teslim: ${escapeHTML(record.teslimAlan)}` : 'Teslim bilgisi yok'}</span></div>
    </div>`;
    openModal('modal-ceksenet-history');
};

window.deleteCekSenet = function(id) {
    const record = getDBArray('cekSenetler').find(item => item.id == id);
    if (!record) return alert('Çek/senet kaydı bulunamadı.');
    const accountBlock = record.cariYansitildi && record.kasaHareketId ? getCashMovementBlockReason(record.kasaHareketId) : '';
    if (accountBlock) return alert(`Kapatılmış çek/senet silinemiyor. ${accountBlock}`);
    confirmAction('Bu çek/senet kaydı silinsin mi? Tahsil edilmiş veya ödenmişse cari ve kasa etkileri geri alınacak.', () => {
        if (!getDBArray('cekSenetler').includes(record)) return alert('Bu çek/senet daha önce kaldırıldı.');
        const wasReflected = record.cariYansitildi === true;
        const oldDelta = Number(record.cariBakiyeDegisimi) || getCekSenetCariDelta(record);
        const cashDelta = getCekSenetDirection(record) === 'incoming' ? -record.tutar : record.tutar;
        if (wasReflected) {
            const previousStatus = record.durum;
            record.durum = 'iptal';
            if (!syncCekSenetCariEffect(record)) {
                record.durum = previousStatus;
                return alert('Çek/senetin cari ve kasa etkisi geri alınamadığı için kayıt silinmedi.');
            }
        }
        addAuditLog('Silindi', 'Çek / Senet', record.id, `${record.belgeNo} / ${record.firma}`);
        db.cekSenetler = getDBArray('cekSenetler').filter(item => item.id != id);
        saveDB();
        renderCekSenetler();
        const impacts = wasReflected ? [{ label: 'Cari', value: -oldDelta }, { label: 'Kasa', value: cashDelta }] : [];
        showImpactSummary('Çek / senet silindi', impacts, { message: wasReflected ? 'Cari ve kasa etkileri ters kayıtla düzeltildi.' : 'Bekleyen kayıt kaldırıldı.' });
    }, { title: 'Çek / Senet Kaydını Sil', confirmLabel: 'Kaydı Sil' });
};

function renderCekSenetler() {
    const tbody = document.getElementById('cheques-tbody');
    if (!tbody) return;

    const records = getFilteredCekSenetlerForReport();
    const incomingWaiting = records
        .filter(r => getCekSenetDirection(r) === 'incoming' && r.durum === 'beklemede')
        .reduce((acc, r) => acc + (r.tutar || 0), 0);
    const outgoingWaiting = records
        .filter(r => getCekSenetDirection(r) === 'outgoing' && r.durum === 'beklemede')
        .reduce((acc, r) => acc + (r.tutar || 0), 0);
    const settledTotal = records
        .filter(isCekSenetSettled)
        .reduce((acc, r) => acc + (r.tutar || 0), 0);

    const incomingEl = document.getElementById('cheques-stat-incoming');
    const outgoingEl = document.getElementById('cheques-stat-outgoing');
    const settledEl = document.getElementById('cheques-stat-settled');
    if (incomingEl) incomingEl.textContent = formatCurrency(incomingWaiting);
    if (outgoingEl) outgoingEl.textContent = formatCurrency(outgoingWaiting);
    if (settledEl) settledEl.textContent = formatCurrency(settledTotal);

    const reversedRecords = applyListSort('cheques', [...records].reverse(), {
        type: item => getCekSenetTypeLabel(item.tip),
        company: item => `${item.firma || ''} ${item.belgeNo || ''}`,
        date: item => parseTRDate(item.vadeTarihi || ''),
        bank: item => item.banka || '',
        amount: item => Number(item.tutar) || 0,
        status: item => getCekSenetStatusLabel(item.durum)
    });
    window.pageCheques = window.pageCheques || 1;
    const itemsPerPage = getListPageSize('cheques');
    const totalPages = Math.ceil(reversedRecords.length / itemsPerPage) || 1;
    if (window.pageCheques > totalPages) window.pageCheques = totalPages;
    if (window.pageCheques < 1) window.pageCheques = 1;

    const startIndex = (window.pageCheques - 1) * itemsPerPage;
    const paginatedItems = reversedRecords.slice(startIndex, startIndex + itemsPerPage);

    const pageInfo = document.getElementById('cheques-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pageCheques, totalPages, reversedRecords.length, itemsPerPage);
    const prevBtn = document.getElementById('btn-cheques-prev');
    const nextBtn = document.getElementById('btn-cheques-next');
    if (prevBtn) prevBtn.disabled = window.pageCheques <= 1;
    if (nextBtn) nextBtn.disabled = window.pageCheques >= totalPages;

    tbody.innerHTML = paginatedItems.length ? paginatedItems.map(record => {
        const statusOptions = Object.entries(CEK_SENET_STATUS)
            .filter(([value]) => value !== 'tahsil_edildi' || getCekSenetDirection(record) === 'incoming')
            .filter(([value]) => value !== 'odendi' || getCekSenetDirection(record) === 'outgoing')
            .filter(([value]) => value !== 'karsiliksiz' || getCekSenetDirection(record) === 'incoming')
            .map(([value, meta]) => `<option value="${value}" ${record.durum === value ? 'selected' : ''}>${meta.label}</option>`)
            .join('');
        return `
            <tr>
                ${renderSelectionCell('cheques', record.id)}
                <td>
                    <span class="badge ${getCekSenetDirection(record) === 'incoming' ? 'success' : 'info'}">
                        <i class="fa-solid ${CEK_SENET_TYPES[record.tip]?.icon || 'fa-file-lines'}"></i>
                        ${escapeHTML(getCekSenetTypeLabel(record.tip))}
                    </span>
                </td>
                <td><strong>${escapeHTML(record.firma || '-')}</strong><br><span class="dashboard-muted-text">${escapeHTML(record.belgeNo || '-')}</span>${renderAttachmentBadge(record)}</td>
                <td>${escapeHTML(record.vadeTarihi || '-')}</td>
                <td>${escapeHTML(record.banka || '-')}</td>
                <td style="text-align:right; font-weight:700;">${formatCurrency(record.tutar || 0)}</td>
                <td>
                    <select class="form-control compact-select cheque-status-select ${getCekSenetStatusBadge(record.durum)}" aria-label="Çek veya senet durumunu değiştir" onchange="updateCekSenetStatus('${record.id}', this.value)">
                        ${statusOptions}
                    </select>
                </td>
                <td style="text-align:right;"><div class="table-actions destructive-actions">
                    <button class="btn btn-outline table-action-button" aria-label="Çek veya senet tarihçesini göster" title="Tarihçe" onclick="showCekSenetHistory('${record.id}')"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Tarihçe</button>
                    ${record.cariYansitildi ? '' : `<button class="btn btn-outline table-action-button" aria-label="Çek veya senet kaydını düzenle" title="Düzenle" onclick="openCekSenetModal('${record.id}')"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzenle</button>`}
                    <button class="btn btn-danger table-action-button" aria-label="Çek veya senet kaydını sil" title="Sil" onclick="deleteCekSenet('${record.id}')"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
                </div></td>
            </tr>
        `;
    }).join('') : renderTableEmptyState(8, 'Henüz çek veya senet kaydı yok.', 'Yeni belge eklediğinizde vade ve durum bilgileri burada izlenecek.', 'fa-money-check-dollar');
    updateReportSelectionUI('cheques');
}

window.prevChequesPage = function() {
    if (window.pageCheques > 1) {
        window.pageCheques--;
        renderCekSenetler();
    }
};

window.nextChequesPage = function() {
    window.pageCheques = (window.pageCheques || 1) + 1;
    renderCekSenetler();
};
