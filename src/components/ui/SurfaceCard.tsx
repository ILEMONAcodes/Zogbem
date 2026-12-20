import type { ReactNode } from 'react';

interface SurfaceCardProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}

export function SurfaceCard({
  title,
  description,
  action,
  children,
  className = '',
  id,
}: SurfaceCardProps) {
  return (
    <section
      id={id}
      className={`rounded-xl border border-hairline bg-surface p-5 sm:p-6 ${className}`}
    >
      {(title || description || action) && (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-semibold tracking-tight text-ink sm:text-lg">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                {description}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
