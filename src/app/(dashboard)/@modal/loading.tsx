/** Kerangka isian saat form pop up sedang disiapkan server. */
export default function LoadingForm() {
  return (
    <div aria-hidden className="animate-pulse space-y-5">
      <div className="h-7 w-48 rounded-md bg-muted" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="space-y-2">
            <div className="h-3 w-24 rounded bg-muted" />
            <div className="h-10 rounded-md bg-muted" />
          </div>
        ))}
      </div>
      <div className="h-10 w-32 rounded-full bg-muted" />
    </div>
  );
}
