import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getUserPermissions, userHasPermission, PERMISSIONS } from "@/lib/permissions";
import { NAV_SECTIONS, canAccessNavItem } from "@/lib/navigation";

/**
 * Pencarian global (bilah atas). Dibuat supaya "tinggal ketik, ketemu":
 *  - kata boleh diketik acak urutannya: "hendra peralihan" menemukan pekerjaan peralihan saham
 *    milik klien Hendra (setiap kata harus cocok di salah satu kolom, kolom boleh berbeda);
 *  - mencari di klien (nama, no. klien, NIK, NPWP, telepon, email, perusahaan, kota), pekerjaan
 *    (no. pekerjaan, jenis layanan, keterangan, klien, PIC), akta & arsip, repertorium, akta PPAT
 *    (nomor, para pihak, NOP, letak), dokumen, wasiat, legalisasi, waarmerking, tagihan & kuitansi,
 *    serta nama menu;
 *  - nomor telepon/NIK dicocokkan hanya angkanya (0812-3456 = 62812 3456 = +62 812 3456);
 *  - nomor akta: "15" menemukan akta nomor 15 (bulan mana pun), "15/11" akta nomor 15 November;
 *  - hasil diurutkan menurut kecocokan (judul yang persis/diawali kata dicari lebih dulu);
 *  - bila tidak ada yang cocok, nama klien yang mirip (salah ketik) ditawarkan.
 * Hak akses tetap dicek di server per jenis data. Selalu dibatasi `take`.
 */
const MIN_QUERY_LENGTH = 2;
const CANDIDATES = 25;
const SHOW_PER_GROUP = 5;

export type SearchResultItem = {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
};

export type SearchResultGroup = {
  entity: string;
  label: string;
  items: SearchResultItem[];
};

/** Kata sapaan yang tidak ikut dicocokkan ("bapak hendra" = "hendra"). */
const HONORIFICS = new Set(["bapak", "bpk", "pak", "ibu", "bu", "sdr", "sdri", "saudara", "saudari", "tn", "tuan", "ny", "nyonya", "nn", "nona", "an", "a.n", "a.n."]);

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[“”"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokensOf(q: string): string[] {
  const parts = normalize(q)
    .split(/[\s,;]+/)
    .map((t) => t.replace(/^[.()]+|[.()]+$/g, ""))
    .filter(Boolean);
  const kept = parts.filter((t) => !HONORIFICS.has(t));
  return (kept.length ? kept : parts).slice(0, 6);
}

/** Inti angka telepon/NIK: buang non-angka dan awalan 0 / 62. */
function phoneCore(t: string): string | null {
  const d = t.replace(/\D/g, "");
  if (d.length < 5 || d.length !== t.replace(/[\s\-+().]/g, "").length) return null;
  return d.replace(/^(62|0)/, "");
}

const ci = (v: string) => ({ contains: v, mode: "insensitive" as const });

/** Skor kecocokan: judul persis > judul diawali > semua kata di judul > lainnya. */
function score(q: string, tokens: string[], title: string, subtitle: string | null, exactKeys: (string | null | undefined)[] = []): number {
  const nq = normalize(q);
  const t = normalize(title);
  const all = `${t} ${normalize(subtitle ?? "")}`;
  let s = 0;
  if (exactKeys.some((k) => k && normalize(k) === nq)) s += 120;
  if (t === nq) s += 80;
  else if (t.startsWith(nq)) s += 45;
  else if (t.includes(nq)) s += 25;
  for (const tok of tokens) {
    if (t.split(/[\s/.\-]+/).some((w) => w.startsWith(tok))) s += 12;
    else if (t.includes(tok)) s += 8;
    else if (all.includes(tok)) s += 3;
  }
  return s;
}

type Scored = SearchResultItem & { score: number; at: number };

function finish(entity: string, label: string, items: Scored[]): SearchResultGroup & { best: number } {
  const sorted = items.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, SHOW_PER_GROUP);
  return { entity, label, items: sorted.map(({ score: _s, at: _a, ...rest }) => rest), best: sorted[0]?.score ?? 0 };
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) {
    return NextResponse.json({ error: "Anda harus login." }, { status: 401 });
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
  if (q.length < MIN_QUERY_LENGTH) return NextResponse.json({ groups: [] satisfies SearchResultGroup[] });

  const userId = session.user.id;
  const [canClients, canJobs, canArchive, canRep, canDocs, canFinance, canWasiat, canLeg, canWaar] = await Promise.all([
    userHasPermission(userId, PERMISSIONS.VIEW_CLIENTS),
    userHasPermission(userId, PERMISSIONS.VIEW_JOBS),
    userHasPermission(userId, PERMISSIONS.VIEW_MINUTA),
    userHasPermission(userId, PERMISSIONS.VIEW_REPERTORIUM),
    userHasPermission(userId, PERMISSIONS.VIEW_DOCUMENTS),
    userHasPermission(userId, PERMISSIONS.VIEW_FINANCE),
    userHasPermission(userId, PERMISSIONS.VIEW_WASIAT),
    userHasPermission(userId, PERMISSIONS.VIEW_LEGALISASI),
    userHasPermission(userId, PERMISSIONS.VIEW_WAARMERKING)
  ]);

  const tokens = tokensOf(q);
  if (!tokens.length) return NextResponse.json({ groups: [] });

  // Nomor akta: "15", "15/11", "15/11/2026", "akta 15", "no 15".
  const deedNo = /^(?:akta\s+|no\.?\s*|nomor\s+)?(\d{1,5})(?:\s*\/\s*(\d{1,2}))?(?:\s*\/\s*(\d{4}))?$/i.exec(q.trim());
  const deedNumberWhere: Prisma.DeedWhereInput | null = deedNo
    ? deedNo[3]
      ? { deedNumber: `${Number(deedNo[1])}/${deedNo[2]!.padStart(2, "0")}/${deedNo[3]}` }
      : deedNo[2]
        ? { deedNumber: { startsWith: `${Number(deedNo[1])}/${deedNo[2].padStart(2, "0")}/` } }
        : { OR: [{ deedNumber: { startsWith: `${Number(deedNo[1])}/` } }, { deedNumber: String(Number(deedNo[1])) }] }
    : null;

  // Telepon / NIK: cocokkan angkanya saja lewat SQL (kolom bisa berisi spasi, titik, tanda hubung).
  const core = tokens.length === 1 ? phoneCore(q) : null;
  const digitClientIds: string[] = [];
  if (core && canClients) {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "clients"
      WHERE status = 'ACTIVE' AND (
        regexp_replace(coalesce(phone, ''), '\\D', '', 'g') LIKE ${"%" + core + "%"}
        OR regexp_replace(coalesce(nik, ''), '\\D', '', 'g') LIKE ${"%" + core + "%"}
        OR regexp_replace(coalesce(npwp, ''), '\\D', '', 'g') LIKE ${"%" + core + "%"}
      ) LIMIT ${CANDIDATES}`;
    digitClientIds.push(...rows.map((r) => r.id));
  }

  // Setiap kata harus cocok di salah satu kolom (AND antar kata, OR antar kolom).
  const every = <W>(fields: (tok: string) => W[]): { AND: { OR: W[] }[] } => ({ AND: tokens.map((tok) => ({ OR: fields(tok) })) });

  const clientFields = (tok: string): Prisma.ClientWhereInput[] => [
    { fullName: ci(tok) },
    { clientNumber: ci(tok) },
    { nik: ci(tok) },
    { npwp: ci(tok) },
    { phone: ci(tok) },
    { email: ci(tok) },
    { companyName: ci(tok) },
    { representative: ci(tok) },
    { city: ci(tok) }
  ];
  const clientRef = (tok: string) => [{ fullName: ci(tok) }, { companyName: ci(tok) }, { clientNumber: ci(tok) }];

  const none = Promise.resolve([] as never[]);
  const [clients, jobs, deeds, reps, ppat, docs, wasiat, leg, waar, payments, receipts] = await Promise.all([
    canClients
      ? prisma.client.findMany({
          where: { status: "ACTIVE", OR: [every(clientFields), ...(digitClientIds.length ? [{ id: { in: digitClientIds } }] : [])] },
          take: CANDIDATES,
          orderBy: { updatedAt: "desc" },
          select: { id: true, fullName: true, clientNumber: true, companyName: true, nik: true, phone: true, city: true, updatedAt: true }
        })
      : none,
    canJobs
      ? prisma.job.findMany({
          where: {
            recordStatus: "ACTIVE",
            OR: [
              every<Prisma.JobWhereInput>((tok) => [
                { jobNumber: ci(tok) },
                { description: ci(tok) },
                { notes: ci(tok) },
                { client: { OR: clientRef(tok) } },
                { parties: { some: { client: { OR: clientRef(tok) } } } },
                { serviceType: { name: ci(tok) } },
                { pic: { name: ci(tok) } }
              ]),
              ...(digitClientIds.length ? [{ clientId: { in: digitClientIds } }, { parties: { some: { clientId: { in: digitClientIds } } } }] : [])
            ]
          },
          take: CANDIDATES,
          orderBy: { updatedAt: "desc" },
          select: { id: true, jobNumber: true, description: true, status: true, updatedAt: true, client: { select: { fullName: true } }, serviceType: { select: { name: true } } }
        })
      : none,
    canArchive
      ? prisma.deed.findMany({
          where: {
            recordStatus: "ACTIVE",
            OR: [
              ...(deedNumberWhere ? [deedNumberWhere] : []),
              every<Prisma.DeedWhereInput>((tok) => [{ deedNumber: ci(tok) }, { deedType: ci(tok) }, { client: { OR: clientRef(tok) } }])
            ]
          },
          take: CANDIDATES,
          orderBy: { deedDate: "desc" },
          select: { id: true, deedNumber: true, deedType: true, deedDate: true, client: { select: { fullName: true } } }
        })
      : none,
    canRep
      ? prisma.repertorium.findMany({
          where: {
            recordStatus: "ACTIVE",
            OR: [
              ...(deedNumberWhere ? [{ deed: deedNumberWhere }] : []),
              every<Prisma.RepertoriumWhereInput>((tok) => [
                { appearerName: ci(tok) },
                { deedType: ci(tok) },
                { deed: { deedNumber: ci(tok) } },
                { client: { OR: clientRef(tok) } }
              ])
            ]
          },
          take: CANDIDATES,
          orderBy: { createdAt: "desc" },
          select: { id: true, sequenceNumber: true, year: true, appearerName: true, deedType: true, createdAt: true, deed: { select: { deedNumber: true } } }
        })
      : none,
    canRep
      ? prisma.ppatDeed.findMany({
          where: {
            recordStatus: "ACTIVE",
            ...every<Prisma.PpatDeedWhereInput>((tok) => [
              { deedNumber: ci(tok) },
              { deedType: ci(tok) },
              { partyFrom: ci(tok) },
              { partyTo: ci(tok) },
              { nop: ci(tok) },
              { location: ci(tok) },
              { client: { OR: clientRef(tok) } }
            ])
          },
          take: CANDIDATES,
          orderBy: { deedDate: "desc" },
          select: { id: true, deedNumber: true, deedType: true, partyFrom: true, partyTo: true, createdAt: true }
        })
      : none,
    canDocs
      ? prisma.document.findMany({
          where: {
            status: "ACTIVE",
            ...every<Prisma.DocumentWhereInput>((tok) => [
              { fileName: ci(tok) },
              { description: ci(tok) },
              { client: { OR: clientRef(tok) } },
              { job: { jobNumber: ci(tok) } }
            ])
          },
          take: CANDIDATES,
          orderBy: { uploadedAt: "desc" },
          select: { id: true, fileName: true, description: true, uploadedAt: true, client: { select: { fullName: true } }, job: { select: { jobNumber: true } } }
        })
      : none,
    canWasiat
      ? prisma.wasiat.findMany({
          where: {
            recordStatus: "ACTIVE",
            ...every<Prisma.WasiatWhereInput>((tok) => [{ deedNumber: ci(tok) }, { wasiatType: ci(tok) }, { client: { OR: clientRef(tok) } }])
          },
          take: CANDIDATES,
          orderBy: { createdAt: "desc" },
          select: { id: true, deedNumber: true, wasiatType: true, createdAt: true, client: { select: { fullName: true } } }
        })
      : none,
    canLeg
      ? prisma.legalisasi.findMany({
          where: {
            recordStatus: "ACTIVE",
            ...every<Prisma.LegalisasiWhereInput>((tok) => [{ number: ci(tok) }, { serviceType: ci(tok) }, { notes: ci(tok) }, { client: { OR: clientRef(tok) } }])
          },
          take: CANDIDATES,
          orderBy: { date: "desc" },
          select: { id: true, number: true, serviceType: true, createdAt: true, client: { select: { fullName: true } } }
        })
      : none,
    canWaar
      ? prisma.waarmerking.findMany({
          where: {
            recordStatus: "ACTIVE",
            ...every<Prisma.WaarmerkingWhereInput>((tok) => [{ number: ci(tok) }, { serviceType: ci(tok) }, { notes: ci(tok) }, { client: { OR: clientRef(tok) } }])
          },
          take: CANDIDATES,
          orderBy: { date: "desc" },
          select: { id: true, number: true, serviceType: true, createdAt: true, client: { select: { fullName: true } } }
        })
      : none,
    canFinance
      ? prisma.payment.findMany({
          where: {
            recordStatus: "ACTIVE",
            ...every<Prisma.PaymentWhereInput>((tok) => [{ invoiceNumber: ci(tok) }, { notes: ci(tok) }, { client: { OR: clientRef(tok) } }, { job: { jobNumber: ci(tok) } }])
          },
          take: CANDIDATES,
          orderBy: { createdAt: "desc" },
          select: { id: true, invoiceNumber: true, status: true, createdAt: true, client: { select: { fullName: true } }, job: { select: { jobNumber: true } } }
        })
      : none,
    canFinance && tokens.length === 1
      ? prisma.paymentReceipt.findMany({
          where: { receiptNumber: ci(tokens[0]!) },
          take: 5,
          select: { id: true, receiptNumber: true, paymentId: true }
        })
      : none
  ]);

  const at = (d: Date | null | undefined) => (d ? d.getTime() : 0);
  const groups: (SearchResultGroup & { best: number })[] = [];

  // Menu / halaman: "kalender", "repertorium", "laporan"...
  const pages: Scored[] = [];
  const perms = await getUserPermissions(userId);
  for (const sec of NAV_SECTIONS) {
    for (const it of sec.items) {
      if (it.notaryOnly && session.user.role !== "NOTARY") continue;
      if (!canAccessNavItem(it, perms)) continue;
      const label = String(it.label);
      const n = normalize(label);
      if (tokens.every((tok) => n.includes(tok))) pages.push({ id: it.href, title: label, subtitle: "Buka halaman", href: it.href, score: score(q, tokens, label, null) + 5, at: 0 });
    }
  }
  if (pages.length) groups.push(finish("page", "Menu", pages));

  groups.push(
    finish(
      "client",
      "Klien",
      clients.map((c) => {
        const subtitle = [c.clientNumber, c.companyName, c.city].filter(Boolean).join(" · ");
        return { id: c.id, title: c.fullName, subtitle, href: `/clients/${c.id}`, score: score(q, tokens, c.fullName, subtitle, [c.clientNumber, c.nik, c.phone]) + (digitClientIds.includes(c.id) ? 60 : 0), at: at(c.updatedAt) };
      })
    )
  );
  groups.push(
    finish(
      "job",
      "Pekerjaan",
      jobs.map((j) => {
        const title = `${j.serviceType?.name ?? j.description ?? "Pekerjaan"} — ${j.client.fullName}`;
        const subtitle = [j.jobNumber, j.description && j.serviceType ? j.description : null].filter(Boolean).join(" · ");
        return { id: j.id, title, subtitle, href: `/jobs/${j.id}`, score: score(q, tokens, title, subtitle, [j.jobNumber]) + (j.status === "COMPLETED" || j.status === "CANCELLED" ? 0 : 4), at: at(j.updatedAt) };
      })
    )
  );
  groups.push(
    finish(
      "deed",
      "Akta",
      deeds.map((d) => {
        const title = `Akta No. ${d.deedNumber} — ${d.deedType}`;
        const subtitle = d.client.fullName;
        return { id: d.id, title, subtitle, href: `/archive/deed/${d.id}`, score: score(q, tokens, title, subtitle, [d.deedNumber]) + (deedNumberWhere ? 40 : 0), at: at(d.deedDate) };
      })
    )
  );
  groups.push(
    finish(
      "repertorium",
      "Repertorium",
      reps.map((r) => {
        const title = `No. urut ${r.sequenceNumber}/${r.year} — ${r.appearerName}`;
        const subtitle = `${r.deedType} · Akta ${r.deed.deedNumber}`;
        return { id: r.id, title, subtitle, href: `/notary-record/${r.id}`, score: score(q, tokens, title, subtitle), at: at(r.createdAt) };
      })
    )
  );
  groups.push(
    finish(
      "ppat",
      "Akta PPAT",
      ppat.map((p) => {
        const title = `${p.deedType} No. ${p.deedNumber}`;
        const subtitle = `${p.partyFrom} → ${p.partyTo}`;
        return { id: p.id, title, subtitle, href: `/ppat/${p.id}`, score: score(q, tokens, title, subtitle, [p.deedNumber]), at: at(p.createdAt) };
      })
    )
  );
  groups.push(
    finish(
      "document",
      "Dokumen",
      docs.map((d) => {
        const subtitle = [d.client?.fullName, d.job?.jobNumber, d.description].filter(Boolean).join(" · ");
        return { id: d.id, title: d.fileName, subtitle, href: `/documents/${d.id}`, score: score(q, tokens, d.fileName, subtitle) - 2, at: at(d.uploadedAt) };
      })
    )
  );
  groups.push(
    finish(
      "wasiat",
      "Wasiat",
      wasiat.map((w) => {
        const title = `Wasiat ${w.deedNumber ?? ""} — ${w.client.fullName}`.replace("  ", " ");
        return { id: w.id, title, subtitle: w.wasiatType, href: `/wasiat/${w.id}`, score: score(q, tokens, title, w.wasiatType, [w.deedNumber]), at: at(w.createdAt) };
      })
    )
  );
  groups.push(
    finish(
      "legalisasi",
      "Legalisasi",
      leg.map((l) => ({ id: l.id, title: `${l.number} — ${l.client.fullName}`, subtitle: l.serviceType, href: `/legalisasi/${l.id}`, score: score(q, tokens, `${l.number} ${l.client.fullName}`, l.serviceType, [l.number]), at: at(l.createdAt) }))
    )
  );
  groups.push(
    finish(
      "waarmerking",
      "Waarmerking",
      waar.map((w) => ({ id: w.id, title: `${w.number} — ${w.client.fullName}`, subtitle: w.serviceType, href: `/waarmerking/${w.id}`, score: score(q, tokens, `${w.number} ${w.client.fullName}`, w.serviceType, [w.number]), at: at(w.createdAt) }))
    )
  );
  groups.push(
    finish("payment", "Tagihan", [
      ...payments.map((p) => {
        const title = `${p.invoiceNumber ?? "Tagihan"} — ${p.client.fullName}`;
        return { id: p.id, title, subtitle: p.job?.jobNumber ?? null, href: `/payments/${p.id}`, score: score(q, tokens, title, p.job?.jobNumber ?? null, [p.invoiceNumber]), at: at(p.createdAt) };
      }),
      ...receipts.map((r) => ({ id: `kw-${r.id}`, title: `Kuitansi ${r.receiptNumber}`, subtitle: "Buka tagihannya", href: `/payments/${r.paymentId}`, score: 150, at: 0 }))
    ])
  );

  if (canClients) {
    const cos = await prisma.company.findMany({
      where: { recordStatus: "ACTIVE", ...every<Prisma.CompanyWhereInput>((tok) => [{ nama: ci(tok) }, { jenis: ci(tok) }, { npwp: ci(tok) }, { nib: ci(tok) }, { kedudukan: ci(tok) }]) },
      take: CANDIDATES,
      orderBy: { updatedAt: "desc" },
      select: { id: true, jenis: true, nama: true, kedudukan: true, updatedAt: true }
    });
    groups.push(
      finish(
        "company",
        "Data Perseroan",
        cos.map((c) => ({ id: c.id, title: `${c.jenis} ${c.nama}`, subtitle: c.kedudukan, href: `/companies/${c.id}`, score: score(q, tokens, `${c.jenis} ${c.nama}`, c.kedudukan) + 2, at: at(c.updatedAt) }))
      )
    );
  }

  let out = groups.filter((g) => g.items.length > 0).sort((a, b) => b.best - a.best);

  // Tidak ada yang cocok: tawarkan nama klien yang mirip (salah ketik), bila pg_trgm tersedia.
  if (!out.length && canClients && q.length >= 3 && !/\d/.test(q)) {
    try {
      const rows = await prisma.$queryRaw<{ id: string; fullName: string; clientNumber: string; sim: number }[]>`
        SELECT id, "fullName", "clientNumber",
               greatest(extensions.word_similarity(${normalize(q)}, lower("fullName")), extensions.word_similarity(${normalize(q)}, lower(coalesce("companyName", '')))) AS sim
        FROM "clients"
        WHERE status = 'ACTIVE'
        ORDER BY sim DESC
        LIMIT 5`;
      const close = rows.filter((r) => r.sim >= 0.4);
      if (close.length)
        out = [{ entity: "suggest", label: "Mungkin maksud Anda", best: 0, items: close.map((r) => ({ id: r.id, title: r.fullName, subtitle: r.clientNumber, href: `/clients/${r.id}` })) }];
    } catch {
      // pg_trgm belum terpasang: lewati saran.
    }
  }

  return NextResponse.json({ groups: out.map(({ best: _b, ...g }) => g) } satisfies { groups: SearchResultGroup[] });
}
