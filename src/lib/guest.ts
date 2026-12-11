import { BookingError } from './booking.ts';

export type Question = { label: string; required: boolean };

/** Panelde her satır bir soru; sonu * ile biten zorunludur. */
export function parseQuestions(text: string): Question[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((line) => ({ label: line.replace(/\s*\*+$/, '').slice(0, 120), required: line.endsWith('*') }))
    .filter((q) => q.label);
}

export const formatQuestions = (questions: Question[]) =>
  questions.map((q) => (q.required ? `${q.label} *` : q.label)).join('\n');

/** Herkese açık formdan gelen veriyi okur ve zorunlu alanları sunucuda da denetler. */
export function guestFromForm(form: FormData, questions: Question[]) {
  const text = (key: string, max = 200) => String(form.get(key) ?? '').trim().slice(0, max);
  const lastName = text('lastName', 80);
  const phone = text('phone', 40);
  if (form.get('kvkk') !== 'on') throw new BookingError('Devam etmek için aydınlatma metnini okuduğunuzu işaretleyin.');
  if (!lastName) throw new BookingError('Lütfen soyadınızı yazın.');
  if (phone.replace(/\D/g, '').length < 7 || !/^[\d\s()+.-]+$/.test(phone)) {
    throw new BookingError('Telefon numarası geçersiz.');
  }
  const answers = questions.map((question, i) => {
    const answer = text(`q${i}`, 500);
    if (question.required && !answer) throw new BookingError(`"${question.label}" alanı zorunlu.`);
    return { question: question.label, answer };
  });
  return {
    name: text('name', 80),
    lastName,
    email: String(form.get('email') ?? ''),
    phone,
    organization: text('organization', 120),
    note: String(form.get('note') ?? ''),
    answers: answers.filter((a) => a.answer),
    privacyAck: true,
    // Açık rıza isteğe bağlıdır: işaretlenmemesi randevuyu engellemez.
    marketingConsent: form.get('riza') === 'on',
    whatsappOk: form.get('whatsapp') === 'on',
  };
}
