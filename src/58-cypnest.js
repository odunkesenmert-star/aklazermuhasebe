// AK LAZER ERP — CypNest raporundan teklif: PDF'i çözümler, kullanılan sacı ve kalan parçayı hesaplar, satırları doldurur. Sac DXF çıktısı.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// A remnant is measured from the last cut part; this strip is lost between the parts and the straight cut.
const REMNANT_CUT_ALLOWANCE_MM = 10;

// Narrower strips are treated as scrap, so the whole sheet counts as used.
const REMNANT_MIN_SIDE_MM = 100;

const CYPNEST_LONG_SHEET_SECONDS = 8 * 3600;

const CYPNEST_BILLING_MODES = Object.freeze({ used: 'Kullanılan sac', parts: 'Parça ağırlığı', full: 'Tam plaka' });

let cypnestImport = null;

function parseCypnestNumber(text) {
    const match = String(text ?? '').match(/\d+(?:[.,]\d+)?/);
    return match ? Number(match[0].replace(',', '.')) : 0;
}

function parseCypnestDuration(text) {
    const part = unit => Number(String(text || '').match(new RegExp(`(\\d+)\\s*${unit}(?![a-z])`))?.[1] || 0);
    return part('d') * 86400 + part('h') * 3600 + part('min') * 60 + part('s');
}

function parseCypnestSize(text) {
    const match = String(text || '').replace(/\s+/g, '').match(/([\d.,]+)mm\*([\d.,]+)m/);
    return match ? [parseCypnestNumber(match[1]), parseCypnestNumber(match[2])] : [0, 0];
}

// Turns positioned PDF text into nest results. The part table is read by column position and by row, because
// the text order inside the file does not follow the rows and a table can continue on the next page.
function parseCypnestReport(pages, fileName = '') {
    const items = pages.flatMap((page, index) => page.map(item => ({ ...item, position: index * 10000 + (5000 - item.y) })))
        .sort((a, b) => a.position - b.position || a.x - b.x);
    const nests = [];
    let nest = null, columns = null, row = null;
    const field = (text, label) => text.startsWith(label) ? text.slice(label.length).replace(/^\s*:/, '').trim() : null;
    const start = name => {
        nest = { file: fileName, name, material: '', thickness: 0, sheets: 1, seconds: 0, cutLength: 0, pierces: 0, plate: [0, 0], used: [0, 0], partCount: 0, parts: [] };
        nests.push(nest);
        row = null;
    };
    for (const item of items) {
        const { text, x } = item;
        if (/_Result\d+$/i.test(text)) { start(text); columns = null; continue; }
        if (!nest) continue;
        let value;
        if ((value = field(text, 'Material')) !== null) nest.material = value;
        else if ((value = field(text, 'Thickness')) !== null) nest.thickness = parseCypnestNumber(value);
        else if ((value = field(text, 'Cut number')) !== null) nest.sheets = Math.max(1, Math.round(parseCypnestNumber(value)) || 1);
        else if ((value = field(text, 'Single cut time')) !== null) nest.seconds = parseCypnestDuration(value);
        else if ((value = field(text, 'Cut length')) !== null) nest.cutLength = parseCypnestNumber(value);
        else if ((value = field(text, 'Pierce Qty')) !== null) nest.pierces = Math.round(parseCypnestNumber(value));
        else if ((value = field(text, 'Plate size')) !== null) nest.plate = parseCypnestSize(value);
        else if ((value = field(text, 'Nested plate size')) !== null) nest.used = parseCypnestSize(value);
        else if (/^Parts\s*:/.test(text)) nest.partCount = Number(text.match(/total\s+(\d+)/i)?.[1] || 0);
        else if (text === 'ID') {
            const header = items.filter(other => Math.abs(other.position - item.position) <= 3);
            const at = label => header.find(other => other.text === label)?.x ?? null;
            columns = { id: x, name: at('Part Name'), thumbnail: at('Thumbnail'), size: at('Part Size'), weight: at('Part Weight'), quantity: at('Part Qty'), top: item.position };
        } else if (columns && item.position > columns.top + 3) {
            const near = column => column !== null && Math.abs(x - column) <= 12;
            if (near(columns.id) && /^\d+$/.test(text)) { row = { name: '', size: '', kg: 0, quantity: 0, ordered: 0 }; nest.parts.push(row); }
            else if (!row) continue;
            else if (near(columns.quantity) && /^\d+\s*\/\s*\d+$/.test(text)) [row.quantity, row.ordered] = text.split('/').map(Number);
            else if (near(columns.weight) && /kg$/i.test(text)) row.kg = parseCypnestNumber(text);
            else if (near(columns.size)) row.size += text;
            else if (x >= columns.name - 5 && x < (columns.thumbnail ?? columns.size) - 5) row.name = `${row.name} ${text}`.trim();
        }
    }
    nests.forEach(result => result.parts.forEach(part => { [part.width, part.height] = parseCypnestSize(part.size); delete part.size; }));
    return nests.filter(result => result.seconds > 0 && result.thickness > 0);
}

// A thickness written into the part name, e.g. "130xadetx8mm" → 8.
function getThicknessFromName(name) {
    const values = [...String(name || '').matchAll(/(?:^|[^\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*mm(?![a-z])/gi)].map(match => Number(match[1].replace(',', '.'))).filter(value => value > 0 && value <= 40);
    return values.length === 1 ? values[0] : null;
}

// One straight cut across the sheet: keep the strip beyond the parts, along the length or along the width,
// whichever leaves the larger piece.
function getPlannedRemnant([width, length], [usedWidth, usedLength]) {
    const keep = value => Math.floor((value - REMNANT_CUT_ALLOWANCE_MM) / 5) * 5;
    const options = [{ en: width, boy: keep(length - usedLength) }, { en: keep(width - usedWidth), boy: length }]
        .filter(piece => piece.en >= REMNANT_MIN_SIDE_MM && piece.boy >= REMNANT_MIN_SIDE_MM);
    return options.sort((a, b) => b.en * b.boy - a.en * a.boy)[0] || null;
}

function buildCypnestImport(files) {
    const warnings = [], nests = [], seen = new Set();
    files.forEach(file => {
        if (file.error) return warnings.push(`${file.name}: ${file.error}`);
        const results = parseCypnestReport(file.pages, file.name);
        if (!results.length) return warnings.push(`${file.name}: CypNest raporu olarak okunamadı.`);
        results.forEach(nest => {
            const key = JSON.stringify([nest.name, nest.seconds, nest.cutLength, nest.plate, nest.parts]);
            if (seen.has(key)) return warnings.push(`${file.name}: ${nest.name} başka bir dosyada da var, bir kez sayıldı.`);
            seen.add(key);
            nests.push(nest);
        });
    });

    const ordered = new Map();
    nests.forEach(nest => {
        const counted = nest.parts.reduce((sum, part) => sum + part.quantity, 0);
        if (counted !== nest.partCount) warnings.push(`${nest.name}: parça tablosu tam okunamadı (${counted}/${nest.partCount}). Parça ağırlığını kontrol edin.`);
        if (nest.seconds > CYPNEST_LONG_SHEET_SECONDS) warnings.push(`${nest.name}: tek plaka için ${formatCypnestDuration(nest.seconds)} yazıyor. CypNest'teki kesim ayarını kontrol edin.`);
        nest.parts.forEach(part => {
            const key = JSON.stringify([part.name, part.width, part.height, part.ordered]);
            if (!ordered.has(key)) ordered.set(key, { ...part, quantity: 0 });
            ordered.get(key).quantity += part.quantity * nest.sheets;
        });
    });
    const missing = [...ordered.values()].filter(part => part.quantity < part.ordered);
    if (missing.length) warnings.push(`Eksik parça: ${missing.slice(0, 4).map(part => `${part.name} ${part.quantity}/${part.ordered}`).join(', ')}${missing.length > 4 ? ` ve ${missing.length - 4} parça daha` : ''}. İşin diğer PDF'lerini de birlikte seçin.`);

    const groups = new Map();
    nests.forEach(nest => {
        const key = `${nest.thickness}|${nest.plate.join('x')}`;
        if (!groups.has(key)) groups.set(key, { key, thickness: nest.thickness, plate: nest.plate, nests: [], realThickness: nest.thickness, material: '', source: 'typed', billing: 'used' });
        groups.get(key).nests.push({ ...nest, remnant: getPlannedRemnant(nest.plate, nest.used) || { en: 0, boy: 0 } });
    });
    const list = [...groups.values()].sort((a, b) => a.thickness - b.thickness);
    list.forEach(group => {
        const named = [...new Set(group.nests.flatMap(nest => nest.parts.map(part => getThicknessFromName(part.name))).filter(value => value !== null))];
        group.namedThickness = named.length === 1 && Math.abs(named[0] - group.thickness) > 0.01 ? named[0] : null;
    });
    return { groups: list, warnings };
}

function formatCypnestDuration(seconds) {
    const minutes = Math.round(seconds / 60);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} sa ${minutes % 60} dk` : `${minutes} dk`;
}

function getCypnestStocks(group, customerId) {
    const [width, length] = group.plate;
    const sheets = group.nests.reduce((sum, nest) => sum + nest.sheets, 0);
    return getDBArray('stoklar').filter(stock => !stock.isPasif && !stock.cutVoided &&
        (stock.sahibiTipi !== 'musteri' || String(stock.cariId) === String(customerId)) &&
        Math.abs(Number(stock.mm) - group.realThickness) < 0.01 &&
        ((Number(stock.en) === width && Number(stock.boy) === length) || (Number(stock.en) === length && Number(stock.boy) === width)) &&
        getAvailableStockQuantity(stock, 'miktar') >= sheets);
}

function calculateCypnestGroup(group) {
    const stock = group.source.startsWith('stock:') ? getDBArray('stoklar').find(item => String(item.id) === group.source.slice(6)) || null : null;
    const [width, length] = group.plate;
    let density = 7850, unknownMaterial = false;
    try { density = stock?.weightDensity || sheetDensity(stock ? stock.cinsi : group.material); }
    catch (_) { unknownMaterial = true; }
    const plateKg = stock && getStockPlateWeight(stock) > 0 ? getStockPlateWeight(stock) : width * length * group.realThickness * density / 1e9;
    const result = { stock, sheets: 0, seconds: 0, pieces: 0, partsKg: 0, usedKg: 0, fullKg: 0, remnants: [], unknownMaterial, error: '' };
    group.nests.forEach(nest => {
        const { en, boy } = nest.remnant;
        const kept = en > 0 && boy > 0;
        if (kept && !((en <= width && boy <= length) || (en <= length && boy <= width))) result.error = `${nest.name}: kalan parça ${width}×${length} mm plakaya sığmıyor.`;
        else if (kept && en * boy >= width * length) result.error = `${nest.name}: kalan parça plakanın tamamı olamaz.`;
        result.sheets += nest.sheets;
        result.seconds += nest.seconds * nest.sheets;
        result.pieces += nest.parts.reduce((sum, part) => sum + part.quantity, 0) * nest.sheets;
        // CypNest weighs the parts with the thickness it was given, as mild steel.
        result.partsKg += nest.parts.reduce((sum, part) => sum + part.kg * part.quantity, 0) * nest.sheets * (group.realThickness / nest.thickness) * (density / 7850);
        result.fullKg += plateKg * nest.sheets;
        result.usedKg += plateKg * nest.sheets * (1 - (kept ? en * boy / (width * length) : 0));
        if (kept) result.remnants.push({ en, boy, quantity: nest.sheets });
    });
    ['partsKg', 'usedKg', 'fullKg'].forEach(field => { result[field] = roundMoney(result[field]); });
    result.minutes = roundMoney(result.seconds / 60);
    result.billedKg = group.billing === 'parts' ? result.partsKg : group.billing === 'full' ? result.fullKg : result.usedKg;
    return result;
}

function buildCypnestQuoteItems(groups, customerId) {
    const history = getQuoteItemHistory(customerId);
    const cutting = new Map(), materials = [];
    groups.forEach(group => {
        const result = calculateCypnestGroup(group);
        const thickness = `${formatPrintQuantity(group.realThickness)} mm`;
        const customerMaterial = group.source === 'customer' || result.stock?.sahibiTipi === 'musteri';
        const key = `${thickness}|${customerMaterial}`;
        if (!cutting.has(key)) cutting.set(key, { name: `Lazer Kesim ${thickness}`, unit: 'dk', quantity: 0, pieces: 0, customerMaterial });
        const cut = cutting.get(key);
        cut.quantity = roundMoney(cut.quantity + result.minutes);
        cut.pieces += result.pieces;
        const billed = !customerMaterial;
        if (!billed && !result.stock) return;
        const item = { name: `${customerMaterial ? 'Müşteri malzemesi ' : ''}${plainText(result.stock?.cinsi || group.material)} ${thickness}`, unit: billed ? 'KG' : 'plaka', quantity: billed ? result.billedKg : result.sheets };
        if (result.stock) Object.assign(item, { stokId: result.stock.id, stockField: 'miktar', stockQuantity: result.sheets, materialKey: getMaterialPriceKey(result.stock), remnants: result.remnants });
        item.unitPrice = billed ? suggestQuoteItemPrice(customerId, item, history) : 0;
        const same = !item.stokId && materials.find(other => !other.stokId && other.name === item.name);
        if (same) same.quantity = roundMoney(same.quantity + item.quantity);
        else materials.push(item);
    });
    const cuts = [...cutting.values()].map(({ pieces, customerMaterial, ...item }) => ({
        ...item, note: `${formatPrintQuantity(pieces)} parça${customerMaterial ? ' · malzeme müşteriden' : ''}`,
        // A price given earlier for this thickness wins; otherwise the general cutting price is offered.
        unitPrice: suggestQuoteItemPrice(customerId, item, history) || suggestQuoteItemPrice(customerId, { ...item, name: 'Lazer Kesim' }, history)
    }));
    return [...cuts, ...materials];
}

window.openCypnestImport = async function() {
    if (!window.electronAPI?.readCypnestReports) return alert('CypNest raporu yalnızca masaüstü uygulamasında okunabilir.');
    const response = await window.electronAPI.readCypnestReports();
    if (response?.canceled) return;
    if (!response?.success) return alert(`CypNest raporu okunamadı: ${response?.error || 'Bilinmeyen hata'}`);
    showCypnestImport(response.files);
};

function showCypnestImport(files) {
    const result = buildCypnestImport(files);
    if (!result.groups.length) return alert(`Seçilen dosyalarda CypNest kesim raporu bulunamadı.\n${result.warnings.join('\n')}`);
    const customerId = document.getElementById('quote-customer').value;
    result.groups.forEach(group => {
        const stock = getCypnestStocks(group, customerId).find(item => item.sahibiTipi !== 'musteri');
        if (stock) { group.source = `stock:${stock.id}`; group.material = plainText(stock.cinsi); }
    });
    cypnestImport = result;
    renderCypnestImport();
    openModal('modal-cypnest');
}

window.showCypnestImport = showCypnestImport;

function renderCypnestImport() {
    const customerId = document.getElementById('quote-customer').value;
    document.getElementById('cypnest-warnings').innerHTML = cypnestImport.warnings.map(text => `<p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeHTML(text)}</p>`).join('');
    document.getElementById('cypnest-groups').innerHTML = cypnestImport.groups.map((group, index) => {
        const stocks = getCypnestStocks(group, customerId);
        const usesStock = group.source.startsWith('stock:');
        const option = (value, label) => `<option value="${escapeHTML(value)}"${group.source === value ? ' selected' : ''}>${escapeHTML(label)}</option>`;
        return `<section class="cypnest-group" data-group="${index}">
            <h4>${escapeHTML(formatPrintQuantity(group.thickness))} mm · ${escapeHTML(group.plate.map(formatSheetSide).join(' × '))} mm plaka</h4>
            ${group.namedThickness ? `<p class="cypnest-alert"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Parça adında <strong>${escapeHTML(formatPrintQuantity(group.namedThickness))} mm</strong> yazıyor, rapor <strong>${escapeHTML(formatPrintQuantity(group.thickness))} mm</strong> ile hesaplanmış. Gerçek kalınlığı aşağıda seçin.</p>` : ''}
            <div class="cypnest-fields">
                <label>Gerçek kalınlık (mm)<input type="number" class="form-control" min="0.1" step="any" value="${escapeHTML(group.realThickness)}" onchange="updateCypnestGroup(${index}, 'realThickness', this.value)"></label>
                <label>Sac<select class="form-control" onchange="updateCypnestGroup(${index}, 'source', this.value)">
                    ${stocks.map(stock => option(`stock:${stock.id}`, `Stoktan: ${getStockDisplayCode(stock)} ${plainText(stock.cinsi)} · ${getAvailableStockQuantity(stock, 'miktar')} plaka`)).join('')}
                    ${option('typed', stocks.length ? 'Stoktan düşme, cinsini yazayım' : 'Stokta bu ölçü yok, cinsini yazayım')}
                    ${option('customer', 'Malzeme müşteriden')}
                </select></label>
                ${group.source === 'typed' ? `<label>Sac cinsi<input type="text" class="form-control" list="cypnest-materials" maxlength="60" value="${escapeHTML(group.material)}" placeholder="Örn: ST37" oninput="updateCypnestGroup(${index}, 'material', this.value, false)"></label>` : ''}
                ${group.source === 'customer' ? '' : `<label>Müşteriye yazılacak<select class="form-control" onchange="updateCypnestGroup(${index}, 'billing', this.value)">${Object.entries(CYPNEST_BILLING_MODES).map(([value, label]) => `<option value="${value}"${group.billing === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`}
            </div>
            <table class="cypnest-sheets"><thead><tr><th scope="col">Yerleşim</th><th scope="col">Plaka</th><th scope="col">Süre</th><th scope="col">Parça</th><th scope="col">Kalan parça (mm)</th></tr></thead><tbody>
                ${group.nests.map((nest, nestIndex) => `<tr><td>${escapeHTML(nest.name)}</td><td>${nest.sheets}</td><td>${escapeHTML(formatCypnestDuration(nest.seconds))}</td><td>${nest.parts.reduce((sum, part) => sum + part.quantity, 0)}</td>
                    <td><span class="cypnest-remnant"><input type="number" class="form-control" min="0" step="any" aria-label="Kalan en (mm)" value="${escapeHTML(nest.remnant.en)}" oninput="updateCypnestRemnant(${index}, ${nestIndex}, 'en', this.value)"> × <input type="number" class="form-control" min="0" step="any" aria-label="Kalan boy (mm)" value="${escapeHTML(nest.remnant.boy)}" oninput="updateCypnestRemnant(${index}, ${nestIndex}, 'boy', this.value)"></span></td></tr>`).join('')}
            </tbody></table>
            <p class="cypnest-result" data-result aria-live="polite"></p>
            ${usesStock ? '<p class="field-help">Kalan ölçü, iş emrinde Kesim / Kalan Parça açılınca hazır gelir; kesimden sonra ölçüp düzeltebilirsiniz.</p>' : ''}
        </section>`;
    }).join('');
    updateCypnestResults();
}

function updateCypnestResults() {
    const results = cypnestImport.groups.map(calculateCypnestGroup);
    document.querySelectorAll('#cypnest-groups [data-result]').forEach((output, index) => {
        const group = cypnestImport.groups[index], result = results[index];
        const customerMaterial = group.source === 'customer';
        output.classList.toggle('is-warning', !!result.error);
        output.textContent = result.error || `${formatPrintQuantity(result.minutes)} dk kesim · ${result.pieces} parça${customerMaterial ? '' : ` · Kullanılan ${formatPrintQuantity(result.usedKg)} KG · parçalar ${formatPrintQuantity(result.partsKg)} KG · tam plaka ${formatPrintQuantity(result.fullKg)} KG`}${result.unknownMaterial && !customerMaterial ? ' · Cins yazılmadı, çelik ağırlığıyla hesaplandı' : ''}`;
    });
    const minutes = roundMoney(results.reduce((sum, result) => sum + result.minutes, 0));
    const kg = roundMoney(results.reduce((sum, result, index) => sum + (cypnestImport.groups[index].source === 'customer' ? 0 : result.billedKg), 0));
    document.getElementById('cypnest-total').textContent = `Toplam ${formatPrintQuantity(minutes)} dk kesim${kg ? ` · ${formatPrintQuantity(kg)} KG malzeme` : ''}`;
}

window.updateCypnestGroup = function(index, field, value, render = true) {
    const group = cypnestImport?.groups[index];
    if (!group) return;
    if (field === 'realThickness') {
        const thickness = Number(value);
        if (!(thickness > 0) || thickness > 100) { alert('Geçerli bir kalınlık yazın.'); return renderCypnestImport(); }
        group.realThickness = thickness;
        const stock = getCypnestStocks(group, document.getElementById('quote-customer').value).find(item => item.sahibiTipi !== 'musteri');
        if (group.source !== 'customer') group.source = stock ? `stock:${stock.id}` : 'typed';
    } else group[field] = field === 'material' ? plainText(value) : value;
    if (render) renderCypnestImport(); else updateCypnestResults();
};

window.updateCypnestRemnant = function(index, nestIndex, side, value) {
    const nest = cypnestImport?.groups[index]?.nests[nestIndex];
    if (!nest) return;
    nest.remnant[side] = Math.max(0, Number(value) || 0);
    updateCypnestResults();
};

window.applyCypnestImport = function() {
    if (!cypnestImport) return;
    for (const group of cypnestImport.groups) {
        const result = calculateCypnestGroup(group);
        const label = `${formatPrintQuantity(group.thickness)} mm`;
        if (result.error) return alert(result.error);
        if (group.source === 'typed' && !group.material) return alert(`${label} için sac cinsini yazın ya da "Malzeme müşteriden" seçin.`);
        if (group.namedThickness && group.realThickness === group.thickness && !group.thicknessAccepted) {
            return confirmAction(`Parça adında ${formatPrintQuantity(group.namedThickness)} mm yazıyor ama ${label} ile hesaplanacak. Kalınlık yanlışsa hem süre hem ağırlık eksik çıkar.`, () => { group.thicknessAccepted = true; applyCypnestImport(); },
                { title: 'Kalınlık Doğru mu?', confirmLabel: `${label} doğru, devam et`, danger: false });
        }
    }
    const customerId = document.getElementById('quote-customer').value;
    const items = buildCypnestQuoteItems(cypnestImport.groups, customerId);
    const recalculated = cypnestImport.groups.some(group => group.realThickness !== group.thickness);
    const container = document.getElementById('quote-item-lines');
    document.getElementById('quote-type').value = 'kalemli';
    updateQuoteTypeUI();
    const existing = readQuoteItems(container);
    if (existing.length + items.length > QUOTE_ITEM_LIMITS.lines) return alert(`Teklif en fazla ${QUOTE_ITEM_LIMITS.lines} satır olabilir.`);
    setQuoteItems(container, [...existing, ...items]);
    // Prices that were only suggested may still follow a customer chosen afterwards.
    getQuoteItemRows(container).slice(existing.length).forEach(row => { row.dataset.priceManual = 'false'; });
    cypnestImport = null;
    closeModal('modal-cypnest');
    calculateQuote();
    showToast({ type: recalculated ? 'warning' : 'success', title: 'CypNest raporu teklife eklendi', duration: recalculated ? 12000 : 6000,
        message: recalculated ? 'Ağırlık yeni kalınlığa göre düzeltildi. Kesim süresi rapordaki hâliyle duruyor; doğru süre için CypNest\'te kalınlığı değiştirip yeniden rapor alın.' : `${items.length} satır eklendi. Fiyatları kontrol edin.` });
};

// --- Sheet and remnant DXF ---
// Plain R12 text: one closed rectangle in millimetres, lower left corner at 0,0.
function buildSheetDXF(en, boy) {
    const width = Number(en), height = Number(boy);
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error('DXF için sacın en ve boy ölçüsü gerekli.');
    // The width lies along X and the length along Y, as in the user's own CypNest layouts (1500 × 3000).
    const corners = [[0, 0], [width, 0], [width, height], [0, height]];
    const pairs = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 9, '$EXTMIN', 10, 0, 20, 0, 9, '$EXTMAX', 10, width, 20, height, 0, 'ENDSEC',
        0, 'SECTION', 2, 'ENTITIES', 0, 'POLYLINE', 8, '0', 66, 1, 70, 1, 10, 0, 20, 0, 30, 0,
        ...corners.flatMap(([x, y]) => [0, 'VERTEX', 8, '0', 10, x, 20, y, 30, 0]),
        0, 'SEQEND', 8, '0', 0, 'ENDSEC', 0, 'EOF'];
    return `${pairs.join('\r\n')}\r\n`;
}

function toPlainLetters(value) {
    return String(value ?? '').replace(/[ıİşŞğĞüÜöÖçÇ]/g, letter => ({ ı: 'i', İ: 'I', ş: 's', Ş: 'S', ğ: 'g', Ğ: 'G', ü: 'u', Ü: 'U', ö: 'o', Ö: 'O', ç: 'c', Ç: 'C' })[letter]);
}

function toPlainFileText(value) {
    return toPlainLetters(value).replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '');
}

function getSheetDXFName(stock) {
    return `${[stock.kodu, stock.originCutId && stock.partNo ? `Parca${stock.partNo}` : '', stock.cinsi, `${stock.mm}mm`, `${stock.en}x${stock.boy}`].map(toPlainFileText).filter(Boolean).join('_')}.dxf`;
}

window.downloadSheetDXF = function(stockId) {
    const stock = getDBArray('stoklar').find(item => String(item.id) === String(stockId));
    if (!stock) return alert('Stok kaydı bulunamadı.');
    try { downloadTextFile(getSheetDXFName(stock), buildSheetDXF(stock.en, stock.boy), 'application/dxf'); }
    catch (error) { alert(error.message); }
};
