# kabumi.co

E4N, Overseas Marketing, Phronarch ve sonradan eklenecek şirketler için randevu uygulaması. Tasarım kararları: [PLAN.md](PLAN.md).

## Yerelde çalıştırma
Node 22+ gerekir. Veritabanı kurmaya gerek yoktur (gömülü Postgres, `.data/`).

```powershell
npm install
```

```powershell
Copy-Item .env.example .env.local
```

```powershell
npm run seed
```

```powershell
npm run dev
```

Panel: http://localhost:3000/panel. İlk giriş: `SUPER_ADMIN_EMAILS` içindeki e-posta ve `.env.local` içindeki
`SUPER_ADMIN_PASSWORD`. Diğer kişilerin şifresini süper admin "Şirket ve kullanıcılar" sayfasından verir;
herkes kendi şifresini "Şifrem" sayfasından değiştirir.
Ekipten biri `/kayit` sayfasından hesap isteği gönderebilir; süper admin onaylayana kadar giriş yapamaz.
Google ile de istek gönderilebilir (adres doğrulanmış olur). E-posta ile gelen isteklerde doğrulama yoktur,
onaylamadan önce isteği kişinin gönderdiğinden emin olun. Onay ve şirket erişimi "Hesaplar" sayfasındadır.
`npm run seed` komutunu sunucu kapalıyken çalıştırın.

## Google Takvim'i açmak
1. Google Cloud'da proje açın, **Google Calendar API**'yi etkinleştirin.
2. OAuth onay ekranını hazırlayın. İzinler: `openid`, `email`, `profile`, `calendar.freebusy`, `calendar.events`.
3. "Web application" OAuth istemcisi oluşturun. Yönlendirme adresi: `{APP_URL}/api/google/callback`.
4. `.env.local` içine `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` yazın.
5. `SUPER_ADMIN_EMAILS` değerine kendi Google e-postanızı ekleyin.

"Testing" durumunda yalnızca test kullanıcıları girer ve bağlantı 7 günde bir düşer.
Google ayarlandıktan sonra takvimini bağlamayan kişiye randevu alınamaz.

## Hatırlatma, eşitleme, diğer takvimler
- Google Cloud'da şu izin de eklenmelidir: `calendar.calendarlist.readonly`. Daha önce bağlananlar panelden "İzinleri güncelle" demelidir.
- WhatsApp bildirimi isteğe bağlıdır, yalnızca formda izin verene gider: [docs/whatsapp.md](docs/whatsapp.md).
- Randevu alınınca, ertelenince ve iptal edilince ziyaretçiye `randevu@kabumi.co` kutusundan e-posta gider (katılım
  linki ve takvime ekleme bağlantılarıyla). Bunun için `SMTP_PASS` gerekir; yoksa e-posta gönderilmez. Google ve takvim
  sahibinin kişisel adresi ziyaretçiye e-posta atmaz. Görüşmeden 1 gün ve 30 dakika önce hatırlatılır. Randevu o süreden kısa zaman kala
  alındıysa o hatırlatma atlanır. Takvim sahibine Google'ın kendi hatırlatması kurulur.
- Google'da silinen randevu iptal edilir, taşınanın saati güncellenir.
- Dolu saat için birincil takvime ek olarak, Google'da işaretli ve yazma yetkiniz olan takvimlere bakılır.
- Eşitleme ve hatırlatma sürekli açık sunucuda 2 dakikada bir çalışır. Vercel'de [docs/zamanlayici.sql](docs/zamanlayici.sql)
  ile Supabase dakikada bir tetikler.
- Davet ve Google Meet linki, "Google Meet" konumlu görüşmelerde Google tarafından otomatik gönderilir.

## Panel
Ekip takvimi (haftalık), panelden elle randevu, geçmiş görüşmeler için geldi / gelmedi ve görüşme notu.

## Canlıya alma (Vercel + Supabase)
1. Supabase'de proje açın. **Connect** düğmesinden **Transaction pooler** adresini (port 6543) alın.
   Database ayarlarındaki SSL bölümünden sertifikayı indirin. Uygulama tabloları ilk açılışta kendisi oluşturur
   ve hepsinde RLS'yi açar.
2. Vercel ortam değişkenleri: `DATABASE_URL`, `DATABASE_CA`, `APP_URL` (https), `SUPER_ADMIN_EMAILS`,
   uzun ve rastgele bir `SUPER_ADMIN_PASSWORD`, Google değerleri, `TOKEN_ENCRYPTION_KEY`.
3. Ek ayar gerekmez: [zamanlayıcı](.github/workflows/cron.yml) 5 dakikada bir `/api/cron` adresini GitHub'ın
   imzalı kimlik belgesiyle çağırır. Alan adı `https://kabumi.co` değilse depo değişkeni `APP_URL` ekleyin.
   GitHub gecikebilir ve 60 gün hareketsiz kalan depoda zamanlayıcıyı durdurur.

Sürekli açık bir sunucuda 3. adıma gerek yoktur; işler sunucu içinde çalışır.

## Komutlar
`npm test`, `npm run typecheck`, `npm run build`

## Kullanım kapsamı ve CRM

Uygulama yalnızca kendi ekibimiz içindir; ticari satış, ödeme alma ve paket yönetimi kapsam dışıdır.

- Randevu formu ad, soyad, e-posta, telefon, kurum (isteğe bağlı), not ve şirkete özel sorular toplar.
  Ek sorular şirket sayfasındaki "Randevu formu soruları" bölümünden yazılır.
- Her randevu alan, o şirketin **Kontaklar** listesine eklenir (şirket + e-posta tektir). Form herkese açık
  olduğu için sonraki randevular dolu alanları ezmez; düzeltme panelden yapılır.
- Durum (Yeni, Görüşüldü, Takipte, Müşteri, Olumsuz), notlar ve randevu geçmişi kontak sayfasındadır.
- Yetki: süper admin hepsini, şirket yöneticisi şirketinin tamamını, üye yalnızca kendisiyle randevusu
  olanları görür. CSV dışa aktarma ve silme yöneticilere açıktır.
- KVKK: her şirketin `/<sirket>/aydinlatma` sayfası vardır; formda "okudum" kutusu zorunludur ve onay zamanı
  randevuya yazılır. Varsayılan metin taslaktır: köşeli parantezli yerler doldurulmalı, hukukçu kontrol etmelidir.
  Metnin eski sürümleri saklanmaz; saklama süresi dolan kayıtlar otomatik silinmez.
- Açık rıza ayrı ve isteğe bağlı bir kutudur (`/<sirket>/acik-riza`). Verildiği an ve gösterilen metin randevuyla
  saklanır; kontakta "İzinli" görünür, CSV'ye yazılır ve panelden geri alınabilir.
- Her markanın unvan, adres, başvuru e-postası vb. alanları şirket sayfasındaki KVKK bölümünden doldurulur.
- E-posta doğrulaması yoktur: formu dolduran, yazdığı adresin sahibi olduğunu kanıtlamaz. Ticari ileti
  gönderilecekse İYS yükümlülükleri ayrıca hukukçuyla netleştirilmelidir.
- Kontaklar randevu tarihine göre süzülebilir (iptal edilenler sayılmaz).

## Henüz olmayanlar
- Markalı (tasarımlı) e-posta; onay ve hatırlatma düz metin gider
- Şirket logosu
- Sunucu kopyaları arasında ortak istek sınırı
