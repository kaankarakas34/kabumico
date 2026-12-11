import { notFound } from 'next/navigation';
import { getDb } from '../lib/db.ts';
import { isDraft, renderDoc, whatsappConsent, type DocKind, type LegalCompany } from '../lib/privacy.ts';
import { Card } from './ui.tsx';

export async function LegalPage({ slug, kind }: { slug: string; kind: DocKind | 'whatsapp-riza' }) {
  const [company] = await (await getDb()).query<LegalCompany>(
    'SELECT name, privacy_text, consent_text, legal FROM companies WHERE slug = $1 AND active',
    [slug],
  );
  if (!company) notFound();
  const text = kind === 'whatsapp-riza' ? whatsappConsent(company) : renderDoc(kind, company);
  const [title, ...body] = text.split('\n');

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <Card className="p-6 sm:p-10">
        {isDraft(text) && (
          <p role="status" className="mb-6 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm font-medium">
            Taslak: bu metin henüz tamamlanmadı.
          </p>
        )}
        <h1 className="text-2xl font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
        <div className="mt-4 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink-2">{body.join('\n').trim()}</div>
      </Card>
    </main>
  );
}
