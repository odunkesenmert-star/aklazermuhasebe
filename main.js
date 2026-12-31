const { app, BrowserWindow, Menu, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { createHash, randomUUID } = require('crypto');
const { createBackupMonitor } = require('./backup-status');
let mainWindow = null;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
let backupMonitor;
function getBackupMonitor() {
    if (!backupMonitor) backupMonitor = createBackupMonitor({
        statusPath: path.join(app.getPath('userData'), 'backup-status.json'),
        listBackups: () => getBackupFiles(path.join(app.getPath('documents'), 'AkLazerYedek')),
        validate: validateDatabasePayload
    });
    return backupMonitor;
}
const { pathToFileURL } = require('url');

const MAX_DATABASE_BYTES = 50 * 1024 * 1024;
const MAX_PDF_HTML_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const MAX_UPDATE_MANIFEST_BYTES = 64 * 1024;
// There is no company website: versions are read from the program's own GitHub repository.
const UPDATE_REPOSITORY = 'odunkesenmert-star/aklazermuhasebe';
const UPDATE_MANIFEST_URL = `https://raw.githubusercontent.com/${UPDATE_REPOSITORY}/main/release/erp-version.json`;
const UPDATE_PAGE_URL = `https://github.com/${UPDATE_REPOSITORY}/releases`;
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
    '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.heic'
]);

function getAppDocumentURL() {
    return pathToFileURL(path.join(__dirname, 'index.html')).href;
}

function parseVersionParts(value) {
    const match = String(value || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
    return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
    const leftParts = parseVersionParts(left);
    const rightParts = parseVersionParts(right);
    if (!leftParts || !rightParts) return 0;
    for (let index = 0; index < 3; index += 1) {
        if (leftParts[index] !== rightParts[index]) return leftParts[index] > rightParts[index] ? 1 : -1;
    }
    return 0;
}

function isAllowedUpdateURL(value) {
    try {
        const candidate = new URL(String(value || ''));
        // Anyone can have a page on github.com, so the path must be this repository's releases.
        const page = `${candidate.origin}${candidate.pathname}`;
        return page === UPDATE_PAGE_URL || page.startsWith(`${UPDATE_PAGE_URL}/`);
    } catch (_) {
        return false;
    }
}

function getUpdateDownloadURL(manifest = {}) {
    const candidate = manifest.downloadPage || '';
    return isAllowedUpdateURL(candidate) ? candidate : '';
}

async function fetchUpdateManifest() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
        const response = await net.fetch(UPDATE_MANIFEST_URL, {
            signal: controller.signal,
            headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }
        });
        if (!response.ok) throw new Error(`Sürüm sunucusu ${response.status} yanıtı verdi.`);
        const text = await response.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_UPDATE_MANIFEST_BYTES) {
            throw new Error('Sürüm bilgisi izin verilen boyutu aşıyor.');
        }
        const manifest = JSON.parse(text);
        if (!parseVersionParts(manifest?.version)) throw new Error('Sürüm bilgisi geçersiz.');
        return manifest;
    } finally {
        clearTimeout(timeout);
    }
}

function isTrustedAppURL(value) {
    try {
        const candidate = new URL(String(value || ''));
        const trusted = new URL(getAppDocumentURL());
        return candidate.protocol === 'file:' && candidate.pathname === trusted.pathname;
    } catch (_) {
        return false;
    }
}

function assertTrustedSender(event) {
    const senderFrame = event?.senderFrame;
    const mainFrame = event?.sender?.mainFrame;
    if (senderFrame && mainFrame && (
        senderFrame.processId !== mainFrame.processId || senderFrame.routingId !== mainFrame.routingId
    )) {
        throw new Error('Alt çerçevelerden gelen masaüstü istekleri reddedildi.');
    }
    const senderURL = senderFrame?.url || event?.sender?.getURL?.() || '';
    if (!isTrustedAppURL(senderURL)) {
        throw new Error('Güvenilmeyen bir sayfadan gelen masaüstü isteği reddedildi.');
    }
}

function validateDatabasePayload(data) {
    if (typeof data !== 'string' || !data.trim()) {
        throw new Error('Veritabanı içeriği boş veya geçersiz.');
    }
    if (Buffer.byteLength(data, 'utf8') > MAX_DATABASE_BYTES) {
        throw new Error('Veritabanı dosyası izin verilen 50 MB sınırını aşıyor.');
    }
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Veritabanı içeriği geçerli bir JSON objesi değil.');
    }
    return data;
}

function resolveSafeAttachmentPath(filePath) {
    const requestedPath = String(filePath || '');
    if (!requestedPath || !path.isAbsolute(requestedPath)) {
        throw new Error('Belge yolu geçersiz.');
    }
    if (!fs.existsSync(requestedPath)) throw new Error('Belge dosyası bulunamadı.');
    const resolvedPath = fs.realpathSync(requestedPath);
    const extension = path.extname(resolvedPath).toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(extension)) {
        throw new Error('Yalnızca PDF ve görsel belge eklerine izin verilir.');
    }
    const stats = fs.statSync(resolvedPath);
    if (!stats.isFile()) throw new Error('Seçilen belge geçerli bir dosya değil.');
    if (stats.size > MAX_ATTACHMENT_BYTES) throw new Error('Belge eki 50 MB sınırını aşıyor.');
    return resolvedPath;
}

function getDBFilePath() {
    return path.join(app.getPath('userData'), 'ak-lazer-db.json');
}

function writeTextFileAtomic(filePath, data) {
    const tempPath = `${filePath}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
        // Flushed before the swap, so a power cut cannot leave an empty file under the real name.
        fs.writeFileSync(tempPath, data, { encoding: 'utf-8', flush: true });
        fs.renameSync(tempPath, filePath);
    } catch (error) {
        try { fs.rmSync(tempPath, { force: true }); } catch (_) {}
        throw error;
    }
}

function getBackupFiles(rootPath) {
    if (!fs.existsSync(rootPath)) return [];
    return fs.readdirSync(rootPath, { withFileTypes: true }).flatMap(entry => {
        const entryPath = path.join(rootPath, entry.name);
        if (entry.isDirectory()) return getBackupFiles(entryPath);
        return entry.isFile() && /^yedek-.*\.json$/i.test(entry.name) ? [entryPath] : [];
    });
}

function writeRotatingBackup(data, kind = 'auto') {
    const date = new Date();
    const year = String(date.getFullYear());
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const backupRoot = path.join(app.getPath('documents'), 'AkLazerYedek');
    const safety = kind === 'safety';
    const backupDir = safety ? path.join(backupRoot, 'Guvenlik', year, month) : path.join(backupRoot, year, month);
    const timestamp = date.toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(backupDir, `yedek-${safety ? 'guvenlik-' : ''}${timestamp}-${randomUUID()}.json`);

    writeTextFileAtomic(filePath, data);

    // The new backup is already safe on disk; an old one held by OneDrive or an antivirus must not make it count as failed.
    try { removeOldBackups(backupRoot, filePath, safety, date); }
    catch (error) { console.error('Eski yedekler ayıklanamadı:', error); }
    return filePath;
}

function removeOldBackups(backupRoot, filePath, safety, date) {
    // Only names this program writes itself; a copy the user named "yedek-yilsonu.json" is never removed.
    const files = getBackupFiles(backupRoot)
        .filter(file => file !== filePath && /^yedek-(guvenlik-)?\d{4}-\d{2}-\d{2}T\d{2}-/.test(path.basename(file)) && path.basename(file).startsWith('yedek-guvenlik-') === safety)
        .flatMap(file => { try { return [{ file, mtime: fs.statSync(file).mtimeMs }]; } catch (_) { return []; } })
        .sort((a, b) => b.mtime - a.mtime);
    // Keep safety snapshots separate from routine saves, including after restore/reset.
    const recent = files.slice(0, (safety ? 20 : 60) - 1);
    const kept = new Set(recent.map(item => item.file));
    if (!safety) selectHistoricalBackups(files.slice(recent.length), date, [{ mtime: date.getTime() }, ...recent]).forEach(file => kept.add(file));
    files.filter(item => !kept.has(item.file)).forEach(item => { try { fs.rmSync(item.file, { force: true }); } catch (_) {} });
}

// Routine saves happen on every change, so count-based retention alone can cover only a few hours.
// Beyond the recent window keep the newest backup of each day (90 days) and of each month (24 months).
function selectHistoricalBackups(olderFiles, now = new Date(), coveredFiles = []) {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const pad = value => String(value).padStart(2, '0');
    const keysOf = mtime => {
        const stamp = new Date(mtime);
        const monthKey = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}`;
        return { monthKey, dayKey: `${monthKey}-${pad(stamp.getDate())}` };
    };
    // Days and months already represented by the recent window need no extra copy.
    const dailyKeys = new Set(coveredFiles.map(item => keysOf(item.mtime).dayKey));
    const monthlyKeys = new Set(), kept = [];
    for (const item of olderFiles) {
        const ageDays = (now.getTime() - item.mtime) / DAY_MS;
        const { monthKey, dayKey } = keysOf(item.mtime);
        if (ageDays <= 90 && !dailyKeys.has(dayKey)) {
            dailyKeys.add(dayKey);
            kept.push(item.file);
        } else if (ageDays > 90 && monthlyKeys.size < 24 && !monthlyKeys.has(monthKey)) {
            monthlyKeys.add(monthKey);
            kept.push(item.file);
        }
    }
    return kept;
}

function makeSafeFileName(value) {
    return String(value || 'belge')
        .replace(/[\\/:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        // Leading or trailing dots would let ".." walk out of the archive folder or create hidden files.
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .slice(0, 80).trim() || 'belge';
}

// The bytes of the reports read in this session wait here until the quote is saved, so the page never handles a path
// and the copy is the report that was really read, even if the original has been replaced or deleted meanwhile.
const MAX_PENDING_REPORT_BYTES = 200 * 1024 * 1024;
const CYPNEST_REPORT_NAME = /^[^\\/:*?"<>|\x00-\x1f]{1,80}-[0-9a-f]{12}\.pdf$/;
const pendingCypnestReports = new Map();

// The name carries a hash of the content: the same report is kept once, a changed one never replaces it.
function holdCypnestReport(fileName, data) {
    const name = `${makeSafeFileName(path.basename(fileName, path.extname(fileName)))}-${createHash('sha256').update(data).digest('hex').slice(0, 12)}.pdf`;
    pendingCypnestReports.delete(name);
    pendingCypnestReports.set(name, data);
    let total = [...pendingCypnestReports.values()].reduce((sum, bytes) => sum + bytes.length, 0);
    for (const [oldest, bytes] of pendingCypnestReports) {
        if (total <= MAX_PENDING_REPORT_BYTES) break;
        pendingCypnestReports.delete(oldest);
        total -= bytes.length;
    }
    return name;
}

function getCypnestReportPath(name) {
    if (typeof name !== 'string' || !CYPNEST_REPORT_NAME.test(name)) throw new Error('CypNest raporu adı geçersiz.');
    return path.join(app.getPath('documents'), 'AkLazerBelgeler', 'CypNest Raporlari', name);
}

function storeCypnestReport(name) {
    const target = getCypnestReportPath(name), data = pendingCypnestReports.get(name);
    if (!data) {
        if (fs.existsSync(target)) return;
        throw new Error('PDF artık bellekte değil. Raporu yeniden yükleyin.');
    }
    if (!fs.existsSync(target) || fs.statSync(target).size !== data.length) {
        const temporary = `${target}.tmp`;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(temporary, data);
        fs.renameSync(temporary, target);
    }
    pendingCypnestReports.delete(name);
}

// Records prepared outside the program wait here as JSON files. They are only read and moved aside, never deleted.
const INBOX_FILE_NAME = /^[A-Za-z0-9][\w.-]{0,100}\.json$/;
const INBOX_RESULTS = { islendi: 'Islendi', reddedildi: 'Reddedildi' };
const MAX_INBOX_BYTES = 1024 * 1024;

function getInboxPath() {
    return path.join(app.getPath('documents'), 'AkLazerBelgeler', 'Gelen Kayitlar');
}

function readInboxFiles() {
    const root = getInboxPath();
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isFile() && INBOX_FILE_NAME.test(entry.name)).map(entry => entry.name).sort().slice(0, 20)
        .map(name => {
            try {
                const filePath = path.join(root, name);
                if (fs.statSync(filePath).size > MAX_INBOX_BYTES) throw new Error('Kayıt dosyası çok büyük.');
                return { name, data: fs.readFileSync(filePath, 'utf-8') };
            } catch (error) {
                return { name, data: '', error: error.message };
            }
        });
}

function closeInboxFile(name, result) {
    if (typeof name !== 'string' || !INBOX_FILE_NAME.test(name)) throw new Error('Kayıt dosyası adı geçersiz.');
    if (!Object.hasOwn(INBOX_RESULTS, result)) throw new Error('Kayıt sonucu geçersiz.');
    const root = getInboxPath(), directory = path.join(root, INBOX_RESULTS[result]), base = `${name.slice(0, -5)}_${localTimeStamp()}`;
    fs.mkdirSync(directory, { recursive: true });
    let target = path.join(directory, `${base}.json`);
    for (let copy = 2; fs.existsSync(target); copy++) target = path.join(directory, `${base}_${copy}.json`);
    fs.renameSync(path.join(root, name), target);
}

// The page only sends names and drawings; where they are written is decided here.
function validateCypnestPlates(files) {
    if (!Array.isArray(files) || !files.length) throw new Error('Yazılacak sac yok.');
    if (files.length > 500) throw new Error('Bir seferde en fazla 500 sac yazılabilir.');
    const names = new Set();
    return files.map(file => {
        const name = String(file?.name || ''), content = String(file?.content || '');
        if (name.length > 150 || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.dxf$/.test(name) || names.has(name.toLowerCase())) throw new Error(`DXF dosya adı geçersiz: ${name.slice(0, 80)}`);
        if (!content || content.length > 100000) throw new Error(`DXF içeriği geçersiz: ${name}`);
        names.add(name.toLowerCase());
        return { name, content };
    });
}

// Every export gets its own new folder, so sheets that have left the stock never mix with current ones.
function writeCypnestPlates(title, files) {
    const root = path.join(app.getPath('documents'), 'AkLazerBelgeler', 'CypNest');
    const base = path.join(root, `${makeSafeFileName(title || 'Saclar')}_${localTimeStamp()}`);
    let directory = base;
    for (let copy = 2; fs.existsSync(directory); copy++) directory = `${base}_${copy}`;
    fs.mkdirSync(directory, { recursive: true });
    try {
        files.forEach(({ name, content }) => fs.writeFileSync(path.join(directory, name), content, 'utf-8'));
    } catch (error) {
        fs.rmSync(directory, { recursive: true, force: true });
        throw error;
    }
    return directory;
}

function padDatePart(value) {
    return String(value).padStart(2, '0');
}

// File names use the local date; toISOString would give yesterday's date before 03:00 in Türkiye.
function localDateStamp(date = new Date()) {
    return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

function localTimeStamp(date = new Date()) {
    return `${localDateStamp(date)}-${padDatePart(date.getHours())}-${padDatePart(date.getMinutes())}-${padDatePart(date.getSeconds())}`;
}

function makeArchivePath(payload = {}) {
    const archiveRoot = path.join(app.getPath('documents'), 'AkLazerBelgeler');
    const category = makeSafeFileName(payload.category || 'Belgeler');
    const ownerName = makeSafeFileName(payload.ownerName || 'Genel');
    const sourceExtension = path.extname(payload.sourcePath || '').toLowerCase();
    const requestedName = payload.fileName || path.basename(payload.sourcePath || 'belge');
    const fileName = `${makeSafeFileName(path.basename(requestedName, path.extname(requestedName)))}${sourceExtension}`;
    const archivePath = path.join(archiveRoot, category, ownerName, `${localDateStamp()}-${Date.now()}-${fileName}`);
    if (!archivePath.startsWith(archiveRoot + path.sep)) throw new Error('Belge arşiv yolu geçersiz.');
    return archivePath;
}

function preparePDFHTML(html) {
    const appBaseHref = getAppDocumentURL();
    const baseTag = `<base href="${appBaseHref}">`;
    if (/<base\s+[^>]*href=/i.test(html)) {
        return html.replace(/<base\s+[^>]*>/i, baseTag);
    }
    return html.replace(/<head([^>]*)>/i, `<head$1>\n            ${baseTag}`);
}

function validatePDFPayload(payload = {}) {
    const html = preparePDFHTML(String(payload.html || ''));
    const title = makeSafeFileName(payload.title || 'AK LAZER Belge');
    if (!html.trim()) throw new Error('PDF içeriği boş.');
    if (Buffer.byteLength(html, 'utf8') > MAX_PDF_HTML_BYTES) {
        throw new Error('PDF içeriği 20 MB sınırını aşıyor.');
    }
    return { html, title };
}

async function renderPDFBuffer(html) {
    let pdfWindow;
    let tempHTMLPath = '';
    try {
        pdfWindow = new BrowserWindow({
            show: false,
            width: 1240,
            height: 1754,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true,
                webSecurity: true
            }
        });

        tempHTMLPath = path.join(app.getPath('temp'), `ak-lazer-pdf-${Date.now()}-${Math.floor(Math.random() * 10000)}.html`);
        writeTextFileAtomic(tempHTMLPath, html);
        await pdfWindow.loadFile(tempHTMLPath);
        return await pdfWindow.webContents.printToPDF({
            printBackground: true,
            preferCSSPageSize: true,
            pageSize: 'A4',
            margins: { marginType: 'none' }
        });
    } finally {
        if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.close();
        if (tempHTMLPath) fs.rm(tempHTMLPath, { force: true }, () => {});
    }
}

function normalizeWhatsAppPhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = `90${digits.slice(1)}`;
    else if (digits.length === 10) digits = `90${digits}`;
    return /^\d{8,15}$/.test(digits) ? digits : '';
}

function getWhatsAppShareURL(phone, message) {
    const normalizedPhone = normalizeWhatsAppPhone(phone);
    const url = new URL(normalizedPhone ? `https://wa.me/${normalizedPhone}` : 'https://wa.me/');
    if (message) url.searchParams.set('text', String(message).slice(0, 1000));
    return { url: url.toString(), normalizedPhone };
}

function getWhatsAppPDFPath(title) {
    const shareDirectory = path.join(app.getPath('documents'), 'AkLazerBelgeler', 'WhatsApp');
    return path.join(shareDirectory, `${title}-${localTimeStamp()}.pdf`);
}

function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 1024,
        minHeight: 768,
        title: "AK LAZER ERP",
        icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            preload: path.join(__dirname, 'preload.js')
        }
    });
    mainWindow = win;
    win.on('closed', () => { if (mainWindow === win) mainWindow = null; });

    win.loadFile('index.html');
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, navigationURL) => {
        if (!isTrustedAppURL(navigationURL)) event.preventDefault();
    });
    // Everything stays refused except the app's own copy buttons, which may write plain text to the clipboard.
    win.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
        callback(permission === 'clipboard-sanitized-write' && isTrustedAppURL(webContents?.getURL?.() || ''));
    });
    // win.webContents.openDevTools(); // Açık tutulabilir istenirse
}

// The standard menu is English and its Reload entry would empty a half-filled form.
function setTurkishMenu() {
    const separator = { type: 'separator' };
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ label: app.name, submenu: [{ role: 'about', label: 'Program Hakkında' }, separator, { role: 'hide', label: 'Gizle' }, separator, { role: 'quit', label: 'Çıkış' }] }]
            : [{ label: 'Dosya', submenu: [{ role: 'quit', label: 'Çıkış' }] }]),
        { label: 'Düzen', submenu: [
            { role: 'undo', label: 'Geri Al' }, { role: 'redo', label: 'Yinele' }, separator,
            { role: 'cut', label: 'Kes' }, { role: 'copy', label: 'Kopyala' }, { role: 'paste', label: 'Yapıştır' }, { role: 'selectAll', label: 'Tümünü Seç' }
        ] },
        { label: 'Görünüm', submenu: [
            { role: 'zoomIn', label: 'Büyüt' }, { role: 'zoomOut', label: 'Küçült' }, { role: 'resetZoom', label: 'Normal Boyut' }, separator,
            { role: 'togglefullscreen', label: 'Tam Ekran' }
        ] },
        { label: 'Pencere', submenu: [{ role: 'minimize', label: 'Simge Durumuna Küçült' }, { role: 'close', label: 'Pencereyi Kapat' }] }
    ]));
}

function focusMainWindow() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    } else if (app.isReady()) createWindow();
}

if (hasSingleInstanceLock) app.on('second-instance', focusMainWindow);

app.whenReady().then(() => {
    if (!hasSingleInstanceLock) return;
    setTurkishMenu();
    createWindow();

    app.on('activate', focusMainWindow);

    ipcMain.handle('app-surumu', async event => {
        try {
            assertTrustedSender(event);
            return { success: true, version: app.getVersion() };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('guncelleme-kontrol', async event => {
        const currentVersion = app.getVersion();
        try {
            assertTrustedSender(event);
            const manifest = await fetchUpdateManifest();
            const latestVersion = String(manifest.version).trim().replace(/^v/i, '');
            return {
                success: true,
                currentVersion,
                latestVersion,
                hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
                releaseDate: String(manifest.releaseDate || ''),
                notes: String(manifest.notes || '').slice(0, 500),
                downloadUrl: getUpdateDownloadURL(manifest),
                checkedAt: new Date().toISOString()
            };
        } catch (error) {
            return {
                success: false,
                currentVersion,
                offline: error?.name === 'AbortError' || /network|fetch|ENOTFOUND|sunucusu|net::ERR/i.test(error?.message || ''),
                error: error?.name === 'AbortError' ? 'Sürüm kontrolü zaman aşımına uğradı.' : /net::ERR|ENOTFOUND|fetch failed/i.test(error?.message || '') ? 'İnternet bağlantısı yok. Bağlanınca tekrar deneyin.' : (error?.message || 'Sürüm kontrolü yapılamadı.'),
                checkedAt: new Date().toISOString()
            };
        }
    });

    ipcMain.handle('guncelleme-sayfasi-ac', async (event, updateURL) => {
        try {
            assertTrustedSender(event);
            if (!isAllowedUpdateURL(updateURL)) throw new Error('Güncelleme adresine izin verilmiyor.');
            await shell.openExternal(updateURL);
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('yedek-durumu', async event => {
        try { assertTrustedSender(event); return getBackupMonitor().read(); }
        catch (error) { return { success: false, error: error.message }; }
    });

    // Otomatik Yedekleme Handler
    ipcMain.handle('veri-degisti', async (event, data, options = {}) => {
        let trusted = false;
        const kind = options?.safety === true ? 'safety' : 'auto';
        try {
            assertTrustedSender(event);
            trusted = true;
            const filePath = writeRotatingBackup(validateDatabasePayload(data), kind);
            return { success: true, path: filePath, backupStatus: getBackupMonitor().record({ success: true, path: filePath }, kind) };
        } catch (error) {
            console.error("Otomatik yedekleme hatası:", error);
            return { success: false, error: error.message, ...(trusted ? { backupStatus: getBackupMonitor().record({ success: false, error: error.message }, kind) } : {}) };
        }
    });

    ipcMain.handle('db-dosyadan-yukle', async event => {
        try {
            assertTrustedSender(event);
            const filePath = getDBFilePath();
            if (!fs.existsSync(filePath)) {
                return { success: false, missing: true };
            }
            return { success: true, data: validateDatabasePayload(fs.readFileSync(filePath, 'utf-8')) };
        } catch (error) {
            console.error("Veri dosyası okuma hatası:", error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('db-dosyaya-kaydet', async (event, data) => {
        try {
            assertTrustedSender(event);
            writeTextFileAtomic(getDBFilePath(), validateDatabasePayload(data));
            return { success: true, path: getDBFilePath() };
        } catch (error) {
            console.error("Veri dosyası yazma hatası:", error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('belge-arsivle', async (event, payload = {}) => {
        try {
            assertTrustedSender(event);
            const sourcePath = resolveSafeAttachmentPath(payload.sourcePath);
            const archivePath = makeArchivePath({ ...payload, sourcePath });
            fs.mkdirSync(path.dirname(archivePath), { recursive: true });
            fs.copyFileSync(sourcePath, archivePath);
            return { success: true, path: archivePath };
        } catch (error) {
            console.error("Belge arşivleme hatası:", error);
            return { success: false, error: error.message };
        }
    });

    // CypNest reports are chosen in a system dialog, so the page never names a file to read.
    ipcMain.handle('cypnest-pdf-sec', async event => {
        try {
            assertTrustedSender(event);
            const { filePaths, canceled } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
                title: 'CypNest raporlarını seçin (bir işin bütün PDF\'leri)',
                filters: [{ name: 'CypNest PDF raporu', extensions: ['pdf'] }],
                properties: ['openFile', 'multiSelections']
            });
            if (canceled || !filePaths?.length) return { success: false, canceled: true };
            if (filePaths.length > 40) return { success: false, error: 'Bir seferde en fazla 40 PDF seçebilirsiniz.' };
            const { readPdfFile, readPdfText } = require('./pdf-metin');
            const files = [];
            for (const filePath of filePaths) {
                const name = path.basename(filePath);
                try {
                    const data = readPdfFile(filePath);
                    files.push({ name, pages: await readPdfText(filePath, data), report: holdCypnestReport(name, data) });
                }
                catch (error) { files.push({ name, error: error.message || 'PDF okunamadı.' }); }
            }
            return { success: true, files };
        } catch (error) {
            console.error('CypNest raporu okuma hatası:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('cypnest-pdf-sakla', async (event, names) => {
        try {
            assertTrustedSender(event);
            if (!Array.isArray(names) || names.length > 500) throw new Error('CypNest raporu listesi geçersiz.');
            const failed = [];
            for (const name of names) {
                try { storeCypnestReport(name); }
                catch (error) { failed.push({ name: String(name), error: error.message }); }
            }
            return { success: failed.length === 0, failed };
        } catch (error) {
            console.error('CypNest raporu saklama hatası:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('cypnest-pdf-ac', async (event, name) => {
        try {
            assertTrustedSender(event);
            const target = getCypnestReportPath(name);
            if (!fs.existsSync(target)) throw new Error('Bu PDF bu bilgisayarda yok. Belgeler > AkLazerBelgeler > CypNest Raporlari klasörüne bakın.');
            const error = await shell.openPath(target);
            return error ? { success: false, error } : { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('cypnest-dxf-klasoru', async (event, payload = {}) => {
        try {
            assertTrustedSender(event);
            const directory = writeCypnestPlates(payload.title, validateCypnestPlates(payload.files));
            const openError = await shell.openPath(directory);
            return { success: true, path: directory, opened: !openError };
        } catch (error) {
            console.error('CypNest DXF klasörü hatası:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('gelen-kayit-oku', async event => {
        try {
            assertTrustedSender(event);
            return { success: true, files: readInboxFiles() };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('gelen-kayit-kapat', async (event, name, result) => {
        try {
            assertTrustedSender(event);
            closeInboxFile(name, result);
            return { success: true };
        } catch (error) {
            console.error('Gelen kayıt dosyası taşıma hatası:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('belge-ac', async (event, filePath) => {
        try {
            assertTrustedSender(event);
            const targetPath = resolveSafeAttachmentPath(filePath);
            const error = await shell.openPath(targetPath);
            return error ? { success: false, error } : { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // Manuel Yedek Handler
    ipcMain.handle('manuel-yedek', async (event, data) => {
        let trusted = false;
        try {
            assertTrustedSender(event);
            trusted = true;
            const validatedData = validateDatabasePayload(data);
            const { filePath } = await dialog.showSaveDialog({
                title: 'Yedek Dosyasını Kaydet',
                defaultPath: `prolazer-yedek-${localDateStamp()}.json`,
                filters: [{ name: 'JSON Dosyası', extensions: ['json'] }]
            });

            if (filePath) {
                writeTextFileAtomic(filePath, validatedData);
                return { success: true, path: filePath, backupStatus: getBackupMonitor().record({ success: true, path: filePath }, 'manual') };
            }
            return { success: false, canceled: true };
        } catch (error) {
            console.error("Manuel yedekleme hatası:", error);
            return { success: false, error: error.message, ...(trusted ? { backupStatus: getBackupMonitor().record({ success: false, error: error.message }, 'manual') } : {}) };
        }
    });

    // Yedek Geri Yükle Handler
    ipcMain.handle('yedek-geri-yukle', async event => {
        try {
            assertTrustedSender(event);
            const { filePaths } = await dialog.showOpenDialog({
                title: 'Yedek Dosyası Seç',
                filters: [{ name: 'JSON Dosyası', extensions: ['json'] }],
                properties: ['openFile']
            });

            if (filePaths && filePaths.length > 0) {
                const stats = fs.statSync(filePaths[0]);
                if (!stats.isFile() || stats.size > MAX_DATABASE_BYTES) {
                    return { success: false, error: 'Yedek dosyası geçersiz veya 50 MB sınırını aşıyor.' };
                }
                const data = validateDatabasePayload(fs.readFileSync(filePaths[0], 'utf-8'));
                return { success: true, data: data };
            }
            return { success: false, canceled: true };
        } catch (error) {
            console.error("Geri yükleme hatası:", error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('pdf-kaydet', async (event, payload = {}) => {
        try {
            assertTrustedSender(event);
            const { html, title } = validatePDFPayload(payload);

            const { filePath, canceled } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
                title: 'PDF Olarak Kaydet',
                defaultPath: `${title}-${localDateStamp()}.pdf`,
                filters: [{ name: 'PDF Dosyası', extensions: ['pdf'] }]
            });

            if (canceled || !filePath) {
                return { success: false, canceled: true };
            }

            const pdfData = await renderPDFBuffer(html);
            writeTextFileAtomic(filePath, pdfData);
            return { success: true, path: filePath };
        } catch (error) {
            console.error("PDF kaydetme hatası:", error);
            const locked = ['EPERM', 'EBUSY', 'EACCES'].includes(error?.code);
            return { success: false, error: locked ? 'Bu dosya başka bir programda açık olabilir. Kapatıp tekrar deneyin veya başka bir adla kaydedin.' : error.message };
        }
    });

    ipcMain.handle('whatsapp-mesaj-ac', async (event, payload = {}) => {
        try {
            assertTrustedSender(event);
            const text = String(payload?.text || '').trim();
            if (!text) throw new Error('Mesaj metni boş olamaz.');
            const share = getWhatsAppShareURL(payload.phone, text);
            await shell.openExternal(share.url);
            return { success: true, phoneMatched: Boolean(share.normalizedPhone) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('pdf-whatsapp-paylas', async (event, payload = {}) => {
        try {
            assertTrustedSender(event);
            const { html, title } = validatePDFPayload(payload);
            const message = String(payload.message || `${title} belgesini iletiyorum.`).trim().slice(0, 1000);
            const pdfData = await renderPDFBuffer(html);
            const filePath = getWhatsAppPDFPath(title);
            writeTextFileAtomic(filePath, pdfData);

            const share = getWhatsAppShareURL(payload.phone, message);
            shell.showItemInFolder(filePath);
            await shell.openExternal(share.url);
            return {
                success: true,
                path: filePath,
                phoneMatched: Boolean(share.normalizedPhone)
            };
        } catch (error) {
            console.error('WhatsApp paylaşım hazırlama hatası:', error);
            return { success: false, error: error.message };
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
