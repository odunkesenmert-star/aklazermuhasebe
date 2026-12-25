// AK LAZER ERP — CypNest raporundan teklif: PDF'i çözümler, kullanılan sacı ve kalan parçayı hesaplar, satırları doldurur. Sac DXF çıktısı.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

// A remnant is measured from the last cut part; this strip is lost between the parts and the straight cut.
const REMNANT_CUT_ALLOWANCE_MM = 10;

// Narrower strips are treated as scrap, so the whole sheet counts as used.
const REMNANT_MIN_SIDE_MM = 100;

// CypNest wraps a part name at a space when it can. A single word that fills the column (about 88 points) is cut in the middle.
const CYPNEST_FULL_NAME_LINE = 78;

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

// Puts a wrapped part name back together: "ORNEK4MM" + "KAPAK" was one word, "yan kapak" + "adet" were two.
function joinCypnestName(lines) {
    return lines.reduce((name, line, index) => {
        const previous = lines[index - 1];
        const cutWord = previous && !/\s/.test(previous.text) && previous.width >= CYPNEST_FULL_NAME_LINE;
        return `${name}${!previous || cutWord ? '' : ' '}${line.text}`;
    }, '');
}

// The thickness may stand right before the cut ("4MM" + "DAIRE"), where the joined word hides it.
function getCypnestNamedThickness(lines) {
    const named = getThicknessFromName(joinCypnestName(lines));
    const cutInNumber = lines.some((line, index) => index && /\d$/.test(lines[index - 1].text) && /^\d/.test(line.text));
    return named !== null || cutInNumber ? named : getThicknessFromName(lines.map(line => line.text).join(' '));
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
            if (near(columns.id) && /^\d+$/.test(text)) { row = { name: '', lines: [], size: '', kg: 0, quantity: 0, ordered: 0 }; nest.parts.push(row); }
            else if (!row) continue;
            else if (near(columns.quantity) && /^\d+\s*\/\s*\d+$/.test(text)) [row.quantity, row.ordered] = text.split('/').map(Number);
            else if (near(columns.weight) && /kg$/i.test(text)) row.kg = parseCypnestNumber(text);
            else if (near(columns.size)) row.size += text;
            else if (x >= columns.name - 5 && x < (columns.thumbnail ?? columns.size) - 5) row.lines.push({ text: text.trim(), width: Number(item.width) || 0 });
        }
    }
    nests.forEach(result => result.parts.forEach(part => {
        [part.width, part.height] = parseCypnestSize(part.size);
        part.name = joinCypnestName(part.lines);
        part.namedThickness = getCypnestNamedThickness(part.lines);
        delete part.size;
        delete part.lines;
    }));
    return nests.filter(result => result.seconds > 0 && result.thickness > 0);
}

// A thickness written into the part name, e.g. "130xadetx8mm" → 8.
function getThicknessFromName(name) {
    const text = String(name || '');
    const values = [...text.matchAll(/(?:^|[^\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*mm(?![a-z])/gi)].map(match => Number(match[1].replace(',', '.'))).filter(value => value > 0 && value <= 40);
    if (values.length) return values.length === 1 ? values[0] : null;
    // "1.5mmx48x48": the unit is followed by the two sides, so the first number is the thickness when it is the smallest.
    const sized = text.match(/(?:^|[^\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*mm\s*x\s*(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i)?.slice(1).map(value => Number(value.replace(',', '.')));
    return sized && sized[0] > 0 && sized[0] <= 40 && sized[0] < Math.min(sized[1], sized[2]) ? sized[0] : null;
}

// What is left beyond the parts: a strip along the length or along the width. When both are wide enough the parts
// sit in one corner, and the sheet is kept in one piece as an L with that corner missing.
function getPlannedRemnants([width, length], [usedWidth, usedLength]) {
    const keep = value => Math.floor((value - REMNANT_CUT_ALLOWANCE_MM) / 5) * 5;
    const usable = piece => piece.en >= REMNANT_MIN_SIDE_MM && piece.boy >= REMNANT_MIN_SIDE_MM;
    const top = { en: width, boy: keep(length - usedLength) }, side = { en: keep(width - usedWidth), boy: length };
    if (usable(top) && usable(side)) return [{ en: width, boy: length, kesikEn: width - side.en, kesikBoy: length - top.boy }];
    return [top, side].filter(usable);
}

const isKeptRemnant = ({ en, boy }) => en > 0 && boy > 0;

// Pieces fit when each lies inside the sheet and the two lie side by side, or one lies in the missing corner of the other.
function getRemnantFitError([width, length], pieces, notch = {}) {
    const sheet = { en: width, boy: length, ...notch };
    try { pieces.forEach(readSheetNotch); } catch (error) { return error.message; }
    if (pieces.some(piece => !doesPieceFitSheet(piece, sheet))) return `kalan parça ${width}×${length} mm plakaya sığmıyor.`;
    if (pieces.reduce((sum, piece) => sum + getSheetArea(piece), 0) >= getSheetArea(sheet)) return 'kalan parça plakanın tamamı olamaz.';
    const turned = pieces.map(({ en, boy, kesikEn = 0, kesikBoy = 0 }) => [[en, boy, kesikEn, kesikBoy], [boy, en, kesikBoy, kesikEn]].filter(([x, y]) => x <= width && y <= length));
    const inCorner = (a, b) => a[2] > 0 && b[0] <= width - a[0] + a[2] && b[1] <= length - a[1] + a[3];
    if (pieces.length === 2 && !turned[0].some(a => turned[1].some(b => a[0] + b[0] <= width || a[1] + b[1] <= length || inCorner(a, b) || inCorner(b, a)))) return `iki kalan parça birlikte ${width}×${length} mm plakaya sığmıyor.`;
    return '';
}

function buildCypnestImport(files) {
    const warnings = [], nests = [], seen = new Set();
    files.forEach(file => {
        if (file.error) return warnings.push(`${file.name}: ${file.error}`);
        const results = parseCypnestReport(file.pages, file.name).map(nest => ({ ...nest, report: file.report || '' }));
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
        groups.get(key).nests.push({ ...nest, remnants: getPlannedRemnants(nest.plate, nest.used) });
    });
    const list = [...groups.values()].sort((a, b) => a.thickness - b.thickness);
    list.forEach(group => {
        const named = [...new Set(group.nests.flatMap(nest => nest.parts.map(part => part.namedThickness)).filter(value => value !== null))];
        group.namedThickness = named.length === 1 && Math.abs(named[0] - group.thickness) > 0.01 ? named[0] : null;
    });
    return { groups: list, warnings, margin: null, keepMargin: !getProfitabilitySettings().malzemeKarOrani };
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

// A report only carries the outer size, so an L-shaped sheet is never chosen by itself: the job may need a whole one.
function findCypnestStock(group, customerId) {
    return getCypnestStocks(group, customerId).find(stock => stock.sahibiTipi !== 'musteri' && !isNotchedSheet(stock));
}

function getCypnestGroupStock(group) {
    return group.source.startsWith('stock:') ? getDBArray('stoklar').find(item => String(item.id) === group.source.slice(6)) || null : null;
}

// The customer's own sheet is not billed, whether it is on a stock card or only marked as brought by the customer.
function isCypnestCustomerMaterial(group) {
    return group.source === 'customer' || getCypnestGroupStock(group)?.sahibiTipi === 'musteri';
}

function calculateCypnestGroup(group) {
    const stock = getCypnestGroupStock(group);
    const [width, length] = group.plate;
    // The missing corner is measured along the stock card's own sides, which the report may give in the other order.
    const turned = stock && Number(stock.en) !== width;
    const notch = isNotchedSheet(stock) ? { kesikEn: Number(turned ? stock.kesikBoy : stock.kesikEn), kesikBoy: Number(turned ? stock.kesikEn : stock.kesikBoy) } : {};
    const sheetArea = getSheetArea({ en: width, boy: length, ...notch });
    let density = 7850, unknownMaterial = false;
    try { density = stock?.weightDensity || sheetDensity(stock ? stock.cinsi : group.material); }
    catch (_) { unknownMaterial = true; }
    const plateKg = stock && getStockPlateWeight(stock) > 0 ? getStockPlateWeight(stock) : sheetArea * group.realThickness * density / 1e9;
    const result = { stock, sheets: 0, seconds: 0, pieces: 0, partsKg: 0, usedKg: 0, fullKg: 0, remnants: [], unknownMaterial, error: '' };
    group.nests.forEach(nest => {
        const kept = nest.remnants.filter(isKeptRemnant);
        const fitError = getRemnantFitError(group.plate, kept, notch);
        if (fitError) result.error = `${nest.name}: ${fitError}`;
        result.sheets += nest.sheets;
        result.seconds += nest.seconds * nest.sheets;
        result.pieces += nest.parts.reduce((sum, part) => sum + part.quantity, 0) * nest.sheets;
        // CypNest weighs the parts with the thickness it was given, as mild steel.
        result.partsKg += nest.parts.reduce((sum, part) => sum + part.kg * part.quantity, 0) * nest.sheets * (group.realThickness / nest.thickness) * (density / 7850);
        result.fullKg += plateKg * nest.sheets;
        result.usedKg += plateKg * nest.sheets * (1 - kept.reduce((sum, piece) => sum + getSheetArea(piece), 0) / sheetArea);
        kept.forEach(piece => result.remnants.push({ ...piece, quantity: nest.sheets }));
    });
    ['partsKg', 'usedKg', 'fullKg'].forEach(field => { result[field] = roundMoney(result[field]); });
    result.minutes = roundMoney(result.seconds / 60);
    result.billedKg = group.billing === 'parts' ? result.partsKg : group.billing === 'full' ? result.fullKg : result.usedKg;
    return result;
}

// Sale price of our own sheet: a margin typed in the window wins, otherwise the usual suggestion
// (this customer's last price, then purchase cost plus the default margin).
function getCypnestMaterialPrice(stock, customerId, margin = null) {
    const suggestion = getMaterialPriceSuggestion(customerId, stock, activeQuoteId);
    if (!suggestion || margin === null || suggestion.source === 'cost' || !(suggestion.cost > 0)) return suggestion;
    return { price: roundMoney(suggestion.cost * (1 + margin / 100)), cost: suggestion.cost, source: 'typed', margin };
}

function buildCypnestQuoteItems(groups, customerId, margin = null) {
    const history = getQuoteItemHistory(customerId);
    const cutting = new Map(), materials = [];
    groups.forEach(group => {
        const result = calculateCypnestGroup(group);
        const thickness = `${formatPrintQuantity(group.realThickness)} mm`;
        const customerMaterial = isCypnestCustomerMaterial(group);
        const reports = normalizeItemReports(group.nests.map(nest => nest.report));
        const key = `${thickness}|${customerMaterial}`;
        if (!cutting.has(key)) cutting.set(key, { name: `Lazer Kesim ${thickness}`, unit: 'dk', quantity: 0, pieces: 0, customerMaterial, parts: new Map(), reports: [] });
        const cut = cutting.get(key);
        cut.quantity = roundMoney(cut.quantity + result.minutes);
        cut.pieces += result.pieces;
        cut.reports.push(...reports);
        // The part list travels with the line and fills the delivery slip of the order.
        group.nests.forEach(nest => nest.parts.forEach(part => cut.parts.set(part.name, (cut.parts.get(part.name) || 0) + part.quantity * nest.sheets)));
        const billed = !customerMaterial;
        if (!billed && !result.stock) return;
        const item = { name: `${customerMaterial ? 'Müşteri malzemesi ' : ''}${plainText(result.stock?.cinsi || group.material)} ${thickness}`, unit: billed ? 'KG' : 'plaka', quantity: billed ? result.billedKg : result.sheets, reports };
        if (result.stock) Object.assign(item, { stokId: result.stock.id, stockField: 'miktar', stockQuantity: result.sheets, materialKey: getMaterialPriceKey(result.stock), remnants: result.remnants });
        item.unitPrice = !billed ? 0 : (item.stokId && getCypnestMaterialPrice(result.stock, customerId, margin)?.price) || suggestQuoteItemPrice(customerId, item, history);
        const same = !item.stokId && materials.find(other => !other.stokId && other.name === item.name);
        if (same) Object.assign(same, { quantity: roundMoney(same.quantity + item.quantity), reports: normalizeItemReports([...same.reports, ...reports]) });
        else materials.push(item);
    });
    const cuts = [...cutting.values()].map(({ pieces, customerMaterial, parts, reports, ...item }) => ({
        ...item, reports: normalizeItemReports(reports), parts: normalizeItemParts([...parts].map(([name, quantity]) => ({ name, quantity }))), note: `${formatPrintQuantity(pieces)} parça${customerMaterial ? ' · malzeme müşteriden' : ''}`,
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
        const stock = findCypnestStock(group, customerId);
        if (stock) { group.source = `stock:${stock.id}`; group.material = plainText(stock.cinsi); }
    });
    cypnestImport = result;
    renderCypnestImport();
    openModal('modal-cypnest');
}

window.showCypnestImport = showCypnestImport;

const CYPNEST_SIDE_LABELS = Object.freeze({ en: 'en', boy: 'boy', kesikEn: 'eksik köşe en', kesikBoy: 'eksik köşe boy' });

function renderCypnestRemnantSide(piece, side, [index, nestIndex, pieceIndex]) {
    return `<input type="number" class="form-control" min="0" step="any" aria-label="${pieceIndex + 1}. kalan parça ${CYPNEST_SIDE_LABELS[side]} (mm)" value="${escapeHTML(piece[side])}" oninput="updateCypnestRemnant(${index}, ${nestIndex}, ${pieceIndex}, '${side}', this.value)">`;
}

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
                    ${stocks.map(stock => option(`stock:${stock.id}`, `Stoktan: ${getStockDisplayCode(stock)} ${plainText(stock.cinsi)}${isNotchedSheet(stock) ? ' · L şeklinde' : ''} · ${getAvailableStockQuantity(stock, 'miktar')} plaka`)).join('')}
                    ${option('typed', stocks.length ? 'Stoktan düşme, cinsini yazayım' : 'Stokta bu ölçü yok, cinsini yazayım')}
                    ${option('customer', 'Malzeme müşteriden')}
                </select></label>
                ${group.source === 'typed' ? `<label>Sac cinsi<input type="text" class="form-control" list="cypnest-materials" maxlength="60" value="${escapeHTML(group.material)}" placeholder="Örn: ST37" oninput="updateCypnestGroup(${index}, 'material', this.value, false)"></label>` : ''}
                ${isCypnestCustomerMaterial(group) ? '' : `<label>Müşteriye yazılacak<select class="form-control" onchange="updateCypnestGroup(${index}, 'billing', this.value)">${Object.entries(CYPNEST_BILLING_MODES).map(([value, label]) => `<option value="${value}"${group.billing === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`}
            </div>
            <table class="cypnest-sheets"><thead><tr><th scope="col">Yerleşim</th><th scope="col">Plaka</th><th scope="col">Süre</th><th scope="col">Parça</th><th scope="col">Kalan parça (mm)</th></tr></thead><tbody>
                ${group.nests.map((nest, nestIndex) => `<tr><td>${escapeHTML(nest.name)}</td><td>${nest.sheets}</td><td>${escapeHTML(formatCypnestDuration(nest.seconds))}</td><td>${nest.parts.reduce((sum, part) => sum + part.quantity, 0)}</td>
                    <td><div class="cypnest-remnants">${nest.remnants.map((piece, pieceIndex) => `<span class="cypnest-remnant">${renderCypnestRemnantSide(piece, 'en', [index, nestIndex, pieceIndex])} × ${renderCypnestRemnantSide(piece, 'boy', [index, nestIndex, pieceIndex])}<label class="cypnest-notch"><input type="checkbox"${piece.kesikEn === undefined ? '' : ' checked'} aria-label="${pieceIndex + 1}. kalan parça L şeklinde" onchange="toggleCypnestNotch(${index}, ${nestIndex}, ${pieceIndex}, this.checked)"> L</label><button type="button" class="quote-item-link" aria-label="${pieceIndex + 1}. kalan parçayı çıkar" onclick="removeCypnestRemnant(${index}, ${nestIndex}, ${pieceIndex})">Kaldır</button></span>${piece.kesikEn === undefined ? '' : `<span class="cypnest-remnant"><span>Eksik köşe</span>${renderCypnestRemnantSide(piece, 'kesikEn', [index, nestIndex, pieceIndex])} × ${renderCypnestRemnantSide(piece, 'kesikBoy', [index, nestIndex, pieceIndex])}</span>`}`).join('')}
                    ${nest.remnants.length < 2 ? `<button type="button" class="quote-item-link" onclick="addCypnestRemnant(${index}, ${nestIndex})">+ Kalan parça ekle</button>` : ''}</div></td></tr>`).join('')}
            </tbody></table>
            <p class="cypnest-result" data-result aria-live="polite"></p>
            <p class="cypnest-price" data-price aria-live="polite" hidden></p>
            <p class="field-help" data-untracked aria-live="polite" hidden>Bu sac stoktan seçilmediği için kalan parça stoka <strong>kaydedilmez</strong>. Kaydedilmesi için sacı önce Stoklar ekranına girin, sonra raporu yeniden yükleyip Sac listesinden seçin.</p>
            ${!isNotchedSheet(getCypnestGroupStock(group)) && stocks.some(isNotchedSheet) ? '<p class="field-help">Bu ölçüde L şeklinde kalan sac da var. İşi onun üzerine dizdiyseniz Sac listesinden seçin.</p>' : ''}
            ${isNotchedSheet(getCypnestGroupStock(group)) ? '<p class="field-help">Bu sac L şeklinde. Kalan parça kendiliğinden hesaplanmaz; "+ Kalan parça ekle" ile yazın. Yazmazsanız sacın tamamı kullanılmış sayılır.</p>' : ''}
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
    document.querySelectorAll('#cypnest-groups [data-untracked]').forEach((note, index) => { note.hidden = !!results[index].stock || !results[index].remnants.length; });
    updateCypnestPrices(results);
    const minutes = roundMoney(results.reduce((sum, result) => sum + result.minutes, 0));
    const kg = roundMoney(results.reduce((sum, result, index) => sum + (isCypnestCustomerMaterial(cypnestImport.groups[index]) ? 0 : result.billedKg), 0));
    document.getElementById('cypnest-total').textContent = `Toplam ${formatPrintQuantity(minutes)} dk kesim${kg ? ` · ${formatPrintQuantity(kg)} KG malzeme` : ''}`;
}

function updateCypnestPrices(results) {
    const customerId = document.getElementById('quote-customer').value;
    const suggestions = results.map(({ stock }) => stock && stock.sahibiTipi !== 'musteri' ? getCypnestMaterialPrice(stock, customerId, cypnestImport.margin) : null);
    document.querySelectorAll('#cypnest-groups [data-price]').forEach((output, index) => {
        const suggestion = suggestions[index];
        output.hidden = !(suggestion?.cost > 0);
        if (output.hidden) return;
        if (suggestion.source === 'typed' && !isValidMaterialMargin(suggestion.margin)) { output.textContent = 'Kâr oranı %0 ile %1000 arasında olmalıdır.'; return; }
        const source = { last: `müşterinin son fiyatı${suggestion.teklifNo ? ` (${suggestion.teklifNo})` : ''}`, cost: 'alış fiyatı' }[suggestion.source] || `%${formatPrintQuantity(suggestion.margin)} kâr`;
        output.textContent = `Malzeme fiyatı: alış ${formatCurrency(suggestion.cost)}/KG → satış ${formatCurrency(suggestion.price)}/KG · ${source}`;
    });
    const panel = document.getElementById('cypnest-margin-panel');
    panel.hidden = !suggestions.some(suggestion => suggestion?.cost > 0 && suggestion.source !== 'cost');
    const input = document.getElementById('cypnest-margin');
    if (document.activeElement !== input) input.value = cypnestImport.margin ?? getProfitabilitySettings().malzemeKarOrani;
    document.getElementById('cypnest-keep-margin').checked = cypnestImport.keepMargin;
}

window.updateCypnestMargin = function(value) {
    if (!cypnestImport) return;
    // An emptied field goes back to the usual suggestion.
    cypnestImport.margin = plainText(value) === '' ? null : Number(value);
    updateCypnestResults();
};

window.updateCypnestKeepMargin = function(checked) {
    if (cypnestImport) cypnestImport.keepMargin = !!checked;
};

function isValidMaterialMargin(margin) {
    return Number.isFinite(margin) && margin >= 0 && margin <= 1000;
}

// The report does not tell where the parts lie on an L-shaped sheet, so its leftover is typed in after measuring.
function setCypnestSource(group, source) {
    const wasNotched = isNotchedSheet(getCypnestGroupStock(group));
    group.source = source;
    const notched = isNotchedSheet(getCypnestGroupStock(group));
    if (notched !== wasNotched) group.nests.forEach(nest => { nest.remnants = notched ? [] : getPlannedRemnants(nest.plate, nest.used); });
}

window.updateCypnestGroup = function(index, field, value, render = true) {
    const group = cypnestImport?.groups[index];
    if (!group) return;
    if (field === 'realThickness') {
        const thickness = Number(value);
        if (!(thickness > 0) || thickness > 100) { alert('Geçerli bir kalınlık yazın.'); return renderCypnestImport(); }
        group.realThickness = thickness;
        const stock = findCypnestStock(group, document.getElementById('quote-customer').value);
        if (group.source !== 'customer') setCypnestSource(group, stock ? `stock:${stock.id}` : 'typed');
    } else if (field === 'source') setCypnestSource(group, value);
    else group[field] = field === 'material' ? plainText(value) : value;
    if (render) renderCypnestImport(); else updateCypnestResults();
};

window.updateCypnestRemnant = function(index, nestIndex, pieceIndex, side, value) {
    const piece = cypnestImport?.groups[index]?.nests[nestIndex]?.remnants[pieceIndex];
    if (!piece) return;
    piece[side] = Math.max(0, Number(value) || 0);
    updateCypnestResults();
};

window.toggleCypnestNotch = function(index, nestIndex, pieceIndex, notched) {
    const piece = cypnestImport?.groups[index]?.nests[nestIndex]?.remnants[pieceIndex];
    if (!piece) return;
    if (notched) Object.assign(piece, { kesikEn: 0, kesikBoy: 0 });
    else { delete piece.kesikEn; delete piece.kesikBoy; }
    renderCypnestImport();
};

window.addCypnestRemnant = function(index, nestIndex) {
    const nest = cypnestImport?.groups[index]?.nests[nestIndex];
    if (!nest || nest.remnants.length >= 2) return;
    nest.remnants.push({ en: 0, boy: 0 });
    renderCypnestImport();
};

window.removeCypnestRemnant = function(index, nestIndex, pieceIndex) {
    const nest = cypnestImport?.groups[index]?.nests[nestIndex];
    if (!nest?.remnants[pieceIndex]) return;
    nest.remnants.splice(pieceIndex, 1);
    renderCypnestImport();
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
    const { margin, keepMargin } = cypnestImport;
    const marginUsed = margin !== null && !document.getElementById('cypnest-margin-panel').hidden;
    if (marginUsed && !isValidMaterialMargin(margin)) return alert('Malzeme kâr oranı %0 ile %1000 arasında olmalıdır.');
    const customerId = document.getElementById('quote-customer').value;
    const items = buildCypnestQuoteItems(cypnestImport.groups, customerId, marginUsed ? margin : null);
    const recalculated = cypnestImport.groups.some(group => group.realThickness !== group.thickness);
    const container = document.getElementById('quote-item-lines');
    document.getElementById('quote-type').value = 'kalemli';
    updateQuoteTypeUI();
    const existing = readQuoteItems(container);
    if (existing.length + items.length > QUOTE_ITEM_LIMITS.lines) return alert(`Teklif en fazla ${QUOTE_ITEM_LIMITS.lines} satır olabilir.`);
    setQuoteItems(container, [...existing, ...items]);
    items.forEach(item => item.reports.forEach(name => unsavedCypnestReports.add(name)));
    // Prices that were only suggested may still follow a customer chosen afterwards; a typed margin stays.
    getQuoteItemRows(container).slice(existing.length).forEach(row => { row.dataset.priceManual = marginUsed && row.dataset.stokId ? 'true' : 'false'; });
    const profitability = getProfitabilitySettings();
    if (marginUsed && keepMargin && roundMoney(margin) !== profitability.malzemeKarOrani) {
        db.ayarlar.karlilik = { ...profitability, malzemeKarOrani: roundMoney(margin) };
        addAuditLog('Güncellendi', 'Kârlılık Ayarları', 'ayarlar', `Malzeme kâr oranı: %${formatPrintQuantity(roundMoney(margin))}`);
        saveDB();
    }
    cypnestImport = null;
    closeModal('modal-cypnest');
    calculateQuote();
    showToast({ type: recalculated ? 'warning' : 'success', title: 'CypNest raporu teklife eklendi', duration: recalculated ? 12000 : 6000,
        message: recalculated ? 'Ağırlık yeni kalınlığa göre düzeltildi. Kesim süresi rapordaki hâliyle duruyor; doğru süre için CypNest\'te kalınlığı değiştirip yeniden rapor alın.' : `${items.length} satır eklendi. Fiyatları kontrol edin.` });
};

// --- Reports kept with the quote ---
// Lines carry only the file name; the desktop side keeps the PDF under AkLazerBelgeler once the quote is saved.
const CYPNEST_REPORT_NAME = /^[^\\/:*?"<>|]{1,80}-[0-9a-f]{12}\.pdf$/;

const unsavedCypnestReports = new Set();

function normalizeItemReports(names) {
    return [...new Set((Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && CYPNEST_REPORT_NAME.test(name)))].slice(0, 100);
}

function getCypnestReports(record) {
    return normalizeItemReports(getQuoteItems(record).flatMap(item => item.reports || []));
}

// Runs after the quote itself is safe. A report that could not be written is tried again at the next save.
async function storeCypnestReports(record) {
    const names = getCypnestReports(record).filter(name => unsavedCypnestReports.has(name));
    if (!names.length || !window.electronAPI?.storeCypnestReports) return;
    let response;
    try { response = await window.electronAPI.storeCypnestReports(names); }
    catch (error) { response = { success: false, error: error?.message }; }
    const failed = response?.success ? [] : (response?.failed || names.map(name => ({ name, error: response?.error })));
    names.filter(name => !failed.some(item => item.name === name)).forEach(name => unsavedCypnestReports.delete(name));
    if (failed.length) showToast({ type: 'warning', title: 'CypNest PDF\'i saklanamadı', duration: 12000,
        message: `Teklif kaydedildi, ama ${failed.length} PDF kopyalanamadı: ${plainText(failed[0].error) || 'Bilinmeyen hata'}` });
}

window.openCypnestReport = async function(name) {
    if (!window.electronAPI?.openCypnestReport) return alert('CypNest PDF\'i yalnızca masaüstü uygulamasında açılır.');
    const response = await window.electronAPI.openCypnestReport(name);
    if (!response?.success) alert(`PDF açılamadı: ${response?.error || 'Bilinmeyen hata'}`);
};

// The reports and cut parts of a quote or order, for looking back at a job.
function getCypnestRecordHTML(record) {
    const reports = getCypnestReports(record), cuts = getQuoteItems(record).filter(item => item.parts?.length);
    if (!reports.length && !cuts.length) return '';
    const files = reports.map(name => `<button type="button" class="btn btn-outline" title="CypNest PDF'ini aç" onclick="openCypnestReport(${escapeJSStringForAttr(name)})"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i> <span>${reports.length === 1 ? 'CypNest PDF\'ini Aç' : escapeHTML(name.replace(/-[0-9a-f]{12}\.pdf$/, ''))}</span></button>`).join('');
    const lists = cuts.map(item => `<table><caption>${escapeHTML(item.name)} · ${escapeHTML(formatPrintQuantity(item.parts.reduce((sum, part) => sum + part.quantity, 0)))} parça</caption><tbody>${item.parts.map(part => `<tr><td>${escapeHTML(part.name)}</td><td>${escapeHTML(formatPrintQuantity(part.quantity))} adet</td></tr>`).join('')}</tbody></table>`).join('');
    return `<section class="cypnest-record" aria-label="CypNest kaydı"><h4>${reports.length > 1 ? `CypNest PDF'leri (${reports.length})` : 'CypNest'}</h4>${files ? `<div class="cypnest-record-files">${files}</div>` : ''}${lists ? `<div class="cypnest-record-parts">${lists}</div>` : ''}</section>`;
}

// --- Sheet and remnant DXF ---
// Plain R12 text: one closed outline in millimetres, lower left corner at 0,0. An L misses its lower right corner,
// where the user's own layouts start.
function buildSheetDXF({ en, boy, kesikEn, kesikBoy }) {
    const width = Number(en), height = Number(boy);
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error('DXF için sacın en ve boy ölçüsü gerekli.');
    // The width lies along X and the length along Y, as in the user's own CypNest layouts (1500 × 3000).
    const notched = isNotchedSheet({ kesikEn, kesikBoy }), inner = width - Number(kesikEn), step = Number(kesikBoy);
    if (notched && !(inner > 0 && step < height)) throw new Error('Eksik köşe, sacın en ve boyundan küçük olmalıdır.');
    const corners = [[0, 0], ...(notched ? [[inner, 0], [inner, step], [width, step]] : [[width, 0]]), [width, height], [0, height]];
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

function getSheetFileSize(stock) {
    return `${stock.en}x${stock.boy}${isNotchedSheet(stock) ? '-L' : ''}`;
}

function getSheetDXFName(stock) {
    return `${[stock.kodu, stock.originCutId && stock.partNo ? `Parca${stock.partNo}` : '', stock.cinsi, `${stock.mm}mm`, getSheetFileSize(stock)].map(toPlainFileText).filter(Boolean).join('_')}.dxf`;
}

window.downloadSheetDXF = function(stockId) {
    const stock = getDBArray('stoklar').find(item => String(item.id) === String(stockId));
    if (!stock) return alert('Stok kaydı bulunamadı.');
    try { downloadTextFile(getSheetDXFName(stock), buildSheetDXF(stock), 'application/dxf'); }
    catch (error) { alert(error.message); }
};
