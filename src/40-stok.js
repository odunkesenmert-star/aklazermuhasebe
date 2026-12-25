// AK LAZER ERP — Stok, kalan parça / hurda, stok hareketleri, sac kesimi, sac alımı, stok kodları.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

let sheetCutSaving = false;

function addStokMovement(stok, movement = {}) {
    if (!stok) return null;
    if (!Array.isArray(db.stokHareketleri)) db.stokHareketleri = [];
    const quantity = roundMoney(movement.miktar || 0);
    const record = {
        id: createRecordId(),
        stokId: stok.id,
        stokKodu: stok.kodu || '',
        stockPartNo: stok.partNo || null,
        stokAdi: stok.cinsi || '',
        tip: movement.tip || 'Hareket',
        alan: movement.alan || 'miktar',
        miktar: quantity,
        onceki: typeof movement.onceki === 'number' ? roundMoney(movement.onceki) : null,
        sonraki: typeof movement.sonraki === 'number' ? roundMoney(movement.sonraki) : null,
        aciklama: movement.aciklama || '',
        ref: movement.ref || '',
        tarih: movement.tarih || new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    };
    db.stokHareketleri.push(record);
    return record;
}

function getStockPrintChips(stock) {
    if (!stock) return [];
    return [printableText(stock.cinsi), Number(stock.mm) > 0 ? `${formatPrintQuantity(stock.mm)} mm` : '', Number(stock.en) > 0 && Number(stock.boy) > 0 ? `${Number(stock.en)} × ${Number(stock.boy)} mm${isNotchedSheet(stock) ? ' (L)' : ''}` : ''].filter(Boolean);
}

function getFilteredStoklarForReport() {
    const searchVal = normalizeSearchText(document.getElementById('stok-search')?.value || '');
    const filtered = getDBArray('stoklar').filter(s => !s.cutVoided && (Number(s.miktar || 0) !== 0 || Number(s.kg || 0) !== 0 || (Number(s.kritikSeviye) > 0 && !s.isPasif))).filter(s =>
        normalizeSearchText(s.cinsi).includes(searchVal) ||
        normalizeSearchText(codeSearchText(s)).includes(searchVal)
    );
    return filterByReportDate('inventory', filtered);
}

function getFilteredFirelerForReport() {
    const search = normalizeSearchText(document.getElementById('scraps-search')?.value || '');
    let rows = getDBArray('fireler');
    if (search) {
        rows = rows.filter(item => [item.cinsi, item.mm, item.en, item.boy, item.sahibi, item.tarih]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    return filterByReportDate('scraps', rows);
}

// The next sheet starts as our own, empty and without a customer.
function resetNewStockForm() {
    document.getElementById('input-stok-kg').dataset.basis = '';
    toggleStokCariSelect();
    const info = document.getElementById('new-sheet-weight-info');
    if (info) info.textContent = '';
    renderStockCodeHint();
}

window.toggleStokCariSelect = function() {
    const sahibi = document.getElementById('input-stok-sahibi').value;
    const container = document.getElementById('stok-cari-container');
    const maliyetContainer = document.getElementById('stok-maliyet-container');
    
    if (sahibi === 'musteri') {
        container.style.display = 'block';
        maliyetContainer.style.display = 'none';
        document.getElementById('input-stok-maliyet').value = 0;
    } else {
        container.style.display = 'none';
        maliyetContainer.style.display = 'block';
    }
};

window.toggleDuzenleStokCariSelect = function() {
    const sahibi = document.getElementById('input-duzenle-stok-sahibi')?.value || 'biz';
    const cariContainer = document.getElementById('duzenle-stok-cari-container');
    const maliyetContainer = document.getElementById('duzenle-stok-maliyet-container');
    if (cariContainer) cariContainer.style.display = sahibi === 'musteri' ? 'block' : 'none';
    if (maliyetContainer) maliyetContainer.style.display = sahibi === 'musteri' ? 'none' : 'block';
    if (sahibi === 'musteri') document.getElementById('input-duzenle-stok-maliyet').value = '0';
};

window.saveStok = function() {
    const unlock = beginModalSubmit('modal-stok');
    if (!unlock) return;
    try {
        const sahibi = document.getElementById('input-stok-sahibi').value;
        const cariId = document.getElementById('input-stok-cari').value;
        const cinsi = plainText(document.getElementById('input-stok-cinsi').value);
        const mm = document.getElementById('input-stok-mm').value;
        const miktar = Number(document.getElementById('input-stok-miktar').value || 0);
        if(document.getElementById('input-stok-kg').dataset.basis==='estimate' && !calculateNewSheetWeight(true)) return;
        const kgRaw = document.getElementById('input-stok-kg').value;
        const kg = Number(kgRaw);
        const en = Number(document.getElementById('input-stok-en').value || 0);
        const boy = Number(document.getElementById('input-stok-boy').value || 0);
        const girilenMaliyet = Number(document.getElementById('input-stok-maliyet').value || 0);
        const maliyet = sahibi === 'musteri' ? 0 : girilenMaliyet;
        const kritikSeviye = Number(document.getElementById('input-stok-kritik')?.value || 0);

        if (!validateModalFields('modal-stok', [
            { id: 'input-stok-mm', test: value => !!thicknessCodeKey(value), message: 'Geçerli bir sac kalınlığı girin.' },
            { id: 'input-stok-cinsi', test: value => !!plainText(value), message: 'Malzeme cinsi zorunludur.' },
            { id: 'input-stok-miktar', test: value => Number(value || 0) >= 0, message: 'Miktar negatif olamaz.' },
            { id: 'input-stok-kg', test: value => plainText(value) !== '' && Number(value) >= 0, message: 'Geçerli bir ağırlık girin.' },
            { id: 'input-stok-en', test: value => Number(value || 0) >= 0, message: 'En ölçüsü negatif olamaz.' },
            { id: 'input-stok-boy', test: value => Number(value || 0) >= 0, message: 'Boy ölçüsü negatif olamaz.' },
            { id: 'input-stok-maliyet', test: value => Number(value || 0) >= 0, message: 'Maliyet negatif olamaz.' },
            { id: 'input-stok-kritik', test: value => Number(value || 0) >= 0, message: 'Kritik seviye negatif olamaz.' },
            { id: 'input-stok-cari', test: value => sahibi !== 'musteri' || !!value, message: 'Müşteri malzemesi için sahibi seçin.' }
        ])) return;
        if (![miktar, kg, en, boy, girilenMaliyet, kritikSeviye].every(Number.isFinite)) return;

        let sahibiText = "Biz";
        if (sahibi === 'musteri') {
            const cari = db.cariler.find(c => c.id == cariId);
            sahibiText = cari ? cari.adi : "Müşteri";
        }

        const stok = {
            id: createRecordId(),
            kodu: stockCodeForThickness(mm, true),
            cinsi: cinsi,
            mm: mm,
            en,
            boy,
            ebat: `${en || ''}x${boy || ''}`,
            miktar: miktar,
            kg: kg,
            weightBasis: document.getElementById('input-stok-kg').dataset.basis === 'estimate' ? 'estimate' : 'manual',
            maliyet: maliyet,
            costUnit: 'kg',
            kritikSeviye: kritikSeviye,
            sahibi: sahibiText,
            sahibiTipi: sahibi,
            // Our own stock carries no customer link, even if a customer was picked before switching back.
            cariId: sahibi === 'musteri' ? cariId : '',
            tarih: formatTRDate()
        };
        db.stoklar.push(stok);
        addStokMovement(stok, {
            tip: 'Stok Girişi',
            alan: 'miktar',
            miktar,
            onceki: 0,
            sonraki: miktar,
            aciklama: sahibi === 'musteri' ? `${sahibiText} emanet malzeme girişi` : 'Yeni malzeme girişi',
            ref: stok.kodu
        });
        if (kg > 0) addStokMovement(stok, { tip: 'Stok Girişi', alan: 'kg', miktar: kg, onceki: 0, sonraki: kg, aciklama: 'Yeni malzeme ağırlığı', ref: stok.kodu });
        addAuditLog('Oluşturuldu', 'Stok', stok.id, `${stok.kodu} / ${stok.cinsi} / ${stok.miktar} adet / ${kg} KG`);
        
        saveDB();
        closeModal('modal-stok');
        renderStoklar();
        
        resetModalFields(document.getElementById('modal-stok'));
        resetNewStockForm();
    } catch(e) {
        alert("Stok kaydedilirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
}

window.openStokDuzenleModal = function(id) {
    if (getDBArray('stoklar').some(s => s.id == id && s.originCutId)) return alert('Kalan parçanın miktarı kesim veya satışla değişir. Hatalı kayıt için Kesim Geçmişi bölümündeki Geri Al işlemini kullanın.');
    const stok = db.stoklar.find(s => s.id === id);
    if (!stok) return;

    document.getElementById('input-duzenle-stok-id').value = stok.id;
    document.getElementById('input-duzenle-stok-cinsi').value = stok.cinsi;
    document.getElementById('input-duzenle-stok-mm').value = stok.mm || '';
    document.getElementById('input-duzenle-stok-miktar').value = stok.miktar;
    const legacyEbat = String(stok.ebat || '').match(/^\s*([\d.,]+)\s*[xX×]\s*([\d.,]+)\s*$/);
    document.getElementById('input-duzenle-stok-en').value = stok.en ?? (legacyEbat ? (parseTRAmount(legacyEbat[1]) || '') : '');
    document.getElementById('input-duzenle-stok-boy').value = stok.boy ?? (legacyEbat ? (parseTRAmount(legacyEbat[2]) || '') : '');
    document.getElementById('input-duzenle-stok-kg').value = stok.kg ?? '';
    document.getElementById('input-duzenle-stok-maliyet').value = stok.maliyet || 0;
    document.getElementById('input-duzenle-stok-sahibi').value = stok.sahibiTipi || 'biz';
    const ownerSelect = document.getElementById('input-duzenle-stok-cari');
    const owner = stok.cariId ? getDBArray('cariler').find(cari => String(cari.id) === String(stok.cariId)) : null;
    // A passive owner is not in the list, but the card still belongs to them.
    if (owner && ![...ownerSelect.options].some(option => option.value === String(owner.id))) ownerSelect.add(new Option(`${owner.adi} (${owner.kodu || '-'})`, owner.id));
    ownerSelect.value = stok.cariId || '';
    document.getElementById('input-duzenle-stok-kg').dataset.manual = '';
    const kritikEl = document.getElementById('input-duzenle-stok-kritik');
    if (kritikEl) kritikEl.value = stok.kritikSeviye || 0;

    toggleDuzenleStokCariSelect();

    renderStockCodeHint(true);
    openModal('modal-stok-duzenle');
};

// Changing the plate count changes the weight with it, unless the weight was written by hand.
window.syncEditedStockWeight = function() {
    const weight = document.getElementById('input-duzenle-stok-kg');
    const stok = getDBArray('stoklar').find(item => String(item.id) === document.getElementById('input-duzenle-stok-id').value);
    const count = Number(document.getElementById('input-duzenle-stok-miktar').value);
    if (!stok || weight.dataset.manual === 'true' || !(count > 0) || !(Number(stok.miktar) > 0) || !(Number(stok.kg) > 0)) return;
    weight.value = count === Number(stok.miktar) ? stok.kg : roundMoney(Number(stok.kg) / Number(stok.miktar) * count);
};

window.updateStok = function() {
    const unlock = beginModalSubmit('modal-stok-duzenle', 'Güncelleniyor...');
    if (!unlock) return;
    try {
        const id = parseInt(document.getElementById('input-duzenle-stok-id').value);
        const cinsi = plainText(document.getElementById('input-duzenle-stok-cinsi').value);
        const mm = document.getElementById('input-duzenle-stok-mm').value;
        const miktar = Number(document.getElementById('input-duzenle-stok-miktar').value || 0);
        const kg = Number(document.getElementById('input-duzenle-stok-kg').value || 0);
        const en = Number(document.getElementById('input-duzenle-stok-en').value || 0);
        const boy = Number(document.getElementById('input-duzenle-stok-boy').value || 0);
        const sahibiTipi = document.getElementById('input-duzenle-stok-sahibi').value || 'biz';
        const cariId = document.getElementById('input-duzenle-stok-cari').value || '';
        const maliyet = Number(document.getElementById('input-duzenle-stok-maliyet').value || 0);
        const kritikSeviye = Number(document.getElementById('input-duzenle-stok-kritik')?.value || 0);

        if (!validateModalFields('modal-stok-duzenle', [
            { id: 'input-duzenle-stok-mm', test: value => !!thicknessCodeKey(value), message: 'Geçerli bir sac kalınlığı girin.' },
            { id: 'input-duzenle-stok-cinsi', test: value => !!plainText(value), message: 'Malzeme cinsi zorunludur.' },
            { id: 'input-duzenle-stok-miktar', test: value => Number(value || 0) >= 0, message: 'Miktar negatif olamaz.' },
            { id: 'input-duzenle-stok-kg', test: value => plainText(value) !== '' && Number(value) >= 0, message: 'Geçerli bir ağırlık girin.' },
            { id: 'input-duzenle-stok-en', test: value => Number(value || 0) >= 0, message: 'En ölçüsü negatif olamaz.' },
            { id: 'input-duzenle-stok-boy', test: value => Number(value || 0) >= 0, message: 'Boy ölçüsü negatif olamaz.' },
            { id: 'input-duzenle-stok-maliyet', test: value => Number(value || 0) >= 0, message: 'Maliyet negatif olamaz.' },
            { id: 'input-duzenle-stok-kritik', test: value => Number(value || 0) >= 0, message: 'Kritik seviye negatif olamaz.' },
            { id: 'input-duzenle-stok-cari', test: value => sahibiTipi !== 'musteri' || !!value, message: 'Müşteri malzemesi için sahibi seçin.' }
        ])) return;
        if (![miktar, kg, en, boy, maliyet, kritikSeviye].every(Number.isFinite)) return;

        const stok = db.stoklar.find(s => s.id === id);
        if (!stok) return;
        if(stok.purchaseMovementId) {
            // The purchase owns size, weight and price; the warning level is only the shop's own reminder.
            const unchanged = cinsi === stok.cinsi && Number(mm) === Number(stok.mm) && miktar === Number(stok.miktar) && kg === Number(stok.kg) && en === Number(stok.en) && boy === Number(stok.boy) && maliyet === (Number(stok.maliyet) || 0) && sahibiTipi === (stok.sahibiTipi || 'biz');
            if(!unchanged)return alert('Alıma bağlı stok doğrudan değiştirilemez. Cari geçmişinden sac alımını düzeltin.');
            stok.kritikSeviye = kritikSeviye;
            addAuditLog('Güncellendi', 'Stok', stok.id, `${stok.kodu || '-'} / kritik seviye ${kritikSeviye}`);
            saveDB();closeModal('modal-stok-duzenle');renderStoklar();
            return;
        }
        if (stok.originCutId) return alert('Kesimden oluşan parça doğrudan değiştirilemez. Kesim Geçmişi bölümünü kullanın.');
        if (getDBArray('sacKesimleri').some(c => c.status === 'active' && c.stokId === id) && (Number(stok.en) !== en || Number(stok.boy) !== boy || Number(stok.mm) !== Number(mm) || stok.cinsi !== cinsi || (stok.sahibiTipi || 'biz') !== sahibiTipi || String(stok.cariId || '') !== String(cariId))) return alert('Bu malzeme kesim geçmişine bağlı. Cinsi, ölçüsü ve sahibi değiştirilemez.');
        if (sahibiTipi === 'musteri' && getDBArray('hizliSatislar').some(s => s.stokId === id && s.status === 'active')) return alert('Bu stokta geçerli hızlı satış var. Sahiplik değişmeden önce ilgili satışları kontrol edin.');
        const reservedQuantity = getReservedStockQuantity(stok.id, 'miktar');
        if (miktar < reservedQuantity) {
            return alert(`Bu malzemeden ${reservedQuantity} adet/plaka açık iş emirlerine ayrıldı. Stok bu miktarın altına düşürülemez.`);
        }
        const reservedKg = getReservedStockQuantity(stok.id, 'kg');
        if (kg < reservedKg) return alert(`Bu malzemeden ${reservedKg} KG açık iş emirlerine ayrıldı. Ağırlık bu miktarın altına düşürülemez.`);
        const reservationError = getStockEditReservationError(stok, { miktar, kg, en, boy, mm });
        if (reservationError) return alert(reservationError);
        const eskiMiktar = Number(stok.miktar) || 0;
        const eskiKg = Number(stok.kg) || 0;

        if (thicknessCodeKey(stok.mm) !== thicknessCodeKey(mm)) {
            const oldCode = stok.kodu;
            stok.kodu = stockCodeForThickness(mm, true);
            rememberDisplayCode(stok, oldCode);
            addAuditLog('Güncellendi', 'Stok Kodu', stok.id, `${oldCode} → ${stok.kodu} · Kalınlık düzeltmesi`);
        }
        stok.cinsi = cinsi;
        stok.mm = mm;
        stok.miktar = miktar;
        if(Number(stok.kg)!==kg) stok.weightBasis='manual';
        stok.kg = kg;
        stok.en = en;
        stok.boy = boy;
        stok.ebat = `${en || ''}x${boy || ''}`;
        stok.sahibiTipi = sahibiTipi;
        stok.cariId = sahibiTipi === 'musteri' ? cariId : '';
        stok.sahibi = sahibiTipi === 'musteri' ? (findCariByReference(cariId)?.adi || 'Müşteri') : 'Biz';
        stok.kritikSeviye = kritikSeviye;
        stok.maliyet = sahibiTipi === 'musteri' ? 0 : maliyet;
        stok.costUnit='kg';stok.costReviewRequired=false;
        if (roundMoney(eskiMiktar) !== roundMoney(miktar)) {
            addStokMovement(stok, {
                tip: 'Stok Düzeltme',
                alan: 'miktar',
                miktar: roundMoney(miktar - eskiMiktar),
                onceki: eskiMiktar,
                sonraki: miktar,
                aciklama: 'Malzeme düzenleme ekranından miktar değiştirildi',
                ref: stok.kodu
            });
        }
        if (roundMoney(eskiKg) !== roundMoney(kg)) {
            addStokMovement(stok, { tip: 'Stok Düzeltme', alan: 'kg', miktar: roundMoney(kg - eskiKg), onceki: eskiKg, sonraki: kg, aciklama: 'Malzeme düzenleme ekranından ağırlık değiştirildi', ref: stok.kodu });
        }
        addAuditLog('Güncellendi', 'Stok', stok.id, `${stok.kodu || '-'} / ${stok.cinsi} / ${eskiMiktar} -> ${miktar} adet / ${eskiKg} -> ${kg} KG`);

        saveDB();
        closeModal('modal-stok-duzenle');
        renderStoklar();
    } catch(e) {
        alert("Stok güncellenirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
};

window.deleteStok = function(id) {
    if(getDBArray('stoklar').some(s=>s.id===id&&s.purchaseMovementId))return alert('Bu stok sac alımına bağlı. Cari geçmişinden alımı geri alın.');
    if (isSheetCutStockLinked(id)) return alert('Bu malzeme kesim geçmişine bağlı olduğu için silinemez.');
    const stok = db.stoklar.find(s => s.id === id);
    if (!stok) return alert('Stok kaydı bulunamadı.');

    if (getDBArray('hizliSatislar').some(item => item.stokId == id)) return alert('Bu stok hızlı satış geçmişine bağlı olduğu için silinemez.');
    const linkedOrders = getDBArray('isEmirleri').filter(item => recordUsesStock(item, id)).length;
    const linkedQuotes = getDBArray('teklifler').filter(item => recordUsesStock(item, id)).length;
    if (linkedOrders || linkedQuotes) {
        const details = [
            linkedOrders ? `${linkedOrders} iş emri` : '',
            linkedQuotes ? `${linkedQuotes} teklif` : ''
        ].filter(Boolean).join(', ');
        return alert(`Bu malzemeye bağlı ${details} var. Geçmiş kayıtların bozulmaması için stok silinemez.`);
    }

    confirmAction('Bu malzeme kaydı ve mevcut stok miktarı silinsin mi?', () => {
        if (isSheetCutStockLinked(id)) return alert('Bu malzeme kesim geçmişine bağlı olduğu için silinemez.');
        if (getDBArray('hizliSatislar').some(item => item.stokId == id)) return alert('Bu stok hızlı satış geçmişine bağlı olduğu için silinemez.');
        addStokMovement(stok, {
            tip: 'Stok Silindi',
            alan: 'miktar',
            miktar: -(Number(stok.miktar) || 0),
            onceki: Number(stok.miktar) || 0,
            sonraki: 0,
            aciklama: 'Malzeme kaydı silindi',
            ref: stok.kodu || ''
        });
        if (Number(stok.kg) > 0) addStokMovement(stok, { tip: 'Stok Silindi', alan: 'kg', miktar: -Number(stok.kg), onceki: Number(stok.kg), sonraki: 0, aciklama: 'Malzeme kaydı silindi', ref: stok.kodu || '' });
        db.stoklar = db.stoklar.filter(s => s.id !== id);
        addAuditLog('Silindi', 'Stok', stok.id, `${stok.kodu || '-'} / ${stok.cinsi || 'Malzeme'}`);
        saveDB();
        renderStoklar();
        showToast({ type: 'success', title: 'Stok silindi', message: `${stok.cinsi || stok.kodu || 'Malzeme'} kaydı kaldırıldı.` });
    }, { title: 'Stok Kaydını Sil', confirmLabel: 'Stoğu Sil' });
}

window.toggleFireCariSelect = function() {
    const sahibi = document.getElementById('input-fire-sahibi').value;
    const container = document.getElementById('fire-cari-container');
    container.style.display = sahibi === 'musteri' ? 'block' : 'none';
};

window.openFireModal = function(id = '') {
    if (getDBArray('fireler').some(f => f.id == id && f.cutId)) return alert('Bu hurda kesim kaydına bağlı. Kesim Geçmişi bölümünden işlem yapın.');
    const record = id ? getDBArray('fireler').find(item => String(item.id) === String(id)) : null;
    const orderSelect = document.getElementById('input-fire-is-emri');
    if (orderSelect) {
        orderSelect.innerHTML = '<option value="">İş emrine bağlı değil</option>' + getDBArray('isEmirleri')
            .filter(order => order.durum !== 'İptal')
            .slice().reverse()
            .map(order => `<option value="${order.id}">${escapeHTML(order.orderNo || 'İş emri')} · ${escapeHTML(order.customerName || '-')}</option>`).join('');
    }
    resetAttachmentInputs('input-fire-ek', 'input-fire-ek-not');
    const cariSelect = document.getElementById('input-fire-cari');
    if (cariSelect) {
        cariSelect.innerHTML = '<option value="">Müşteri seçin...</option>' + getDBArray('cariler')
            .filter(cari => !cari.isPasif || String(cari.id) === String(record?.cariId || ''))
            .map(cari => `<option value="${cari.id}">${escapeHTML(cari.adi)} (${escapeHTML(cari.kodu || '-')})</option>`).join('');
    }
    document.getElementById('input-fire-id').value = record?.id || '';
    document.getElementById('input-fire-sahibi').value = record?.sahibiTipi || 'biz';
    document.getElementById('input-fire-tur').value = record?.tur || 'fire';
    document.getElementById('input-fire-cari').value = record?.cariId || '';
    document.getElementById('input-fire-cinsi').value = record?.cinsi || '';
    document.getElementById('input-fire-mm').value = record?.mm || '';
    document.getElementById('input-fire-en').value = record?.en || '';
    document.getElementById('input-fire-boy').value = record?.boy || '';
    document.getElementById('input-fire-miktar').value = record?.miktar ?? 1;
    document.getElementById('input-fire-kg').value = record?.kg || '';
    document.getElementById('input-fire-is-emri').value = record?.isEmriId || '';
    document.getElementById('input-fire-neden').value = record?.neden || '';
    document.getElementById('input-fire-ek-not').value = record?.ek?.note || '';
    document.getElementById('modal-fire-title').textContent = record ? 'Fire / Parça Kaydını Düzenle' : 'Yeni Fire / Parça Kaydı';
    document.getElementById('btn-fire-save').textContent = record ? 'Değişiklikleri Kaydet' : 'Kaydet';
    toggleFireCariSelect();
    openModal('modal-fire');
};

window.saveFire = function() {
    const unlock = beginModalSubmit('modal-fire');
    if (!unlock) return;
    try {
        const id = document.getElementById('input-fire-id')?.value || '';
        const existing = id ? getDBArray('fireler').find(item => String(item.id) === String(id)) : null;
        if (existing?.cutId) return alert('Kesime bağlı hurda doğrudan değiştirilemez.');
        const sahibi = document.getElementById('input-fire-sahibi').value;
        const cariId = document.getElementById('input-fire-cari').value;
        const cinsi = plainText(document.getElementById('input-fire-cinsi').value);
        const mm = Number(document.getElementById('input-fire-mm').value || 0);
        const en = Number(document.getElementById('input-fire-en').value || 0);
        const boy = Number(document.getElementById('input-fire-boy').value || 0);
        const miktar = Number(document.getElementById('input-fire-miktar').value || 0);
        const kg = Number(document.getElementById('input-fire-kg').value || 0);
        const tur = document.getElementById('input-fire-tur').value || 'fire';
        const isEmriId = document.getElementById('input-fire-is-emri').value || '';
        const neden = plainText(document.getElementById('input-fire-neden').value);
        const attachmentInput = document.getElementById('input-fire-ek');
        const attachmentNote = plainText(document.getElementById('input-fire-ek-not')?.value || '');
        const hasNewAttachment = !!attachmentInput?.files?.[0];
        const newAttachment = getAttachmentFromInputs('input-fire-ek', 'input-fire-ek-not');
        const ek = existing?.ek && !hasNewAttachment
            ? { ...existing.ek, note: attachmentNote }
            : newAttachment;

        if (!validateModalFields('modal-fire', [
            { id: 'input-fire-cinsi', test: value => !!plainText(value), message: 'Malzeme cinsi zorunludur.' },
            { id: 'input-fire-mm', test: value => Number(value) > 0, message: 'Kalınlığı sıfırdan büyük girin.' },
            { id: 'input-fire-en', test: value => Number(value) > 0, message: 'En ölçüsünü sıfırdan büyük girin.' },
            { id: 'input-fire-boy', test: value => Number(value) > 0, message: 'Boy ölçüsünü sıfırdan büyük girin.' },
            { id: 'input-fire-miktar', test: value => Number(value || 0) >= 0, message: 'Miktar negatif olamaz.' },
            { id: 'input-fire-kg', test: value => Number(value || 0) >= 0, message: 'Ağırlık negatif olamaz.' },
            { id: 'input-fire-cari', test: value => sahibi !== 'musteri' || !!value, message: 'Müşteri parçası için sahibi seçin.' }
        ])) return;
        if (![mm, en, boy, miktar, kg].every(Number.isFinite)) return;

        let sahibiText = "Biz";
        if (sahibi === 'musteri') {
            const cari = db.cariler.find(c => c.id == cariId);
            sahibiText = cari ? cari.adi : "Müşteri";
        }

        const order = isEmriId ? getDBArray('isEmirleri').find(item => item.id == isEmriId) : null;
        const record = existing || {
            id: createRecordId(),
            tarih: formatTRDate()
        };
        Object.assign(record, {
            cinsi, mm, en, boy, miktar, kg, tur, neden,
            sahibi: sahibiText,
            sahibiTipi: sahibi,
            cariId: sahibi === 'musteri' ? cariId : '',
            isEmriId: order?.id || null,
            isEmriNo: order?.orderNo || '',
            ek
        });
        if (!existing) db.fireler.push(record);
        if (!existing || hasNewAttachment) scheduleAttachmentArchive(ek, 'Fire ve Parcalar', sahibiText);
        addAuditLog(existing ? 'Güncellendi' : 'Oluşturuldu', 'Fire / Parça', record.id, `${tur} / ${cinsi}${order ? ` / ${order.orderNo}` : ''}`);

        saveDB();
        closeModal('modal-fire');
        renderFireler();
        showToast({ type: 'success', title: existing ? 'Fire / parça güncellendi' : 'Fire / parça kaydedildi', message: `${cinsi} bilgileri kaydedildi.` });
        
        // Reset
        document.getElementById('input-fire-cinsi').value = '';
        document.getElementById('input-fire-mm').value = '';
        document.getElementById('input-fire-en').value = '';
        document.getElementById('input-fire-boy').value = '';
        document.getElementById('input-fire-miktar').value = '1';
        document.getElementById('input-fire-kg').value = '';
        document.getElementById('input-fire-neden').value = '';
        document.getElementById('input-fire-id').value = '';
        resetAttachmentInputs('input-fire-ek', 'input-fire-ek-not');
    } catch(e) {
        alert("Fire kaydedilirken hata oluştu: " + e.message);
    } finally {
        unlock();
    }
}

window.deleteFire = function(id) {
    if (getDBArray('fireler').some(f => f.id == id && f.cutId)) return alert('Kesime bağlı hurda doğrudan silinemez. Kesim Geçmişi bölümünü kullanın.');
    const fire = db.fireler.find(f => f.id === id);
    if (!fire) return alert('Fire kaydı bulunamadı.');
    confirmAction('Bu fire/parça kaydı silinsin mi?', () => {
        db.fireler = db.fireler.filter(f => f.id !== id);
        addAuditLog('Silindi', 'Fire / Parça', fire.id, `${fire.tur || 'fire'} / ${fire.cinsi || '-'}`);
        saveDB();
        renderFireler();
        showToast({ type: 'success', title: 'Fire kaydı silindi', message: `${fire.cinsi || 'Fire/parça'} kaydı kaldırıldı.` });
    }, { title: 'Fire Kaydını Sil', confirmLabel: 'Kaydı Sil' });
}

function renderFireler() {
    try {
        const tbody = document.getElementById('scraps-tbody');
        if (!tbody) return;

        const fireler = getFilteredFirelerForReport();
        const reversedFireler = applyListSort('scraps', [...fireler].reverse(), {
            material: item => item.cinsi || '',
            thickness: item => Number(item.mm) || 0,
            size: item => `${item.en || ''}x${item.boy || ''}`,
            owner: item => item.sahibi || '',
            date: item => parseTRDate(item.tarih || '')
        });

        // Sayfalama (Pagination) - Fireler
        window.pageScraps = window.pageScraps || 1;
        const itemsPerPage = getListPageSize('scraps');
        const totalPages = Math.ceil(reversedFireler.length / itemsPerPage) || 1;
        
        if (window.pageScraps > totalPages) window.pageScraps = totalPages;
        if (window.pageScraps < 1) window.pageScraps = 1;

        const startIndex = (window.pageScraps - 1) * itemsPerPage;
        const paginatedItems = reversedFireler.slice(startIndex, startIndex + itemsPerPage);

        // Update pagination UI
        const pageInfo = document.getElementById('scraps-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageScraps, totalPages, reversedFireler.length, itemsPerPage);

        const btnPrev = document.getElementById('btn-scraps-prev');
        const btnNext = document.getElementById('btn-scraps-next');
        
        if (btnPrev) btnPrev.disabled = window.pageScraps <= 1;
        if (btnNext) btnNext.disabled = window.pageScraps >= totalPages;

        tbody.innerHTML = paginatedItems.length ? paginatedItems.map(f => `
            <tr>
                ${renderSelectionCell('scraps', f.id)}
                <td>${escapeHTML(f.cinsi || '-')}<br><span class="dashboard-muted-text">${f.tur === 'kullanilabilir' ? 'Kullanılabilir Parça' : (f.tur === 'hurda' ? 'Hurda' : 'Fire')}${f.miktar ? ` · ${escapeHTML(f.miktar)} adet` : ''}${f.kg ? ` · ${escapeHTML(f.kg)} kg` : ''}</span>${renderAttachmentBadge(f)}</td>
                <td>${escapeHTML(f.mm || '-')} mm</td>
                <td>${escapeHTML(f.en || '-')}x${escapeHTML(f.boy || '-')}</td>
                <td><span class="badge ${f.sahibiTipi === 'musteri' ? 'info' : 'success'}">${escapeHTML(f.sahibi || 'Biz')}</span>${f.isEmriNo ? `<br><button type="button" class="linked-record-button" onclick="openOrderHistory('${f.isEmriId}')">${escapeHTML(f.isEmriNo)}</button>` : ''}</td>
                <td>${escapeHTML(f.tarih || '-')}${f.neden ? `<br><span class="dashboard-muted-text">${escapeHTML(f.neden)}</span>` : ''}</td>
                <td><div class="table-actions destructive-actions">
                    <button class="btn btn-outline table-action-button" aria-label="Fire veya parça kaydını düzenle" title="Düzenle" onclick="openFireModal('${f.id}')"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Düzenle</button>
                    <button class="btn btn-danger table-action-button" aria-label="Fire veya parça kaydını sil" title="Sil" onclick="deleteFire(${f.id})"><i class="fa-solid fa-trash" aria-hidden="true"></i> Sil</button>
                </div></td>
            </tr>
        `).join('') : renderTableEmptyState(7, 'Fire veya artık parça bulunamadı.', 'Yeni bir parça kaydı ekleyebilir veya tarih filtresini değiştirebilirsiniz.', 'fa-recycle');
        updateReportSelectionUI('scraps');
    } catch(e) {
        console.error("renderFireler error:", e);
    }
}

window.prevScrapsPage = function() {
    if (window.pageScraps > 1) {
        window.pageScraps--;
        renderFireler();
    }
}

window.nextScrapsPage = function() {
    window.pageScraps = (window.pageScraps || 1) + 1;
    renderFireler();
}

function getCriticalStockItems() {
    return getDBArray('stoklar').filter(stok => {
        const threshold = Number(stok.kritikSeviye) || 0;
        if (threshold <= 0) return false;
        return getStockTrackQuantity(stok).value <= threshold;
    });
}

function getCriticalStockSummaryText(items) {
    if (!items.length) return 'Kritik stok yok';
    const first = items[0];
    const tracked = getStockTrackQuantity(first);
    return `${plainText(first.cinsi || first.kodu || 'Malzeme')} (${tracked.value}/${first.kritikSeviye} ${tracked.unit})`;
}

function getStockTrackQuantity(stok) {
    const plateAmount = Number(stok?.miktar) || 0;
    const kgAmount = Number(stok?.kg) || 0;
    const field = plateAmount > 0 || kgAmount <= 0 ? 'miktar' : 'kg';
    const physical = field === 'miktar' ? plateAmount : kgAmount;
    const reserved = getReservedStockQuantity(stok?.id, field);
    return {
        value: Math.max(0, roundMoney(physical - reserved)),
        physical,
        reserved,
        field,
        unit: field === 'miktar' ? 'adet' : 'kg'
    };
}

// "order" may be a one-type order or one stock part of an order made of lines (see getOrderStockParts).
function getOrderStockField(order) {
    return order.stockField || (order.islemTipi === 'hammadde' ? 'kg' : 'miktar');
}

function getOrderStockUsage(order) {
    if (!order || !order.stokId || String(order.stokId) === '0') return null;
    const field = getOrderStockField(order);
    const quantity = roundMoney(field === 'kg' ? order.kgAmount : order.stokQty);
    if (quantity <= 0) return null;
    return { field, quantity, unit: field === 'kg' ? 'KG' : 'adet/plaka' };
}

function orderReservesStock(order, part = order) {
    return part?.stokDusuldu !== true && isOpenOrder(order || {});
}

// An L-shaped sheet is kept as its outer size (en × boy) plus the size of the missing corner (kesikEn × kesikBoy).
function isNotchedSheet(sheet) {
    return Number(sheet?.kesikEn) > 0 && Number(sheet?.kesikBoy) > 0;
}

function getSheetArea(sheet) {
    return Number(sheet.en) * Number(sheet.boy) - (isNotchedSheet(sheet) ? Number(sheet.kesikEn) * Number(sheet.kesikBoy) : 0);
}

function formatSheetSize({ en, boy, kesikEn, kesikBoy }) {
    return `${en}x${boy}${isNotchedSheet({ kesikEn, kesikBoy }) ? ` L (eksik köşe ${kesikEn}x${kesikBoy})` : ''}`;
}

// Whether a piece, itself possibly L-shaped, can lie in the sheet without reaching into the missing corner.
function doesPieceFitSheet(piece, sheet) {
    const [width, length] = [Number(sheet.en), Number(sheet.boy)];
    const [cornerWidth, cornerLength] = isNotchedSheet(sheet) ? [Number(sheet.kesikEn), Number(sheet.kesikBoy)] : [0, 0];
    const [gapWidth, gapLength] = isNotchedSheet(piece) ? [Number(piece.kesikEn), Number(piece.kesikBoy)] : [0, 0];
    return [[Number(piece.en), Number(piece.boy), gapWidth, gapLength], [Number(piece.boy), Number(piece.en), gapLength, gapWidth]].some(([x, y, gapX, gapY]) => {
        const overX = x - (width - cornerWidth), overY = y - (length - cornerLength);
        return x <= width && y <= length && (overX <= 0 || overY <= 0 || (gapX >= overX && gapY >= overY));
    });
}

// Returns the missing corner as numbers, or nothing for a rectangle; a half-typed corner is an error.
function readSheetNotch(piece) {
    if (piece.kesikEn === undefined && piece.kesikBoy === undefined) return {};
    const kesikEn = Number(piece.kesikEn), kesikBoy = Number(piece.kesikBoy);
    if (!(kesikEn > 0 && kesikEn < Number(piece.en) && kesikBoy > 0 && kesikBoy < Number(piece.boy))) throw new Error('L şeklindeki parçanın eksik köşe ölçülerini girin. Eksik köşe, parçanın en ve boyundan küçük olmalıdır.');
    return { kesikEn, kesikBoy };
}

function isDimensionedSheet(stock) {
    return [stock?.en,stock?.boy,stock?.mm].every(value=>Number.isFinite(Number(value)) && Number(value)>0);
}

// A physical sheet has one count and one weight; both must move together.
function secondaryStockUsage(stock, field, quantity) {
    quantity=Number(quantity);
    if(!Number.isFinite(quantity)||quantity<=0)throw new Error('Geçerli stok miktarı girin.');
    const count=Number(stock.miktar)||0,kg=Number(stock.kg)||0;
    if(field==='miktar') {
        if((isDimensionedSheet(stock)||stock.originCutId)&&!Number.isSafeInteger(quantity))throw new Error('Plaka adedi tam sayı olmalıdır. Bir kısmını kesmek için ölçüyle kesimi kullanın.');
        return count>0&&kg>0 ? {field:'kg',quantity:roundMoney(kg*quantity/count)} : null;
    }
    if(field==='kg'&&isDimensionedSheet(stock)&&count>0&&kg>0) {
        const plates=Math.round(quantity*count/kg);
        if(plates<1||Math.abs(roundMoney(plates*kg/count)-quantity)>.001)throw new Error('Bu KG miktarı tam plaka adedine karşılık gelmiyor. Sacın bir kısmını kullanmak için Ölçüyle Kes / Kalan Parça işlemini seçin.');
        return {field:'miktar',quantity:plates};
    }
    return null;
}

function validateStockUsage(stock, field, quantity, excludeOrderId=null) {
    if(!stock||stock.isPasif||stock.cutVoided)throw new Error('Aktif stok kaydı bulunamadı.');
    if(!['miktar','kg'].includes(field)||!Number.isFinite(Number(quantity))||Number(quantity)<=0)throw new Error('Geçerli stok miktarı ve birimi girin.');
    const secondary=secondaryStockUsage(stock,field,quantity);
    for(const usage of [{field,quantity},secondary].filter(Boolean)) {
        // The KG of whole plates is rounded once when reserved and once when used, so it may differ by a hundredth.
        const allowance=usage===secondary&&usage.field==='kg'?.01:0;
        if(roundMoney(usage.quantity-getAvailableStockQuantity(stock,usage.field,excludeOrderId))>allowance)throw new Error('Kullanılabilir stok yetersiz. Diğer işlere ayrılan plaka ve KG miktarı birlikte korunur.');
    }
    return secondary;
}

// Plate/KG conversion depends on the card's count, weight and size, so an edit can turn a valid
// KG reservation into more plates than exist. Every waiting order must remain deliverable.
function getStockEditReservationError(stock, changes) {
    const orders = getDBArray('isEmirleri').map(order => ({ order, part: getOrderStockPart(order, stock.id) }))
        .filter(({ order, part }) => part && orderReservesStock(order, part));
    if (!orders.length) return '';
    const previous = { miktar: stock.miktar, kg: stock.kg, en: stock.en, boy: stock.boy, mm: stock.mm };
    try {
        Object.assign(stock, changes);
        for (const field of ['miktar', 'kg']) {
            const reserved = getReservedStockQuantity(stock.id, field);
            if (reserved > (Number(stock[field]) || 0)) return `Aktif iş emirleri bu karttan ${reserved} ${field === 'kg' ? 'KG' : 'adet/plaka'} ayırıyor. Yeni değerlerle bu ayrım karşılanamıyor; önce iş emirlerini kontrol edin.`;
        }
        for (const { order, part } of orders) {
            const usage = getOrderStockUsage(part);
            if (!usage) continue;
            try { validateStockUsage(stock, usage.field, usage.quantity, order.id); }
            catch (error) { return `${order.orderNo || 'İş emri'} yeni stok değerleriyle teslim edilemez: ${error.message}`; }
        }
        return '';
    } finally {
        Object.assign(stock, previous);
    }
}

function getReservedStockQuantity(stokId, field = 'miktar', excludeOrderId = null) {
    if (stokId === undefined || stokId === null || String(stokId) === '0') return 0;
    const stock=getDBArray('stoklar').find(s=>String(s.id)===String(stokId));
    const perPlate=Number(stock?.miktar)>0&&Number(stock?.kg)>0 ? Number(stock.kg)/Number(stock.miktar) : 0;
    return roundMoney(getDBArray('isEmirleri').reduce((total, order) => {
        const part = getOrderStockPart(order, stokId);
        if (!part || !orderReservesStock(order, part)) return total;
        if (excludeOrderId !== null && String(order.id) === String(excludeOrderId)) return total;
        const usage = getOrderStockUsage(part);
        if(!usage)return total;
        if(usage.field===field)return total+usage.quantity;
        if(!perPlate)return total;
        const converted=field==='kg' ? usage.quantity*perPlate : usage.quantity/perPlate;
        return total+(field==='miktar'&&isDimensionedSheet(stock)?Math.ceil(converted-1e-8):converted);
    }, 0));
}

function getAvailableStockQuantity(stok, field = 'miktar', excludeOrderId = null) {
    if (!stok) return 0;
    const physical = Number(stok[field]) || 0;
    const reserved = getReservedStockQuantity(stok.id, field, excludeOrderId);
    return Math.max(0, roundMoney(physical - reserved));
}

function getQuoteReservationOrderId() {
    const quote = getDBArray('teklifler').find(item => item.id === activeQuoteId);
    if (!quote?.orderId) return null;

    const readNumber = id => Number(document.getElementById(id)?.value || 0);
    const terms = readQuoteTermFields();
    const formState = {
        teslimSuresi: terms.teslimSuresi,
        odemeSekli: terms.odemeSekli,
        gecerlilikGun: terms.gecerlilikGun,
        ozelKosullar: terms.ozelKosullar.join('\n'),
        islemTipi: document.getElementById('quote-type')?.value || 'lazer',
        customerId: document.getElementById('quote-customer')?.value || '',
        description: plainText(document.getElementById('quote-description')?.value || ''),
        minutes: readNumber('quote-minutes'),
        rate: readNumber('quote-rate'),
        kgAmount: readNumber('quote-kg-amount'),
        kgPrice: readNumber('quote-kg-price'),
        stokId: document.getElementById('quote-material')?.value || '0',
        stokQty: readNumber('quote-material-qty'),
        discountPercent: readNumber('quote-discount'),
        taxRate: readNumber('quote-tax-rate'),
        total: quote.total
    };
    if (getQuoteOperationMeta(formState.islemTipi).pricing === 'items') {
        // The one-type fields are hidden on this form and carry no meaning for it.
        Object.assign(formState, { minutes: 0, rate: 0, kgAmount: 0, kgPrice: 0, stokId: '0', stokQty: 0, quoteItems: readQuoteItems(), agreedTotal: getQuoteAgreedTotal() || 0, discountPercent: quote.discountPercent });
        if (!formState.description) formState.description = getQuoteItemsSummary(getQuoteItems(formState));
    }
    return getQuoteFingerprint(formState) === getQuoteFingerprint(quote) ? quote.orderId : null;
}

function renderStoklar() {
    try {
        const tbody = document.getElementById('inventory-tbody');
        if (!tbody) return;

        const filteredStoklar = applyListSort('inventory', getFilteredStoklarForReport().filter(s => !s.cutVoided), {
            code: item => item.kodu || '',
            material: item => item.cinsi || '',
            thickness: item => Number(item.mm) || 0,
            size: item => item.ebat || '',
            quantity: item => Number(item.miktar) || 0,
            weight: item => Number(item.kg) || 0,
            owner: item => item.sahibi || '',
            cost: item => Number(item.maliyet) || 0,
            totalCost: item => getStockTotalCost(item)
        });
        window.pageInventory = window.pageInventory || 1;
        const itemsPerPage = getListPageSize('inventory');
        const totalPages = Math.ceil(filteredStoklar.length / itemsPerPage) || 1;
        window.pageInventory = Math.min(Math.max(window.pageInventory, 1), totalPages);
        const startIndex = (window.pageInventory - 1) * itemsPerPage;
        const paginatedStoklar = filteredStoklar.slice(startIndex, startIndex + itemsPerPage);
        const pageInfo = document.getElementById('inventory-page-info');
        if (pageInfo) pageInfo.textContent = formatListPagination(window.pageInventory, totalPages, filteredStoklar.length, itemsPerPage);
        const previousButton = document.getElementById('btn-inventory-prev');
        const nextButton = document.getElementById('btn-inventory-next');
        if (previousButton) previousButton.disabled = window.pageInventory <= 1;
        if (nextButton) nextButton.disabled = window.pageInventory >= totalPages;

        tbody.innerHTML = paginatedStoklar.map(stok => {
            const kritikSeviye = Number(stok.kritikSeviye) || 0;
            const trackedQuantity = getStockTrackQuantity(stok);
            const kritikMi = kritikSeviye > 0 && trackedQuantity.value <= kritikSeviye;
            const reservedPlates = getReservedStockQuantity(stok.id, 'miktar');
            const availablePlates = getAvailableStockQuantity(stok, 'miktar');
            const reservedKg = getReservedStockQuantity(stok.id, 'kg');
            const availableKg = getAvailableStockQuantity(stok, 'kg');
            return `
            <tr>
                ${renderSelectionCell('inventory', stok.id)}
                <td style="width:80px;"><span class="badge" style="background:rgba(69, 123, 157, 0.2); color:var(--secondary); border:1px solid var(--secondary);">${escapeHTML(stok.kodu || '-')}</span>${stok.partNo ? '<br><span class="dashboard-muted-text">Parça '+escapeHTML(stok.partNo)+'</span>' : ''}</td>
                <td><strong>${escapeHTML(stok.cinsi || '-')}</strong>${stok.originCutId ? '<br><span class="badge info">Kalan Parça</span>' : ''}</td>
                <td style="text-align:center;">${escapeHTML(stok.mm || '-')} mm</td>
                <td style="color:var(--text-muted);">${escapeHTML(stok.ebat || '-')}</td>
                <td style="text-align:center;">
                    <strong style="color:${kritikMi ? 'var(--alert)' : 'var(--text-main)'};">${stok.miktar || 0}</strong>
                    ${reservedPlates > 0 ? `<br><span class="dashboard-muted-text">Ayrılan: ${reservedPlates}<br>Boşta: ${availablePlates}</span>` : ''}
                    ${kritikSeviye > 0 ? `<br><span class="dashboard-muted-text">Kritik: ${kritikSeviye} ${trackedQuantity.unit}</span>` : ''}
                </td>
                <td style="text-align:center;"><span style="color:var(--success); font-weight:600;">${stok.kg || 0} KG</span>${stok.weightBasis === 'estimate' ? '<small class="text-muted" style="display:block">Tahmini</small>' : ''}${reservedKg > 0 ? `<br><span class="dashboard-muted-text">Ayrılan: ${reservedKg} KG<br>Boşta: ${availableKg} KG</span>` : ''}</td>
                <td style="text-align:center;"><span class="badge ${stok.sahibiTipi === 'musteri' ? 'info' : 'success'}">${escapeHTML(stok.sahibi || 'Biz')}</span></td>
                <td style="text-align:right; font-weight:600;">${stok.sahibiTipi === 'musteri' ? '-' : formatCurrency(stok.maliyet)}${stok.costReviewRequired ? '<br><small>KG fiyatını kontrol edin</small>' : ''}</td>
                <td style="text-align:right;">${stok.sahibiTipi === 'musteri' ? '-' : formatCurrency(getStockTotalCost(stok))}</td>
                <td style="text-align:right;"><div class="table-actions">
                    <button class="btn btn-outline table-action-button" aria-label="Sac kesimi ve kalan parça oluştur" title="Kesim / Kalan Parça" onclick="openSheetCut(${stok.id})"><i class="fa-solid fa-scissors" aria-hidden="true"></i> Kesim / Kalan</button>
                    ${isDimensionedSheet(stok) ? `<button class="btn btn-outline table-action-button" aria-label="Sacın DXF dosyasını indir" title="CypNest'te plaka olarak kullanmak için DXF indir" onclick="downloadSheetDXF(${stok.id})"><i class="fa-solid fa-ruler-combined" aria-hidden="true"></i> DXF</button>` : ''}
                    ${stok.originCutId ? `<button type="button" class="btn btn-outline table-action-button" aria-label="Kesim geçmişini aç" title="Kesim Geçmişi" onclick="showSheetCutHistory(${stok.originCutId})"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Kesim Geçmişi</button>` : `<button class="btn btn-outline table-action-button" aria-label="Stok kaydını düzenle" title="Düzenle" onclick="openStokDuzenleModal(${stok.id})"><i class="fa-solid fa-pen" aria-hidden="true"></i> Düzenle</button>`}
                    <button class="btn btn-danger table-action-button" aria-label="Stok kaydını sil" title="Sil" onclick="deleteStok(${stok.id})"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Sil</button>
                </div></td>
            </tr>
        `}).join('') || renderTableEmptyState(11, 'Stok kaydı bulunamadı.', 'Aramayı temizleyin veya yeni bir malzeme girişi yapın.', 'fa-boxes-stacked');
        updateReportSelectionUI('inventory');
        renderStockMovements();
    } catch(e) {
        console.error("renderStoklar error:", e);
    }
}

function renderStockMovements() {
    const tbody = document.getElementById('stock-movements-tbody');
    if (!tbody) return;
    const search = normalizeSearchText(document.getElementById('stock-movements-search')?.value || '');
    let movements = [...getDBArray('stokHareketleri')].reverse();
    if (search) {
        movements = movements.filter(item => [item.stokAdi, item.stokKodu, codeSearchText(getDBArray('stoklar').find(s=>String(s.id)===String(item.stokId))), item.tip, item.aciklama, item.ref, item.tarih]
            .some(value => normalizeSearchText(value).includes(search)));
    }
    window.pageStockMovements = window.pageStockMovements || 1;
    const itemsPerPage = getListPageSize('stock-movements');
    const totalPages = Math.ceil(movements.length / itemsPerPage) || 1;
    window.pageStockMovements = Math.min(Math.max(window.pageStockMovements, 1), totalPages);
    const startIndex = (window.pageStockMovements - 1) * itemsPerPage;
    const paginatedMovements = movements.slice(startIndex, startIndex + itemsPerPage);
    const pageInfo = document.getElementById('stock-movements-page-info');
    if (pageInfo) pageInfo.textContent = formatListPagination(window.pageStockMovements, totalPages, movements.length, itemsPerPage);
    const previousButton = document.getElementById('btn-stock-movements-prev');
    const nextButton = document.getElementById('btn-stock-movements-next');
    if (previousButton) previousButton.disabled = window.pageStockMovements <= 1;
    if (nextButton) nextButton.disabled = window.pageStockMovements >= totalPages;
    tbody.innerHTML = paginatedMovements.map(movement => `
        <tr>
            <td>${escapeHTML(movement.tarih || '-')}</td>
            <td><strong>${escapeHTML(movement.stokAdi || '-')}</strong><br><span class="dashboard-muted-text">${escapeHTML(getStockDisplayCode(getDBArray('stoklar').find(s => String(s.id) === String(movement.stokId)) || {kodu:movement.stokKodu,originCutId:movement.stockPartNo,partNo:movement.stockPartNo}))}</span></td>
            <td><span class="badge ${Number(movement.miktar) < 0 ? 'alert' : 'success'}">${escapeHTML(movement.tip || '-')}</span></td>
            <td>${escapeHTML(movement.aciklama || movement.ref || '-')}</td>
            <td style="text-align:right; font-weight:700; color:${Number(movement.miktar) < 0 ? 'var(--alert)' : 'var(--success)'};">${Number(movement.miktar) > 0 ? '+' : ''}${escapeHTML(movement.miktar || 0)} ${escapeHTML(movement.alan || '')}</td>
            <td style="text-align:right;">${movement.onceki !== null ? `${escapeHTML(movement.onceki)} → ` : ''}<strong>${escapeHTML(movement.sonraki ?? '-')}</strong></td>
        </tr>
    `).join('') || renderTableEmptyState(6, 'Henüz stok hareketi yok.', 'Stok girişleri ve iş emri tüketimleri burada izlenecek.', 'fa-arrow-right-arrow-left');
}

function getStockCostPerKg(stock) {
    return Math.max(0, roundMoney(stock?.maliyet));
}

function getQuoteFormStock() {
    const stokId = document.getElementById('quote-material')?.value || '0';
    if (stokId === '0' || getQuoteOperationMeta(document.getElementById('quote-type')?.value).materialHidden) return null;
    return getDBArray('stoklar').find(item => String(item.id) === String(stokId)) || null;
}

// Sheet cutting records transfer whole sheets into individually identifiable remnants.
let sheetCutPage = 1;

function getActiveSheetCutForOrder(id, stockId = null) { return getDBArray('sacKesimleri').find(c => c.status === 'active' && String(c.orderId) === String(id) && (stockId === null || String(c.stokId) === String(stockId))); }

function isSheetCutStockLinked(id) {
    return getDBArray('stoklar').some(s => s.id == id && s.originCutId) || getDBArray('sacKesimleri').some(c => c.stokId == id);
}

function changeSheetStock(stock, field, delta, type, ref, tarih) {
    const before = Number(stock[field]) || 0;
    const after = roundMoney(before + delta);
    if (after < 0) throw new Error('Stok miktarı negatif olamaz.');
    stock[field] = after;
    return addStokMovement(stock, { alan: field, miktar: delta, onceki: before, sonraki: after, tip: type, ref, tarih }).id;
}

function sheetCutOrderUsage(order) {
    return order?.stokDusuldu ? { field: order.stokDusulenAlan || getOrderStockField(order), quantity: Number(order.stokDusulenMiktar) } : getOrderStockUsage(order);
}

function sheetCutInput() {
    const value = name => document.getElementById('sheet-cut-'+name).value;
    return { estimate:document.getElementById('sheet-cut-weight').dataset.estimate==='true', token: value('token'), stockId: value('stock'), orderId: value('order'), quantity: value('quantity'), weight: value('weight'), scrapKg: value('scrap'), note: value('note'),
        pieces: [...document.querySelectorAll('#sheet-cut-rows .sheet-cut-row')].map(row => ({ en: row.querySelector('[data-field="en"]').value, boy: row.querySelector('[data-field="boy"]').value, quantity: row.querySelector('[data-field="quantity"]').value,
            ...(row.querySelector('[data-notch]').checked ? { kesikEn: row.querySelector('[data-field="kesikEn"]').value, kesikBoy: row.querySelector('[data-field="kesikBoy"]').value } : {}) })) };
}

function validateSheetCutInput(input) {
    const stock = getDBArray('stoklar').find(s => String(s.id) === String(input.stockId));
    if (!stock || stock.isPasif) throw new Error('Kesilecek aktif sacı seçin.');
    const en = Number(stock.en), boy = Number(stock.boy), mm = Number(stock.mm);
    if (![en,boy,mm].every(n => Number.isFinite(n) && n > 0)) throw new Error('Kaynak sacın en, boy ve kalınlığı eksik. Önce stok kartını tamamlayın.');
    const quantity = Number(input.quantity), weight = roundMoney(input.weight), scrapKg = roundMoney(input.scrapKg);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) throw new Error('Kesime giren adedi pozitif bir tam sayı olarak girin.');
    if (![Number(input.weight),Number(input.scrapKg)].every(n => Number.isFinite(n) && n >= 0)) throw new Error('Ağırlıklar geçerli ve negatif olmayan sayılar olmalıdır.');
    if (plainText(input.note).length > 300) throw new Error('Not en fazla 300 karakter olabilir.');
    const order = input.orderId ? getDBArray('isEmirleri').find(o => String(o.id) === String(input.orderId)) : null;
    // The sheet's own share of the order: an order made of lines may take several different sheets.
    const part = order ? getOrderStockPart(order, stock.id) : null;
    if (input.orderId && (!order || order.durum === 'İptal' || !part)) throw new Error('İş emri bu saca bağlı değil veya iptal edilmiş.');
    if (order) {
        if (getActiveSheetCutForOrder(order.id, stock.id)) throw new Error('Bu iş emrinin kesimi zaten kayıtlı. Kesim Geçmişi bölümünü kontrol edin.');
        const usage = sheetCutOrderUsage(part);
        if (!usage || usage.field !== 'miktar' || usage.quantity !== quantity) throw new Error('Kesim adedi iş emrindeki plaka adediyle aynı olmalıdır.');
    }
    const alreadyDeducted = part?.stokDusuldu === true;
    if (!alreadyDeducted && quantity > getAvailableStockQuantity(stock,'miktar',order?.id ?? null)) throw new Error('Kullanılabilir plaka yetersiz. Başka işlere ayrılan plakalar kullanılamaz.');
    const weightAlreadyDeducted = alreadyDeducted && Number(part?.stokDusulenKg) > 0;
    if (weightAlreadyDeducted && weight !== Number(part.stokDusulenKg)) throw new Error('Kesime giren KG, iş emrinde düşülen KG ile aynı olmalıdır.');
    const availableWeight = weightAlreadyDeducted ? 0 : Number(stock.kg) || 0;
    if (availableWeight > 0 && weight <= 0) throw new Error('Bu stokta ağırlık tutuluyor. Kesime giren toplam KG bilgisini girin.');
    if (!weightAlreadyDeducted && (weight > (Number(stock.kg) || 0) || roundMoney(weight - getAvailableStockQuantity(stock,'kg',order?.id ?? null)) > .01)) throw new Error('Kesime giren KG, boştaki stok ağırlığını aşamaz.');
    if (!Array.isArray(input.pieces) || input.pieces.length > 50) throw new Error('En fazla 50 farklı parça ölçüsü ekleyebilirsiniz.');
    const pieces = input.pieces.map(p => {
        const w = Number(p.en), h = Number(p.boy), count = Number(p.quantity);
        if (![w,h].every(n => Number.isFinite(n) && n > 0) || !Number.isSafeInteger(count) || count < 1 || count > 10000) throw new Error('Her parçaya geçerli en, boy ve tam sayı adet girin.');
        const notch = readSheetNotch(p), pieceArea = getSheetArea({ en:w, boy:h, ...notch });
        if (!doesPieceFitSheet({ en:w, boy:h, ...notch }, stock)) throw new Error('Kalan parçanın ölçüleri kaynak plakaya sığmalıdır.');
        if(p.kg!==undefined && (!Number.isFinite(Number(p.kg)) || Number(p.kg)<0))throw new Error('Kalan parça KG geçersiz.');
        return { en:w, boy:h, ...notch, quantity:count, area:pieceArea*count, kg:p.kg === undefined ? roundMoney(weight * pieceArea*count/(getSheetArea(stock)*quantity)) : roundMoney(p.kg), cost:roundMoney(Number(stock.maliyet)||0) };
    });
    if (pieces.some(p=>!Number.isFinite(p.kg)||p.kg<0)) throw new Error('Kalan parça ağırlığı geçersiz.');
    const area = pieces.reduce((n,p) => n+p.area,0), sourceArea=getSheetArea(stock)*quantity;
    if (area >= sourceArea) throw new Error('Kalan parçaların toplam alanı kesime giren alandan küçük olmalıdır.');
    const remainingKg = roundMoney(pieces.reduce((n,p) => n+p.kg,0));
    if (roundMoney(remainingKg + scrapKg) > weight) throw new Error('Kalan parçalar ve hurdanın ağırlığı kesime giren ağırlığı aşamaz.');
    return { stock, order, part, alreadyDeducted, weightAlreadyDeducted, quantity, weight, scrapKg, pieces, area, sourceArea, remainingKg };
}

function registerSheetCutRemainders(cut, stock, pieces, remainingWeightManual=false) {
        for (const piece of pieces) {
            const root = getRootSheetStock(stock);
            if (!root) throw new Error('Sacın ilk stok kaydı bulunamadı. Kesim kaydedilmedi.');
            const remainder = { id:createRecordId(), kodu:root.kodu, rootStockId:root.id, partNo:nextSheetPartNo(root), codeAliases:[...new Set([...getCodeAliases(root),...getCodeAliases(stock)])], cinsi:stock.cinsi, mm:stock.mm, en:piece.en, boy:piece.boy, ...(isNotchedSheet(piece) ? {kesikEn:piece.kesikEn, kesikBoy:piece.kesikBoy} : {}), ebat:formatSheetSize(piece), miktar:piece.quantity, kg:piece.kg, maliyet:piece.cost, costUnit:'kg',
                sahibiTipi:stock.sahibiTipi || 'biz', sahibi:stock.sahibi || 'Biz', cariId:stock.cariId || '', kritikSeviye:0, weightBasis:remainingWeightManual ? 'manual' : 'estimate', weightDensity:stock.weightDensity || null, originCutId:cut.id, sourceStockId:stock.id, tarih:cut.tarih, isPasif:false };
            db.stoklar.push(remainder);
            const movement=addStokMovement(remainder,{tip:'Kesimden Kalan Parça',alan:'miktar',miktar:piece.quantity,onceki:0,sonraki:piece.quantity,ref:cut.kesimNo});
            cut.pieces.push({ ...piece, stockId:remainder.id, code:remainder.kodu, partNo:remainder.partNo, movementId:movement.id });
            if (piece.kg) addStokMovement(remainder,{tip:'Kesimden Kalan Parça',alan:'kg',miktar:piece.kg,onceki:0,sonraki:piece.kg,ref:cut.kesimNo});
        }
}

// Leftovers go back to stock with their own value, so the job only carries the sheet it really used.
// A cost the user has confirmed ("Kesin") is never touched.
function returnSheetCutCost(order, cut, stock) {
    if (!order || stock.sahibiTipi === 'musteri' || order.costStatus === 'Kesin') return;
    const value = roundMoney(cut.pieces.reduce((sum, piece) => sum + (Number(piece.kg) || 0) * getStockCostPerKg(stock), 0));
    const before = roundMoney(getOrderCostInputs(order).costMaterial);
    const returned = Math.min(before, value);
    if (!(returned > 0)) return;
    applyOrderProfitability(order, { costMaterial: roundMoney(before - returned) }, order.costStatus);
    cut.costReturned = returned;
}

function prepareSheetCutCandidate(input, undoId = '') {
    const live = db;
    try {
        db = JSON.parse(JSON.stringify(live));
        if (!Array.isArray(db.sacKesimleri)) db.sacKesimleri = [];
        if (undoId) return { candidate: db, cut: undoSheetCutRecords(undoId) };
        if (!input.token || db.sacKesimleri.some(c => c.submitToken === input.token)) throw new Error('Bu kesim zaten kaydedildi veya form geçersiz. Kesim Geçmişi bölümünü kontrol edin.');
        if(input.estimate && !input.orderId) {
            const source=db.stoklar.find(s=>String(s.id)===String(input.stockId));
            if(source && !(Number(source.kg)>0)) {
                const basis=sheetWeightBasis(source);
                changeSheetStock(source,'kg',basis.total,'Ölçüden Tahmini Ağırlık',input.token);
                source.weightBasis='estimate';source.weightDensity=basis.density;
            }
        }
        const v=validateSheetCutInput(input), {stock,order,part}=v;
        const cut = { id:createRecordId(), kesimNo:generateSerialNo('sacKesim'), submitToken:input.token, status:'active', tarih:formatTRDate(),
            stokId:stock.id, sourceCode:stock.kodu, sourcePartNo:stock.partNo || null, sourceName:stock.cinsi, sourceEn:Number(stock.en), sourceBoy:Number(stock.boy), ...(isNotchedSheet(stock) ? {sourceKesikEn:Number(stock.kesikEn), sourceKesikBoy:Number(stock.kesikBoy)} : {}), sourceMm:Number(stock.mm), quantity:v.quantity, consumedKg:v.weight,
            orderId:order?.id || null, orderNo:order?.orderNo || '', alreadyDeducted:v.alreadyDeducted, weightAlreadyDeducted:v.weightAlreadyDeducted, note:plainText(input.note), pieces:[], scrapKg:v.scrapKg, movements:[],
            orderStockBefore:part ? { stokDusuldu:!!part.stokDusuldu, stokDusulenMiktar:part.stokDusulenMiktar || 0, stokDusulenAlan:part.stokDusulenAlan || '', stokDusulenKg:part.stokDusulenKg || 0 } : null };
        if (!v.alreadyDeducted) cut.movements.push(changeSheetStock(stock,'miktar',-v.quantity,'Sac Kesimi',cut.kesimNo));
        if (v.weight && !v.weightAlreadyDeducted) cut.movements.push(changeSheetStock(stock,'kg',-v.weight,'Sac Kesimi',cut.kesimNo));
        if (part && !v.alreadyDeducted) Object.assign(part,{stokDusuldu:true,stokDusulenMiktar:v.quantity,stokDusulenAlan:'miktar',stokDusulenKg:v.weight});
        if (part) part.sheetCutId = cut.id;
        registerSheetCutRemainders(cut,stock,v.pieces,input.remainingWeightManual);
        if (v.scrapKg > 0) {
            const scrap = { id:createRecordId(), cutId:cut.id, cinsi:stock.cinsi, mm:Number(stock.mm), en:0, boy:0, miktar:0, kg:v.scrapKg, tur:'hurda', sahibi:stock.sahibi || 'Biz', sahibiTipi:stock.sahibiTipi || 'biz', cariId:stock.cariId || '', isEmriId:order?.id || null, isEmriNo:order?.orderNo || '', neden:cut.kesimNo+' · Kesim hurdası', tarih:cut.tarih };
            db.fireler.push(scrap);cut.scrapId=scrap.id;
        }
        returnSheetCutCost(order,cut,stock);
        db.sacKesimleri.push(cut);addAuditLog('Oluşturuldu','Sac Kesimi',cut.id,`${cut.kesimNo} · ${cut.sourceCode} · ${cut.quantity} adet · ${cut.pieces.length} parça ölçüsü`);
        return { candidate:db, cut };
    } finally { db=live; }
}

function sheetCutUndoError(cut, saleId = '') {
    if (cut?.quickSaleId && String(cut.quickSaleId) !== String(saleId)) return 'Bu kesim hızlı satışa bağlı. Hızlı Satış geçmişinden satışı düzeltin veya iptal edin.';
    if (!cut || cut.status !== 'active') return 'Bu kesim daha önce geri alınmış veya bulunamıyor.';
    const linkError=getSheetCutLinkError(cut); if(linkError)return linkError;
    if (!getDBArray('stoklar').some(s => s.id === cut.stokId)) return 'Kaynak stok bulunamadı.';
    if (cut.orderId) {
        const part=getOrderStockPart(getDBArray('isEmirleri').find(o => o.id === cut.orderId), cut.stokId);
        if (!part || part.sheetCutId !== cut.id || !part.stokDusuldu || Number(part.stokDusulenMiktar) !== cut.quantity) return 'Bağlı iş emrinin stok bilgisi değişmiş. Kesim geri alınamaz.';
    }
    if ((cut.movements || []).some(id => !getDBArray('stokHareketleri').some(m => m.id === id))) return 'Kesimin stok hareketi eksik. Önce kayıtları kontrol edin.';
    for (const p of cut.pieces) {
        const stock=getDBArray('stoklar').find(s => s.id === p.stockId);
        if (!stock || stock.originCutId !== cut.id || stock.miktar !== p.quantity || roundMoney(stock.kg) !== p.kg || stock.isPasif) return `${p.code}: parça miktarı değişmiş veya kayıt eksik. Önce bağlı işlemleri geri alın.`;
        if (getDBArray('sacKesimleri').some(c => c.status === 'active' && c.stokId === stock.id) || getDBArray('isEmirleri').some(o => o.durum !== 'İptal' && recordUsesStock(o, stock.id)) || getDBArray('teklifler').some(q => recordUsesStock(q, stock.id)) || getDBArray('hizliSatislar').some(s => s.stokId === stock.id && s.status === 'active')) return `${p.code} başka bir işe, teklife veya satışa bağlı. Önce bağlı işlemleri kaldırın veya geri alın.`;
    }
    if (cut.scrapId && !getDBArray('fireler').some(f => f.id === cut.scrapId && f.cutId === cut.id && f.kg === cut.scrapKg)) return 'Kesime bağlı hurda kaydı eksik veya değiştirilmiş.';
    return '';
}

function undoSheetCutRecords(id, saleId = '') {
    const cut=getDBArray('sacKesimleri').find(c => String(c.id) === String(id));
    const error=sheetCutUndoError(cut, saleId); if (error) throw new Error(error);
    const stock=db.stoklar.find(s => s.id === cut.stokId), order=db.isEmirleri.find(o => o.id === cut.orderId), part=getOrderStockPart(order, cut.stokId);
    const keepDeduction = !cut.alreadyDeducted && order?.durum === 'Teslim Edildi';
    for (const p of cut.pieces) {
        const remainder=db.stoklar.find(s => s.id === p.stockId);
        changeSheetStock(remainder,'miktar',-p.quantity,'Kesim Geri Alma',cut.kesimNo);
        if (p.kg) changeSheetStock(remainder,'kg',-p.kg,'Kesim Geri Alma',cut.kesimNo);
        remainder.isPasif=true;remainder.cutVoided=true;
    }
    if (!cut.alreadyDeducted && !keepDeduction) changeSheetStock(stock,'miktar',cut.quantity,'Kesim Geri Alma',cut.kesimNo);
    if (cut.consumedKg && !cut.weightAlreadyDeducted && !keepDeduction) changeSheetStock(stock,'kg',cut.consumedKg,'Kesim Geri Alma',cut.kesimNo);
    if (part) {
        if (!keepDeduction) Object.assign(part,cut.orderStockBefore);
        delete part.sheetCutId;
    }
    if (order && Number(cut.costReturned) > 0 && order.costStatus !== 'Kesin') applyOrderProfitability(order, { costMaterial: roundMoney(getOrderCostInputs(order).costMaterial + cut.costReturned) }, order.costStatus);
    if (cut.scrapId) db.fireler=db.fireler.filter(f => f.id !== cut.scrapId);
    cut.status='cancelled';cut.undoKeptOrderDeduction=keepDeduction;cut.closedAt=new Date().toISOString();
    addAuditLog('Geri Alındı','Sac Kesimi',cut.id,cut.kesimNo+(keepDeduction ? ' · Teslim edilmiş işin stok düşümü korundu.' : ''));
    return cut;
}

async function commitSheetCut(input, undoId='') {
    if (sheetCutSaving || quickSaleSaving || startupHydrationPending || startupPersistenceBlocked) return {success:false,error:'Kayıt işlemi şu anda hazır değil. Lütfen tekrar deneyin.'};
    sheetCutSaving=true;
    const states=[...document.body.children].filter(el => !['SCRIPT','STYLE'].includes(el.tagName)).map(el => [el,el.inert]);
    states.forEach(([el])=>el.inert=true);
    const notice=document.createElement('div');notice.className='quick-sale-saving';notice.setAttribute('role','status');notice.textContent='Sac ve parça stokları kaydediliyor…';document.body.append(notice);
    try { const prepared=prepareSheetCutCandidate(input,undoId);const result=await replaceDatabaseSafely(prepared.candidate);return {...result,cut:result.success?prepared.cut:null}; }
    catch(e) { return {success:false,error:e.message}; }
    finally {sheetCutSaving=false;notice.remove();states.forEach(([el,inert])=>el.inert=inert);}
}

function openSheetCut(stockId='', orderId='') {
    if (sheetCutSaving || quickSaleSaving) return;
    document.getElementById('sheet-cut-stock').innerHTML='<option value="">Sac / parça seçin</option>'+getDBArray('stoklar').filter(s=>!s.isPasif).map(s=>`<option value="${s.id}">${escapeHTML(`${getStockDisplayCode(s)} · ${s.cinsi} · ${s.mm} mm · ${s.ebat}${s.originCutId?' · Kalan Parça':''}`)}</option>`).join('');
    document.getElementById('sheet-cut-stock').value=stockId;
    document.getElementById('sheet-cut-token').value=crypto.randomUUID();
    document.getElementById('sheet-cut-rows').innerHTML='';addSheetCutRow();
    document.getElementById('sheet-cut-scrap').value=0;document.getElementById('sheet-cut-note').value='';document.getElementById('sheet-cut-error').hidden=true;
    updateSheetCutOrders();
    if(orderId){document.getElementById('sheet-cut-order').value=orderId;updateSheetCutSource();}
    // Leftovers planned on the quote (e.g. from the CypNest report) are filled in; they are measured before saving.
    const planned=orderId?getOrderStockPart(getDBArray('isEmirleri').find(o=>String(o.id)===String(orderId)),stockId)?.remnants||[]:[];
    if(planned.length){
        document.getElementById('sheet-cut-rows').innerHTML='';
        planned.forEach(piece=>{addSheetCutRow();const row=document.getElementById('sheet-cut-rows').lastElementChild;Object.entries(piece).forEach(([field,value])=>{const input=row.querySelector(`[data-field="${field}"]`);if(input)input.value=value;});if(isNotchedSheet(piece))setSheetCutRowNotch(row,true);});
        updateSheetCutSummary();
    }
    openModal('modal-sheet-cut');
}

function updateSheetCutOrders() {
    const id=document.getElementById('sheet-cut-stock').value;
    const orders=getDBArray('isEmirleri').map(o=>({o,part:getOrderStockPart(o,id)})).filter(({o,part})=>part && o.durum!=='İptal' && sheetCutOrderUsage(part)?.field==='miktar' && !getActiveSheetCutForOrder(o.id,id));
    document.getElementById('sheet-cut-order').innerHTML='<option value="">Bağımsız kesim (iş emrine bağlı değil)</option>'+orders.map(({o,part})=>`<option value="${o.id}">${escapeHTML(`${o.orderNo} · ${o.customerName || ''} · ${sheetCutOrderUsage(part).quantity} adet${part.stokDusuldu?' · Stok daha önce düşüldü':''}`)}</option>`).join('');
    updateSheetCutSource();
}

function updateSheetCutSource() {
    const id=document.getElementById('sheet-cut-stock').value, orderId=document.getElementById('sheet-cut-order').value;
    const stock=getDBArray('stoklar').find(s=>String(s.id)===id), order=getDBArray('isEmirleri').find(o=>String(o.id)===orderId), part=getOrderStockPart(order,id);
    const count=sheetCutOrderUsage(part)?.quantity || 1;
    document.getElementById('sheet-cut-quantity').value=count;document.getElementById('sheet-cut-quantity').readOnly=!!order;
    document.getElementById('sheet-cut-weight').value=Number(part?.stokDusulenKg)>0 ? part.stokDusulenKg : stock && !part?.stokDusuldu && Number(stock.miktar)>0 ? roundMoney((Number(stock.kg)||0)*count/Number(stock.miktar)) : '';
    const weightField=document.getElementById('sheet-cut-weight');weightField.dataset.estimate='false';
    if(stock && !order && !(Number(stock.kg)>0)) {
        try {weightField.value=roundMoney(sheetWeightBasis(stock).total*count/Number(stock.miktar));weightField.dataset.estimate='true';} catch(_) {}
    }
    document.getElementById('sheet-cut-weight').dataset.manual='false';
    document.getElementById('sheet-cut-weight').readOnly=Number(part?.stokDusulenKg)>0;
    document.getElementById('sheet-cut-source-info').textContent=stock ? `${stock.ebat} mm · ${stock.mm} mm kalınlık · Boşta: ${getAvailableStockQuantity(stock,'miktar',order?.id??null)} adet · Kayıtlı ağırlık: ${stock.kg || 0} KG. ${part?.stokDusuldu ? 'Plaka adedi yeniden düşülmez. Kesime giren KG bilgisini kontrol ederek girin.' : 'Kesilen adet stoktan düşülür. Önerilen KG miktarını kontrol edin.'}` : 'Kesime giren sacı seçin.';
    if(weightField.dataset.estimate==='true')document.getElementById('sheet-cut-source-info').textContent+=' KG ölçülerden tahmini hesaplandı.';
    updateSheetCutSummary();
}

function addSheetCutRow() {
    const container=document.getElementById('sheet-cut-rows');if(container.children.length>=50)return;
    const row=document.createElement('div');row.className='sheet-cut-row';
    row.innerHTML='<label>En (mm)<input data-field="en" data-money="true" type="number" min="0.01" step="0.01" class="form-control" oninput="updateSheetCutSummary()"></label><label>Boy (mm)<input data-field="boy" data-money="true" type="number" min="0.01" step="0.01" class="form-control" oninput="updateSheetCutSummary()"></label><label>Adet<input data-field="quantity" type="number" min="1" step="1" value="1" class="form-control" oninput="updateSheetCutSummary()"></label><button type="button" class="btn btn-outline" aria-label="Parça satırını kaldır" onclick="this.closest(\'.sheet-cut-row\').remove();updateSheetCutSummary()">Kaldır</button><label class="sheet-cut-notch-toggle"><input data-notch type="checkbox" onchange="setSheetCutRowNotch(this.closest(\'.sheet-cut-row\'),this.checked)"> L şeklinde (bir köşesi eksik)</label><label data-notch-field hidden>Eksik köşe en (mm)<input data-field="kesikEn" type="number" min="0.01" step="0.01" class="form-control" oninput="updateSheetCutSummary()"></label><label data-notch-field hidden>Eksik köşe boy (mm)<input data-field="kesikBoy" type="number" min="0.01" step="0.01" class="form-control" oninput="updateSheetCutSummary()"></label>';
    container.append(row);updateSheetCutSummary();
}

function setSheetCutRowNotch(row, notched) {
    row.querySelector('[data-notch]').checked=notched;
    row.querySelectorAll('[data-notch-field]').forEach(field=>{field.hidden=!notched;});
    updateSheetCutSummary();
}

function updateSheetCutSummary() {
    const output=document.getElementById('sheet-cut-summary');if(!output)return;
    try {const v=validateSheetCutInput(sheetCutInput());output.textContent=`${v.alreadyDeducted?'Önceden düşülen':'Stoktan düşülecek'}: ${v.quantity} adet · Kalan: ${v.pieces.reduce((n,p)=>n+p.quantity,0)} parça / ${(v.area/1e6).toLocaleString('tr-TR',{maximumFractionDigits:3})} m² · Hurda: ${v.scrapKg} KG`;}
    catch(e){output.textContent=e.message;}
}

async function saveSheetCut() {
    if(!document.getElementById('modal-sheet-cut').classList.contains('active'))return;
    const unlock=beginModalSubmit('modal-sheet-cut');if(!unlock)return;
    try {const result=await commitSheetCut(sheetCutInput());if(!result.success){const error=document.getElementById('sheet-cut-error');error.textContent=result.error;error.hidden=false;error.scrollIntoView?.({block:'nearest'});return;}
        closeModal('modal-sheet-cut');location.hash='scraps';switchView('scraps');renderAll();
        showToast({type:result.backupWarning?'warning':'success',title:'Kesim kaydedildi',duration:12000,actions:result.cut.pieces.slice(0,3).map(p=>({label:`DXF ${formatSheetSide(p.en)}×${formatSheetSide(p.boy)}${isNotchedSheet(p)?' L':''}`,onClick:()=>downloadSheetDXF(p.stockId)})),message:`${result.cut.kesimNo} · Kalan parçalar stokta kullanıma hazır.${result.backupWarning?' Otomatik yedek alınamadı.':''}`});
    }finally{unlock();}
}

function undoSheetCut(id) {
    const cut=getDBArray('sacKesimleri').find(c=>c.id==id),error=sheetCutUndoError(cut);if(error)return alert(error);
    confirmAction(`${cut.kesimNo} geri alınsın mı? Oluşan parça kayıtları geri alınacak. Teslim edilmiş işin plaka düşümü korunur.`,async()=>{
        const result=await commitSheetCut(null,id);if(!result.success)return alert(result.error);renderAll();showToast({type:result.backupWarning?'warning':'success',title:'Kesim geri alındı',message:result.cut.kesimNo+(result.backupWarning?' · Otomatik yedek alınamadı.':'')});
    },{title:'Kesimi Geri Al',confirmLabel:'Geri Al'});
}

function renderSheetCuts() {
    const body=document.getElementById('sheet-cut-history');if(!body)return;
    const query=normalizeSearchText(document.getElementById('sheet-cut-search').value);
    const rows=getDBArray('sacKesimleri').filter(c=>normalizeSearchText([c.kesimNo,c.sourceCode,codeSearchText(getDBArray('stoklar').find(s=>s.id===c.stokId)),c.sourceName,c.orderNo,...c.pieces.map(p=>p.code+' '+codeSearchText(getDBArray('stoklar').find(s=>s.id===p.stockId)))].join(' ')).includes(query)).slice().reverse();
    const pages=Math.max(1,Math.ceil(rows.length/20));sheetCutPage=Math.max(1,Math.min(pages,sheetCutPage));
    body.innerHTML=rows.slice((sheetCutPage-1)*20,sheetCutPage*20).map(c=>`<tr><td><strong>${escapeHTML(c.kesimNo)}</strong><br>${escapeHTML(c.tarih)}${c.note?'<br>'+escapeHTML(c.note):''}</td><td>${escapeHTML(getStockDisplayCode(getDBArray('stoklar').find(s=>s.id===c.stokId) || {kodu:c.sourceCode,originCutId:c.sourcePartNo,partNo:c.sourcePartNo}))} · ${escapeHTML(c.sourceName)}<br>${escapeHTML(c.quantity)} adet · ${escapeHTML(formatSheetSize({en:c.sourceEn,boy:c.sourceBoy,kesikEn:c.sourceKesikEn,kesikBoy:c.sourceKesikBoy}))} mm${c.orderNo?'<br>'+escapeHTML(c.orderNo):''}</td><td>${c.pieces.map(p=>{const stock=getDBArray('stoklar').find(s=>s.id===p.stockId);return `${escapeHTML(getStockDisplayCode(stock || {kodu:p.code,originCutId:p.partNo,partNo:p.partNo}))} · ${escapeHTML(formatSheetSize(p))} mm · ${escapeHTML(p.quantity)} adet <small>(şu an ${stock?.cutVoided?0:stock?.miktar??'—'} adet)</small>`;}).join('<br>')||'Kalan parça yok'}${c.scrapKg?'<br>Hurda: '+escapeHTML(c.scrapKg)+' KG':''}</td><td>${c.status==='active'?`<span class="badge success">Kayıtlı</span><br><button type="button" class="btn btn-outline" onclick="undoSheetCut(${c.id})">Geri Al</button>`:'Geri alındı'}</td></tr>`).join('')||'<tr><td colspan="4" class="finance-empty">Henüz kesim kaydı yok. Kesim / Kalan Parça ile başlayın.</td></tr>';
    document.getElementById('sheet-cut-page').textContent=`${rows.length} kayıt${pages > 1 ? ` · Sayfa ${sheetCutPage} / ${pages}` : ''}`;document.getElementById('sheet-cut-prev').disabled=sheetCutPage===1;document.getElementById('sheet-cut-next').disabled=sheetCutPage===pages;
}

function openOrderSheetCut(id) {
    const order=getDBArray('isEmirleri').find(o=>o.id==id);
    // With several sheets the first one without a recorded cut is opened; the others follow one by one.
    const waiting=getOrderStockParts(order).find(part=>sheetCutOrderUsage(part)?.field==='miktar'&&!getActiveSheetCutForOrder(id,part.stokId));
    if(waiting)return openSheetCut(waiting.stokId,order.id);
    const cut=getActiveSheetCutForOrder(id);
    if(cut)return showSheetCutHistory(cut.id);
}

function showSheetCutHistory(id) {
    const cut=getDBArray('sacKesimleri').find(c=>c.id==id);
    document.getElementById('sheet-cut-search').value=cut?.kesimNo || '';
    sheetCutPage=1;location.hash='scraps';switchView('scraps');renderSheetCuts();
}

function getSheetCutLinkError(cut,database=db) {
    if(!Array.isArray(cut.pieces)||!Array.isArray(cut.movements))return 'Kesim parça veya hareket bilgileri eksik.';
    const stock=(database.stoklar || []).find(s=>s.id===cut.stokId);
    if(!stock)return 'Kesimin kaynak stoğu bulunamadı.';
    if(cut.status!=='active')return '';
    const movements=cut.movements.map(id=>(database.stokHareketleri || []).find(m=>m.id===id));
    if(movements.some(m=>!m||m.stokId!==cut.stokId))return 'Kesimin kaynak stok hareketi eksik veya farklı stoğa bağlı.';
    const total=field=>roundMoney(movements.filter(m=>m.alan===field).reduce((n,m)=>n+m.miktar,0));
    if(total('miktar')!==(cut.alreadyDeducted?0:-cut.quantity)||total('kg')!==(cut.weightAlreadyDeducted?0:-cut.consumedKg))return 'Kesimde düşülen adet veya KG kayıtla eşleşmiyor.';
    if(cut.orderId){const part=getOrderStockPart((database.isEmirleri || []).find(o=>o.id===cut.orderId),cut.stokId);if(!part||part.sheetCutId!==cut.id||!part.stokDusuldu||Number(part.stokDusulenMiktar)!==cut.quantity)return 'Kesimin iş emri bağlantısı veya stok düşümü uyuşmuyor.';}
    for(const p of cut.pieces){
        const remainder=(database.stoklar || []).find(s=>s.id===p.stockId), movement=(database.stokHareketleri || []).find(m=>m.id===p.movementId);
        if(!remainder||remainder.originCutId!==cut.id||!movement||movement.stokId!==p.stockId||movement.alan!=='miktar'||movement.miktar!==p.quantity)return 'Kalan parçanın stok kaydı veya giriş hareketi eksik.';
        if(p.kg>0 && !(database.stokHareketleri||[]).some(m=>m.stokId===p.stockId&&m.alan==='kg'&&m.ref===cut.kesimNo&&m.miktar===p.kg))return 'Kalan parçanın KG giriş hareketi eksik veya farklı.';
    }
    if(cut.scrapId&&!(database.fireler||[]).some(f=>f.id===cut.scrapId&&f.cutId===cut.id&&f.kg===cut.scrapKg))return 'Kesime bağlı hurda kaydı eksik veya miktarı farklı.';
    return '';
}

function updateSheetCutQuantity() {
    const weight=document.getElementById('sheet-cut-weight');
    const stock=getDBArray('stoklar').find(s=>String(s.id)===document.getElementById('sheet-cut-stock').value);
    if(weight.dataset.manual!=='true'&&!weight.readOnly&&stock&&Number(stock.miktar)>0) {let total=Number(stock.kg)||0;if(weight.dataset.estimate==='true'){try{total=sheetWeightBasis(stock).total;}catch(_){}}weight.value=roundMoney(total*Number(document.getElementById('sheet-cut-quantity').value)/Number(stock.miktar));}
    updateSheetCutSummary();
}

// Rectangular corner cutting yields two non-overlapping remnants per source sheet.
function rectangularSheetRemainders(stock, cutEn, cutBoy, quantity) {
    if (isNotchedSheet(stock)) throw new Error('Bu sac L şeklinde. "Gerçek kalan ölçülerini kendim gireceğim" seçeneğini kullanın.');
    const width=Number(stock.en),height=Number(stock.boy);
    let en=Number(cutEn),boy=Number(cutBoy);quantity=Number(quantity);
    if (![width,height,en,boy].every(n=>Number.isFinite(n)&&n>0) || !Number.isSafeInteger(quantity) || quantity<1) throw new Error('Önce malzeme, plaka adedi ve kesilen ölçüleri girin.');
    if (!(en<=width && boy<=height)) [en,boy]=[boy,en];
    if (!(en<=width && boy<=height)) throw new Error('Kesilen ölçüler kaynak saca sığmıyor.');
    const pieces=[];
    if(height>boy)pieces.push({en:width,boy:height-boy,quantity});
    if(width>en)pieces.push({en:width-en,boy,quantity});
    return pieces;
}

// Density presets are approximate: SSAB structural steel, Outokumpu cold rolled stainless,
// Hydro aluminium. Units: all dimensions mm, density kg/m³, result kg.
function sheetDensity(material, selected='') {
    if(selected !== '') {
        const value=Number(selected);
        if(![7850,7900,2700].includes(value)) throw new Error('Geçerli malzeme grubu seçin.');
        return value;
    }
    // Folded text: "INOX", "GALVANIZ" and "ALÜMİNYUM" match however they are typed; grades keep their
    // suffixes (S235JR, S355J2, 304L, 316Ti).
    const name=normalizeSearchText(material);
    if(/aluminyum|aluminium|aluminum/.test(name))return 2700;
    if(/paslanmaz|inox|stainless|(?<![0-9])(?:304|316|430)(?:l|ln|ti|h)?(?![0-9a-z])/.test(name))return 7900;
    if(/\bst\s*-?\s*(?:37|44|52)(?![0-9])|(?<![a-z0-9])s\s*(?:235|275|355)(?![0-9])|dkp|hrp|siyah sac|galvaniz|karbon|celik/.test(name))return 7850;
    throw new Error('Malzeme cinsi tanınmadı. Hesap için malzeme grubunu seçin.');
}

function sheetWeightBasis(stock, selected='') {
    if(!stock)throw new Error('Önce sacı seçin.');
    const dims=[stock.en,stock.boy,stock.mm,stock.miktar].map(Number);
    if(!dims.every(n=>Number.isFinite(n)&&n>0))throw new Error('Stok kartında en, boy, kalınlık ve plaka adedi bulunmalıdır.');
    if(Number(stock.kg)>0)return {total:Number(stock.kg),label:stock.weightBasis==='estimate'?'Tahmini KG üzerinden':'Kayıtlı KG üzerinden',density:stock.weightDensity||null};
    const density=sheetDensity(stock.cinsi,selected);
    const total=roundMoney(getSheetArea(stock)*dims[2]*dims[3]*density/1e9);
    if(!Number.isFinite(total)||total<=0)throw new Error('Ölçülerden hesaplanan ağırlık çok küçük veya geçersiz.');
    return {total,label:'Ölçüden tahmini',density};
}

function calculateNewSheetWeight(apply=false) {
    const get=n=>document.getElementById('input-stok-'+n).value;
    const target=document.getElementById('new-sheet-weight-info');
    try {
        const basis=sheetWeightBasis({en:get('en'),boy:get('boy'),mm:get('mm'),miktar:get('miktar'),cinsi:get('cinsi'),kg:0});
        target.textContent='Ölçüden tahmini toplam: '+basis.total.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' KG. Tartım varsa ağırlık alanına onu yazın.';
        const field=document.getElementById('input-stok-kg');
        if(apply || field.dataset.basis==='estimate'){field.value=basis.total;field.dataset.basis='estimate';}
        return true;
    }catch(e){target.textContent=e.message;return false;}
}

// Physical pieces keep distinct IDs for stock usage, but share their original stock card code.
function getRootSheetStock(stock, database = db) {
    const byId = new Map((database.stoklar || []).map(s => [String(s.id), s]));
    const cuts = new Map((database.sacKesimleri || []).map(c => [String(c.id), c]));
    const seen = new Set();
    while (stock?.originCutId) {
        if (seen.has(String(stock.id))) return null;
        seen.add(String(stock.id));
        stock = byId.get(String(stock.sourceStockId || cuts.get(String(stock.originCutId))?.stokId));
    }
    return stock?.kodu ? stock : null;
}

function nextSheetPartNo(root, database = db) {
    return 1 + (database.stoklar || []).reduce((max, stock) =>
        stock.kodu === root.kodu ? Math.max(max, Number(stock.partNo) || 0) : max, 0);
}

function getStockDisplayCode(stock) {
    return stock ? (stock.kodu || '-') + (stock.originCutId && stock.partNo ? ` · Parça ${stock.partNo}` : '') : '-';
}

function migrateStockIdentity(database) {
    const stocks = database.stoklar || [];
    for (const stock of stocks) {
        if (!stock.originCutId) continue;
        const root = getRootSheetStock(stock, database);
        if (!root) { stock.identityReviewRequired = true; continue; }
        if (!stock.identityMigration) stock.identityMigration = {version:8, previousCode:stock.kodu};
        stock.kodu = root.kodu;
        stock.rootStockId = root.id;
        if (!Number.isSafeInteger(stock.partNo) || stock.partNo < 1) stock.partNo = nextSheetPartNo(root, database);
        stock.identityReviewRequired = false;
    }
    const byId = new Map(stocks.map(s => [String(s.id), s]));
    for (const cut of database.sacKesimleri || []) {
        const source = byId.get(String(cut.stokId));
        if (source && !source.identityReviewRequired) {
            if (cut.sourceCode !== source.kodu && cut.previousSourceCode === undefined) cut.previousSourceCode = cut.sourceCode;
            cut.sourceCode = source.kodu;
            cut.sourcePartNo = source.partNo || null;
        }
        for (const piece of cut.pieces || []) {
            const stock = byId.get(String(piece.stockId));
            if (!stock || stock.identityReviewRequired) continue;
            if (piece.code !== stock.kodu && piece.previousCode === undefined) piece.previousCode = piece.code;
            piece.code = stock.kodu;
            piece.partNo = stock.partNo;
        }
    }
}

// Legacy root values were entered by this business as TL/kg, despite the former plate label.
// Retain original values for traceability and repair generated remnants via their source chain.
function migrateStockKgCosts(database) {
    const stocks=database.stoklar || [], byId=new Map(stocks.map(s=>[String(s.id),s]));
    const resolved=new Set(), visiting=new Set();
    function resolve(stock) {
        const key=String(stock.id);if(resolved.has(key))return !stock.costReviewRequired;
        if(visiting.has(key))return false;
        visiting.add(key);
        const previous=stock.maliyet;
        let valid=true;
        if(stock.originCutId) {
            const cut=(database.sacKesimleri||[]).find(c=>String(c.id)===String(stock.originCutId));
            const parent=byId.get(String(stock.sourceStockId || cut?.stokId));
            valid=!!parent && parent!==stock && resolve(parent);
            if(valid)stock.maliyet=parent.maliyet;
        }
        stock.costUnit='kg';stock.costReviewRequired=!valid;
        stock.costMigration={version:7,previousValue:previous,sourceStockId:stock.sourceStockId || null};
        visiting.delete(key);resolved.add(key);return valid;
    }
    stocks.forEach(resolve);
    for(const cut of database.sacKesimleri || []) {
        for(const piece of cut.pieces || []) {
            const stock=byId.get(String(piece.stockId));
            if(stock && !stock.costReviewRequired){piece.previousCost=piece.cost;piece.cost=stock.maliyet;piece.costUnit='kg';}
        }
    }
}

function getStockPlateWeight(stock) {
    if(!stock)return 0;
    if(Number(stock.miktar)>0 && Number(stock.kg)>0)return Number(stock.kg)/Number(stock.miktar);
    const ownCut=getDBArray('sacKesimleri').find(c=>String(c.id)===String(stock.originCutId));
    const piece=ownCut?.pieces?.find(p=>String(p.stockId)===String(stock.id));
    if(Number(piece?.quantity)>0 && Number(piece.kg)>0)return Number(piece.kg)/Number(piece.quantity);
    const cut=getDBArray('sacKesimleri').find(c=>String(c.stokId)===String(stock.id)&&Number(c.quantity)>0&&Number(c.consumedKg)>0);
    if(cut)return Number(cut.consumedKg)/Number(cut.quantity);
    try{return sheetWeightBasis({...stock,kg:0,miktar:1}).total;}catch(_){return 0;}
}

function getStockPlateCost(stock) {
    return !stock || stock.sahibiTipi==='musteri' ? 0 : roundMoney((Number(stock.maliyet)||0)*getStockPlateWeight(stock));
}

function getStockTotalCost(stock) {
    return stock.sahibiTipi==='musteri' ? 0 : roundMoney((Number(stock.maliyet)||0)*(Number(stock.kg)||0));
}

function resetSheetPurchaseForm() {
    const set=(n,v='')=>document.getElementById('sheet-purchase-'+n).value=v;
    document.querySelectorAll('#sheet-purchase-lines .sheet-purchase-line:not([data-first])').forEach(row=>row.remove());
    for(const key of ['material','mm','en','boy','weight','price','paid'])set(key);
    set('total-mode','calculated');set('document-total','');set('quantity',1);set('tax',0);set('payment','none');set('date',toDateInputValue(new Date()));set('token',crypto.randomUUID());
    document.getElementById('sheet-purchase-weight').dataset.basis='manual';
    document.querySelector('#sheet-purchase-lines .sheet-purchase-line').dataset.stockId='';
    document.getElementById('sheet-purchase-cash').innerHTML='<option value="">Hesap seçin</option>'+getDBArray('kasaHesaplari').filter(isCashAccountActive).map(k=>`<option value="${k.id}">${escapeHTML(k.ad)}</option>`).join('');
    document.getElementById('sheet-purchase-error').hidden=true;
}

function sheetPurchaseInput() {
    const get=n=>document.getElementById('sheet-purchase-'+n).value;
    return {totalMode:get('total-mode'),documentTotal:get('document-total'),lines:readSheetPurchaseLines(),token:get('token'),cariId:document.getElementById('input-islem-cari-id').value,material:get('material'),mm:get('mm'),en:get('en'),boy:get('boy'),quantity:get('quantity'),weight:get('weight'),price:get('price'),tax:get('tax'),date:get('date'),payment:get('payment'),paid:get('paid'),cashId:get('cash'),weightBasis:document.getElementById('sheet-purchase-weight').dataset.basis,description:document.getElementById('input-islem-aciklama').value,attachment:getAttachmentFromInputs('input-islem-ek','input-islem-ek-not')};
}

function updateSheetPurchaseSummary(preserveAmountInput=false) {
    const get=n=>document.getElementById('sheet-purchase-'+n).value;
    renderPurchaseCodeHints();
    const lines=readSheetPurchaseLines(),base=roundMoney(lines.reduce((sum,line)=>sum+roundMoney(roundMoney(line.weight)*roundMoney(line.price)),0)),tax=roundMoney(lines.reduce((sum,line)=>sum+roundMoney(roundMoney(roundMoney(line.weight)*roundMoney(line.price))*Number(line.tax)/100),0)),calculatedTotal=roundMoney(base+tax),manual=get('total-mode')==='document',parsed=manual?parseSheetPurchaseDocumentTotal(get('document-total')):calculatedTotal,total=Number.isFinite(parsed)?parsed:0,mode=get('payment'),paid=mode==='none'?0:mode==='full'?total:roundMoney(get('paid'));
    document.getElementById('sheet-purchase-document-total-label').hidden=true;
    document.getElementById('sheet-purchase-paid-label').hidden=mode!=='partial';document.getElementById('sheet-purchase-cash-label').hidden=mode==='none';
    document.getElementById('sheet-purchase-summary').textContent=`${lines.length} çeşit sac · ${roundMoney(lines.reduce((sum,line)=>sum+Number(line.weight||0),0))} KG · Sacların toplamı (KDV dahil): ${formatCurrency(calculatedTotal)}${manual?' · Belge toplamı: '+(Number.isFinite(parsed)?formatCurrency(total):'Tutar girin')+' · Tutar farkı: '+(Number.isFinite(parsed)?formatCurrency(roundMoney(total-calculatedTotal)):'—'):''} · Ödenecek kalan: ${manual&&!Number.isFinite(parsed)?'—':formatCurrency(total-paid)}`;
    if(document.getElementById('input-islem-tipi').value==='sac_alimi'&&!preserveAmountInput)document.getElementById('input-islem-tutar').value=manual?(Number.isFinite(parsed)?String(total):get('document-total')):total||'';
}

// An estimated weight belongs to the size and count it was calculated from, so it follows them.
function sheetPurchaseSizeChanged(input) {
    const row=input.closest('.sheet-purchase-line'),field=n=>row.dataset.first?document.getElementById('sheet-purchase-'+n):row.querySelector('[data-field="'+n+'"]');
    const weight=field('weight');
    if(weight.dataset.basis==='estimate') {
        const size=n=>parseTRAmount(field(n).value);
        try{weight.value=sheetWeightBasis({cinsi:field('material').value,mm:field('mm').value,en:size('en'),boy:size('boy'),miktar:field('quantity').value,kg:0}).total;}catch(_){weight.value='';}
    }
    updateSheetPurchaseSummary();
}

function calculateSheetPurchaseWeight(button) {
    const row=button?.closest('.sheet-purchase-line');
    const field=n=>row&&!row.dataset.first?row.querySelector('[data-field="'+n+'"]'):document.getElementById('sheet-purchase-'+n);
    try{const get=n=>field(n).value;
        const basis=sheetWeightBasis({cinsi:get('material'),mm:get('mm'),en:get('en'),boy:get('boy'),miktar:get('quantity'),kg:0});
        field('weight').value=basis.total;field('weight').dataset.basis='estimate';updateSheetPurchaseSummary();
    }catch(e){alert(e.message);}
}

function sheetPurchaseUndoError(movement) {
    if(!movement?.sheetPurchase || movement.reversedBy)return 'Bu alım bulunamadı veya daha önce geri alındı.';
    const linkError=getSheetPurchaseLinkError(movement);if(linkError)return linkError;
    const p=movement.sheetPurchase;
    for(const line of sheetPurchaseLines(p)) {
        const stock=getDBArray('stoklar').find(s=>s.id===line.stockId);
        if(!stock || stock.purchaseMovementId!==movement.id || stock.isPasif || Number(stock.miktar)!==line.quantity || roundMoney(stock.kg)!==line.weight)return 'Alınan sacın miktarı değişmiş. Önce bağlı kullanımları geri alın.';
        if(getDBArray('sacKesimleri').some(c=>c.status==='active'&&c.stokId===stock.id)||getDBArray('isEmirleri').some(o=>o.durum!=='İptal'&&recordUsesStock(o,stock.id))||getDBArray('teklifler').some(q=>recordUsesStock(q,stock.id))||getDBArray('hizliSatislar').some(q=>q.status==='active'&&q.stokId===stock.id))return 'Sac kesime, satışa, teklife veya iş emrine bağlı. Önce bağlı işlemleri geri alın.';
    }
    if(movement.bakiyeDegisimi!==-p.total||roundMoney(movement.tutar)!==p.total)return 'Alımın cari tutarı uyuşmuyor.';
    if(p.paid>0){const accountBlock=getCashMovementBlockReason(p.cashMovementId);if(accountBlock)return accountBlock;}
    if(p.paid>0){const payment=getDBArray('islemler').find(m=>m.id===p.paymentId),cash=getDBArray('kasaHareketleri').find(m=>m.id===p.cashMovementId);
        if(!payment||payment.reversedBy||payment.bakiyeDegisimi!==p.paid||payment.sheetPurchasePaymentFor!==movement.id||!cash||cash.reversedBy||cash.tip!=='cikis'||cash.tutar!==p.paid||cash.refId!==payment.id)return 'Alıma bağlı ödeme kaydı eksik veya değiştirilmiş.';}
    return '';
}

function reverseSheetPurchaseRecords(original) {
    const error=sheetPurchaseUndoError(original);if(error)throw Error(error);
    const p=original.sheetPurchase,cari=db.cariler.find(c=>c.id===original.cariId);if(!cari)throw Error('Tedarikçi bulunamadı.');
    const reversal=addCariMovement(cari,{tip:'Sac Alımı Geri Alma',tutar:p.total,bakiyeDegisimi:p.total,reversalOf:original.id,aciklama:p.code});original.reversedBy=reversal.id;
    if(p.paid>0){const payment=db.islemler.find(m=>m.id===p.paymentId);const rev=addCariMovement(cari,{tip:'Sac Alımı Ödemesi Geri Alma',tutar:p.paid,bakiyeDegisimi:-p.paid,reversalOf:payment.id,aciklama:p.code});payment.reversedBy=rev.id;const cash=reverseCashMovement(p.cashMovementId,p.code+' alımı geri alındı');if(!cash)throw Error('Ödeme geri alınamadı.');rev.kasaHareketId=cash.id;}
    for(const line of sheetPurchaseLines(p)){const stock=db.stoklar.find(s=>s.id===line.stockId);changeSheetStock(stock,'miktar',-line.quantity,'Sac Alımı Geri Alma',p.code);changeSheetStock(stock,'kg',-line.weight,'Sac Alımı Geri Alma',p.code);stock.isPasif=true;stock.purchaseVoided=true;}
    addAuditLog('Geri Alındı','Sac Alımı',original.id,p.code);
}

function prepareSheetPurchaseCandidate(input,editId='',cancel=false) {
    const live=db;try{
        db=JSON.parse(JSON.stringify(live));const previous=editId?db.islemler.find(m=>String(m.id)===String(editId)):null;
        if(editId&&!previous)throw Error('Alım kaydı bulunamadı.');
        if(cancel){reverseSheetPurchaseRecords(previous);return {candidate:db,movement:previous};}
        if(!input?.token||db.islemler.some(m=>m.sheetPurchase?.token===input.token))throw Error('Bu alım zaten kaydedildi. Cari geçmişini kontrol edin.');
        const cari=db.cariler.find(c=>String(c.id)===String(input.cariId)&&!c.isPasif&&!c.systemRole);if(!cari)throw Error('Aktif tedarikçi carisi seçin.');
        const rawLines=input.lines===undefined?[input]:input.lines;
        if(!Array.isArray(rawLines)||rawLines.length<1||rawLines.length>100)throw Error('1 ile 100 arasında sac girin.');
        const lines=rawLines.map((line,index)=>validateSheetPurchaseLine(line,index));
        if(plainText(input.description).length>300)throw Error('Açıklamayı kontrol edin.');
        if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date||'')||financeDay(input.date)===null)throw Error('Geçerli alış tarihi girin.');
        if(isFutureFinanceDate(input.date))throw Error('Alış tarihi bugünden ileri olamaz.');
        const base=roundMoney(lines.reduce((sum,line)=>sum+line.base,0)),taxAmount=roundMoney(lines.reduce((sum,line)=>sum+line.taxAmount,0)),calculatedTotal=roundMoney(base+taxAmount);
        const totalMode=input.totalMode||'calculated';if(!['calculated','document'].includes(totalMode))throw Error('Alış toplamının nasıl belirleneceğini seçin.');
        const total=totalMode==='document'?parseSheetPurchaseDocumentTotal(input.documentTotal):calculatedTotal,totalAdjustment=roundMoney(total-calculatedTotal);
        if(!Number.isFinite(total)||total<=0||total>1e12)throw Error('Alış tutarı geçersiz.');
        if(!['none','partial','full'].includes(input.payment))throw Error('Ödeme durumunu seçin.');
        const paid=input.payment==='none'?0:input.payment==='full'?total:roundMoney(input.paid);
        if(input.payment==='partial'&&(!Number.isFinite(Number(input.paid))||paid<=0||paid>=total))throw Error('Kısmi ödeme toplamdan küçük ve sıfırdan büyük olmalıdır.');
        const account=paid>0?db.kasaHesaplari.find(k=>String(k.id)===String(input.cashId)&&isCashAccountActive(k)):null;if(paid>0&&!account)throw Error('Ödemenin çıktığı aktif kasa/banka hesabını seçin.');
        if(previous)reverseSheetPurchaseRecords(previous);
        const previousLines=previous ? sheetPurchaseLines(previous.sheetPurchase) : [];
        const reusedStockIds=new Set();
        const stocks=lines.map((line,index)=>{
            const raw=rawLines[index];
            const existingId=raw.existingStockId === undefined ? previousLines[index]?.stockId : raw.existingStockId;
            const priorLine=existingId ? previousLines.find(p=>String(p.stockId)===String(existingId)) : null;
            if(existingId && (!priorLine || reusedStockIds.has(String(existingId))))throw Error('Düzeltilen sac kaleminin stok bağlantısı geçersiz.');
            if(priorLine)reusedStockIds.add(String(existingId));
            const oldStock=priorLine ? db.stoklar.find(s=>s.id===priorLine.stockId) : null;
            const stock={id:createRecordId(),kodu:oldStock && thicknessCodeKey(oldStock.mm)===thicknessCodeKey(line.mm) ? oldStock.kodu : stockCodeForThickness(line.mm, true),cinsi:line.material,mm:line.mm,en:line.en,boy:line.boy,ebat:line.en+'x'+line.boy,miktar:line.quantity,kg:line.weight,maliyet:line.price,costUnit:'kg',weightBasis:line.weightBasis,sahibiTipi:'biz',sahibi:'Biz',cariId:'',supplierId:cari.id,kritikSeviye:oldStock?.kritikSeviye||0,tarih:toTRDateFromInput(input.date),isPasif:false};
            if(oldStock){stock.codeAliases=getCodeAliases(oldStock);rememberDisplayCode(stock,oldStock.kodu);}
            db.stoklar.push(stock);line.stockId=stock.id;line.stockCode=stock.kodu;return stock;
        });
        const code='ALM-'+stocks[0].kodu;
        const purchase={...lines[0],lines,token:input.token,code,base,taxAmount,total,calculatedTotal,totalMode,totalAdjustment,documentTotal:totalMode==='document'?total:null,paid,payment:input.payment,cashId:account?.id||null,date:input.date,description:plainText(input.description)};
        const details=lines.map(line=>`${line.material} ${line.mm} mm ${line.en}×${line.boy} · ${line.quantity} plaka · ${line.weight} KG × ${formatCurrency(line.price)}/KG`).join(' / ');
        const movement=addCariMovement(cari,{tip:'Sac Mal Alımı',tutar:total,bakiyeDegisimi:-total,isSuccess:false,isGelir:false,tarih:stocks[0].tarih,aciklama:`${code} · ${details}${totalMode==='document'?' · Belge toplamı '+formatCurrency(total)+' · Tutar farkı '+formatCurrency(totalAdjustment):''}${input.description?' · '+plainText(input.description):''}`,sheetPurchase:purchase,ek:input.attachment||previous?.ek||null});
        lines.forEach((line,index)=>{const stock=stocks[index];stock.purchaseMovementId=movement.id;line.stockMovements=['miktar','kg'].map(alan=>addStokMovement(stock,{alan,miktar:stock[alan],onceki:0,sonraki:stock[alan],tip:'Sac Alımı',ref:code,tarih:stocks[0].tarih}).id);});
        purchase.stockMovements=lines[0].stockMovements;
        if(paid>0){const payment=addCariMovement(cari,{tip:'Ödeme Yaptık (Sac Alımı)',tutar:paid,bakiyeDegisimi:paid,isSuccess:true,isGelir:false,tarih:stocks[0].tarih,aciklama:code,sheetPurchasePaymentFor:movement.id});const cash=addCashMovement(account.id,{tip:'cikis',tutar:paid,kaynak:'sac-alimi',refId:payment.id,tarih:stocks[0].tarih,aciklama:cari.adi+' · '+code});if(!cash)throw Error('Ödeme kaydedilemedi.');payment.kasaHareketId=cash.id;purchase.paymentId=payment.id;purchase.cashMovementId=cash.id;}
        if(previous)previous.correctedBy=movement.id;addAuditLog('Oluşturuldu','Sac Alımı',movement.id,code+' · '+formatCurrency(total));return {candidate:db,movement};
    }finally{db=live;}
}

async function commitSheetPurchase(input,editId='',cancel=false) {
    if(sheetCutSaving||quickSaleSaving||startupHydrationPending||startupPersistenceBlocked)return {success:false,error:'Bir kayıt işlemi devam ediyor veya veriler hazır değil.'};
    sheetCutSaving=true;const surfaces=[...document.body.children].filter(e=>!['SCRIPT','STYLE'].includes(e.tagName)),states=surfaces.map(e=>[e,e.inert]);surfaces.forEach(e=>e.inert=true);const notice=document.createElement('div');notice.className='quick-sale-saving';notice.textContent='Sac alımı ve stok kaydediliyor…';notice.setAttribute('role','status');document.body.append(notice);
    try{const prepared=prepareSheetPurchaseCandidate(input,editId,cancel);const result=await replaceDatabaseSafely(prepared.candidate);return {...result,movement:result.success?prepared.movement:null};}catch(e){return {success:false,error:e.message};}finally{sheetCutSaving=false;notice.remove();states.forEach(([e,value])=>e.inert=value);}
}

async function saveSheetPurchase() {
    const unlock=beginModalSubmit('modal-islem');if(!unlock)return;
    try{const input=sheetPurchaseInput();const previous=getDBArray('islemler').find(m=>String(m.id)===document.getElementById('input-islem-edit-id').value);if(previous?.ek&&!document.getElementById('input-islem-ek').files?.length)input.attachment={...previous.ek,note:plainText(document.getElementById('input-islem-ek-not').value)};const result=await commitSheetPurchase(input,document.getElementById('input-islem-edit-id').value);if(!result.success){const el=document.getElementById('sheet-purchase-error');el.textContent=result.error;el.hidden=false;el.scrollIntoView?.({block:'nearest'});return;}
        scheduleAttachmentArchive(input.attachment,'Cari Islemler',getDBArray('cariler').find(c=>c.id===result.movement.cariId)?.adi||'Tedarikçi');closeModal('modal-islem');renderAll();showToast({type:result.backupWarning?'warning':'success',title:'Sac alımı kaydedildi',message:result.movement.sheetPurchase.code+' · Stok ve tedarikçi hesabı güncellendi.'+(result.backupWarning?' Otomatik yedek alınamadı.':'')});
    }finally{unlock();}
}

function openEditSheetPurchase(movement) {
    if(movement.reversedBy)return alert('Bu alım daha önce geri alındı.');const cari=getDBArray('cariler').find(c=>c.id===movement.cariId);if(!cari)return alert('Tedarikçi bulunamadı.');
    openIslemModal(cari.id,cari.adi);document.getElementById('input-islem-edit-id').value=movement.id;document.getElementById('input-islem-tipi').value='sac_alimi';const p=movement.sheetPurchase;
    const lines=sheetPurchaseLines(p);document.querySelector('#sheet-purchase-lines .sheet-purchase-line').dataset.stockId=lines[0].stockId;for(const key of ['material','mm','en','boy','quantity','weight','price','tax'])document.getElementById('sheet-purchase-'+key).value=lines[0][key];for(const line of lines.slice(1))addSheetPurchaseLine(line);for(const key of ['date','payment','paid'])document.getElementById('sheet-purchase-'+key).value=p[key];document.getElementById('sheet-purchase-total-mode').value=p.totalMode||'calculated';document.getElementById('sheet-purchase-document-total').value=p.totalMode==='document'?Number(p.total).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2}):'';document.getElementById('sheet-purchase-cash').value=p.cashId||'';document.getElementById('sheet-purchase-weight').dataset.basis=p.weightBasis;document.getElementById('input-islem-aciklama').value=p.description||'';document.getElementById('input-islem-ek-not').value=movement.ek?.note||'';document.getElementById('islem-existing-attachment-note').hidden=!movement.ek;document.getElementById('islem-edit-notice').hidden=false;document.getElementById('btn-islem-save').textContent='Düzeltmeyi Kaydet';document.getElementById('input-islem-tipi').disabled=true;document.getElementById('modal-islem-title').textContent=cari.adi+' · Sac Alımını Düzelt';updateIslemTipiInfo();markModalFormClean('modal-islem');
}

function cancelSheetPurchase(id) {
    const original=getDBArray('islemler').find(m=>String(m.id)===String(id));const error=sheetPurchaseUndoError(original);if(error)return alert(error);
    confirmAction('Sac alımı geri alınsın mı? Alınan stok kaldırılacak; tedarikçi borcu ve bu alımda yapılan ödeme geri alınacak.',async()=>{const result=await commitSheetPurchase(null,id,true);if(!result.success)return alert(result.error);renderAll();showToast({type:result.backupWarning?'warning':'success',title:'Sac alımı geri alındı',message:original.sheetPurchase.code+(result.backupWarning?' · Otomatik yedek alınamadı.':'')});},{title:'Sac Alımını Geri Al',confirmLabel:'Geri Al'});
}

// Validate purchase links independently of current stock usage: purchased plates may already be cut.
function getSheetPurchaseLinkError(movement,database=db) {
    const p=movement?.sheetPurchase;if(!p)return 'Sac alım bilgisi eksik.';
    if(!(database.cariler||[]).some(c=>c.id===movement.cariId))return 'Sac alımının tedarikçisi bulunamadı.';
    const lines=sheetPurchaseLines(p);if(!lines.length||lines.length>100||new Set(lines.map(line=>line.stockId)).size!==lines.length)return 'Sac alımı satırları eksik veya tekrarlı.';
    let base=0,tax=0;
    for(const line of lines){
        const stock=(database.stoklar||[]).find(s=>s.id===line.stockId);
        if(!stock||stock.purchaseMovementId!==movement.id||stock.supplierId!==movement.cariId||stock.sahibiTipi!=='biz')return 'Sac alımının stok veya tedarikçi bağlantısı uyuşmuyor.';
        let checked;try{checked=validateSheetPurchaseLine(line);}catch(_){return 'Sac alımı kaleminin KG, ölçü veya fiyatı geçersiz.';}
        if(line.base!==checked.base||line.taxAmount!==checked.taxAmount||line.total!==checked.total)return 'KG, KG fiyatı ve KDV tutarı eşleşmiyor.';
        base=roundMoney(base+line.base);tax=roundMoney(tax+line.taxAmount);
        if(!Array.isArray(line.stockMovements)||line.stockMovements.length!==2)return 'Sac alımının stok giriş hareketleri eksik.';
        for(const [index,field] of ['miktar','kg'].entries()){
            const row=(database.stokHareketleri||[]).find(r=>r.id===line.stockMovements[index]),amount=field==='kg'?line.weight:line.quantity;
            if(!row||row.stokId!==stock.id||row.alan!==field||row.miktar!==amount||row.onceki!==0||row.sonraki!==amount||row.ref!==p.code)return 'Sac alımının stok giriş hareketleri uyuşmuyor.';
        }
        if(movement.reversedBy&&(!stock.purchaseVoided||!stock.isPasif||stock.miktar!==0||stock.kg!==0))return 'Geri alınan alımın stoku hâlâ aktif.';
        if(!movement.reversedBy&&(stock.purchaseVoided||stock.isPasif))return 'Sac alımının stok kartı pasif.';
    }
    const calculatedTotal=roundMoney(base+tax),mode=p.totalMode||'calculated',adjustment=p.totalAdjustment??0;
    if(!['calculated','document'].includes(mode)||!Number.isFinite(adjustment)||!Number.isFinite(p.total)||p.total<=0||p.total>1e12||(p.calculatedTotal!==undefined&&p.calculatedTotal!==calculatedTotal)||(mode==='calculated'&&adjustment!==0)||(mode==='document'&&p.documentTotal!==p.total)||p.base!==base||p.taxAmount!==tax||p.total!==roundMoney(calculatedTotal+adjustment)||movement.tutar!==p.total||movement.bakiyeDegisimi!==-p.total)return 'Sacların toplamı, belge tutarı farkı ve cari toplamı eşleşmiyor.';
    if(!Number.isFinite(p.paid)||p.paid<0||p.paid>p.total||!['none','partial','full'].includes(p.payment)||(p.payment==='none'&&p.paid!==0)||(p.payment==='full'&&p.paid!==p.total)||(p.payment==='partial'&&(p.paid<=0||p.paid>=p.total)))return 'Sac alımının ödeme tutarı uyuşmuyor.';
    if(p.paid>0){
        const payment=(database.islemler||[]).find(m=>m.id===p.paymentId),cash=(database.kasaHareketleri||[]).find(m=>m.id===p.cashMovementId);
        if(!payment||payment.cariId!==movement.cariId||payment.tutar!==p.paid||payment.bakiyeDegisimi!==p.paid||payment.sheetPurchasePaymentFor!==movement.id||payment.kasaHareketId!==p.cashMovementId||!cash||cash.kaynak!=='sac-alimi'||cash.tip!=='cikis'||cash.tutar!==p.paid||cash.refId!==payment.id||cash.kasaId!==p.cashId||!(database.kasaHesaplari||[]).some(k=>k.id===p.cashId))return 'Sac alımının ödeme ve kasa bağlantısı uyuşmuyor.';
        if(Boolean(payment.reversedBy)!==Boolean(movement.reversedBy)||Boolean(cash.reversedBy)!==Boolean(movement.reversedBy))return 'Sac alımının geri alınan ödeme bağlantısı uyuşmuyor.';
    }else if(p.paymentId||p.cashMovementId)return 'Ödenmeyen sac alımında ödeme bağlantısı var.';
    return '';
}

// Legacy purchases contain a single line directly on the purchase object.
function sheetPurchaseLines(purchase) { return Array.isArray(purchase.lines)?purchase.lines:[purchase]; }

function validateSheetPurchaseLine(line,index=0) {
    const quantity=Number(line.quantity),weight=roundMoney(line.weight),price=roundMoney(line.price),mm=Number(line.mm),en=Number(line.en),boy=Number(line.boy),tax=Number(line.tax),material=plainText(line.material);
    if(!thicknessCodeKey(line.mm)||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||![mm,en,boy,Number(line.weight),Number(line.price)].every(n=>Number.isFinite(n)&&n>0)||weight<=0||price<=0)throw Error(`${index+1}. sac: Geçerli ölçüler, tam plaka adedi, KG ve KG alış fiyatı girin.`);
    if(![0,20].includes(tax))throw Error(`${index+1}. sac: KDV %0 veya %20 olmalıdır.`);
    if(!material||material.length>120)throw Error(`${index+1}. sac: Sac cinsini girin.`);
    const base=roundMoney(weight*price),taxAmount=roundMoney(base*tax/100),total=roundMoney(base+taxAmount);
    if(!Number.isFinite(total)||total<=0||total>1e12)throw Error(`${index+1}. sac: Alış tutarı geçersiz.`);
    return {material,quantity,weight,price,mm,en,boy,tax,base,taxAmount,total,weightBasis:line.weightBasis==='estimate'?'estimate':'manual'};
}

function readSheetPurchaseLines() {
    return [...document.querySelectorAll('#sheet-purchase-lines .sheet-purchase-line')].map(row=>{
        const field=n=>row.dataset.first?document.getElementById('sheet-purchase-'+n):row.querySelector(`[data-field="${n}"]`);
        return {existingStockId:row.dataset.stockId || '',...Object.fromEntries(['material','mm','en','boy','quantity','weight','price','tax'].map(n=>[n,field(n).value])),weightBasis:field('weight').dataset.basis||'manual'};
    });
}

function addSheetPurchaseLine(values={}) {
    const container=document.getElementById('sheet-purchase-lines');if(container.children.length>=100)return alert('En fazla 100 sac eklenebilir.');
    const row=document.createElement('section');row.className='sheet-purchase-line';row.dataset.stockId=values.stockId || '';
    const input=(key,label,placeholder='',wide=false)=>`<label class="${wide?'quick-sale-wide':''}">${label}<input data-field="${key}" class="form-control" ${key==='material'?'maxlength="120"':'type="number" min="0.01" step="'+(key==='quantity'?'1':'any')+'"'} placeholder="${placeholder}"${['en','boy','weight','price'].includes(key)?' data-money="true"':''} oninput="${['material','mm','en','boy','quantity'].includes(key)?'sheetPurchaseSizeChanged(this)':(key==='weight'?"this.dataset.basis='manual';":'')+'updateSheetPurchaseSummary()'}"></label>`;
    row.innerHTML=`<p class="stock-code-hint" aria-live="polite"></p><div class="sheet-purchase-line-heading"><strong></strong><button type="button" class="btn btn-outline" onclick="this.closest('.sheet-purchase-line').remove();renumberSheetPurchaseLines();updateSheetPurchaseSummary()" aria-label="Bu sac kalemini kaldır">Kalemi kaldır</button></div><div class="quick-sale-fields">${input('material','Sac cinsi / kalite','ST37',true)}${input('mm','Kalınlık (mm)')}${input('quantity','Plaka adedi')}${input('en','En (mm)','1500')}${input('boy','Boy (mm)','3000')}${input('weight','Bu sacın toplam ağırlığı (KG)')}${input('price','KG alış fiyatı (₺, KDV hariç)')}<label>KDV<select data-field="tax" class="form-control" onchange="updateSheetPurchaseSummary()"><option value="0">%0</option><option value="20">%20</option></select></label></div><button type="button" class="btn btn-outline" onclick="calculateSheetPurchaseWeight(this)">Bu kalemin tahmini KG değerini hesapla</button>`;
    const first=readSheetPurchaseLines()[0];
    for(const key of ['material','mm','en','boy','quantity','weight','price','tax'])row.querySelector(`[data-field="${key}"]`).value=values[key]??(key==='quantity'?1:['material','en','boy','price','tax'].includes(key)?first[key]:'');
    row.querySelector('[data-field="weight"]').dataset.basis=values.weightBasis||'manual';container.append(row);renumberSheetPurchaseLines();updateSheetPurchaseSummary();
}

function renumberSheetPurchaseLines() {document.querySelectorAll('#sheet-purchase-lines .sheet-purchase-line').forEach((row,index)=>row.querySelector('.sheet-purchase-line-heading strong').textContent=`${index+1}. Sac`);}

// Accept Turkish thousands/decimal notation without treating 47.287 as 47 TL.
function parseSheetPurchaseDocumentTotal(value) {
    if(typeof value==='number')return Number.isFinite(value)?roundMoney(value):NaN;
    const text=String(value??'').trim();let normalized;
    if(/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text))normalized=text.replaceAll('.','').replace(',','.');
    else if(/^\d+(,\d{1,2})?$/.test(text))normalized=text.replace(',','.');
    else if(/^\d+\.\d{1,2}$/.test(text))normalized=text;
    else return NaN;
    return roundMoney(Number(normalized));
}

function useCalculatedSheetPurchaseTotal() {
    document.getElementById('sheet-purchase-total-mode').value='calculated';
    document.getElementById('sheet-purchase-document-total').value='';
    updateSheetPurchaseSummary();
}

// Record IDs remain the links between modules. Display codes have independent, durable counters.
function getCodeAliases(record) {
    return [...new Set([...(Array.isArray(record?.codeAliases) ? record.codeAliases : []), record?.identityMigration?.previousCode].filter(value => typeof value === 'string' && value))];
}

function codeSearchText(record) { return [record?.kodu, ...getCodeAliases(record)].join(' '); }

function thicknessCodeKey(value) {
    const text = String(value ?? '').trim().replace(',', '.');
    const n = Number(text);
    return /^\d+(\.\d+)?$/.test(text) && Number.isFinite(n) && n > 0 && n < 10000 && !String(n).includes('e') ? String(n) : null;
}

function stockCodeForThickness(mm, increment = false, database = db, prefixOverride = '') {
    const key = thicknessCodeKey(mm);
    if (!key) throw Error('Stok kodu için sıfırdan büyük bir sac kalınlığı girin.');
    database.ayarlar ||= {};
    const settings = mergeNumberingSettings(database.ayarlar.numaralandirma), config = settings.stok;
    const bucket = (prefixOverride || config.prefix) + '-' + key + 'MM';
    const pattern = new RegExp('^' + escapeRegExp(bucket) + '-(\\d+)$');
    let next = Number(config.series[bucket]) || 1;
    for (const stock of database.stoklar || []) {
        for (const code of [stock.kodu, ...getCodeAliases(stock)]) {
            const match = String(code || '').match(pattern);
            if (match && Number.isSafeInteger(Number(match[1]))) next = Math.max(next, Number(match[1]) + 1);
        }
    }
    if (!Number.isSafeInteger(next) || next < 1 || next >= Number.MAX_SAFE_INTEGER) throw Error('Stok numara sınırına ulaşıldı.');
    if (increment) {
        config.series[bucket] = next + 1;
        config.next += 1;
        database.ayarlar.numaralandirma = settings;
    }
    return bucket + '-' + String(next).padStart(2, '0');
}

function renderStockCodeHint(edit = false) {
    const input = document.getElementById(edit ? 'input-duzenle-stok-mm' : 'input-stok-mm');
    const output = document.getElementById(edit ? 'edit-stock-code-hint' : 'new-stock-code-hint');
    if (!input || !output) return;
    const stock = edit ? getDBArray('stoklar').find(s => String(s.id) === document.getElementById('input-duzenle-stok-id').value) : null;
    try {
        const changed = stock && thicknessCodeKey(stock.mm) !== thicknessCodeKey(input.value);
        output.textContent = stock && !changed ? 'Stok kodu: ' + stock.kodu : stock ?
            `Kalınlık düzeltmesi: ${stock.kodu} → ${stockCodeForThickness(input.value)}. Eski kodla arama korunur.` :
            'Otomatik stok kodu: ' + stockCodeForThickness(input.value);
    } catch (_) { output.textContent = 'Stok kodu kalınlığa göre otomatik oluşturulur.'; }
}

function renderPurchaseCodeHints() {
    const previewDB = {stoklar:getDBArray('stoklar'), ayarlar:JSON.parse(JSON.stringify(db.ayarlar || {}))};
    document.querySelectorAll('#sheet-purchase-lines .sheet-purchase-line').forEach(row => {
        const output = row.querySelector('.stock-code-hint');
        if (!output) return;
        const input = row.dataset.first ? document.getElementById('sheet-purchase-mm') : row.querySelector('[data-field="mm"]');
        const previous = getDBArray('stoklar').find(s => String(s.id) === row.dataset.stockId);
        try {
            const changed = previous && thicknessCodeKey(previous.mm) !== thicknessCodeKey(input.value);
            const code = previous && !changed ? previous.kodu : stockCodeForThickness(input.value, true, previewDB);
            output.textContent = changed ? `Kalınlık düzeltmesi: ${previous.kodu} → ${code}. Eski kod korunur.` : 'Stok kodu: ' + code;
        } catch (_) { output.textContent = 'Kalınlık girildiğinde stok kodu oluşur.'; }
    });
}
