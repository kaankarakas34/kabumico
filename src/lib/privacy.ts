// KVKK metinleri. Varsayılanlar TASLAKTIR; yayına almadan önce hukukçuya kontrol ettirilmelidir.
// Uygulamanın veriyle yaptığı değişirse metinleri güncelleyin.

/** Her marka için panelden doldurulan alanlar; metinlerdeki [yer tutucu] yerine yazılır. */
export const LEGAL_FIELDS = [
  { key: 'unvan', label: 'Tam ticaret unvanı', token: 'ticaret unvanı' },
  { key: 'adres', label: 'Açık adres', token: 'açık adres' },
  { key: 'sicil', label: 'MERSİS veya vergi no', token: 'MERSİS veya vergi no' },
  { key: 'eposta', label: 'KVKK başvuru e-postası', token: 'başvuru e-posta adresi' },
  { key: 'sure', label: 'Saklama süresi (örn. 2 yıl)', token: 'saklama süresi' },
  { key: 'barindirma', label: 'Barındırma sağlayıcısı ve ülkesi', token: 'barındırma sağlayıcısı ve ülkesi' },
  { key: 'aktarim', label: 'Yurt dışı aktarım dayanağı (hukukçu belirlemeli)', token: 'yurt dışı aktarım dayanağı' },
] as const;

export type Legal = Partial<Record<(typeof LEGAL_FIELDS)[number]['key'], string>>;
export type LegalCompany = { name: string; privacy_text: string; consent_text: string; legal: Legal };

const privacyTemplate = (company: string) => `${company} Randevu Formu Aydınlatma Metni

1. Veri sorumlusu
6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") uyarınca veri sorumlusu [ticaret unvanı] şirketidir. Adres: [açık adres]. MERSİS / vergi no: [MERSİS veya vergi no].

2. İşlenen kişisel veriler
Ad, soyad, e-posta adresi, telefon numarası, varsa şirket/kurum bilgisi, formdaki sorulara verdiğiniz yanıtlar ve notunuz; randevu tarihi ve saati; görüşmeye ilişkin ekibimizin tuttuğu notlar. İşlem güvenliği için IP adresiniz kısa süreli olarak kullanılır.

3. İşleme amaçları
Randevunuzu oluşturmak, ertelemek veya iptal etmek; takvim daveti ve görüşme bağlantısı göndermek; görüşmeyi hazırlamak ve sonrasında talebinizi takip etmek; müşteri ilişkileri kayıtlarını tutmak; sistemin kötüye kullanımını önlemek. Ayrıca açık rıza vermeniz halinde duyuru, etkinlik ve tanıtım iletileri göndermek.

4. Toplama yöntemi ve hukuki sebep
Verileriniz bu internet sitesindeki randevu formu ile elektronik ortamda toplanır. KVKK m.5/2-c (sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması) ve m.5/2-f (temel hak ve özgürlüklerinize zarar vermemek kaydıyla meşru menfaat) hukuki sebeplerine dayanılarak işlenir. Duyuru ve tanıtım iletileri ile WhatsApp randevu bildirimleri yalnızca açık rızanıza (m.5/1) dayanır; WhatsApp numaranıza reklam gönderilmez.

5. Aktarım
Takvim daveti ve görüntülü görüşme için adınız, e-posta adresiniz ve notunuz Google (Google Takvim ve Google Meet) hizmetlerine aktarılır; bu hizmetlerin sunucuları yurt dışında bulunabilir. Yurt dışı aktarımın dayanağı: [yurt dışı aktarım dayanağı]. WhatsApp bildirimine izin verirseniz adınız ve telefon numaranız WhatsApp (Meta) ve mesaj sağlayıcısına (Kapso) aktarılır. Veriler ayrıca barındırma hizmeti aldığımız [barındırma sağlayıcısı ve ülkesi] ile ve yasal zorunluluk halinde yetkili kamu kurumlarıyla paylaşılabilir.

6. Saklama süresi
Verileriniz [saklama süresi] boyunca saklanır; süre sonunda veya işleme sebebi ortadan kalktığında silinir, yok edilir veya anonim hale getirilir. Telefon numaranız görüşme bittiğinde veya iptal edildiğinde randevu sisteminden silinir; randevu anında markanın kendi üyelik veya müşteri sistemine aktarıldıysa orada bu süre boyunca saklanır.

7. Haklarınız
KVKK m.11 uyarınca; verilerinizin işlenip işlenmediğini öğrenme, işlenmişse bilgi isteme, işlenme amacını ve amaca uygun kullanılıp kullanılmadığını öğrenme, yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini isteme, KVKK m.7 çerçevesinde silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan üçüncü kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz sonucu aleyhinize bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğrarsanız zararın giderilmesini talep etme haklarına sahipsiniz.

8. Başvuru
Taleplerinizi [başvuru e-posta adresi] adresine veya yazılı olarak [açık adres] adresine iletebilirsiniz.`;

const consentTemplate = (company: string) => `${company} Açık Rıza Metni

Aydınlatma metnini okudum. Ad, soyad, e-posta adresi, telefon numarası ve şirket/kurum bilgimin, [ticaret unvanı] tarafından hizmet, etkinlik, duyuru ve kampanyalar hakkında bana bilgi vermek ve tanıtım yapmak amacıyla işlenmesine; bu amaçla e-posta, SMS, telefon araması veya mesajlaşma uygulamaları üzerinden benimle iletişime geçilmesine açık rıza veriyorum.

Bu rıza isteğe bağlıdır; vermemem randevu almamı etkilemez.

Rızamı dilediğim zaman [başvuru e-posta adresi] adresine yazarak geri alabilirim. Geri alma, o tarihten sonrası için geçerlidir.`;

/** WhatsApp izni için sabit metin. Doldurulmamış alan yerine marka adı ve randevu adresi yazılır. */
export const whatsappConsent = (company: LegalCompany) => `${company.name} WhatsApp Bildirimi Açık Rıza Metni

Telefon numaramın ve adımın, ${company.legal.unvan || company.name} tarafından yalnızca aldığım randevuyla ilgili bildirimleri (randevu bilgisi, değişiklik ve hatırlatma) WhatsApp üzerinden göndermek amacıyla işlenmesine açık rıza veriyorum.

Reklam, kampanya veya tanıtım mesajı gönderilmez.

Mesajın iletilebilmesi için adım, telefon numaram ve randevu bilgim yurt dışında bulunan mesaj sağlayıcısı Kapso ve WhatsApp (Meta) hizmetlerine aktarılır; bu hizmetler ileti kayıtlarını kendi koşullarına göre saklayabilir. Bu aktarıma açık rıza veriyorum.

Telefon numaram görüşme bittiğinde veya iptal edildiğinde randevu sisteminden silinir. Randevu anında markanın kendi üyelik veya müşteri sistemine aktarıldıysa orada Aydınlatma Metni'nde belirtilen süreyle saklanır.

Bu rıza isteğe bağlıdır; vermemem randevu almamı etkilemez. Rızamı dilediğim zaman ${company.legal.eposta || 'randevu@kabumi.co'} adresine yazarak geri alabilirim.`;

export const DOCS = {
  aydinlatma: { column: 'privacy_text', title: 'Aydınlatma metni', template: privacyTemplate },
  'acik-riza': { column: 'consent_text', title: 'Açık rıza metni', template: consentTemplate },
} as const;
export type DocKind = keyof typeof DOCS;

/** Düzenlenebilir ham metin (yer tutucular duruyor). */
export const rawDoc = (kind: DocKind, company: LegalCompany) =>
  company[DOCS[kind].column] || DOCS[kind].template(company.name);

/** Ziyaretçinin gördüğü metin: doldurulan alanlar yerine yazılır. */
export const renderDoc = (kind: DocKind, company: LegalCompany) =>
  LEGAL_FIELDS.reduce((text, field) => {
    const value = company.legal[field.key];
    return value ? text.replaceAll(`[${field.token}]`, () => value) : text;
  }, rawDoc(kind, company));

/** Doldurulmamış [yer tutucu] kaldıysa metin henüz yayına hazır değildir. */
export const isDraft = (text: string) => /\[[^\]]+\]/.test(text);
