// AK LAZER ERP — Listeler, sıralama, sayfalama, filtre panelleri, rapor ve Excel çıktıları, yazdırma ve PDF.
// Bu dosya scripts/build-app.js ile diğer src/ dosyalarıyla birleştirilerek app.js'e dönüştürülür.

function renderTableEmptyState(colspan, title, description = 'Yeni kayıt eklendiğinde burada görünecek.', icon = 'fa-inbox') {
    const safeColspan = Math.max(1, Number(colspan) || 1);
    return `<tr><td colspan="${safeColspan}" class="table-empty-state"><div class="table-empty-content"><span class="table-empty-icon" aria-hidden="true"><i class="fa-solid ${escapeHTML(icon)}"></i></span><span class="table-empty-copy"><strong>${escapeHTML(title)}</strong><span>${escapeHTML(description)}</span></span></div></td></tr>`;
}

function avatarDataURI(name) {
    const initials = plainText(name || 'Firma').split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'F';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" rx="40" fill="#E63946"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="26" font-weight="700" fill="#fff">${escapeHTML(initials)}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function csvCell(value) {
    const text = plainText(value);
    const spreadsheetSafeText = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${spreadsheetSafeText.replace(/"/g, '""')}"`;
}

function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getCompanyName() {
    return db.ayarlar?.firmaAdi || 'AK LAZER Fiber Lazer Kesimleri';
}

function getPrintMetaHTML(items = []) {
    return items
        .filter(item => Array.isArray(item) && item.length >= 2 && plainText(item[1]))
        .map(([label, value, highlight]) => `
            <div class="meta-cell${highlight ? ' is-highlight' : ''}" aria-label="${escapeHTML(`${label}: ${value}`)}">
                <span class="meta-label">${escapeHTML(label)}</span>
                <strong class="meta-value">${escapeHTML(value)}</strong>
            </div>
        `).join('');
}

// Placeholder values such as "-" are kept in records for lists but never printed as contact data.
function printableText(value) {
    const text = plainText(value);
    return /^[-–—.]*$/.test(text) ? '' : text;
}

// 05321234567 → 0532 123 45 67; anything written another way is printed as it is.
function formatPrintPhone(value) {
    const text = printableText(value), match = text.match(/^0?([2-5]\d{2})(\d{3})(\d{2})(\d{2})$/);
    return match ? `0${match.slice(1).join(' ')}` : text;
}

function getPrintBrandHTML(title, metaHTML = '', issuer = db.ayarlar, kicker = '') {
    const firmaAdi = issuer?.firmaAdi || getCompanyName();
    const contact = [
        printableText(issuer?.telefon) ? `<b>Tel</b> ${escapeHTML(formatPrintPhone(issuer.telefon))}` : '',
        printableText(issuer?.eposta) ? `<b>E-posta</b> ${escapeHTML(printableText(issuer.eposta))}` : '',
        printableText(issuer?.web) ? `<b>Web</b> ${escapeHTML(printableText(issuer.web))}` : ''
    ].filter(Boolean);
    const tax = [
        // The tax office says nothing without the number.
        printableText(issuer?.vergiDairesi) && printableText(issuer?.vergiNo) ? `<b>Vergi Dairesi</b> ${escapeHTML(printableText(issuer.vergiDairesi))}` : '',
        printableText(issuer?.vergiNo) ? `<b>Vergi No</b> ${escapeHTML(printableText(issuer.vergiNo))}` : ''
    ].filter(Boolean);
    const lines = [printableText(issuer?.adres) ? escapeHTML(printableText(issuer.adres)) : '', contact.join(' · '), tax.join(' · ')].filter(Boolean);
    return `
        <div class="doc-top-rule" aria-hidden="true"></div>
        <header class="brand-header">
            <div class="brand-identity">
                <img class="brand-logo" src="${APP_LOGO_PATH}" alt="${escapeHTML(firmaAdi)}">
                <div class="company-name">${escapeHTML(firmaAdi)}</div>
                ${lines.length ? `<div class="company-contact">${lines.map(line => `<span>${line}</span>`).join('')}</div>` : ''}
            </div>
            <div class="brand-document">
                ${kicker ? `<div class="doc-kicker">${escapeHTML(kicker)}</div>` : ''}
                <h1>${escapeHTML(title)}</h1>
                ${metaHTML ? `<div class="meta">${metaHTML}</div>` : ''}
            </div>
        </header>
    `;
}

function getPrintPartyHTML(label, name, cari = {}, extraHTML = '') {
    const address = printableText(cari?.adres);
    const contact = [
        printableText(cari?.tel || cari?.telefon) ? `Tel ${formatPrintPhone(cari.tel || cari.telefon)}` : '',
        printableText(cari?.kodu) ? `Cari Kodu ${printableText(cari.kodu)}` : ''
    ].filter(Boolean);
    const taxDetails = [printableText(cari?.vergiDairesi) ? `${printableText(cari.vergiDairesi)} V.D.` : '', printableText(cari?.vergiNo)].filter(Boolean);
    return `<div class="document-intro-grid">
        <div class="document-card">
            <div class="document-card-label">${escapeHTML(label)}</div>
            <div class="document-card-value">${escapeHTML(name || '—')}</div>
            ${address ? `<div class="document-card-detail">${escapeHTML(address)}</div>` : ''}
            ${contact.length ? `<div class="document-card-detail">${contact.map(escapeHTML).join(' · ')}</div>` : ''}
            ${taxDetails.length ? `<div class="document-card-detail">${taxDetails.map(escapeHTML).join(' · ')}</div>` : ''}
        </div>
        ${extraHTML ? `<div class="document-card document-reference">${extraHTML}</div>` : ''}
    </div>`;
}

// A tinted card of label/value facts; empty values are dropped so no blank rows print.
function getPrintFactsHTML(label, facts = []) {
    const rows = facts.filter(([, value]) => plainText(value));
    if (!rows.length) return '';
    return `<div class="facts-title">${escapeHTML(label)}</div>
        <dl class="facts">${rows.map(([key, value]) => `<dt>${escapeHTML(key)}</dt><dd>${escapeHTML(value)}</dd>`).join('')}</dl>`;
}

// Turkish amount in words, as expected on commercial documents ("Yalnız ... Türk Lirası").
function numberToTurkishWords(value) {
    const ones = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
    const tens = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
    const scales = ['', 'bin', 'milyon', 'milyar', 'trilyon'];
    let number = Math.floor(Math.abs(Number(value) || 0));
    if (number === 0) return 'sıfır';
    const words = [];
    for (let scale = 0; number > 0; scale++) {
        const chunk = number % 1000;
        if (chunk) {
            const hundreds = Math.floor(chunk / 100), ten = Math.floor((chunk % 100) / 10), one = chunk % 10;
            const part = [hundreds ? (hundreds === 1 ? 'yüz' : `${ones[hundreds]} yüz`) : '', tens[ten], ones[one]].filter(Boolean).join(' ');
            words.unshift(scale === 1 && chunk === 1 ? 'bin' : [part, scales[scale]].filter(Boolean).join(' '));
        }
        number = Math.floor(number / 1000);
    }
    return words.join(' ');
}

function formatAmountInWords(value) {
    const amount = roundMoney(Math.abs(Number(value) || 0));
    const lira = Math.floor(amount);
    const kurus = Math.round((amount - lira) * 100);
    const text = `${numberToTurkishWords(lira)} Türk Lirası${kurus ? ` ${numberToTurkishWords(kurus)} Kuruş` : ''}`;
    return text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1);
}

function getPrintAmountWordsHTML(value) {
    return `<div class="amount-words"><b>Yalnız</b>${escapeHTML(formatAmountInWords(value))}</div>`;
}

function getPrintTotalsHTML(amounts, label = 'Tutar özeti', options = {}) {
    const hasDiscount = roundMoney(amounts.discountAmount || 0) !== 0;
    const discountRate = amounts.discountPercent == null ? '' : ` (${formatPercentLabel(amounts.discountPercent)})`;
    const taxRate = amounts.taxRate == null ? '' : ` (${formatPercentLabel(amounts.taxRate)})`;
    return `<div class="totals-block"><table class="totals-panel" aria-label="${escapeHTML(label)}"><tbody>
        ${hasDiscount ? `<tr class="discount-row"><td>${escapeHTML(`İndirim${discountRate}`)}</td><td>−${escapeHTML(formatCurrency(amounts.discountAmount))}</td></tr>` : ''}
        <tr><td>Ara Toplam</td><td>${escapeHTML(formatCurrency(amounts.subTotal || 0))}</td></tr>
        <tr><td>${escapeHTML(`KDV${taxRate}`)}</td><td>${escapeHTML(formatCurrency(amounts.tax || 0))}</td></tr>
        <tr class="total-row"><td>Genel Toplam</td><td>${escapeHTML(formatCurrency(amounts.total || 0))}</td></tr>
    </tbody></table>${options.words === false ? '' : getPrintAmountWordsHTML(amounts.total || 0)}</div>`;
}

function formatPrintQuantity(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString('tr-TR', { maximumFractionDigits: 3 }) : '';
}

// Line table shared by quotes, work orders, invoices and sales: # | description | quantity | unit price | amount.
function getPrintLineItemsHTML(items, className = '', { prices = true, amountNote = '(KDV hariç)' } = {}) {
    return `<table class="doc-lines ${className}" aria-label="Belge satırları">
        <thead><tr><th scope="col">#</th><th scope="col">Açıklama</th><th scope="col" class="text-right">Miktar</th>${prices ? `<th scope="col" class="text-right">Birim Fiyat</th><th scope="col" class="text-right">Tutar${amountNote ? ` <span class="column-unit">${escapeHTML(amountNote)}</span>` : ''}</th>` : ''}</tr></thead>
        <tbody>${items.map((item, index) => `<tr>
            <td class="line-index">${String(index + 1).padStart(2, '0')}</td>
            <td><div class="line-title">${escapeHTML(item.title)}</div>${item.description ? `<div class="line-desc">${escapeHTML(item.description)}</div>` : ''}${item.chips?.length ? `<div class="chips">${item.chips.filter(Boolean).map(chip => `<span class="chip">${escapeHTML(chip)}</span>`).join('')}</div>` : ''}</td>
            <td class="number-cell line-qty">${item.quantity !== null && item.quantity !== undefined && formatPrintQuantity(item.quantity) ? `<strong>${escapeHTML(formatPrintQuantity(item.quantity))}</strong>${item.unit ? `<small>${escapeHTML(item.unit)}</small>` : ''}` : '—'}</td>
            ${prices ? `<td class="number-cell">${Number.isFinite(Number(item.unitPrice)) && item.unitPrice !== null ? escapeHTML(formatCurrency(item.unitPrice)) : '—'}</td>
            <td class="number-cell line-amount">${escapeHTML(formatCurrency(item.amount || 0))}</td>` : ''}
        </tr>`).join('')}</tbody>
    </table>`;
}

// Line items show only the sheet thickness; sheet size and plate count stay off customer lines.
// Where the material itself is the product (raw material and quick sales) its grade is shown as well.
function getLinePrintChips(stock) {
    return stock && Number(stock.mm) > 0 ? [`${formatPrintQuantity(stock.mm)} mm`] : [];
}

function getPrintPaymentDetails() {
    const settings = getDocumentSettings();
    return { bank: settings.bankaAdi, holder: settings.hesapSahibi, iban: settings.iban };
}

function getPrintPaymentBoxHTML(note = '') {
    const payment = getPrintPaymentDetails();
    if (!payment.iban) return '';
    return `<div class="pay-box" aria-label="Ödeme için banka bilgileri">
        <div class="facts-title">Ödeme Bilgileri</div>
        ${[payment.bank, payment.holder].filter(Boolean).length ? `<div class="pay-meta">${escapeHTML([payment.bank, payment.holder].filter(Boolean).join(' · '))}</div>` : ''}
        <div class="pay-iban">${escapeHTML(payment.iban)}</div>
        ${note ? `<div class="pay-meta">${escapeHTML(note)}</div>` : ''}
    </div>`;
}

function getPrintTermsHTML(title, items = []) {
    const terms = items.map(printableText).filter(Boolean);
    if (!terms.length) return '';
    return `<div class="terms"><div class="facts-title">${escapeHTML(title)}</div><ol>${terms.map(term => `<li>${escapeHTML(term)}</li>`).join('')}</ol></div>`;
}

function getPrintApprovalHTML(boxes = []) {
    return `<div class="approval-grid">${boxes.map(box => `<div class="approval-box">
        <div class="facts-title">${escapeHTML(box.label)}</div>
        ${box.text ? `<p>${escapeHTML(box.text)}</p>` : ''}
        <div class="approval-space"></div>
        <div class="approval-line"><span>${escapeHTML(box.left || 'Kaşe / İmza')}</span><span>${escapeHTML(box.right || 'Tarih')}</span></div>
    </div>`).join('')}</div>`;
}

function getPrintBaseStyles(options = {}) {
    const isLandscape = options.orientation === 'landscape';
    const pageSize = isLandscape ? 'A4 landscape' : 'A4 portrait';
    const pageMargin = '12mm 14mm 16mm';
    const screenMinHeight = isLandscape ? '210mm' : '297mm';
    const screenPadding = pageMargin;
    const footerIssuer = options.issuer || db.ayarlar;
    const footerLeft = JSON.stringify([footerIssuer?.firmaAdi || getCompanyName(), printableText(footerIssuer?.web)].filter(Boolean).join(' · '));
    return `
        @page {
            size: ${pageSize};
            margin: ${pageMargin};
            @bottom-left {
                content: ${footerLeft};
                color: #7a8699;
                font: 8px Arial, sans-serif;
            }
            @bottom-right {
                content: "Sayfa " counter(page) " / " counter(pages);
                color: #7a8699;
                font: 8px Arial, sans-serif;
            }
        }
        html { background: #fff; }
        * { box-sizing: border-box; }
        :root {
            --ink: #142033;
            --ink-soft: #4a5a70;
            --muted: #7a8699;
            --line: #dde4ee;
            --line-strong: #b8c5d6;
            --surface: #f3f7fc;
            --surface-blue: #e8f0fa;
            --primary: #173b67;
            --primary-dark: #0f2a4a;
            --accent: #1f6fb2;
            --success: #0f766e;
            --danger: #b42318;
        }
        body { font-family: "Helvetica Neue", Arial, Helvetica, sans-serif; color: var(--ink); margin: 0; font-size: 10px; line-height: 1.45; font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        @media screen {
            body { position: relative; min-height: ${screenMinHeight}; padding: ${screenPadding}; }
        }
        @media print {
            body { padding: 0; }
        }
        .doc-top-rule { height: 5px; margin-bottom: 16px; border-radius: 3px; background: linear-gradient(90deg, var(--primary) 0 72%, var(--accent) 72% 100%); }
        .brand-header { display: grid; grid-template-columns: minmax(0, 1fr) 255px; gap: 24px; align-items: start; margin-bottom: 18px; break-inside: avoid; page-break-inside: avoid; }
        .brand-identity, .brand-document { min-width: 0; }
        .brand-logo { display: block; width: 190px; height: 50px; object-fit: contain; object-position: left center; margin-bottom: 10px; }
        .company-name { color: var(--primary-dark); font-size: 11px; line-height: 1.4; font-weight: 700; }
        .company-contact { display: grid; gap: 1px; margin-top: 3px; color: var(--ink-soft); font-size: 8.6px; line-height: 1.55; overflow-wrap: anywhere; }
        .company-contact b { color: var(--ink); font-weight: 600; }
        .brand-document { text-align: right; }
        .doc-kicker { color: var(--accent); font-size: 8.5px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
        h1 { margin: 2px 0 10px; font-size: 24px; font-weight: 700; line-height: 1.1; text-align: right; color: var(--primary); letter-spacing: -.02em; overflow-wrap: anywhere; }
        .meta { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; text-align: left; }
        .meta-cell { padding: 6px 10px; border-bottom: 1px solid var(--line); min-width: 0; }
        .meta-cell:nth-child(odd) { border-right: 1px solid var(--line); }
        .meta-cell:nth-last-child(-n+2):nth-child(odd), .meta-cell:last-child { border-bottom: 0; }
        .meta-cell:last-child:nth-child(odd) { grid-column: 1 / -1; border-right: 0; }
        .meta-cell.is-highlight { background: var(--surface); }
        .meta-label { display: block; color: var(--muted); font-size: 7.2px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
        .meta-value { display: block; margin-top: 1px; color: var(--ink); font-size: 10px; font-weight: 700; overflow-wrap: anywhere; }
        .meta-cell.is-highlight .meta-value { color: var(--primary); }
        .section-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; margin: 16px 0 6px; break-after: avoid; page-break-after: avoid; }
        .section-heading h2 { margin: 0; color: var(--primary); font-size: 9.5px; line-height: 1.2; letter-spacing: .12em; text-transform: uppercase; }
        .section-heading span { color: var(--muted); font-size: 8px; }
        .document-intro-grid { display: grid; grid-template-columns: 1.25fr 1fr; gap: 12px; margin: 0 0 14px; break-inside: avoid; page-break-inside: avoid; }
        .document-intro-grid:has(> :only-child) { grid-template-columns: 1fr; }
        .document-card { min-width: 0; padding: 11px 13px; border: 1px solid var(--line); border-radius: 8px; background: #fff; }
        .document-card-label, .facts-title { margin-bottom: 5px; color: var(--accent); font-size: 7.6px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
        .document-card-value { color: var(--primary-dark); font-size: 13.5px; line-height: 1.25; font-weight: 700; overflow-wrap: anywhere; }
        .document-card-detail { margin-top: 3px; color: var(--ink-soft); font-size: 8.8px; line-height: 1.5; overflow-wrap: anywhere; }
        .document-reference { background: var(--surface); border-color: var(--surface-blue); }
        .document-reference .document-card-value { font-size: 12px; }
        .facts { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; margin: 0; font-size: 9px; }
        .facts dt { color: var(--muted); }
        .facts dd { margin: 0; font-weight: 600; color: var(--ink); text-align: right; overflow-wrap: anywhere; }
        .metric-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px; margin: 0 0 18px; border: 1px solid var(--line); background: var(--line); break-inside: avoid; page-break-inside: avoid; }
        .metric-item { padding: 10px 12px; background: var(--surface); }
        .metric-label { display: block; margin-bottom: 4px; color: var(--muted); font-size: 7.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
        .metric-value { display: block; color: var(--primary); font-size: 14px; line-height: 1.15; }
        .metric-item.is-accent { background: var(--primary); }
        .metric-item.is-accent .metric-label { color: #c9d9ec; }
        .metric-item.is-accent .metric-value { color: #fff; }
        table { width: 100%; border-collapse: collapse; font-size: ${isLandscape ? '9.5px' : '10px'}; break-inside: auto; }
        thead { display: table-header-group; }
        tfoot { display: table-footer-group; }
        tbody tr, tfoot tr { break-inside: avoid; page-break-inside: avoid; }
        th, td { padding: ${isLandscape ? '7px 8px' : '8px 10px'}; border: 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; overflow-wrap: break-word; }
        th { padding-top: 7px; padding-bottom: 7px; background: var(--primary); color: #fff; font-size: 7.6px; line-height: 1.4; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
        tbody tr:nth-child(even) td { background: #fafbfd; }
        .total-row td { border-top: 1.5px solid var(--primary); border-bottom-color: var(--primary); color: var(--primary); font-size: 11px; font-weight: 700; }
        .text-right { text-align: right; }
        .number-cell { text-align: right; white-space: nowrap; }
        .print-profit-negative { color: #b42318; font-weight: 700; }
        .print-profit-positive { color: #087a5b; font-weight: 700; }
        .print-summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; margin: 0 0 16px; border: 1px solid var(--line); background: var(--line); break-inside: avoid; page-break-inside: avoid; }
        .print-summary-card { padding: 10px 12px; border: 0; border-top: 3px solid var(--primary); background: var(--surface); }
        .print-summary-card span { display: block; margin-bottom: 5px; color: var(--muted); font-size: 8px; font-weight: 700; letter-spacing: .055em; text-transform: uppercase; }
        .print-summary-card strong { display: block; color: var(--ink); font-size: 14px; line-height: 1.2; }
        .print-summary-card.is-negative { border-top-color: var(--danger); }
        .print-summary-card.is-negative strong { color: #b42318; }
        .print-summary-note { margin: -6px 0 16px; color: #64748b; font-size: 9.5px; line-height: 1.4; }
        .doc-lines { border: 1px solid var(--line); border-collapse: separate; border-spacing: 0; border-radius: 8px; overflow: hidden; table-layout: fixed; }
        .doc-lines th:nth-child(1) { width: 34px; }
        .doc-lines th:nth-child(3) { width: 74px; }
        .doc-lines th:nth-child(4) { width: 88px; }
        .doc-lines th:nth-child(5) { width: 96px; }
        .doc-lines td { padding: 9px 10px; border-bottom: 0; border-top: 1px solid var(--line); font-size: 9.6px; }
        .doc-lines tbody tr:first-child td { border-top: 0; }
        .doc-lines tbody tr:nth-child(even) td { background: #fff; }
        .line-index { color: var(--accent); font-weight: 700; }
        .line-title { font-weight: 700; color: var(--ink); font-size: 10.2px; white-space: pre-wrap; overflow-wrap: anywhere; }
        .line-desc { margin-top: 2px; color: var(--ink-soft); white-space: pre-wrap; overflow-wrap: anywhere; }
        .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
        .chip { padding: 1px 7px; border-radius: 999px; background: var(--surface-blue); color: var(--primary); font-size: 7.8px; font-weight: 600; }
        .line-qty strong { font-size: 10.2px; }
        .line-qty small { margin-left: 2px; color: var(--muted); }
        .line-amount { font-weight: 700; color: var(--ink); }
        .column-unit { display: block; font-size: 7px; font-weight: 400; letter-spacing: 0; text-transform: none; opacity: .85; }
        .document-footer-grid { display: grid; grid-template-columns: minmax(0, 1fr) 255px; gap: 16px; align-items: start; margin-top: 14px; break-inside: avoid; page-break-inside: avoid; }
        .document-footer-grid > .totals-block, .document-footer-grid > .totals-panel { grid-column: 2; }
        .document-note { padding: 2px 0; color: var(--ink-soft); font-size: 9px; line-height: 1.55; }
        .document-note-title { display: block; margin-bottom: 4px; color: var(--primary); font-size: 8px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
        .totals-panel { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
        .totals-panel td { padding: 6px 12px; border-bottom: 1px solid var(--line); background: #fff !important; font-size: 9.4px; }
        .totals-panel td:first-child { color: var(--ink-soft); }
        .totals-panel td:last-child { color: var(--ink); font-weight: 600; text-align: right; white-space: nowrap; }
        .totals-panel .discount-row td:last-child { color: var(--danger); }
        .totals-panel .total-row td { padding-top: 10px; padding-bottom: 10px; border: 0; background: var(--primary) !important; color: #fff; }
        .totals-panel .total-row td:first-child { color: #c8d7ea; font-size: 8px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
        .totals-panel .total-row td:last-child { color: #fff; font-size: 16px; font-weight: 700; }
        .amount-words { margin-top: 8px; padding: 7px 10px; border-radius: 6px; background: var(--surface); color: var(--primary-dark); font-size: 8.8px; line-height: 1.45; }
        .amount-words b { margin-right: 6px; color: var(--accent); font-size: 7.4px; letter-spacing: .1em; text-transform: uppercase; }
        .terms ol { margin: 0; padding: 2px 0 2px 26px; border-left: 3px solid var(--accent); color: var(--ink-soft); font-size: 8.7px; line-height: 1.6; }
        .pay-box { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--surface-blue); border-radius: 8px; background: var(--surface); break-inside: avoid; page-break-inside: avoid; }
        .pay-meta { color: var(--ink-soft); font-size: 8.6px; }
        .pay-iban { margin: 3px 0; color: var(--primary-dark); font-size: 10.4px; font-weight: 700; letter-spacing: .02em; }
        .approval-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 18px; break-inside: avoid; page-break-inside: avoid; }
        .approval-box { display: flex; flex-direction: column; min-height: 92px; padding: 10px 12px; border: 1px dashed var(--line-strong); border-radius: 8px; }
        .approval-box p { margin: 0; color: var(--ink-soft); font-size: 8.2px; line-height: 1.45; }
        .approval-space { flex: 1; }
        .approval-line { display: flex; justify-content: space-between; padding-top: 4px; border-top: 1px solid var(--line-strong); color: var(--muted); font-size: 7.8px; }
        .doc-thanks { margin-top: 14px; text-align: center; color: var(--muted); font-size: 8.6px; }
        .doc-thanks strong { color: var(--primary); }
        .signature-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 24px; break-inside: avoid; page-break-inside: avoid; }
        .signature-box { min-height: 74px; padding: 46px 12px 8px; border: 1px dashed var(--line-strong); border-radius: 8px; color: var(--ink-soft); font-size: 8.6px; line-height: 1.45; text-align: center; }
        .bank-details { display: grid; grid-template-columns: .8fr 1.7fr; gap: 24px; margin-top: 22px; padding-top: 12px; border-top: 1px solid var(--line); break-inside: avoid; page-break-inside: avoid; }
        .muted { color: var(--muted); font-size: 9px; line-height: 1.4; }
        .document-footnote { margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--line); color: var(--muted); font-size: 8.6px; break-inside: avoid; }
        .status-note { margin-top: 10px; padding: 8px 12px; border-left: 3px solid var(--success); border-radius: 4px; background: #effaf7; color: var(--success); font-size: 9px; font-weight: 600; }
        .status-note.is-cancelled { border-left-color: var(--danger); background: #fdf0ef; color: var(--danger); }
    `;
}

function renderAttachmentPrintLine(record) {
    if (!record?.ek) return '';
    return `<div class="muted">Belge Eki: ${escapeHTML(record.ek.name || record.ek.path || 'Ek belge')}${record.ek.note ? ` - ${escapeHTML(record.ek.note)}` : ''}</div>`;
}

function getPrintBaseHref() {
    return window.location.href.split('#')[0];
}

function makeDownloadFileName(value, extension) {
    const safeName = plainText(value || 'AK LAZER Belge')
        .replace(/[\\/:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || 'AK LAZER Belge';
    return `${safeName}-${getReportDateSlug()}.${extension}`;
}

async function savePrintPreviewDocument(title, html) {
    const button = document.getElementById('btn-print-preview-download');
    const originalHTML = button?.innerHTML;
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Kaydediliyor';
    }

    try {
        if (window.electronAPI?.savePDF) {
            const result = await window.electronAPI.savePDF({ title, html });
            if (result?.success) {
                showToast({ type: 'success', title: 'PDF kaydedildi', message: title });
            } else if (!result?.canceled) {
                alert(`PDF kaydedilemedi: ${result?.error || 'Bilinmeyen hata'}`);
            }
            return;
        }

        downloadTextFile(makeDownloadFileName(title, 'html'), html, 'text/html;charset=utf-8;');
        alert('Bu tarayıcıda doğrudan PDF kaydı yok. Belge HTML olarak indirildi; açıp PDF olarak kaydedebilirsiniz.');
    } catch (error) {
        alert(`Belge kaydedilirken hata oluştu: ${error.message}`);
    } finally {
        if (button) {
            button.disabled = false;
            button.innerHTML = originalHTML;
        }
    }
}

function getWhatsAppShareMessage(title, shareContext = {}) {
    const customerName = plainText(shareContext.customerName || '');
    const documentNo = plainText(shareContext.documentNo || '');
    const greeting = customerName ? `Merhaba ${customerName},` : 'Merhaba,';
    const reference = documentNo ? ` (${documentNo})` : '';
    const body = plainText(shareContext.text || '') || `${plainText(title)}${reference} belgesini iletiyorum.`;
    return `${greeting}\n\n${body}\n\nAK LAZER`;
}

async function sharePrintPreviewOnWhatsApp(title, html, shareContext = {}) {
    const button = document.getElementById('btn-print-preview-whatsapp');
    const originalHTML = button?.innerHTML;
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Hazırlanıyor';
    }

    try {
        if (!window.electronAPI?.sharePDFWhatsApp) {
            alert('WhatsApp paylaşımı masaüstü uygulamasında çalışır.');
            return;
        }
        const result = await window.electronAPI.sharePDFWhatsApp({
            title,
            html,
            phone: plainText(shareContext.phone || ''),
            message: shareContext.noMessage ? '' : getWhatsAppShareMessage(title, shareContext)
        });
        if (!result?.success) {
            alert(`WhatsApp paylaşımı hazırlanamadı: ${result?.error || 'Bilinmeyen hata'}`);
            return;
        }
        shareContext.onShared?.();
        const chatNote = result.phoneMatched
            ? 'Müşterinin WhatsApp sohbeti açıldı.'
            : 'Kayıtlı geçerli telefon bulunamadığı için WhatsApp kişi seçme ekranı açıldı.';
        showToast({ type: 'info', title: 'WhatsApp paylaşımı hazır', message: `${chatNote} Seçili PDF’yi sohbete sürükleyerek gönderebilirsiniz.`, duration: 9000 });
    } catch (error) {
        alert(`WhatsApp paylaşımı hazırlanırken hata oluştu: ${error.message}`);
    } finally {
        if (button) {
            button.disabled = false;
            button.innerHTML = originalHTML;
        }
    }
}

function openPrintPreview(title, contentHTML, extraStyles = '', options = {}) {
    const existingPreview = document.getElementById('print-preview-overlay');
    if (existingPreview) {
        if (typeof existingPreview.closePreview === 'function') existingPreview.closePreview();
        else existingPreview.remove();
    }

    const isLandscape = options.orientation === 'landscape';
    const frameWidth = isLandscape ? '297mm' : '210mm';
    const frameMinHeight = isLandscape ? '210mm' : '297mm';

    const previewHTML = `
        <!doctype html>
        <html lang="tr">
        <head>
            <meta charset="UTF-8">
            <base href="${escapeHTML(getPrintBaseHref())}">
            <title>${escapeHTML(title)}</title>
            <style>
                ${getPrintBaseStyles(options)}
                ${extraStyles}
            </style>
        </head>
        <body>
            ${contentHTML}
        </body>
        </html>
    `;

    const overlay = document.createElement('div');
    overlay.id = 'print-preview-overlay';
    overlay.className = 'print-preview-overlay';
    overlay.innerHTML = `
        <div class="print-preview-toolbar">
            <div>
                <strong>Yazdırma Önizleme</strong>
                <span>${escapeHTML(title)}</span>
            </div>
            <div class="print-preview-actions">
                <button type="button" class="btn btn-outline" id="btn-print-preview-close">Kapat</button>
                <button type="button" class="btn btn-whatsapp" id="btn-print-preview-whatsapp" aria-label="PDF belgesini WhatsApp ile gönder"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> WhatsApp'tan Gönder</button>
                <button type="button" class="btn btn-outline" id="btn-print-preview-download"><i class="fa-solid fa-file-pdf"></i> PDF İndir</button>
                <button type="button" class="btn btn-primary" id="btn-print-preview-print"><i class="fa-solid fa-print"></i> Yazdır</button>
            </div>
        </div>
        <div class="print-preview-body">
            <iframe class="print-preview-frame" title="${escapeHTML(title)}" style="width:min(${frameWidth},100%);min-height:${frameMinHeight};"></iframe>
        </div>
    `;
    overlay.style.cssText = 'position:fixed;inset:0;z-index:12000;display:flex;flex-direction:column;background:rgba(8,10,14,0.96);';
    overlay.dataset.orientation = isLandscape ? 'landscape' : 'portrait';
    document.body.classList.add('print-preview-open');
    document.body.appendChild(overlay);

    const handleKeydown = event => {
        if (event.key === 'Escape') overlay.closePreview();
    };
    overlay.closePreview = () => {
        document.removeEventListener('keydown', handleKeydown);
        overlay.remove();
        if (!document.getElementById('print-preview-overlay')) document.body.classList.remove('print-preview-open');
    };
    document.addEventListener('keydown', handleKeydown);

    const frame = overlay.querySelector('.print-preview-frame');
    frame.srcdoc = previewHTML;
    frame.addEventListener('load', () => {
        const frameDocument = frame.contentDocument;
        if (!frameDocument) return;
        const height = Math.max(
            frameDocument.body?.scrollHeight || 0,
            frameDocument.documentElement?.scrollHeight || 0,
            Math.round(window.innerHeight * 0.72)
        );
        frame.style.height = `${height + 8}px`;
    });

    overlay.querySelector('#btn-print-preview-close')?.addEventListener('click', () => overlay.closePreview());
    overlay.querySelector('#btn-print-preview-download')?.addEventListener('click', () => {
        savePrintPreviewDocument(title, previewHTML);
    });
    overlay.querySelector('#btn-print-preview-whatsapp')?.addEventListener('click', () => {
        sharePrintPreviewOnWhatsApp(title, previewHTML, options.share || {});
    });
    overlay.querySelector('#btn-print-preview-print')?.addEventListener('click', () => {
        const frameWindow = frame.contentWindow;
        if (!frameWindow) return;
        frameWindow.focus();
        frameWindow.print();
    });
}

function getReportDateSlug() {
    return formatLocalISODate();
}

const reportSelections = {};

const LIST_PAGE_SIZE_DEFAULT = 25;

const LIST_PAGE_SIZE_OPTIONS = [25, 50, 100];

const LIST_PREFERENCES_KEY = 'ak_lazer_list_preferences';

const LIST_SCOPE_CONFIG = Object.freeze({
    accounts: { pageKey: 'pageAccounts', render: () => renderCariler() },
    orders: { pageKey: 'pageOrders', render: () => renderOrders() },
    inventory: { pageKey: 'pageInventory', render: () => renderStoklar() },
    scraps: { pageKey: 'pageScraps', render: () => renderFireler() },
    expenses: { pageKey: 'pageExpenses', render: () => renderExpenses() },
    profitability: { pageKey: 'pageProfitability', render: () => renderProfitability() },
    personnel: { pageKey: 'pagePersonnel', render: () => renderPersonnel() },
    audit: { pageKey: 'pageAudit', render: () => renderAuditTrail() },
    cheques: { pageKey: 'pageCheques', render: () => renderCekSenetler() },
    invoices: { pageKey: 'pageInvoices', render: () => renderInvoices() },
    quotes: { pageKey: 'pageQuoteHistory', render: () => renderQuoteHistory() },
    'stock-movements': { pageKey: 'pageStockMovements', render: () => renderStockMovements() },
    'cash-movements': { pageKey: 'pageCashMovements', render: () => renderCashBank() },
    'payment-plans': { pageKey: 'pagePaymentPlans', render: () => renderPaymentPlans() },
    ekstre: { pageKey: 'cariHistoryPage', render: () => renderCariHistory() },
    'stat-detail': { pageKey: 'pageStatDetail', render: () => renderStatModal() }
});

const LIST_SORT_STATE = {};

const LIST_SORT_TABLES = Object.freeze({
    accounts: { tbodyId: 'accounts-tbody', columns: { 'Firma / Cari': 'name', 'İletişim': 'contact', 'Bakiye': 'balance', 'Durum': 'status' } },
    orders: { tbodyId: 'orders-tbody', columns: { 'İş Emri No': 'number', 'Müşteri': 'customer', 'İş Açıklaması': 'description', 'Teslim': 'due', 'Tutar': 'amount', 'Durum': 'status' } },
    inventory: { tbodyId: 'inventory-tbody', columns: { 'Kod': 'code', 'Cinsi / Kalite': 'material', 'Kalınlık (mm)': 'thickness', 'Ebat (EnxBoy)': 'size', 'Miktar (Plaka)': 'quantity', 'Ağırlık (KG)': 'weight', 'Sahibi': 'owner', 'KG Birim Fiyatı (₺)': 'cost', 'Toplam Maliyet (₺)': 'totalCost' } },
    scraps: { tbodyId: 'scraps-tbody', columns: { 'Cinsi': 'material', 'Kalınlık (mm)': 'thickness', 'Ebat (EnxBoy)': 'size', 'Sahibi': 'owner', 'Tarih': 'date' } },
    expenses: { tbodyId: 'expenses-tbody', columns: { 'Tarih': 'date', 'Kategori': 'category', 'Açıklama': 'description', 'Tutar': 'amount' } },
    profitability: { tbodyId: 'profitability-tbody', columns: { 'İş Emri': 'number', 'Tarih': 'date', 'Müşteri / İş': 'customer', 'Net Satış': 'revenue', 'Maliyet': 'cost', 'Kâr': 'profit', 'Kâr Oranı': 'margin', 'Maliyet Durumu': 'status' } },
    personnel: { tbodyId: 'personnel-tbody', columns: { 'Dönem': 'period', 'Personel': 'person', 'Gün / İzin / Eksik': 'attendance', 'Net Maaş': 'salary', 'Durum': 'status', 'Telefon': 'phone', 'Görev': 'role', 'Maaş': 'salary', 'Son Maaş Kaydı': 'period' } },
    audit: { tbodyId: 'audit-tbody', columns: { 'Tarih': 'date', 'İşlem': 'action', 'Kayıt Türü': 'entity', 'Açıklama': 'detail', 'Kullanıcı': 'actor' } },
    cheques: { tbodyId: 'cheques-tbody', columns: { 'Tip': 'type', 'Firma / Belge No': 'company', 'Vade': 'date', 'Banka': 'bank', 'Tutar': 'amount', 'Durum': 'status' } },
    invoices: { tbodyId: 'invoices-tbody', columns: { 'Fatura No': 'number', 'Tarih': 'date', 'Firma': 'company', 'Açıklama': 'description', 'Tutar': 'amount' } }
});

function compareListSortValues(left, right) {
    if (left instanceof Date && Number.isNaN(left.getTime())) left = null;
    if (right instanceof Date && Number.isNaN(right.getTime())) right = null;
    const leftEmpty = left === null || left === undefined || left === '';
    const rightEmpty = right === null || right === undefined || right === '';
    if (leftEmpty || rightEmpty) return leftEmpty === rightEmpty ? 0 : (leftEmpty ? 1 : -1);
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();
    return String(left).localeCompare(String(right), 'tr', { numeric: true, sensitivity: 'base' });
}

const LIST_SORT_ACCESSORS = {};

// Excel and print take the rows in the order seen on the screen.
function sortReportRows(scope, records) {
    return applyListSort(scope, records, LIST_SORT_ACCESSORS[scope]);
}

function applyListSort(scope, records, accessors = {}) {
    LIST_SORT_ACCESSORS[scope] = accessors;
    const state = LIST_SORT_STATE[scope];
    if (!state || typeof accessors[state.key] !== 'function') return [...records];
    const direction = state.direction === 'desc' ? -1 : 1;
    return [...records].sort((left, right) => compareListSortValues(accessors[state.key](left), accessors[state.key](right)) * direction);
}

function enhanceSortableTableHeaders(scope = '') {
    const entries = scope ? [[scope, LIST_SORT_TABLES[scope]]] : Object.entries(LIST_SORT_TABLES);
    entries.forEach(([tableScope, config]) => {
        if (!config) return;
        const tbody = document.getElementById(config.tbodyId);
        const table = tbody?.closest('table');
        if (!table) return;
        table.dataset.sortScope = tableScope;
        table.querySelectorAll('thead th').forEach(th => {
            const label = plainText(th.textContent);
            const key = config.columns[label];
            if (!key) return;
            th.classList.add('sortable-column');
            th.dataset.sortKey = key;
            const state = LIST_SORT_STATE[tableScope];
            th.setAttribute('aria-sort', state?.key === key ? (state.direction === 'desc' ? 'descending' : 'ascending') : 'none');
            let button = th.querySelector('.table-sort-button');
            if (!button) {
                th.textContent = '';
                button = document.createElement('button');
                button.type = 'button';
                button.className = 'table-sort-button';
                button.dataset.sortScope = tableScope;
                button.dataset.sortKey = key;
                button.innerHTML = `<span>${escapeHTML(label)}</span><i class="fa-solid fa-sort" aria-hidden="true"></i>`;
                button.addEventListener('click', () => setListSort(tableScope, key));
                th.appendChild(button);
            }
            const active = state?.key === key;
            button.classList.toggle('active', active);
            const icon = button.querySelector('i');
            if (icon) icon.className = `fa-solid ${active ? (state.direction === 'desc' ? 'fa-sort-down' : 'fa-sort-up') : 'fa-sort'}`;
            button.setAttribute('aria-label', `${label} sütununu ${active && state.direction === 'asc' ? 'azalan' : 'artan'} sırala`);
        });
    });
}

window.setListSort = function(scope, key) {
    const current = LIST_SORT_STATE[scope];
    LIST_SORT_STATE[scope] = current?.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' };
    resetListPage(scope);
    renderListScope(scope);
};

function readListPreferences() {
    try {
        const parsed = JSON.parse(localStorage.getItem(LIST_PREFERENCES_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function getListPageSize(scope) {
    const value = Number(readListPreferences()[scope]);
    return LIST_PAGE_SIZE_OPTIONS.includes(value) ? value : LIST_PAGE_SIZE_DEFAULT;
}

function saveListPageSize(scope, value) {
    const size = Number(value);
    if (!LIST_PAGE_SIZE_OPTIONS.includes(size)) return;
    const preferences = readListPreferences();
    preferences[scope] = size;
    try {
        localStorage.setItem(LIST_PREFERENCES_KEY, JSON.stringify(preferences));
    } catch (_) {
        // Tercih kaydedilemese bile mevcut oturumda liste çalışmaya devam eder.
    }
}

function getListScopeConfig(scope) {
    return LIST_SCOPE_CONFIG[scope] || null;
}

function resetListPage(scope) {
    const config = getListScopeConfig(scope);
    if (config) window[config.pageKey] = 1;
}

function renderListScope(scope) {
    getListScopeConfig(scope)?.render();
    enhanceSortableTableHeaders(scope);
}

window.setListPageSize = function(scope, value) {
    saveListPageSize(scope, value);
    resetListPage(scope);
    document.querySelectorAll(`[data-list-page-size="${scope}"]`).forEach(select => {
        select.value = String(getListPageSize(scope));
    });
    renderListScope(scope);
};

window.changeListPage = function(scope, delta) {
    const config = getListScopeConfig(scope);
    if (!config) return;
    window[config.pageKey] = Math.max(1, (Number(window[config.pageKey]) || 1) + Number(delta || 0));
    config.render();
};

window.handleHighVolumeSearch = function(scope) {
    resetListPage(scope);
    renderListScope(scope);
};

function formatListPagination(page, totalPages, totalRecords, pageSize) {
    const total = Math.max(0, Number(totalRecords) || 0);
    // An empty list already says so itself, and a list that fits on one page needs no page numbers.
    if (!total) return '';
    if (totalPages <= 1) return `${total} kayıt`;
    const current = Math.max(1, Number(page) || 1);
    const start = total ? ((current - 1) * pageSize) + 1 : 0;
    const end = total ? Math.min(current * pageSize, total) : 0;
    return `${start}–${end} / ${total} kayıt · Sayfa ${current}/${Math.max(1, totalPages)}`;
}

function buildListPageSizeControl(scope) {
    const label = document.createElement('label');
    label.className = 'list-page-size-control';
    label.innerHTML = `
        <span>Sayfada</span>
        <select class="list-page-size-select" data-list-page-size="${scope}" aria-label="Sayfada gösterilecek kayıt sayısı">
            ${LIST_PAGE_SIZE_OPTIONS.map(size => `<option value="${size}"${getListPageSize(scope) === size ? ' selected' : ''}>${size}</option>`).join('')}
        </select>
        <span>kayıt</span>
    `;
    label.querySelector('select')?.addEventListener('change', event => setListPageSize(scope, event.target.value));
    return label;
}

function enhancePaginationBar(bar, scope) {
    if (!bar || bar.dataset.volumePaginationEnhanced === 'true') return;
    bar.dataset.volumePaginationEnhanced = 'true';
    bar.classList.add('pagination-bar');
    const info = bar.querySelector('[id$="-page-info"]');
    if (!info) return;
    const summary = document.createElement('div');
    summary.className = 'pagination-summary';
    info.parentNode.insertBefore(summary, info);
    summary.append(info, buildListPageSizeControl(scope));
}

function createListPaginationBar(scope, tbodyId) {
    if (document.getElementById(`${scope}-page-info`)) return;
    const tbody = document.getElementById(tbodyId);
    const shell = tbody?.closest('.table-scroll-shell');
    if (!shell) return;
    const bar = document.createElement('div');
    bar.className = 'flex-between align-center mt-3 pagination-bar';
    bar.innerHTML = `
        <span id="${scope}-page-info"></span>
        <div class="pagination-actions">
            <button type="button" class="btn btn-outline" id="btn-${scope}-prev" aria-label="Önceki sayfa">&laquo; Önceki</button>
            <button type="button" class="btn btn-outline" id="btn-${scope}-next" aria-label="Sonraki sayfa">Sonraki &raquo;</button>
        </div>
    `;
    bar.querySelector(`#btn-${scope}-prev`)?.addEventListener('click', () => changeListPage(scope, -1));
    bar.querySelector(`#btn-${scope}-next`)?.addEventListener('click', () => changeListPage(scope, 1));
    shell.insertAdjacentElement('afterend', bar);
    enhancePaginationBar(bar, scope);
}

function createHighVolumeSearch(scope, tbodyId, placeholder) {
    const inputId = `${scope}-search`;
    if (document.getElementById(inputId)) return;
    const tbody = document.getElementById(tbodyId);
    const shell = tbody?.closest('.table-scroll-shell');
    if (!shell) return;
    const toolbar = document.createElement('div');
    toolbar.className = 'high-volume-list-toolbar';
    toolbar.innerHTML = `
        <div class="search-box high-volume-search-box">
            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" id="${inputId}" class="form-control" placeholder="${placeholder}" autocomplete="off">
        </div>
    `;
    toolbar.querySelector('input')?.addEventListener('input', () => handleHighVolumeSearch(scope));
    shell.insertAdjacentElement('beforebegin', toolbar);
}

function enhanceHighVolumeListControls() {
    const autoPagination = [
        ['inventory', 'inventory-tbody'],
        ['stock-movements', 'stock-movements-tbody'],
        ['cash-movements', 'cash-movements-tbody'],
        ['payment-plans', 'payment-plans-tbody']
    ];
    autoPagination.forEach(([scope, tbodyId]) => createListPaginationBar(scope, tbodyId));

    document.querySelectorAll('[id$="-page-info"]').forEach(info => {
        const scope = info.id.replace(/-page-info$/, '');
        if (getListScopeConfig(scope)) enhancePaginationBar(info.closest('.flex-between') || info.parentElement, scope);
    });

    [
        ['orders', 'orders-tbody', 'İş emri no, müşteri veya açıklama ara...'],
        ['scraps', 'scraps-tbody', 'Malzeme, ölçü veya sahip ara...'],
        ['expenses', 'expenses-tbody', 'Kategori, açıklama veya tarih ara...'],
        ['invoices', 'invoices-tbody', 'Fatura no, firma veya açıklama ara...'],
        ['stock-movements', 'stock-movements-tbody', 'Stok, hareket veya açıklama ara...'],
        ['cash-movements', 'cash-movements-tbody', 'Hesap, açıklama veya tarih ara...'],
        ['payment-plans', 'payment-plans-tbody', 'Cari, plan no veya açıklama ara...']
    ].forEach(args => createHighVolumeSearch(...args));

    const quoteList = document.getElementById('quote-history-list');
    if (quoteList && !document.getElementById('quotes-search')) {
        const toolbar = document.createElement('div');
        toolbar.className = 'high-volume-list-toolbar quote-history-search-toolbar';
        toolbar.innerHTML = `
            <div class="search-box high-volume-search-box">
                <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                <input type="search" id="quotes-search" class="form-control" placeholder="Teklif no, müşteri veya iş ara..." autocomplete="off">
            </div>
        `;
        toolbar.querySelector('input')?.addEventListener('input', () => handleHighVolumeSearch('quotes'));
        quoteList.insertAdjacentElement('beforebegin', toolbar);
        const bar = document.createElement('div');
        bar.className = 'flex-between align-center mt-3 pagination-bar quote-history-pagination';
        bar.innerHTML = `
            <span id="quotes-page-info"></span>
            <div class="pagination-actions">
                <button type="button" class="btn btn-outline" id="btn-quotes-prev">&laquo; Önceki</button>
                <button type="button" class="btn btn-outline" id="btn-quotes-next">Sonraki &raquo;</button>
            </div>
        `;
        bar.querySelector('#btn-quotes-prev')?.addEventListener('click', () => changeListPage('quotes', -1));
        bar.querySelector('#btn-quotes-next')?.addEventListener('click', () => changeListPage('quotes', 1));
        quoteList.insertAdjacentElement('afterend', bar);
        enhancePaginationBar(bar, 'quotes');
    }
}

const reportDateRenderers = {
    orders: () => {
        window.pageOrders = 1;
        renderOrders();
    },
    inventory: () => {
        window.pageInventory = 1;
        renderStoklar();
    },
    scraps: () => {
        window.pageScraps = 1;
        renderFireler();
    },
    expenses: () => {
        window.pageExpenses = 1;
        renderExpenses();
    },
    profitability: () => {
        window.pageProfitability = 1;
        renderProfitability();
    },
    invoices: () => {
        window.pageInvoices = 1;
        renderInvoices();
    },
    quotes: () => {
        window.pageQuoteHistory = 1;
        renderQuoteHistory();
    },
    personnel: () => {
        window.pagePersonnel = 1;
        renderPersonnel();
    },
    audit: () => {
        window.pageAudit = 1;
        renderAuditTrail();
    },
    cheques: () => {
        window.pageCheques = 1;
        renderCekSenetler();
    }
};

function getReportDateRange(type) {
    const startValue = document.getElementById(`report-date-${type}-start`)?.value || '';
    const endValue = document.getElementById(`report-date-${type}-end`)?.value || '';
    return {
        startValue,
        endValue,
        startDate: parseDateInputValue(startValue, false),
        endDate: parseDateInputValue(endValue, true)
    };
}

function getReportDateValue(type, item) {
    if (!item) return '';
    if (type === 'orders' || type === 'profitability') return item.faturaTarihi || item.teslimTarihi || item.tarih || '';
    if (type === 'personnel') return item.tarih || monthToReportDate(item.donem) || '';
    if (type === 'cheques') return item.vadeTarihi || item.tarih || '';
    return item.tarih || item.faturaTarihi || '';
}

function filterByReportDate(type, rows) {
    const range = getReportDateRange(type);
    return rows.filter(row => isDateInRange(getReportDateValue(type, row), range));
}

function isInvalidDateRange(range) {
    return !!(range?.startDate && range?.endDate && range.startDate > range.endDate);
}

function getReportDateRangeLabel(type) {
    const range = getReportDateRange(type);
    return (!range.startValue && !range.endValue) ? 'Tüm tarihler' : formatDateRangeLabel(range);
}

function validateReportDateRange(type) {
    const range = getReportDateRange(type);
    if (isInvalidDateRange(range)) {
        alert('Başlangıç tarihi bitiş tarihinden büyük olamaz.');
        return false;
    }
    return true;
}

window.updateReportDateRangeUI = function(type, activePreset = '') {
    const range = getReportDateRange(type);
    const labelEl = document.getElementById(`report-date-${type}-label`);
    if (labelEl) {
        labelEl.textContent = isInvalidDateRange(range)
            ? 'Tarih aralığı hatalı.'
            : ((!range.startValue && !range.endValue)
                ? 'Tüm tarihler listelenir.'
                : `Liste aralığı: ${formatDateRangeLabel(range)}`);
    }

    document.querySelectorAll(`[data-report-date-panel="${type}"] .account-date-preset`).forEach(btn => {
        btn.classList.toggle('active', !!activePreset && btn.dataset.preset === activePreset);
    });
    refreshDateInputDisplay();
    document.querySelectorAll(`[data-report-date-panel="${type}"]`).forEach(updateFilterPanelIndicator);
};

window.applyReportDateFilter = function(type) {
    updateReportDateRangeUI(type);
    reportDateRenderers[type]?.();
};

window.clearReportDateRange = function(type) {
    const startEl = document.getElementById(`report-date-${type}-start`);
    const endEl = document.getElementById(`report-date-${type}-end`);
    if (startEl) startEl.value = '';
    if (endEl) endEl.value = '';
    updateReportDateRangeUI(type, 'all');
    reportDateRenderers[type]?.();
};

function getDatePresetRange(preset, referenceDate = new Date()) {
    const now = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    let start = null;
    let end = null;

    if (preset === 'thisWeek') {
        const mondayOffset = now.getDay() === 0 ? -6 : 1 - now.getDay();
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset);
        end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    } else if (preset === 'thisMonth') {
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    } else if (preset === 'lastMonth') {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 0);
    } else if (preset === 'thisYear') {
        start = new Date(now.getFullYear(), 0, 1);
        end = new Date(now.getFullYear(), 11, 31);
    }

    return { start, end };
}

window.setReportDatePreset = function(type, preset) {
    if (preset === 'all') {
        clearReportDateRange(type);
        return;
    }

    const { start, end } = getDatePresetRange(preset);

    const startEl = document.getElementById(`report-date-${type}-start`);
    const endEl = document.getElementById(`report-date-${type}-end`);
    if (startEl) startEl.value = toDateInputValue(start);
    if (endEl) endEl.value = toDateInputValue(end);
    updateReportDateRangeUI(type, preset);
    reportDateRenderers[type]?.();
};

function getReportSelection(type) {
    if (!reportSelections[type]) reportSelections[type] = new Set();
    return reportSelections[type];
}

function reportRowValues(row) {
    return Array.isArray(row) ? row : row.values;
}

function getReportRows(report, selectedOnly = false) {
    if (!selectedOnly) return report.rows;
    const selected = getReportSelection(report.type);
    return report.rows.filter(row => selected.has(String(row.id)));
}

function renderSelectionCell(type, id) {
    const checked = getReportSelection(type).has(String(id)) ? 'checked' : '';
    return `<td class="selection-cell" onclick="event.stopPropagation();"><input type="checkbox" class="report-row-check" data-select-row="${type}" value="${id}" onchange="toggleReportSelection('${type}', '${id}', this.checked)" ${checked}></td>`;
}

// One ticked row opens its own document; the button says which one before it is pressed.
const SINGLE_PRINT_LABELS = Object.freeze({ accounts: 'Ekstre Gönder / Yazdır', orders: 'İş Emrini Yazdır', invoices: 'Faturayı Yazdır' });

function updateListPrintButton(type) {
    const button = document.getElementById(`${type}-print-button`);
    if (!button) return;
    // Ticked rows that are filtered out do not count, exactly as in printList.
    const rows = getReportSelection(type).size ? getReportRows(getListReport(type), true) : [], count = rows.length;
    button.querySelector('span').textContent = count === 0 ? 'Listeyi Yazdır' : count === 1 ? (type === 'orders' && getQuotedRowId(rows[0].id) ? 'Teklifi Yazdır' : SINGLE_PRINT_LABELS[type]) || 'Seçileni Yazdır' : 'Seçilenleri Yazdır';
    button.classList.toggle('btn-primary', count > 0);
    button.classList.toggle('btn-outline', count === 0);
}

function updateReportSelectionUI(type) {
    const selected = getReportSelection(type);
    const visibleChecks = [...document.querySelectorAll(`input[data-select-row="${type}"]`)];
    const allCheck = document.querySelector(`input[data-select-all="${type}"]`);
    const countEl = document.getElementById(`${type}-selection-count`);

    if (allCheck) {
        const checkedCount = visibleChecks.filter(cb => cb.checked).length;
        allCheck.checked = visibleChecks.length > 0 && checkedCount === visibleChecks.length;
        allCheck.indeterminate = checkedCount > 0 && checkedCount < visibleChecks.length;
    }

    if (countEl) {
        countEl.textContent = selected.size ? `${selected.size} seçili` : 'Seçim yok';
        countEl.classList.toggle('is-empty', selected.size === 0);
    }
    updateListPrintButton(type);
}

window.toggleReportSelection = function(type, id, checked) {
    const selected = getReportSelection(type);
    if (checked) selected.add(String(id));
    else selected.delete(String(id));
    updateReportSelectionUI(type);
};

window.toggleVisibleReportSelection = function(type, checked) {
    const selected = getReportSelection(type);
    document.querySelectorAll(`input[data-select-row="${type}"]`).forEach(cb => {
        cb.checked = checked;
        if (checked) selected.add(String(cb.value));
        else selected.delete(String(cb.value));
    });
    updateReportSelectionUI(type);
};

window.clearReportSelection = function(type) {
    getReportSelection(type).clear();
    document.querySelectorAll(`input[data-select-row="${type}"]`).forEach(cb => cb.checked = false);
    updateReportSelectionUI(type);
};

function getListReport(type) {
    const reports = {
        accounts: () => ({
            type: 'accounts',
            title: 'Cari Hesaplar',
            headers: ['Cari Kodu', 'Firma Adı', 'Telefon', 'Bakiye', 'Durum'],
            rows: getFilteredCarilerForReport().map(c => ({
                id: String(c.id),
                values: [
                    c.kodu || '-',
                    c.adi || '-',
                    c.tel || c.telefon || '-',
                    formatCurrency(c.bakiye || 0),
                    c.isPasif ? 'Pasif' : getCariBalanceStatusLabel(c.bakiye)
                ]
            }))
        }),
        inventory: () => ({
            type: 'inventory',
            title: 'Stok Malzeme Listesi',
            dateRangeLabel: getReportDateRangeLabel('inventory'),
            headers: ['Kod', 'Tarih', 'Cinsi / Kalite', 'Kalınlık (mm)', 'Ebat', 'Miktar', 'Kritik Seviye', 'Ağırlık (KG)', 'Sahibi', 'KG Birim Fiyatı (₺)', 'Toplam Maliyet (₺)'],
            rows: getFilteredStoklarForReport().map(s => ({
                id: String(s.id),
                values: [
                    getStockDisplayCode(s),
                    s.tarih || '-',
                    s.cinsi || '-',
                    s.mm || '-',
                    s.ebat || '-',
                    s.miktar || 0,
                    s.kritikSeviye || 0,
                    s.kg || 0,
                    s.sahibi || 'Biz',
                    s.sahibiTipi === 'musteri' ? '-' : formatCurrency(s.maliyet || 0),
                    s.sahibiTipi === 'musteri' ? '-' : formatCurrency(getStockTotalCost(s))
                ]
            }))
        }),
        scraps: () => ({
            type: 'scraps',
            title: 'Fireler ve Artık Parçalar',
            dateRangeLabel: getReportDateRangeLabel('scraps'),
            headers: ['Tür', 'Cinsi', 'Kalınlık (mm)', 'Ebat', 'Miktar', 'Ağırlık', 'Sahibi', 'İş Emri', 'Tarih'],
            rows: sortReportRows('scraps', [...getFilteredFirelerForReport()].reverse()).map(f => ({
                id: String(f.id),
                values: [
                    f.tur === 'kullanilabilir' ? 'Kullanılabilir Parça' : (f.tur === 'hurda' ? 'Hurda' : 'Fire'),
                    f.cinsi || '-',
                    f.mm || '-',
                    `${f.en || '-'}x${f.boy || '-'}`,
                    f.miktar || 0,
                    f.kg || 0,
                    f.sahibi || 'Biz',
                    f.isEmriNo || '-',
                    f.tarih || '-'
                ]
            }))
        }),
        expenses: () => ({
            type: 'expenses',
            title: 'Gider Kayıtları',
            dateRangeLabel: getReportDateRangeLabel('expenses'),
            headers: ['Tarih', 'Kategori', 'Belge No', 'Cari', 'Açıklama', "KDV'siz Tutar", 'KDV', 'Toplam'],
            rows: sortReportRows('expenses', [...getFilteredExpensesForReport()].reverse()).map(g => ({
                id: String(g.id),
                values: [
                    g.tarih || '-',
                    g.kategori || '-',
                    g.belgeNo || '-',
                    g.cariAdi || '-',
                    g.aciklama || '-',
                    formatCurrency(g.matrah ?? g.tutar ?? 0),
                    formatCurrency(g.kdvTutari || 0),
                    formatCurrency(g.tutar || 0)
                ]
            }))
        }),
        invoices: () => {
            const filtered = getFilteredInvoicesForReport().filter(f => f.tur === invoiceTabFilter);
            return {
                type: 'invoices',
                title: invoiceTabFilter === 'kesilen' ? 'Kesilen Faturalar' : 'Alınan Faturalar',
                dateRangeLabel: getReportDateRangeLabel('invoices'),
                headers: ['Fatura No', 'Tarih', 'Vade', 'Firma', "KDV'siz Tutar", 'KDV', 'Genel Toplam', 'Ödeme Durumu', 'Ek'],
                rows: sortReportRows('invoices', [...filtered].reverse()).map(f => ({
                    id: String(f.id),
                    values: [
                        f.faturaNo || '-',
                        f.faturaTarihi || f.tarih || '-',
                        f.vadeTarihi || '-',
                        f.firma || '-',
                        formatCurrency(getInvoiceDocumentLine(f).subTotal),
                        `%${getInvoiceDocumentLine(f).taxRate} / ${formatCurrency(getInvoiceDocumentLine(f).tax)}`,
                        `${f.tur === 'kesilen' ? '+' : '-'}${formatCurrency(f.tutar || 0)}`,
                        getInvoicePaymentLabel(f),
                        f.ek ? (f.ek.name || 'Var') : '-'
                    ]
                }))
            };
        },
        orders: () => ({
            type: 'orders',
            title: 'İş Emirleri',
            dateRangeLabel: getReportDateRangeLabel('orders'),
            headers: ['İş Emri No', 'Tarih', 'Müşteri', 'İş Açıklaması', 'Teslim Tarihi', 'Tutar', 'Durum'],
            rows: sortReportRows('orders', [...getFilteredOrdersForReport()].reverse()).map(o => ({
                id: String(o.id),
                values: [
                    o.orderNo || '-',
                    o.tarih || '-',
                    o.customerName || '-',
                    o.islemTipi === 'hammadde' ? `${o.kgAmount || 0} KG Satış` : (o.description || '-'),
                    [getOrderDue(o).date, getOrderDue(o).label].filter(Boolean).join(' · ') || '-',
                    formatCurrency(o.total || 0),
                    getOrderStatusLabel(o.durum)
                ]
            }))
        }),
        profitability: () => ({
            type: 'profitability',
            title: 'Şirket İçi İş Emri Kârlılık Raporu',
            dateRangeLabel: getReportDateRangeLabel('profitability'),
            headers: ['İş Emri', 'Tarih', 'Müşteri', 'İş Açıklaması', 'Net Satış', 'Toplam Maliyet', 'Kâr', 'Kâr Oranı', 'Maliyet Durumu'],
            rows: sortReportRows('profitability', [...getFilteredProfitabilityOrders()].reverse()).map(order => {
                const result = getOrderProfitability(order);
                return {
                    id: String(order.id),
                    values: [
                        order.orderNo || '-',
                        getReportDateValue('profitability', order) || '-',
                        order.customerName || '-',
                        order.islemTipi === 'hammadde' ? `${order.kgAmount || 0} KG hammadde satışı` : (order.description || '-'),
                        formatCurrency(result.profitNetRevenue),
                        formatCurrency(result.costTotal),
                        formatCurrency(result.grossProfit),
                        `%${result.profitMargin.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                        getProfitabilityStatus(order)
                    ]
                };
            })
        }),
        personnel: () => {
            const rows = getPersonnelReportRows();
            return {
                type: 'personnel',
                title: personnelTabFilter === 'payroll' ? 'Personel Maaş ve Çalışma Günleri' : 'Personel Listesi',
                dateRangeLabel: getReportDateRangeLabel('personnel'),
                headers: personnelTabFilter === 'payroll'
                    ? ['Dönem', 'Personel', 'Geldiği Gün', 'İzin', 'Eksik', 'Net Maaş', 'Durum']
                    : ['Personel', 'Telefon', 'Görev', 'Maaş Tipi', 'Maaş', 'Durum'],
                rows
            };
        },
        audit: () => ({
            type: 'audit',
            title: 'Yapılan İşlemler',
            dateRangeLabel: getReportDateRangeLabel('audit'),
            headers: ['Tarih', 'İşlem', 'Kayıt Türü', 'Açıklama', 'Kullanıcı'],
            rows: getSortedAuditRecords().map(record => ({
                id: String(record.id),
                values: [
                    record.tarih || '-',
                    record.action || 'İşlem',
                    record.entityType || 'Genel',
                    record.detail || '-',
                    record.actor || 'Yerel Kullanıcı'
                ]
            }))
        }),
        cheques: () => ({
            type: 'cheques',
            title: 'Çek / Senet Takibi',
            dateRangeLabel: getReportDateRangeLabel('cheques'),
            headers: ['Vade', 'Tip', 'Firma', 'Belge No', 'Seri', 'Çeki Yazan', 'Yazıldığı Kişi', 'Banka', 'Tutar', 'Durum', 'Ciro', 'Teslim', 'Ek'],
            rows: sortReportRows('cheques', [...getFilteredCekSenetlerForReport()].reverse()).map(record => ({
                id: String(record.id),
                values: [
                    record.vadeTarihi || '-',
                    getCekSenetTypeLabel(record.tip),
                    record.firma || '-',
                    record.belgeNo || '-',
                    record.seriNo || '-',
                    record.kesideci || '-',
                    record.lehtar || '-',
                    record.banka || '-',
                    formatCurrency(record.tutar || 0),
                    getCekSenetStatusLabel(record.durum),
                    record.ciroDurumu === 'ciro_edildi' ? 'Ciro Edildi' : (record.ciroDurumu === 'ciro_alindi' ? 'Ciro ile Alındı' : 'Ciro Yok'),
                    record.teslimAlan || '-',
                    record.ek ? (record.ek.name || 'Var') : '-'
                ]
            }))
        })
    };

    return reports[type] ? reports[type]() : null;
}

function exportReportToExcel(type, selectedOnly = false) {
    const report = getListReport(type);
    if (!report) return alert('Dışa aktarılacak liste bulunamadı.');
    if (type !== 'accounts' && !validateReportDateRange(type)) return;
    const rows = getReportRows(report, selectedOnly);
    if (!rows.length) {
        return alert(selectedOnly ? 'Excel için önce listedeki kayıtları seçin.' : 'Bu listede dışa aktarılacak kayıt yok.');
    }

    const tableHead = report.headers.map(h => `<th>${escapeHTML(h)}</th>`).join('');
    const tableBody = rows.map(row => `
        <tr>${reportRowValues(row).map(getExcelCellHTML).join('')}</tr>
    `).join('');
    const firmaAdi = getCompanyName();
    const exportDate = formatTRDate();
    const html = `
        <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
        <head>
            <meta charset="UTF-8">
            <style>
                .title { font-size: 18pt; font-weight: 700; color: #111827; }
                .meta { color: #4b5563; font-size: 10pt; }
                th { background: #e5e7eb; font-weight: 700; border: 1px solid #9ca3af; }
                td { border: 1px solid #d1d5db; }
                th, td { padding: 8px; mso-number-format: "\\@"; }
                td.money { mso-number-format: "\\#\\,\\#\\#0\\.00"; text-align: right; }
                td.number { mso-number-format: General; text-align: right; }
            </style>
        </head>
        <body>
            <table>
                <tr><td class="title" colspan="${report.headers.length}">${escapeHTML(report.title)}</td></tr>
                <tr><td class="meta" colspan="${report.headers.length}">Firma: ${escapeHTML(firmaAdi)}</td></tr>
                <tr><td class="meta" colspan="${report.headers.length}">Tarih: ${escapeHTML(exportDate)} | Kayıt Sayısı: ${rows.length}</td></tr>
                ${report.dateRangeLabel ? `<tr><td class="meta" colspan="${report.headers.length}">Tarih Aralığı: ${escapeHTML(report.dateRangeLabel)}</td></tr>` : ''}
                <tr><td colspan="${report.headers.length}"></td></tr>
            </table>
            <table>
                <thead><tr>${tableHead}</tr></thead>
                <tbody>${tableBody}</tbody>
            </table>
        </body>
        </html>
    `;
    const suffix = selectedOnly ? 'secilen' : 'tum';
    const fileName = `${report.title.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}-${suffix}-${getReportDateSlug()}.xls`;
    downloadTextFile(fileName, `\uFEFF${html}`, 'application/vnd.ms-excel;charset=utf-8;');
}

// Amounts keep their Turkish display text but carry the numeric value so Excel can total them.
function parseExportMoney(value) {
    const match = String(value ?? '').trim().match(/^([+-])?₺(-)?(\d{1,3}(?:\.\d{3})*),(\d{2})$/);
    if (!match) return null;
    const amount = Number(`${match[3].replace(/\./g, '')}.${match[4]}`);
    return (match[1] === '-') !== (match[2] === '-') ? -amount : amount;
}

function getExcelCellHTML(cell) {
    if (typeof cell === 'number' && Number.isFinite(cell)) return `<td class="number" x:num="${cell}">${escapeHTML(cell)}</td>`;
    const money = parseExportMoney(cell);
    if (money !== null) return `<td class="money" x:num="${money}">${escapeHTML(cell)}</td>`;
    return `<td>${escapeHTML(cell)}</td>`;
}

window.exportListToCSV = function(type) {
    exportReportToExcel(type, false);
};

window.exportSelectedListToExcel = function(type) {
    exportReportToExcel(type, true);
};

function formatDateRangeLabel(range) {
    if (!range?.startValue && !range?.endValue) return 'Tüm tarihler';
    const startLabel = range.startValue ? formatTRDate(parseTRDate(range.startValue.split('-').reverse().join('.'))) : 'Başlangıç yok';
    const endLabel = range.endValue ? formatTRDate(parseTRDate(range.endValue.split('-').reverse().join('.'))) : 'Bitiş yok';
    return `${startLabel} - ${endLabel}`;
}

function updateFilterPanelIndicator(panel) {
    if (!panel) return;
    const dateInputs = [...panel.querySelectorAll('input[type="date"]')];
    const hasActiveFilter = dateInputs.some(input => !!input.value);
    const toggle = getFilterPanelToggle(panel);
    const status = toggle?.querySelector('.filter-panel-toggle-status');
    panel.classList.toggle('has-active-filter', hasActiveFilter);
    toggle?.classList.toggle('has-active-filter', hasActiveFilter);
    if (status) status.textContent = !hasActiveFilter ? 'Tümü' : (plainText(panel.querySelector('.account-date-preset.active')?.textContent) || 'Seçili');
}

// The button may sit beside the list search, away from the panel it opens.
function getFilterPanelToggle(panel) {
    return document.querySelector(`.filter-panel-toggle[aria-controls="${panel.id}"]`);
}

function setFilterPanelExpanded(panel, expanded) {
    if (!panel) return;
    const toggle = getFilterPanelToggle(panel);
    panel.classList.toggle('is-collapsed', !expanded);
    if (toggle) {
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
}

window.toggleFilterPanel = function(button) {
    const panel = document.getElementById(button?.getAttribute('aria-controls') || '');
    if (!panel) return;
    setFilterPanelExpanded(panel, panel.classList.contains('is-collapsed'));
};

const DATE_PANEL_SEARCH = Object.freeze({ orders: 'orders-search', inventory: 'stok-search', scraps: 'scraps-search', expenses: 'expenses-search', invoices: 'invoices-search', quotes: 'quotes-search', profitability: 'profitability-search', personnel: 'personnel-search', cheques: 'ceksenet-search', audit: 'audit-search', accounts: 'cari-search' });

function enhanceFilterPanels() {
    document.querySelectorAll('.report-date-panel, .account-date-panel-main').forEach(panel => {
        if (panel.dataset.filterEnhanced === 'true') return;
        panel.dataset.filterEnhanced = 'true';
        panel.classList.add('filter-panel');

        const type = panel.dataset.reportDatePanel || 'accounts';
        panel.id = panel.id || `date-panel-${type}`;
        const copy = panel.querySelector('.account-statement-copy');
        if (copy) {
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'filter-panel-toggle';
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('onclick', 'toggleFilterPanel(this)');
            toggle.innerHTML = `<i class="fa-solid fa-sliders" aria-hidden="true"></i><span class="filter-panel-toggle-label">${type === 'accounts' ? 'Ekstre tarihi' : 'Tarih'}</span><span class="filter-panel-toggle-status">Tümü</span><i class="fa-solid fa-chevron-down filter-panel-chevron" aria-hidden="true"></i>`;
            toggle.setAttribute('aria-controls', panel.id);
            const search = document.getElementById(DATE_PANEL_SEARCH[type])?.closest('.search-box');
            const row = search?.closest('.high-volume-list-toolbar, .workspace-list-row, .cheque-workspace-row, .profitability-filter-bar, .flex-between') || search?.parentElement;
            if (search) {
                search.insertAdjacentElement('afterend', toggle);
                panel.classList.add('is-detached');
                if (!row.contains(panel)) row.insertAdjacentElement('afterend', panel);
            } else copy.appendChild(toggle);
        }

        panel.addEventListener('change', () => updateFilterPanelIndicator(panel));
        updateFilterPanelIndicator(panel);
        setFilterPanelExpanded(panel, false);
    });
}

function enhanceTableHeaderScopes(root = document) {
    root.querySelectorAll('table.data-table thead th').forEach(th => {
        th.setAttribute('scope', 'col');
        th.classList.toggle('numeric-column', /tutar|bakiye|fiyat|maliyet|kâr|marj|miktar|maaş|ücret|ağırlık/i.test(th.textContent));
    });
}

window.printList = function(type, selectedOnly = false) {
    const report = getListReport(type);
    if (!report) return alert('Yazdırılacak liste bulunamadı.');
    if (type !== 'accounts' && !validateReportDateRange(type)) return;
    // Rows ticked earlier may be deleted or filtered out by now; then the whole list is meant.
    const effectiveSelectedOnly = selectedOnly || getReportRows(report, true).length > 0;
    const rows = getReportRows(report, effectiveSelectedOnly);
    if (!rows.length) return alert(effectiveSelectedOnly ? 'Yazdırmak için önce listedeki kayıtları seçin.' : 'Bu listede yazdırılacak kayıt yok.');

    if (type === 'accounts' && effectiveSelectedOnly && rows.length === 1) {
        printAccountStatement(rows[0].id);
        return;
    }

    if (type === 'orders' && effectiveSelectedOnly && rows.length === 1) {
        const quoteId = getQuotedRowId(rows[0].id);
        if (quoteId) printQuoteById(quoteId);
        else printOrderStatement(rows[0].id);
        return;
    }

    if (type === 'invoices' && effectiveSelectedOnly && rows.length === 1) {
        window.printInvoiceDocument(rows[0].id);
        return;
    }

    if (type === 'personnel' && effectiveSelectedOnly && rows.length === 1 && rows[0].kind === 'payroll') {
        printPayrollStatement(rows[0].id);
        return;
    }

    const isProfitabilityReport = type === 'profitability';
    const profitabilityResults = new Map();
    if (isProfitabilityReport) {
        rows.forEach(row => {
            const order = getDBArray('isEmirleri').find(item => String(item.id) === String(row.id));
            if (order) profitabilityResults.set(String(row.id), getOrderProfitability(order));
        });
    }

    const numericColumns = new Set(report.headers.flatMap((header, index) =>
        /tutar|bakiye|fiyat|maliyet|kâr|marj|miktar|maaş|ücret|ağırlık|matrah|kdv|toplam|net satış/i.test(header) && !/durumu/i.test(header) ? [index] : []));
    const tableHead = report.headers.map((h, index) => `<th scope="col"${numericColumns.has(index) ? ' class="text-right"' : ''}>${escapeHTML(h)}</th>`).join('');
    const tableBody = rows.map(row => {
        const result = profitabilityResults.get(String(row.id));
        const values = reportRowValues(row);
        const cells = values.map((cell, index) => {
            const classes = [];
            if (numericColumns.has(index)) classes.push('number-cell');
            if (result && (index === 6 || index === 7)) {
                classes.push(result.grossProfit < 0 ? 'print-profit-negative' : 'print-profit-positive');
            }
            return `<td${classes.length ? ` class="${classes.join(' ')}"` : ''}>${escapeHTML(cell)}</td>`;
        }).join('');
        return `<tr>${cells}</tr>`;
    }).join('');

    let profitabilitySummaryHTML = '';
    if (isProfitabilityReport) {
        const summary = [...profitabilityResults.values()].reduce((totals, result) => {
            totals.revenue += result.profitNetRevenue;
            totals.cost += result.costTotal;
            totals.profit += result.grossProfit;
            return totals;
        }, { revenue: 0, cost: 0, profit: 0 });
        summary.revenue = roundMoney(summary.revenue);
        summary.cost = roundMoney(summary.cost);
        summary.profit = roundMoney(summary.profit);
        summary.margin = summary.revenue > 0 ? roundMoney((summary.profit / summary.revenue) * 100) : 0;
        const incompleteCount = rows.filter(row => {
            const order = getDBArray('isEmirleri').find(item => String(item.id) === String(row.id));
            return order && getProfitabilityStatus(order) !== 'Kesin';
        }).length;
        profitabilitySummaryHTML = `
            <section class="print-summary-grid" aria-label="Kârlılık özeti">
                <div class="print-summary-card"><span>Net Satış</span><strong>${escapeHTML(formatCurrency(summary.revenue))}</strong></div>
                <div class="print-summary-card"><span>Toplam Maliyet</span><strong>${escapeHTML(formatCurrency(summary.cost))}</strong></div>
                <div class="print-summary-card ${summary.profit < 0 ? 'is-negative' : ''}"><span>Kâr</span><strong>${escapeHTML(formatCurrency(summary.profit))}</strong></div>
                <div class="print-summary-card ${summary.margin < 0 ? 'is-negative' : ''}"><span>Ortalama Kâr Oranı</span><strong>${escapeHTML(formatProfitPercent(summary.margin))}</strong></div>
            </section>
            ${incompleteCount ? `<div class="print-summary-note">Not: ${incompleteCount} iş emrinin maliyeti henüz onaylanmadı.</div>` : ''}
        `;
    }

    const scopeLabel = effectiveSelectedOnly ? 'Seçilen kayıtlar' : 'Mevcut liste';
    const contentHTML = `
        ${getPrintBrandHTML(report.title, getPrintMetaHTML([
            ['Düzenleme', formatTRDate()],
            ['Kapsam', scopeLabel],
            ...(report.dateRangeLabel ? [['Aralık', report.dateRangeLabel]] : [])
        ]))}
        ${profitabilitySummaryHTML}
        <div class="section-heading report-section-heading">
            <h2>Rapor Detayı</h2>
            <span>${rows.length} kayıt</span>
        </div>
        <table class="report-list-table report-list-${escapeHTML(type)}">
            <thead><tr>${tableHead}</tr></thead>
            <tbody>${tableBody}</tbody>
        </table>
    `;

    const landscapeReports = new Set(['inventory', 'profitability', 'cheques', 'expenses', 'invoices', 'scraps']);
    const orientation = landscapeReports.has(type) ? 'landscape' : 'portrait';
    const reportStyles = `
        .report-section-heading { margin-top: ${isProfitabilityReport ? '18px' : '0'}; }
        .report-list-table { table-layout: auto; }
        .report-list-table th { white-space: normal; }
        .report-list-inventory th:nth-child(1),
        .report-list-inventory th:nth-child(2),
        .report-list-inventory th:nth-child(4),
        .report-list-inventory th:nth-child(6),
        .report-list-inventory th:nth-child(7),
        .report-list-inventory th:nth-child(8),
        .report-list-inventory th:nth-child(10),
        .report-list-inventory td:nth-child(1),
        .report-list-inventory td:nth-child(2),
        .report-list-inventory td:nth-child(4),
        .report-list-inventory td:nth-child(6),
        .report-list-inventory td:nth-child(7),
        .report-list-inventory td:nth-child(8),
        .report-list-inventory td:nth-child(10),
        .report-list-profitability th:nth-child(n+5):nth-child(-n+8),
        .report-list-profitability td:nth-child(n+5):nth-child(-n+8),
        .report-list-cheques th:nth-child(1),
        .report-list-cheques th:nth-child(6),
        .report-list-cheques td:nth-child(1),
        .report-list-cheques td:nth-child(6) { white-space: nowrap; }
        .report-list-profitability th:nth-child(4) { width: 18%; }
        .report-list-profitability th:nth-child(3) { width: 13%; }
    `;
    openPrintPreview(report.title, contentHTML, reportStyles, { orientation });
};
