# Güncelleme bildirimi

Uygulama yeni sürümü bu depodaki `release/erp-version.json` dosyasından okur (`main` dalı; bkz. `main.js` → `UPDATE_MANIFEST_URL`).

Her sürümde:

1. `erp-version.json` içindeki `version`, `releaseDate` ve `notes` alanlarını güncelleyin (`notes` en fazla 500 karakter gösterilir).
2. Kurulum dosyalarını GitHub'da bu deponun Releases bölümüne `v1.2.3` etiketiyle yükleyin.
3. Kurulum dosyaları yüklendikten sonra değişikliği `main` dalına gönderin. Bildirim bu andan sonra görünür.

`downloadPage` yalnızca bu deponun Releases sayfası olabilir; başka bir adres uygulama tarafından reddedilir. Şirketin web sitesi açılırsa adresler `main.js` içinden değiştirilir.

Dosya 64 KB'ı geçmemeli ve sürüm `1.2.3` biçiminde olmalıdır.
