AK LAZER ERP
============

AK LAZER ERP; teklif, iş emri, cari, stok, fatura, kasa/banka,
çek-senet, gider, personel ve raporlama işlemlerini tek uygulamada
yöneten masaüstü yazılımıdır.


FORMAT ÖNCESİ VERİ YEDEKLEME
============================

Bilgisayara format atmadan veya yeni bir bilgisayara geçmeden önce
işletme verileri mutlaka harici diske ya da bulut depolamaya
kopyalanmalıdır. Bilgisayarın kendi diskinde kalan otomatik yedekler
format sırasında silinir.

En kolay yöntem:

1. Uygulamada Yönetim > Ayarlar > Yedekleme bölümünü açın.
2. Yedek Dosyası Oluştur düğmesine basın.
3. Oluşturulan .json dosyasını USB disk, harici disk, iCloud Drive
   veya başka bir güvenli konuma kaydedin.
4. Varsa AkLazerBelgeler klasörünü de aynı harici konuma kopyalayın.
5. Yedeğin açılabildiğini ve dosya boyutunun sıfır olmadığını kontrol
   etmeden bilgisayara format atmayın.


MACOS VERİ KONUMLARI
====================

Ana veritabanı:
~/Library/Application Support/prolazer-erp/ak-lazer-db.json

Otomatik yedekler:
~/Documents/AkLazerYedek

Geri yükleme ve sıfırlama öncesindeki güvenlik yedekleri:
~/Documents/AkLazerYedek/Guvenlik

Uygulamaya eklenen PDF ve görseller:
~/Documents/AkLazerBelgeler

Gizli Library klasörüne ulaşmak için Finder'da Git > Klasöre Git
menüsünü açın veya Command + Shift + G tuşlarına basın ve yolu
yapıştırın.


WINDOWS VERİ KONUMLARI
======================

Ana veritabanı:
%APPDATA%\prolazer-erp\ak-lazer-db.json

Otomatik yedekler:
%USERPROFILE%\Documents\AkLazerYedek

Geri yükleme ve sıfırlama öncesindeki güvenlik yedekleri:
%USERPROFILE%\Documents\AkLazerYedek\Guvenlik

Uygulamaya eklenen PDF ve görseller:
%USERPROFILE%\Documents\AkLazerBelgeler

Bu yolları açmak için Dosya Gezgini adres çubuğuna ilgili yolu
yazın ve Enter tuşuna basın.


ÖNEMLİ AYRIM
=============

- .json yedeği; cari, stok, teklif, iş emri, fatura, ödeme ve diğer
  işletme kayıtlarını taşır.
- PDF ve görsel gibi fiziksel belge dosyaları JSON içine gömülmez.
  Bu nedenle AkLazerBelgeler klasörü ayrıca korunmalıdır.
- Git geçmişi uygulamanın kaynak kodunu korur; işletme kayıtlarını
  veya belge eklerini içermez.
- Son 60 otomatik yedek ve son 20 güvenlik yedeği ayrı ayrı tutulur.
  Manuel olarak kaydedilen yedekler bu temizliğe dahil edilmez.


FORMAT SONRASI GERİ YÜKLEME
===========================

1. AK LAZER ERP'nin güncel kurulumunu yükleyin.
2. Varsa yedeklenen AkLazerBelgeler klasörünü tekrar Belgeler
   klasörünün içine koyun.
3. Uygulamada Yönetim > Ayarlar > Yedekleme bölümünü açın.
4. Yedekten Geri Yükle düğmesine basın.
5. Harici diskteki .json yedek dosyasını seçin ve iki aşamalı onayı
   tamamlayın.
6. Uygulama yeniden açıldığında cari, stok, iş emri, fatura ve kasa
   toplamlarını kontrol edin.


GÜVENLİ YEDEKLEME KURALI
========================

Önemli işletme verileri için en az iki ayrı kopya bulundurun:

- Bir kopya harici USB veya diskte
- Bir kopya farklı bir fiziksel konumda veya güvenilir bulut
  depolamada

Yalnızca bilgisayarın kendi diskindeki AkLazerYedek klasörüne
güvenmeyin.


GELİŞTİRME VE KONTROL
=====================

Kaynak kod src/ klasöründedir ve konulara göre dosyalara ayrılmıştır (cari, stok,
teklif/iş emri, fatura/tahsilat, kasa/çek, personel/gider ...). app.js bu dosyalardan
otomatik üretilir; doğrudan düzenlenmez. Değişiklikten sonra:
npm run build:app

Bağımlılık kurulumu:
npm ci

Tüm testler:
npm test

Yerel macOS kontrol paketi:
npm run build:mac

Apple Developer ID ve noter bilgileri bulunan resmi dağıtım ortamı:
npm run build:mac:release

Sürümleme ve dağıtım kuralları VERSIONING.md dosyasındadır.


HIZLI SATIŞ (1.5.4)
==================
Ana sayfadaki Hızlı Satış veya Finans > Hızlı Satış bölümünü kullanın.
Açıklama, KDV dahil tutar ve tahsilat hesabı seçin. Müşteri adı isteğe
bağlıdır. Stoktan malzeme düş bölümünde işletmeye ait malzeme seçilebilir.

Satışın tamamı tek seferde tahsil edilir. Veresiye ve kısmi ödeme için
ayrı cari hesabı açın. Satış Özeti, uygulama içi bir çıktıdır.

Geçmişteki Düzelt ve İptal düğmeleri cari, kasa ve stok etkilerini birlikte
geri alır. Eski kayıtlar Tüm geçmiş filtresinde saklanır.


SAC KESİMİ VE KALAN PARÇALAR (1.5.7)
===================================
Stok satırındaki Kesim / Kalan veya iş emrindeki Kesim / Kalan Parça
düğmesini kullanın. Kaynak sacı, kullanılan plaka adedini ve kesime giren
toplam KG bilgisini kontrol edin. Kalan her farklı ölçüyü mm ve adet
olarak ekleyin. Kullanılabilir parça yoksa parça satırlarını kaldırın.

Kalan parçalar ayrı stok koduyla oluşur; sonraki teklif ve iş emirlerinde
ölçüleriyle seçilebilir. Ağırlık alan oranıyla hesaplanır; KG alış fiyatı sabit kalır.
Hurda ağırlığı isteğe bağlıdır ve ayrı kaydedilir. Mevcut eski bağımsız
Fire / Parça kayıtları kendiliğinden stoğa dönüştürülmez.

Bağlı iş emrinde plaka daha önce düşülmüşse adet yeniden düşülmez.
Geri alma Kalan Parça / Hurda > Kesim Geçmişi bölümündedir. Kullanılmış
veya başka işe ayrılmış parçalar varsa önce bu bağlantılar geri alınmalıdır.
Teslim edilmiş işin stok düşümü kesim geri alınırken korunur.

HIZLI SATIŞTA ÖLÇÜYLE KESİM
Stoktan malzeme düş bölümünde malzemeyi seçin. Malzeme kullanımı: Ölçüyle kes. Kullanılan plaka adedini ve her plakadan kesilen dikdörtgenin en/boy ölçülerini mm olarak girin. Düz kenar kesimi için kalanları hesapla düğmesi köşeden kesim önerir. Gerçek kalan ölçülerini kontrol edin; kesim payı otomatik eklenmez. Satış ve kalan parçalar birlikte kaydedilir. Satışı iptal etmek veya düzeltmek için kalan parçalar başka işte kullanılmamış olmalıdır.

OTOMATİK SAC AĞIRLIĞI
En × boy × kalınlık (mm) × adet × yoğunluk (kg/m³) / 1.000.000.000. Karbon çeliği 7850, paslanmaz için yaklaşık 7900, alüminyum için yaklaşık 2700 kullanılır. Alaşıma ve toleranslara göre değişebilir. Kayıtlı pozitif KG varsa ölçü hesabından önce bu değer esas alınır. Yeni malzeme girişinde Ölçülerden KG hesapla ve kullan düğmesi vardır. Hızlı satışta kesime giren, kesilen bölüm ve kalan KG gösterilir; tartılan kalan toplamı ayrıca girilebilir. Birden çok kalan parça varsa tartım toplamı alanlarına göre paylaştırılır. Sıfır KG ile kayıtlı sacın hesaplanan ağırlığı satışla birlikte bir stok hareketi olarak eklenir; iptal sonrası kaynak stoğa döner ve Tahmini etiketi korunur. Kesilen bölüm tahmini delik ve kesim kaybını ayrıca düşmez.
Yoğunluk kaynakları:
https://www.ssab.com/en/support/product-material-data/steel/20-questions
https://otke-cdn.outokumpu.com/-/media/files/sustainability/epd-cold-rolled-stainless-steel.pdf
https://www.hydro.com/globalassets/08-about-hydro/hydro-worldwide/estonia/hydro-standardprofiilid-laost.pdf

KG MALİYET DÜZELTMESİ
Stok alış fiyatı TL/kg olarak tutulur. Kalan parçanın KG fiyatı değişmez. Toplam stok maliyeti kayıtlı KG × KG alış fiyatıdır. Tekliflerde plaka başına malzeme bedeli, plakanın KG değeri × KG fiyatıyla hesaplanır; hammadde satışındaki KG satış fiyatı ayrı kalır. Eski kaynak stoklara girilmiş fiyatlar kullanıcının belirttiği üzere KG fiyatı olarak korunur; eski kalan parçaların fiyatları kaynak stok zincirinden düzeltilir. Önceki fiyatlar geçiş bilgisi içinde saklanır. Kaynağı bulunamayan parçalar kontrol uyarısıyla gösterilir. Kaydedilmiş teklif/fatura/satış tutarları ve kesinleşmiş maliyetler geriye dönük değiştirilmez.

TEDARİKÇİDEN KG İLE SAC LEVHA ALIMI (1.5.12)
Cariler > tedarikçi > İşlem Ekle > Sac Levha Aldık (KG ve Stok Girişi). Sac cinsi, kalınlık, en/boy, plaka adedi, toplam KG ve KDV hariç KG alış fiyatını girin. Tartım varsa toplam KG alanına yazın; yoksa Ölçülerden tahmini KG hesapla düğmesini kullanabilirsiniz. KDV %0 veya %20 seçilir. Ödenmedi, kısmi veya tam ödeme seçeneğiyle stok, tedarikçi borcu ve varsa kasa çıkışı birlikte kaydedilir. Aynı alımı ayrıca stok veya mal alımı olarak tekrar girmeyin. Düzeltme ve geri alma cari işlem geçmişindedir; kullanılan veya işe ayrılmış stok varsa önce bağlı işlemler geri alınmalıdır. Sadece cari borcu daha önce kaydedilmiş alışlarda bu seçeneği tekrar kullanmayın; mevcut borcu koruyup Stoklar > Yeni Malzeme Girişi üzerinden yalnızca fiziksel stok girin.

ÇOK KALEMLİ SAC ALIMI (1.5.13)
Farklı kalınlık / ölçü ekle düğmesiyle aynı alışa farklı sac kalemleri eklenir. Her kalemin cinsi, kalınlığı, en/boyu, adedi, kendi toplam KG değeri, KG fiyatı ve KDV oranı ayrıdır. Tarih, tedarikçi, belge ve ödeme alışın tamamı için ortaktır. Her kalem ayrı stok koduyla oluşur; cari borcu ve varsa kasa çıkışı toplam üzerinden bir kez işlenir. Bir kalem kullanıldıysa alımın tamamını geri almadan önce bağlı kullanım geri alınmalıdır. Önceki tek kalemli alımlar korunur.

BELGEDEKİ / ANLAŞILAN ALIŞ TOPLAMI (1.5.14)
Sac alımında Alış toplamı seçeneğinden Belgedeki / anlaşılan toplamı gir seçilir. Tedarikçiye toplam borç alanına KDV dahil alışın tamamı yazılır; mevcut cari toplam bakiyesi veya yalnızca ödenecek kalan yazılmaz. 47.287, 47.287,00 ve 47287 aynı şekilde 47.287 TL olarak okunur. Borç ve kısmi/tam ödeme bu tutarı esas alır. Kalemlerin hesaplanan tutarları ve aradaki fark ayrı saklanır; KG, plaka adedi, girilen KG fiyatları ve stok maliyetleri kendiliğinden değiştirilmez. Fark otomatik iskonto veya KDV düzeltmesi sayılmaz; belgeye göre kalem fiyatı/KDV değişecekse ilgili alanları ayrıca düzeltin.

DOĞRUDAN TOPLAM TL GİRİŞİ (1.5.15)
Sac alımında Kaydedilecek toplam alış tutarı alanı artık doğrudan düzenlenebilir. Bir veya birden fazla kalem için bu alana 47.287 veya 47287 yazabilirsiniz. Ayrı bir seçenek seçmeniz gerekmez. Yazınca belge toplamı esas alınır; kalemler ve ödeme bilgisi değişse de girdiğiniz toplam korunur. KG hesabındaki tutarı kullan düğmesi hesaplanan toplamı geri getirir. Normal cari tahsilat ve ödeme tutar alanı önceki davranışını korur.

HIZLI SATIŞ MALZEME LİSTESİ (1.5.16)
Adedi ve KG değeri birlikte sıfır olan eski stoklar yeni hızlı satışta listelenmez. Seçeneklerde kalınlık ve ölçüyle birlikte mevcut plaka adedi ve KG açıkça görünür. Son stoğu tüketen eski satışın düzeltmesinde kendi malzemesi seçilebilir; geri alma ve düzeltme korunur.

SABİT STOK KODU (1.5.17)
- Kesilen sacın kalan parçaları ilk stok kodunu korur. Farklı ebatlar aynı kod altında Parça 1, Parça 2 olarak izlenir.
- Kesim yeni STK numarası tüketmez; eski kalan parçalar kaynak stok koduna bağlanır. Adet, KG, maliyet ve cari tutarlar korunur.
- Teklif seçiminde tükenmiş saclar gizlenir; kayıtlı teklifin malzeme bağlantısı korunur.
- Sac alımı düzeltildiğinde mevcut kalemlerin stok kodları korunur. Yeni eklenen kaleme yeni kod verilir.

ANLAŞILIR KAYIT KODLARI (1.5.18)
- Saclar kalınlığa göre ayrı sıra izler: STK-8MM-01, STK-10MM-01, STK-1.5MM-01. Kalan parçalar kaynak kodunu korur.
- Yeni cari kodları CAR-0001; iş emirleri EMR-yıl-0001; hızlı satışlar SAT-yıl-0001; kesimler KES-yıl-0001; hesap hareketleri HRK-yıl-0001 olur.
- Teklif/fatura/çek/senet/ödeme planı numaraları kendi ön eki ve yıl sırasıyla devam eder. Önceki belge numaraları korunur.
- Mevcut stok ve cari kodları güvenlik yedeğinden sonra dönüştürülür. Ayarlar > Kayıt Kodları altında eski/yeni eşleştirmeleri ve sıradaki kodlar görünür.
- Eski kodla stok/cari arama çalışır. Silinen veya düzeltmeyle ayrılan kodlar yeniden verilmez.
- Kalınlık düzeltmesinde oluşacak kod kayıt öncesinde gösterilir. Ölçü/adet/KG/cari bağlantıları kimlikle korunur.

1.5.19 — Hızlı satışta kalan sac koruması
- Ölçüyle kesimde köşeden düz kesim için kalan ölçüler otomatik hesaplanır ve aynı stok kodunun altında saklanır.
- Gerçek ölçüler elle girilebilir. Kısmi kesimde boş kalan listesiyle kayıt engellenir; kalan yoksa ayrıca seçilmelidir.
- Kesilen ölçü, malzeme veya adet değişince otomatik kalanlar yenilenir. Kayıt ve iptal stok, KG ve tahsilatla birlikte kontrol edilir.

1.5.20 — Stok ve işlem bütünlüğü kontrolü
- Ana sacların adetle satış ve iş emri tesliminde KG ağırlığı da orantılı düşer; iptal ve düzeltmeler iki değeri birlikte geri alır.
- Ölçülü sacın KG ile tam plaka satışında adet de güncellenir. Kısmi kullanım ölçüyle kesim üzerinden kaydedilir.
- İş emri rezervasyonları plaka ve KG arasında birlikte korunur; onay beklerken değişen stok yeniden kontrol edilir.
- Hesap Kontrolü artık stok hareket zincirini, plaka/KG bağlantılarını, tahmini ağırlık uyumunu ve eksik kalan parça kayıtlarını da denetler.

1.5.21 — Stok geçmişi ve satış uyarısı
- Elle stok girişi, düzenleme ve silmede KG değişikliği de stok hareketlerine yazılır. KG, iş emirlerine ayrılan miktarın altına düşürülemez.
- Hızlı satışta malzeme bölümü açık gelir; malzeme seçilmezse özet "stok miktarı değişmeyecek" uyarısı gösterir, seçilirse düşülecek miktarı yazar.
- Stok listesinde iş emirlerine ayrılan KG ve kullanılabilir KG görünür. Aynı satışın plaka ve KG hareketleri aynı tarihle kaydedilir.
- Hesap Kontrolü, ilk girişi hareket geçmişinde olmayan eski stokları inceleme olarak listeler.

1.5.22 — Denetim düzeltmeleri
- Fatura silindiğinde, cari borcu faturayla işlenmiş iş emri yeniden "cariye yansıtılmadı" olur; tekrar faturada borç doğru işlenir, iptalde bakiye eksiye düşmez.
- Çek/senet tahsilatı geri alındığında veya silindiğinde orijinal cari hareketi geri alınmış olarak işaretlenir; cari geçmişinden ikinci kez geri alınamaz.
- Belge eklerinin arşiv yolu, kayıt sonrası değişen veri kopyasında da korunur (sac alımı ekleri dahil).
- Yeni tahsilat, ödeme, mal alımı ve fatura kesme işlemlerinde işlem tarihi seçilebilir; ileri tarih engellenir. Düzeltmeler yapıldığı günün kaydı olarak kalır.
- Otomatik yedeklerde son 60 kayda ek olarak son 90 günün her günü ve son 24 ayın her ayı için bir yedek saklanır.
- Stok kartı düzenlenirken bekleyen iş emirlerinin plaka/KG ayrımı yeni değerlerle kontrol edilir.
- Hesap Kontrolü, iş emri cari etkisi ile yansıtma durumu uyuşmayan kayıtları listeler.

1.5.23 — İkinci denetim düzeltmeleri
- Çek/senet, aktif bir kasa/banka hesabı olmadan tahsil edildi/ödendi olarak kapatılamaz; cari ve kasa etkisi yazılamazsa kayıt eski haline döner. Hesap Kontrolü etkisiz kapanmış belgeleri listeler.
- Pasif kasa/banka hesabına yeni hareket veya ters kayıt yazılmaz; gider, maaş, çek, vade, hızlı satış ve cari işlem akışları nedeni açıklayarak durur. Formlar önceki seçimden kalan pasif hesabı göstermez.
- Maaş kaydı o dönemin baz ücretini saklar; bordro ve sonraki düzenlemeler sonradan yapılan zamdan etkilenmez.
- Aynı personel için aynı döneme ikinci maaş kaydı düzenlemeyle de açılamaz.
- İş emrine dönüşmüş teklifin durumu değiştirilemez; reddedilen teklif önce Revize edilmeden iş emrine çevrilemez.
- Hızlı satış ve sac alımında ileri tarih engellenir.
- Excel çıktısındaki tutarlar sayı olarak aktarılır ve toplanabilir.

1.5.24 — Yeni belge tasarımı
- Fiyat teklifi, fatura, iş emri dökümü, cari ekstre, satış özeti, maaş bordrosu ve liste çıktıları yeni ortak tasarıma geçti: belge bilgileri kutusu, kart düzeni, miktar / birim fiyat sütunlu kalem tablosu ve "Yalnız ..." tutar yazısı.
- Ayarlar: firma e-posta, web, vergi dairesi ve vergi no alanları; yeni "Belge Ayarları" sekmesinde banka / IBAN ve teklif varsayılanları (geçerlilik günü, teslim süresi, teslim şekli, ödeme şekli, hazırlayan, ek koşullar).
- Teklif formu: "Teslim ve Ödeme" bölümü; teklif belgesinde son geçerlilik tarihi, koşullar, ödeme bilgileri ve müşteri onay alanı.
- Fatura kalem dökümü fatura anında dondurulur; iş emri dökümü atölye bilgilerini, ekstre mutabakat metnini, bordro T.C. / SGK ve mesai ayrıntısını içerir.
- Telefonu girilmemiş carilerde "-" basılmaz; açıklama boşsa iş başlığı tekrarlanmaz. Tahsil edilmiş satış özetinde IBAN gösterilmez.

1.5.25 — Müşteriye göre malzeme satış fiyatı
- Teklifte işletme stoğundan sac seçilince "Malzeme Satış Fiyatı (₺/KG)" alanı açılır; malzeme bedeli alış maliyeti yerine bu fiyattan hesaplanır.
- Öneri: aynı müşteriye aynı malzeme (cins + kalınlık) için verilen son teklif fiyatı; yoksa alış maliyeti + Ayarlar'daki "Malzeme Kâr Oranı (%)". Firma içi işlerde maliyet önerilir.
- Alanın altında maliyet, kâr oranı ve önerinin kaynağı gösterilir; maliyetin altındaki fiyat uyarı verir. Hammadde satışında KG fiyatı da aynı şekilde önerilir.
- İş emri kârlılığı malzemeyi gerçek alış maliyetinden hesaplamaya devam eder. Yazdırılan teklifte malzeme KG'si ve KG fiyatı görünür.

1.5.26 — Malzemeyi KG ile fiyatlandırma
- Teklifte "Kullanılacak Plaka (Stoktan)" yalnızca stok ayırır; malzeme bedeli "Satılan Malzeme (KG)" × "Malzeme Satış Fiyatı (₺/KG)" ile hesaplanır.
- KG alanı seçilen plakaların tam ağırlığıyla dolu gelir; parça ağırlığı yazıldığında o kullanılır ve plaka adedi değişse de korunur. Malzeme değişince tam ağırlığa döner.
- Bilgi satırı KG × fiyat hesabını ve plaka ağırlığını gösterir; yazdırılan teklifte malzeme satırı KG ve KG fiyatıyla basılır. Eski teklifler aynı tutarla yüklenir.

1.5.27 — Makine imalatı teklifi
- Teklif formunda yeni işlem tipi "Makine İmalatı": bir teklife birden çok makine satırı (ad, adet, fiyat) eklenir; malzeme, plaka, süre ve KG alanları gizlenir.
- Her satırda fiyat modu seçilir: "Sabit fiyat" ya da "Maliyetten hesapla" (malzeme ve parça + işçilik saati × saat ücreti, üzerine kâr %). Saat ücreti Ayarlar'daki işçilik saat maliyetinden gelir.
- Teklif, iş emri dökümü ve fatura belgesinde her makine ayrı kalemdir; maliyet ve kâr oranı müşteri belgesinde görünmez. İş açıklaması boşsa makine adlarıyla dolar, yazılırsa belgede "Konu" olarak basılır.
- Makine iş emirleri stok ayırmaz; maliyetten hesaplanan satırların malzeme ve işçilik maliyeti iş emrinin tahmini kârlılığına aktarılır.
- Müşteri belgelerindeki malzeme satırında yalnızca sac kalınlığı gösterilir; kalite, ebat ve plaka adedi basılmaz.
- Teklif formunda gizlenmesi gereken alanlar (ör. işletme stoğu seçilmediğinde malzeme satış fiyatı) artık gerçekten gizlenir.

1.5.28 — Makine teklifi koşulları
- Ayarlar > Belge Ayarları'nda yeni "Makine Teklifi Koşulları" alanı (her satıra bir koşul, en fazla 8).
- Makine İmalatı tekliflerinde lazer kesime özgü koşullar basılmaz; geçerlilik maddesinin altında yalnızca bu alandaki koşullar yer alır. Alan boşsa yalnızca geçerlilik maddesi basılır.
- Lazer, plazma, büküm ve hammadde teklifleri genel "Teklif Koşulları" alanını kullanmaya devam eder.

1.5.29 — Teklife özel koşullar
- Teklif formunun "Teslim ve Ödeme" bölümünde "Teklife Özel Koşullar" alanı: nakliye, kurulum gibi tekliften teklife değişen maddeler her satıra bir koşul olarak yazılır (en fazla 8).
- Yazdırılan teklifte bu maddeler Ayarlar'daki koşulların altında yer alır; teklifle kaydedilir, forma yüklenince geri gelir ve teklif detayında görünür.
- Yalnızca teslim süresi, ödeme şekli, geçerlilik veya özel koşullar değiştiğinde de "Teklifi Kaydet" değişikliği yeni teklif olarak kaydeder; değişiklik yoksa çift kayıt açılmaz.

1.5.30 — Denetim düzeltmeleri
- Tarihler her ortamda gg.aa.yyyy biçiminde kaydedilir; yeni yerel ayar verisi (ICU 79) "1.12.2026" gibi sıfırsız tarih yazdırmaz. Bu bilgisayardaki güncel Node ile kırılan testler yeniden geçer.
- Hammadde satışı teklifinde ve hızlı satış fişinde malzeme cinsi (ör. ST37) yeniden basılır; sac ebadı ve plaka adedi müşteri satırında yer almaz.
- Uzun makine listelerinde otomatik açıklama ad ortasında kesilmez ("… ve 3 makine daha"); yanlış "Konu" basılmaz, değişmemiş teklif ikinci kez kaydedilmez.
- Malzeme KG'si veya KG fiyatı değişip toplam aynı kalsa da teklif yeni kayıt olarak kaydedilir.
- Başka bir teklif yüklendiğinde önceki makine satırları formda kalmaz.
- Makine satırlarında üst sınırlar (adet 10.000, birim fiyat 100 milyon ₺, kâr %1.000) ve tüm tekliflerde 100 milyar ₺ toplam sınırı; yazım hataları kaydedilmez.
- İşçilik saati üç ondalıkla hesaplanır (0,333 saat); farklı saat ücretli satırlarda tahmini işçilik maliyeti kuruşu kuruşuna tutar.
- Yedekten gelen makine satırları ve özel koşullar doğrulanır; bozuk metinler ekranı ve baskıyı bozmaz. Lazer teklifine karışmış makine satırları yok sayılır.
- Belge arşivinde ".." gibi adlar klasör dışına çıkamaz; rapor, PDF, yedek ve WhatsApp dosya adları yerel tarihi kullanır.

1.5.31 — Kayıt güvenliği, cari ekstre ve tahsilat düzeltmeleri
- Veriler diske kaydedilemezse ekranın üstünde kırmızı uyarı şeridi kalır; "Tekrar Kaydet" ve "Acil Yedek Al" düğmeleri vardır. Yalnızca otomatik yedek alınamazsa ayrı bir uyarı gösterilir. Hatalı bir kayıt varsa uyarı o kaydı kod ve kimliğiyle gösterir; hatalı kayıt varken de ham acil yedek alınabilir.
- İş emri teslim edilirken çıkan soruda Vazgeç, Esc ve Enter iş emrini değiştirmez. Cariye borç yazmadan teslim için "Yansıtmadan Teslim Et" düğmesine ayrıca basılır.
- Cari ekstre yalnızca cariye gerçekten borç yazılmış iş emirlerini satış olarak gösterir; yansıtılmadan teslim edilen ve iptal edilen işler sahte devir veya tahsilat oluşturmaz. Satış tarihi cariye borç yazıldığı gündür.
- Ekstre satırları hareketin türünü yazar (Tahsilat, Ödeme, Alım, İptal / Düzeltme). Tedarikçi ekstresi BORÇ / ALACAK sütunlarını kullanır. Tarih aralığıyla basılan ekstrede mutabakat metni aralığın son gününü yazar.
- Excel cari listesinde bakiye durumu "Borçlu (tahsil edilecek)" / "Alacaklı (ödenecek)" olarak doğru yazılır.
- Tahsilat hatırlatması banka ve IBAN bilgisini Ayarlar > Belge Ayarları'ndan alır.
- Çekle veya fatura seçilmeden yapılan tahsilatlar en eski vadeli faturalardan düşülür; tahsilat takibinde açık fatura toplamı cari bakiyesini aşmaz.
- Fatura ve çek/senet numarası yalnızca kayıt tamamlanınca verilir; hatalı form seride boşluk bırakmaz. Alınan faturada tedarikçinin fatura numarası girilir.
- Aynı çek numarası farklı bankalarda kullanılabilir.
- Giderlerdeki Personel kartı maaş ödemelerini de toplar. İşten ayrılan personelin mevcut maaş kaydı düzenlenebilir ve ödenebilir.
- Tutar alanlarında 30.000 ve 1.500,50 gibi Türkçe yazım doğru okunur (önceden 30 ve 1,5 okunabiliyordu). Alandan çıkınca tutar 30000 / 1500.5 biçiminde gösterilir.
- Cari ve stok aramasında İ/ı/ş gibi harfler doğru eşleşir ("istanbul" İSTANBUL'u, "isik" IŞIK'ı bulur).
- Sac ağırlığında INOX, GALVANIZ, S235JR, S355J2, 304L, 316Ti gibi malzeme adları tanınır.

1.5.32 — Cari, personel ve hız düzeltmeleri
- Kayıt ve tahsilat takibi büyük veride çok daha hızlı: binlerce fatura ve hareketle kayıt yaklaşık 4 saniyeden 0,1 saniyeye indi.
- Açılışta bir ekran düzenleme adımı hata verse de veriler yüklenir ve kayıt çalışır. Yalnızca güvenlik yedeği alınamadığında açılış mesajı bunu açıkça söyler.
- Geri yükleme ve sıfırlama sonrası bilgi mesajı uygulama yeniden açıldıktan sonra görünür.
- "Tüm Cariler" sekmesi doğru vurgulanır, sekme renkleri korunur.
- Cari adı değiştirildiğinde o cariye bağlı hareket, iş emri, teklif, fatura, çek/senet ve stok kayıtlarındaki ad da güncellenir. Aynı adı taşıyan başka bir cariye dokunulmaz; basılmış faturalar eski adlarıyla kalır.
- Cari geçmişinde teklif tutarları borç gibi (+) değil, bilgi olarak gösterilir.
- "Kendi İşletmem" seçeneği yalnızca teklif müşterisi listesinde bulunur. Kendi stok ve hurda kayıtlarımız müşteriye bağlanmaz.
- Bekleyen işler listesinde iptal edilmiş iş emirleri görünmez.
- Personel kodu silinen kayıtlardan sonra tekrar verilmez.
- Avans, dönemin hak edişinden büyükse kaydedilmez; fazlası sonraki döneme avans olarak girilir.
- Ödeme kaldırılan maaşın eski ödeme tarihi silinir; yeniden ödendiğinde yeni tarih kullanılır.
- Fatura kaydından sonra form bugünün tarihi ve %20 KDV ile yeniden başlar.
- İş emri açılamazsa otomatik oluşan teklif ve numarası geri alınır.
- Vadesi boş çek/senet 01.01.1970 tarihiyle açılmaz.
- Sac alımı önizlemesindeki toplam kaydedilen toplamla aynıdır.
- Eski yedeklerdeki "1.500x3.000" gibi ebatlar 1500 × 3000 mm olarak okunur.

1.5.33 — Kayıt güvenliği ve kod düzeni
- Bir tutar alanı bozulmuşsa (geçersiz sayı) kayıt artık sessizce boş değer yazmaz; kayıt durur ve uyarı şeridi hangi kaydın bozuk olduğunu kodu ve kimliğiyle gösterir.
- Önce başlayıp geç biten bir kayıt, sonradan başarısız olan bir kaydın kırmızı uyarısını artık kapatmaz; uyarı yalnızca daha yeni bir başarılı kayıtla kalkar.
- Programın kaynak kodu konulara göre ayrı dosyalara bölündü (cari, stok, teklif/iş emri, fatura, kasa/çek, personel ...). Kullanıcı açısından davranış değişmedi.

1.6.0 — Kalemli teklif ve bilgi fişi
- Teklif formu satır satır doldurulur. Her satırda ürün veya hizmet listeden seçilir ya da elle yazılır; miktar, birim (dk, saat, adet, KG, m, m², plaka, takım, sabit) ve birim fiyat serbestçe girilir. Aynı teklifte lazer, büküm, malzeme, nakliye ve başka işler birlikte yer alabilir.
- Liste; hizmetleri, daha önce yazılan kalemleri ve stoktaki sacları gösterir. Fiyat olarak müşteriye verilen son fiyat önerilir ve değiştirilebilir. Birim değişince önceki birimin fiyatı taşınmaz.
- Stoktan seçilen satırda ayrılacak plaka ile müşteriye yazılan KG ayrı girilir. Elle yazılan satır stoğa dokunmaz. Stok kodu, alış maliyeti ve kâr teklif belgesinde görünmez.
- Anlaşılan Toplam alanına KDV dahil tutar yazılırsa teklif tam o tutara gelir, fark iskonto olarak gösterilir. Satırların toplamından yüksek tutar kabul edilmez.
- Satırlar kopyalanabilir, açıklama eklenebilir; fiyat istenirse malzeme, işçilik ve kâr oranından hesaplanır.
- Bir iş emri birden fazla sacı ayırabilir. Teslimde her sacın plaka ve KG değeri birlikte düşer, iptalde geri gelir; saclardan biri yetersizse hiçbir kayıt değişmez. Kesim / Kalan Parça işlemi her sac için ayrı yapılır.
- Eski teklifler kendi formunda açılır ve aynı şekilde basılır. Teklif detayındaki Kalemli Aç düğmesi eski teklifi yeni forma aktarır.
- Üretim ve Satış > Bilgi Fişleri: elle doldurulan, yazdırılan veya WhatsApp ile paylaşılan bilgi fişi. Fiyatlar gizlenebilir, KDV isteğe bağlı eklenir. Cari, stok ve kasayı etkilemez; mali değeri yoktur, fatura veya fiş yerine geçmez.
- Bu sürümde alınan yedek 1.5.33 ve daha eski sürümlerde açılmamalıdır; bilgi fişleri kaybolur ve kalemli teklifler doğru görünmez. Bütün bilgisayarları güncelleyin.

1.7.0 — CypNest raporundan teklif ve kalan parça DXF'i
- Teklif formundaki "CypNest PDF'inden doldur" düğmesi, CypNest'in kesim raporlarını (Single Report) okur. Bir işin bütün PDF'leri birlikte seçilir; kesim süresi, parça sayısı, plaka ve ağırlıklar toplanıp teklif satırlarına yazılır. Aynı yerleşim iki dosyada varsa bir kez sayılır.
- Malzeme için kullanılan sac (varsayılan), parça ağırlığı veya tam plaka seçilir. Uygun kalınlık ve ölçüdeki sac stoktan önerilir; malzeme müşteriden de olabilir.
- Parça adındaki kalınlık rapordakiyle tutmazsa, işin parçaları eksikse veya süre olağan dışıysa uyarı verilir. Kalınlık düzeltilince ağırlık yeniden hesaplanır; kesim süresi rapordaki değer olarak kalır, doğru süre için CypNest'ten yeni rapor alınmalıdır.
- Kalan parça düz kesime göre hesaplanır: son parçadan sonra 10 mm pay bırakılır, 100 mm'den dar kalan hurda sayılır. Ölçü değiştirilebilir. İş emrinde Kesim / Kalan Parça açıldığında bu ölçü hazır gelir; kaydetmeden önce sac ölçülmelidir.
- Stok listesinde ölçülü her sacın DXF dosyası indirilir (mm, dikdörtgen). Kalan parçayı CypNest'te plaka olarak kullanmak içindir.

1.8.0 — Teklif revizyonu, teklif takibi ve hazır kalemler
- Kayıtlı bir teklif Düzenle ile açılıp değiştirildiğinde aynı numarayla revizyon olarak veya yeni teklif olarak kaydedilir. Önceki sürümler teklif detayında görünür ve yazdırılabilir. İş emrine dönüşen teklif revize edilmez.
- Gösterge panelindeki Teklif Takibi kartı; 3 gündür cevap gelmeyen, geçerliliğine 3 gün veya daha az kalan ve süresi dolan teklifleri sayar. Süresi dolan teklif 30 gün sonra listeden düşer.
- Hatırlat düğmesi mesajı hazırlayıp WhatsApp'ı açar. Mesaj kendiliğinden gönderilmez.
- Ayarlar > Hazır Kalemler bölümünde ürün, birim ve fiyat listesi tutulur. İlk 6 kalem teklif formunda düğme olarak görünür. Fiyatta önce o müşteriye verilen son fiyat, yoksa listedeki fiyat kullanılır.
- Daha önce yazılmış kalemler öneri listesinden çarpı ile kaldırılabilir. Kayıtlı teklifler değişmez.

1.9.0 — CypNest'e sac listesi
- Stoklar ekranındaki "CypNest'e aktar" düğmesi, seçilen kalınlık ve malzemedeki sacları ve kalan parçaları CypNest'in okuduğu Excel dosyasına yazar. CypNest'te sac listesinden "Excel'den Toplu Ekle" ile açılır.
- CypNest listesinde kalınlık yazmadığı için her kalınlık ve malzeme ayrı dosyadır; stok kodu ve kalınlık levha adına yazılır.
- Yalnızca kullanılabilir adet aktarılır, iş emirlerine ayrılan saclar katılmaz. Müşteri malı saclar işaretsiz gelir. Aynı liste ikinci kez eklenirse saclar CypNest'te iki kat görünür; önce eski liste silinmelidir.
- Sac DXF'inde en X, boy Y yönündedir (1500 x 3000). Önceki sürümlerde sac yan geliyordu.
- Stok satırındaki DXF düğmesinin ve alınan faturaların görünmeyen simgeleri düzeltildi.

1.9.1 — CypNest'e DXF klasörü
- Stoklar ekranındaki "CypNest'e aktar" düğmesi, seçilen her sac için bir DXF yazar ve klasörü açar (Belgeler\AkLazerBelgeler\CypNest). CypNest'te mavi + okundan Plates Manage > Import Remnant File ile açılır. Her aktarma yeni bir klasördür.
- Adet dosya adındadır. CypNest her DXF'i 1 adet ekler; fazlası Qty sütununa elle yazılır. Kalınlık ve malzeme CypNest'te seçilir.
- Excel listesi aynı pencerede ikinci seçenektir. CypNest bu dosyayı yalnızca Microsoft Excel kurulu bilgisayarda okur.
- Teklif ve ödeme hatırlatma pencerelerindeki metni kopyala düğmeleri masaüstü programında çalışır.

1.10.0 — L şeklinde kalan sac ve malzeme kârı
- CypNest raporundan teklifte, parçalar sacın bir köşesinde kaldıysa iki kalan parça birden önerilir. İkisi de iş emrinde Kesim / Kalan Parça penceresine hazır gelir. "Kaldır" ile çıkarılır, "+ Kalan parça ekle" ile eklenir; çıkarılan parça kullanılan saca sayılır.
- Aynı pencerede sacın alış ve satış KG fiyatı görünür; malzeme kârı (%) oradan yazılır. İşaretlenirse oran sonraki tekliflerde de önerilir (Ayarlar > Malzeme Kâr Oranı ile aynı ayardır).
- Kâr yazılmazsa müşteriye verilen son fiyat, o yoksa alış fiyatı + ayardaki kâr önerilir.

1.11.0 — L şeklinde kalan sac tek parça
- Parçalar sacın bir köşesinde kaldıysa kalan sac L şeklinde tek parça önerilir ve stokta tek kayıt olur. En ve boy dıştan dışa ölçüdür; eksik köşe ayrıca yazılır. Ağırlık L alanına göre hesaplanır.
- Kesim / Kalan Parça penceresinde ve CypNest raporu penceresinde "L" kutusu vardır. İşaret kaldırılırsa parça düz dikdörtgen olur; iki ayrı parça da elle yazılabilir.
- L sacın DXF dosyası L şeklindedir, eksik köşe sağ alttadır. CypNest Excel listesi yalnızca en ve boy taşıdığı için L sac o listeye yazılmaz.
- CypNest raporunda L sac kendiliğinden seçilmez, Sac listesinden seçilir. L sacın üzerine dizilen işte kalan parça elle yazılır.
- Parça adı "1.5mmx48x48" gibi yazıldığında da kalınlık okunur; rapordaki kalınlıkla uyuşmazsa uyarı çıkar.

1.11.1 — Küçük düzeltmeler
- Onay pencerelerinde işe yaramayan "Diğer Seçenek" düğmesi artık görünmez.
- CypNest raporunda müşterinin stoktaki sacı seçilince malzeme KG toplamı ve "Müşteriye yazılacak" seçeneği görünmez; malzeme zaten ücretlendirilmiyordu.
- Stokta aynı ölçüde L sac varsa CypNest raporu penceresi bunu her zaman hatırlatır; rapor L sacı da düz 1500 x 3000 yazar.
- L sac seçilince kalan parça yazılmazsa sacın tamamının kullanılmış sayılacağı pencerede yazar.

1.12.0 — İş takibi ve teslim fişi
- İş emrine teslim tarihi yazılır. Teklifteki "5 iş günü", "1 hafta" gibi teslim süresinden kendiliğinden hesaplanır (hafta sonu atlanır, resmi tatiller hesaba katılmaz); İş Takibi penceresinden değiştirilir.
- İş Emirleri listesinde Teslim sütunu ve Geciken, Bugün yetişecek, Hazır düğmeleri vardır. Geciken ve bugün yetişecek işler gösterge panelinde ve zil bildirimlerinde de görünür.
- Yeni "Hazır" aşaması: iş bitti, müşterinin alması bekleniyor. Stok ayrılmış kalır; cari borcu ve stok düşümü teslimde yapılır. Gerekirse iş yeniden Üretimde aşamasına alınır.
- Gerçek makine süresi İş Takibi penceresine yazılır ve teklifteki süreyle karşılaştırılır. Müşterinin fiyatını değiştirmez, işin maliyetini ve kârını düzeltir.
- Teslim fişi: parça adları ve adetleri CypNest raporundan hazır gelir, değiştirilebilir, fiyat yazmaz, imza yeri vardır. Fatura veya sevk irsaliyesi yerine geçmez. Bu sürümden önce hazırlanan tekliflerde parça listesi bulunmaz, adlar elle yazılır.
- Önceki sürümler "Hazır" aşamasını tanımaz. Aynı veriyi kullanan bütün bilgisayarlar güncellenmelidir.

1.12.1 — Küçük düzeltmeler
- CypNest raporunda iki satıra bölünen uzun parça adlarının ortasına boşluk girmez; teslim fişinde ad doğru yazılır. Daha önce kaydedilen tekliflerdeki adlar değişmez.
- CypNest raporu penceresinde sac stoktan seçilmediyse, kalan parçanın stoka kaydedilmeyeceği yazar.

1.12.2 — Sürüm kontrolü
- Program yeni sürümü artık kendi GitHub sayfasından kontrol eder; eski web adresi kullanılmaz. Güncelleme yine kendiliğinden kurulmaz.
- 1.12.1 ve önceki sürümler yeni sürümü göremez; bu bilgisayarlara bir kez elle kurulmalıdır.

1.13.0 — CypNest PDF'leri saklanır
- CypNest'ten yüklenen PDF'ler, teklif kaydedilince Belgeler > AkLazerBelgeler > CypNest Raporlari klasörüne kopyalanır. Asıl dosya sonradan silinse de kopyası kalır; aynı PDF bir kez saklanır.
- Teklif detayında ve iş emrinin Bağlantılar penceresinde PDF'i açan düğme ve parça listesi vardır.
- Önceki sürümlerde yüklenen PDF'ler kendiliğinden eklenmez. PDF'ler programın veri yedeğine girmez; bilgisayar değiştirirken AkLazerBelgeler klasörünü de kopyalayın.

1.14.0 — Sade kelimeler ve kolay düzen
- Menüde Operasyon yerine Üretim ve Satış, Finans yerine Para İşleri, Gösterge Paneli yerine Ana Sayfa, Denetim Geçmişi yerine Yapılan İşlemler yazar. Matrah, Brüt Kâr, Marj, Fason, Rezerve, Puantaj, Keşideci ve Lehtar gibi kelimeler de sade karşılıklarıyla değişti.
- Her sayfanın adı menüdeki adıyla aynıdır. Küçük yazılar büyütüldü.
- Tarih süzgeci arama kutusunun yanında bir düğmedir. İş emri satırındaki düğmelerin adı yazar, stok listesi ekrana sığar.
- Cari sayfasındaki teklif, iş ve fatura satırlarında Aç düğmesi vardır. Teklif detayından iş emri de açılır.
- Kayıtlar ve hesaplamalar değişmedi.

1.15.0 — Sade teklif ekranı
- Teklifte önce müşteri seçilir. Satırlar yazılırken toplam kendiliğinden çıkar; Teklifi Hesapla düğmesi yalnızca eski tek işlik formlarda kaldı.
- İskonto yerine İndirim, kalem yerine satır veya iş yazar; belgelerde de böyledir. Ayarlar'daki Hazır Kalemler bölümünün adı Hazır İşler oldu.
- Pazarlıkla Anlaşılan Tutar (eski adı Anlaşılan Toplam) indirim ve KDV ile aynı satırdadır. İndirim satırı özette yalnızca indirim varken görünür.
- Teklif satırlarında fiyatlar virgülle görünür (42,5).
- Tek sayfaya sığan listelerde sayfa düğmeleri çıkmaz.
- Pencerenin üstündeki menü Türkçedir. Yarım kalan formu silebilen Yenile (Ctrl+R) komutu kaldırıldı.
- Kayıtlar ve hesaplamalar değişmedi.

1.15.1 — Tam denetim düzeltmeleri
- Fatura tutarı yazarken bozulmaz. Kasa hareketi, KG, ölçü ve adet kutularında 1.500 bin beş yüz, 1.500,50 bin beş yüz buçuk olarak okunur.
- Yeni fatura, stok ve cari pencereleri boş açılır; vazgeçilen formdan bilgi kalmaz. Vade, fatura tarihine göre kendiliğinden değişir.
- Fatura tahsilatında, faturaya bağlanmadan alınmış para düşülür ve yalnızca kalan borç önerilir.
- Plaka ağırlığındaki yarım kuruşluk yuvarlama yüzünden boştaki sacın satılamaması veya kesilememesi giderildi.
- Kesimden stoğa dönen kalan parçanın değeri işin sac maliyetinden düşülür; kesim geri alınınca eski maliyet döner.
- Reddedilen teklif Yeniden Aç ile, işe dönmüş teklif Aynısından Yeni Teklif ile kullanılabilir.
- Bekleyen Ödeme kartı ödenmemiş bütün maaşları gösterir. Excel ve yazdırma, listedeki sırayı izler.
- Yedek olmayan dosya geri yüklenmez. Eski yedek temizliği yalnızca programın kendi yedeklerini siler.
- Bildirimler listedeki düğmelerin üstünü kapatmaz.

1.16.0 — Aylık Çalışma
- Raporlar > Aylık Çalışma: seçilen ayda kaç dakika kesim yapıldığı, müşterilere göre süre ve satış, ortalama dakika fiyatı.
- Hazır ve teslim edilmiş işler sayılır. Gerçek süre yazıldıysa o, yazılmadıysa teklifteki süre kullanılır.
- İş emri olmadan kesilen faturaların kesim dakikaları da eklenir; faturası kesilmiş iş iki kez sayılmaz.

1.17.0 — Dört adımlı iş akışı
- Her iş dört adımdan geçer: Fiyat verildi, Onaylandı, Kesildi, Teslim edildi. Beklemede, Üretimde ve Hazır adları kaldırıldı.
- İş emri satırındaki Kesildi veya Teslim Et düğmesi sıradaki adımı açar. Kesildi derken lazerin gerçek dakikası da yazılabilir.
- Listenin üstündeki düğmeler her adımda kaç iş olduğunu gösterir. Fiyat verildi düğmesi cevap bekleyen teklifleri açar.
- Satırdaki Bağlantılar düğmesi kaldırıldı; aynı pencere iş emri numarasına basınca açılır.
- Yanlış basılan Kesildi adımı Onaylandı'ya geri alınabilir. Eski kayıtlar aynen çalışır.

1.18.0 — Müşteriye giden hesap ekstresi
- Cari hesap ekstresi telefonda okunacak büyüklükte yazılır; kalan borç üstte, banka hesabı tablonun altında öne çıkar.
- Hareket numarası, işlem saati, cari kodu ve %0 KDV yazısı müşteriye giden ekstreden kaldırıldı. İş emri ve fatura numarası durur.
- Banka hesabı yalnızca müşterinin borcu varsa yazılır.
- Ayarlar'da boş bırakılan e-posta ve web sitesi hiçbir belgede görünmez. Vergi dairesi, vergi numarası da yazılıysa çıkar.
- Ekstre WhatsApp'tan gönderilirken hazır mesajda kalan borç da yazar.

1.19.0 — Yazdır düğmesi
- Listelerdeki yazdır düğmesi büyüdü ve ne yapacağını üstünde yazıyor: seçim yoksa Listeyi Yazdır, birkaç kayıt seçiliyse Seçilenleri Yazdır.
- Cariler'de tek müşteri seçilince düğme Ekstre Gönder / Yazdır olur ve maviye döner. İş emri ve faturada da seçilen belgenin adı yazar.

1.20.0 — Sarf Takibi
- Üretim ve Satış > Sarf Takibi: değişen nozul, koruma camı, seramik ve gaz tüpleri tek düğmeyle kaydedilir; son yazılan fiyat ve ölçü hazır gelir.
- Program iki değişim arasında biten kesimlerin dakikasını toplar, her sarfın ortalama ömrünü gösterir. İlk kayıt sadece başlangıçtır.
- Seçilen ayın sarf harcaması, kesim dakikası başına sarf ve kafa saca değdiği için giden nozullar görünür.
- Bu kayıtlar kasa, cari, stok ve giderleri etkilemez. Alışlar eskisi gibi fatura veya gider olarak girilir.

1.21.0 — Onay bekleyen işler
- Fiyat verilen, cevabı beklenen teklifler İş Emirleri listesinde Fiyat Verildi olarak görünür.
- Satırdaki Onayladı düğmesi iş emrini açar, Vazgeçti düğmesi teklifi Reddedildi yapar. İkisi de önce sorar.
- Teklif sayfasındaki yeşil düğme iş emri açmadan önce müşterinin onaylayıp onaylamadığını sorar; sadece fiyat verildiyse teklif olarak kaydeder.
- Yeniden açılan teklifler de cevap bekleyenler arasında sayılır.

1.22.0 — Aylık Kâr ve tekrar eden giderler
- Raporlar > Aylık Kâr: ayın satışından sac ve malzeme ile dükkân giderleri düşülür; kalan para veya masrafı çıkarmak için gereken iş görünür. Tutarlar KDV hariçtir.
- Kira, elektrik, maaş gibi her ay ödenenler bir kere yazılır. Günü yaklaşınca veya geçince Ana Sayfa hatırlatır.
- Ödendi düğmesi gider penceresini dolu açar; kasadan para ancak kaydedince düşer. O ay ödeme yoksa Bu ay yok seçilir.
- Kasadan ödenmeyen paylar (örneğin makinenin yıpranma payı) yalnızca kâr hesabına katılabilir.
- Sacın kilo maliyeti yazılırsa, maliyeti girilmemiş kilolu satırlar bu fiyattan hesaba katılır.
- Alış faturaları kendiliğinden gider sayılmaz; oksijen, tamir gibi alışlar için Gider Say seçilir.
- İşlerin makine ve işçilik maliyeti bu sayfada ayrıca düşülmez, çünkü giderlerin içindedir.

1.23.0 — Program açıkken kayıt alma
- Belgeler > AkLazerBelgeler > Gelen Kayitlar klasörüne bırakılan kayıt dosyaları (.json) sol alt köşede gösterilir. İşle denmeden hiçbir şey kaydedilmez.
- Kart ne yazılacağını ve carinin önceki ve sonraki hesabını gösterir. İşlemeden önce yedek alınır; bir dosyadaki işlemlerin ya hepsi yazılır ya hiçbiri.
- Açık pencereler ve yarım kalan formlar silinmez.
- Yapılabilenler: cari açma, teklif, iş emri, kesildi, teslim, tahsilat, ödeme, gider. Silme yapılamaz.
- Aynı kayıt iki kere işlenmez. Toplamı veya cari hesabı tutmayan kayıt, nedeni yazılarak geri çevrilir.
- İşlenen dosyalar Islendi, reddedilenler Reddedildi klasörüne taşınır.

1.23.1 — Gelen kayıtlara eski borç
- Programdan önce kalan borçlar da (müşterinin bize, bizim tedarikçiye) program açıkken kartla kaydedilir. Yalnızca cari hesabı değişir; kasa ve banka değişmez.

1.24.0 — Gelen kayıtlar sormadan işlenir
- Ayarlar sayfasında Veri Yedekleme bölümündeki "Doğru olanları bana sormadan işle" seçilirse gelen kayıtlar kendiliğinden yazılır. İlk kurulumda kapalıdır.
- Hatalı kayıtlar, borçtan fazla ödemeler ve yazılamayan kayıtlar yine kartla sorulur. Her kayıttan önce yedek alınır, işlenen kayıt ekranda haber verilir.
- Ekranda yazı yazılırken veya başka bir kayıt sürerken bekler.

1.25.0 — Alacak Takibi
- Para İşleri > Alacak Takibi: size borcu olan herkes tek listede; faturasız işler ve eski borçlar da görünür. Ödemeler en eski borçtan düşülerek kaç gündür beklediği hesaplanır.
- "Söz verdi" ile ödeyeceği gün yazılır. Günü gelince veya geçince Ana Sayfa hatırlatır; ödeme girilince söz kendiliğinden kapanır.
- 30 günden (müşterinin vadesi varsa vadesinden) eski borçlar da Ana Sayfa'da görünür. Hatırlatılan müşteri 7 gün tekrar çıkmaz.
- "Hatırlat" cari hesap ekstresini açar; WhatsApp düğmesi PDF'i mesaj yazmadan hazırlar. PDF'i sohbete siz bırakırsınız.
- Tahsilat Takibi sayfasındaki faturalar aynı sayfanın altında durur.

1.26.0 — Aylık KDV
- Raporlar > Aylık KDV: ayın satış KDV'si, alış KDV'si, önceki aydan devreden ve ödenecek tutar faturalardan, hızlı satışlardan ve giderlerden hesaplanır.
- "Alış KDV'si ekle": borcu zaten yazılmış bir alışın yalnız KDV'sini yazar; cari, kasa ve stok değişmez. Aynı numaralı belge iki kere sayılmaz.
- Muhasebecinin söylediği devreden KDV yazılırsa hesaplananın yerine o kullanılır.
- KDV'li olup faturası girilmemiş işler ayrıca gösterilir, toplama katılmaz. Rakam bilgi içindir; beyannameyi muhasebeci hesaplar.
