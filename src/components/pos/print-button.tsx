'use client';

/**
 * Print trigger for the printable receipt (plan A8, U3).
 *
 * The MVP ships print-only HTML — no server-side PDF renderer — so the
 * receipt is printed through the browser's print dialog.
 */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {label}
    </button>
  );
}
