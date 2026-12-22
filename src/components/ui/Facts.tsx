/** Daftar "label: nilai" untuk halaman detail (hanya baca); nilai kosong tampil sebagai "-". */
export function Facts({ items }: { items: { label: string; value: React.ReactNode; wide?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className={i.wide ? "sm:col-span-2" : undefined}>
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="whitespace-pre-line break-words text-foreground">{i.value || "-"}</dd>
        </div>
      ))}
    </dl>
  );
}
