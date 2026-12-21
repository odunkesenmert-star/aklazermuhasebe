// app.js, src/ klasöründeki dosyaların ad sırasıyla birleştirilmesiyle üretilir.
// Kullanım: node scripts/build-app.js          -> app.js dosyasını yazar
//           node scripts/build-app.js --check  -> app.js güncel değilse hata verir (testler bunu kullanır)
// Tüm dosyalar tek bir betik gibi çalışır: fonksiyonlar her dosyadan görünür. Yükleme anında çalışan
// kodlar 99-baslatma.js'tedir; böylece önceki dosyalardaki bütün sabitler o ana kadar tanımlanmış olur.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'src');
const target = path.join(root, 'app.js');

function buildAppSource() {
    const files = fs.readdirSync(srcDir).filter(name => /^\d{2}-[a-z0-9-]+\.js$/.test(name)).sort();
    if (!files.length) throw new Error('src/ klasöründe kaynak dosya bulunamadı.');
    const banner = '// OTOMATİK ÜRETİLDİ — bu dosyayı düzenlemeyin. Kaynak: src/*.js, üretmek için: npm run build:app\n';
    const parts = files.map(name => {
        const text = fs.readFileSync(path.join(srcDir, name), 'utf8').replace(/\r\n/g, '\n').replace(/\s+$/, '');
        return `// ===== src/${name} =====\n${text}\n`;
    });
    return banner + parts.join('\n');
}

if (require.main === module) {
    const source = buildAppSource();
    if (process.argv.includes('--check')) {
        const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
        if (current !== source) {
            console.error('app.js güncel değil: src/ değişiklikleri için "npm run build:app" çalıştırın; app.js doğrudan düzenlenmemelidir.');
            process.exit(1);
        }
        console.log('app.js src/ ile aynı.');
    } else {
        fs.writeFileSync(target, source);
        console.log(`app.js üretildi (${source.split('\n').length} satır).`);
    }
}

module.exports = { buildAppSource };
