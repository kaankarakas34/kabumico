// WhatsApp şablon mesajı. Kapso ve Meta'nın kendi API'si aynı gövdeyi kabul eder; hangisinin anahtarı
// ayarlıysa o kullanılır. Ayarlı değilse WhatsApp kapalıdır. Kurulum: docs/whatsapp.md
export const whatsappConfigured = () =>
  Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && (process.env.KAPSO_API_KEY || process.env.WHATSAPP_TOKEN));

/** "0532 123 45 67" -> "905321234567". Ülke kodu yazılmamış yabancı numara Türkiye sayılmaz. */
export function toWhatsappNumber(raw: string | null | undefined): string | null {
  const text = String(raw ?? '').trim();
  let digits = text.replace(/\D/g, '');
  if (!text.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (/^05\d{9}$/.test(digits)) digits = `9${digits}`;
    else if (/^5\d{9}$/.test(digits)) digits = `90${digits}`;
    else if (!/^905\d{9}$/.test(digits)) return null;
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function whatsappRequest(to: string, params: string[]) {
  const kapso = process.env.KAPSO_API_KEY;
  const id = encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID ?? '');
  const base = kapso ? 'https://api.kapso.ai/meta/whatsapp' : 'https://graph.facebook.com';
  return {
    url: `${base}/v24.0/${id}/messages`,
    headers: {
      'content-type': 'application/json',
      ...(kapso ? { 'x-api-key': kapso } : { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }),
    },
    body: {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: process.env.WHATSAPP_TEMPLATE || 'randevu_bilgilendirme',
        language: { code: process.env.WHATSAPP_LANGUAGE || 'tr' },
        components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }],
      },
    },
  };
}

export async function sendWhatsapp(to: string, params: string[]) {
  const { url, headers, body } = whatsappRequest(to, params);
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`WhatsApp ${response.status}: ${(await response.text()).slice(0, 300)}`);
}
