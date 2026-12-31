// AK LAZER ERP — Yükleme anında çalışan kodlar (özgün sırasıyla): veritabanı hazırlığı, olay dinleyicileri, açılış.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeConfirmation) {
        event.preventDefault();
        event.stopImmediatePropagation();
        resolveConfirmation(false);
    }
});

if (!IS_AUTOMATED_UI_TEST) {
    window.alert = message => showToast(String(message ?? ''));
}

document.addEventListener('focusin', event => prepareMoneyInput(event.target), true);

document.addEventListener('change', event => normalizeMoneyInput(event.target), true);

document.addEventListener('keydown', event => {
    if (event.key === 'Enter') normalizeMoneyInput(event.target);
}, true);

document.addEventListener('DOMContentLoaded', () => {
    MONEY_INPUT_IDS.forEach(id => prepareMoneyInput(document.getElementById(id)));
});

try {
    storedDBAtStartup = localStorage.getItem(DB_KEY);
} catch (error) {
    console.warn('Yerel veri önbelleği okunamadı:', error);
}

try {
    if (!storedDBAtStartup) throw new Error('Yerel veri bulunamadı.');
    db = validateAndNormalizeDB(storedDBAtStartup);
    startupHasValidLocalDB = true;
} catch (e) {
    db = JSON.parse(JSON.stringify(defaultDB));
}

document.addEventListener('keydown', event => {
    const activeModals = [...document.querySelectorAll('.modal-overlay.active')]
        .sort((a, b) => Number(a.dataset.modalOrder || 0) - Number(b.dataset.modalOrder || 0));
    const modal = activeModals.at(-1);
    if (!modal || modal.id === 'modal-confirm') return;

    if (event.key === 'Escape') {
        event.preventDefault();
        requestCloseModal(modal.id);
        return;
    }

    if (event.key !== 'Tab') return;
    const focusables = getModalFocusables(modal);
    if (!focusables.length) {
        event.preventDefault();
        const content = modal.querySelector('.modal-content');
        if (content) {
            content.tabIndex = -1;
            content.focus();
        }
        return;
    }

    const first = focusables[0];
    const last = focusables.at(-1);
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});

window.onhashchange = () => {
    const hash = window.location.hash.substring(1) || 'dashboard';
    switchView(hash);
    
    // Initial badge update
    setTimeout(updateNotifications, 500);
}

// (saveQuote and approveQuoteAsOrder are defined earlier in the file via getQuoteData)

// ========== ÇEK / SENET MODÜLÜ ==========

const CEK_SENET_TYPES = {
    alinan_cek: { label: 'Alınan Çek', icon: 'fa-money-check-dollar', direction: 'incoming' },
    verilen_cek: { label: 'Verilen Çek', icon: 'fa-money-check', direction: 'outgoing' },
    alinan_senet: { label: 'Alınan Senet', icon: 'fa-file-signature', direction: 'incoming' },
    verilen_senet: { label: 'Verilen Senet', icon: 'fa-file-contract', direction: 'outgoing' }
};

// ========== FATURALAR MODÜLÜ ==========

let invoiceTabFilter = 'kesilen';

document.addEventListener('DOMContentLoaded', async () => {
    const releaseStartup = startupHydrationPending ? lockStartupWorkspace() : () => {};
    // Each startup step runs on its own: a layout helper that fails must never stop the data file from
    // loading, otherwise saving stays locked ("Kayıtlar henüz yükleniyor") for the whole session.
    // Synchronous steps still run synchronously, as before; only real promises are awaited.
    const runStartupStep = async (label, step) => {
        if (typeof document === 'undefined' || !document) return;
        try {
            const result = step();
            if (result && typeof result.then === 'function') await result;
        } catch (e) {
            console.error(`Açılış adımı başarısız (${label}):`, e);
            if (typeof document !== 'undefined' && document) addLog(`Açılış adımı başarısız: ${label} - ${e?.message || e}`);
        }
    };
    try {
        addLog("Uygulama başlatıldı.");
        await runStartupStep('çalışma alanı', initializeWorkspace);
        await runStartupStep('kapat düğmeleri', enhanceCloseButtons);
        await runStartupStep('teklif bölümleri', enhanceQuoteSections);
        await runStartupStep('sayfa işlemleri', enhanceInnerPageActions);
        await runStartupStep('sayfa düzeni', enhanceContentPageLayouts);
        await runStartupStep('filtre panelleri', enhanceFilterPanels);
        await runStartupStep('sürüm', renderAppVersion);
        await runStartupStep('veri dosyası', hydrateDBFromFileIfNeeded);
        await runStartupStep('teklif koşulları', applyQuoteTermDefaults);
        await runStartupStep('teklif formu', updateQuoteTypeUI);
        await runStartupStep('hazır kalemler', renderQuickQuoteItems);
        await runStartupStep('açılış sayfası', () => switchView(window.location.hash.substring(1) || 'dashboard'));
        await runStartupStep('güncelleme kontrolü', scheduleAutomaticUpdateCheck);
        await runStartupStep('yedek durumu', refreshBackupStatus);
        await runStartupStep('bekleyen bildirim', showPendingNotice);
        await runStartupStep('gelen kayıtlar', startInboxWatch);
    } finally {
        if (typeof document !== 'undefined' && document) releaseStartup();
    }
});
