# yasinchelenk.com

Üç parça:

1. **Kişisel site** (`/` Türkçe, `/en` İngilizce): Yasin Çelenk'in tek sayfalık özgeçmiş sitesi; hakkımda, deneyim,
   eğitim/sertifikalar, uzmanlık ve iletişim formu.
2. **Site Yönetimi** (`/admin`): kişisel sitenin tüm içeriğini düzenler (metinler TR/EN, fotoğraf, CV, iletişim bilgileri,
   bölüm sırası/görünürlüğü/menü, özel bölümler, renkler ve yazı tipi), gelen mesajları ve yedekleri gösterir.
   Operasyon panelinden tamamen ayrıdır: kendi hesabı ve kendi veri dosyası vardır.
3. **Operasyon paneli** (`/panel`): boğaz/liman acenteliği için operasyon ve muhasebe yazılımı (yerel şartnameye göre).
   Sitede bağlantısı yoktur. Firmaya özel her şey (ad, antet, kaşe, altbilgi, mail renkleri, alıcılar, DA ayarları)
   panelde **Firma Ayarları**'ndan değiştirilir.

PHP 8.4+, framework ve Composer bağımlılığı yok. Veritabanı SQLite (`storage/panel.sqlite`, ilk istekte kurulur,
sonraki şema/veri değişiklikleri `app/panel/core/db.php` → `panel_migrations()` ile sürümlenir).
Gerekli PHP eklentileri: `pdo_sqlite`, `mbstring`, `iconv`, `curl`, `openssl`, `fileinfo` (`zip` varsa kullanılır, yoksa yerleşik zip yazıcısı devreye girer).

## Çalıştırma

```bash
php -S localhost:8000 -t public public/index.php
```

Hata ayrıntılarını görmek için sunucuyu `APP_DEBUG=1` ortam değişkeniyle başlatın (PowerShell: `$env:APP_DEBUG='1'`).

- Site: http://localhost:8000 ve http://localhost:8000/en
- Site Yönetimi: http://localhost:8000/admin — kullanıcı `yasin`; şifre ilk açılışta rastgele üretilip
  `storage/site/admin-password.txt` dosyasına yazılır. Hesap sekmesinden şifre değiştirilince dosya silinir.
  Şifreyi unutursanız: `php bin/site-admin.php yasin 'YeniSifre123'`
- Panel: http://localhost:8000/panel — ilk hesap, `storage/panel-kurulum-kodu.txt` dosyasındaki kurulum koduyla
  "Kayıt ol" ekranından açılır (yönetici olur). Komut satırından da açılabilir:

```bash
php bin/create-user.php ayse 'GucluSifre123' "Ayşe Yılmaz" --admin   # kullanıcı ekle / şifre sıfırla
```

### Gizli ayarlar (.env)

Kök dizindeki `.env` dosyası repoya girmez. Mail gönderimi için:

```
SMTP_HOST=mail.ornek.com
SMTP_PORT=587
SMTP_SECURE=tls          # tls | ssl | none
SMTP_USER=ops@ornek.com
SMTP_PASS=...
MAIL_FROM=ops@ornek.com           # geçiş/iş maili, SP1
MAIL_ACCOUNT=account@ornek.com    # armatöre Final DA
# MAIL_OUTBOX=1                   # geliştirme: göndermek yerine storage/outbox'a .eml yaz
```

SMTP tanımlı değilse mail pencereleri gönderimi kapatır ve eksik ayarları gösterir.

## Panel sekmeleri

**Tarihler**: panelin ve Chartering Desk’in her sekmesinde tarih **DD-MM-YYYY** (saatli: DD-MM-YYYY HH:MM) yazılır. Tarih alanları (`core/datefield.js`) elle yazılır — 12-11-2026, 12.11.26, 12/11 (bu yıl), 121126, 12-11-2026 1430 — ve odaklanınca takvim açılır (gün seçilir; saatli alanda seçilen günün saati seçili gelir, hemen yazılır; Esc yalnızca takvimi kapatır). Sunucu da DD-MM-YYYY’yi kabul eder; veritabanında tarihler `YYYY-MM-DD` kalır. Resmî Türkçe belgeler (talepname, Ek-1, geçiş maili, DA / hesap dökümü) ve Fleet’in Excel aktarımı kendi biçimlerini korur.

| Sekme | İçerik |
|---|---|
| Positions | Canlı gemi panosu (kategori grupları, SP1/SNT/HG ışıkları, To Do, 168 saat demir sayacı, silinenler); geçiş maili, iş maili, POLICE SP1, talepname |
| Tasks | Gemi bazında yapılan işler; DA'ya aktarma/onay, debit, geçmiş tarihli iş uyarısı |
| Transits | Boğaz geçişleri ve resmî ödeme durumu; dönüş hakkı / sağlık hakkı / mahsup kural motoru |
| Vessels, Customs, Cash, Supply | Gemi sicili; antrepo (49 gün); kasa defteri; yağ/yakıt/su ikmalleri |
| Petitions | Dilekçe şablonları (blok editörü), tedarikçiler, barçlar, Ek1, hazırlanmış talepnameler (PDF/ZIP) |
| Tariffs | Fiyat listesi; dönemli tarifeler (kademeler, değer grupları, fener matrisi, römorkör, ekstra kalemler) |
| Dues & Payments | KEGM/HSSGM tahakkukları (yapıştırarak), ödeme işareti → Transits, tersane indirimi, fener muafiyeti, Mahsup, Refunds |
| Final DA | DA numaraları, kuyruk, açık DA'ler, hazırlama editörü (tahakkuk + tarife + ekstra kalemler), TCMB kuru, PDF + XLSX, armatöre mail, Invoices |
| Account | Gönderilmiş DA'ların muhasebe kopyası (USD/EUR/TL), kontrol ve PDF |
| History | Tüm değişiklikler, filtreler, geri alma, eski kayıtları temizleme |

## Chartering Desk (`/chartering`)

Operasyon panelinden ayrı sayfa (kendi kabuğu `public/assets/panel/chartering/app.js`, şablon `templates/chartering/shell.php`).
Aynı kullanıcı hesapları ve oturum; giriş ekranında kayıt yoktur, panelin sekmeleri/markası görünmez. Panelde hesap menüsünde
"Chartering Desk ↗" bağlantısı vardır. Paneldeki Vessels kayıtları Chartering'de kullanılmaz: gemiler Chartering'in kendi
**vessel profile** kayıtlarıdır (`ch_vessel_profiles`).

**Chartering Desk'ten kayıt:** giriş ekranında "Create account" vardır (ilk kurulum hariç). Buradan açılan hesap `origin = chartering`
olarak işaretlenir, onay bekler ve sayfasız açılır; yönetici panel → Users'ta (veya Chartering Desk → hesap menüsü → Users) onaylar,
onaylayınca sayfa seçimi açılır. Bu hesaplara sunucu yalnızca `ch-*` sayfaları verir ("hepsi" seçilse bile), yönetici yapılamaz,
`/panel` açıldığında `/chartering`'e yönlendirilir; giriş ekranı ve bu hesaplar panelin firma bilgisini ve sayfa adlarını almaz.
Kayıt kodu ve onay ayarı panelle ortaktır (Firma Ayarları → Hesaplar).

Yalnızca `ch-*` sayfalarına yetkili bir kullanıcı (ör. broker'a açılan hesap) panelin hiçbir API'sine erişemez —
"her oturum okuyabilir" uçları dahil; yalnızca `/api/chartering/*`, oturum ve canlı akış (canlı akışta da yalnızca
Chartering değişiklikleri, panel kullanıcıları listelenmez). Kullanıcı yönetimi: panel → Users → sayfa yetkileri.

**History, geri alma ve notlar Desk'te:** Chartering Desk'te **History** sekmesi, tablolarda sağ tık "Undo last change" /
"Show changes" / not ekleme ve Ctrl+Z (sekmedeki son değişikliğim) vardır. Geçmiş ve notlar panelle ortak tablolardadır
(`/api/gecmis*`, `/api/notlar`); yalnızca Chartering'e yetkili kullanıcıya bunlardan yalnızca yetkili olduğu Chartering
sayfalarının bölümleri gelir (`entity_visible()`, `core/history.php` — bölümün sayfası `entity_define` → `page`'den): panelin
geçmişi, notları ve veritabanı boyutu görünmez, panel kaydı geri alınamaz, not yazılamaz. Desk'in History'si (`?ch=1`) yönetici
için de yalnızca Chartering bölümlerini listeler; "clear old…" (tüm geçmişi siler) Desk'te yalnızca tek başına Desk kurulumunda çıkar.

| Sekme | İçerik |
|---|---|
| Market | Özet şeridi (BDI, en çok değişen segment, İstanbul VLSFO/MGO, EUA, TCMB USD/TRY), Baltic endeksleri ve TC kazançları (günlük form veya rapor paragrafını yapıştırarak), trip charter rate'leri (satır yapıştırma, segment sekmeleri, Türkiye/Akdeniz/Karadeniz filtresi, bölge kısaltma ipuçları), 1 yıllık period ve route TC, bunker fiyatları ve spread'ler, grafikler (çizgi + tablo görünümü), haftalık yorumlar, haber linkleri, yaklaşan işler (laycan, notice, time bar, hire — Fixtures → Deadlines'tan). **Data sources** (Market → Data sources): HandyBulk adaptörleri sunucuda çalışır — fetch → parse → doğrula → upsert → import log (`app/panel/lib/handybulk_fetch.php`, `handybulk_parse.php`, `modules/chartering_sources.php`). Her istekten önce robots.txt (yasak veya okunamıyorsa istek yok), `ChartDesk/1.0 (+<site.url>/chartering[; CHARTDESK_CONTACT])` User-Agent, istekler arası ≥ 5 sn, 12 saat önbellek (`storage/cache`, git’e girmez), 20 sn zaman aşımı, en fazla 2 tekrar (2 / 4 sn). Yalnızca sayılar ve yapılandırılmış alanlar saklanır (source = handybulk, source_url, as_of_date, fetched_at, import_run_id); elle girilen değerler ezilmez, farklar, makullük dışı değerler ve önceki gün + değişim tutarsızlıkları Review listesine düşer. Site biçimi değişirse hiçbir şey yazılmaz (“Format changed”), elle giriş ve yapıştırma her zaman çalışır. Şu an: Baltic Dry Index (günlük endeks ve TC değerleri, bir kerelik aylık arşiv içe aktarma) ve Ship Bunker (liman başına VLSFO / MGO / HSFO — yakıt sütunları tablo başlığından okunur, bilinmeyen tür `extra` alanına; “Global Average” satırı `is_average`; liman adı Ports’taki “Istanbul (Ambarlı)” gibi kayda bağlanır, bulunamazsa Review’de “Unmapped name”). Dashboard’daki değerlerde “HandyBulk · as of …” rozeti (24 saatten eski çekimde sarı); Voyage Estimator → Costs → “From market” son kullanılan limanı başa alır. Ship Charter Rates: segment bölümlerindeki trip satırları (segment bölüm başlığından; via 0..n, `+ $… BB`, `$` olmasa da) ve period satırları (süre → ay) `ch_charter_rates`’e (`kind` = trip / period), haftalık rota tabloları (“Week 44”, başlıklar tablodan) `ch_tc_rates` route olarak o haftanın cuması tarihiyle (`week`, `week_year`), 1 yıllık TC tablosu `ch_tc_rates` period olarak. Bölgeler `lib/handybulk_normalize.php` sözlüğüyle Knowledge Base kısaltmalarına çevrilir (Continent → Cont, East Coast South America → ECSA, Far East → FEAST …; parantezdeki kısaltma esas, küçük yazım hataları düzeltilir: Philippinnes → Philippines); tanınmayan ad olduğu gibi kaydedilir ve Review’de koda eşlenir (eşleme `ch_region_aliases`’e yazılır, kayıtlı satırlar da güncellenir; Data sources → Region mappings). BDI weekly reports: BDI sayfasındaki haftalık yorumlar (tarih + kalın segment başlığı) cümle cümle okunur, cümle metni saklanmaz — her gemi geçişi (“A 64,000 DWT ultramax bulk carrier … at approximately $36,000”, “82K”, “$1 million” / “$1,250,000 BB”, “from … to”, “back to”, round voyage / short period) `ch_market_fixtures`’e (report_date, segment, DWT, open, via, to, type, rate, BB), Baltic rota değerleri (C3, C5 USD/t; C5TC, P5TC USD/day; open / close / single) `ch_route_rates`’e yazılır; BDI geçmiş içe aktarma aynı sayfadan bunları da alır. Dashboard’da “Reported fixtures & Baltic routes” kartı; Voyage Estimator’da “Market comparables” (segment DWT’den, açık bölge ilk ballast bacağının “From”undan veya yükleme limanından — Ports’taki ülkeye göre bölgeler; son 30 günün charter rate ve fixture’ları, medyan / ortalama / aralık, “Use median as TC alternative”); Tonnage & Cargo → Matching’de her pozisyon için “Market” sütunu (segment + açık bölgenin son 30 gün medyanı, yoksa segmentin tamamı). Dry Bulk Shipping News: sayfada başlık ve haber başına link yok (RSS beslemesi de boş), bu yüzden yalnızca tarih + o günkü haber sayısı + ay sayfası linki tutulur (`ch_hb_news`, metin yok); Dashboard → News & notes’ta tıklanınca handybulk’ta açılır, ilk içe aktarmadan sonra gelen günler “new”. Chartering Lessons: başlık + link (`ch_hb_lessons`, anahtar url), başlıktaki anahtar kelimelerle 15 kategori (Laytime & Demurrage … Other; Knowledge Base’de ✎ ile değiştirilir, elle seçilen korunur), sayfalama varsa “next” takip edilir; Knowledge Base → handybulk lessons bu tabloyu gösterir (boşsa site haritasından üretilmiş statik liste), yeni dersler “new”. Sözlükte her terim için ders önerileri (kısaltma veya açılım başlıkta geçiyorsa) — ✓ ile bağlanır, ✕ ile bir daha gösterilmez (`ch_kb_term_links`). SF önerileri: “Stowage Factor” derslerinde “Suggest SF” yalnızca o ders sayfasını aynı kurallarla çeker ve sadece sayısal SF değerlerini + birimi okur (cbm/mt, cuft/lt → cbm/mt); öneriler Knowledge Base → Stowage factors’ta Accept ile tabloya yazılır (orta değer + aralık + ders linki), kabul edilmeden hiçbir şey yazılmaz (`ch_kb_sf_suggestions`). Bekleme (5 sn aralık) nedeniyle tekrar denenen istekler import log’a yazılmaz. İsteğe bağlı günlük çekim varsayılan olarak kapalı: açılırsa saatlik cron `php …/public_html/bin/handybulk-scheduled.php`. Testler: `php bin/handybulk-tests.php` (gerçek sayfa kopyaları `tests/__fixtures__/handybulk/`, git’e girmez — varsa yapısal testler de çalışır). |
| Position Monitor | İzleme listesi (Fixed / Open / Ballasting / At port / Waiting / Watchlist), canlı AIS (Pelyr veya aisstream.io, sunucu tarafında), elle konum ve ETA ("manual" rozeti), son konum yaşı (6 s / 24 s eşikleri), Fleet’teki gemiler için liman çağrısı ve acente (iletişim tuşlarıyla), AIS varış/ETA ve kendi ETA'mız, harita (Leaflet + OpenStreetMap, isteğe bağlı OpenSeaMap; gemi türüne göre renkler ve lejant — kuru yük yeşil, konteyner mavi, tanker kırmızı, yolcu pembe, römorkör/servis turuncu, balıkçı sarı, gezi mor, bilinmeyen gri; tür gemide yazılı türden, yoksa AIS kodundan; limanlar içi boş gri, demir yerleri, 24/72 saatlik iz), "laycan'a yetişir mi?" aracı; konum geçmişi 90 gün. **Alerts** (`chartering/engine/alerts.js`; migration 134): hız düşüşü (son SOG, geminin son 24 saatteki seyir hızı ortalamasının (SOG > 3 kn, en az 3 konum) eşiğin altında; demirde / bağlıyken uyarı yok), AIS ETA’nın ileri kayması (önceki AIS ETA ve değiştiği an saklanır), uzun süre konum gelmemesi (fixed / ballast / open / at port / waiting grupları) ve bizim ETA’nın laycan’ı kaçırması; listede “Alerts” kolonu ve “⚠ n vessels with alerts” özeti, eşikler “Alert settings”ten (varsayılan %20, 12 saat, 24 saat; tarayıcıda saklanır). **Vessel events** (`chartering/engine/vesselevents.js`; migration 135, `ch_watch_events`): gemi başına ETA / ATA / EOSP / NOR / ETB / ATB / ETC / ATC / ETC/S / ATC/S / ETS / ATS / ETD / ATD / COSP (veya serbest kod) + liman + tarih-saat (liman yerel saati LT ya da UTC) + not; listede “Events” kolonu son gerçekleşeni (yeşil) ve sıradaki tahmini (mavi) gösterir, tıklanınca o geminin kayıtları açılır; üst çubuktaki “Vessel events” tüm gemilerin kayıtlarını aranabilir listede açar. Aynı limanda karşılığı girilen tahmin “done” (ETB → ATB, ETC/S → ATS / ATD, ETA → ATA / EOSP / NOR / ATB), aynı kod ve limanla yeni girilen tahmin eskisini “revised” yapar, zamanı geçmiş ve karşılığı olmayan tahmin “overdue”. LT, Ports’taki saat dilimiyle UTC’ye çevrilip sıralanır (karşı saat yanında gösterilir). “Copy as text” e-posta satırı üretir: `BOSTON TRADER ATS MURMANSK 22.11.2026 1400 LT – pilot off 1430`. Gemi silinince olayları da silinir (History ile geri alınır). Test: `php bin/watch-events-tests.php` ve chartering/tests (`vesselevents.test.js`) |
| Tonnage & Cargo | Broker e-postasından pozisyon ayrıştırıcı (bir e-postada birden çok gemi; tahmin edilen alanlar sarı, okunamayanlar kırmızı), aynı gemi tekrar gelince güncelleme + eski open'ların geçmişi; cargo order ayrıştırıcı ve kayıtları; eşleştirme (ballast mesafesi → laycan'a varış, intake ve CP min, LOA/beam/air draft, gear/grab, varsayımlarla hızlı TCE, puan ve yeşil/sarı/kırmızı; "Estimate →" ile Voyage Estimator'da açılır); kendi mesafe matrisi (`ch_distances`, eşleştirme satırından da girilir) |
| Voyage Estimator | Çok bacaklı itinerary (deniz / yükleme / tahliye / bunker / kanal / boğaz / hava), intake (DWT / hacim / draft / CP; bağlayan kısıt), bunker + ECA + EU ETS, net navlun, TCE, breakeven ve hedef TCE için navlun, sensitivity, kayıtlı estimate'ler, karşılaştırma, PDF/Excel/e-posta metni; teknik bilgiler gemi profili olarak saklanır, Market'teki son bunker fiyatları tek tıkla; deniz bacağında iki liman ve mesafe yazıldığında mesafe ortak matrise kaydedilir (Ports → Distances, Tonnage & Cargo ile aynı; değişiklikler History'de), aynı çift sonra otomatik gelir — Türkçe harf / aksan farkı önemsiz (Aliağa = ALIAGA); Itinerary → “Saved distances”; yükleme / tahliye limanının ülkesi ve önümüzdeki 120 gündeki bayramları; **Netpas Tramper’dan eklenenler:** üstteki mod çubuğunda *Voyage estimate / TC relet / Cargo relet* (relet’ler `tabs/ch-relet.js`, aynı `ch_estimates` tablosunda `kind` ile); otomatik deniz rotası — bacakta **Route ▾** (en kısa / ECA yakıt fiyatına göre maliyet-optimum / ECA milini en aza indiren) ve **Get distances (F9)** tüm bacaklar için mesafe + ECA mili + geçilen boğaz/kanallar, Suez / Panama / Kiel seçimi, “Marmara = Med ECA” anahtarı; limanların ECA ve EU/EEA işaretleri Ports’taki koordinat ve ülkeden (rota ağı Eurostat marnet 20 km, `vendor/searoute/`, ilk kullanımda yüklenir; ECA alanları `engine/eca.js`’te yaklaşık çokgenler, Norveç Denizi ve Kanada Arktik ECA’ları 1 Mart 2027’den); ECA’da ana makine yakıtı MGO veya ULSFO (scrubber’lı gemi HSFO’ya devam eder) ve limanın ECA içinde olması; Custom 1–3 hız profilleri; bir seferde birden çok yük (kendi kiracısı, navlunu, komisyonları, navlun vergisi; liman günlerine ve DWT’ye eklenir); kiralık gemi kirası (Hire/day + komisyon → kira sonrası kâr ve kira dahil başabaş navlun); Freight simulator (hedef TCE / günlük kâr / toplam kâr → her yükün gereken navlunu, ortalama veya yüklü mile göre dağıtım, “freight fixed” yükler değişmez); sefer takvimi (başlangıç saatinden her limanın varış/kalkışı, limanın yerel saatiyle); Bunker plan (başlangıç ROB’u, limanlarda ikmal, ortalama / FIFO fiyatlama, “yakıt yetmiyor” uyarısı, ROB at load); Full vs eco hız karşılaştırması; CO₂, EEOI ve FuelEU Maritime (GHG yoğunluğu, uyum bakiyesi, ceza; AB 2023/1805 varsayılan faktörleri); rota haritası (Leaflet); kalem kalem masraflar (survey, liner-term, mürettebat primi, war risk, overage AP, H&M ek primi); SATPM katsayısı 14/11, serbest metin terimler normalize edilir; **gemi GT / NT** (tonnage certificate; gemi profiliyle saklanır) ve **Port D/A** — yükleme / tahliye satırında “D/A ▾” ile acentenin PDA kalemleri: götürü, per GT, per NT, per GT per day, per NT per day, per day, per ton cargo (`engine/voyage.js` → `portDa`); “per day” kalemleri o limandaki rıhtım (çalışma) günü ya da limandaki tüm günle, varsayılan başlamış tam gün (agent “not prorated”), isteğe bağlı oransal; satırlar varsa Port costs = toplam (salt okunur), sefer günleri değişince kendiliğinden güncellenir; GT / NT girilmemişse uyarı |
| Fixtures | Recap e-postasından fixture kaydı (voyage / TCT / period / COA; tahmin edilen alanlar sarı), FX-YYYY-NNN referansı, durum akışı (negotiating → on subs → fixed → … → closed), laycan / fixture tarihine göre post-fixture kontrol listesi (sorumlu, vade, not, belge linki), ETA notice tarihleri, navlun faturası özeti, belge şablonları (freight invoice, voyage instructions, ETA notice, NOR, demurrage claim, LOI checklist; düzenlenebilir, PDF/kopya), Deadlines (laycan, cancelling, notice, navlun vadesi, görevler, time bar'lar, hire ödemeleri — Market'teki "Upcoming" da buradan); Voyage Estimator'daki "→ Fixture" ile estimate'ten açılır, fixture'dan Laytime'a ön dolu geçilir **Kaynak güncellemesi (Kasım 2026, FLR3692 / Check Before Fixing / Bills of Lading):** recap ayrıştırıcı numaralı maddeleri (“4. LAY/CAN:”, “02 - Delivery :”), “USD.8500”, “6.500,-” ve saatli laycan’ları okur; voyage–TC ayrımı (detention “pdpr” hire sayılmaz). Recap’ten: taraflar (disponent / managers / freight collectors / guarantor), subjects ve bitiş tarihi, navlun %95 + banka günü + bakiye, banka bilgisi (değişince telefon teyidi sorulur — CBF “cyber fraud”), hire periyodu / banka günü, C/V/E, ILOHC, redelivery notice’leri, laytime maddeleri (2PM/8AM, NOR saatleri, “NOR not before laydays”, hariç pencereler, belge süresi, detention) → Laytime’a taşınır. Kartta: **Negotiation** (indication / firm offer / counter / recap kaydı, geçerlilik saati başka saat dilimlerinden İstanbul’a çevrilir, geri sayım, “accepted except” counter’larla güncel ana şartlar), **Vessel certificates, class & P&I** (standart liste, iş bitmeden süresi dolan uyarısı, IACS ve International Group kontrolü), **B/L check** (North P&I “Signing bills of lading” 12 madde, shipper / ship figürü farkı ve öneri). Deadlines: subjects, navlun taksitleri, redelivery notice’leri, sertifika bitişleri. Yeni şablonlar: anti-technicality notice, redelivery notice, letter of authority (B/L), counter. Migration 129. |
| Operations | **Voyage Operations** (Netpas Tramper’ın “Operation” bölümünün karşılığı; migration 132, `modules/chartering_ops.php`, `tabs/ch-ops.js`, motor `chartering/engine/operations.js`): sefer bir fixture’dan (bağlı estimate’i) veya kayıtlı bir estimate’ten açılır (fixture kartında “Voyage operation →”). Fix edilen estimate **Initial** olarak saklanır ve değiştirilemez; gerçekleşenler girildikçe **Current** aynı voyage motoruyla yeniden hesaplanır. Itinerary & actuals: başlangıç (zaman + ROB), her limanda varış / kalkış (limanın yerel saatiyle girilir, UTC saklanır), varış / kalkış ROB’u ve ikmal, kesin liman masrafı (FDA), not. Deniz günleri iki limanın kalkış–varışından (aynı iki liman arasındaki bacaklara estimate günleri oranında dağıtılır), yakıt ROB farkından (varış ROB + ikmal − kalkış ROB); liman süresi estimate’in çalışma günlerine kadar çalışma, kalanı bekleme sayılır; emniyet payı yalnızca raporlanmamış kısma eklenir; raporlanmayan satırlar son raporlanan zamandan estimate günleriyle ileri taşınır (“est”). B/L miktarı, kesinleşen demurrage (brüt, komisyon düşülür) / despatch ve gerçek bunker fiyatları ayrıca girilir. Initial · milestone’lar · Current karşılaştırması (gün, miktar, navlun, komisyon, dem/des, gelir, bunker, liman, diğer, ETS/FuelEU, sonuç, TCE, kira, kâr, yakıt, CO₂; daha iyi / kötü renkli fark), **milestone** (o anki sonucu dondurur — ör. “Sailed load port”), sıradaki olay (Fixtures → Deadlines ve Market → Upcoming’e düşer), ilerleme çubuğu, PDF/Excel/e-posta. **Balancing**: Current sonucundan beklenen alacak / borçlar (navlun address commission düşülmüş — kiracıdan; demurrage; ballast bonus; despatch; brokerage — brokerlara; liman masrafları; bunker; kira) Accounts kayıtlarıyla karşılaştırılır (beklenen / faturalanan / tahsil-ödenen, Issued % / Settled %, açık, faturalanacak; “+ Invoice / + Bill” tutarı doldurur). Sefer CII’si (tek seferin AER’i, tahmini). Test: `php bin/voyage-ops-tests.php` ve chartering/tests (`operations.test.js`). |
| Accounts | Alacak / borç defteri (migration 133, motor `chartering/engine/accounts.js`, pencere `chartering/ledger-ui.js`): kalem (freight, demurrage, despatch, hire, port costs, bunkers, brokerage, claim, other), hesap, fatura no, sefer bağlantısı, fatura / vade tarihi, döviz (USD / EUR / TRY / GBP + USD kuru), tutar, durum (draft / issued / cancelled), kısmi ödemeler (tarih, tutar, not; “Balance received / paid”), “fully settled” (küçük farkı kapatır). **Ledger**: açık alacak / borç kartları, yaşlandırma (vadesi gelmemiş, 1–30, 31–60, 61–90, 90+ gün; USD), filtreler (yön, durum, kalem, sefer, arama), PDF/Excel. **Statements**: hesap ekstresi — tarih aralığı, devreden bakiye, borç / alacak, yürüyen bakiye (pozitif = karşı taraf bize borçlu). **Cash flow**: haftalık takvim (4–26 hafta; gün başına beklenen / gerçekleşen giriş-çıkış ve gün sonu bakiyesi, açılış bakiyesi, vadesi geçmiş açık kalemler bugüne yazılır), isteğe bağlı taslaklar ve Fleet’teki hire statement’lar (alacak) ile PDA / FDA ödemeleri (borç), bakiye grafiği. **Statistics**: seferlerin Initial ve Current özetleri ay / çeyrek / yıl bazında, isteğe bağlı gemi veya kiracı kırılımıyla (sefer sayısı, yük, gün, gelir, sefer giderleri, sonuç, kira, kâr, gün ağırlıklı TCE ve günlük kâr, Initial’a göre fark). Vadesi yaklaşan / geçen açık kayıtlar Fixtures → Deadlines ve Market → Upcoming’e “To collect / To pay” olarak düşer. |
| SOF | Statement of Facts: şablondan (Dry Bulk load / discharge, General cargo, Tanker, Blank) veya fixture kartından SOF; header alanları (fixture ve Ports’tan gelenler “linked”, elle değişince “overridden”; özel alan eklenebilir), olay sözlüğüyle kronolojik olay listesi (LT/UTC, tek satırda from–to veya “Rain” + “Work resumed” çifti, gece yarısı ve yaz saati doğru; saatler liman saat diliminden UTC’ye çevrilir), canlı özet (key times, liman / çalışma / durma süresi, sebebe göre durmalar, çakışmalar bir kez sayılır) ve kontroller (kronoloji, eksik key event, eşleşmeyen / çakışan durmalar, NOR saatleri, free pratique, B/L farkı, karışık LT/UTC); Daily Working Log (olaylardan günlük çalışma / durma, sebep, miktar, kümülatif, kalan; hücreler elle düzeltilebilir ve işaretlenir; isteğe bağlı ambar × gün tablosu; B/L farkı), Remarks & Protests (numaralı, türlü, hazır kalıplar, protestoya LOP dosyası ve tarihi), imza blokları (Signed / under protest / for receipt only / without prejudice / subject to Owners’ approval) ve imzalı SOF taraması (yüklenince durum Signed); bölümler sıralanır / gizlenir, özel bölüm eklenir. Templates: hazır şablonlar kopyalanıp düzenlenir (olay sırası, key event’ler, bölümler, görünen header alanları, özel alanlar, remark kalıpları, imza blokları, PDF seçenekleri), varsayılan şablon seçilir, bir SOF “Save as template…” ile şablona çevrilir. Event dictionary: olay ekle / düzenle / pasifleştir (eski SOF’larda görünmeye devam eder), hazır olayları değiştir veya sıfırla; editörde sözlükte olmayan satır “+ dict” ile kalıcı yapılır. Şablonlar ve sözlük eklemeleri JSON olarak dışa / içe aktarılır. **Send to Laytime**: olaylar laytime hesabına aktarılır (key event’ler sözlükteki laytime türüyle; durmalar satırın laytime etkisiyle: Exclude → deducted, 50% → half; etkisi seçilmemiş hava durmaları CP’ye göre — WWD / PWWD ise düşülür, running days ise sayılır), terms / hız / turn time / WIBON vb. header’daki “Laytime terms” ve fixture’dan okunur; aynı fixture’ın yükleme ve tahliye SOF’ları aynı hesabın iki limanı olur. Hesap hangi SOF sürümünden yapıldığını saklar; SOF sonra değişirse Laytime’da “SOF changed after calculation — recalculate” uyarısı çıkar. SOF Signed olunca fixture kontrol listesindeki “SOF collected” maddesi kendiliğinden işaretlenir. **Import text / Excel**: agent’ın e-posta metni (01.11.2026 0830 NOR tendered, 01/11 08:30 hrs, Nov 1st 0830 LT, 0830-1015 rain …; tarihsiz satırlar önceki tarihi alır) veya .xlsx / CSV (kolon eşleme, Türkçe başlıklar, Excel tarih-saat sayıları) satırlara ayrılır, olaylar sözlükle (alias + benzerlik) eşleşir, belirsizler sarı gelir, onay tablosunda düzeltilir; şablonda bekleyen aynı olay satırı doldurulur. **Compare**: SOF’un eski bir sürümü (denetim kaydından), başka bir SOF veya yapıştırılan agent / receivers metni ile yan yana; tolerans üstü saat farkları, eksik olaylar ve farklı laytime etkileri işaretlenir, iki sürüm aynı CP ile Laytime motorundan geçirilip tutar farkı gösterilir. **Export**: A4 PDF (Chartering’in kendi anteti — firma adı, adres satırları, logo; Templates → “PDF letterhead…”; operasyon panelinin firma ayarları kullanılmaz), header → olaylar → günlük log → remark’lar → imzalar, uzun tablolarda başlık her sayfada tekrar eder, her sayfanın altında “Ref · Times are Local Time (UTC+X) · Page X of Y”; Excel (her bölüm ayrı sayfa); e-posta metni (DD.MM.YYYY HHMM  Event hizalı). **AIS önerileri**: Position Monitor izleme listesinde aynı gemi (IMO / ad) varsa limana giriş, demirleme, rıhtıma yanaşma, ayrılış zamanları öneri olarak gösterilir, asla otomatik eklenmez. **Audit log**: her kayıtta satır bazında değişiklikler (olay, header alanı, remark, imza: eski → yeni), durum, dosya, export ve kilit açma kim / ne zaman. Ekler `storage/sof-files` altında, yalnızca oturum açmış kullanıcıya sunulur; durum akışı Draft → … → Locked (kilidi açmak gerekçe ister, audit log’a yazılır) |
| Laytime & Demurrage | Liman başına SOF (yapıştırarak da), NOR + turn time / GENCON 94 başlangıcı, NOR ofis saatleri, SHINC/SHEX/SHEXUU/SSHEX/SATPM/FHEX/WWD, ülke ve liman tatil takvimi (öncelik: BIMCO içe aktarma → elle → yerleşik TR 2025–2027, arifeler 13:00'ten → resmî tatiller Nager.Date'ten yıl yıl, ~120 ülke; BIMCO Holiday Calendar lisanslı olduğu için otomatik çekilmez, abonelikten alınan liste yapıştırılır / .xlsx-.csv yüklenir; liman bazlı satırlar yalnızca o limanda), liman bölümünde SOF dönemindeki bayramlar (ad, tarih, gün sayısı, kaynak), once on demurrage, ayrı / reversible / averaged, ATS/WTS despatch, time sheet (PDF/Excel), claim mektubu taslağı, claim durumu ve time bar uyarısı Laycan from / to (NOR laydays’ten önce / cancelling’den sonra uyarısı; “NOR not before laydays” seçilirse laytime laycan başından önce başlamaz), başlangıç kuralı GENCON 13:00/06:00 veya **2PM/8AM**, CP’deki **hariç pencereler** (“Fri 17:00 - Mon 08:00; eve 17:00 - next WD 08:00”, kullanılsa da sayılmaz), SSHEXEIU / FHEXEIU, **detention** (tamamlandıktan sonra belgeler için serbest saat, aşan süre × detention ücreti), “No work” olayı ve UU günleri tamamen sayıldığında uyarı. Kurs örnekleriyle test edilir (FLR3692 Modül 7 Ek 5–6: Slow Coach 12 saat / USD 5.000). |
| Fleet | Kendi / yönetilen gemiler (“GEMİLERİN SEFER ÖZETİ” türü Excel’in yerine): gemi başına güncel TC — charterer, CP, delivery, period, min / max redelivery, hire, next DD, durum (otomatik: on hire / redelivery window / past max redelivery / fixed / open; elle: dry dock, idle). Hücreye tıklayarak düzenlenir; kalan günler bugünden hesaplanır (Excel’deki elle girilen TODAY yok). Özet kartları (gemi / TEU, on hire, günlük ve aylık brüt hire, sıradaki redelivery), “Needs attention” listesi (30 gün içinde açılan redelivery penceresi, geçen max redelivery, 90 gün içindeki / geçmiş DD, işsiz gemi), 6/12/24 aylık zaman çizelgesi (charter barı, redelivery penceresi, DD işareti, bugün çizgisi). Gemi sayfası: charter formu, hire özeti (teslimden bu yana gün × hire, min / max’a kalan; komisyon ve off-hire hariç), sefer kaydı (voy no, charterer, CP, yükleme / tahliye limanı ve UTC varış-kalkış — 01.06.26/16:00 gibi yazılır —, yük, miktar, liman / deniz günleri; yıllara göre gruplu, charter satırları italik). **Excel’den içe aktarma**: özet sayfası (VESSEL · CHARTERERS · DELIVERY · PERIOD · MIN · MAX · RATE · NEXT DD; “EXAMPLE TRADER (EX NAME) (1100 teu)” → gemi, eski ad, TEU) + VOY NO başlıklı her gemi sayfası (sayfa adı gemi adı, eski adı veya yakın yazımıyla eşleşir: 1–2 harf yazım farkı); önce önizleme, onaylanınca yazılır; dolu hücreler günceller, boşlar silmez, aynı sefer tekrar eklenmez. **Excel’e aktarma** aynı düzende (FLEET + gemi başına sayfa; tekrar içe aktarılabilir). **CP & addenda** (gemi sayfası): extension / hire değişikliği / redelivery değişikliği için addendum (no, imza tarihi, yeni min / max redelivery, yeni redelivery aralığı, yeni hire ve başladığı tarih, not). Addendum’un redelivery’si geminin min / max redelivery’sinin yerine geçer (uyarılar, zaman çizelgesi, deadline’lar onu izler), CP’deki tarihler addendum’da saklanır; addendum silinirse önceki tarihler geri gelir (History ile geri alınabilir). CP hire gemide kalır, yeni hire yalnızca başladığı günden itibaren sayılır: “Hire today”, sıradaki hire değişikliği (30 gün kala uyarı), dönem dönem hire tablosu (gün × o günün rate’i, min / max redelivery’ye toplam), Employment’ta “15.000 → 18.000 from 27.11”, zaman çizelgesinde yeni hire işareti ve uzatmadan önceki CP redelivery çizgisi. İsteğe bağlı olarak sefer kaydına bir charter satırı yazılır. Excel’e aktarmada ayrı ADDENDA sayfası (içe aktarmada atlanır). Test: `php bin/fleet-addenda-tests.php`. Redelivery ve DD tarihleri ile addendum’daki yeni hire’ın başladığı gün Fixtures → Deadlines ve Market → Upcoming’e düşer. **Port calls & agents**: operatörlüğümüzdeki gemilerin liman çağrıları ve acenteleri — liman, amaç (load / disch / bunker / repair / crew…), durum (planned → nominated → appointed → arrived → alongside → sailed → closed; ATA girilince arrived, ATD girilince sailed), ETA / ETB / ETD ve ATA / ATD (liman yerel saati), voy / yük, acente (full / protecting / husbandry; firma, kişi, e-posta, ops e-postası, telefon, mobil — Contacts’tan seçilir, o limandaki agent kayıtları ve önceki çağrılar öneri olarak gelir, yeni acente tek tuşla Contacts’a kaydedilir), PDA (tutar, döviz, requested → received → approved → funded) ve FDA (pending → received → checked → paid). Fleet’in üstünde “Port calls & agents” panosu (tüm aktif çağrılar; “only to do” filtresi), Employment’ta “Port / agent” kolonu, gemi sayfasında aktif çağrılar + geçmiş. Tek tıkla iletişim: ✉ hazır e-posta (appointment, ETA notice, PDA request, daily report, FDA request, boş; konu gemi / liman / voy, imza kullanıcı adı, varsayılan CC kutusu tarayıcıda saklanır), ☎ arama, WhatsApp, acente bilgisini kopyala; ardından “not al” ile iletişim kaydına (e-posta / telefon / WhatsApp / not, giden / gelen) yazılır, son temas çağrının üstünde görünür. Uyarılar: acente yok / atanmadı, ETA geçti, 48 saat kala PDA gelmedi veya fonlanmadı, limandayken 24 saattir temas yok, ETD geçti, kalkıştan 14 gün sonra FDA kapanmadı. Position Monitor izleme listesinde gemi Fleet’te varsa (IMO / ad / eski ad) “Port call / agent” kolonu aynı bilgiyi ve iletişim tuşlarını gösterir; Contacts’ta acente kartı o acentenin liman çağrılarını listeler. Gemi silinince çağrıları ve kayıtları da silinir (History ile geri alınır). Test: `php bin/port-call-tests.php`. **Hire statements** (gemi sayfası; migration 130, `modules/chartering_fleet_hire.php`, `tabs/ch-fleet-hire.js`, motor `chartering/engine/hirestatement.js`): hire delivery’den itibaren her 15 (veya 30) günde bir peşin ödenir — dönemler delivery tarih + saatinden (GMT, charter formunda “Delivery time”) hesaplanır, max redelivery’de biter. Her dönem için durum: Upcoming → To prepare (3 gün kala) / Not prepared (dönem başladı) → Draft → Sent → Paid; gönderilen statement’ın hire’ı dönem başlangıcından 3 gün sonra hâlâ gelmediyse “hire not received”. Bunlar Fleet’te “Needs attention”a, Employment’taki “Hire statement” kolonuna, özet kartına ve Fixtures → Deadlines / Market → Upcoming’e düşer. Sistem dışında hazırlanmış dönemler “✓ Done” ile (o döneme kadar hepsi) ya da “Mark past periods done” ile topluca yapıldı sayılır (`hs_done_until`, “Undo” ile geri alınır; migration 131 mevcut gemilerde başlamış dönemleri yapıldı sayar, sistemde draft / sent statement’ı olandan öncesine kadar); statement’larını başka biri hazırlayan gemi “Not tracked by us” ile takipten çıkar (`hs_off`). **Periods & corrections…** (migration 136, `hs_schedule`): gerçek delivery tarih-saati (1. dönem oradan başlar; daha önceki dönemli statement’lar “before delivery” olarak listelenir), ödeme aralığı, “done” sınırı ve **restart point**’ler — uzun off-hire / dry dock sonrası hire’ın yeniden başlaması, yeniden teslim ya da charterers’la anlaşılan kayma: “#N’den itibaren dönemler şu saatten (isteğe bağlı yeni gün sayısıyla) yeniden başlar”; önceki dönem o saati aşıyorsa orada kesilir, arada kalan boşluk faturalanmaz (normal off-hire takvimi kaydırmaz, bir sonraki statement’ta düşülür). Gönderilmiş / ödenmiş bir statement’ın dönemi esastır: sonraki dönem onun bitişinden başlar (dönemi düzeltilen statement sonrakileri de kaydırır; numarası dönemiyle uyuşmayan statement tarihle eşleşir ve “renumber” uyarısı çıkar). Aynı pencerede geminin tüm statement’ları (önceki charter dahil) numara / dönem düzeltilerek kaydedilir veya silinir (History ile geri alınır); önizleme kaydetmeden önce sonucu gösterir. Kurallar JS (`hirePeriods`) ve PHP (`ch_fleet_hs_periods`, deadline’lar) tarafında aynıdır. Statement editörü armatörün Excel şablonu düzeninde (iki kolon: OWNERS / CHARTERERS): hire (her rate için ayrı satır — addendum’daki yeni hire tarihinden bölünür, dakika bazında pro rata), off-hire (from / to / % / sebep; rate boşsa başladığı andaki hire — önceki dönemin off-hire’ı CP / addendum takviminden; off-hire raporundan veya Excel’den satır yapıştırma, rapordaki tutarla karşılaştırma; 4’ten fazla satırda tek satır + ekli off-hire hesabı), off-hire bunkerleri (toplam off-hire günü × mt/gün veya miktar), komisyonlar (hire − off-hire üzerinden), delivery / redelivery bunkerleri, C/V/E (aylık tutar, 30 / 365÷12 / 31 gün, off-hire düşülür ya da götürü), hold cleaning / ILOHC, owners’ expenses ve diğer kalemler (iki taraf da olabilir), remittances; canlı önizleme ve bakiye. Yeni statement bir öncekinin şartlarını (komisyon, C/V/E, off-hire bunker kalemleri, banka) alır; **final statement** delivery → redelivery tüm hire’ı, önceki statement’lardaki tüm off-hire / kalemleri, ilk statement’taki BOD’u ve gelen hire’ları (remittance) toplar. Antet (owners), owners adresi, charterers adresi, banka bilgisi ve ödeme dönemi “Statement settings…”ten. Çıktılar: PDF (antet, başlık, iki kolon, “Hire is to be paid to”, ikinci sayfada off-hire hesabı), Excel (aynı düzen, formüllü: gün = to − from, tutar = gün × rate, komisyon, sub total, balance; ayrı OFF HIRE sayfası) ve e-posta metni. Test: `php bin/fleet-hire-tests.php` ve chartering/tests (`hirestatement.test.js`). Ticari veriler (charterer, hire, banka) yalnızca veritabanında; repoya girmez. **Aralık 2026 eklemeleri (migration 137–142):** **Noon reports** (`modules/chartering_noon.php`, motor `chartering/engine/noon.js`, ekran `chartering/noonui.js`): kaptanın noon / COSP / EOSP / limanda günlük raporu olduğu gibi yapıştırılır (harfli şablonlar, “[değer] BİRİM: ETİKET” formu, etiket satırı + değer satırı, Outlook’tan tablo) — konum, UTC / LT / GMT farkı, hız, mesafe, seyir saati, kalan mesafe, günlük tüketim ve ROB (FO = VLSFO / HSFO / ULSFO, GO = LSMGO / MGO / MDO), BF / DSS, sıradaki liman + ETA, draft, kondisyon okunur; tahmin edilenler sarı. Gemi + tür + saat başına tek rapor (aynı mail iki kez girmez). Gemi sayfasında son rapor, konum, son 3 günün hızı ve FO/gün (CP garantisine göre fark — `perf_kn / perf_fo / perf_go` gemide), ROB ve FO dayanımı, ETA port call’dan farklıysa “Update port call ETA”, “→ Performance check” (seyir raporları TC Desk’teki hız & tüketim hesabına), Excel. Fleet listesinde “Last report” kolonu, üst çubukta “+ Noon report” (gemi rapordan bulunur). **Debit notes** (`modules/chartering_debit.php`, `chartering/debitui.js`): şirketin debit note düzeni — owners antet + adres satırları, Bill To + DEBIT NOTE tarih / no, mavi gemi bloğu (vessel, IMO, flag, due date, CP date, delivery ve redelivery zaman / yer), Description / Day/s / Daily / Amount, SUB TOTAL, banka bilgileri; PDF + formüllü Excel. Numara yıl içinde tüm gemilerde YYYY-NNN, sistem dışındaki son numaradan devam eder (“Numbering…”). Türe göre başlangıç satırları (lashing / reefer / EUA / C/V/E / war risk / bunkers), “+ EU ETS line…” yakıttan CO₂ → EUA (kapsam %50 / %100, yıl kesinti oranı, nakit ya da ayni transfer). Sent → Accounts’a alacak (“→ Accounts”), paid → ödeme Accounts kaydına eklenir; vadesi gelen Deadlines’ta. **Port call checklist** (`ch_port_calls.checklist`, şablonlar `chartering/checklists.js`): ülkeye göre ön hazırlık listesi (her liman; ABD — eNOAD, NBIC ballast water, COFR, VRP, VGP / NOI, vize; AB / EEA — single window, ISPS, atık bildirimi, ETS / MRV, PSC; Brezilya; Arjantin / River Plate; Türkiye; kanal; yükleme / tahliye), vade ETA − saat, gecikenler “To do” kolonunda ve Deadlines’ta. **Open positions…** (`chartering/openpos.js`, `ch_fleet.open_*`): açık tonaj listesi — liman / tarih boşsa redelivery’den, spec satırı, not, listeye dahil / hariç; broker maili metni (kopyala / mail’de aç). **Waiting on us** (`modules/chartering_followups.php`, `chartering/followups.js`): cevap / aksiyon bekleyen mailler (sabah mail taraması ekler, Sent Items’ta cevabı görünce kapatır); öncelik, vade, erteleme, Outlook bağlantısı; Deadlines’ta. Test: `php bin/desk-extras-tests.php` ve chartering/tests (`noon.test.js`). |
| Claims | Claim / P&I dosyaları (migration 142, `modules/chartering_claims.php`, `tabs/ch-claims.js`, sayfa yetkisi `ch-claims`): CL-YYYY-NNN referansı, tür (cargo, demurrage, off-hire, performance, hire, damage, bunker, P&I, CP), taraf (biz talep ediyoruz / bize karşı / yalnızca bildirim), gemi (Fleet’ten), karşı taraf ve referansı, P&I kulübü / ref / bildirim tarihi, olay tarihi, tutar ve uzlaşılan tutar, time bar ve dayanağı (Hague-Visby 1 yıl, Hamburg 2 yıl, CP 90 gün, İngiliz hukuku 6 yıl önerileri — CP / B/L / hukuk esastır), sıradaki aksiyon ve vadesi, belgeler; zaman çizelgesi (gelen / giden mail, arama, not, belge, ödeme, link) ve “Copy summary” (P&I maili için özet). Time bar ve sıradaki aksiyon Deadlines / Market → Upcoming’de. |
| Vessel Status | **Crew / supply gibi diğer departmanlar için salt okunur pano** (`modules/chartering_status.php`, `tabs/ch-status.js`, sayfa yetkisi `ch-status`): Fleet’teki her gemi için kart — gemi (eski adı, bayrak, tip, IMO, DWT / TEU), durum (on hire / redelivery window / fixed / open / dry dock), charterers ve period, delivery tarih / yer, min–max redelivery ve yer (max’a kalan gün), şu an (limanda / denizde / son kalkış), konum (noon report, Position Monitor’daki AIS ya da elle girilen konum — hangisi yeniyse; UTC, haritada aç), sıradaki liman ve ETA (port call → noon report → AIS destination), yük adı (miktarsız), sıradaki dry dock, Position Monitor’daki son olaylar (ETA / ATA / ATS …) ve aktif port call’lar: liman, amaç, durum, ETA / ETB / ETD / ATA / ATD (liman yerel saati), acente firma / kişi / e-posta / ops e-postası / telefon / mobil / WhatsApp, “copy”. Hiçbir şey burada girilmez; Fleet, Port calls, noon report ve Position Monitor güncellendikçe pano canlı yenilenir (AIS için 5 dakikada bir de). **Ticari veri sunucudan çıkmaz:** yanıt alan alan beyaz listeden kurulur — hire, CP tarihi, komisyonlar, PDA / FDA tutar ve durumu, owners / charterers adresi, banka, notlar, checklist, iletişim kaydı, hire statement, debit note, Accounts, yük miktarı yoktur. **Yalnızca bu sayfaya yetkili hesap** (`ch_view_only`; yönetici hiçbir zaman değildir) yalnızca `/api/chartering/status`, oturum, canlı akış ve (boş) notları çağırabilir — Desk’in “her oturum” uçları (deadlines, upcoming, ports, tc …) ve History de kapalıdır; canlı akışta ona yalnızca panonun kaynaklarındaki değişikliklerin “değişti” bilgisi gider, satır verisi gitmez; menüde History görünmez, paneli açamaz. Hesap açma: departman Chartering Desk giriş ekranından “Create account” ile kayıt olur (ör. kullanıcı `crew`, `supply`), yönetici Users’ta onaylar ve Pages’ta yalnızca “Chartering · Vessel Status” verir. Test: `php bin/vessel-status-tests.php`. |
| TC Desk | Hire statement (dakika bazında pro rata, off-hire'lar, BOD/BOR, C/V/E, ILOHC, ballast bonus, address commission, ödemeler; brokerage ayrıca bilgi olarak), 15/30 günlük hire takvimi ve sıradaki ödeme (Deadlines'a düşer), off-hire hesabı, speed & consumption claim (noon report yapıştırma, iyi hava filtresi BF/DSS, hız ve tüketim toleransları, mesafeyle ekstrapolasyon, isteğe bağlı az tüketim mahsubu); performans talebinde kaybedilen sürede yakılan yakıt (garanti tüketim × %95, FLR3692 Modül 4 §14.2), isteğe bağlı akıntı düzeltmesi, WOG uyarısı |
| Calculators | TPC/draft, FWA/DWA (liman yoğunluğu Ports'tan), SF & intake (SF Knowledge Base'den), draft survey (ilk/son survey yan yana: perpendicular düzeltmeleri, quarter mean, hidrostatik ara değer, 1. ve 2. trim düzeltmesi, yoğunluk, düşülecekler, yük ve constant), tolerans & deadfreight, bunker stem/redelivery, bunker sapması (fiyatlar Market'ten), mesafe/ETA (saat dilimli), EU ETS (EUA ve EUR/USD Market'ten), komisyon, birim çevirici, lay-up vs trading, lashing (IMO rule of thumb, MSL oranları), çelik coil istifi ve tank-top t/m², ICA 1996 (2011) yük talebi paylaşımı ve bildirim süresi, **CII** (IMO karbon yoğunluğu: AER = CO₂ ÷ (DWT × mil), 2019 referans çizgisi MEPC.353(78), Z faktörleri 2026 %11 → 2030 %21,5 MEPC.400(83), A–E sınırları MEPC.354(78); C’de kalmak için kalan CO₂ ve aynı performansla 2030’a kadar not; `engine/cii.js`) |
| Ports | Liman veritabanı (UN/LOCODE, ülke, saat dilimi ve yerel saat, koordinat, max draft/LOA/beam/air draft, su yoğunluğu, rıhtımlar, NOR kuralları, tatil takvimi, masraf notları, acente; başlangıçta yaklaşık 4.300 liman: World Port Index 2019 (NGA), Türkiye / Karadeniz / Doğu Akdeniz için ek olarak UN/LOCODE, ve dünyanın en yoğun limanları — kaynak Notes’ta, “busiest”, “wpi” veya “un/locode” aramasıyla listelenir; liste `bin/build-port-seed.py` ile `app/panel/data/ports_seed.csv` olarak üretilir; limitler boş — elle girilir), **Import list…** ile .csv / .xlsx liman listesi aktarımı (önizleme; eşleşme UN/LOCODE, sonra ad + ülke; boş alanları doldurur, farklı değerleri yalnızca istenirse yazar; test: `php bin/port-import-tests.php`), 300'den fazla limanda bölgeler kapalı açılır, ve mesafe matrisi (düz çizgi kontrolüyle). Laytime'da liman seçilince tatil takvimi ve saat dilimi, Position Monitor haritası ve laycan aracı buradan |
| Knowledge | Aranabilir kısaltma sözlüğü (kendi açıklamalarımız + handybulk linki), bölge kısaltmaları, CP formları, gemi boyutları ve stowage factor tabloları (düzenlenebilir, "Reset to default"), handybulk ders indeksi (site haritasından, konulara göre ~870 bağlantı; yalnızca link); kurs kısaltmaları (A/E, BENDS, ADAWOG, SUB DETS, ATDNSHINC …), BIMCO coğrafi bölge tanımları, **Reference**: Beaufort / Douglas, PSC MoU’ları, IACS üyeleri, Hague / Hague-Visby / Hamburg |
| Contacts | Owners, operators, charterers, brokers, agents, surveyors, bunker suppliers; firma adına göre ilgili fixture'lar; acente kartında o acentenin Fleet liman çağrıları |

Klavye: `/` sekmedeki aramaya gider, `N` sekmenin "+ …" (yeni kayıt) düğmesine basar.

### Position Monitor — canlı AIS kurulumu

Sağlayıcılar sunucuda çalışır (anahtarlar tarayıcıya gitmez); `bin/ais-collect.php` konumları veritabanına yazar. Paylaşımlı hostingde cron ile:

1. Sunucudaki `.env`'e anahtar (repoya asla girmez):
   - **Pelyr** (HTTPS API, öncelikli): `PELYR_API_KEY=<anahtar>`, planın dakika limiti `PELYR_PER_MINUTE=5` (Free 2, Fleet 5, Horizon 60; yazılmazsa 2).
   - **aisstream.io** (websocket): `AISSTREAM_API_KEY=<anahtar>`.
2. cPanel → Cron Jobs, beş dakikada bir:
   `/usr/local/bin/php /home/<kullanıcı>/public_html/bin/ais-collect.php >/dev/null 2>&1` (her çalışma ~50 sn).
3. Position Monitor'da gemilere MMSI girin (en fazla 200). "Refresh now" ~15 sn toplar (en sık dakikada bir).

**Pelyr** gemi başına bir istek harcar; her çalışma limite sığan kadar gemi sorar, sonraki çalışma kaldığı yerden devam eder.
50 sn'lik çalışmada Free 2, Fleet 5 gemi eder. Beş dakikalık cron'la 10 gemi Free'de ~25, Fleet'te ~10 dakikada bir güncellenir;
daha sık isteniyorsa cron her dakikaya alınır. Bir saattir sinyal yoksa son 30 günün bilinen konumu aramadan alınır. Pelyr'in şüpheli
bulduğu konum ("low") yazılmaz, satırda "check" rozeti çıkar. Durum satırında kaynak atfı gösterilir.
**Lisans:** Free plan verisi yalnızca ticari olmayan kullanım içindir; şirketin kendi iç aracı da ticari sayılır (Pelyr Data Licence 2.0 §2.2, §5).
Bu panel işletme için kullanılıyorsa ücretli plan anahtarı gerekir.

**aisstream.io** ağustos 2026'dan beri tekrar eden kesintiler yaşıyor (bağlanıp veri gelmemesi, bağlantının hemen kapanması); SLA yok. Sebepsiz
kapanan bağlantı artık durum satırında hata olarak görünür.

Görünmeyen gemiler için elle konum girilir. Yönetici sağlayıcıyı Pelyr / aisstream / demo (sahte konumlar, ekranları göstermek için) /
kapalı olarak değiştirebilir; seçim yapılmadıysa anahtarı olan sağlayıcı (önce Pelyr) çalışır. Ücretli sağlayıcılar için iskelet sınıflar
`app/panel/lib/ais.php`'de. Testler: `php bin/ais-tests.php`. Harita kütüphanesi Leaflet 1.9.4 `public/assets/panel/vendor/leaflet/` altında (BSD-2, LICENSE dahil).

### Chartering modülü

Hesap motoru tarayıcıda çalışan saf fonksiyonlardır (`public/assets/panel/chartering/engine/`), arayüzden bağımsızdır.
Yöntem handybulk derslerini izler (bağlantılar `chartering/links.js`; metin kopyalanmaz, link verilir). Sunucu yalnızca
girdileri/sonuçları saklar (`ch_vessel_profiles`, `ch_estimates`, `ch_laytime_calcs`, `ch_holidays`, `ch_market_indices`,
`ch_charter_rates`, `ch_tc_rates`, `ch_bunker_prices`, `ch_market_notes`, `ch_tonnage`, `ch_cargo_orders`, `ch_distances`, `ch_watchlist`, `ch_watch_events`, `ch_ais_positions`, `ch_ais_runs`, `ch_fixtures`, `ch_fixture_tasks`, `ch_tc_calcs`, `ch_templates`, `ch_ports`, `ch_contacts`, `ch_kb`, `ch_sofs`, `ch_sof_templates`, `ch_sof_events`, `ch_sof_files`, `ch_fleet`, `ch_fleet_voyages`, `ch_port_calls`, `ch_port_call_log`, `ch_voyages`, `ch_voyage_milestones`, `ch_ledger`) ve ekrandaki sonuçların
PDF/Excel kopyasını üretir. Laytime'da SOF saatleri limanın yerel saatidir; hafta günleri ve tatiller o yerel tarihe göre işlenir.

Kabul testleri (handybulk "M/V Apollon" voyage estimate'i, TPC/FWA/DWA, SF, ETA, EU ETS vb.; `flr3692.test.js`: kurs örnekleri — recap / pozisyon / cargo order ayrıştırma, Slow Coach laytime, averaging / reversing, performans talebi, ICA, B/L figür farkı, navlun ödeme tarihleri):

```powershell
php -S localhost:8000 -t public public/index.php      # ayrı pencerede
.\bin\chartering-tests.ps1                            # headless Edge ile; -All tüm kontrolleri değerleriyle yazar
```

Ya da tarayıcıda `http://localhost:8000/assets/panel/chartering/tests/` açın. `tramper.test.js`, Netpas Tramper Single’da
hesaplanan bir seferi (Istanbul ballast → Novorossiysk → Alexandria, 50.000 t, Med ECA’da ULSFO, $12.000/gün kira) ±%0,1 içinde tekrar eder:
16,87 gün, C/Base $65.843,86, kira sonrası kâr $918.255,78, kira dahil başabaş navlun $8,67/t. Apollon'da MDO tüketimi bunker ve Süveyş
günlerinin ikisinde de 1 mt/gün sayıldığı için TCE handybulk'tan ~%0,3 düşük çıkar (12.531 / 12.567; tolerans ±%0,5).

Canlı işbirliği 3 sn'lik sorgu ile çalışır (çevrimiçi kullanıcılar, düzenlenen hücre, değişen satırın yanıp sönmesi).
Yedekler günde üç kez `storage/backups/` altına alınır.

## Yapı

```
app/config.php              teknik ayarlar (site, kurulum türü, Desk adı/logosu, diller, smtp, acente varsayılanları, panel kısayolları); .env'i okur
app/seo.php                 robots.txt ve sitemap.xml (adresler site.url'den)
app/content.php, app/site/  kişisel site içeriği ve Site Yönetimi
app/panel/core/             veritabanı, yönlendirici, oturum/2FA, kayıt katmanı (geçmiş + canlı akış), History, ayarlar
app/panel/lib/              bağımlılıksız PDF (Helvetica, Türkçe karakter, JPEG/PNG), XLSX, TCMB kuru, SMTP
app/panel/modules/          her sekmenin API'si ve iş kuralları
app/panel/schema.sql        şema · seed*.php başlangıç verileri (limanlar, tarifeler, dilekçe şablonları)
public/assets/panel/        tek sayfa uygulama (vanilla JS modülleri); tabs/ altında her sekme
bin/                        komut satırı araçları
```

## Bilinen eksikler / netleşmesi gerekenler

- **Tahakkuk ayrıştırıcısı** (Dues & Payments) gerçek KEGM/HSSGM mail örnekleri görülmeden yazıldı; etiket ve kalem satırı
  sezgisiyle çalışır, okuyamadığını uyarır. Örnek mailler gelince ayarlanmalı. Mail olmadan "elle" giriş de var.
- **POLICE SP1** resmî form düzeni görülmedi; alanlar tablo olarak basılıyor.
- Belgelerde Archivo / Source Sans fontları yerine PDF'te Helvetica, önizlemede sistem fontu kullanılıyor.
- TCMB kuru sunucudan `www.tcmb.gov.tr`'ye erişim ister; ulaşılamazsa son kayıtlı bülten ya da elle kur kullanılır.
- `app/config.php` → `shortcuts`: LYBS, e-Denizcilik, Tek Pencere, atık ücreti adresleri boş.

## Yayına alma (Natro cPanel – yasinchelenk.com)

Proje `public_html` köküne kurulur; kök `.htaccess` blokları tüm istekleri `public/` klasörüne yönlendirir,
`app/`, `storage/`, `templates/` gibi klasörlere dışarıdan erişim kapalıdır.

**İlk kurulum (bir kez):**

1. cPanel → **Select PHP Version / MultiPHP Manager**: alan adı için **PHP 8.4** seçin; `pdo_sqlite`, `sqlite3`, `mbstring`,
   `iconv`, `curl`, `openssl`, `fileinfo` (ve varsa `zip`) eklentileri açık olmalı.
2. cPanel → **Git™ Version Control** → *Create* → *Clone a Repository*:
   - Clone URL: `https://github.com/yasinchelenk/yasinchelenk.com.git`
   - Repository Path: `repositories/yasinchelenk.com` (public_html değil)
3. Depo sayfasında **Manage → Pull or Deploy → Deploy HEAD Commit**. `.cpanel.yml`, `bin/deploy.php` ile kodu `public_html`e kopyalar
   (Natro'nun varsayılan sayfası silinir; `storage/`, `public/uploads/`, `.env`, `.well-known`, `app/config.local.php`
   ve cPanel'in PHP satırları korunur).
4. `https://yasinchelenk.com/panel` adresini bir kez açın; ilk hesabın kurulum kodu `public_html/storage/panel-kurulum-kodu.txt`
   dosyasına yazılır (cPanel → Dosya Yöneticisi). "Kayıt ol" ekranında bu kodla ilk (yönetici) hesabı açın, ardından iki adımlı
   doğrulamayı açın. Site Yönetimi (`/admin`) şifresi `storage/site/admin-password.txt` dosyasındadır.
5. Mail için `public_html/.env` dosyasını oluşturun (SMTP ayarları, yukarıdaki "Gizli ayarlar" bölümü).
6. HTTPS Cloudflare üzerinden sağlanır (aşağıya bakın); `deploy/htaccess-root.conf` içindeki HTTPS satırları kapalı kalabilir.
7. İsteğe bağlı: `public_html/app/config.local.php` oluşturup (örnek: `app/config.local.example.php`) sunucuya özel ayarları girin.

**DNS ve HTTPS (Cloudflare, ücretsiz plan):**

- Nameserver'lar Cloudflare'de (`josephine` / `logan.ns.cloudflare.com`); hosting Natro'da kalır.
- `yasinchelenk.com` ve `www` → Proxied; `ftp`, `autodiscover`, MX, SRV, SPF → DNS only (e-posta Natro kurumsal e-posta).
- SSL/TLS modu **Full (strict)**; sunucuda Cloudflare Origin sertifikası kurulu (cPanel → SSL/TLS → SSL sitelerini yönetin,
  CA paketi: Cloudflare Origin RSA kök sertifikası). **Always Use HTTPS** açık.
- Uygulama ziyaretçi IP'sini `CF-Connecting-IP` başlığından yalnızca istek Cloudflare IP aralığından geldiğinde okur (`client_ip()`).

**Güncelleme:** GitHub'a push → cPanel Git™ Version Control → *Update from Remote* → *Deploy HEAD Commit*.
Veritabanı değişiklikleri ilk istekte `app/panel/core/db.php` → `panel_migrations()` ile otomatik uygulanır.

## İkinci kurulum (poseidon.oscchartering.com)

Aynı repo, ayrı bir Linux cPanel hostingine **yalnızca Chartering Desk** olarak kurulur. Kod aynıdır; farkı sunucudaki
üç dosya belirler: `~/.deploy-target`, `app/config.local.php` ve `.env`. yasinchelenk.com'da bu ayarlar olmadığı için
oradaki davranış değişmez (varsayılan `instance.mode = 'full'`, hedef `~/public_html`).

Bu kurulumda (`'instance' => ['mode' => 'chartering']`):

- `/`, `/en` ve kişisel sitenin diğer adresleri `/chartering`'e yönlenir. Site Yönetimi (`/admin`), iletişim formu ve
  `sitemap.xml` yoktur; `robots.txt` bütün siteyi taramaya kapatır.
- Operasyon paneli yoktur: `/panel` ve `/panel/belge/*` → `/chartering`. Panelin API uçları **yönetici dahil herkese** kapalıdır
  (`chartering_only()` herkes için doğru, `router.php`'deki kontrol). Açık olanlar: `/api/chartering/*`, oturum, canlı akış,
  History ve hücre notları (yalnızca Chartering bölümleri); yöneticiye ayrıca kullanıcı yönetimi (`/api/kullanicilar*`, `/api/guvenlik/iki-adim`). Giriş ekranı panelin firma bilgisini
  ve sayfa adlarını almaz. Veritabanı bu sunucuya ait ve ayrıdır; yasinchelenk.com'daki acente verisi buraya gelmez.
- İlk (yönetici) hesap Chartering Desk giriş ekranından, sunucudaki `storage/panel-kurulum-kodu.txt` kodu ile açılır.
  Sonraki hesaplar "Create account" ile kayıt olur. Yönetici **Chartering Desk → hesap menüsü → Users**'tan onaylar,
  yönetici yapar / yöneticiliği alır, sayfa yetkisi verir (yalnızca Chartering sayfaları), şifre ve 2FA sıfırlar,
  2FA'yı herkese zorunlu tutar.
- History, geri alma (sağ tık "Undo last change", Ctrl+Z), "Show changes" ve hücre notları burada da çalışır
  (yalnızca Chartering bölümleri; yönetici eski geçmişi History'den temizleyebilir).

**İlk kurulum (bir kez):**

1. cPanel → **Select PHP Version / MultiPHP Manager**: alan adı için **PHP 8.4** ve yukarıdaki eklentiler.
2. Alan adının (veya subdomain'in) **document root** klasörünü not edin, ör. `/home/<kullanıcı>/poseidon.oscchartering.com`.
   Hesabın ana alan adıysa bu `public_html`'dir; o zaman 3. adım gerekmez.
3. Yayın hedefi: ev dizinine tek satırlık `.deploy-target` dosyası, içinde document root'un **tam yolu**
   (`~` kullanmayın). cPanel → Terminal:

   ```bash
   echo /home/<kullanıcı>/poseidon.oscchartering.com > ~/.deploy-target
   ```

   `.cpanel.yml` bu dosya varsa içindeki yola, yoksa `~/public_html`'e yayınlar.
4. cPanel → **Git™ Version Control** → *Clone a Repository*: aynı Clone URL, Repository Path `repositories/yasinchelenk.com`;
   ardından **Manage → Pull or Deploy → Deploy HEAD Commit**.
5. Siteyi açmadan önce hedefte `app/config.local.php` oluşturun (örnek blok: `app/config.local.example.php`, "İkinci kurulum"):
   `instance.mode = 'chartering'`, `site.url`, `desk` (başlık, logo, favicon) ve `agency` (ad, telefon, e-posta, adres;
   iki adımlı doğrulama uygulamasındaki hesap adı buradan). Yayın bu dosyayı ezmez.
6. Hedefte `.env` (repoya girmez): AIS için `PELYR_API_KEY` / `PELYR_PER_MINUTE` veya `AISSTREAM_API_KEY`, HandyBulk için
   `CHARTDESK_CONTACT`, gerekiyorsa SMTP satırları ("Gizli ayarlar" bölümü).
7. `https://poseidon.oscchartering.com/chartering` açın; kurulum kodu `storage/panel-kurulum-kodu.txt` dosyasındadır
   (Dosya Yöneticisi). İlk hesabı açın ve iki adımlı doğrulamayı kurun.
8. HTTPS: cPanel → SSL/TLS Status → AutoSSL (veya Cloudflare, yukarıdaki gibi); sertifika çıkınca cPanel → Domains →
   **Force HTTPS Redirect** açılır. `deploy/htaccess-root.conf` ortak olduğu için oradaki HTTPS satırlarına dokunmayın.
9. cPanel → **Cron Jobs** (yollar document root'a göre):
   - canlı AIS, beş dakikada bir:
     `/usr/local/bin/php /home/<kullanıcı>/poseidon.oscchartering.com/bin/ais-collect.php >/dev/null 2>&1`
   - isteğe bağlı HandyBulk günlük çekimi (Market → Data sources'ta açılırsa), saatte bir:
     `/usr/local/bin/php /home/<kullanıcı>/poseidon.oscchartering.com/bin/handybulk-scheduled.php >/dev/null 2>&1`

**Güncelleme:** GitHub'a push → her sunucuda ayrı ayrı *Update from Remote* → *Deploy HEAD Commit*.

**Veri taşıma (Chartering Desk → hesap menüsü → Data transfer, yalnızca yönetici;** `modules/chartering_transfer.php`,
`chartering/transfer.js`): bir Desk'in bütün Chartering verisini başka bir Desk'e taşır — bütün `ch_*` tabloları
(kullanılmayan `ch_vessel_specs` hariç), `ch_` ile başlayan ayarlar (SOF anteti, logo, varsayılan şablon, AIS / HandyBulk
ayarları), Chartering bölümlerinin History kayıtları ve hücre notları, `storage/sof-files`. Operasyon panelinin verisi,
kullanıcılar ve oturumlar taşınmaz; tarayıcıda saklanan küçük tercihler (uyarı eşikleri, varsayılan CC) de taşınmaz.

1. Kaynakta (ör. yasinchelenk.com/chartering) **Create transfer code** — 30 dakika geçerli, tek kullanımlık (yalnızca SHA-256'sı saklanır).
2. Hedefte (ör. poseidon) kaynak adresi + kod → **Fetch & preview**: hedef sunucu veriyi kaynaktan kendisi çeker
   (`POST /api/chartering/transfer/export`, `X-Transfer-Code` başlığı), dosyayı baştan sona okuyup her tablonun satır sayısı
   ve SHA-256 özetini doğrular, tablo tablo "gelen / burada şu an" gösterir. Alternatif: kaynakta **Download export file**,
   hedefte yükle (`upload_max_filesize` sınırı).
3. **Import — replace**: hedef önce yedeklenir (`storage/backups/panel-….sqlite`), tek işlemde Chartering verisi silinir ve
   dosyadakiyle yazılır (değerler saklama sınıflarıyla birebir: INTEGER / REAL / TEXT / BLOB), her tablo veritabanından yeniden
   okunup özetle karşılaştırılır, yabancı anahtarlar kontrol edilir; tek bir fark bile her şeyi geri alır. Aynı dosyayı tekrar
   içe aktarmak aynı sonucu verir (History / notlar çoğalmaz).

Test: `php bin/chartering-transfer-tests.php` (iki geçici veritabanı; eksik satır, yarım dosya, tablo tablo karşılaştırma).

## Canlıya alırken

- Document root `public/` olmalı (ya da yukarıdaki kök `.htaccess` yönlendirmesi); `storage/` web'den erişilemez olmalı (`storage/.htaccess`).
- `debug` canlıda kapalıdır; yerelde `APP_DEBUG=1` ya da `app/config.local.php` içinde `'debug' => true` ile açılır.
- `.env` sunucuda oluşturulmalı (SMTP). İletişim formu mesajlarının e-postaya gelmesi için `mail.enabled` → `true`
  (`app/config.local.php` ile).
- `storage/` ve `public/uploads/` web sunucusu tarafından yazılabilir olmalı; `storage/panel.sqlite`, `storage/site/` ve
  `storage/backups/` düzenli yedeklenmeli. Yayın betiği bu klasörlere dokunmaz.
- HTTPS zorunlu (oturum çerezi HTTPS'te `secure` olur).
