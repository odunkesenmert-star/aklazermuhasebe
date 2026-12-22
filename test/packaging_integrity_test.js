const assert = require('assert');
const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');
const packageData = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));

const requiredProjectFiles = packageData.build.files.filter(entry => !/^!?node_modules\//.test(entry));
requiredProjectFiles.forEach(relativePath => {
    const absolutePath = path.join(projectRoot, relativePath);
    assert.ok(fs.existsSync(absolutePath), `Paketleme için gerekli dosya eksik: ${relativePath}`);
    assert.ok(fs.statSync(absolutePath).isFile(), `Paketleme girdisi dosya olmalı: ${relativePath}`);
});

// The PDF reader needs exactly these two files; its optional drawing library must stay out of the package.
['pdf.min.mjs', 'pdf.worker.min.mjs'].forEach(name => assert.ok(packageData.build.files.includes(`node_modules/pdfjs-dist/legacy/build/${name}`) && fs.existsSync(path.join(projectRoot, 'node_modules/pdfjs-dist/legacy/build', name)), `PDF okuyucu dosyası eksik: ${name}`));
assert.ok(packageData.build.files.includes('!node_modules/@napi-rs/**'), 'PDF çizim kütüphanesi pakete girmemeli.');

// An icon that is missing from the free set leaves an empty button behind.
const iconCSS = fs.readFileSync(path.join(projectRoot, 'node_modules/@fortawesome/fontawesome-free/css/all.min.css'), 'utf8');
const iconSource = ['index.html', 'app.js'].map(name => fs.readFileSync(path.join(projectRoot, name), 'utf8')).join('\n');
const missingIcons = [...new Set(iconSource.match(/\bfa-[a-z0-9]+(?:-[a-z0-9]+)*/g))].filter(icon => !new RegExp(`\\.${icon}(?![a-z0-9-])`).test(iconCSS));
assert.deepStrictEqual(missingIcons, [], `Simge setinde olmayan simge: ${missingIcons.join(', ')}`);

assert.strictEqual(packageData.build.asar, true, 'Uygulama kaynakları ASAR paketi içinde dağıtılmalı.');
assert.strictEqual(packageData.build.mac.identity, undefined, 'macOS yapılandırması ad-hoc imzayı zorlamamalı.');
assert.strictEqual(packageData.build.mac.hardenedRuntime, true, 'macOS hardened runtime açık olmalı.');
assert.strictEqual(packageData.build.mac.gatekeeperAssess, true, 'macOS Gatekeeper değerlendirmesi açık olmalı.');
assert.strictEqual(packageData.build.mac.notarize, true, 'macOS noter entegrasyonu açık olmalı.');
assert.ok(fs.existsSync(path.join(projectRoot, 'scripts/verify-mac-release.js')), 'Dağıtım ön koşulu denetleyicisi bulunmalı.');
assert.ok(fs.existsSync(path.join(projectRoot, 'scripts/clean-old-builds.js')), 'Eski paketleri güvenli temizleme aracı bulunmalı.');
assert.ok(fs.existsSync(path.join(projectRoot, 'README.TXT')), 'Son kullanıcı README.TXT kılavuzu bulunmalı.');
assert.ok(packageData.build.extraResources?.some(item => item.from === 'README.TXT' && item.to === 'README.TXT'), 'README.TXT kurulu uygulamanın kaynaklarında dağıtılmalı.');
assert.ok(!packageData.build.dmg.contents?.some(item => item.path === 'README.TXT'), 'README.TXT macOS DMG kurulum penceresinde görünmemeli.');
assert.strictEqual(packageData.build.dmg.background, 'build/dmg-background.png', 'DMG kurulum penceresi kurumsal arka planı kullanmalı.');
assert.ok(fs.existsSync(path.join(projectRoot, packageData.build.dmg.background)), 'DMG kurulum arka planı bulunmalı.');
assert.ok(packageData.scripts['build:mac'].includes('identity=-'), 'Yerel macOS paketi geçersiz geliştirme sertifikasına bağlı olmamalı.');
assert.ok(packageData.scripts['build:mac:release'].startsWith('node scripts/verify-mac-release.js'), 'Resmî macOS paketi imzalama ön koşulundan geçmeli.');

console.log(`Paket bütünlüğü testi geçti: ${requiredProjectFiles.length} proje girdisi doğrulandı.`);
