# Şirket sistemine webhook (tek yönlü)

Kabumi, bir şirketin randevusu **alındığında, ertelendiğinde veya iptal edildiğinde** o şirketin kendi sistemine
imzalı bir `POST` gönderir. Adres ve imza anahtarı, sistem yöneticisi tarafından
**Panel → Şirket → "Şirket sistemine bildirim (webhook)"** bölümünden girilir.

## İstek

Başlıklar:

| Başlık | Anlamı |
| --- | --- |
| `x-kabumi-event` | `booking.created`, `booking.rescheduled`, `booking.cancelled` veya `ping` (test) |
| `x-kabumi-delivery` | Olay numarası. Aynı olay yeniden denenirse aynı gelir; **tekrarı bununla ayıklayın.** |
| `x-kabumi-timestamp` | Gönderim zamanı (saniye). 5 dakikadan eski istekleri reddetmeniz önerilir. |
| `x-kabumi-signature` | `sha256=` + HMAC-SHA256(anahtar, `<timestamp>.<ham gövde>`) |

Gövde (JSON):

```json
{
  "id": "42",
  "event": "booking.created",
  "sent_at": "2026-12-10T09:00:00.000Z",
  "company": { "slug": "e4n", "name": "E4N" },
  "booking": {
    "id": 17,
    "status": "confirmed",
    "starts_at": "2026-12-14T11:00:00.000Z",
    "ends_at": "2026-12-14T11:30:00.000Z",
    "timezone": "Europe/Istanbul",
    "created_at": "2026-12-10T08:59:58.000Z",
    "type": { "id": 3, "name": "Tanışma görüşmesi", "duration_min": 30 },
    "location": { "kind": "meet", "detail": "", "meet_url": "https://meet.google.com/..." },
    "guest": { "name": "Ayşe Yılmaz", "first_name": "Ayşe", "last_name": "Yılmaz", "email": "ayse@ornek.com", "phone": "", "organization": "", "note": "" },
    "answers": [],
    "marketing_consent": false,
    "hosts": [{ "name": "Kaan", "email": "kaan@e4n.com" }]
  }
}
```

Notlar:

- Gövde, **gönderim anındaki** randevu durumudur. Gecikmeli gelen bir `created` olayında `status` artık `cancelled`
  olabilir. Bu yüzden randevuyu **`booking.id` ile ekle-veya-güncelle (upsert)** yazın, olay türüne göre sıra varsaymayın.
- Randevunun gizli yönetim linki (token) gönderilmez.
- `marketing_consent` yalnızca açık rızanın verilip verilmediğini söyler; rıza metni kabumi'dedir.

## Cevap ve yeniden deneme

- `2xx` dönerseniz olay teslim edilmiş sayılır. Başka her cevap ve zaman aşımı (8 sn) başarısızlıktır.
- Yönlendirme (3xx) izlenmez, başarısız sayılır.
- Başarısız olay 1 dk, 5 dk, 30 dk, 2 saat, 6 saat sonra yeniden denenir. Altı denemeden sonra panelde
  **Başarısız** görünür ve sistem yöneticisi **Tekrar dene** ile yeniden gönderebilir.
- Teslim "en az bir kez"dir: aynı olay iki kez gelebilir.

## Doğrulama örneği (Node.js)

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verify(rawBody, headers, secret) {
  const timestamp = headers['x-kabumi-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const given = String(headers['x-kabumi-signature'] ?? '');
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
```

İmza **ham gövde** üzerinden hesaplanır; JSON'u ayrıştırıp yeniden yazmadan önce doğrulayın.
