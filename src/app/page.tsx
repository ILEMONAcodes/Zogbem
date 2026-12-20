import { getVerifiedCustomerSession } from '@/lib/auth/customer-session';
import { CustomerShell } from '@/components/shells/CustomerShell';

export const dynamic = 'force-dynamic';

export default async function CustomerHomePage() {
  const { session, dbConfigured } = await getVerifiedCustomerSession();

  return (
    <CustomerShell
      initialSession={{
        dbConfigured,
        authenticated: Boolean(session),
        userId: session?.userId ?? null,
        customerId: session?.customerId ?? null,
        isAnonymous: session?.isAnonymous ?? false,
        displayName: session?.displayName ?? null,
        contactPhone: session?.contactPhone ?? null,
        phoneVerified: session?.phoneVerified ?? false,
      }}
    />
  );
}
