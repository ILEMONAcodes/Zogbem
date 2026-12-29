import { getCanonicalAppOrigin } from '@/config/env';

/**
 * Verifies request origin for cookie-authenticated state-changing endpoints.
 * If an Origin header is supplied, it MUST match either the incoming target host
 * (`x-forwarded-host` first entry or `host`) or the server's validated canonical
 * public application origin (`NEXT_PUBLIC_APP_URL`), preventing cross-origin
 * spoofing even when a custom header is present while remaining resilient behind
 * reverse proxies that forward internal host headers.
 */
export function verifyMutationOrigin(request: Pick<Request, 'headers'>): boolean {
  const origin = request.headers.get('origin');
  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim() || null;

  if (origin) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      return false;
    }

    if (host && parsedOrigin.host.toLowerCase() === host.toLowerCase()) {
      return true;
    }

    const canonicalOrigin = getCanonicalAppOrigin();
    if (
      canonicalOrigin.ok &&
      parsedOrigin.origin.toLowerCase() === canonicalOrigin.origin.toLowerCase()
    ) {
      return true;
    }

    return false;
  }

  const xRequestedWith = request.headers.get('x-requested-with');
  return xRequestedWith === 'XMLHttpRequest' || xRequestedWith === 'ZOGBEM';
}
