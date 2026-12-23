import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TrashButton } from "@/components/trash/TrashButton";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PpatForm } from "@/components/ppat/PpatForm";
import { submitPpatToBpn, updatePpatDeed } from "@/app/(dashboard)/ppat/actions";
import { classifyDeadline, formatCurrency, formatDate, getJakartaToday, toDateInput } from "@/lib/format";
import { isSkmht, ppatDuty, ppatFeeCap, loadHolidays } from "@/lib/ppat";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { Popup } from "@/components/popup/Popup";
import { Facts } from "@/components/ui/Facts";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  created: "Akta PPAT didaftarkan. Tugas penyampaian ke Kantor Pertanahan sudah dibuat.",
  updated: "Perubahan disimpan.",
  bpn: "Ditandai sudah disampaikan; tugas terkait selesai."
};

const str = (v: { toString(): string } | null) => (v == null ? "" : v.toString().replace(/\.00$/, ""));

export default async function PpatDetailPage(props: Async<{ params: { id: string }; searchParams: { ok?: string; err?: string; d?: string } }>) {
  const { tp } = await getT();
  const { params, searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_REPERTORIUM);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);
  const d = await prisma.ppatDeed.findUnique({ where: { id: params.id }, include: { job: { select: { id: true, jobNumber: true } } } });
  if (!d) notFound();
  if (d.recordStatus === "TRASHED") redirect("/trash");
  const duty = ppatDuty(d.deedType, d.deedDate, { holidays: await loadHolidays(d.deedDate), landRegistered: d.landRegistered, skmhtTerm: d.skmhtTerm });
  const cap = d.transactionValue ? ppatFeeCap(Number(d.transactionValue)) : null;
  const skmht = isSkmht(d.deedType);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <Link href="/ppat" className="text-xs text-muted-foreground hover:text-foreground">
          {tp("← Buku Daftar Akta PPAT")}
        </Link>
<div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">
          {tp("Akta PPAT No.")} {d.deedNumber} — {d.deedType}
        </h1>
        {canEdit && <TrashButton type="ppatDeed" id={d.id} />}
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDate(d.deedDate)}
          {d.job && (
            <>
              {" · "}
              <Link href={`/jobs/${d.job.id}`} className="text-primary hover:underline">
                {d.job.jobNumber}
              </Link>
            </>
          )}
        </p>
      </div>
      {searchParams.ok && OK[searchParams.ok] && (
        <div className="rounded-md border border-status-on-track/40 bg-status-on-track/10 px-3 py-2 text-sm">{OK[searchParams.ok]}</div>
      )}
      {searchParams.err === "tanggal" && (
        <div role="alert" className="rounded-md border border-status-overdue/40 bg-status-overdue/10 px-3 py-2 text-sm">
          {tp("Tanggal penyampaian harus antara tanggal akta dan hari ini.")}
        </div>
      )}
      <Card>
        <h2 className="mb-1 text-base font-bold text-foreground">{duty.title}</h2>
        <p className="mb-3 text-xs text-muted-foreground">{tp("Dasar:")} {duty.basis}{tp(". Hari kerja dihitung Senin–Jumat; periksa hari libur nasional.")}</p>
        {d.submittedToBpnAt ? (
          <p className="text-sm text-status-on-track">
            {skmht ? tp("APHT sudah dibuat") : tp("Sudah disampaikan")} {tp("pada")} {formatDate(d.submittedToBpnAt)}.
            {!skmht && (
              <>
                {" "}
                <a href={`/api/ppat/${d.id}/pemberitahuan`} className="font-medium text-primary hover:underline">
                  {tp("Unduh surat pemberitahuan ke para pihak (Word)")}
                </a>
              </>
            )}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {duty.due ? <StatusBadge tone={classifyDeadline(duty.due, "OPEN")} label={tp("Tenggat {0}", [formatDate(duty.due)])} /> : <span className="text-sm text-muted-foreground">{tp("Berlaku sampai kreditnya berakhir")}</span>}
            {canEdit && (
              <form action={submitPpatToBpn.bind(null, d.id)} className="flex flex-wrap items-center gap-2">
                <input type="date" name="date" defaultValue={toDateInput(getJakartaToday())} className="rounded-md border border-border bg-background px-2 py-2 text-sm" />
                <button type="submit" className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
                  {skmht ? tp("Tandai APHT sudah dibuat") : tp("Tandai sudah disampaikan")}
                </button>
              </form>
            )}
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{tp("Data akta")}</h2>
          {canEdit && (
            <Popup trigger={tp("Ubah")} title={tp("Ubah data akta")} wide className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
          <PpatForm
            action={updatePpatDeed.bind(null, d.id)}
            submitLabel="Simpan perubahan"
            d={{
              deedDate: toDateInput(d.deedDate),
              deedType: d.deedType,
              partyFrom: d.partyFrom,
              partyTo: d.partyTo,
              rightType: d.rightType ?? "",
              location: d.location ?? "",
              landArea: d.landArea ?? "",
              buildingArea: d.buildingArea ?? "",
              transactionValue: str(d.transactionValue),
              njopValue: str(d.njopValue),
              nop: d.nop ?? "",
              sspDate: toDateInput(d.sspDate),
              sspAmount: str(d.sspAmount),
              sspdDate: toDateInput(d.sspdDate),
              sspdAmount: str(d.sspdAmount),
              notes: d.notes ?? "",
              skmhtTerm: d.skmhtTerm ?? (d.landRegistered === false ? "3_BULAN" : "1_BULAN")
            }}
          />
            </Popup>
          )}
        </div>
        <Facts
          items={[
            { label: tp("Pihak yang mengalihkan"), value: d.partyFrom },
            { label: tp("Pihak yang menerima"), value: d.partyTo },
            { label: tp("Jenis & nomor hak"), value: d.rightType },
            { label: tp("Letak tanah"), value: d.location },
            { label: tp("Luas tanah (m²)"), value: d.landArea },
            { label: tp("Luas bangunan (m²)"), value: d.buildingArea },
            { label: tp("Nilai transaksi (Rp)"), value: d.transactionValue && formatCurrency(d.transactionValue) },
            ...(cap ? [{ label: tp("Batas uang jasa PPAT (termasuk saksi)"), value: `${formatCurrency(cap.max)} (${String(cap.percent).replace(".", ",")}%)` }] : []),
            { label: tp("NJOP (Rp)"), value: d.njopValue && formatCurrency(d.njopValue) },
            { label: tp("NOP PBB"), value: d.nop, wide: true },
            { label: "SSP PPh", value: [d.sspAmount && formatCurrency(d.sspAmount), d.sspDate && formatDate(d.sspDate)].filter(Boolean).join(" · ") },
            { label: "SSPD BPHTB", value: [d.sspdAmount && formatCurrency(d.sspdAmount), d.sspdDate && formatDate(d.sspdDate)].filter(Boolean).join(" · ") },
            { label: tp("Catatan"), value: d.notes, wide: true }
          ]}
        />
      </Card>
    </div>
  );
}
