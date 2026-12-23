import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { getJakartaToday } from "@/lib/format";
import { readiness, type ReadinessItem } from "@/lib/compliance/readiness";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Kesiapan pemeriksaan protokol oleh MPD dan PPAT, dihitung dari data di Nexora. */
export default async function ReadinessPage(props: Async<{ searchParams: { year?: string } }>) {
  const { tp } = await getT();
  const { searchParams } = await unwrapProps(props);
  await requirePermission(PERMISSIONS.VIEW_REPERTORIUM);
  const now = getJakartaToday().getUTCFullYear();
  const y = Number(searchParams.year);
  const year = Number.isInteger(y) && y >= 2000 && y <= now ? y : now;
  const data = await readiness(year);

  const list = (items: ReadinessItem[]) => (
    <ul className="divide-y divide-border">
      {items.map((i) => (
        <li key={i.key} className="flex gap-3 py-3">
          {i.total ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-status-due-soon" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-on-track" />}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold text-foreground">
              {tp(i.title)}
              <span className="ml-2 font-normal text-muted-foreground">{i.total ? i.total : tp("aman")}</span>
            </p>
            {i.total > 0 && (
              <>
                <p className="text-xs text-muted-foreground">{tp(i.hint)}</p>
                <ul className="mt-1.5 space-y-0.5">
                  {i.rows.map((r, n) => (
                    <li key={n} className="break-words text-muted-foreground">
                      {r.href ? (
                        <Link href={r.href} className="text-primary hover:underline">
                          {r.label}
                        </Link>
                      ) : (
                        r.label
                      )}
                    </li>
                  ))}
                  {i.total > i.rows.length && <li className="text-xs text-muted-foreground">{tp("dan {0} lainnya", [i.total - i.rows.length])}</li>}
                </ul>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/compliance" className="text-xs text-muted-foreground hover:text-foreground">
            {tp("← Laporan Bulanan")}
          </Link>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Siap Diperiksa MPD?")}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            {tp("Hal yang biasa diperiksa setiap tahun, dihitung dari data di Nexora. Buku fisik, paraf MPD di tiap halaman, dan cap tetap perlu dicek sendiri.")}
          </p>
        </div>
        <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
          {[now, now - 1, now - 2].map((v) => (
            <Link key={v} href={`/compliance/readiness?year=${v}`} className={`rounded-md px-3 py-1.5 ${v === year ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground"}`}>
              {v}
            </Link>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 text-base font-bold text-foreground">{tp("Protokol Notaris")}</h2>
          {list(data.notaris)}
        </Card>
        <Card>
          <h2 className="mb-1 text-base font-bold text-foreground">{tp("Protokol PPAT")}</h2>
          {list(data.ppat)}
        </Card>
      </div>
    </div>
  );
}
