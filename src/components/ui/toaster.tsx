'use client';

import { Toaster as SonnerToaster } from 'sonner';

/** Toast host (plan §5.3) — sonner, themed to the app tokens. */
export function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      closeButton
      richColors={false}
      toastOptions={{
        classNames: {
          toast:
            'rounded-[var(--radius)] border border-border bg-surface text-foreground shadow-md',
        },
      }}
    />
  );
}
