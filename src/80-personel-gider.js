// AK LAZER ERP — Personel, puantaj, maaş, giderler.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

function getFilteredExpensesForReport() {
    const search = normalizeSearchText(document.getElementById('expenses-search')?.value || '');
    let rows = getDBArray('giderler');
    if (search) {
        rows = rows.filter(item => [item.kategori, item.aciklama, item.tarih, item.kasaAdi]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    return filterByReportDate('expenses', rows);
}

function getFilteredPersonnelPayrollForReport() {
    return filterByReportDate('personnel', getDBArray('personelPuantajlari'));
}

let personnelTabFilter = 'active';

function getCurrentMonthValue() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthToReportDate(monthValue) {
    const match = String(monthValue || '').match(/^(\d{4})-(\d{2})$/);
    if (!match) return '';
    return `01.${match[2]}.${match[1]}`;
}

function formatMonthLabel(monthValue) {
    const match = String(monthValue || '').match(/^(\d{4})-(\d{2})$/);
    if (!match) return '-';
    const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
    return date.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

function getPersonelById(id) {
    return getDBArray('personeller').find(p => String(p.id) === String(id)) || null;
}

function getPersonelDisplayName(id) {
    return getPersonelById(id)?.ad || 'Personel';
}

function getPayrollInputs(prefix = 'input-puantaj') {
    return {
        personelId: document.getElementById(`${prefix}-personel`)?.value || '',
        donem: document.getElementById(`${prefix}-ay`)?.value || '',
        geldiGun: parseFloat(document.getElementById(`${prefix}-gun`)?.value || '0') || 0,
        izinGun: parseFloat(document.getElementById(`${prefix}-izin`)?.value || '0') || 0,
        eksikGun: parseFloat(document.getElementById(`${prefix}-eksik`)?.value || '0') || 0,
        mesaiSaat: parseFloat(document.getElementById(`${prefix}-mesai-saat`)?.value || '0') || 0,
        mesaiSaatUcreti: parseFloat(document.getElementById(`${prefix}-mesai-ucret`)?.value || '0') || 0,
        avans: parseFloat(document.getElementById(`${prefix}-avans`)?.value || '0') || 0,
        prim: parseFloat(document.getElementById(`${prefix}-prim`)?.value || '0') || 0
    };
}

// Codes are never reused: after P-002 is deleted the next employee gets P-004, not a second P-003.
function nextPersonelCode() {
    const highest = getDBArray('personeller').reduce((max, p) => {
        const match = String(p.kodu || '').match(/^P-(\d+)$/);
        return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const used = Math.max(highest, Number(db.ayarlar?.personelKoduSon) || 0);
    if (db.ayarlar) db.ayarlar.personelKoduSon = used + 1;
    return `P-${String(used + 1).padStart(3, '0')}`;
}

function calculatePayroll(personel, data = {}) {
    const maas = roundMoney(personel?.maas || 0);
    const tip = personel?.maasTipi || 'aylik';
    const geldiGun = Number(data.geldiGun) || 0;
    const eksikGun = Number(data.eksikGun) || 0;
    const mesaiSaat = Number(data.mesaiSaat) || 0;
    const mesaiSaatUcreti = Number(data.mesaiSaatUcreti) || 0;
    const avans = Number(data.avans) || 0;
    const prim = Number(data.prim) || 0;

    let brut = maas;
    let kesinti = 0;
    if (tip === 'gunluk') {
        brut = roundMoney(maas * geldiGun);
    } else if (tip === 'saatlik') {
        brut = roundMoney(maas * geldiGun * 8);
    } else {
        const gunluk = maas / 30;
        kesinti = roundMoney(gunluk * eksikGun);
    }

    const mesai = roundMoney(mesaiSaat * mesaiSaatUcreti);
    const ekOdeme = roundMoney(mesai + prim);
    const net = roundMoney(Math.max(brut - kesinti - avans + ekOdeme, 0));
    return { brut: roundMoney(brut), kesinti, mesai, prim: roundMoney(prim), ekOdeme, avans: roundMoney(avans), net };
}

// A payroll period keeps the wage it was calculated with; later raises must not rewrite it.
function getPayrollSalaryBasis(personel, record = null) {
    if (record && String(record.personelId) === String(personel?.id) && Number.isFinite(Number(record.bazUcret)) && record.bazUcret !== null) {
        return { ...personel, maas: Number(record.bazUcret), maasTipi: record.maasTipi || personel?.maasTipi || 'aylik' };
    }
    return personel;
}

function getPayrollCalculationFromRecord(record) {
    if (Number.isFinite(Number(record.netMaas)) && record.netMaas !== null && record.netMaas !== undefined) {
        const avans = roundMoney(record.avans || 0);
        return { brut: roundMoney(record.brutMaas || 0), kesinti: roundMoney(record.kesinti || 0), mesai: roundMoney((Number(record.mesaiSaat) || 0) * (Number(record.mesaiSaatUcreti) || 0)), prim: roundMoney(record.prim || 0), ekOdeme: roundMoney(record.ekOdeme || 0), avans, net: roundMoney(record.netMaas) };
    }
    const personel = getPersonelById(record.personelId);
    return calculatePayroll(getPayrollSalaryBasis(personel, record), record);
}

function syncPayrollExpense(record, previousRecord = null) {
    if (!db.giderler) db.giderler = [];
    const existingIndex = record.giderId
        ? db.giderler.findIndex(g => String(g.id) === String(record.giderId))
        : -1;

    if (!record.odendi) {
        if (existingIndex >= 0) db.giderler.splice(existingIndex, 1);
        record.giderId = null;
        // A later payment is dated on its own day, not on the cancelled payment's day.
        record.odemeTarihi = '';
    } else {
        const gider = {
            id: record.giderId || createRecordId(),
            tarih: record.odemeTarihi || formatTRDate(),
            kategori: 'Personel Maaşı',
            aciklama: `${getPersonelDisplayName(record.personelId)} - ${formatMonthLabel(record.donem)} maaş ödemesi`,
            tutar: roundMoney(record.netMaas || 0),
            kaynak: 'personel-maas',
            puantajId: record.id
        };

        if (existingIndex >= 0) db.giderler[existingIndex] = { ...db.giderler[existingIndex], ...gider };
        else db.giderler.push(gider);
        record.giderId = gider.id;
        record.odemeTarihi = gider.tarih;
    }

    const previousMovementId = previousRecord?.kasaHareketId || record.kasaHareketId || null;
    const paymentChanged = !!previousRecord && (
        previousRecord.odendi !== record.odendi ||
        roundMoney(previousRecord.netMaas || 0) !== roundMoney(record.netMaas || 0) ||
        String(previousRecord.kasaId || '') !== String(record.kasaId || '')
    );

    if (previousMovementId && (!record.odendi || paymentChanged)) {
        reverseCashMovement(previousMovementId, `${getPersonelDisplayName(record.personelId)} maaş kaydı güncellendi`);
        record.kasaHareketId = null;
    }

    if (record.odendi && !record.kasaHareketId) {
        const cashMovement = addCashMovement(record.kasaId, {
            tip: 'cikis',
            tutar: record.netMaas,
            aciklama: `${getPersonelDisplayName(record.personelId)} - ${formatMonthLabel(record.donem)} maaş ödemesi`,
            kaynak: 'personel-maas',
            refId: record.id
        });
        record.kasaHareketId = cashMovement?.id || null;
    }
}

function getPersonnelSearchText() {
    return normalizeSearchText(document.getElementById('personnel-search')?.value || '');
}

function getPersonnelRowsForUI() {
    const search = getPersonnelSearchText();
    let rows = [];

    if (personnelTabFilter === 'payroll') {
        rows = getFilteredPersonnelPayrollForReport()
            .map(record => ({ ...record, personel: getPersonelById(record.personelId) }))
            .filter(record => {
                const haystack = normalizeSearchText(`${record.personel?.ad || ''} ${record.personel?.gorev || ''} ${record.not || ''}`);
                return !search || haystack.includes(search);
            })
            .sort((a, b) => parseTRDate(monthToReportDate(b.donem)) - parseTRDate(monthToReportDate(a.donem)) || String(b.id).localeCompare(String(a.id)));
        return rows;
    }

    rows = getDBArray('personeller')
        .filter(p => personnelTabFilter !== 'active' || p.durum !== 'Ayrıldı')
        .filter(p => {
            const haystack = normalizeSearchText(`${p.ad || ''} ${p.gorev || ''} ${p.tel || ''}`);
            return !search || haystack.includes(search);
        })
        .sort((a, b) => String(a.ad || '').localeCompare(String(b.ad || ''), 'tr'));
    return rows;
}

function getLatestPayrollForPersonel(personelId) {
    return getDBArray('personelPuantajlari')
        .filter(record => String(record.personelId) === String(personelId))
        .sort((a, b) => parseTRDate(monthToReportDate(b.donem)) - parseTRDate(monthToReportDate(a.donem)))[0] || null;
}

function getPersonnelReportRows() {
    const rows = applyListSort('personnel', getPersonnelRowsForUI(), {
        period: item => parseTRDate(monthToReportDate(item.donem || getLatestPayrollForPersonel(item.id)?.donem || '')),
        person: item => item.personel?.ad || item.ad || getPersonelDisplayName(item.personelId) || '',
        attendance: item => (Number(item.geldiGun) || 0) - (Number(item.eksikGun) || 0),
        salary: item => Number(item.netMaas ?? item.maas) || 0,
        status: item => Object.hasOwn(item, 'odendi') ? (item.odendi ? 'Ödendi' : 'Bekliyor') : (item.durum || ''),
        phone: item => item.tel || '',
        role: item => item.personel?.gorev || item.gorev || ''
    });
    if (personnelTabFilter === 'payroll') {
        return rows.map(record => ({
            id: `payroll-${record.id}`,
            sourceId: record.id,
            kind: 'payroll',
            values: [
                formatMonthLabel(record.donem),
                record.personel?.ad || getPersonelDisplayName(record.personelId),
                record.geldiGun || 0,
                record.izinGun || 0,
                record.eksikGun || 0,
                formatCurrency(record.netMaas || 0),
                record.odendi ? 'Ödendi' : 'Bekliyor'
            ]
        }));
    }

    return rows.map(personel => ({
        id: `person-${personel.id}`,
        sourceId: personel.id,
        kind: 'person',
        values: [
            personel.ad || '-',
            personel.tel || '-',
            personel.gorev || '-',
            personel.maasTipi === 'gunluk' ? 'Günlük' : (personel.maasTipi === 'saatlik' ? 'Saatlik' : 'Aylık'),
            formatCurrency(personel.maas || 0),
            personel.durum || 'Aktif'
        ]
    }));
}

function updatePayrollPreview() {
    const data = getPayrollInputs();
    const personel = getPersonelById(data.personelId);
    const editing = getDBArray('personelPuantajlari').find(r => String(r.id) === String(document.getElementById('input-puantaj-id')?.value || ''));
    const calc = calculatePayroll(getPayrollSalaryBasis(personel, editing), data);
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = formatCurrency(value);
    };
    set('payroll-preview-base', calc.brut);
    set('payroll-preview-deduction', calc.kesinti + calc.avans);
    set('payroll-preview-extra', calc.ekOdeme);
    set('payroll-preview-net', calc.net);
}

window.updatePayrollPreview = updatePayrollPreview;

function populatePayrollPersonelOptions(selectedId = '') {
    const select = document.getElementById('input-puantaj-personel');
    if (!select) return;
    // A departed employee stays selectable for their own existing record, so it can still be edited or paid.
    const active = getDBArray('personeller').filter(p => p.durum !== 'Ayrıldı' || (selectedId && String(p.id) === String(selectedId)));
    select.innerHTML = active.length
        ? active.map(p => `<option value="${p.id}">${escapeHTML(p.ad || '-')} ${p.gorev ? `- ${escapeHTML(p.gorev)}` : ''}${p.durum === 'Ayrıldı' ? ' (Ayrıldı)' : ''}</option>`).join('')
        : '<option value="">Önce personel ekleyin</option>';
    if (selectedId) select.value = String(selectedId);
}

window.setPersonnelTab = function(tab) {
    personnelTabFilter = tab || 'active';
    ['active', 'all', 'payroll'].forEach(name => {
        const btn = document.getElementById(`personnel-tab-${name}`);
        if (btn) btn.className = name === personnelTabFilter ? 'btn btn-primary account-tab-btn' : 'btn btn-outline account-tab-btn';
    });
    window.pagePersonnel = 1;
    renderPersonnel();
};

window.openPersonnelModal = function(id = '') {
    const personel = id ? getPersonelById(id) : null;
    document.getElementById('modal-personel-title').textContent = personel ? 'Personel Düzenle' : 'Personel Ekle';
    document.getElementById('input-personel-id').value = personel?.id || '';
    document.getElementById('input-personel-ad').value = personel?.ad || '';
    document.getElementById('input-personel-tel').value = personel?.tel || '';
    document.getElementById('input-personel-gorev').value = personel?.gorev || '';
    document.getElementById('input-personel-maas-tipi').value = personel?.maasTipi || 'aylik';
    document.getElementById('input-personel-maas').value = personel?.maas || '';
    document.getElementById('input-personel-giris').value = personel?.girisTarihiInput || '';
    document.getElementById('input-personel-durum').value = personel?.durum || 'Aktif';
    document.getElementById('input-personel-bolum').value = personel?.bolum || '';
    document.getElementById('input-personel-tc').value = personel?.tcKimlikNo || '';
    document.getElementById('input-personel-sgk').value = personel?.sgkSicilNo || '';
    document.getElementById('input-personel-ucret-tarih').value = personel?.ucretGecerlilikTarihiInput || '';
    document.getElementById('input-personel-cikis').value = personel?.cikisTarihiInput || '';
    document.getElementById('input-personel-cikis-nedeni').value = personel?.cikisNedeni || '';
    openModal('modal-personel');
    refreshDateInputDisplay();
};

window.savePersonel = function() {
    const unlock = beginModalSubmit('modal-personel');
    if (!unlock) return;
    try {
    const id = document.getElementById('input-personel-id')?.value || '';
    const ad = plainText(document.getElementById('input-personel-ad')?.value || '');
    const tel = plainText(document.getElementById('input-personel-tel')?.value || '');
    const gorev = plainText(document.getElementById('input-personel-gorev')?.value || '');
    const maasTipi = document.getElementById('input-personel-maas-tipi')?.value || 'aylik';
    const maas = roundMoney(parseFloat(document.getElementById('input-personel-maas')?.value || '0') || 0);
    const girisTarihiInput = document.getElementById('input-personel-giris')?.value || '';
    const durum = document.getElementById('input-personel-durum')?.value || 'Aktif';
    const bolum = plainText(document.getElementById('input-personel-bolum')?.value || '');
    const tcKimlikNo = plainText(document.getElementById('input-personel-tc')?.value || '');
    const sgkSicilNo = plainText(document.getElementById('input-personel-sgk')?.value || '');
    const ucretGecerlilikTarihiInput = document.getElementById('input-personel-ucret-tarih')?.value || '';
    const cikisTarihiInput = document.getElementById('input-personel-cikis')?.value || '';
    const cikisNedeni = plainText(document.getElementById('input-personel-cikis-nedeni')?.value || '');

    if (!validateModalFields('modal-personel', [
        { id: 'input-personel-ad', test: value => !!plainText(value), message: 'Personel adı zorunludur.' },
        { id: 'input-personel-maas', test: value => Number(value) > 0, message: 'Sıfırdan büyük maaş veya ücret girin.' },
        { id: 'input-personel-tc', test: value => !plainText(value) || /^\d{11}$/.test(plainText(value)), message: 'T.C. kimlik numarası 11 rakam olmalıdır.' }
    ])) return;

    const payload = {
        ad, tel: tel || '-', gorev: gorev || '-',
        maasTipi, maas, durum,
        girisTarihiInput,
        girisTarihi: girisTarihiInput ? formatDateInputDisplay(girisTarihiInput) : '',
        bolum, tcKimlikNo, sgkSicilNo, cikisNedeni,
        ucretGecerlilikTarihiInput,
        ucretGecerlilikTarihi: ucretGecerlilikTarihiInput ? formatDateInputDisplay(ucretGecerlilikTarihiInput) : '',
        cikisTarihiInput,
        cikisTarihi: cikisTarihiInput ? formatDateInputDisplay(cikisTarihiInput) : ''
    };

    let savedPersonel;
    if (id) {
        const personel = getPersonelById(id);
        if (personel) {
            Object.assign(personel, payload);
            savedPersonel = personel;
            addAuditLog('Güncellendi', 'Personel', personel.id, `${personel.kodu || '-'} / ${personel.ad} / ${personel.durum}`);
        }
    } else {
        savedPersonel = {
            id: createRecordId(),
            kodu: nextPersonelCode(),
            ...payload
        };
        db.personeller.push(savedPersonel);
        addAuditLog('Oluşturuldu', 'Personel', savedPersonel.id, `${savedPersonel.kodu} / ${savedPersonel.ad}`);
    }

    saveDB();
    closeModal('modal-personel');
    renderPersonnel();
    } finally {
        unlock();
    }
};

window.deletePersonel = function(id) {
    const hasPayroll = getDBArray('personelPuantajlari').some(record => String(record.personelId) === String(id));
    const personel = getPersonelById(id);
    if (!personel) return alert('Personel kaydı bulunamadı.');
    if (hasPayroll) {
        confirmAction('Bu personelin maaş kayıtları var. Geçmişi korumak için durumu “Ayrıldı” yapılsın mı?', () => {
            personel.durum = 'Ayrıldı';
            addAuditLog('Durum Değişti', 'Personel', personel.id, `${personel.ad} / Aktif -> Ayrıldı`);
            saveDB();
            renderPersonnel();
            showToast({ type: 'success', title: 'Personel güncellendi', message: `${personel.ad} “Ayrıldı” durumuna alındı.` });
        }, { title: 'Personel Durumunu Değiştir', confirmLabel: 'Ayrıldı Yap', danger: false });
    } else {
        confirmAction('Bu personel kaydı silinsin mi?', () => {
            db.personeller = getDBArray('personeller').filter(p => String(p.id) !== String(id));
            addAuditLog('Silindi', 'Personel', personel.id, `${personel.kodu || '-'} / ${personel.ad}`);
            saveDB();
            renderPersonnel();
            showToast({ type: 'success', title: 'Personel silindi', message: `${personel.ad} kaydı kaldırıldı.` });
        }, { title: 'Personel Kaydını Sil', confirmLabel: 'Personeli Sil' });
    }
};

window.openPayrollModal = function(recordId = '', personelId = '') {
    if (!getDBArray('personeller').length) return alert('Önce personel ekleyin.');
    const record = recordId ? getDBArray('personelPuantajlari').find(r => String(r.id) === String(recordId)) : null;
    populatePayrollPersonelOptions(record?.personelId || personelId);
    document.getElementById('modal-puantaj-title').textContent = record ? 'Maaş Kaydını Düzenle' : 'Maaş ve Çalışma Günleri';
    document.getElementById('input-puantaj-id').value = record?.id || '';
    document.getElementById('input-puantaj-ay').value = record?.donem || getCurrentMonthValue();
    document.getElementById('input-puantaj-gun').value = record?.geldiGun ?? 26;
    document.getElementById('input-puantaj-izin').value = record?.izinGun ?? 0;
    document.getElementById('input-puantaj-eksik').value = record?.eksikGun ?? 0;
    document.getElementById('input-puantaj-mesai-saat').value = record?.mesaiSaat ?? 0;
    document.getElementById('input-puantaj-mesai-ucret').value = record?.mesaiSaatUcreti ?? 0;
    document.getElementById('input-puantaj-avans').value = record?.avans ?? 0;
    document.getElementById('input-puantaj-prim').value = record?.prim ?? 0;
    document.getElementById('input-puantaj-not').value = record?.not || '';
    document.getElementById('input-puantaj-odendi').checked = !!record?.odendi;
    populateKasaOptions(record?.kasaId || '');
    const kasaEl = document.getElementById('input-puantaj-kasa');
    if (kasaEl) kasaEl.value = record?.kasaId || '';
    togglePayrollPaymentAccount();
    updatePayrollPreview();
    openModal('modal-puantaj');
};

window.togglePayrollPaymentAccount = function() {
    const checked = !!document.getElementById('input-puantaj-odendi')?.checked;
    const container = document.getElementById('puantaj-kasa-container');
    if (container) container.style.display = checked ? 'block' : 'none';
};

window.savePuantaj = function() {
    const unlock = beginModalSubmit('modal-puantaj');
    if (!unlock) return;
    try {
    const id = document.getElementById('input-puantaj-id')?.value || '';
    const data = getPayrollInputs();
    const personel = getPersonelById(data.personelId);
    if (!validateModalFields('modal-puantaj', [
        { id: 'input-puantaj-personel', test: value => !!getPersonelById(value), message: 'Personel seçin.' },
        { id: 'input-puantaj-ay', test: value => /^\d{4}-\d{2}$/.test(value), message: 'Dönem ayını seçin.' }
    ])) return;
    if (!personel) return;
    const numericFields = [
        ['input-puantaj-gun', data.geldiGun],
        ['input-puantaj-izin', data.izinGun],
        ['input-puantaj-eksik', data.eksikGun],
        ['input-puantaj-mesai-saat', data.mesaiSaat],
        ['input-puantaj-mesai-ucret', data.mesaiSaatUcreti],
        ['input-puantaj-avans', data.avans],
        ['input-puantaj-prim', data.prim]
    ];
    const invalidNumeric = numericFields.find(([, value]) => !Number.isFinite(value) || value < 0);
    if (invalidNumeric) {
        setFieldError(invalidNumeric[0], 'Bu alan negatif olamaz. Sıfır veya daha büyük bir değer girin.');
        document.getElementById(invalidNumeric[0])?.focus();
        return;
    }
    const [year, month] = data.donem.split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    if (!Number.isFinite(daysInMonth) || data.geldiGun + data.izinGun + data.eksikGun > daysInMonth) {
        setFieldError('input-puantaj-gun', `Gün toplamı bu ayın ${daysInMonth || 31} gününü aşamaz.`);
        setFieldError('input-puantaj-izin', 'Geldiği, izinli ve raporlu günleri birlikte azaltın.');
        setFieldError('input-puantaj-eksik', 'Dönem gün sayısı aşıldı.');
        document.getElementById('input-puantaj-gun')?.focus();
        return;
    }
    const odendi = !!document.getElementById('input-puantaj-odendi')?.checked;
    const kasaId = document.getElementById('input-puantaj-kasa')?.value || '';
    if (odendi && !getDBArray('kasaHesaplari').some(kasa => kasa.id == kasaId)) {
        setFieldError('input-puantaj-kasa', 'Maaş ödendi olarak kaydedilecekse kasa/banka hesabı seçin.');
        document.getElementById('input-puantaj-kasa')?.focus();
        return;
    }
    const editingRecord = id ? getDBArray('personelPuantajlari').find(r => String(r.id) === String(id)) : null;
    if (id && !editingRecord) return alert('Maaş kaydı bulunamadı.');
    const samePeriod = getDBArray('personelPuantajlari').find(r => String(r.personelId) === String(personel.id) && r.donem === data.donem && String(r.id) !== String(id));
    if (samePeriod) {
        setFieldError('input-puantaj-ay', 'Bu personelin seçilen dönemde kaydı var. Mevcut kaydı düzenleyin.');
        document.getElementById('input-puantaj-ay')?.focus();
        return;
    }

    const salaryBasis = getPayrollSalaryBasis(personel, editingRecord);
    const calc = calculatePayroll(salaryBasis, data);
    // Net pay is never negative, so an advance above the period's earnings would silently disappear.
    const earned = roundMoney(calc.brut - calc.kesinti + calc.ekOdeme);
    if (roundMoney(data.avans) > earned) {
        setFieldError('input-puantaj-avans', `Avans bu dönemin hak edişini (${formatCurrency(Math.max(earned, 0))}) aşamaz. Fazlasını sonraki döneme avans olarak girin.`);
        document.getElementById('input-puantaj-avans')?.focus();
        return;
    }
    // The same rule syncPayrollExpense applies: which cash movements this save will reverse or create.
    const paymentChanged = !!editingRecord && (
        !!editingRecord.odendi !== odendi ||
        roundMoney(editingRecord.netMaas || 0) !== roundMoney(calc.net) ||
        String(editingRecord.kasaId || '') !== String(odendi ? kasaId : '')
    );
    if (editingRecord?.kasaHareketId && (!odendi || paymentChanged)) {
        const previousBlock = getCashMovementBlockReason(editingRecord.kasaHareketId);
        if (previousBlock) return alert(`Maaşın eski ödemesi geri alınamıyor. ${previousBlock}`);
    }
    if (odendi && (!editingRecord?.kasaHareketId || paymentChanged)) {
        const accountBlock = getCashAccountBlockReason(kasaId);
        if (accountBlock) {
            setFieldError('input-puantaj-kasa', accountBlock);
            document.getElementById('input-puantaj-kasa')?.focus();
            return;
        }
    }
    const payload = {
        personelId: personel.id,
        donem: data.donem,
        tarih: monthToReportDate(data.donem),
        geldiGun: data.geldiGun,
        izinGun: data.izinGun,
        eksikGun: data.eksikGun,
        mesaiSaat: data.mesaiSaat,
        mesaiSaatUcreti: data.mesaiSaatUcreti,
        avans: data.avans,
        prim: data.prim,
        brutMaas: calc.brut,
        kesinti: calc.kesinti,
        ekOdeme: calc.ekOdeme,
        netMaas: calc.net,
        bazUcret: roundMoney(salaryBasis?.maas || 0),
        maasTipi: salaryBasis?.maasTipi || 'aylik',
        odendi,
        kasaId: odendi ? kasaId : null,
        not: plainText(document.getElementById('input-puantaj-not')?.value || '')
    };

    let record;
    let previousRecord = null;
    if (id) {
        record = editingRecord;
        previousRecord = { ...record };
        Object.assign(record, payload);
    } else {
        const existing = getDBArray('personelPuantajlari').find(r => String(r.personelId) === String(personel.id) && r.donem === data.donem);
        if (existing) {
            setFieldError('input-puantaj-ay', 'Bu personelin seçilen dönemde kaydı var. Mevcut kaydı düzenleyin.');
            document.getElementById('input-puantaj-ay')?.focus();
            return;
        }
        record = { id: createRecordId(), ...payload };
        db.personelPuantajlari.push(record);
    }

    syncPayrollExpense(record, previousRecord);
    addAuditLog(id ? 'Güncellendi' : 'Oluşturuldu', 'Maaş Kaydı', record.id, `${personel.ad} / ${formatMonthLabel(record.donem)} / ${formatCurrency(record.netMaas)}`);
    saveDB();
    closeModal('modal-puantaj');
    renderPersonnel();
    renderExpenses();
    const previousPaidAmount = previousRecord?.odendi ? roundMoney(previousRecord.netMaas || 0) : 0;
    const currentPaidAmount = record.odendi ? roundMoney(record.netMaas || 0) : 0;
    const paymentDelta = roundMoney(currentPaidAmount - previousPaidAmount);
    if (record.odendi || previousRecord?.odendi) {
        showImpactSummary(id ? 'Maaş kaydı güncellendi' : 'Maaş ödemesi kaydedildi', [
            { label: 'Kasa', value: -paymentDelta },
            { label: 'Gider', value: paymentDelta }
        ], { message: `${personel.ad} / ${formatMonthLabel(record.donem)} / ${formatCurrency(record.netMaas)}` });
    } else {
        showToast({ type: 'success', title: 'Maaş kaydı eklendi', message: `${personel.ad} için ödeme bekleyen maaş kaydı oluşturuldu.` });
    }
    } finally {
        unlock();
    }
};

window.deletePuantaj = function(id) {
    const record = getDBArray('personelPuantajlari').find(r => String(r.id) === String(id));
    if (!record) return alert('Maaş kaydı bulunamadı.');
    const accountBlock = record.kasaHareketId ? getCashMovementBlockReason(record.kasaHareketId) : '';
    if (accountBlock) return alert(`Maaş ödemesi geri alınamıyor. ${accountBlock}`);
    confirmAction('Bu maaş kaydı silinsin mi? Ödenmişse gider ve kasa etkisi geri alınacak.', () => {
        if (record.giderId) {
            db.giderler = getDBArray('giderler').filter(g => String(g.id) !== String(record.giderId));
        }
        if (record.kasaHareketId) reverseCashMovement(record.kasaHareketId, `${getPersonelDisplayName(record.personelId)} maaş kaydı silindi`);
        addAuditLog('Silindi', 'Maaş Kaydı', record.id, `${getPersonelDisplayName(record.personelId)} / ${formatMonthLabel(record.donem)}`);
        db.personelPuantajlari = getDBArray('personelPuantajlari').filter(r => String(r.id) !== String(id));
        saveDB();
        renderPersonnel();
        renderExpenses();
        const impacts = record.odendi ? [{ label: 'Kasa', value: record.netMaas }, { label: 'Gider', value: -record.netMaas }] : [];
        showImpactSummary('Maaş kaydı silindi', impacts, { message: record.odendi ? 'Ödeme ve gider etkileri geri alındı.' : 'Bekleyen maaş kaydı kaldırıldı.' });
    }, { title: 'Maaş Kaydını Sil', confirmLabel: 'Kaydı Sil' });
};

function renderPersonnelStats() {
    const activeCount = getDBArray('personeller').filter(p => p.durum !== 'Ayrıldı').length;
    const currentMonth = getCurrentMonthValue();
    const monthRecords = getDBArray('personelPuantajlari').filter(r => r.donem === currentMonth);
    const workDays = monthRecords.reduce((sum, r) => sum + (Number(r.geldiGun) || 0), 0);
    const totalPayroll = monthRecords.reduce((sum, r) => sum + roundMoney(r.netMaas || 0), 0);
    // An unpaid salary stays owed when the month changes.
    const pending = getDBArray('personelPuantajlari').filter(r => !r.odendi).reduce((sum, r) => sum + roundMoney(r.netMaas || 0), 0);

    const setText = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };
    setText('personnel-stat-active', String(activeCount));
    setText('personnel-stat-workdays', String(workDays));
    setText('personnel-stat-payroll', formatCurrency(totalPayroll));
    setText('personnel-stat-pending', formatCurrency(pending));
}

function renderPersonnel() {
    const tbody = document.getElementById('personnel-tbody');
    const thead = document.getElementById('personnel-table-head');
    if (!tbody || !thead) return;

    renderPersonnelStats();
    const isPayroll = personnelTabFilter === 'payroll';
    const title = document.getElementById('personnel-list-title');
    const subtitle = document.getElementById('personnel-list-subtitle');
    if (title) title.textContent = isPayroll ? 'Maaş ve Çalışma Günleri' : 'Personel Listesi';
    if (subtitle) subtitle.textContent = isPayroll
        ? 'Seçilen tarih aralığındaki maaş, izin, eksik gün ve ödeme kayıtları.'
        : 'Personel bilgileri ve son maaş durumları.';

    const rows = applyListSort('personnel', getPersonnelRowsForUI(), {
        period: item => parseTRDate(monthToReportDate(item.donem || getLatestPayrollForPersonel(item.id)?.donem || '')),
        person: item => item.personel?.ad || item.ad || getPersonelDisplayName(item.personelId) || '',
        attendance: item => (Number(item.geldiGun) || 0) - (Number(item.eksikGun) || 0),
        salary: item => Number(item.netMaas ?? item.maas) || 0,
        status: item => Object.hasOwn(item, 'odendi') ? (item.odendi ? 'Ödendi' : 'Bekliyor') : (item.durum || ''),
        phone: item => item.tel || '',
        role: item => item.personel?.gorev || item.gorev || ''
    });
    window.pagePersonnel = window.pagePersonnel || 1;
    const itemsPerPage = getListPageSize('personnel');
    const totalPages = Math.ceil(rows.length / itemsPerPage) || 1;
    if (window.pagePersonnel > totalPages) window.pagePersonnel = totalPages;
    if (window.pagePersonnel < 1) window.pagePersonnel = 1;
    const paginated = rows.slice((window.pagePersonnel - 1) * itemsPerPage, window.pagePersonnel * itemsPerPage);

    const pageInfo = document.getElementById('personnel-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pagePersonnel, totalPages, rows.length, itemsPerPage);
    const prev = document.getElementById('btn-personnel-prev');
    const next = document.getElementById('btn-personnel-next');
    if (prev) prev.disabled = window.pagePersonnel <= 1;
    if (next) next.disabled = window.pagePersonnel >= totalPages;

    if (isPayroll) {
        thead.innerHTML = `
            <tr>
                <th class="selection-cell"><input type="checkbox" data-select-all="personnel" onchange="toggleVisibleReportSelection('personnel', this.checked)"></th>
                <th>Dönem</th>
                <th>Personel</th>
                <th>Gün / İzin / Eksik</th>
                <th>Net Maaş</th>
                <th>Durum</th>
                <th>İşlem</th>
            </tr>
        `;
        tbody.innerHTML = paginated.map(record => `
            <tr>
                ${renderSelectionCell('personnel', `payroll-${record.id}`)}
                <td><strong>${escapeHTML(formatMonthLabel(record.donem))}</strong><br><span class="dashboard-muted-text">${escapeHTML(record.tarih || '-')}</span></td>
                <td>${escapeHTML(record.personel?.ad || getPersonelDisplayName(record.personelId))}<br><span class="dashboard-muted-text">${escapeHTML(record.personel?.gorev || '-')}</span></td>
                <td>${record.geldiGun || 0} geldi / ${record.izinGun || 0} izin / ${record.eksikGun || 0} eksik</td>
                <td class="text-info" style="font-weight:700;">${formatCurrency(record.netMaas || 0)}</td>
                <td><span class="status-pill ${record.odendi ? 'completed' : 'pending'}">${record.odendi ? 'Ödendi' : 'Bekliyor'}</span></td>
                <td style="text-align:right;"><div class="table-actions">
                    <button class="btn btn-outline table-action-button" aria-label="Maaş kaydını düzenle" title="Düzenle" onclick="openPayrollModal('${record.id}')"><i class="fa-solid fa-pen" aria-hidden="true"></i> Düzenle</button>
                    <button class="btn btn-danger table-action-button" aria-label="Maaş kaydını sil" title="Sil" onclick="deletePuantaj('${record.id}')"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
                </div></td>
            </tr>
        `).join('') || renderTableEmptyState(7, 'Maaş kaydı bulunamadı.', 'Yeni bir maaş kaydı ekleyin ya da tarih filtresini değiştirin.', 'fa-calendar-check');
    } else {
        thead.innerHTML = `
            <tr>
                <th class="selection-cell"><input type="checkbox" data-select-all="personnel" onchange="toggleVisibleReportSelection('personnel', this.checked)"></th>
                <th>Personel</th>
                <th>Telefon</th>
                <th>Görev</th>
                <th>Maaş</th>
                <th>Son Maaş Kaydı</th>
                <th>İşlem</th>
            </tr>
        `;
        tbody.innerHTML = paginated.map(personel => {
            const latest = getLatestPayrollForPersonel(personel.id);
            return `
                <tr>
                    ${renderSelectionCell('personnel', `person-${personel.id}`)}
                    <td><strong>${escapeHTML(personel.ad || '-')}</strong><br><span class="dashboard-muted-text">${escapeHTML(personel.kodu || '')} ${personel.durum === 'Ayrıldı' ? ' / Ayrıldı' : ''}</span></td>
                    <td>${escapeHTML(personel.tel || '-')}</td>
                    <td>${escapeHTML(personel.gorev || '-')}<br><span class="dashboard-muted-text">${escapeHTML(personel.bolum || 'Bölüm belirtilmemiş')}</span></td>
                    <td>${escapeHTML(personel.maasTipi === 'gunluk' ? 'Günlük' : (personel.maasTipi === 'saatlik' ? 'Saatlik' : 'Aylık'))}<br><strong>${formatCurrency(personel.maas || 0)}</strong></td>
                    <td>${latest ? `${escapeHTML(formatMonthLabel(latest.donem))}<br><span class="dashboard-muted-text">${formatCurrency(latest.netMaas || 0)} / ${latest.odendi ? 'Ödendi' : 'Bekliyor'}</span>` : '<span class="dashboard-muted-text">Henüz kayıt yok</span>'}</td>
                    <td style="text-align:right;"><div class="table-actions">
                        <button class="btn btn-outline table-action-button" aria-label="Maaş kaydı ekle" title="Maaş kaydı ekle" onclick="openPayrollModal('', '${personel.id}')"><i class="fa-solid fa-calendar-plus" aria-hidden="true"></i> Maaş Kaydı</button>
                        <button class="btn btn-outline table-action-button" aria-label="Personel kaydını düzenle" title="Düzenle" onclick="openPersonnelModal('${personel.id}')"><i class="fa-solid fa-pen" aria-hidden="true"></i> Düzenle</button>
                        <button class="btn btn-danger table-action-button" aria-label="Personel kaydını sil" title="Sil" onclick="deletePersonel('${personel.id}')"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
                    </div></td>
                </tr>
            `;
        }).join('') || renderTableEmptyState(7, 'Personel kaydı bulunamadı.', 'Aramayı temizleyin veya yeni bir personel ekleyin.', 'fa-user-plus');
    }
    updateReportSelectionUI('personnel');
    populatePayrollPersonelOptions(document.getElementById('input-puantaj-personel')?.value || '');
    enhanceSortableTableHeaders('personnel');
}

window.prevPersonnelPage = function() {
    if (window.pagePersonnel > 1) {
        window.pagePersonnel--;
        renderPersonnel();
    }
};

window.nextPersonnelPage = function() {
    window.pagePersonnel = (window.pagePersonnel || 1) + 1;
    renderPersonnel();
};

function printPayrollStatement(rowId) {
    const recordId = String(rowId).replace('payroll-', '');
    const record = getDBArray('personelPuantajlari').find(r => String(r.id) === String(recordId));
    if (!record) return alert('Yazdırılacak maaş kaydı bulunamadı.');
    const personel = getPersonelById(record.personelId);
    const calc = getPayrollCalculationFromRecord(record);
    // Older records lack the saved wage; show the current one only when it reproduces the paid amount.
    const savedBasis = record.bazUcret !== undefined && record.bazUcret !== null
        ? { maas: record.bazUcret, maasTipi: record.maasTipi || personel?.maasTipi }
        : (personel && roundMoney(calculatePayroll(personel, record).net) === roundMoney(calc.net) ? personel : null);
    const wageTypeLabel = savedBasis?.maasTipi === 'gunluk' ? 'Günlük' : (savedBasis?.maasTipi === 'saatlik' ? 'Saatlik' : 'Aylık');
    const account = record.kasaId ? getDBArray('kasaHesaplari').find(item => String(item.id) === String(record.kasaId)) : null;
    const identity = [
        printableText(personel?.tcKimlikNo) ? `T.C. Kimlik No ${printableText(personel.tcKimlikNo)}` : '',
        printableText(personel?.sgkSicilNo) ? `SGK Sicil No ${printableText(personel.sgkSicilNo)}` : ''
    ].filter(Boolean);
    const overtimeAmount = roundMoney(calc.mesai || Math.max(0, (calc.ekOdeme || 0) - (calc.prim || 0)));
    const overtimeDetail = Number(record.mesaiSaat) > 0 && Number(record.mesaiSaatUcreti) > 0
        ? `${formatPrintQuantity(record.mesaiSaat)} saat × ${formatCurrency(record.mesaiSaatUcreti)}` : '';
    const contentHTML = `
        ${getPrintBrandHTML('Maaş Bordrosu', getPrintMetaHTML([
            ['Dönem', formatMonthLabel(record.donem)],
            ['Düzenleme', formatTRDate()],
            ['Durum', record.odendi ? 'Ödendi' : 'Bekliyor', true],
            ['Ödeme Tarihi', record.odendi ? record.odemeTarihi : '']
        ]), db.ayarlar, 'Personel')}
        <div class="document-intro-grid">
            <div class="document-card">
                <div class="document-card-label">Personel</div>
                <div class="document-card-value">${escapeHTML(personel?.ad || '-')}</div>
                ${printableText(personel?.gorev) ? `<div class="document-card-detail">${escapeHTML(printableText(personel.gorev))}</div>` : ''}
                ${identity.length ? `<div class="document-card-detail">${identity.map(escapeHTML).join(' · ')}</div>` : ''}
            </div>
            <div class="document-card document-reference">
                <div class="document-card-label">Ücret Bilgisi</div>
                <div class="document-card-value">${escapeHTML(savedBasis ? wageTypeLabel : 'Kayıtlı ücret')}</div>
                <div class="document-card-detail">${savedBasis ? `Baz ücret: ${escapeHTML(formatCurrency(savedBasis.maas || 0))}` : 'Bu dönemin baz ücreti kayıtta yok; tutarlar kayıttan alınmıştır.'}</div>
            </div>
        </div>
        <div class="section-heading"><h2>Çalışma Günleri</h2></div>
        <table class="payroll-attendance">
            <thead><tr><th>Geldiği Gün</th><th>İzin</th><th>Eksik</th><th>Fazla Mesai</th></tr></thead>
            <tbody><tr><td>${record.geldiGun || 0}</td><td>${record.izinGun || 0}</td><td>${record.eksikGun || 0}</td><td>${record.mesaiSaat || 0} saat</td></tr></tbody>
        </table>
        <div class="document-footer-grid">
            <div>
                <div class="status-note${record.odendi ? '' : ' is-pending'}">${record.odendi ? `Ödendi${record.odemeTarihi ? ` · ${escapeHTML(record.odemeTarihi)}` : ''}${account ? ` · ${escapeHTML(account.ad)}` : ''}` : 'Ödeme bekliyor'}</div>
                ${record.not ? `<div class="document-note" style="margin-top:10px"><span class="document-note-title">Not</span>${escapeHTML(record.not)}</div>` : ''}
            </div>
            <div class="totals-block">
            <table class="totals-panel" aria-label="Bordro tutar özeti">
                <tbody>
                    <tr><td>Brüt Maaş</td><td>${escapeHTML(formatCurrency(calc.brut))}</td></tr>
                    ${calc.kesinti ? `<tr class="discount-row"><td>Eksik Gün Kesintisi (${escapeHTML(record.eksikGun || 0)} gün)</td><td>-${escapeHTML(formatCurrency(calc.kesinti))}</td></tr>` : ''}
                    ${calc.avans ? `<tr class="discount-row"><td>Avans / Kesinti</td><td>-${escapeHTML(formatCurrency(calc.avans))}</td></tr>` : ''}
                    ${overtimeAmount ? `<tr><td>Fazla Mesai${overtimeDetail ? ` (${escapeHTML(overtimeDetail)})` : ''}</td><td>${escapeHTML(formatCurrency(overtimeAmount))}</td></tr>` : ''}
                    ${calc.prim ? `<tr><td>Prim</td><td>${escapeHTML(formatCurrency(calc.prim))}</td></tr>` : ''}
                    <tr class="total-row"><td>Net Ödenecek</td><td>${escapeHTML(formatCurrency(calc.net))}</td></tr>
                </tbody>
            </table>
            ${getPrintAmountWordsHTML(calc.net)}
            </div>
        </div>
        <div class="signature-grid" aria-label="Bordro imza alanları">
            <div class="signature-box">Personel<br>Ad Soyad / İmza</div>
            <div class="signature-box">İşveren Yetkilisi<br>Ad Soyad / İmza</div>
        </div>
    `;
    openPrintPreview('Personel Maaş Bordrosu', contentHTML, `
        .payroll-attendance { table-layout: fixed; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
        .payroll-attendance th, .payroll-attendance td { text-align: center; }
        .payroll-attendance td { border-bottom: 0; font-size: 11px; font-weight: 600; }
        .status-note.is-pending { border-left-color: #b7791f; background: #fff8eb; color: #8a5a12; }
    `);
}

function renderExpenses() {
    try {
        const tbody = document.getElementById('expenses-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        const giderler = getFilteredExpensesForReport();
        const reversedGiderler = applyListSort('expenses', [...giderler].reverse(), {
            date: item => parseTRDate(item.tarih || ''),
            category: item => item.kategori || '',
            description: item => item.aciklama || '',
            amount: item => Number(item.tutar) || 0
        });

        // Sayfalama (Pagination) - Giderler
        window.pageExpenses = window.pageExpenses || 1;
        const itemsPerPage = getListPageSize('expenses');
        const totalPages = Math.ceil(reversedGiderler.length / itemsPerPage) || 1;
        
        if (window.pageExpenses > totalPages) window.pageExpenses = totalPages;
        if (window.pageExpenses < 1) window.pageExpenses = 1;

        const startIndex = (window.pageExpenses - 1) * itemsPerPage;
        const paginatedItems = reversedGiderler.slice(startIndex, startIndex + itemsPerPage);

        // Update pagination UI
        const pageInfo = document.getElementById('expenses-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageExpenses, totalPages, reversedGiderler.length, itemsPerPage);

        const btnPrev = document.getElementById('btn-expenses-prev');
        const btnNext = document.getElementById('btn-expenses-next');
        
        if (btnPrev) btnPrev.disabled = window.pageExpenses <= 1;
        if (btnNext) btnNext.disabled = window.pageExpenses >= totalPages;

        if (paginatedItems.length === 0) {
            tbody.innerHTML = renderTableEmptyState(6, 'Henüz gider kaydı yok.', 'Yeni bir gider eklediğinizde burada listelenecek.', 'fa-receipt');
        } else {
            paginatedItems.forEach(g => {
                const katBadge = getCategoryBadge(g.kategori);
                tbody.innerHTML += `<tr>
                    ${renderSelectionCell('expenses', g.id)}
                    <td>${escapeHTML(g.tarih || '-')}</td>
                    <td>${katBadge}</td>
                    <td>${escapeHTML(g.aciklama || '-')}${g.belgeNo ? `<br><span class="dashboard-muted-text">${escapeHTML(g.belgeNo)}</span>` : ''}${renderAttachmentBadge(g)}</td>
                    <td class="text-alert">${formatCurrency(g.tutar)}</td>
                    <td><div class="table-actions destructive-actions">
                        ${g.kaynak === 'personel-maas' ? '' : `<button class="btn btn-outline table-action-button" aria-label="Gider kaydını düzenle" title="Düzenle" onclick="openGiderModal(${g.id})"><i class="fa-solid fa-pen" aria-hidden="true"></i> Düzenle</button>`}
                        <button class="btn btn-danger table-action-button" aria-label="Gider kaydını sil" title="Sil" onclick="deleteGider(${g.id})"><i class="fa-solid fa-trash" aria-hidden="true"></i> Sil</button>
                    </div></td>
                </tr>`;
            });
        }
        updateReportSelectionUI('expenses');
    } catch (e) {
        console.error("renderExpenses error:", e);
    }

    try {
        const giderler = getFilteredExpensesForReport();

        const now = new Date();
        const thisMonth = now.getMonth();
        const thisYear = now.getFullYear();

        const ayGider = giderler.filter(g => {
            if(!g.tarih) return false;
            const parts = g.tarih.split('.');
            if (parts.length < 3) return false;
            const d = new Date(parts[2], parts[1] - 1, parts[0]);
            return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
        }).reduce((acc, g) => acc + (g.tutar || 0), 0);

        // Payroll writes its expenses as 'Personel Maaşı'; older manual entries may say just 'Personel'.
        const personelGider = giderler.filter(g => ['Personel', 'Personel Maaşı'].includes(g.kategori)).reduce((acc, g) => acc + (g.tutar || 0), 0);
        const toplamGider = giderler.reduce((acc, g) => acc + (g.tutar || 0), 0);

        const statMonth = document.getElementById('expense-stat-month');
        const statPersonel = document.getElementById('expense-stat-personel');
        const statTotal = document.getElementById('expense-stat-total');
        if (statMonth) statMonth.textContent = formatCurrency(ayGider);
        if (statPersonel) statPersonel.textContent = formatCurrency(personelGider);
        if (statTotal) statTotal.textContent = formatCurrency(toplamGider);
    } catch(e) {
        console.error("renderExpenses error:", e);
    }
}

function getCategoryBadge(kategori) {
    const icons = {
        'Personel': 'fa-user',
        'Elektrik': 'fa-bolt',
        'Su': 'fa-droplet',
        'Doğalgaz': 'fa-fire',
        'Kira': 'fa-building',
        'Muhasebe': 'fa-calculator',
        'Yakıt': 'fa-gas-pump',
        'Bakım': 'fa-wrench',
        'Vergi': 'fa-file-invoice',
        'Diğer': 'fa-tag'
    };
    const icon = icons[kategori] || 'fa-tag';
    return `<span class="badge warning"><i class="fa-solid ${icon}"></i> ${escapeHTML(kategori)}</span>`;
}

function calculateExpenseTax(amount, type, rate) {
    const value = Math.max(0, roundMoney(amount || 0));
    const taxRate = type === 'yok' ? 0 : Math.max(0, Math.min(100, Number(rate) || 0));
    if (type === 'haric') {
        const tax = roundMoney(value * taxRate / 100);
        return { matrah: value, kdvTutari: tax, toplam: roundMoney(value + tax), kdvOrani: taxRate };
    }
    if (type === 'dahil' && taxRate > 0) {
        const matrah = roundMoney(value / (1 + taxRate / 100));
        return { matrah, kdvTutari: roundMoney(value - matrah), toplam: value, kdvOrani: taxRate };
    }
    return { matrah: value, kdvTutari: 0, toplam: value, kdvOrani: 0 };
}

window.updateExpenseTaxPreview = function() {
    const amount = Number(document.getElementById('input-gider-tutar')?.value || 0);
    const type = document.getElementById('input-gider-kdv-tipi')?.value || 'dahil';
    const rate = Number(document.getElementById('input-gider-kdv-orani')?.value || 0);
    const result = calculateExpenseTax(amount, type, rate);
    const values = [['gider-preview-matrah', result.matrah], ['gider-preview-kdv', result.kdvTutari], ['gider-preview-total', result.toplam]];
    values.forEach(([id, value]) => { const el = document.getElementById(id); if (el) el.textContent = formatCurrency(value); });
    return result;
};

window.saveGider = function() {
    const unlock = beginModalSubmit('modal-gider');
    if (!unlock) return;
    try {
        const id = document.getElementById('input-gider-id')?.value || '';
        const existing = id ? getDBArray('giderler').find(item => String(item.id) === String(id)) : null;
        if (existing?.kaynak === 'personel-maas') return alert('Maaş gideri Personel bölümünden düzenlenmelidir.');
        const kategori = plainText(document.getElementById('input-gider-kategori').value);
        const aciklama = plainText(document.getElementById('input-gider-aciklama').value);
        const belgeTutari = Number(document.getElementById('input-gider-tutar').value);
        const kasaId = document.getElementById('input-gider-kasa')?.value || '';
        const tarihInput = document.getElementById('input-gider-tarih')?.value || '';
        const cariId = document.getElementById('input-gider-cari')?.value || '';
        const belgeNo = plainText(document.getElementById('input-gider-belge-no')?.value || '');
        const kdvTipi = document.getElementById('input-gider-kdv-tipi')?.value || 'dahil';
        const tax = updateExpenseTaxPreview();

        if (!validateModalFields('modal-gider', [
            { id: 'input-gider-tarih', test: value => !!value, message: 'İşlem tarihini seçin.' },
            { id: 'input-gider-kategori', test: value => !!plainText(value), message: 'Kategori zorunludur; uygun değilse “Diğer” yazın.' },
            { id: 'input-gider-tutar', test: value => Number(value) > 0, message: 'Sıfırdan büyük geçerli bir tutar girin.' },
            { id: 'input-gider-kasa', test: value => getDBArray('kasaHesaplari').some(kasa => kasa.id == value), message: 'Ödeme yapılan kasa veya bankayı seçin.' },
            { id: 'input-gider-kasa', test: value => !getDBArray('kasaHesaplari').some(kasa => kasa.id == value) || !getCashAccountBlockReason(value), message: getCashAccountBlockReason(kasaId) || 'Aktif bir kasa/banka hesabı seçin.' }
        ])) return;
        const previousCashBlock = existing?.kasaHareketId ? getCashMovementBlockReason(existing.kasaHareketId) : '';
        if (previousCashBlock) return alert(`Giderin eski ödemesi geri alınamıyor. ${previousCashBlock}`);
        if (!Number.isFinite(belgeTutari) || tax.toplam <= 0) return;
        const selectedFile = document.getElementById('input-gider-ek')?.files?.[0];
        if (selectedFile && selectedFile.size > MAX_ATTACHMENT_SIZE) return setFieldError('input-gider-ek', 'Dosya en fazla 10 MB olabilir.');
        const newAttachment = getAttachmentFromInputs('input-gider-ek', 'input-gider-ek-not');
        const ek = existing?.ek && !selectedFile
            ? { ...existing.ek, note: plainText(document.getElementById('input-gider-ek-not')?.value || existing.ek.note || '') }
            : (newAttachment || existing?.ek || null);
        const oldAmount = roundMoney(existing?.tutar || 0);

        const gider = existing || { id: createRecordId() };
        if (existing?.kasaHareketId && !reverseCashMovement(existing.kasaHareketId, `Gider güncellendi: ${existing.aciklama || existing.kategori || ''}`)) throw new Error('Giderin eski kasa/banka hareketi geri alınamadı.');
        Object.assign(gider, {
            tarih: toTRDateFromInput(tarihInput),
            kategori,
            aciklama,
            belgeNo,
            belgeTutari: roundMoney(belgeTutari),
            kdvTipi,
            kdvOrani: tax.kdvOrani,
            matrah: tax.matrah,
            kdvTutari: tax.kdvTutari,
            tutar: tax.toplam,
            kasaId,
            cariId: cariId || null,
            cariAdi: cariId ? (findCariByReference(cariId)?.adi || '') : '',
            ek
        });
        const cashMovement = addCashMovement(kasaId, {
            tip: 'cikis', tutar: gider.tutar,
            aciklama: `${kategori} - ${aciklama || belgeNo || 'Gider ödemesi'}`,
            kaynak: 'gider', refId: gider.id,
            tarih: `${gider.tarih} 00:00`
        });
        if (!cashMovement) throw new Error('Gider ödemesi kasa/banka hesabına yazılamadı.');
        gider.kasaHareketId = cashMovement.id;
        if (!existing && pendingFixedExpense) Object.assign(gider, pendingFixedExpense);
        if (!existing) db.giderler.push(gider);
        scheduleAttachmentArchive(ek, 'Giderler', gider.cariAdi || kategori);
        addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Gider', gider.id, `${kategori} / ${formatCurrency(gider.tutar)}`);
        saveDB();
        pendingFixedExpense = null;
        closeModal('modal-gider');
        renderExpenses();
        resetAttachmentInputs('input-gider-ek', 'input-gider-ek-not');
        showImpactSummary(existing ? 'Gider güncellendi' : 'Gider kaydedildi', [
            { label: 'Kasa', value: oldAmount - gider.tutar },
            { label: 'Gider', value: gider.tutar - oldAmount }
        ], { message: `${kategori}${aciklama ? ` / ${aciklama}` : ''}` });
    } catch(e) {
        alert('Gider kaydedilirken hata oluştu: ' + e.message);
    } finally {
        unlock();
    }
}

window.openGiderModal = function(id = '') {
    const gider = id ? getDBArray('giderler').find(item => String(item.id) === String(id)) : null;
    if (gider?.kaynak === 'personel-maas') return alert('Maaş gideri Personel bölümünden düzenlenmelidir.');
    pendingFixedExpense = null;
    populateKasaOptions(gider?.kasaId || '');
    const cariSelect = document.getElementById('input-gider-cari');
    if (cariSelect) {
        cariSelect.innerHTML = '<option value="">Cari bağlantısı yok</option>' + getDBArray('cariler').filter(c => (!c.isPasif || String(c.id) === String(gider?.cariId || '')) && c.systemRole !== 'retail').map(c => `<option value="${c.id}">${escapeHTML(c.adi)} (${escapeHTML(c.kodu || '-')})</option>`).join('');
    }
    const set = (idValue, value) => { const el = document.getElementById(idValue); if (el) el.value = value ?? ''; };
    set('input-gider-id', gider?.id || '');
    set('input-gider-tarih', gider?.tarih ? toDateInputValue(parseTRDate(gider.tarih)) : toDateInputValue(new Date()));
    set('input-gider-belge-no', gider?.belgeNo || '');
    set('input-gider-kategori', gider?.kategori || '');
    set('input-gider-tutar', gider?.belgeTutari ?? gider?.tutar ?? '');
    set('input-gider-aciklama', gider?.aciklama || '');
    set('input-gider-kasa', gider?.kasaId || '');
    set('input-gider-cari', gider?.cariId || '');
    set('input-gider-kdv-tipi', gider?.kdvTipi || 'dahil');
    set('input-gider-kdv-orani', gider?.kdvOrani ?? 20);
    resetAttachmentInputs('input-gider-ek', 'input-gider-ek-not');
    set('input-gider-ek-not', gider?.ek?.note || '');
    const title = document.querySelector('#modal-gider h3');
    if (title) title.textContent = gider ? 'Gider Düzenle' : 'Gider Ekle';
    const label = document.getElementById('gider-submit-label');
    if (label) label.textContent = gider ? 'Gideri Güncelle' : 'Gideri Kaydet';
    updateExpenseTaxPreview();
    refreshDateInputDisplay();
    openModal('modal-gider');
};

window.prevExpensesPage = function() {
    if (window.pageExpenses > 1) {
        window.pageExpenses--;
        renderExpenses();
    }
}

window.nextExpensesPage = function() {
    window.pageExpenses = (window.pageExpenses || 1) + 1;
    renderExpenses();
}

window.deleteGider = function(id) {
    const gider = getDBArray('giderler').find(item => item.id === id);
    if (!gider) return alert('Gider kaydı bulunamadı.');
    if (gider.kaynak === 'personel-maas') return alert('Maaş gideri Personel > Maaş / Çalışma Günleri bölümünden düzenlenmeli veya silinmelidir.');
    const accountBlock = gider.kasaHareketId ? getCashMovementBlockReason(gider.kasaHareketId) : '';
    if (accountBlock) return alert(accountBlock);
    confirmAction('Bu gider kaydı silinsin mi? Kasa/banka çıkışı geri alınacak.', () => {
        if (!getDBArray('giderler').includes(gider)) return alert('Bu gider daha önce kaldırıldı.');
        if (gider.kasaHareketId && !reverseCashMovement(gider.kasaHareketId, `Gider silindi: ${gider.aciklama || gider.kategori || ''}`)) {
            return alert('Kasa/banka hareketi geri alınamadığı için gider silinmedi.');
        }
        addAuditLog('Silindi', 'Gider', gider.id, `${gider.kategori || ''} / ${formatCurrency(gider.tutar)}`);
        db.giderler = db.giderler.filter(g => g.id !== id);
        saveDB();
        renderExpenses();
        showImpactSummary('Gider silindi', [
            { label: 'Gider', value: -gider.tutar },
            { label: 'Kasa', value: gider.tutar }
        ], { message: 'Gider ve bağlı kasa hareketi düzeltildi.' });
    }, { title: 'Gider Kaydını Sil', confirmLabel: 'Gideri Sil' });
}
