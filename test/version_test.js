const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const projectRoot = path.join(__dirname, '..');
const packageData = require(path.join(projectRoot, 'package.json'));
const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(projectRoot, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(projectRoot, 'preload.js'), 'utf8');

assert.match(
    html,
    new RegExp(`id="app-version">v${packageData.version.replaceAll('.', '\\.')}`),
    'Arayüzdeki yedek sürüm değeri package.json ile aynı olmalı.'
);
assert.match(main, /ipcMain\.handle\('app-surumu'/, 'Ana süreç sürüm bilgisini sunmalı.');
assert.match(preload, /getAppVersion:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('app-surumu'\)/, 'Sürüm API\'si güvenli köprüden sunulmalı.');
assert.match(main, /ipcMain\.handle\('guncelleme-kontrol'/, 'Ana süreç güvenli sürüm kontrolünü sunmalı.');
assert.match(preload, /checkForUpdates:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('guncelleme-kontrol'\)/, 'Güncelleme kontrolü güvenli köprüden sunulmalı.');
assert.match(preload, /openUpdatePage:\s*\(updateURL\)\s*=>\s*ipcRenderer\.invoke\('guncelleme-sayfasi-ac'/, 'Güncelleme sayfası yalnızca ana süreç üzerinden açılmalı.');
assert.match(main, /ipcMain\.handle\('pdf-whatsapp-paylas'/, 'WhatsApp PDF paylaşımı ana süreçte bulunmalı.');
assert.match(main, /assertTrustedSender\(event\);[\s\S]*getWhatsAppShareURL/, 'WhatsApp paylaşımı güvenilir gönderici kontrolünden geçmeli.');
assert.match(main, /https:\/\/wa\.me\//, 'WhatsApp sohbeti resmî wa.me bağlantısıyla açılmalı.');
assert.match(preload, /sharePDFWhatsApp:\s*\(payload\)\s*=>\s*ipcRenderer\.invoke\('pdf-whatsapp-paylas'/, 'WhatsApp paylaşımı güvenli köprüden sunulmalı.');

// Runs the real update handlers with an invented GitHub answer.
async function testUpdateSource() {
    const handlers = {}, opened = [], fetched = [];
    let answer;
    const app = { whenReady: () => Promise.resolve(), on() {}, isReady: () => true, isPackaged: false, getPath: () => projectRoot, getVersion: () => packageData.version, quit() {}, requestSingleInstanceLock: () => true };
    function BrowserWindow() { return { loadFile: () => Promise.resolve(), loadURL: () => Promise.resolve(), on() {}, once() {}, show() {}, focus() {}, isDestroyed: () => false, webContents: { on() {}, once() {}, setWindowOpenHandler() {}, session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } } }; }
    BrowserWindow.getAllWindows = () => [];
    const electron = { app, BrowserWindow, dialog: {}, ipcMain: { handle: (name, fn) => { handlers[name] = fn; }, on() {} }, Menu: { setApplicationMenu() {}, buildFromTemplate: () => ({}) },
        shell: { openExternal: async url => { opened.push(url); } }, net: { fetch: async url => { fetched.push(url); return { ok: true, status: 200, text: async () => JSON.stringify(answer) }; } } };
    vm.runInNewContext(main, { require: name => name === 'electron' ? electron : name.startsWith('./') ? require(path.join(projectRoot, name)) : require(name), __dirname: projectRoot, process, Buffer, URL, AbortController, console, setTimeout, clearTimeout, setInterval, clearInterval });
    await new Promise(resolve => setTimeout(resolve, 20));
    const event = { sender: { getURL: () => pathToFileURL(path.join(projectRoot, 'index.html')).href } };
    const repository = 'https://github.com/odunkesenmert-star/aklazermuhasebe';
    const check = async manifest => { answer = manifest; return handlers['guncelleme-kontrol'](event); };

    const published = JSON.parse(fs.readFileSync(path.join(projectRoot, 'release', 'erp-version.json'), 'utf8'));
    assert.equal(published.version, packageData.version, 'The published version file must match the program');
    const same = await check(published);
    assert.deepEqual([same.success, same.hasUpdate, same.downloadUrl], [true, false, `${repository}/releases/latest`]);
    assert.deepEqual(fetched, ['https://raw.githubusercontent.com/odunkesenmert-star/aklazermuhasebe/main/release/erp-version.json']);
    assert.equal((await check({ ...published, version: '99.0.0' })).hasUpdate, true, 'A newer version is announced');

    const open = url => handlers['guncelleme-sayfasi-ac'](event, url);
    for (const url of ['https://aklazer.com.tr/erp/', 'https://github.com/baskasi/aklazermuhasebe/releases', `${repository}-sahte/releases`, `${repository}/releases/../../../baskasi/x`, `${repository}/releasesx`,
        'http://github.com/odunkesenmert-star/aklazermuhasebe/releases', 'https://github.com.example.com/odunkesenmert-star/aklazermuhasebe/releases', 'file:///C:/x.exe', '']) {
        assert.equal((await check({ version: '99.0.0', downloadPage: url })).downloadUrl, '', `Not offered: ${url}`);
        assert.equal((await open(url)).success, false, `Not opened: ${url}`);
    }
    assert.equal(opened.length, 0);
    assert.equal((await open(`${repository}/releases/latest`)).success, true);
    assert.deepEqual(opened, [`${repository}/releases/latest`]);
}

testUpdateSource()
    .then(() => { console.log(`Sürüm eşleşme testi geçti: v${packageData.version}`); process.exit(0); })
    .catch(error => { console.error(error); process.exit(1); });
