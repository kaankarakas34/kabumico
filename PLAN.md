# kabumi.co randevu uygulaması: plan

Tarih: 8 Aralık 2026. Durum: onay bekliyor, henüz kod yazılmadı.

## 1. Amaç
E4N, Overseas Marketing, Phronarch ve sonradan eklenecek şirketler için tek bir randevu sistemi.
Biz şirket hesabı açarız, kişi ekleriz, link göndeririz. Karşı taraf uygun saati seçer. Toplantı Google Takvim'e düşer.

## 2. Hazır repo araştırması

| Repo | Lisans / teknoloji | Neden temel almıyoruz |
|---|---|---|
| [calcom/cal.diy](https://github.com/calcom/cal.diy) | MIT, Next.js | Teams ve Organizations kaldırılmış; README kişisel, üretim dışı kullanım öneriyor |
| [easyappointments](https://github.com/alextselegidis/easyappointments) | GPL-3.0, PHP | Birden fazla ayrı şirket desteği belirtilmiyor; tek şirket kurulumu gibi görünüyor |
| [calit](https://github.com/simasch/calit) | AGPL-3.0, Java | Çok kullanıcılı ama şirket/ekip yapısı yok; çok küçük proje |

Karar: kendimiz yazıyoruz. Yukarıdakilerden kod kopyalamıyoruz, yalnızca akış fikri alıyoruz.

## 3. Teknoloji
- Next.js + TypeScript (arayüz ve sunucu tek projede)
- PostgreSQL + Prisma
- Google ile giriş (OAuth) ve Google Calendar API
- Tailwind + shadcn/ui, siyah beyaz tema
- Barındırma: Vercel + yönetilen Postgres (alternatif: kendi sunucunuzda Docker)

## 4. Sistemler

### 4.1 Şirketler
- Şirketi yalnızca süper admin (biz) oluşturur. Dışarıya açık kayıt yok.
- Alanlar: ad, link adı (slug), logo, saat dilimi, aktif/pasif.
- Her kayıt şirkete bağlıdır; bir şirket diğerinin verisini göremez.

### 4.2 Kullanıcılar ve roller
- Roller: süper admin, şirket yöneticisi, üye.
- Kişi e-posta ile davet edilir, Google ile giriş yapar. Davetsiz giriş reddedilir.
- Bir kişi birden fazla şirkette olabilir.

### 4.3 Google Takvim senkronizasyonu
- Takvim bağlantısı kişiye aittir, şirkete değil. Böylece bir şirketten alınan randevu diğerinde de o saati kapatır.
- Dolu saatler: kişinin seçtiği takvimlerden free/busy okunur (etkinlik içeriği okunmaz).
- Yazma: randevu, katılımcıları ve Google Meet linkiyle takvime eklenir. Davet e-postasını Google gönderir.
- Google'da silinen/taşınan randevunun sisteme yansıması: push bildirimi + düzenli kontrol.
- Token'lar şifreli saklanır. Bağlantı koparsa o kişinin saatleri kapatılır ve uyarı gösterilir.

### 4.4 Toplantı tipleri
- Şirket ayarında: 30 dk, 60 dk (istenirse başka süreler).
- Alanlar: ad, süre, açıklama, konum (Meet / telefon / adres), ara süre, en erken rezervasyon, kaç gün ileriye.
- Atama: (a) belirli kişi, (b) ekipten müsait olan biri (sırayla dağıtım), (c) herkes birlikte.

### 4.5 Müsaitlik
- Kişinin haftalık çalışma saatleri ve izin/tatil istisnaları.
- Boş saat = çalışma saati − Google'daki dolu saatler − sistemdeki randevular − ara süreler.
- Veritabanında UTC saklanır; ziyaretçi kendi saat diliminde görür.

### 4.6 Herkese açık randevu sayfası
- Linkler: `/sirket`, `/sirket/toplanti-tipi`, `/sirket/kisi/toplanti-tipi`
- Akış: gün seç → saat seç → ad, e-posta, not → onay. Ziyaretçi hesap açmaz.
- Çifte rezervasyon: kayıt anında Google tekrar kontrol edilir; veritabanı aynı kişiye çakışan kaydı reddeder.
- Bot koruması: istek sınırı ve gizli alan.

### 4.7 Randevu yönetimi
- İptal ve erteleme için e-postadaki özel link.
- Panelde yaklaşan, geçmiş, iptal listesi.

### 4.8 Bildirimler
- İlk sürüm: Google Takvim daveti ve güncelleme e-postaları.
- Sonra: şirket markalı e-posta ve hatırlatma (ayrı e-posta servisi gerekir).

### 4.9 Yönetim paneli
- Süper admin: şirketler.
- Şirket yöneticisi: kişiler, toplantı tipleri, ayarlar, tüm randevular.
- Üye: takvim bağlantısı, çalışma saatleri, kendi randevuları, link kopyalama.

### 4.10 Tasarım
- Yalnızca siyah, beyaz, gri. Tek yazı tipi, bol boşluk, ince çizgiler.
- Mobil öncelikli randevu sayfası. Arayüz Türkçe, İngilizceye hazır.

## 5. Veri modeli
`Company`, `User`, `Membership` (rol), `Invite`, `CalendarConnection`, `AvailabilityRule`, `AvailabilityException`, `EventType`, `EventTypeHost`, `Booking`, `BookingHost`

## 6. Google tarafında dikkat
- Google Cloud projesi, OAuth istemcisi ve alan adı gerekir.
- "Testing" durumundaki harici uygulamada bağlantılar 7 günde bir düşer; gerçek kullanımda "In production" yapılmalı.
- Doğrulanmamış uygulamada 100 kullanıcı sınırı ve uyarı ekranı vardır ([Google](https://support.google.com/cloud/answer/13464323)).
- Etkinlik okuma/yazma izinleri hassas sayılabilir; doğrulama için alan adı, gizlilik politikası, tanıtım videosu gerekir ve 10 güne kadar sürebilir ([Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)). Hangi iznin hangi sınıfta olduğu Cloud Console'da kontrol edilecek.
- Tüm kullanıcılar tek bir Google Workspace'te ise "Internal" uygulama seçilebilir.
- Randevu alan ziyaretçiler Google izni vermez.

## 7. Aşamalar
| Aşama | İçerik | Bitti sayılması için |
|---|---|---|
| 0 | Proje iskeleti, veritabanı, tema | Yerelde açılıyor |
| 1 | Giriş, şirketler, kişiler, roller | Şirketler birbirinin verisini göremiyor (test) |
| 2 | Çalışma saatleri, toplantı tipleri, saat hesaplama | Saat dilimi ve ara süre testleri geçiyor |
| 3 | Herkese açık sayfa ve rezervasyon | Aynı saate iki kayıt alınamıyor (test) |
| 4 | Google Takvim, Meet | Gerçek hesapta dolu saat kapanıyor, randevu takvime düşüyor |
| 5 | İptal, erteleme, ekip dağıtımı | Uçtan uca denendi |
| 6 | Yayına alma, Google doğrulama | Alan adında çalışıyor |

## 8. İlk sürümde olmayanlar
Ödeme, Outlook/Apple takvim, SMS/WhatsApp, mobil uygulama, şirket başına özel alan adı.

## 9. Açık kararlar (varsayılanlarıyla)
1. Ekip linkinde kim atanır? Varsayılan: üç seçenek de olur, toplantı tipinde seçilir; önce "belirli kişi" yapılır.
2. Kişiler hangi Google hesabını kullanıyor? Varsayılan: karışık (gmail + farklı domainler), yani "External" uygulama.
3. Nerede yayınlanacak? Varsayılan: Vercel, örneğin `randevu.<alanadiniz>`.
