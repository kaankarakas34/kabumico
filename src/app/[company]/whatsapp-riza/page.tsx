import { LegalPage } from '../../../components/LegalPage.tsx';

export const dynamic = 'force-dynamic';

export default async function Page(props: { params: Promise<{ company: string }> }) {
  return <LegalPage slug={(await props.params).company} kind="whatsapp-riza" />;
}
