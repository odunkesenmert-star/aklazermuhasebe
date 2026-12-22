# dist klasöründeki güncel kurulumu bu bilgisayara kurar; masaüstü kısayolu yeni sürümü açar.
# Program açıksa zorla kapatmaz: -BekleDakika kadar kapanmasını bekler, kapanmazsa hiçbir şey yapmadan çıkar.
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts\kur-son-surum.ps1 -BekleDakika 30
param([int]$BekleDakika = 0)
$ErrorActionPreference = 'Stop'

$kok = Split-Path -Parent $PSScriptRoot
$surum = (Get-Content (Join-Path $kok 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$kurulum = Join-Path $kok "dist\AK LAZER ERP Setup $surum-x64.exe"
$program = Join-Path $env:LOCALAPPDATA 'Programs\prolazer-erp\AK LAZER ERP.exe'
$veri = Join-Path $env:APPDATA 'prolazer-erp\ak-lazer-db.json'

function Get-KuruluSurum { if (Test-Path $program) { (Get-Item $program).VersionInfo.ProductVersion } else { 'yok' } }

if (-not (Test-Path $kurulum)) { Write-Host "HATA: $surum kurulum dosyası dist klasöründe yok. Önce npm run build:win:x64 çalıştırın."; exit 1 }
$onceki = Get-KuruluSurum
Write-Host "Kurulu sürüm: $onceki  ->  Kurulacak: $surum"

$sonAn = (Get-Date).AddMinutes($BekleDakika)
$bildirildi = $false
while (Get-Process -Name 'AK LAZER ERP' -ErrorAction SilentlyContinue) {
    if ((Get-Date) -ge $sonAn) { Write-Host 'DURDU: Program açık. İşinizi kaydedip programı kapatın, sonra yeniden deneyin. Hiçbir şey değiştirilmedi.'; exit 2 }
    if (-not $bildirildi) { Write-Host "BEKLIYOR: AK LAZER ERP açık. Kapattığınızda kurulum kendiliğinden başlayacak (en fazla $BekleDakika dakika)."; $bildirildi = $true }
    Start-Sleep -Seconds 2
}

$ozet = ''
if (Test-Path $veri) {
    $yedekKlasoru = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AkLazerYedek\Guncelleme'
    New-Item -ItemType Directory -Force $yedekKlasoru | Out-Null
    $yedek = Join-Path $yedekKlasoru ("guncelleme-oncesi-$onceki-" + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.json')
    Copy-Item $veri $yedek
    $ozet = (Get-FileHash $veri).Hash
    if ((Get-FileHash $yedek).Hash -ne $ozet) { Write-Host 'HATA: Veri yedeği doğrulanamadı. Kurulum yapılmadı.'; exit 3 }
    Write-Host "Veri yedeklendi: $yedek"
}

Write-Host 'Kuruluyor...'
Start-Process -FilePath $kurulum -ArgumentList '/S' -Wait
$bitis = (Get-Date).AddSeconds(60)
while (-not (Get-KuruluSurum).StartsWith($surum) -and (Get-Date) -lt $bitis) { Start-Sleep -Seconds 1 }

$yeni = Get-KuruluSurum
if (-not $yeni.StartsWith($surum)) { Write-Host "HATA: Kurulum tamamlanmadı. Kurulu sürüm: $yeni"; exit 4 }
if ($ozet -and (Get-FileHash $veri).Hash -ne $ozet) { Write-Host 'UYARI: Veri dosyası kurulum sırasında değişti; yedeği saklayın.' }
$kisayol = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AK LAZER ERP.lnk'
$hedef = if (Test-Path $kisayol) { (New-Object -ComObject WScript.Shell).CreateShortcut($kisayol).TargetPath } else { 'bulunamadı' }
Write-Host "TAMAM: Kurulu sürüm $yeni. Masaüstü kısayolu: $hedef"
