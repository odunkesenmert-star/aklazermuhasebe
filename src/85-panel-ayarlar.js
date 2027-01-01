// AK LAZER ERP — Gösterge paneli, istatistik pencereleri, bildirimler, ayarlar, arama, menü, sürüm kontrolü, hesap kontrolü.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

function getDocumentSettings(settings = db?.ayarlar) {
    const saved = settings?.belge && typeof settings.belge === 'object' && !Array.isArray(settings.belge) ? settings.belge : {};
    const text = (value, fallback = '') => typeof value === 'string' ? plainText(value) : fallback;
    const conditions = (value, fallback) => typeof value === 'string'
        ? value.split(/\r?\n/).map(plainText).filter(Boolean).slice(0, 8).join('\n')
        : fallback;
    const days = Number(saved.teklifGecerlilikGun);
    return {
        bankaAdi: text(saved.bankaAdi, DEFAULT_DOCUMENT_SETTINGS.bankaAdi),
        hesapSahibi: text(saved.hesapSahibi, DEFAULT_DOCUMENT_SETTINGS.hesapSahibi),
        iban: text(saved.iban, DEFAULT_DOCUMENT_SETTINGS.iban),
        teklifGecerlilikGun: Number.isSafeInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_DOCUMENT_SETTINGS.teklifGecerlilikGun,
        teslimSuresi: text(saved.teslimSuresi),
        teslimSekli: text(saved.teslimSekli),
        odemeSekli: text(saved.odemeSekli),
        hazirlayan: text(saved.hazirlayan),
        teklifKosullari: conditions(saved.teklifKosullari, DEFAULT_DOCUMENT_SETTINGS.teklifKosullari),
        makineTeklifKosullari: conditions(saved.makineTeklifKosullari, DEFAULT_DOCUMENT_SETTINGS.makineTeklifKosullari)
    };
}

window.openAyarlarModal = function() {
    document.getElementById('input-ayar-firma').value = db.ayarlar.firmaAdi || '';
    document.getElementById('input-ayar-tel').value = db.ayarlar.telefon || '';
    document.getElementById('input-ayar-adres').value = db.ayarlar.adres || '';
    const documentSettings = getDocumentSettings();
    [
        ['input-ayar-eposta', db.ayarlar.eposta], ['input-ayar-web', db.ayarlar.web],
        ['input-ayar-vergi-dairesi', db.ayarlar.vergiDairesi], ['input-ayar-vergi-no', db.ayarlar.vergiNo],
        ['input-belge-banka', documentSettings.bankaAdi], ['input-belge-hesap-sahibi', documentSettings.hesapSahibi],
        ['input-belge-iban', documentSettings.iban], ['input-belge-gecerlilik', documentSettings.teklifGecerlilikGun],
        ['input-belge-hazirlayan', documentSettings.hazirlayan], ['input-belge-teslim-suresi', documentSettings.teslimSuresi],
        ['input-belge-odeme', documentSettings.odemeSekli], ['input-belge-teslim-sekli', documentSettings.teslimSekli],
        ['input-belge-kosullar', documentSettings.teklifKosullari],
        ['input-belge-makine-kosullar', documentSettings.makineTeklifKosullari]
    ].forEach(([id, value]) => { const el = document.getElementById(id); if (el) el.value = value ?? ''; });
    renderReadyItemSettings();
    const numbering = mergeNumberingSettings(db.ayarlar.numaralandirma);
    [
        ['input-num-hareket-prefix', 'hareket'],
        ['input-num-satis-prefix', 'hizliSatis'],
        ['input-num-kesim-prefix', 'sacKesim'],
        ['input-num-cari-prefix', 'cari'],
        ['input-num-stok-prefix', 'stok'],
        ['input-num-teklif-prefix', 'teklif'],
        ['input-num-bilgi-fisi-prefix', 'bilgiFisi'],
        ['input-num-isemri-prefix', 'isEmri'],
        ['input-num-fatura-prefix', 'fatura'],
        ['input-num-ceksenet-prefix', 'cekSenet'],
        ['input-num-vade-prefix', 'odemePlani'],
        ['input-num-kasa-prefix', 'kasa']
    ].forEach(([inputId, type]) => {
        const el = document.getElementById(inputId);
        if (el) el.value = numbering[type]?.prefix || '';
    });
    const profitability = getProfitabilitySettings();
    const machineCostInput = document.getElementById('input-ayar-makine-dakika-maliyeti');
    const laborCostInput = document.getElementById('input-ayar-iscilik-saat-maliyeti');
    const inboxInput = document.getElementById('input-ayar-gelen-kayit');
    if (inboxInput) inboxInput.checked = db.ayarlar?.gelenKayitSormadan === true;
    const materialMarginInput = document.getElementById('input-ayar-malzeme-kar');
    if (materialMarginInput) materialMarginInput.value = profitability.malzemeKarOrani;
    if (machineCostInput) machineCostInput.value = profitability.makineDakikaMaliyeti;
    if (laborCostInput) laborCostInput.value = profitability.iscilikSaatMaliyeti;
    const resetInput = document.getElementById('input-safe-reset');
    const resetButton = document.getElementById('btn-safe-reset');
    if (resetInput) resetInput.value = '';
    if (resetButton) resetButton.disabled = true;
    renderUpdateState();
    renderNumberingExamples();
    setSettingsTab('company');
    openModal('modal-ayarlar');
}

window.setSettingsTab = function(tab = 'company') {
    const validTab = ['company', 'documents', 'items', 'numbering', 'backup', 'update'].includes(tab) ? tab : 'company';
    if (validTab === 'backup') refreshBackupStatus();
    document.querySelectorAll('#modal-ayarlar .settings-tab').forEach(button => {
        const active = button.id === `settings-tab-${validTab}`;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
        button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('#modal-ayarlar .settings-panel').forEach(panel => {
        const active = panel.id === `settings-panel-${validTab}`;
        panel.classList.toggle('active', active);
        panel.hidden = !active;
    });
    const footer = document.querySelector('#modal-ayarlar .settings-modal-footer');
    if (footer) footer.hidden = validTab === 'backup' || validTab === 'update';
};

window.saveAyarlar = function() {
    const firmaAdi = document.getElementById('input-ayar-firma').value || 'Firma Adı';
    const tel = document.getElementById('input-ayar-tel').value || '';
    const adres = document.getElementById('input-ayar-adres').value || '';
    const makineDakikaMaliyeti = Number(document.getElementById('input-ayar-makine-dakika-maliyeti')?.value || 0);
    const iscilikSaatMaliyeti = Number(document.getElementById('input-ayar-iscilik-saat-maliyeti')?.value || 0);
    const malzemeKarOrani = Number(document.getElementById('input-ayar-malzeme-kar')?.value || 0);
    if (!Number.isFinite(malzemeKarOrani) || malzemeKarOrani < 0 || malzemeKarOrani > 1000) {
        setSettingsTab('company');
        return alert('Malzeme kâr oranı %0 ile %1000 arasında olmalıdır.');
    }
    if (![makineDakikaMaliyeti, iscilikSaatMaliyeti].every(Number.isFinite) || makineDakikaMaliyeti < 0 || iscilikSaatMaliyeti < 0) {
        return alert('Makine ve işçilik maliyetleri negatif olamaz.');
    }

    if ([...document.querySelectorAll('[id^="input-num-"]')].some(el => !/^[A-Z][A-Z0-9]{0,11}$/.test(el.value.trim().toUpperCase()))) return alert('Kod ön ekleri 1–12 harf/rakam olmalı ve harfle başlamalıdır.');
    const fieldValue = id => plainText(document.getElementById(id)?.value || '');
    const eposta = fieldValue('input-ayar-eposta');
    const vergiNo = fieldValue('input-ayar-vergi-no');
    const iban = fieldValue('input-belge-iban').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
    const gecerlilikGun = Number(document.getElementById('input-belge-gecerlilik')?.value || DEFAULT_DOCUMENT_SETTINGS.teklifGecerlilikGun);
    if (eposta && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eposta)) { setSettingsTab('company'); return alert('Geçerli bir e-posta adresi girin.'); }
    if (vergiNo && !/^\d{10,11}$/.test(vergiNo)) { setSettingsTab('company'); return alert('Vergi numarası 10, T.C. kimlik numarası 11 rakam olmalıdır.'); }
    if (iban && !/^TR\d{24}$/.test(iban)) { setSettingsTab('documents'); return alert('IBAN TR ile başlayan 26 karakter olmalıdır.'); }
    if (!Number.isSafeInteger(gecerlilikGun) || gecerlilikGun < 1 || gecerlilikGun > 365) { setSettingsTab('documents'); return alert('Teklif geçerlilik süresi 1 ile 365 gün arasında olmalıdır.'); }
    const kosullar = String(document.getElementById('input-belge-kosullar')?.value || '').split(/\r?\n/).map(plainText).filter(Boolean);
    if (kosullar.length > 8 || kosullar.some(item => item.length > 220)) { setSettingsTab('documents'); return alert('En fazla 8 teklif koşulu girin; her koşul en fazla 220 karakter olabilir.'); }
    const makineKosullar = String(document.getElementById('input-belge-makine-kosullar')?.value || '').split(/\r?\n/).map(plainText).filter(Boolean);
    if (makineKosullar.length > 8 || makineKosullar.some(item => item.length > 220)) { setSettingsTab('documents'); return alert('En fazla 8 makine teklifi koşulu girin; her koşul en fazla 220 karakter olabilir.'); }
    const hazirKalemler = readReadyItemSettings();
    if (hazirKalemler === null) return;
    const currentNumbering = mergeNumberingSettings(db.ayarlar?.numaralandirma);
    [
        ['input-num-hareket-prefix', 'hareket'],
        ['input-num-satis-prefix', 'hizliSatis'],
        ['input-num-kesim-prefix', 'sacKesim'],
        ['input-num-cari-prefix', 'cari'],
        ['input-num-stok-prefix', 'stok'],
        ['input-num-teklif-prefix', 'teklif'],
        ['input-num-bilgi-fisi-prefix', 'bilgiFisi'],
        ['input-num-isemri-prefix', 'isEmri'],
        ['input-num-fatura-prefix', 'fatura'],
        ['input-num-ceksenet-prefix', 'cekSenet'],
        ['input-num-vade-prefix', 'odemePlani'],
        ['input-num-kasa-prefix', 'kasa']
    ].forEach(([inputId, type]) => {
        const value = plainText(document.getElementById(inputId)?.value || '').toUpperCase();
        if (value) currentNumbering[type].prefix = value;
    });

    db.ayarlar = {
        ...db.ayarlar,
        firmaAdi,
        telefon: tel,
        adres,
        eposta,
        web: fieldValue('input-ayar-web'),
        vergiDairesi: fieldValue('input-ayar-vergi-dairesi'),
        vergiNo,
        belge: {
            bankaAdi: fieldValue('input-belge-banka'),
            hesapSahibi: fieldValue('input-belge-hesap-sahibi'),
            iban: iban ? iban.replace(/(.{4})/g, '$1 ').trim() : '',
            teklifGecerlilikGun: gecerlilikGun,
            teslimSuresi: fieldValue('input-belge-teslim-suresi'),
            teslimSekli: fieldValue('input-belge-teslim-sekli'),
            odemeSekli: fieldValue('input-belge-odeme'),
            hazirlayan: fieldValue('input-belge-hazirlayan'),
            teklifKosullari: kosullar.join('\n'),
            makineTeklifKosullari: makineKosullar.join('\n')
        },
        ...(hazirKalemler ? { hazirKalemler } : {}),
        numaralandirma: currentNumbering,
        karlilik: {
            makineDakikaMaliyeti: roundMoney(makineDakikaMaliyeti),
            iscilikSaatMaliyeti: roundMoney(iscilikSaatMaliyeti),
            malzemeKarOrani: roundMoney(malzemeKarOrani)
        }
    };
    addAuditLog('Güncellendi', 'Kârlılık Ayarları', 'ayarlar', `Makine/dk: ${formatCurrency(makineDakikaMaliyeti)}, İşçilik/saat: ${formatCurrency(iscilikSaatMaliyeti)}`);
    addAuditLog('Güncellendi', 'Belge Ayarları', 'ayarlar', `${db.ayarlar.belge.bankaAdi || 'Banka yok'} · Teklif geçerliliği ${gecerlilikGun} gün`);
    saveDB();
    applyQuoteTermDefaults();
    renderQuickQuoteItems();
    closeModal('modal-ayarlar');
}

window.openStatModal = function(type) {
    window.currentStatType = type;
    window.pageStatDetail = 1;
    window.currentStatData = [];

    const title = document.getElementById('stat-detail-title');
    const kicker = document.getElementById('stat-detail-kicker');
    const thead = document.getElementById('stat-detail-thead');
    if (!title || !thead) return;

    const searchInput = document.getElementById('stat-detail-search');
    if (searchInput) searchInput.value = '';

    if (type === 'gelir') {
        if (kicker) kicker.textContent = 'Para hareketleri';
        title.textContent = 'Toplam Gelir Detayları';
        thead.innerHTML = '<tr><th>Tarih</th><th>Firma</th><th>İşlem</th><th>Tutar</th></tr>';
        window.currentStatData = (db.islemler || []).filter(isActiveIncomeMovement).reverse();
    } else if (type === 'alacak') {
        if (kicker) kicker.textContent = 'Tutar dağılımı';
        title.textContent = 'Kimlerden Alacaklıyız?';
        thead.innerHTML = '<tr><th>Firma / Cari</th><th>İletişim</th><th>Durum</th><th>Alacağımız</th><th>İşlem</th></tr>';
        window.currentStatData = (db.cariler || [])
            .filter(c => Number(c.bakiye) > 0)
            .sort((a, b) => Number(b.bakiye) - Number(a.bakiye));
    } else if (type === 'borc') {
        if (kicker) kicker.textContent = 'Tutar dağılımı';
        title.textContent = 'Kimlere Borçluyuz?';
        thead.innerHTML = '<tr><th>Firma / Cari</th><th>İletişim</th><th>Durum</th><th>Borcumuz</th><th>İşlem</th></tr>';
        window.currentStatData = (db.cariler || [])
            .filter(c => Number(c.bakiye) < 0)
            .sort((a, b) => Math.abs(Number(b.bakiye)) - Math.abs(Number(a.bakiye)));
    } else if (type === 'teklif') {
        if (kicker) kicker.textContent = 'İş dağılımı';
        title.textContent = 'Onaylanan ve Bekleyen İşler';
        thead.innerHTML = '<tr><th>Müşteri</th><th>İş Tanımı</th><th>Tutar</th><th>Durum</th></tr>';
        window.currentStatData = (db.isEmirleri || []).filter(o => !['Teslim Edildi', 'İptal'].includes(o.durum)).reverse();
    } else if (type === 'teslimat_hepsi') {
        if (kicker) kicker.textContent = 'Teslimat geçmişi';
        title.textContent = 'Tüm Teslim Edilen İşler';
        thead.innerHTML = '<tr><th>Müşteri</th><th>İş Tanımı</th><th>Tarih</th><th>Tutar</th></tr>';
        window.currentStatData = (db.isEmirleri || []).filter(o => o.durum === 'Teslim Edildi').reverse();
    }

    const isBalanceDetail = type === 'alacak' || type === 'borc';
    const summary = document.getElementById('stat-detail-summary');
    const searchWrap = document.getElementById('stat-detail-search-wrap');
    if (searchWrap) searchWrap.hidden = !isBalanceDetail;
    if (summary) {
        summary.hidden = !isBalanceDetail;
        summary.classList.toggle('is-payable', type === 'borc');
    }
    if (isBalanceDetail) {
        const count = window.currentStatData.length;
        const total = window.currentStatData.reduce((sum, cari) => sum + Math.abs(Number(cari.bakiye) || 0), 0);
        const summaryIcon = document.getElementById('stat-detail-summary-icon');
        const summaryLabel = document.getElementById('stat-detail-summary-label');
        const summaryCount = document.getElementById('stat-detail-summary-count');
        const summaryTotal = document.getElementById('stat-detail-summary-total');
        if (summaryIcon) summaryIcon.innerHTML = `<i class="fa-solid ${type === 'borc' ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}" aria-hidden="true"></i>`;
        if (summaryLabel) summaryLabel.textContent = type === 'borc' ? 'Ödeme yapacağımız firmalar' : 'Tahsilat yapacağımız müşteriler';
        if (summaryCount) summaryCount.textContent = `${count} firma`;
        if (summaryTotal) summaryTotal.textContent = formatCurrency(total);
    }
    
    renderStatModal();
    openModal('modal-stat-detail');
}

window.renderStatModal = function() {
    const tbody = document.getElementById('stat-detail-tbody');
    const paginationContainer = document.getElementById('stat-detail-pagination-container');
    if (!tbody || !window.currentStatData) return;

    const isBalanceDetail = window.currentStatType === 'alacak' || window.currentStatType === 'borc';
    const search = isBalanceDetail
        ? String(document.getElementById('stat-detail-search')?.value || '').trim().toLocaleLowerCase('tr-TR')
        : '';
    const filteredData = search
        ? window.currentStatData.filter(cari => [cari.adi, codeSearchText(cari), cari.tel, cari.telefon]
            .some(value => String(value || '').toLocaleLowerCase('tr-TR').includes(search)))
        : window.currentStatData;
    const itemsPerPage = getListPageSize('stat-detail');
    const totalPages = Math.ceil(filteredData.length / itemsPerPage) || 1;
    
    if (window.pageStatDetail > totalPages) window.pageStatDetail = totalPages;
    if (window.pageStatDetail < 1) window.pageStatDetail = 1;

    const startIndex = (window.pageStatDetail - 1) * itemsPerPage;
    const paginatedItems = filteredData.slice(startIndex, startIndex + itemsPerPage);

    // Update UI
    if (filteredData.length > itemsPerPage) {
        if(paginationContainer) paginationContainer.style.display = 'flex';
        const pageInfo = document.getElementById('stat-detail-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageStatDetail, totalPages, filteredData.length, itemsPerPage);

        const btnPrev = document.getElementById('btn-stat-detail-prev');
        const btnNext = document.getElementById('btn-stat-detail-next');
        if (btnPrev) btnPrev.disabled = window.pageStatDetail <= 1;
        if (btnNext) btnNext.disabled = window.pageStatDetail >= totalPages;
    } else {
        if(paginationContainer) paginationContainer.style.display = 'none';
    }

    if (window.currentStatType === 'gelir') {
        tbody.innerHTML = paginatedItems.map(i => `
            <tr><td>${escapeHTML(i.tarih || '-')}</td><td>${escapeHTML(i.firma || '-')}</td><td>${escapeHTML(i.tip || '-')}</td><td class="text-info">${formatCurrency(i.tutar)}</td></tr>
        `).join('') || renderTableEmptyState(4, 'Gelir kaydı bulunamadı.', 'Para hareketleri oluştukça burada listelenecek.', 'fa-arrow-trend-up');
    } else if (isBalanceDetail) {
        const isPayable = window.currentStatType === 'borc';
        tbody.innerHTML = paginatedItems.map(c => `
            <tr class="stat-detail-account-row ${isPayable ? 'is-payable' : 'is-receivable'}">
                <td><strong>${escapeHTML(c.adi || '-')}</strong><span class="stat-detail-account-code">${escapeHTML(c.kodu || 'Cari kodu yok')}</span></td>
                <td>${c.tel || c.telefon
                    ? `<span class="stat-detail-contact"><i class="fa-solid fa-phone" aria-hidden="true"></i>${escapeHTML(c.tel || c.telefon)}</span>`
                    : '<span class="stat-detail-contact is-empty"><i class="fa-solid fa-phone-slash" aria-hidden="true"></i>Telefon yok</span>'}</td>
                <td><span class="status-pill ${isPayable ? 'error' : 'pending'}"><i class="fa-solid ${isPayable ? 'fa-calendar-day' : 'fa-clock'}" aria-hidden="true"></i>${isPayable ? 'Ödeme Bekliyor' : 'Tahsil Bekliyor'}</span></td>
                <td class="${isPayable ? 'text-alert' : 'text-success'} stat-detail-balance">${formatCurrency(Math.abs(Number(c.bakiye) || 0))}</td>
                <td><button type="button" class="btn btn-outline stat-detail-open-account" onclick="openAccountFromStat(${escapeJSStringForAttr(c.id)})"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>Cariyi Aç</button></td>
            </tr>
        `).join('') || renderTableEmptyState(5,
            search ? 'Aramanızla eşleşen cari bulunamadı.' : (isPayable ? 'Ödenecek cari bakiyesi bulunamadı.' : 'Tahsil edilecek cari bakiyesi bulunamadı.'),
            search ? 'Farklı bir firma adı, cari kodu veya telefon deneyin.' : 'Cari bakiyeleri değiştikçe liste otomatik güncellenecek.',
            isPayable ? 'fa-building-circle-exclamation' : 'fa-wallet');
    } else if (window.currentStatType === 'teklif') {
        tbody.innerHTML = paginatedItems.map(o => `
            <tr><td>${escapeHTML(o.customerName || '-')}</td><td>${escapeHTML(o.description || '-')}</td><td>${formatCurrency(o.total)}</td><td>${getOrderStatusBadge(o.durum)}</td></tr>
        `).join('') || renderTableEmptyState(4, 'Bekleyen iş bulunamadı.', 'Onaylanan teklifler bu listede görünecek.', 'fa-list-check');
    } else if (window.currentStatType === 'teslimat_hepsi') {
        tbody.innerHTML = paginatedItems.map(o => `
            <tr><td>${escapeHTML(o.customerName || '-')}</td><td>${escapeHTML(o.description || '-')}</td><td>${escapeHTML(o.tarih || '-')}</td><td>${formatCurrency(o.total)}</td></tr>
        `).join('') || renderTableEmptyState(4, 'Teslim edilen iş bulunamadı.', 'Tamamlanan teslimatlar burada listelenecek.', 'fa-truck-fast');
    }
}

window.filterStatDetails = function() {
    window.pageStatDetail = 1;
    renderStatModal();
}

window.openAccountFromStat = function(id) {
    closeModal('modal-stat-detail');
    openCariDetay(id);
}

window.prevStatPage = function() {
    if (window.pageStatDetail > 1) {
        window.pageStatDetail--;
        renderStatModal();
    }
}

window.nextStatPage = function() {
    window.pageStatDetail++;
    renderStatModal();
}

window.navigateTo = function(page, tab) {
    const navItem = document.querySelector(`[data-target="${page}"]`);
    if (navItem) navItem.click();
    if (tab) {
        setTimeout(() => setCariTab(tab), 100);
    }
};

function getTodayBounds() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setHours(23, 59, 59, 999);
    return { start, end };
}

function mergeDueAlerts(...alertGroups) {
    return {
        overdue: alertGroups.flatMap(group => group.overdue || []),
        today: alertGroups.flatMap(group => group.today || []),
        week: alertGroups.flatMap(group => group.week || [])
    };
}

function sumRecordsAmount(records) {
    return records.reduce((total, record) => total + (Number(record.tutar) || 0), 0);
}

let isStatsVisible = false;

let dashboardActivityTab = 'finance';

window.setDashboardActivityTab = function(tab) {
    const allowedTabs = ['finance', 'pending', 'delivered'];
    dashboardActivityTab = allowedTabs.includes(tab) ? tab : 'finance';

    allowedTabs.forEach(name => {
        const button = document.getElementById(`dashboard-tab-${name}`);
        const panel = document.getElementById(`dashboard-panel-${name}`);
        const isActive = name === dashboardActivityTab;
        if (button) {
            button.classList.toggle('active', isActive);
            button.setAttribute('aria-selected', isActive ? 'true' : 'false');
            button.tabIndex = isActive ? 0 : -1;
        }
        if (panel) {
            panel.hidden = !isActive;
            panel.classList.toggle('active', isActive);
        }
    });
};

window.handleDashboardActivityKey = function(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = ['finance', 'pending', 'delivered'];
    let index = tabs.indexOf(dashboardActivityTab);
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
    else index = (index - 1 + tabs.length) % tabs.length;
    event.preventDefault();
    setDashboardActivityTab(tabs[index]);
    document.getElementById(`dashboard-tab-${tabs[index]}`)?.focus();
};

window.toggleStats = function() {
    isStatsVisible = !isStatsVisible;
    const btn = document.getElementById('btn-toggle-stats');
    if (btn) {
        btn.innerHTML = isStatsVisible
            ? '<i class="fa-solid fa-eye" aria-hidden="true"></i> Gizle'
            : '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i> Göster';
        btn.setAttribute('aria-pressed', isStatsVisible ? 'true' : 'false');
        btn.setAttribute('aria-label', isStatsVisible ? 'Para tutarlarını gizle' : 'Para tutarlarını göster');
    }
    renderDashboard();
};

function renderDashboard() {
    renderBackupStatus();
    try {
        const dashboardDateLabel = document.getElementById('dashboard-date-label');
        let dashboardFormattedDate = '';
        if (dashboardDateLabel) {
            const formattedDate = new Intl.DateTimeFormat('tr-TR', {
                weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
            }).format(new Date());
            dashboardFormattedDate = `${formattedDate.charAt(0).toLocaleUpperCase('tr-TR')}${formattedDate.slice(1)}`;
            dashboardDateLabel.textContent = `${dashboardFormattedDate} · Bugünkü para ve iş durumu`;
        }
        const chartPeriod = document.getElementById('dashboard-chart-period');
        if (chartPeriod) chartPeriod.textContent = `${new Date().getFullYear()} · Aylık`;

        const incomeTransactions = (db.islemler || []).filter(isActiveIncomeMovement);
        const toplamGelir = incomeTransactions.reduce((acc, curr) => acc + curr.tutar, 0);

        const bekleyenAlacak = (db.cariler || []).reduce((acc, curr) => acc + (curr.bakiye > 0 ? curr.bakiye : 0), 0);
        const toplamBorc = (db.cariler || []).reduce((acc, curr) => acc + (curr.bakiye < 0 ? Math.abs(curr.bakiye) : 0), 0);
        const onayliIslerCount = (db.isEmirleri || []).filter(o => o.durum === 'Onaylandı' || OPEN_ORDER_STATUSES.includes(o.durum)).length;

        const elIncome = document.getElementById('dash-stat-income');
        const elReceivables = document.getElementById('dash-stat-receivables');
        const elOrders = document.getElementById('dash-stat-orders');
        const elDebt = document.getElementById('dash-stat-debt');

        if (elIncome) elIncome.textContent = isStatsVisible ? formatCurrency(toplamGelir) : '***';
        if (elReceivables) elReceivables.textContent = isStatsVisible ? formatCurrency(bekleyenAlacak) : '***';
        if (elOrders) elOrders.textContent = isStatsVisible ? onayliIslerCount : '***';
        if (elDebt) elDebt.textContent = isStatsVisible ? formatCurrency(toplamBorc) : '***';

        const dueAlerts = mergeDueAlerts(getCekSenetDueAlerts(), getPaymentPlanDueAlerts());
        const criticalStocks = getCriticalStockItems();
        const urgentOrders = getUrgentOrders();
        const urgentOrderCount = urgentOrders.late.length + urgentOrders.today.length;
        const fixedDue = getFixedExpensesDue();
        const debtAttention = getDebtAttention();
        const dashboardAlertMap = [
            ['dash-order-due-count', urgentOrderCount],
            ['dash-order-due-detail', [[urgentOrders.late.length, 'gecikti'], [urgentOrders.today.length, 'bugün yetişecek']].filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(' · ')],
            ['dash-due-overdue-count', dueAlerts.overdue.length],
            ['dash-due-overdue-amount', isStatsVisible ? formatCurrency(sumRecordsAmount(dueAlerts.overdue)) : '***'],
            ['dash-due-today-count', dueAlerts.today.length],
            ['dash-due-today-amount', isStatsVisible ? formatCurrency(sumRecordsAmount(dueAlerts.today)) : '***'],
            ['dash-due-week-count', dueAlerts.week.length],
            ['dash-due-week-amount', isStatsVisible ? formatCurrency(sumRecordsAmount(dueAlerts.week)) : '***'],
            ['dash-fixed-count', fixedDue.length],
            ['dash-fixed-detail', fixedDue.map(row => `${row.item.ad} ${row.state === 'late' ? 'günü geçti' : row.daysLeft === 0 ? 'bugün' : `${row.daysLeft} gün kaldı`}`).slice(0, 3).join(' · ') + (fixedDue.length > 3 ? ' …' : '')],
            ['dash-debt-count', debtAttention.count],
            ['dash-debt-detail', debtAttention.detail],
            ['dash-critical-stock-count', criticalStocks.length],
            ['dash-critical-stock-detail', getCriticalStockSummaryText(criticalStocks)]
        ];
        dashboardAlertMap.forEach(([id, value]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        });

        const alertStates = [
            ['dashboard-alert-orders', urgentOrderCount],
            ['dashboard-alert-overdue', dueAlerts.overdue.length],
            ['dashboard-alert-today', dueAlerts.today.length],
            ['dashboard-alert-week', dueAlerts.week.length],
            ['dashboard-alert-debts', debtAttention.count],
            ['dashboard-alert-fixed', fixedDue.length],
            ['dashboard-alert-stock', criticalStocks.length]
        ];
        renderQuoteFollowUpCard();
        const activeAlertCount = alertStates.reduce((count, [id, value]) => {
            const card = document.getElementById(id);
            if (card) card.hidden = value <= 0;
            return count + (value > 0 ? 1 : 0);
        }, 0);
        const clearState = document.getElementById('dashboard-alert-clear');
        if (clearState) clearState.hidden = activeAlertCount > 0;
        const attentionCount = document.getElementById('dashboard-attention-count');
        if (attentionCount) {
            attentionCount.textContent = activeAlertCount ? `${activeAlertCount} başlık` : 'Sorun yok';
            attentionCount.classList.toggle('has-alerts', activeAlertCount > 0);
        }
        if (dashboardDateLabel) {
            const alertSummary = activeAlertCount ? `${activeAlertCount} kritik başlık` : 'kritik başlık yok';
            dashboardDateLabel.textContent = `${dashboardFormattedDate} · ${onayliIslerCount} aktif iş · ${alertSummary}`;
        }
        const statusChip = document.getElementById('dashboard-status-chip');
        const statusText = document.getElementById('dashboard-status-text');
        if (statusChip) {
            statusChip.classList.toggle('has-alerts', activeAlertCount > 0);
            const statusIcon = statusChip.querySelector('i');
            if (statusIcon) statusIcon.className = activeAlertCount > 0
                ? 'fa-solid fa-circle-exclamation'
                : 'fa-solid fa-circle-check';
        }
        if (statusText) statusText.textContent = activeAlertCount ? `${activeAlertCount} öncelik var` : 'Akış dengede';

        updateDashboardChart();

        // Finansal İşlemler
        const tbody = document.getElementById('dashboard-tbody');
        if (tbody) {
            const recentTransactions = (db.islemler || []).slice(-5).reverse();
            tbody.innerHTML = recentTransactions.length ? recentTransactions.map(islem => {
                const isIncome = isIncomeMovement(islem);
                const badgeClass = isIncome ? 'success' : (String(islem.tip || '').includes('Fatura') ? 'warning' : 'info');
                const amountClass = isIncome ? 'text-info' : 'text-alert';
                return `
                <tr>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(islem.tarih || '-')}</span>
                        ${islem.faturaNo ? `<span class="dashboard-muted-text">${escapeHTML(islem.faturaNo)}</span>` : ''}
                    </td>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(islem.firma || '-')}</span>
                        ${islem.aciklama ? `<span class="dashboard-muted-text">${escapeHTML(islem.aciklama)}</span>` : ''}
                    </td>
                    <td><span class="badge ${badgeClass}">${escapeHTML(islem.tip || '-')}</span>${islem.movementNo ? '<br><small>'+escapeHTML(islem.movementNo)+'</small>' : ''}</td>
                    <td><span class="dashboard-amount ${amountClass}">${isStatsVisible ? formatCurrency(islem.tutar) : '***'}</span></td>
                </tr>
            `;
            }).join('') : `
                <tr>
                    <td colspan="4" class="dashboard-empty">
                        <i class="fa-solid fa-receipt"></i>
                        Henüz para hareketi yok.
                    </td>
                </tr>
            `;
        }

        // Bekleyen İş Emirleri
        const pendingTbody = document.getElementById('dashboard-pending-tbody');
        if (pendingTbody) {
            const pendingOrders = (db.isEmirleri || []).filter(o => OPEN_ORDER_STATUSES.includes(o.durum)).sort(compareOrdersByDue).slice(0, 5);
            pendingTbody.innerHTML = pendingOrders.length ? pendingOrders.map(o => `
                <tr>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(o.customerName || '-')}</span>
                        <span class="dashboard-muted-text">${escapeHTML(o.orderNo || 'İş emri')}</span>
                    </td>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(o.description || '-')}</span>
                        <span class="dashboard-muted-text">${isStatsVisible ? formatCurrency(o.total || 0) : '***'}</span>
                    </td>
                    <td>${getOrderStatusBadge(o.durum)}${getOrderDueHTML(o)}</td>
                </tr>
            `).join('') : `
                <tr>
                    <td colspan="3" class="dashboard-empty">
                        <i class="fa-solid fa-circle-check"></i>
                        Bekleyen iş yok.
                    </td>
                </tr>
            `;
        }

        // Son Teslim Edilenler
        const deliveredTbody = document.getElementById('dashboard-delivered-tbody');
        if (deliveredTbody) {
            const deliveredOrders = (db.isEmirleri || []).filter(o => o.durum === 'Teslim Edildi').slice(-5).reverse();
            deliveredTbody.innerHTML = deliveredOrders.length ? deliveredOrders.map(o => `
                <tr>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(o.customerName || '-')}</span>
                        <span class="dashboard-muted-text">${escapeHTML(o.orderNo || 'Teslim edilen iş')}</span>
                    </td>
                    <td>
                        <span class="dashboard-primary-text">${escapeHTML(o.description || '-')}</span>
                        <span class="dashboard-muted-text">${isStatsVisible ? formatCurrency(o.total || 0) : '***'}</span>
                    </td>
                    <td><span class="dashboard-primary-text">${escapeHTML(o.tarih || '-')}</span></td>
                </tr>
            `).join('') : `
                <tr>
                    <td colspan="3" class="dashboard-empty">
                        <i class="fa-solid fa-truck-fast"></i>
                        Teslimat yok.
                    </td>
                </tr>
            `;
        }
        setDashboardActivityTab(dashboardActivityTab);
    } catch (e) {
        console.error("Dashboard render error:", e);
    }
}

function renderHeader() {
    const firmaSpan = document.getElementById('header-firma-adi');
    const avatarImg = document.getElementById('header-avatar');
    if (firmaSpan && db.ayarlar) {
        firmaSpan.textContent = db.ayarlar.firmaAdi;
    }
    if (avatarImg && db.ayarlar) {
        avatarImg.src = APP_ICON_PATH;
        avatarImg.alt = db.ayarlar.firmaAdi || 'AK LAZER';
    }
}

function navigateToLinkedModule(moduleName, afterNavigate) {
    closeModal('modal-order-history');
    window.location.hash = moduleName;
    switchView(moduleName);
    setTimeout(() => afterNavigate?.(), 80);
}

let dashboardChart = null;

function updateDashboardChart() {
    const ctx = document.getElementById('dashboard-chart');
    if (!ctx) return;

    const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const currentMonth = new Date().getMonth();
    const labels = months.slice(0, currentMonth + 1);

    const incomeData = new Array(labels.length).fill(0);
    const expenseData = new Array(labels.length).fill(0);

    // Fill actual data from transactions
    getDBArray('islemler').forEach(i => {
        if (!i.tarih) return;
        const date = parseTRDate(i.tarih);
        const m = date.getMonth();
        if (!isNaN(m) && m <= currentMonth && date.getFullYear() === new Date().getFullYear() && isActiveIncomeMovement(i)) {
            incomeData[m] += Number(i.tutar) || 0;
        }
    });

    const giderler = getDBArray('giderler');
    giderler.forEach(g => {
        if (!g.tarih) return;
        const date = parseTRDate(g.tarih);
        const m = date.getMonth();
        if (!isNaN(m) && m <= currentMonth && date.getFullYear() === new Date().getFullYear()) {
            expenseData[m] += Number(g.tutar) || 0;
        }
    });

    const chartIncomeTotal = incomeData.reduce((sum, value) => sum + value, 0);
    const chartExpenseTotal = expenseData.reduce((sum, value) => sum + value, 0);
    const chartNetTotal = chartIncomeTotal - chartExpenseTotal;

    const incomeEl = document.getElementById('chart-income-total');
    const expenseEl = document.getElementById('chart-expense-total');
    const netEl = document.getElementById('chart-net-total');
    if (incomeEl) incomeEl.textContent = isStatsVisible ? formatCurrency(chartIncomeTotal) : '***';
    if (expenseEl) expenseEl.textContent = isStatsVisible ? formatCurrency(chartExpenseTotal) : '***';
    if (netEl) {
        netEl.textContent = isStatsVisible ? formatCurrency(chartNetTotal) : '***';
        netEl.style.color = chartNetTotal < 0 ? 'var(--alert)' : 'var(--secondary)';
    }

    const hasChartData = incomeData.some(value => value !== 0) || expenseData.some(value => value !== 0);
    const privacyState = document.getElementById('dashboard-chart-privacy');
    const emptyState = document.getElementById('dashboard-chart-empty');
    const chartA11y = document.getElementById('dashboard-chart-a11y');
    if (privacyState) privacyState.hidden = isStatsVisible;
    if (emptyState) emptyState.hidden = !isStatsVisible || hasChartData;
    ctx.setAttribute('aria-hidden', !isStatsVisible || !hasChartData ? 'true' : 'false');
    if (chartA11y) {
        chartA11y.textContent = !isStatsVisible
            ? 'Para tutarları gizli.'
            : hasChartData
                ? `${new Date().getFullYear()} yılı aylık özeti. Toplam gelir ${formatCurrency(chartIncomeTotal)}, toplam gider ${formatCurrency(chartExpenseTotal)}, net ${formatCurrency(chartNetTotal)}.`
                : 'Bu yıl için henüz gelir veya gider kaydı bulunmuyor.';
    }

    if (dashboardChart) dashboardChart.destroy();

    try {
        if (typeof Chart === 'undefined') {
            console.warn('Chart.js not loaded yet');
            return;
        }
        const chartContext = ctx.getContext('2d');
        const chartHeight = ctx.parentElement?.clientHeight || 250;
        const incomeGradient = chartContext.createLinearGradient(0, 0, 0, chartHeight);
        incomeGradient.addColorStop(0, 'rgba(19, 116, 93, 0.28)');
        incomeGradient.addColorStop(1, 'rgba(19, 116, 93, 0.015)');
        const expenseGradient = chartContext.createLinearGradient(0, 0, 0, chartHeight);
        expenseGradient.addColorStop(0, 'rgba(191, 53, 69, 0.18)');
        expenseGradient.addColorStop(1, 'rgba(191, 53, 69, 0.01)');
        const chartTheme = getComputedStyle(document.documentElement);
        const chartLabel = chartTheme.getPropertyValue('--text-muted').trim();
        const chartGrid = chartTheme.getPropertyValue('--border').trim();
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        dashboardChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Gelir',
                        data: incomeData,
                        backgroundColor: incomeGradient,
                        borderColor: 'rgba(19, 116, 93, 1)',
                        borderWidth: 2.5,
                        fill: true,
                        tension: 0.34,
                        pointRadius: 3,
                        pointHoverRadius: 7,
                        pointBackgroundColor: chartTheme.getPropertyValue('--bg-panel').trim(),
                        pointBorderColor: 'rgba(19, 116, 93, 1)',
                        pointBorderWidth: 2
                    },
                    {
                        label: 'Gider',
                        data: expenseData,
                        backgroundColor: expenseGradient,
                        borderColor: 'rgba(191, 53, 69, 1)',
                        borderWidth: 2.25,
                        borderDash: [7, 5],
                        fill: true,
                        tension: 0.34,
                        pointRadius: 3,
                        pointStyle: 'rectRot',
                        pointHoverRadius: 7,
                        pointBackgroundColor: chartTheme.getPropertyValue('--bg-panel').trim(),
                        pointBorderColor: 'rgba(191, 53, 69, 1)',
                        pointBorderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                animation: { duration: reduceMotion ? 0 : 280 },
                scales: {
                    x: {
                        grid: { display: false, drawBorder: false },
                        ticks: { color: chartLabel, font: { size: 12, weight: '600' } }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: chartGrid, drawBorder: false },
                        border: { display: false },
                        ticks: {
                            color: chartLabel,
                            callback: value => Number(value).toLocaleString('tr-TR')
                        }
                    }
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: chartLabel,
                            usePointStyle: true,
                            pointStyle: 'line',
                            boxWidth: 28,
                            boxHeight: 8,
                            padding: 18
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(12,14,20,0.94)',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderWidth: 1,
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        callbacks: {
                            label: context => `${context.dataset.label}: ${formatCurrency(context.parsed.y)}`
                        }
                    }
                }
            }
        });
    } catch (err) {
        console.error("Chart Rendering Error:", err);
    }
}

function renderAll() {
    if (document.readyState === 'loading') return;
    
    const tasks = [
        { name: 'Header', fn: renderHeader },
        { name: 'Cariler', fn: renderCariler },
        { name: 'Stoklar', fn: renderStoklar },
        { name: 'Fireler', fn: renderFireler },
        { name: 'Dashboard', fn: renderDashboard },
        { name: 'Expenses', fn: renderExpenses },
        { name: 'Invoices', fn: renderInvoices },
        { name: 'Profitability', fn: renderProfitability },
        { name: 'CashBank', fn: renderCashBank },
        { name: 'Personnel', fn: renderPersonnel },
        { name: 'Orders', fn: renderOrders },
        { name: 'Cheques', fn: renderCekSenetler },
        { name: 'SidebarBadges', fn: updateSidebarBadges },
        { name: 'QuoteMaterials', fn: updateQuoteMaterials },
        { name: 'QuoteHistory', fn: renderQuoteHistory },
        { name: 'FinanceFollowUp', fn: renderFinanceFollowUp },
        { name: 'QuickSales', fn: renderQuickSales },
        { name: 'InfoSlips', fn: renderInfoSlips },
        { name: 'SheetCuts', fn: renderSheetCuts }
    ];

    tasks.forEach(task => {
        try {
            task.fn();
        } catch (err) {
            console.error(`Render Error [${task.name}]:`, err);
        }
    });
    enhanceSortableTableHeaders();
    refreshDateInputDisplay();
}

function setNavGroupState(group, shouldOpen) {
    if (!group) return;
    const toggle = group.querySelector('.nav-section-toggle');
    const items = group.querySelector('.nav-group-items');
    if (!toggle || !items) return;
    toggle.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
    items.hidden = !shouldOpen;
    group.classList.toggle('is-open', shouldOpen);
}

window.toggleNavGroup = function(groupName) {
    const selectedGroup = document.querySelector(`.nav-group[data-nav-group="${groupName}"]`);
    if (!selectedGroup) return;
    const willOpen = selectedGroup.querySelector('.nav-section-toggle')?.getAttribute('aria-expanded') !== 'true';
    setNavGroupState(selectedGroup, willOpen);
    saveWorkspacePreferences({ navGroups: { ...readWorkspacePreferences().navGroups, [groupName]: willOpen } });
};

function openNavGroupForTarget(target) {
    const activeItem = document.querySelector(`.nav-item[data-target="${target}"]`);
    const activeGroup = activeItem?.closest('.nav-group') || null;
    if (activeGroup) setNavGroupState(activeGroup, true);
}

window.switchView = function(target) {
    if (!document.getElementById(`view-${target}`)) target = 'dashboard';
    toggleWorkspaceMenu(false);
    addLog("Görünüm Değişiyor: " + target);
    
    try {
        const views = document.querySelectorAll('.view');
        const navItems = document.querySelectorAll('.nav-item');
        const pageTitle = document.getElementById('page-title');

        // Sidebar Update
        navItems.forEach(nav => {
            nav.classList.remove('active');
            nav.removeAttribute('aria-current');
            if (nav.getAttribute('data-target') === target) {
                nav.classList.add('active');
                nav.setAttribute('aria-current', 'page');
                if (pageTitle) {
                    const span = nav.querySelector('span');
                    if (span) {
                        const meta = INNER_PAGE_LAYOUTS[target];
                        const label = plainText(span.textContent);
                        pageTitle.classList.toggle('has-breadcrumb', !!meta);
                        pageTitle.innerHTML = meta
                            ? `<span class="header-breadcrumb-root">${escapeHTML(meta.category)}</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i><span>${escapeHTML(label)}</span>`
                            : escapeHTML(nav.dataset.pageTitle || label);
                    }
                }
            }
        });
        openNavGroupForTarget(target);
        const scroller = document.querySelector('.view-container');
        if (scroller) scroller.scrollTop = 0;

        // View Update - Absolute Force Show
        views.forEach(v => {
            v.classList.remove('active');
            v.style.display = 'none';
            if (v.id === 'view-' + target) {
                v.classList.add('active');
                v.style.display = 'flex';
                v.style.flexDirection = 'column';
            }
        });

        // Data Rendering
        setTimeout(() => {
            try {
                switch(target) {
                    case 'dashboard': renderDashboard(); break;
                    case 'quotation': renderCariler(); updateQuoteMaterials(); renderQuoteHistory(); renderQuickQuoteItems(); updateQuoteFormHeading(); break;
                    case 'accounts': renderCariler(); break;
                    case 'inventory': renderStoklar(); break;
                    case 'orders': renderOrders(); break;
                    case 'infoslips': renderInfoSlips(); break;
                    case 'scraps': renderFireler(); renderSheetCuts(); break;
                    case 'expenses': renderExpenses(); break;
                    case 'profitability': renderProfitability(); break;
                    case 'cashbank': renderCashBank(); break;
                    case 'personnel': renderPersonnel(); break;
                    case 'audit': renderAuditTrail(); break;
                    case 'cheques': renderCekSenetler(); break;
                    case 'invoices': renderInvoices(); break;
                    case 'quicksales': renderQuickSales(); break;
                    case 'collections': renderDebts(); renderCollections(); break;
                    case 'accountcheck': renderAccountChecks(); break;
                    case 'worktime': renderWorkTime(); break;
                    case 'monthprofit': renderMonthProfit(); break;
                    case 'monthvat': renderMonthVat(); break;
                    case 'consumables': renderConsumables(); break;
                }
                enhanceTableHeaderScopes(document.getElementById(`view-${target}`) || document);
                enhanceSortableTableHeaders();
                renderHeader();
                refreshDateInputDisplay();
                addLog(`Modül Yüklendi: ${target}`);
            } catch (err) {
                console.error("Rendering Error:", err);
            }
        }, 30);

    } catch (e) {
        console.error("SwitchView Error:", e);
    }
};

window.updateNotifications = function() {
    const orders = getAttentionOrders();
    const badge = document.getElementById('notification-badge');
    if (!badge) return;
    
    if (orders.length > 0) {
        badge.style.display = 'inline-block';
        badge.textContent = orders.length;
    } else {
        badge.style.display = 'none';
    }
    updateSidebarBadges();
};

function updateSidebarBadges() {
    const pendingOrders = getAttentionOrders().length;
    const criticalStocks = getCriticalStockItems().length;
    [
        ['nav-badge-orders', pendingOrders, `${pendingOrders} bekleyen iş emri`],
        ['nav-badge-stock', criticalStocks, `${criticalStocks} kritik stok`]
    ].forEach(([id, count, label]) => {
        const badge = document.getElementById(id);
        if (!badge) return;
        badge.textContent = String(count);
        badge.hidden = count === 0;
        badge.setAttribute('aria-label', label);
        badge.closest('.nav-item')?.setAttribute('aria-label', count > 0
            ? `${badge.closest('.nav-item').querySelector('span')?.textContent || ''}, ${label}`
            : (badge.closest('.nav-item').querySelector('span')?.textContent || ''));
    });
    const operationBadge = document.getElementById('nav-group-badge-operations');
    if (operationBadge) {
        const totalAlerts = pendingOrders + criticalStocks;
        operationBadge.textContent = String(totalAlerts);
        operationBadge.hidden = totalAlerts === 0;
        operationBadge.setAttribute('aria-label', `${pendingOrders} bekleyen iş, ${criticalStocks} kritik stok`);
        operationBadge.title = `${pendingOrders} bekleyen iş / ${criticalStocks} kritik stok`;
        operationBadge.closest('.nav-section-toggle')?.setAttribute('aria-label', totalAlerts > 0
            ? `Üretim ve Satış, ${pendingOrders} bekleyen iş, ${criticalStocks} kritik stok`
            : 'Üretim ve Satış');
    }
}

window.openNotifications = function() {
    const orders = getAttentionOrders();
    const list = document.getElementById('notification-list');
    if (!list) return;
    
    if (orders.length === 0) {
        list.innerHTML = '<li style="padding: 15px; text-align: center; color: var(--text-muted);">Bekleyen veya geciken iş emri bulunmuyor.</li>';
    } else {
        list.innerHTML = orders.map(o => `
            <li style="padding: 15px; border-bottom: 1px solid rgba(255,255,255,0.1); cursor:pointer; transition: background 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.05)'" onmouseout="this.style.background='transparent'" onclick="closeModal('modal-notifications'); location.hash='orders'; switchView('orders'); setTimeout(() => openOrderHistory(${o.id}), 100);">
                <div style="display:flex; justify-content:space-between; margin-bottom:5px;">
                    <strong style="color:var(--warning); text-decoration:underline;">${escapeHTML(o.orderNo)}</strong>
                    <span style="font-size:12px; color:var(--text-muted);">${escapeHTML(o.tarih)}</span>
                </div>
                <div style="font-size:14px; font-weight:500; color:var(--primary);">${escapeHTML(o.customerName || 'Bilinmeyen Müşteri')}</div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">${escapeHTML(o.description || '-')}</div>
                <div style="margin-top:6px;">${getOrderDueHTML(o)}</div>
            </li>
        `).join('');
    }
    openModal('modal-notifications');
};;

async function renderAppVersion() {
    const versionElement = document.getElementById('app-version');
    if (!versionElement || !window.electronAPI?.getAppVersion) return;

    try {
        const response = await window.electronAPI.getAppVersion();
        if (response?.success && typeof response.version === 'string' && response.version.trim()) {
            versionElement.textContent = `v${response.version.trim()}`;
        }
    } catch (error) {
        console.warn('Sürüm bilgisi okunamadı:', error);
    }
}

const UPDATE_CHECK_LAST_KEY = 'ak_lazer_update_last_check';

const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

let latestUpdateInfo = null;

function getVisibleAppVersion() {
    return plainText(document.getElementById('app-version')?.textContent || 'v1.3.37').replace(/^v/i, '') || '1.3.37';
}

function setUpdateStatus(state, title, message, options = {}) {
    const card = document.getElementById('update-status-card');
    const icon = document.getElementById('update-status-icon');
    const titleElement = document.getElementById('update-status-title');
    const copyElement = document.getElementById('update-status-copy');
    const currentElement = document.getElementById('update-current-version');
    const latestElement = document.getElementById('update-latest-version');
    const openButton = document.getElementById('btn-open-update');
    const icons = {
        checking: 'fa-spinner fa-spin',
        available: 'fa-circle-arrow-up',
        current: 'fa-circle-check',
        error: 'fa-triangle-exclamation',
        idle: 'fa-circle-info'
    };
    if (card) card.dataset.state = state;
    if (icon) icon.innerHTML = `<i class="fa-solid ${icons[state] || icons.idle}" aria-hidden="true"></i>`;
    if (titleElement) titleElement.textContent = title;
    if (copyElement) copyElement.textContent = message;
    if (currentElement) currentElement.textContent = `v${options.currentVersion || getVisibleAppVersion()}`;
    if (latestElement) {
        latestElement.hidden = !options.latestVersion;
        latestElement.textContent = options.latestVersion ? `Son sürüm v${options.latestVersion}` : '';
    }
    if (openButton) openButton.hidden = !(state === 'available' && options.downloadUrl);
}

function renderUpdateState() {
    if (latestUpdateInfo?.hasUpdate) {
        setUpdateStatus('available', 'Yeni sürüm hazır', latestUpdateInfo.notes || `v${latestUpdateInfo.latestVersion} kurulabilir.`, latestUpdateInfo);
        return;
    }
    setUpdateStatus('idle', 'Sürüm kontrolü hazır', 'Kontrol başlatıldığında yalnızca AK LAZER sürüm adresine bağlanılır.', {
        currentVersion: getVisibleAppVersion()
    });
}

window.checkForUpdates = async function(options = {}) {
    const manual = !!options.manual;
    const button = document.getElementById('btn-check-update');
    if (!window.electronAPI?.checkForUpdates) {
        if (manual) showToast({ type: 'warning', title: 'Sürüm kontrolü kullanılamıyor', message: 'Bu özellik yalnızca kurulu masaüstü uygulamasında çalışır.' });
        return { success: false, unsupported: true };
    }

    if (button) button.disabled = true;
    setUpdateStatus('checking', 'Sürüm kontrol ediliyor', 'AK LAZER sürüm bilgisi doğrulanıyor...', { currentVersion: getVisibleAppVersion() });
    try {
        const response = await window.electronAPI.checkForUpdates();
        if (response?.success) try { localStorage.setItem(UPDATE_CHECK_LAST_KEY, String(Date.now())); } catch (_) {}
        if (!response?.success) {
            latestUpdateInfo = null;
            setUpdateStatus('error', 'Sürüm bilgisine ulaşılamadı', response?.error || 'İnternet bağlantısını kontrol edip tekrar deneyin.', {
                currentVersion: response?.currentVersion || getVisibleAppVersion()
            });
            if (manual) showToast({ type: 'warning', title: 'Güncelleme kontrol edilemedi', message: response?.error || 'Bağlantıyı kontrol edip tekrar deneyin.' });
            return response;
        }

        latestUpdateInfo = response.hasUpdate ? response : null;
        if (response.hasUpdate) {
            const releaseText = response.releaseDate ? `Yayın: ${response.releaseDate}. ` : '';
            setUpdateStatus('available', 'Yeni sürüm hazır', `${releaseText}${response.notes || 'Yeni kurulum yayımlandı.'}`, response);
            const noticeKey = `ak_lazer_update_notice_${response.latestVersion}`;
            let alreadyShown = false;
            try { alreadyShown = localStorage.getItem(noticeKey) === '1'; } catch (_) {}
            if (manual || !alreadyShown) {
                showToast({ type: 'info', title: `v${response.latestVersion} hazır`, message: 'Ayarlar > Sürüm Kontrolü bölümünden kurulum sayfasını açabilirsiniz.', duration: 8000 });
                try { localStorage.setItem(noticeKey, '1'); } catch (_) {}
            }
        } else {
            setUpdateStatus('current', 'Uygulama güncel', `Kullanılan v${response.currentVersion} sürümü yayımlanan son sürümdür.`, response);
            if (manual) showToast({ type: 'success', title: 'Uygulama güncel', message: `v${response.currentVersion} son sürüm.` });
        }
        return response;
    } catch (error) {
        latestUpdateInfo = null;
        setUpdateStatus('error', 'Sürüm kontrolü tamamlanamadı', error?.message || 'Beklenmeyen bir hata oluştu.', { currentVersion: getVisibleAppVersion() });
        if (manual) showToast({ type: 'error', title: 'Güncelleme kontrolü başarısız', message: error?.message || 'Tekrar deneyin.' });
        return { success: false, error: error?.message || String(error) };
    } finally {
        if (button) button.disabled = false;
    }
};

window.openUpdateDownload = async function() {
    const downloadUrl = latestUpdateInfo?.downloadUrl;
    if (!downloadUrl || !window.electronAPI?.openUpdatePage) {
        return showToast({ type: 'warning', title: 'Kurulum adresi bulunamadı', message: 'Sürüm kontrolünü yeniden çalıştırın.' });
    }
    const response = await window.electronAPI.openUpdatePage(downloadUrl);
    if (!response?.success) showToast({ type: 'error', title: 'Sayfa açılamadı', message: response?.error || 'Kurulum adresi doğrulanamadı.' });
};

function scheduleAutomaticUpdateCheck() {
    if (!window.electronAPI?.checkForUpdates) return;
    let lastCheck = 0;
    try { lastCheck = Number(localStorage.getItem(UPDATE_CHECK_LAST_KEY) || 0); } catch (_) {}
    if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
    setTimeout(() => checkForUpdates({ manual: false }), 2500);
}

function enhanceCloseButtons() {
    document.querySelectorAll('.btn-close').forEach(button => {
        if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label', 'Pencereyi kapat');
        if (!button.hasAttribute('title')) button.setAttribute('title', button.getAttribute('aria-label'));
        if (!button.hasAttribute('type')) button.setAttribute('type', 'button');
        button.querySelector('i')?.setAttribute('aria-hidden', 'true');
    });
}

function lockStartupWorkspace() {
    const previousInert = [...document.body.children].map(element => [element, element.inert]);
    previousInert.forEach(([element]) => { element.inert = true; });
    const status = document.createElement('div');
    status.className = 'startup-status';
    status.setAttribute('role', 'status');
    status.innerHTML = '<strong>Kayıtlar yükleniyor</strong><span>Program birazdan hazır olacak.</span>';
    document.body.appendChild(status);
    document.body.setAttribute('aria-busy', 'true');
    const blockInput = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    const events = ['click', 'keydown', 'submit'];
    events.forEach(name => document.addEventListener(name, blockInput, true));
    return () => {
        events.forEach(name => document.removeEventListener(name, blockInput, true));
        previousInert.forEach(([element, inert]) => { element.inert = !!inert; });
        status.remove();
        document.body.removeAttribute('aria-busy');
    };
}

// Workspace preferences are separate from accounting records and backups.
const WORKSPACE_PREFERENCES_KEY = 'AkLazerWorkspacePreferences';

let workspacePreferencesCache;

function readWorkspacePreferences() {
    if (workspacePreferencesCache) return workspacePreferencesCache;
    try {
        const value = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || '{}');
        return workspacePreferencesCache = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (_) { return workspacePreferencesCache = {}; }
}

function saveWorkspacePreferences(changes) {
    workspacePreferencesCache = { ...readWorkspacePreferences(), ...changes };
    try { localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify(workspacePreferencesCache)); } catch (_) {}
}

function applyWorkspacePreferences() {
    const preferences = readWorkspacePreferences();
    const dark = preferences.theme === 'dark';
    const compact = preferences.density === 'compact';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.density = compact ? 'compact' : 'comfortable';
    const themeButton = document.getElementById('workspace-theme');
    const themeLabel = dark ? 'Açık görünüme geç' : 'Koyu görünüme geç';
    if (themeButton) {
        themeButton.setAttribute('aria-label', themeLabel);
        themeButton.title = themeLabel;
        themeButton.innerHTML = `<i class="fa-solid ${dark ? 'fa-sun' : 'fa-moon'}" aria-hidden="true"></i>`;
    }
    const densityButton = document.getElementById('workspace-density');
    if (densityButton) {
        densityButton.setAttribute('aria-pressed', String(compact));
        densityButton.setAttribute('aria-label', compact ? 'Tablo satırları sık; geniş satıra geç' : 'Tablo satırları geniş; sık satıra geç');
        densityButton.querySelector('span').textContent = compact ? 'Sık satır' : 'Geniş satır';
    }
}

window.toggleWorkspaceTheme = function() {
    saveWorkspacePreferences({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' });
    applyWorkspacePreferences();
    if (document.getElementById('view-dashboard')?.classList.contains('active')) renderDashboard();
};

window.toggleWorkspaceDensity = function() {
    saveWorkspacePreferences({ density: document.documentElement.dataset.density === 'compact' ? 'comfortable' : 'compact' });
    applyWorkspacePreferences();
};

window.toggleWorkspaceMenu = function(force) {
    const open = typeof force === 'boolean' ? force : !document.body.classList.contains('workspace-menu-open');
    document.body.classList.toggle('workspace-menu-open', open);
    const main = document.getElementById('main-content');
    if (main) main.inert = open;
    const trigger = document.getElementById('sidebar-mobile-toggle');
    trigger?.setAttribute('aria-expanded', String(open));
    trigger?.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
    const backdrop = document.querySelector('.workspace-menu-backdrop');
    if (backdrop) backdrop.hidden = !open;
    if (open) document.querySelector('.sidebar .nav-item.active')?.focus();
    else if (document.activeElement?.closest('.sidebar')) trigger?.focus();
};

let workspaceSearchResults = [];

function getWorkspaceSearchItems(query) {
    const normalize = value => String(value || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
    const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
    const matches = item => terms.every(term => normalize(`${item.title} ${item.detail} ${item.kind}`).includes(term));
    const items = [
        { title: 'Yeni teklif oluştur', detail: 'Müşteri, malzeme ve fiyatlandırma', kind: 'İşlem', icon: 'fa-plus', run: () => navigateTo('quotation') },
        { title: 'Yeni bilgi fişi', detail: 'Elle doldurulan, mali değeri olmayan çıktı', kind: 'İşlem', icon: 'fa-receipt', run: () => navigateToLinkedModule('infoslips', () => openInfoSlipModal()) },
        { title: 'Nozul veya cam değişti', detail: 'Sarf takibine yeni kayıt', kind: 'İşlem', icon: 'fa-screwdriver-wrench', run: () => navigateToLinkedModule('consumables', () => openConsumableModal()) },
        { title: 'Yeni cari ekle', detail: 'Müşteri veya tedarikçi kartı', kind: 'İşlem', icon: 'fa-user-plus', run: () => navigateToLinkedModule('accounts', () => openModal('modal-cari')) },
        { title: 'Yeni gider ekle', detail: 'İşletme gideri ve ödeme kaynağı', kind: 'İşlem', icon: 'fa-receipt', run: () => navigateToLinkedModule('expenses', () => openGiderModal()) },
        { title: 'Tekrar eden gider ekle', detail: 'Kira, elektrik, maaş gibi her ay ödenenler', kind: 'İşlem', icon: 'fa-rotate', run: () => navigateToLinkedModule('monthprofit', () => openFixedExpenseModal()) },
        { title: 'Alış KDV\'si ekle', detail: 'Cari ve kasaya dokunmadan yalnız KDV', kind: 'İşlem', icon: 'fa-percent', run: () => navigateToLinkedModule('monthvat', () => openVatModal()) },
        { title: 'Yeni fatura ekle', detail: 'Kesilen veya alınan fatura', kind: 'İşlem', icon: 'fa-file-circle-plus', run: () => navigateToLinkedModule('invoices', () => openFaturaModal()) },
        { title: 'Ayarlar ve yedekleme', detail: 'Firma bilgileri, yedekler ve sürüm', kind: 'Menü', icon: 'fa-gear', run: () => openAyarlarModal() },
        { title: 'Ana Sayfa', detail: 'İşletme özeti ve öncelikler', kind: 'Menü', icon: 'fa-chart-pie', run: () => navigateTo('dashboard') },
        ...Object.entries(INNER_PAGE_LAYOUTS).map(([page, meta]) => ({ title: meta.title, detail: `${meta.category} · ${meta.context}`, kind: 'Menü', icon: meta.icon, run: () => navigateTo(page) }))
    ];
    if (terms.join('').length >= 2) {
        const sources = [
            ['cariler', 'Cari', 'fa-building', c => ({ title: c.adi || 'İsimsiz cari', detail: `${codeSearchText(c)} · ${c.tel || c.telefon || 'Cari hesap'}`, run: () => navigateToLinkedModule('accounts', () => openCariDetay(c.id)) })],
            ['isEmirleri', 'İş emri', 'fa-clipboard-list', o => ({ title: o.orderNo || 'İş emri', detail: `${o.customerName || ''} · ${o.description || ''} · ${getOrderStatusLabel(o.durum)}`, run: () => navigateToLinkedModule('orders', () => openOrderHistory(o.id)) })],
            ['faturalar', 'Fatura', 'fa-file-invoice', f => ({ title: f.faturaNo || 'Fatura', detail: `${f.firma || ''} · ${f.aciklama || ''}`, run: () => navigateToLinkedModule('invoices', () => showFaturaDetail(f.id)) })],
            ['stoklar', 'Stok', 'fa-boxes-stacked', s => ({ title: s.cinsi || s.kodu || 'Stok', detail: `${getStockDisplayCode(s)} · ${getCodeAliases(s).join(' / ')} · ${s.mm || 0} mm`, run: () => navigateToLinkedModule('inventory', () => openStokDuzenleModal(s.id)) })]
        ];
        // Limit each source while scanning, so large databases never build thousands of result nodes.
        for (const [key, kind, icon, map] of sources) {
            let count = 0;
            for (const record of getDBArray(key)) {
                const item = { ...map(record), kind, icon };
                if (!matches(item)) continue;
                items.push(item);
                if (++count === 12) break;
            }
        }
    }
    return items.filter(matches).slice(0, 30);
}

window.renderWorkspaceSearch = function() {
    const query = document.getElementById('workspace-search-input')?.value || '';
    workspaceSearchResults = getWorkspaceSearchItems(query);
    const results = document.getElementById('workspace-search-results');
    const count = document.getElementById('workspace-search-count');
    if (!results || !count) return;
    count.textContent = query.trim().length < 2
        ? 'Hızlı işlemler ve menüler · Kayıt aramak için en az 2 karakter yazın.'
        : `${workspaceSearchResults.length} sonuç${workspaceSearchResults.length === 30 ? ' · Daha kesin sonuç için aramayı daraltın.' : ''}`;
    results.innerHTML = workspaceSearchResults.length ? workspaceSearchResults.map((item, index) => `
        <button type="button" class="workspace-search-result" data-workspace-result="${index}">
            <i class="fa-solid ${item.icon}" aria-hidden="true"></i><span><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.detail)}</small></span><em>${escapeHTML(item.kind)}</em>
        </button>`).join('') : '<p class="workspace-search-empty">Eşleşen kayıt bulunamadı. İsim veya belge numarasının bir bölümünü deneyin.</p>';
};

window.openWorkspaceSearch = function() {
    // A form in progress keeps its own focus and cannot be replaced by navigation.
    if (document.querySelector('.modal-overlay.active')) return;
    document.getElementById('workspace-search-input').value = '';
    renderWorkspaceSearch();
    toggleWorkspaceMenu(false);
    openModal('modal-workspace-search');
};

function initializeWorkspace() {
    applyWorkspacePreferences();
    const preferences = readWorkspacePreferences();
    document.querySelectorAll('.nav-group').forEach(group => {
        const name = group.dataset.navGroup;
        const saved = preferences.navGroups?.[name];
        setNavGroupState(group, typeof saved === 'boolean' ? saved : ['operations', 'finance'].includes(name));
    });
    document.querySelector('.sidebar')?.addEventListener('click', event => {
        if (event.target.closest('.nav-item, .sidebar-create')) toggleWorkspaceMenu(false);
    });
    window.matchMedia?.('(max-width: 760px)').addEventListener?.('change', event => {
        if (!event.matches) toggleWorkspaceMenu(false);
    });
    document.getElementById('workspace-search-results')?.addEventListener('click', event => {
        const button = event.target.closest('[data-workspace-result]');
        if (!button) return;
        const item = workspaceSearchResults[Number(button.dataset.workspaceResult)];
        if (!item) return;
        closeModal('modal-workspace-search');
        item.run();
    });
    document.getElementById('modal-workspace-search')?.addEventListener('keydown', event => {
        if (event.isComposing) return;
        const buttons = [...document.querySelectorAll('.workspace-search-result')];
        const index = buttons.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!buttons.length) return;
            const next = index < 0 ? (event.key === 'ArrowDown' ? 0 : buttons.length - 1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next].focus();
        } else if (event.key === 'Enter' && event.target.id === 'workspace-search-input') {
            event.preventDefault();
            buttons[0]?.click();
        }
    });
    document.addEventListener('keydown', event => {
        if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            openWorkspaceSearch();
        }
        if (event.key === 'Escape' && document.body.classList.contains('workspace-menu-open')) toggleWorkspaceMenu(false);
        if (event.key === 'Tab' && document.body.classList.contains('workspace-menu-open') && !document.querySelector('.modal-overlay.active')) {
            const elements = getModalFocusables(document.getElementById('workspace-sidebar'));
            if (!elements.length) return;
            if (event.shiftKey && document.activeElement === elements[0]) { event.preventDefault(); elements.at(-1).focus(); }
            else if (!event.shiftKey && document.activeElement === elements.at(-1)) { event.preventDefault(); elements[0].focus(); }
        }
    });
}

let accountCheckLimit = 50;

let currentAccountCheckFindings = [];

let backupStatusView = null;

let backupStatusRevision = 0;

function buildStockCheckFindings(database=db) {
    const findings=[],stocks=database.stoklar||[],movements=database.stokHareketleri||[];
    const add=(stock,detail,severity='error')=>findings.push({severity,category:'Stok',title:getStockDisplayCode(stock),detail,target:'stock',id:stock.id});
    const grouped=new Map();
    for(const m of movements){const key=String(m.stokId);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(m);}
    for(const stock of stocks) {
        const rows=grouped.get(String(stock.id))||[];
        for(const field of ['miktar','kg']) {
            if(!Number.isFinite(Number(stock[field]||0))||Number(stock[field])<0){add(stock,'Stok adedi veya ağırlığı geçersiz.');continue;}
            const fieldRows=rows.filter(m=>m.alan===field);
            let last=null,broken=false;
            for(const m of fieldRows) {
                if(![m.miktar,m.onceki,m.sonraki].every(v=>typeof v==='number'&&Number.isFinite(v)) || roundMoney(m.onceki+m.miktar)!==roundMoney(m.sonraki) || (last&&roundMoney(last.sonraki)!==roundMoney(m.onceki)))broken=true;
                last=m;
            }
            if(broken)add(stock,`${field==='kg'?'KG':'Adet'} hareketlerinin önceki ve sonraki değerleri birbirini tutmuyor.`);
            else if(last&&roundMoney(last.sonraki)!==roundMoney(stock[field]||0))add(stock,`Karttaki ${field==='kg'?'KG':'adet'} miktarı son stok hareketiyle eşleşmiyor.`);
            else if(fieldRows.length&&roundMoney(fieldRows[0].onceki)!==0)add(stock,`İlk ${field==='kg'?'KG':'adet'} girişi hareket geçmişinde yok (${roundMoney(fieldRows[0].onceki).toLocaleString('tr-TR')} ${field==='kg'?'KG':'adet'} kayıtsız başlıyor). Stok geçmişi eksik; fiziki sayımla kontrol edin.`,'review');
        }
        if(stock.isPasif||stock.cutVoided)continue;
        if(isDimensionedSheet(stock)&&stock.weightBasis==='estimate'&&Number(stock.miktar)>0&&Number(stock.kg)>0) {
            try {
                const density=stock.weightDensity||sheetDensity(stock.cinsi);
                const expected=roundMoney(getSheetArea(stock)*Number(stock.mm)*Number(stock.miktar)*density/1e9);
                if(Math.abs(expected-Number(stock.kg))>Math.max(.05,expected*.05))add(stock,`Tahmini ağırlık ölçü ve adetle uyuşmuyor: kayıtta ${Number(stock.kg).toLocaleString('tr-TR')} KG, ölçüye göre yaklaşık ${expected.toLocaleString('tr-TR')} KG. Tartım veya geçmiş stok düşümleri incelenmeli.`,'review');
            }catch(_){}
        }
    }
    for(const order of database.isEmirleri||[]) for(const part of getOrderStockParts(order)) {
        if(!part.stokDusuldu)continue;
        const stock=stocks.find(s=>String(s.id)===String(part.stokId));
        if(!stock){findings.push({severity:'error',category:'Stok',title:order.orderNo,detail:'Stok düşülen iş emrinin malzeme kartı bulunamadı.',target:'order',id:order.id});continue;}
        if(part.stockTrackingVersion===2)for(const [amountKey,idKey,field] of [['stokDusulenKg','stockKgMovementId','kg'],['stokDusulenPlaka','stockPlateMovementId','miktar']]) {
            if(!(Number(part[amountKey])>0))continue;
            const m=movements.find(m=>m.id===part[idKey]);
            if(!m||String(m.stokId)!==String(stock.id)||m.alan!==field||m.miktar!==-part[amountKey])add(stock,`${order.orderNo}: bağlı plaka / KG düşüm hareketi eksik veya uyuşmuyor.`);
        }
        const field=part.stokDusulenAlan||getOrderStockField(part);
        if(field==='miktar'&&!part.sheetCutId&&!(Number(part.stokDusulenKg)>0)&&Number(stock.kg)>0)add(stock,`${order.orderNo}: plaka düşülmüş ancak KG düşümü kayıtlı değil.`,'review');
    }
    return findings;
}

function buildAccountCheckReport(database = db) {
    const findings = buildStockCheckFindings(database);
    const caris = database.cariler || [], invoices = database.faturalar || [], movements = database.islemler || [], cash = database.kasaHareketleri || [], accounts = database.kasaHesaplari || [];
    const cariIds = new Map(caris.map(c => [String(c.id), c]));
    const cariNames = new Map();
    for (const c of caris) {
        const name = normalizeLookupText(c.adi);
        cariNames.set(name, cariNames.has(name) ? null : c);
    }
    const resolveCari = record => record.cariId != null ? cariIds.get(String(record.cariId)) : cariNames.get(normalizeLookupText(record.firma));
    const cariRows = new Map(), cashRows = new Map();
    for (const movement of movements) {
        const owner = resolveCari(movement);
        if (owner) { const key = String(owner.id); if (!cariRows.has(key)) cariRows.set(key, []); cariRows.get(key).push(movement); }
    }
    for (const movement of cash) {
        const key = String(movement.kasaId); if (!cashRows.has(key)) cashRows.set(key, []); cashRows.get(key).push(movement);
    }
    const byId = rows => new Map(rows.map(row => [String(row.id), row]));
    const invoiceMap = byId(invoices), movementMap = byId(movements), cashMap = byId(cash), accountMap = byId(accounts);
    const add = (severity, category, title, detail, target, id) => findings.push({ severity, category, title, detail, target, id });
    const numeric = value => typeof value === 'number' && Number.isFinite(value);
    for (const cari of caris) {
        const rows = cariRows.get(String(cari.id)) || [];
        const unknown = rows.some(m => !numeric(m.bakiyeDegisimi));
        const sum = roundMoney(rows.reduce((n,m) => n + (Number(m.bakiyeDegisimi) || 0), 0));
        const knownOpening = numeric(cari.ledgerOpeningBalance);
        const difference = roundMoney(Number(cari.bakiye || 0) - sum - (knownOpening ? cari.ledgerOpeningBalance : 0));
        if (unknown || difference !== 0) add(knownOpening && !unknown ? 'error' : 'review', 'Cari', cari.adi,
            `Kayıtlı bakiye ${formatCurrency(cari.bakiye)}; hareket toplamı ${formatCurrency(sum)}. ${knownOpening ? `Başlangıç ${formatCurrency(cari.ledgerOpeningBalance)}; fark ${formatCurrency(difference)}.` : `Açıklanması gereken fark ${formatCurrency(difference)}. Eski devir veya eksik hareket bilgisi kontrol edilmeli.`}${unknown ? ' Tutar etkisi bilinmeyen eski hareket var.' : ''}`, 'cari', cari.id);
    }
    for (const account of accounts) {
        const rows = cashRows.get(String(account.id)) || [];
        const sum = roundMoney(rows.reduce((n,m) => n + (m.tip === 'cikis' ? -1 : 1) * (Number(m.tutar) || 0), 0));
        const knownOpening = numeric(account.ledgerOpeningBalance);
        const difference = roundMoney(Number(account.bakiye || 0) - sum - (knownOpening ? account.ledgerOpeningBalance : 0));
        if (difference !== 0) add(knownOpening ? 'error' : 'review', 'Kasa / Banka', account.ad, `Kayıtlı bakiye ${formatCurrency(account.bakiye)}; hareket toplamı ${formatCurrency(sum)}; fark ${formatCurrency(difference)}.${knownOpening ? '' : ' Eski açılış bakiyesi veya eksik hareket kontrol edilmeli.'}`, 'cash', account.id);
    }
    for (const account of accounts) {
        if (!isCashAccountActive(account) && roundMoney(account.bakiye || 0) !== 0) add('review', 'Kasa / Banka', account.ad, `Pasif hesabın bakiyesi ${formatCurrency(account.bakiye)}. Pasif hesaplar sıfır bakiyeyle kapanmalıdır; hareketleri kontrol edin.`, 'cash', account.id);
    }
    for (const record of database.cekSenetler || []) {
        const label = record.belgeNo || 'Çek / Senet';
        if (isCekSenetSettled(record) && record.cariYansitildi !== true) add('error', 'Çek / Senet', label, 'Belge tahsil edildi/ödendi görünüyor ancak cari ve kasa/banka etkisi yazılmamış.', 'cheque', record.id);
        if (record.cariYansitildi === true) {
            const movement = movementMap.get(String(record.cariIslemId));
            const cashMovement = cashMap.get(String(record.kasaHareketId));
            if (!movement || movement.reversedBy || !cashMovement || cashMovement.reversedBy) add('error', 'Çek / Senet', label, 'Kapatılmış belgenin cari veya kasa/banka hareketi eksik ya da geri alınmış.', 'cheque', record.id);
        }
    }
    const paymentIndex = buildInvoicePaymentIndex(database);
    for (const invoice of invoices) {
        const label = invoice.faturaNo || 'Fatura';
        if (!resolveCari(invoice)) add('error','Fatura',label,'Faturanın bağlı olduğu cari bulunamıyor veya isim birden fazla cariye ait.','invoice',invoice.id);
        const summary = getInvoicePaymentSummary(invoice, '', database, paymentIndex);
        if (summary.remaining === null) add('review','Fatura',label,'Eski kısmi ödemenin tutarı bilinmiyor. Fatura detayından ödeme geçmişini tamamlayın.','invoice',invoice.id);
        if (summary.paid !== null && summary.paid > Number(invoice.tutar)) add('error','Fatura',label,`Bağlı ödeme toplamı ${formatCurrency(summary.paid)}, fatura tutarı ${formatCurrency(invoice.tutar)}.`, 'invoice',invoice.id);
        if (numeric(invoice.matrah) && numeric(invoice.kdvTutari) && Math.abs(roundMoney(invoice.matrah + invoice.kdvTutari - Number(invoice.tutar))) > .01) add('error','Fatura',label,'KDV\'siz tutar ve KDV toplamı fatura tutarıyla eşleşmiyor.','invoice',invoice.id);
        if (invoice.cariIslemId != null) {
            const movement = movementMap.get(String(invoice.cariIslemId));
            if (!movement || movement.reversedBy || resolveCari(movement)?.id !== resolveCari(invoice)?.id || (numeric(invoice.cariBakiyeDegisimi) && roundMoney(movement.bakiyeDegisimi) !== roundMoney(invoice.cariBakiyeDegisimi))) add('error','Fatura',label,'Faturanın cari hareketi eksik, geri alınmış veya cari/tutar bilgisi farklı.','invoice',invoice.id);
        } else if (invoice.cariYansitildi) add('review','Fatura',label,'Cari hesaba işlendiği belirtiliyor ancak kaynak hareket bağlantısı yok.','invoice',invoice.id);
        if (invoice.orderId != null && !(database.isEmirleri || []).some(order => String(order.id) === String(invoice.orderId))) add('error','Fatura',label,'Bağlı iş emri bulunamıyor.','invoice',invoice.id);
    }
    for (const movement of movements) {
        const cari = resolveCari(movement);
        const label = `${cari?.adi || movement.firma || 'Cari hareketi'} · ${movement.tip || movement.id}`;
        if (!cari) add('review','Cari',label,'Hareketin carisi bulunamıyor veya eski isim bağlantısı belirsiz.','accounts',null);
        if (movement.paymentInvoiceId != null && !movement.reversalOf && !movement.reversedBy) {
            const invoice = invoiceMap.get(String(movement.paymentInvoiceId));
            if (!invoice || !invoiceMatchesCari(invoice, movement.cariId, movement.firma, database) || getCariMovementFormType(movement) !== (invoice.tur === 'kesilen' ? 'tahsilat' : 'odeme_yaptik')) add('error','Ödeme',label,'Ödemenin fatura bağlantısı bulunamıyor veya cari/ödeme yönü eşleşmiyor.','cari',cari?.id);
        }
        if (movement.kasaHareketId != null) {
            const linked = cashMap.get(String(movement.kasaHareketId));
            const cashDelta = linked ? roundMoney((linked.tip === 'cikis' ? -1 : 1) * Number(linked.tutar)) : null;
            if (!linked || (numeric(movement.bakiyeDegisimi) && cashDelta !== -roundMoney(movement.bakiyeDegisimi))) add('error','Ödeme',label,'Cari hareketinin kasa/banka kaydı eksik veya tutar/yön farklı.','cari',cari?.id);
        }
    }
    for (const [rows, map, category] of [[movements,movementMap,'Cari'],[cash,cashMap,'Kasa / Banka']]) {
        const reversalSource = row => row?.reversalOf ?? (category === 'Kasa / Banka' && String(row?.kaynak || '').endsWith('-ters-kayit') ? row.refId : null);
        for (const row of rows) {
            const target = category === 'Cari' ? 'cari' : 'cash';
            const targetId = category === 'Cari' ? resolveCari(row)?.id : row.kasaId;
            if (category === 'Kasa / Banka' && !accountMap.has(String(row.kasaId))) add('error',category,row.kasaAdi || 'Kasa hareketi','Hareketin kasa/banka hesabı bulunamıyor.','cash',null);
            if (reversalSource(row) != null) {
                const original = map.get(String(reversalSource(row)));
                const delta = item => category === 'Cari' ? Number(item.bakiyeDegisimi) : (item.tip === 'cikis' ? -1 : 1) * Number(item.tutar);
                if (!original || String(original.reversedBy) !== String(row.id) || Math.abs(roundMoney(delta(original) + delta(row))) > .01) add('error',category,`Geri alma kaydı · ${row.id}`,'İlk hareket ile geri alma kaydının bağlantısı veya tutarı eşleşmiyor.',target,targetId);
            }
            if (row.reversedBy != null && String(reversalSource(map.get(String(row.reversedBy)))) !== String(row.id)) add('error',category,`Geri alınan işlem · ${row.id}`,'Geri alma kaydı bulunamıyor veya kaynak bağlantısı farklı.',target,targetId);
        }
    }
    for (const order of database.isEmirleri || []) {
        if (order.customerId === 'internal') continue;
        const charges = movements.filter(m => m.orderId != null && String(m.orderId) === String(order.id) && !isIncomeMovement(m));
        const net = roundMoney(charges.reduce((n,m) => n + (Number(m.bakiyeDegisimi) || 0), 0));
        const expected = order.bakiyeCariyeYansitildi === true ? roundMoney(order.total) : 0;
        if ((charges.length || expected) && net !== expected) add('review','İş Emri',order.orderNo || 'İş emri',`İş emrinin cari borç etkisi ${formatCurrency(net)}, beklenen ${formatCurrency(expected)} (${order.bakiyeCariyeYansitildi ? 'cariye yansıtıldı' : 'cariye yansıtılmadı'}). Teslim, fatura ve iptal kayıtları kontrol edilmeli.`,'order',order.id);
    }
    for (const sale of database.hizliSatislar || []) {
        const issue = getQuickSaleLinkError(sale, database);
        if (issue) add('error', 'Hızlı Satış', sale.satisNo, issue, 'quicksale', sale.id);
        const cut=(database.sacKesimleri||[]).find(c=>c.id===sale.sheetCutId);
        if(sale.status==='active'&&cut&&!cut.pieces?.length&&sale.cut?.remainderMode!=='none'&&Number(sale.cut?.en)*Number(sale.cut?.boy)<getSheetArea({en:cut.sourceEn,boy:cut.sourceBoy,kesikEn:cut.sourceKesikEn,kesikBoy:cut.sourceKesikBoy}))add('review','Hızlı Satış',sale.satisNo,'Kısmi kesimin kalan parçaları kaydedilmemiş. Gerçek kalan ölçüler kontrol edilmeli.','quicksale',sale.id);
    }
    for (const cut of database.sacKesimleri || []) {
        const issue = getSheetCutLinkError(cut, database);
        if (issue) add('error', 'Sac Kesimi', cut.kesimNo, issue, 'cut', cut.id);
    }
    for(const movement of movements.filter(m=>m.sheetPurchase)){const issue=getSheetPurchaseLinkError(movement,database);if(issue)add('error','Sac Alımı',movement.sheetPurchase.code,issue,'cari',movement.cariId);}
    return { findings, records: (database.stoklar || []).length + (database.isEmirleri || []).length + (database.sacKesimleri || []).length + (database.hizliSatislar || []).length + caris.length + invoices.length + movements.length + cash.length + accounts.length };
}

function showMoreAccountChecks() { accountCheckLimit += 50; renderAccountChecks(); }

function renderAccountChecks() {
    if (!document.getElementById('account-check-results')) return;
    const report = buildAccountCheckReport();
    const errors = report.findings.filter(f => f.severity === 'error').length;
    const reviews = report.findings.length - errors;
    document.getElementById('account-check-summary').innerHTML = financeSummaryCard('Kontrol edilen kayıt', String(report.records)) + financeSummaryCard('Uyuşmayan', String(errors), 'Bağlantı veya tutar farkı') + financeSummaryCard('İncelenecek', String(reviews), 'Eski veri / devir bilgisi') + financeSummaryCard('Kontrol sonucu', errors ? 'Kontrol gerekli' : reviews ? 'İnceleme gerekli' : 'Fark bulunmadı', 'Mevcut kayıtlar üzerinden');
    const filter = document.getElementById('account-check-filter').value;
    currentAccountCheckFindings = report.findings.filter(f => filter === 'all' || f.severity === filter).sort((a,b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1));
    document.getElementById('account-check-results').innerHTML = currentAccountCheckFindings.slice(0,accountCheckLimit).map((f,index) => `<article class="finance-check-item"><div><span class="finance-status ${f.severity}">${f.severity === 'error' ? 'Uyuşmayan' : 'İncelenecek'} · ${escapeHTML(f.category)}</span><h4>${escapeHTML(f.title)}</h4><p>${escapeHTML(f.detail)}</p></div><button type="button" class="btn btn-outline" onclick="openAccountCheckFinding(${index})">Kaydı İncele</button></article>`).join('') || `<div class="finance-empty"><strong>${report.records ? 'Bu görünümde bulgu yok.' : 'Henüz kontrol edilecek kayıt yok.'}</strong>${report.records ? 'Kontrol mevcut kayıtların tutar ve bağlantılarıyla sınırlıdır.' : 'Kayıtlar eklendikçe burada kontrol edebilirsiniz.'}</div>`;
    document.getElementById('account-check-more').hidden = currentAccountCheckFindings.length <= accountCheckLimit;
    document.getElementById('account-check-time').textContent = `Son kontrol: ${formatTRDateTime()}`;
}

function openAccountCheckFinding(index) {
    const f = currentAccountCheckFindings[index];
    if (!f) return;
    if (f.target === 'cut') return showSheetCutHistory(f.id);
    if(f.target==='stock'){const stock=getDBArray('stoklar').find(s=>s.id===f.id);document.getElementById('stok-search').value=stock?.kodu||'';location.hash='inventory';switchView('inventory');renderStoklar();return;}
    if(f.target==='order')return openOrderHistory(f.id);
    if (f.target === 'quicksale') { location.hash = 'quicksales'; switchView('quicksales'); return; }
    if (f.target === 'cheque') { location.hash = 'cheques'; switchView('cheques'); return; }
    if (f.target === 'invoice') return showFaturaDetail(f.id);
    if (f.target === 'cari' && f.id != null) return openCariDetay(f.id);
    const target = f.target === 'cash' ? 'cashbank' : 'accounts';
    location.hash = target; switchView(target);
}

function applyBackupStatus(status) {
    backupStatusRevision++;
    backupStatusView = status;
    renderBackupStatus();
}

async function refreshBackupStatus() {
    const revision = backupStatusRevision;
    if (!window.electronAPI?.getBackupStatus) { renderBackupStatus(); return; }
    try {
        const status = await window.electronAPI.getBackupStatus();
        if (revision === backupStatusRevision) applyBackupStatus(status);
    } catch (_) {
        if (revision === backupStatusRevision) applyBackupStatus({ success: false, error: 'Yedek bilgisi okunamadı.' });
    }
}

function renderBackupStatus() {
    const status = backupStatusView;
    const date = status?.lastSuccessAt ? new Date(status.lastSuccessAt) : null;
    const dateValid = date && Number.isFinite(date.getTime());
    const age = dateValid ? Date.now() - date.getTime() : Infinity;
    let state = 'warning', title = 'Henüz doğrulanmış yedek yok', detail = 'Ayarlar bölümünden yedek oluşturabilirsiniz.';
    if (!window.electronAPI?.sendBackup) { title = 'Yedekleme masaüstü uygulamasında kullanılabilir'; detail = 'Bu görünümde dosya yedeği oluşturulmaz.'; }
    else if (status?.error || status?.success === false) { state = 'error'; title = 'Yedekleme kontrol edilmeli'; detail = status.error || 'Son yedekleme tamamlanamadı.'; }
    else if (dateValid && status.available === false) { title = 'Son yedek dosyası bulunamıyor'; detail = 'Yeni bir yedek oluşturun.'; }
    else if (dateValid) { state = age > 86400000 ? 'warning' : 'success'; title = age > 86400000 ? 'Son yedek 24 saatten eski' : 'Yedekleme güncel'; detail = `Son başarılı yedek: ${formatTRDateTime(date)}${status.kind === 'manual' ? ' · Manuel' : status.kind === 'safety' ? ' · Güvenlik yedeği' : ' · Otomatik'}`; }
    if ((status?.error || status?.success === false) && dateValid) detail += ` Son başarılı yedek: ${formatTRDateTime(date)}.`;
    for (const id of ['dashboard-backup-status','settings-backup-status']) {
        const el = document.getElementById(id); if (!el) continue;
        el.dataset.state = state;
        el.innerHTML = `<i class="fa-solid ${state === 'success' ? 'fa-shield-halved' : 'fa-triangle-exclamation'}" aria-hidden="true"></i><div><strong>${escapeHTML(title)}</strong><small>${escapeHTML(detail)}</small></div>${id === 'dashboard-backup-status' ? '<button type="button" class="btn btn-outline" onclick="openAyarlarModal(); setSettingsTab(\'backup\'); refreshBackupStatus()">Yedekleme</button>' : '<button type="button" class="btn btn-outline" onclick="refreshBackupStatus()">Durumu Yenile</button>'}`;
    }
}

function renderNumberingExamples() {
    document.querySelectorAll('[data-numbering-preview]').forEach(output => {
        const type = output.dataset.numberingPreview, prefix = document.getElementById(output.dataset.prefixInput)?.value.trim().toUpperCase();
        if (!/^[A-Z][A-Z0-9]{0,11}$/.test(prefix || '')) { output.textContent = 'En fazla 12 harf/rakam kullanın.'; return; }
        output.textContent = type === 'stok' ? 'Örnek: ' + stockCodeForThickness(10, false, db, prefix) + ' · her kalınlığa ayrı sıra' : 'Sıradaki: ' + formatDatabaseSerial(db, type, false, prefix);
    });
    const body = document.getElementById('code-migration-list');
    if (body) body.innerHTML = (db.codeMigration?.mappings || []).map(m => `<tr><td>${m.type==='stok'?'Stok':'Cari'}</td><td>${escapeHTML(m.from || '—')}</td><td>${escapeHTML(m.to)}</td></tr>`).join('') || '<tr><td colspan="3">Dönüştürülen eski kod yok.</td></tr>';
}
