# WhatsApp bildirimi

Formda "WhatsApp'tan bana bildir" kutusunu işaretleyen ziyaretçiye; randevu alındığında, ertelendiğinde,
görüşmeden 1 gün ve 30 dakika önce şablon mesaj gider. Kutu yalnızca aşağıdaki ayarlar varsa görünür. Aşağıdaki ortam değişkenleri yoksa WhatsApp kapalıdır, e-posta yine gider.

## Gerekenler
1. WhatsApp'a bağlı bir işletme numarası: Kapso (ücretsiz plan) veya doğrudan Meta WhatsApp Cloud API.
2. Meta'nın onayladığı **UTILITY** şablonu. Ad: `randevu_bilgilendirme`, dil: Türkçe (`tr`), gövde:

```text
Merhaba {{1}}, {{2}} ile oluşturduğunuz randevuya ait bilgilendirmedir. Randevu zamanı: {{3}}. Katılım bilgisi: {{4}}. Randevunuzu ertelemek veya iptal etmek için {{5}} adresini kullanın.
```

Örnek değerler: Ayşe · E4N · 17 Aralık 2026 Perşembe saat 11:30 · https://meet.google.com/abc-defg-hij · https://kabumi.co/randevu/ornek

3. Vercel ortam değişkenleri:
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `KAPSO_API_KEY` (Kapso ile) **veya** `WHATSAPP_TOKEN` (doğrudan Meta ile)

Mesaj ücretini Meta, teslim edilen şablon başına alır.

## KVKK

Rıza metni: `/<marka>/whatsapp-riza` (kaynağı `src/lib/privacy.ts`). Rıza zamanı ve metni randevuda saklanır;
telefon numarası görüşme bitince veya iptalde randevudan ve müşteri kaydından silinir. Yurt dışı aktarım dayanağını hukukçu onaylamalıdır.
