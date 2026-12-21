# Güncelleme bildirimi

Uygulama yeni sürümü `https://aklazer.com.tr/erp-version.json` adresinden okur (bkz. `main.js` → `UPDATE_MANIFEST_URL`).

Her sürümde:

1. `erp-version.json` içindeki `version`, `releaseDate` ve `notes` alanlarını güncelleyin (`notes` en fazla 500 karakter gösterilir).
2. Kurulum dosyalarını sitede `downloads` altında yazan adreslere yükleyin. Adresler `https://aklazer.com.tr` veya `https://www.aklazer.com.tr` ile başlamalıdır; başka bir alan adı uygulama tarafından reddedilir.
3. Bu dosyayı sitenin kök dizinine `erp-version.json` adıyla yükleyin.

Dosya 64 KB'ı geçmemeli ve sürüm `1.2.3` biçiminde olmalıdır.
