import Link from "next/link";

/**
 * Navigasi halaman sederhana (server component). `hrefFor(n)` membuat URL
 * untuk halaman n; label sudah diterjemahkan pemanggil.
 */
export function Pager({
  page,
  totalPages,
  summary,
  prevLabel,
  nextLabel,
  hrefFor
}: {
  page: number;
  totalPages: number;
  summary: string;
  prevLabel: string;
  nextLabel: string;
  hrefFor: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm text-muted-foreground">
      <span>{summary}</span>
      <div className="flex gap-2">
        {page > 1 && (
          <Link href={hrefFor(page - 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            {prevLabel}
          </Link>
        )}
        {page < totalPages && (
          <Link href={hrefFor(page + 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            {nextLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
