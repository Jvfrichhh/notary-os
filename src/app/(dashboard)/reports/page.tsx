import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { LineChart } from "@/components/charts/LineChart";
import { CountUp } from "@/components/motion/CountUp";
import { formatCurrency, getJakartaToday } from "@/lib/format";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const WIB = 7 * 3600000;

/** `wib`: kolom waktu sungguhan (createdAt) dihitung menurut waktu kantor; kolom tanggal-saja tidak. */
function bucketByMonth(dates: Date[], wib = false): number[] {
  const buckets = new Array(12).fill(0);
  for (const d of dates) buckets[new Date(d.getTime() + (wib ? WIB : 0)).getUTCMonth()]++;
  return buckets;
}

/** Bar horizontal untuk perbandingan antar kategori (jenis layanan, PIC). */
function BarList({ data }: { data: { label: string; value: number }[] }) {
  const maxValue = Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-3">
      {data.map((d, i) => (
        <li key={d.label} title={`${d.label}: ${d.value}`} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-fg-2">{d.label}</span>
            <span className="shrink-0 font-bold tabular-nums text-foreground">{d.value}</span>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div
              className="bar-grow h-2 rounded-full bg-primary transition-opacity group-hover:opacity-80"
              style={{ width: `${Math.max(2, (d.value / maxValue) * 100)}%`, ["--d" as string]: `${150 + i * 70}ms` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

async function Delta({ now, before, year }: { now: number; before: number; year: number }) {
  const { tp } = await getT();
  if (before === 0 && now === 0) return <span className="text-xs text-muted-foreground">{tp("Belum ada data")}</span>;
  if (before === 0) return <span className="text-xs text-muted-foreground">{tp("Tahun")} {year - 1}: 0</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className="text-xs text-muted-foreground">
      <span className={up ? "font-bold text-status-on-track" : "font-bold text-status-overdue"}>
        {up ? "▲" : "▼"} {Math.abs(pct)}%
      </span>{" "}
      {tp("vs")} {year - 1}
    </span>
  );
}

interface PageProps {
  searchParams: { year?: string };
}

export default async function ReportsPage(props: Async<PageProps>) {
  const { tp } = await getT();
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_JOBS);
  const canViewFinance = await userHasPermission(user.id, PERMISSIONS.VIEW_FINANCE);
  const canViewStatutory = await userHasPermission(user.id, PERMISSIONS.VIEW_REPERTORIUM);

  const jakartaToday = getJakartaToday();
  const todayYear = jakartaToday.getUTCFullYear();
  const y = Number(searchParams.year);
  const year = Number.isInteger(y) && y >= 2000 && y <= todayYear + 1 ? y : todayYear;
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
  // Untuk createdAt: tahun menurut waktu kantor (1 Jan 00.00 WIB = 31 Des 17.00 UTC).
  const masuk = { gte: new Date(yearStart.getTime() - WIB), lte: new Date(yearEnd.getTime() - WIB) };
  const yearOptions = Array.from({ length: 5 }, (_, i) => todayYear - i);
  const prevStart = new Date(Date.UTC(year - 1, 0, 1));
  const prevEnd = new Date(Date.UTC(year - 1, 11, 31, 23, 59, 59, 999));
  const masukPrev = { gte: new Date(prevStart.getTime() - WIB), lte: new Date(prevEnd.getTime() - WIB) };
  // Tahun berjalan: bulan yang belum tiba tidak digambar (bukan nol).
  const lastMonth = year === todayYear ? jakartaToday.getUTCMonth() : year > todayYear ? -1 : 11;

  // Semua query di bawah cuma select kolom minimal yang dibutuhkan (bukan
  // seluruh row) supaya ringan -- lalu di-bucket per bulan di JS, dihindari
  // raw SQL date_trunc supaya tetap portable & gampang dibaca.
  const [
    jobsThisYear,
    jobsByServiceRaw,
    completedCount,
    overdueCount,
    activeJobsForWorkload,
    clientsThisYear,
    deedsThisYear,
    serviceTypes,
    users,
    jobsPrev,
    clientsPrev,
    deedsPrev,
    completedPrev,
    ppatThisYear,
    ppatPrev
  ] = await Promise.all([
    prisma.job.findMany({ where: { recordStatus: { not: "TRASHED" }, createdAt: masuk }, select: { createdAt: true } }),
    prisma.job.groupBy({ by: ["serviceTypeId"], _count: { _all: true }, where: { recordStatus: { not: "TRASHED" }, createdAt: masuk } }),
    prisma.job.count({ where: { recordStatus: { not: "TRASHED" }, status: "COMPLETED", completionDate: { gte: yearStart, lte: yearEnd } } }),
    // "Overdue" = deadline sebelum hari ini (Jakarta) -- samakan definisinya
    // dengan classifyDeadline yang dipakai di Dashboard/Deadlines/Calendar/Joblist,
    // bukan "lewat dari detik ini" yang bisa nandain job due HARI INI sebagai overdue.
    prisma.job.count({
      where: { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] }, deadline: { lt: jakartaToday } }
    }),
    prisma.job.groupBy({
      by: ["picId"],
      _count: { _all: true },
      where: { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] } }
    }),
    prisma.client.findMany({ where: { status: { not: "TRASHED" }, createdAt: masuk }, select: { createdAt: true } }),
    prisma.deed.findMany({ where: { recordStatus: { not: "TRASHED" }, deedDate: { gte: yearStart, lte: yearEnd } }, select: { deedDate: true } }),
    prisma.serviceType.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({ select: { id: true, name: true } }),
    prisma.job.count({ where: { recordStatus: { not: "TRASHED" }, createdAt: masukPrev } }),
    prisma.client.count({ where: { status: { not: "TRASHED" }, createdAt: masukPrev } }),
    prisma.deed.count({ where: { recordStatus: { not: "TRASHED" }, deedDate: { gte: prevStart, lte: prevEnd } } }),
    prisma.job.count({ where: { recordStatus: { not: "TRASHED" }, status: "COMPLETED", completionDate: { gte: prevStart, lte: prevEnd } } }),
    prisma.ppatDeed.findMany({ where: { recordStatus: { not: "TRASHED" }, deedDate: { gte: yearStart, lte: yearEnd } }, select: { deedDate: true } }),
    prisma.ppatDeed.count({ where: { recordStatus: { not: "TRASHED" }, deedDate: { gte: prevStart, lte: prevEnd } } })
  ]);
  const upTo = (arr: number[]) => arr.map((v, i) => (i <= lastMonth ? v : null));

  const serviceTypeName = new Map(serviceTypes.map((s) => [s.id, s.name]));
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const jobsPerMonth = bucketByMonth(jobsThisYear.map((j) => j.createdAt), true);
  const clientsPerMonth = bucketByMonth(clientsThisYear.map((c) => c.createdAt), true);
  const deedsPerMonth = bucketByMonth([...deedsThisYear, ...ppatThisYear].map((d) => d.deedDate));

  const jobsByService = jobsByServiceRaw
    .map((g) => ({ label: g.serviceTypeId ? serviceTypeName.get(g.serviceTypeId) ?? "Lainnya" : "Tanpa Jenis", value: g._count._all }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  const workloadPic = activeJobsForWorkload
    .map((g) => ({ label: g.picId ? userName.get(g.picId) ?? "?" : "Belum Ditugaskan", value: g._count._all }))
    .sort((a, b) => b.value - a.value);

  let paymentSummary: { totalInvoiced: number; totalPaid: number; totalOutstanding: number } | null = null;
  let invoicedPerMonth: number[] = new Array(12).fill(0);
  let receivedPerMonth: number[] = new Array(12).fill(0);
  let outstandingTop: { clientName: string; jobNumber: string | null; remaining: string }[] = [];

  if (canViewFinance) {
    const agg = await prisma.payment.aggregate({
      where: { recordStatus: "ACTIVE", createdAt: masuk },
      _sum: { totalAmount: true, paidAmount: true, remainingAmount: true }
    });
    // Tagihan yang uangnya sudah dikembalikan bukan piutang.
    const sisa = await prisma.payment.aggregate({ where: { recordStatus: "ACTIVE", status: { in: ["UNPAID", "PARTIALLY_PAID"] }, createdAt: masuk }, _sum: { remainingAmount: true } });
    paymentSummary = {
      totalInvoiced: Number(agg._sum.totalAmount ?? 0),
      totalPaid: Number(agg._sum.paidAmount ?? 0),
      totalOutstanding: Number(sisa._sum.remainingAmount ?? 0)
    };

    const [invoices, receipts, refunds] = await Promise.all([
      prisma.payment.findMany({
        where: { recordStatus: "ACTIVE", createdAt: masuk },
        select: { createdAt: true, totalAmount: true }
      }),
      prisma.paymentReceipt.findMany({
        where: { voidedAt: null, paidAt: { gte: yearStart, lte: yearEnd }, payment: { recordStatus: "ACTIVE" } },
        select: { paidAt: true, amount: true }
      }),
      prisma.paymentRefund.findMany({ where: { refundedAt: { gte: yearStart, lte: yearEnd } }, select: { refundedAt: true, amount: true, paymentId: true } })
    ]);
    const aktif = new Set((await prisma.payment.findMany({ where: { id: { in: refunds.map((r) => r.paymentId) }, recordStatus: "ACTIVE" }, select: { id: true } })).map((p) => p.id));
    invoicedPerMonth = new Array(12).fill(0);
    receivedPerMonth = new Array(12).fill(0);
    for (const p of invoices) invoicedPerMonth[new Date(p.createdAt.getTime() + WIB).getUTCMonth()] += Number(p.totalAmount);
    for (const r of receipts) receivedPerMonth[r.paidAt.getUTCMonth()] += Number(r.amount);
    for (const r of refunds) if (aktif.has(r.paymentId)) receivedPerMonth[r.refundedAt.getUTCMonth()] -= Number(r.amount);
    receivedPerMonth = receivedPerMonth.map((n) => Math.max(n, 0));

    const topOutstanding = await prisma.payment.findMany({
      where: { recordStatus: "ACTIVE", status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
      include: { client: true, job: true },
      orderBy: { remainingAmount: "desc" },
      take: 10
    });
    outstandingTop = topOutstanding.map((p) => ({
      clientName: p.client.fullName,
      jobNumber: p.job?.jobNumber ?? null,
      remaining: formatCurrency(p.remainingAmount)
    }));
  }

  const totalJobs = jobsThisYear.length;
  const totalClients = clientsThisYear.length;
  // Akta Notaris dan akta PPAT.
  const totalDeeds = deedsThisYear.length + ppatThisYear.length;
  const kpis = [
    { label: "Pekerjaan masuk", value: totalJobs, prev: jobsPrev },
    { label: "Pekerjaan selesai", value: completedCount, prev: completedPrev },
    { label: "Klien baru", value: totalClients, prev: clientsPrev },
    { label: "Akta dibuat", value: totalDeeds, prev: deedsPrev + ppatPrev }
  ];

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Laporan")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{tp("Ringkasan operasional kantor sepanjang")} {year}.</p>
        </div>
        <nav aria-label={tp("Pilih tahun")} className="flex gap-1 rounded-md border border-border bg-background p-1 text-sm shadow-card">
          {yearOptions.map((y) => (
            <Link
              key={y}
              href={`/reports?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={`rounded-sm px-3.5 py-1.5 font-semibold ${y === year ? "bg-primary text-primary-foreground" : "text-fg-3 hover:bg-muted"}`}
            >
              {y}
            </Link>
          ))}
        </nav>
      </div>

      {canViewStatutory && (
        <Link
          href={`/reports/client-occupation?year=${year}`}
          className="surface press flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-muted/50"
        >
          <span>
            <span className="block text-sm font-bold text-foreground">{tp("Laporan Tahunan Pekerjaan / Profesi Klien (PKJM)")}</span>
            <span className="block text-xs text-muted-foreground">
              {tp("Jumlah klien per jenis pekerjaan (karyawan swasta, pelajar/mahasiswa, tidak bekerja, dst.) tahun")} {year} {tp("— bisa diunduh Word / Excel.")}
            </span>
          </span>
          <span className="text-sm font-bold text-primary">{tp("Buka →")}</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {kpis.map((k, i) => (
          <div
            key={k.label}
            style={{ ["--d" as string]: `${i * 60}ms` }}
            className="surface press rise flex flex-col gap-2 p-4"
          >
            <span className="text-[13px] font-semibold text-fg-3">{tp(k.label)}</span>
            <span className="text-3xl font-extrabold leading-none tracking-tight text-foreground"><CountUp value={k.value} delay={i * 60} /></span>
            <Delta now={k.value} before={k.prev} year={year} />
          </div>
        ))}
        <div
          style={{ ["--d" as string]: "240ms" }}
          className="surface press rise col-span-2 flex flex-col gap-2 border-danger-border bg-danger-soft p-4 lg:col-span-1">
          <span className="text-[13px] font-semibold text-danger-strong">{tp("Terlambat saat ini")}</span>
          <span className="text-3xl font-extrabold leading-none tracking-tight text-status-overdue">
            <CountUp value={overdueCount} delay={240} />
          </span>
          <Link href="/deadlines" className="text-xs font-bold text-status-overdue hover:underline">
            {tp("Lihat daftar →")}
          </Link>
        </div>
      </div>

      <Card>
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{tp("Tren per bulan (")}{year})</h2>
          <p className="text-xs text-muted-foreground">{tp("Arahkan kursor ke grafik untuk melihat angka tiap bulan")}</p>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          {totalJobs.toLocaleString("id-ID")} {tp("pekerjaan masuk,")} {totalClients.toLocaleString("id-ID")} {tp("klien baru, dan")}{" "}
          {totalDeeds.toLocaleString("id-ID")} {tp("akta sepanjang tahun ini.")}
        </p>
        <LineChart
          ariaLabel={`Grafik garis pekerjaan masuk, klien baru, dan akta per bulan tahun ${year}`}
          labels={MONTH_LABELS}
          series={[
            { name: tp("Pekerjaan masuk"), color: "var(--series-green)", values: upTo(jobsPerMonth) },
            { name: tp("Klien baru"), color: "var(--series-orange)", values: upTo(clientsPerMonth) },
            { name: tp("Akta"), color: "var(--series-blue)", values: upTo(deedsPerMonth) }
          ]}
        />
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-base font-bold text-foreground">{tp("Pekerjaan per jenis layanan (")}{year})</h2>
          {jobsByService.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tp("Belum ada data.")}</p>
          ) : (
            <BarList data={jobsByService} />
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-base font-bold text-foreground">{tp("Beban kerja per PIC (pekerjaan aktif)")}</h2>
          {workloadPic.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tp("Belum ada pekerjaan aktif.")}</p>
          ) : (
            <BarList data={workloadPic} />
          )}
        </Card>
      </div>

      {canViewFinance && paymentSummary && (
        <>
          <Card>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
              <h2 className="text-base font-bold text-foreground">{tp("Keuangan per bulan (")}{year})</h2>
              <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">{tp("Total ditagihkan")}</dt>
                  <dd className="text-lg font-extrabold text-foreground">{formatCurrency(paymentSummary.totalInvoiced)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">{tp("Total dibayar")}</dt>
                  <dd className="text-lg font-extrabold text-status-on-track">{formatCurrency(paymentSummary.totalPaid)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">{tp("Belum dibayar")}</dt>
                  <dd className="text-lg font-extrabold text-status-overdue">{formatCurrency(paymentSummary.totalOutstanding)}</dd>
                </div>
              </dl>
            </div>
            <LineChart
              ariaLabel={`Grafik garis tagihan dan pembayaran diterima per bulan tahun ${year}`}
              labels={MONTH_LABELS}
              format="rupiah"
              height={240}
              series={[
                { name: tp("Ditagihkan"), color: "var(--series-blue)", values: upTo(invoicedPerMonth) },
                { name: tp("Diterima"), color: "var(--series-green)", values: upTo(receivedPerMonth) }
              ]}
            />
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-bold text-foreground">{tp("Tagihan belum lunas terbesar")}</h2>
            {outstandingTop.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tp("Tidak ada tagihan yang belum lunas.")}</p>
            ) : (
              <div className="divide-y divide-muted text-sm">
                {outstandingTop.map((o, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{o.clientName}</p>
                      {o.jobNumber && <p className="text-xs text-muted-foreground">{o.jobNumber}</p>}
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-status-overdue">{o.remaining}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
