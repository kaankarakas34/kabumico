import { CombinedBooking } from '../../components/CombinedBooking.tsx';

export const dynamic = 'force-dynamic';

export default async function CompanyPage(props: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ hata?: string }>;
}) {
  const { company } = await props.params;
  const { hata } = await props.searchParams;
  return <CombinedBooking companySlug={company} error={hata} />;
}
