import Link from 'next/link';
import { BRAND_CONFIG } from '@/config/brand';

interface BrandWordmarkProps {
  href?: string;
  inverted?: boolean;
}

export function BrandWordmark({ href = '/', inverted = false }: BrandWordmarkProps) {
  return (
    <Link
      href={href}
      className={`inline-flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-amber ${
        inverted ? 'text-white' : 'text-brand-navy'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold tracking-normal ${
          inverted
            ? 'bg-brand-amber text-brand-navy'
            : 'bg-brand-navy text-brand-amber'
        }`}
      >
        {BRAND_CONFIG.name.slice(0, 1)}
      </span>
      <span>{BRAND_CONFIG.name}</span>
    </Link>
  );
}
