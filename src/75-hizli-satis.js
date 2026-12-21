// AK LAZER ERP — Hızlı satış.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

let quickSaleSaving = false;

// Quick sales are committed as a complete candidate database: a failed disk write
// leaves both the live ledger and the form intact. A token makes retries idempotent.
let quickSalesPage = 1;

function quickSaleStatusLabel(sale) {
    return sale.status === 'cancelled' ? 'İptal' : sale.status === 'corrected' ? 'Düzeltildi' : 'Tahsil edildi';
}

function getQuickSaleLinkError(sale, database = db) {
    const same = (a,b) => String(a) === String(b);
    const cari = (database.cariler || []).find(c => same(c.id, sale.cariId));
    const debit = (database.islemler || []).find(m => same(m.id, sale.debitMovementId));
    const receipt = (database.islemler || []).find(m => same(m.id, sale.receiptMovementId));
    const cash = (database.kasaHareketleri || []).find(m => same(m.id, sale.cashMovementId));
    if (!cari || !debit || !receipt || !cash) return 'Satışın bağlı cari veya tahsilat kaydı eksik.';
    if (!['active','cancelled','corrected'].includes(sale.status) || !(sale.tutar > 0) || roundMoney(sale.matrah + sale.kdvTutari) !== sale.tutar) return 'Satış durumu veya tutar bilgisi tutarsız.';
    if (![debit,receipt].every(m => same(m.cariId, cari.id) && same(m.quickSaleId, sale.id)) || debit.bakiyeDegisimi !== sale.tutar || receipt.bakiyeDegisimi !== -sale.tutar || cash.tutar !== sale.tutar || cash.tip !== 'giris' || !same(cash.kasaId,sale.kasaId) || !same(cash.refId,receipt.id) || !same(receipt.kasaHareketId,cash.id)) return 'Satış, cari ve tahsilat tutarları veya bağlantıları eşleşmiyor.';
    if (!(database.kasaHesaplari || []).some(k => same(k.id,sale.kasaId))) return 'Tahsilat hesabı bulunamadı.';
    const active = sale.status === 'active';
    if ([debit,receipt,cash].some(m => active ? !!m.reversedBy : !m.reversedBy)) return 'Satış durumu ile geri alınan hareketler eşleşmiyor.';
    if (!active) {
        for (const original of [debit,receipt]) {
            const rev = (database.islemler || []).find(m => same(m.id,original.reversedBy));
            if (!rev || !same(rev.reversalOf, original.id) || rev.bakiyeDegisimi !== -original.bakiyeDegisimi) return 'Satışın geri alma hareketi eksik veya tutarı farklı.';
        }
        const rev = (database.kasaHareketleri || []).find(m => same(m.id,cash.reversedBy));
        if (!rev || !same(rev.refId,cash.id) || !same(rev.kasaId,cash.kasaId) || rev.tip !== 'cikis' || rev.tutar !== cash.tutar) return 'Tahsilatın geri alma hareketi eksik veya tutarı farklı.';
    }
    if (sale.sheetCutId) {
        const cut = (database.sacKesimleri || []).find(c => c.id === sale.sheetCutId);
        if (!cut || cut.quickSaleId !== sale.id || cut.stokId !== sale.stokId || cut.quantity !== sale.stokMiktar || (cut.status === 'active') !== active) return 'Satışın kesim bağlantısı tutarsız.';
        return getSheetCutLinkError(cut, database);
    }
    if (sale.stokId) {
        const stok = (database.stoklar || []).find(s => same(s.id,sale.stokId));
        const movement = (database.stokHareketleri || []).find(m => same(m.id,sale.stockMovementId));
        if (!stok || (active && stok.sahibiTipi === 'musteri') || !movement || !same(movement.stokId,sale.stokId) || movement.alan !== sale.stokAlan || movement.miktar !== -sale.stokMiktar) return 'Satışın stok hareketi eksik veya miktarı farklı.';
        if(sale.stockTrackingVersion===2)for(const [key,field] of [['stockKg','kg'],['stockPlateQty','miktar']]) {
            if(!sale[key])continue;
            const paired=(database.stokHareketleri||[]).find(m=>same(m.id,sale[key+'MovementId']));
            if(!paired||!same(paired.stokId,sale.stokId)||paired.alan!==field||paired.miktar!==-sale[key])return 'Satışın eşleşen plaka / KG hareketi eksik veya farklı.';
            if(!active){const undo=(database.stokHareketleri||[]).find(m=>same(m.id,sale[key+'ReversalId']));if(!undo||!same(undo.stokId,sale.stokId)||undo.alan!==field||undo.miktar!==sale[key])return 'Satışın plaka / KG iadesi eksik veya farklı.';}
        }
        if (!active) {
            const rev = (database.stokHareketleri || []).find(m => same(m.id,sale.stockReversalId));
            if (!rev || !same(rev.stokId,sale.stokId) || rev.alan !== sale.stokAlan || rev.miktar !== sale.stokMiktar) return 'Stok iade hareketi eksik veya miktarı farklı.';
        }
    }
    return '';
}

function reverseQuickSaleRecords(sale, status) {
    if (!sale || sale.status !== 'active') throw new Error('Bu satış daha önce iptal edilmiş veya düzeltilmiş. Listeyi yenileyin.');
    const issue = getQuickSaleLinkError(sale);
    if (issue) throw new Error(issue + ' Hesap Kontrolü bölümünden inceleyin.');
    const accountBlock = getCashMovementBlockReason(sale.cashMovementId);
    if (accountBlock) throw new Error(accountBlock);
    const cari = db.cariler.find(c => c.id === sale.cariId);
    for (const id of [sale.debitMovementId, sale.receiptMovementId]) {
        const original = db.islemler.find(m => m.id === id);
        const reversal = addCariMovement(cari, { tip: 'Hızlı Satış Geri Alma', tutar: original.tutar, bakiyeDegisimi: -original.bakiyeDegisimi, reversalOf: original.id, quickSaleId: sale.id, quickSaleNo: sale.satisNo, aciklama: sale.satisNo });
        original.reversedBy = reversal.id;
        if (id === sale.receiptMovementId) {
            const cashReversal = reverseCashMovement(sale.cashMovementId, `${sale.satisNo} ${status === 'corrected' ? 'düzeltildi' : 'iptal edildi'}`);
            if (!cashReversal) throw new Error('Tahsilat geri alınamadı.');
            reversal.kasaHareketId = cashReversal.id;
        }
    }
    if (sale.sheetCutId) undoSheetCutRecords(sale.sheetCutId, sale.id);
    if (sale.stokId && !sale.sheetCutId) {
        const stok = db.stoklar.find(s => s.id === sale.stokId);
        const before = Number(stok[sale.stokAlan]) || 0;
        if (sale.stockKg) sale.stockKgReversalId=changeSheetStock(stok,'kg',sale.stockKg,'Hızlı Satış İadesi',sale.satisNo);
        if (sale.stockPlateQty) sale.stockPlateQtyReversalId=changeSheetStock(stok,'miktar',sale.stockPlateQty,'Hızlı Satış İadesi',sale.satisNo);
        stok[sale.stokAlan] = roundMoney(before + sale.stokMiktar);
        sale.stockReversalId = addStokMovement(stok, { tip: 'Hızlı Satış İadesi', alan: sale.stokAlan, miktar: sale.stokMiktar, onceki: before, sonraki: stok[sale.stokAlan], ref: sale.satisNo }).id;
    }
    sale.status = status;
    sale.closedAt = new Date().toISOString();
    addAuditLog(status === 'corrected' ? 'Düzeltildi' : 'İptal', 'Hızlı Satış', sale.id, sale.satisNo);
}

function prepareQuickSaleCandidate(input, editId = '', cancel = false) {
    const live = db;
    try {
        db = JSON.parse(JSON.stringify(live));
        if (!Array.isArray(db.hizliSatislar)) db.hizliSatislar = [];
        const previous = editId ? db.hizliSatislar.find(s => String(s.id) === String(editId)) : null;
        if (editId && !previous) throw new Error('Satış bulunamadı.');
        if (!cancel && (!input.token || typeof input.token !== 'string')) throw new Error('Satış formunu yeniden açın.');
        if (!cancel && db.hizliSatislar.some(s => s.submitToken === input.token)) throw new Error('Bu satış zaten kaydedildi. Satış geçmişini kontrol edin.');
        if (cancel) {
            reverseQuickSaleRecords(previous, 'cancelled');
            return { candidate: db, sale: previous };
        }
        const tutar = roundMoney(input.total), tax = Number(input.tax);
        if (!Number.isFinite(Number(input.total)) || tutar <= 0 || tutar > 1e12) throw new Error('Geçerli bir satış tutarı girin.');
        const preservingLegacyTax = previous && [1,10].includes(Number(previous.kdvOrani)) && tax === Number(previous.kdvOrani);
        if (![0,20].includes(tax) && !preservingLegacyTax) throw new Error('KDV oranı %0 veya %20 olmalıdır.');
        if (!plainText(input.description) || plainText(input.description).length > 300) throw new Error('Satış açıklaması girin (en fazla 300 karakter).');
        if (plainText(input.name).length > 120) throw new Error('Müşteri adı en fazla 120 karakter olabilir.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '') || financeDay(input.date) === null) throw new Error('Geçerli bir satış tarihi seçin.');
        if (isFutureFinanceDate(input.date)) throw new Error('Satış tarihi bugünden ileri olamaz.');
        const account = db.kasaHesaplari.find(k => String(k.id) === String(input.cashId) && isCashAccountActive(k));
        if (!account) throw new Error('Aktif bir tahsilat hesabı seçin.');
        // Return old stock before checking the replacement's available quantity.
        if (previous) reverseQuickSaleRecords(previous, 'corrected');
        let stok = null, quantity = 0;
        const field = input.cut ? 'miktar' : input.unit || 'miktar';
        if (input.stockId) {
            stok = db.stoklar.find(s => String(s.id) === String(input.stockId));
            quantity = roundMoney(input.quantity);
            if (!stok || stok.sahibiTipi === 'musteri' || stok.isPasif) throw new Error('Satış için işletmeye ait aktif bir stok seçin.');
            if (!['kg','miktar'].includes(field) || !Number.isFinite(Number(input.quantity)) || quantity <= 0) throw new Error('Geçerli stok miktarı ve birimi girin.');
            if (stok.originCutId && (field !== 'miktar' || !Number.isInteger(quantity))) throw new Error('Kalan parçalar adetle kullanılır. Bölmek için Kesim / Kalan işlemini kullanın.');
            validateStockUsage(stok,field,quantity);
        }
        let saleCut = null;
        if (input.cut) {
            if (!stok) throw new Error('Ölçüyle kesim için malzeme seçin.');
            const basis = sheetWeightBasis(stok, input.cut.density);
            if (!(Number(stok.kg)>0)) {
                changeSheetStock(stok,'kg',basis.total,'Ölçüden Tahmini Ağırlık',input.token);
                stok.weightBasis='estimate'; stok.weightDensity=basis.density;
            }
            const cutInput = quickSaleCutInput(input, stok);
            const prepared = prepareSheetCutCandidate(cutInput);
            db = prepared.candidate; saleCut = prepared.cut;
            stok = db.stoklar.find(s => s.id === stok.id);
        }
        let cari = db.cariler.find(c => c.systemRole === 'retail');
        if (!cari) {
            cari = { id: createRecordId(), kodu: generateSerialNo('cari'), adi: 'Perakende Müşteri', tip: 'musteri', systemRole: 'retail', bakiye: 0, ledgerOpeningBalance: 0, isPasif: false };
            db.cariler.push(cari);
        }
        if (cari.isPasif || Number(cari.bakiye) !== 0) throw new Error('Perakende hesabı kontrol edilmeli. Hesap Kontrolü bölümünü açın.');
        const sale = { id: createRecordId(), satisNo: generateSerialNo('hizliSatis'), submitToken: input.token, status: 'active', tarih: toTRDateFromInput(input.date), date: input.date,
            aciklama: plainText(input.description), customerName: plainText(input.name), cariId: cari.id, kasaId: account.id, kasaAdi: account.ad, kasaTip: account.tip,
            tutar, kdvOrani: tax, matrah: roundMoney(tutar / (1 + tax / 100)), stokId: stok?.id || null, stokAdi: stok?.cinsi || '', stokAlan: field, stokMiktar: quantity,
            issuer: { firmaAdi: db.ayarlar?.firmaAdi, telefon: db.ayarlar?.telefon, adres: db.ayarlar?.adres, eposta: db.ayarlar?.eposta || '', web: db.ayarlar?.web || '', vergiDairesi: db.ayarlar?.vergiDairesi || '', vergiNo: db.ayarlar?.vergiNo || '' }, correctionOf: previous?.id || null, createdAt: new Date().toISOString() };
        sale.kdvTutari = roundMoney(tutar - sale.matrah);
        const common = { tarih: sale.tarih, quickSaleId: sale.id, quickSaleNo: sale.satisNo, tutar, aciklama: `${sale.satisNo} · ${sale.aciklama}${sale.customerName ? ' · ' + sale.customerName : ''}` };
        sale.debitMovementId = addCariMovement(cari, { ...common, tip: 'Hızlı Satış', bakiyeDegisimi: tutar }).id;
        const receipt = addCariMovement(cari, { ...common, tip: 'Hızlı Satış Tahsilatı', bakiyeDegisimi: -tutar, isGelir: true, isSuccess: true });
        sale.receiptMovementId = receipt.id;
        const cash = addCashMovement(account.id, { tip: 'giris', tutar, kaynak: 'hizli-satis', refId: receipt.id, aciklama: common.aciklama, tarih: sale.tarih });
        if (!cash) throw new Error('Tahsilat kaydı oluşturulamadı.');
        receipt.kasaHareketId = cash.id;
        sale.cashMovementId = cash.id;
        if (saleCut) {
            sale.sheetCutId = saleCut.id; sale.cut = {...JSON.parse(JSON.stringify(input.cut)), pieces:saleCut.pieces.map(p=>({en:p.en,boy:p.boy,quantity:p.quantity})), remainderMode:input.cut.remainderMode || 'manual'};
            saleCut.quickSaleId = sale.id; saleCut.quickSaleNo = sale.satisNo;
        }
        if (stok && !saleCut) {
            const before = Number(stok[field]) || 0;
            const secondary=secondaryStockUsage(stok,field,quantity);
            sale.stockTrackingVersion=2;
            if(secondary) {
                const key=secondary.field==='kg'?'stockKg':'stockPlateQty';
                sale[key]=secondary.quantity;
                sale[key+'MovementId']=changeSheetStock(stok,secondary.field,-secondary.quantity,'Hızlı Satış',sale.satisNo,sale.tarih);
            }
            stok[field] = roundMoney(before - quantity);
            sale.stockMovementId = addStokMovement(stok, { tip: 'Hızlı Satış', alan: field, miktar: -quantity, onceki: before, sonraki: stok[field], ref: sale.satisNo, tarih: sale.tarih }).id;
        }
        db.hizliSatislar.push(sale);
        if (previous) db.hizliSatislar.find(s => s.id === previous.id).correctedBy = sale.id;
        addAuditLog('Oluşturuldu', 'Hızlı Satış', sale.id, `${sale.satisNo} · ${formatCurrency(tutar)} · ${account.ad}`);
        return { candidate: db, sale };
    } finally { db = live; }
}

async function commitQuickSale(input, editId = '', cancel = false) {
    if (quickSaleSaving || sheetCutSaving) return { success: false, error: 'Bir kayıt işlemi devam ediyor.' };
    if (startupHydrationPending || startupPersistenceBlocked) return { success: false, error: 'Veriler hazır değil. Yükleme durumunu kontrol edin.' };
    quickSaleSaving = true;
    const surfaces = [...document.body.children].filter(el => !['SCRIPT','STYLE'].includes(el.tagName));
    const inertStates = surfaces.map(el => [el,el.inert]);
    surfaces.forEach(el => { el.inert = true; });
    const notice = document.createElement('div');
    notice.className = 'quick-sale-saving'; notice.setAttribute('role','status'); notice.textContent = 'Satış ve tahsilat kaydediliyor…'; document.body.append(notice);
    try {
        const prepared = prepareQuickSaleCandidate(input,editId,cancel);
        const result = await replaceDatabaseSafely(prepared.candidate);
        return { ...result, sale: result.success ? prepared.sale : null };
    } catch(error) { return { success: false, error: error.message }; }
    finally {
        quickSaleSaving = false;
        notice.remove(); inertStates.forEach(([el,inert]) => { el.inert = inert; });
    }
}

function openQuickSale(id = '') {
    if (quickSaleSaving || sheetCutSaving) return;
    const sale = id ? getDBArray('hizliSatislar').find(s => String(s.id) === String(id)) : null;
    if (id && (!sale || sale.status !== 'active')) return alert('Yalnızca geçerli satışlar düzeltilebilir.');
    const set = (name,value) => { document.getElementById('quick-sale-'+name).value = value; };
    const accounts = getDBArray('kasaHesaplari').filter(isCashAccountActive);
    document.getElementById('quick-sale-cash').innerHTML = '<option value="">Hesap seçin</option>' + accounts.map(k => `<option value="${k.id}">${escapeHTML(k.ad)}</option>`).join('');
    document.getElementById('quick-sale-stock').innerHTML = '<option value="">Stok düşme</option>' + getDBArray('stoklar').filter(s => s.sahibiTipi !== 'musteri' && !s.isPasif && !s.cutVoided && (Number(s.miktar)>0 || Number(s.kg)>0 || String(sale?.stokId)===String(s.id))).map(s => `<option value="${s.id}">${escapeHTML([getStockDisplayCode(s),s.cinsi,s.mm ? s.mm+' mm' : '', s.ebat || (s.en && s.boy ? s.en+' × '+s.boy : ''), 'Stok: '+roundMoney(s.miktar||0).toLocaleString('tr-TR')+' plaka / '+roundMoney(s.kg||0).toLocaleString('tr-TR')+' KG', s.originCutId ? 'Kalan Parça' : ''].filter(Boolean).join(' · '))}</option>`).join('');
    const taxSelect = document.getElementById('quick-sale-tax');
    taxSelect.innerHTML = '<option value="20">%20</option><option value="0">%0</option>';
    if (sale && [1,10].includes(Number(sale.kdvOrani))) {
        taxSelect.add(new Option(`%${Number(sale.kdvOrani)} (kayıtlı oran)`, String(Number(sale.kdvOrani))));
    }
    set('edit-id', sale?.id || ''); set('token', crypto.randomUUID());
    set('description',sale?.aciklama || ''); set('name',sale?.customerName || ''); set('total',sale?.tutar || '');
    set('cash',sale?.kasaId || ''); set('date',sale?.date || toDateInputValue(new Date())); set('tax',sale?.kdvOrani ?? 20);
    set('stock',sale?.stokId || ''); set('quantity',sale?.stokMiktar || ''); set('unit',sale?.stokAlan || 'miktar');
    set('mode', sale?.sheetCutId ? 'cut' : 'whole');
    set('cut-en', sale?.cut?.en || ''); set('cut-boy', sale?.cut?.boy || '');
    set('cut-density',sale?.cut?.density || '');set('cut-remaining-kg',sale?.cut?.remainingKg ?? '');
    set('remainder-mode',sale?.cut ? (sale.cut.remainderMode || 'manual') : 'auto');
    document.getElementById('quick-sale-cut-rows').innerHTML = '';
    (sale?.cut?.pieces || []).forEach(p => addQuickSaleCutRow(p));
    document.getElementById('quick-sale-stock-details').open = true;
    document.getElementById('quick-sale-title').textContent = sale ? `Satışı Düzelt · ${sale.satisNo}` : 'Yeni Hızlı Satış';
    document.getElementById('quick-sale-error').hidden = true;
    updateQuickSaleStockHint(); updateQuickSaleSummary(); openModal('modal-quick-sale');
    document.getElementById('quick-sale-description').focus();
}

function updateQuickSaleStockHint() {
    const cutting = document.getElementById('quick-sale-mode').value === 'cut';
    document.getElementById('quick-sale-cut-fields').hidden = !cutting;
    document.getElementById('quick-sale-unit').disabled = cutting;
    if (cutting) document.getElementById('quick-sale-unit').value = 'miktar';
    const stock = getDBArray('stoklar').find(s => String(s.id) === document.getElementById('quick-sale-stock').value);
    const field = document.getElementById('quick-sale-unit').value;
    const previous = getDBArray('hizliSatislar').find(s => String(s.id) === document.getElementById('quick-sale-edit-id').value);
    const returned = previous?.status === 'active' && previous.stokId === stock?.id && previous.stokAlan === field ? previous.stokMiktar : 0;
    document.getElementById('quick-sale-stock-hint').textContent = stock ? `Kullanılabilir: ${roundMoney(getAvailableStockQuantity(stock,field) + returned).toLocaleString('tr-TR')} ${field === 'kg' ? 'KG' : 'adet'}${returned ? ' (bu satışın iadesi dahil)' : ''}` : 'Malzeme seçmezseniz stok miktarı değişmez.';
    updateQuickSaleWeight();
    updateQuickSaleSummary();
}

function updateQuickSaleSummary() {
    const total = Math.max(0,roundMoney(document.getElementById('quick-sale-total').value));
    const tax = Number(document.getElementById('quick-sale-tax').value);
    const base = roundMoney(total/(1+tax/100));
    // Selling without a material is valid for services, but must never look like a stock deduction.
    const stock = getDBArray('stoklar').find(s => String(s.id) === document.getElementById('quick-sale-stock').value);
    const cutting = document.getElementById('quick-sale-mode').value === 'cut';
    const quantity = Number(document.getElementById('quick-sale-quantity').value);
    const unit = cutting ? 'plaka (ölçüyle kesim)' : document.getElementById('quick-sale-unit').value === 'kg' ? 'KG' : 'adet';
    const stockLine = !stock ? '<small class="quick-sale-stock-warning" role="note">Malzeme seçilmedi: stok miktarı değişmeyecek.</small>'
        : quantity > 0 ? `<small>Stoktan düşülecek: ${escapeHTML(quantity.toLocaleString('tr-TR'))} ${unit} · ${escapeHTML(getStockDisplayCode(stock))}</small>`
        : '<small class="quick-sale-stock-warning" role="note">Malzeme seçildi ancak miktar girilmedi.</small>';
    document.getElementById('quick-sale-summary').innerHTML = `<div><span>Tahsil edilecek</span><strong>${formatCurrency(total)}</strong></div><small>Matrah ${formatCurrency(base)} · KDV ${formatCurrency(total-base)}</small>${stockLine}`;
}

async function saveQuickSale() {
    const modal = document.getElementById('modal-quick-sale');
    if (!modal.classList.contains('active')) return;
    const unlock = beginModalSubmit('modal-quick-sale'); if (!unlock) return;
    try {
        const get = name => document.getElementById('quick-sale-'+name).value;
        const input = { token: get('token'), description: get('description'), name: get('name'), total: get('total'), cashId: get('cash'), date: get('date'), tax: get('tax'), stockId: get('stock'), quantity: get('quantity'), unit: get('unit') };
        if (get('mode') === 'cut') {
            updateQuickSaleWeight();
            input.cut = { remainderMode:get('remainder-mode'), density:get('cut-density'), remainingKg:get('cut-remaining-kg'), en:get('cut-en'), boy:get('cut-boy'), pieces:[...document.querySelectorAll('#quick-sale-cut-rows .sheet-cut-row')].map(row => ({en:row.querySelector('[data-field="en"]').value,boy:row.querySelector('[data-field="boy"]').value,quantity:row.querySelector('[data-field="quantity"]').value})) };
        }
        const result = await commitQuickSale(input,get('edit-id'));
        if (!result.success) { const error = document.getElementById('quick-sale-error'); error.textContent = result.error; error.hidden = false; return; }
        closeModal('modal-quick-sale');
        location.hash = 'quicksales'; switchView('quicksales'); renderAll();
        showToast({ type: result.backupWarning ? 'warning' : 'success', title: 'Satış kaydedildi', message: `${result.sale.satisNo} · ${formatCurrency(result.sale.tutar)} tahsil edildi.${result.backupWarning ? ' Otomatik yedek alınamadı; yedekleme durumunu kontrol edin.' : ''}` });
    } finally { unlock(); }
}

function cancelQuickSale(id) {
    const sale = getDBArray('hizliSatislar').find(s => s.id == id);
    if (!sale || sale.status !== 'active') return alert('Bu satış daha önce geri alınmış.');
    confirmAction(`${sale.satisNo} iptal edilsin mi? ${formatCurrency(sale.tutar)} tahsilat geri alınacak${sale.stokId ? ' ve malzeme stoğa iade edilecek' : ''}.`, async () => {
        const result = await commitQuickSale(null,id,true);
        if (!result.success) return alert(result.error);
        renderAll(); showToast({ type: result.backupWarning ? 'warning' : 'success', title: 'Satış iptal edildi', message: `${sale.satisNo} hareketleri geri alındı.${result.backupWarning ? ' Otomatik yedek alınamadı.' : ''}` });
    }, { title: 'Satışı İptal Et', confirmLabel: 'Satışı İptal Et' });
}

function filterQuickSales() { quickSalesPage = 1; renderQuickSales(); }

function changeQuickSalesPage(delta) { quickSalesPage += delta; renderQuickSales(); }

function renderQuickSales() {
    const body = document.getElementById('quick-sales-tbody'); if (!body) return;
    const query = normalizeSearchText(document.getElementById('quick-sales-search').value);
    const from = document.getElementById('quick-sales-from').value, to = document.getElementById('quick-sales-to').value;
    const status = document.getElementById('quick-sales-status').value;
    const rows = getDBArray('hizliSatislar').filter(s => (status === 'all' || s.status === status) && (!from || s.date >= from) && (!to || s.date <= to) && normalizeSearchText([s.satisNo,s.aciklama,s.customerName,s.tutar,formatCurrency(s.tutar)].join(' ')).includes(query)).sort((a,b) => b.date.localeCompare(a.date) || b.id-a.id);
    const active = rows.filter(s => s.status === 'active');
    const sum = items => formatCurrency(items.reduce((n,s) => n+s.tutar,0));
    document.getElementById('quick-sales-summary').innerHTML = financeSummaryCard('Geçerli satış',sum(active),`${active.length} satış · seçilen filtreler`) + financeSummaryCard('Nakit tahsilat',sum(active.filter(s => s.kasaTip === 'nakit')),'Geçerli satışlar') + financeSummaryCard('Banka tahsilatı',sum(active.filter(s => s.kasaTip !== 'nakit')),'Geçerli satışlar');
    const pages = Math.max(1,Math.ceil(rows.length/25)); quickSalesPage = Math.min(pages,Math.max(1,quickSalesPage));
    body.innerHTML = rows.slice((quickSalesPage-1)*25,quickSalesPage*25).map(s => `<tr><td><strong>${escapeHTML(s.satisNo)}</strong><small>${escapeHTML(s.tarih)}</small></td><td><strong>${escapeHTML(s.aciklama)}</strong><small>${escapeHTML(s.customerName || 'İsimsiz satış')}${s.stokId ? ' · '+escapeHTML(s.stokMiktar+' '+(s.stokAlan==='kg'?'KG':'adet')+' '+s.stokAdi) : ''}</small></td><td>${escapeHTML(s.kasaAdi)}</td><td class="number-cell">${formatCurrency(s.tutar)}</td><td><span class="finance-status ${s.status==='active'?'success':'review'}">${quickSaleStatusLabel(s)}</span>${s.correctionOf ? '<small>Önceki satışın düzeltmesi</small>' : ''}</td><td><div class="finance-row-actions"><button type="button" class="btn btn-outline" onclick="printQuickSale(${s.id})" aria-label="${escapeHTML(s.satisNo)} yazdır">Yazdır</button>${s.status==='active' ? `<button type="button" class="btn btn-outline" onclick="openQuickSale(${s.id})" aria-label="${escapeHTML(s.satisNo)} düzelt">Düzelt</button><button type="button" class="btn btn-outline" onclick="cancelQuickSale(${s.id})" aria-label="${escapeHTML(s.satisNo)} iptal et">İptal</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="6"><div class="finance-empty"><strong>Bu görünümde satış yok.</strong>Yeni Hızlı Satış ile kayıt ekleyebilir veya filtreleri değiştirebilirsiniz.</div></td></tr>';
    document.getElementById('quick-sales-page-info').textContent = `${rows.length} kayıt · Sayfa ${quickSalesPage} / ${pages}`;
    document.getElementById('quick-sales-prev').disabled = quickSalesPage === 1;
    document.getElementById('quick-sales-next').disabled = quickSalesPage === pages;
}

function getQuickSalePrintHTML(sale) {
    const quantity = sale.stokId && Number(sale.stokMiktar) > 0 ? Number(sale.stokMiktar) : null;
    const unit = sale.stokAlan === 'kg' ? 'KG' : (sale.sheetCutId ? 'plaka' : 'adet');
    const stock = sale.stokId ? getDBArray('stoklar').find(item => String(item.id) === String(sale.stokId)) : null;
    const chips = sale.stokId ? [printableText(sale.stokAdi), ...getLinePrintChips(stock), sale.sheetCutId && sale.cut ? `Kesilen ${sale.cut.en} × ${sale.cut.boy} mm` : ''].filter(Boolean) : [];
    const items = [{ title: sale.aciklama, description: '', chips, quantity, unit: quantity ? unit : '', unitPrice: quantity ? roundMoney(sale.matrah / quantity) : null, amount: sale.matrah }];
    const account = printableText(sale.kasaAdi);
    return getPrintBrandHTML('Satış Özeti', getPrintMetaHTML([['Satış No', sale.satisNo], ['Tarih', sale.tarih], ['Durum', quickSaleStatusLabel(sale), true]]), sale.issuer, 'Tahsilat makbuzu') +
        (sale.customerName ? getPrintPartyHTML('Müşteri', sale.customerName) : '') +
        `<div class="section-heading"><h2>Satış Kalemi</h2><span>KDV %${escapeHTML(sale.kdvOrani)}</span></div>` +
        getPrintLineItemsHTML(items) +
        `<div class="document-footer-grid"><div>${sale.status === 'active'
            ? `<div class="status-note">Tahsil edildi · ${sale.kasaTip === 'nakit' ? 'Nakit' : 'Banka'}${account ? ` · ${escapeHTML(account)}` : ''}</div>`
            : '<div class="status-note is-cancelled">Bu satış kaydı geri alınmıştır.</div>'}</div>` +
        getPrintTotalsHTML({ subTotal: sale.matrah, tax: sale.kdvTutari, taxRate: sale.kdvOrani, total: sale.tutar }, 'Satış tutar özeti') + `</div>` +
        getPrintApprovalHTML([
            { label: 'Teslim Eden', text: sale.issuer?.firmaAdi || getCompanyName(), left: 'Kaşe / İmza', right: sale.tarih },
            { label: 'Teslim Alan', text: 'Malı / hizmeti eksiksiz teslim aldım.', left: 'İmza', right: 'Tarih' }
        ]);
}

function printQuickSale(id) {
    const sale = getDBArray('hizliSatislar').find(s => s.id == id); if (!sale) return;
    openPrintPreview('Satış Özeti',getQuickSalePrintHTML(sale),'',{ issuer: sale.issuer });
}

// A measured sale consumes whole source sheets and registers usable remnants atomically.
function quickSaleCutInput(input, stock) {
    const en=Number(input.cut.en), boy=Number(input.cut.boy), count=Number(input.quantity);
    if (![en,boy].every(n => Number.isFinite(n) && n>0) || !Number.isSafeInteger(count) || count<1) throw new Error('Kesilen ölçüleri ve kullanılan plaka adedini girin.');
    if (!((en<=Number(stock.en) && boy<=Number(stock.boy)) || (boy<=Number(stock.en) && en<=Number(stock.boy)))) throw new Error('Kesilen ölçü kaynak saca sığmıyor.');
    const mode=input.cut.remainderMode || 'manual';
    if(!['auto','manual','none'].includes(mode))throw new Error('Kalan parçanın nasıl kaydedileceğini seçin.');
    let pieces=mode==='auto' ? rectangularSheetRemainders(stock,en,boy,count) : input.cut.pieces;
    if (!Array.isArray(pieces)) throw new Error('Kalan parçaları kontrol edin.');
    if(mode==='none' && pieces.length)throw new Error('Kalan yok seçiliyken kalan parça satırı bulunamaz.');
    if(mode!=='none' && !pieces.length && en*boy<Number(stock.en)*Number(stock.boy))throw new Error('Kalan parçalar boş. Otomatik hesaplamayı seçin veya gerçek kalan ölçüleri girin. Kullanılabilir parça kalmadıysa bunu ayrıca seçin.');
    const remainderArea=pieces.reduce((n,p)=>n+Number(p.en)*Number(p.boy)*Number(p.quantity),0);
    if (!Number.isFinite(remainderArea) || remainderArea+en*boy*count>Number(stock.en)*Number(stock.boy)*count) throw new Error('Kesilen alan ve kalan parçalar kaynak sacın alanını aşıyor.');
    const basis=sheetWeightBasis(stock,input.cut.density),weight=roundMoney(basis.total*count/Number(stock.miktar));
    const manual=input.cut.remainingKg !== undefined && input.cut.remainingKg !== '';
    if (manual) {
        const kg=Number(input.cut.remainingKg);
        if(!Number.isFinite(kg)||kg<=0||kg>weight||!pieces.length||!(remainderArea>0))throw new Error('Tartılan kalan KG, kesime giren ağırlığı aşamaz. Önce kalan parçaları ekleyin.');
        let assigned=0;
        pieces=pieces.map((p,i)=>{const share=i===pieces.length-1?roundMoney(kg-assigned):roundMoney(kg*Number(p.en)*Number(p.boy)*Number(p.quantity)/remainderArea);assigned=roundMoney(assigned+share);return {...p,kg:share};});
    }
    return { token:input.token+'-cut',stockId:stock.id,quantity:count,weight,remainingWeightManual:manual,scrapKg:0,pieces,note:`Hızlı satış · ${en} × ${boy} mm · ${plainText(input.description)}` };
}

function addQuickSaleCutRow(piece={}, refresh=true) {
    const row=document.createElement('div');row.className='sheet-cut-row';
    row.innerHTML='<label>En (mm)<input class="form-control" type="number" min="0.01" step="any" data-field="en"></label><label>Boy (mm)<input class="form-control" type="number" min="0.01" step="any" data-field="boy"></label><label>Adet<input class="form-control" type="number" min="1" step="1" data-field="quantity"></label><button type="button" class="btn btn-outline" aria-label="Kalan parçayı kaldır">×</button>';
    for(const key of ['en','boy','quantity'])row.querySelector(`[data-field="${key}"]`).value=piece[key] || (key==='quantity'?1:'');
    row.oninput=updateQuickSaleWeight;row.querySelector('button').onclick=()=>{row.remove();updateQuickSaleWeight();};document.getElementById('quick-sale-cut-rows').append(row);if(refresh)updateQuickSaleWeight();
}

function suggestQuickSaleRemainders() {
    document.getElementById('quick-sale-remainder-mode').value='auto';
    updateQuickSaleWeight();
}

function updateQuickSaleRemainderMode() {
    if(document.getElementById('quick-sale-remainder-mode').value==='none') {
        document.getElementById('quick-sale-cut-rows').innerHTML='';
        document.getElementById('quick-sale-cut-remaining-kg').value='';
    }
    updateQuickSaleWeight();
}

function updateQuickSaleWeight() {
    const target=document.getElementById('quick-sale-weight-summary');if(!target)return;
    const get=n=>document.getElementById('quick-sale-'+n).value;
    const mode=get('remainder-mode'),container=document.getElementById('quick-sale-cut-rows');
    document.getElementById('quick-sale-add-remainder').hidden=mode!=='manual';
    document.getElementById('quick-sale-cut-remaining-kg').disabled=mode==='none';
    if(mode==='auto')container.innerHTML='';
    if(mode==='none')container.innerHTML='';
    try {
        let stock=getDBArray('stoklar').find(s=>String(s.id)===get('stock'));
        const old=getDBArray('hizliSatislar').find(s=>String(s.id)===get('edit-id')&&s.status==='active');
        // Editing previews the same restored source quantities as the atomic commit.
        if(stock&&old?.stokId===stock.id){stock={...stock};if(old.sheetCutId){const c=getDBArray('sacKesimleri').find(c=>c.id===old.sheetCutId);if(c){stock.miktar+=c.quantity;stock.kg+=c.consumedKg;}}else{stock[old.stokAlan]=Number(stock[old.stokAlan]||0)+old.stokMiktar;if(old.stockKg)stock.kg+=old.stockKg;if(old.stockPlateQty)stock.miktar+=old.stockPlateQty;}}
        const basis=sheetWeightBasis(stock,get('cut-density')),qty=Number(get('quantity')),en=Number(get('cut-en')),boy=Number(get('cut-boy'));
        if(!Number.isSafeInteger(qty)||qty<1||en<=0||boy<=0)throw new Error('Kesilen en, boy ve plaka adedini girin; KG hesabı burada görünecek.');
        const weight=roundMoney(basis.total*qty/Number(stock.miktar)),area=Number(stock.en)*Number(stock.boy)*qty;
        if(!((en<=stock.en&&boy<=stock.boy)||(boy<=stock.en&&en<=stock.boy)))throw new Error('Kesilen ölçü kaynak saca sığmıyor.');
        const cut=roundMoney(weight*en*boy*qty/area);
        if(mode==='auto') {
            rectangularSheetRemainders(stock,en,boy,qty).forEach(p=>addQuickSaleCutRow(p,false));
            container.querySelectorAll('input').forEach(el=>el.readOnly=true);
            container.querySelectorAll('button').forEach(el=>el.hidden=true);
        }else container.querySelectorAll('input').forEach(el=>el.readOnly=false);
        if(mode==='manual')container.querySelectorAll('button').forEach(el=>el.hidden=false);
        const rows=[...document.querySelectorAll('#quick-sale-cut-rows .sheet-cut-row')];
        const remainderArea=rows.reduce((sum,row)=>sum+['en','boy','quantity'].reduce((a,k)=>a*Number(row.querySelector('[data-field="'+k+'"]').value),1),0);
        if(!Number.isFinite(remainderArea)||remainderArea+en*boy*qty>area)throw new Error('Kesilen ve kalan alan kaynak sacı aşıyor.');
        const manual=get('cut-remaining-kg')!=='';
        const remain=mode==='none'?0:manual?Number(get('cut-remaining-kg')):rows.length?roundMoney(weight*remainderArea/area):0;
        if(!Number.isFinite(remain)||remain<0||remain>weight)throw new Error('Kalan KG, kesime giren KG aralığında olmalıdır.');
        const kg=n=>n.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' kg';
        target.textContent=`${basis.label}${basis.density?' · '+basis.density+' kg/m³':''}\nKesime giren: ${kg(weight)} · Kesilen bölüm (tahmini): ${kg(cut)}\nStoğa dönecek kalan: ${kg(remain)}${manual?' (elle girilen tartım)':' (tahmini)'}${mode==='none'?' — kullanılabilir kalan yok olarak kaydedilecek.':!rows.length&&cut<weight?' — kalan ölçülerini girmeden satış kaydedilemez.':''}\nDelikler ve kesim kaybı kesilen bölüm tahmininden ayrıca düşülmez.`;
    }catch(e){target.textContent=e.message;}
}
