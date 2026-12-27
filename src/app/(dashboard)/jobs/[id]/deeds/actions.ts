"use server";
import { pmpjPeople } from "@/lib/jobParties";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission } from "@/lib/permissions";
import { PERMISSIONS } from "@/lib/permissionKeys";
import { writeAuditLog } from "@/lib/audit";
import { getDeedTemplate } from "@/lib/deeds/registry";
import { syncDraftToVault } from "@/lib/deeds/vault";
import { autoSetJobStatus, notifyJobPeople } from "@/lib/jobAutomation";
import { deedOrderIssues, nextDeedNumber, ppatOrderIssues } from "@/lib/deeds/numbering";
import { nextPpatSequence, registerPpatDeed } from "@/lib/ppat";
import { formatDateTime, fromDateInput, officialDateError } from "@/lib/format";
import { createStatutoryTasks } from "@/lib/compliance/statutory";
import { draftHash, reviewState } from "@/lib/deeds/review";
import { renderDeed } from "@/lib/deeds/render";
import { withOfficeIdentity } from "@/lib/officeSettings";
import { createCompanyFromFounding, prefillForTemplate, updateCompanyAfterDeed, updateEntityAfterChange } from "@/lib/companies";
import { tanggalHuruf } from "@/lib/deeds/words";
import { namaPenandatanganNotaris } from "@/lib/deeds/common";
import { stagesFor } from "@/lib/ppatStages";
import { personFromClient, type PrefillContext } from "@/lib/deeds/types";
import { createClientNotification } from "@/lib/clientNotifications";
import { PT_CHANGE_OPTIONS } from "@/lib/serviceOptions";
import { KUNCI_LAPOR_WASIAT } from "@/lib/deeds/tambahan/index";
import type { DeedData, Person } from "@/lib/deeds/schema";
import type { ExtractedFields } from "@/lib/ai/documentFields";

/** Perbandingan isi JSON tanpa peduli urutan key (jsonb Postgres mengurutkan ulang key). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => sameJson(v, bb[i]));
  }
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const MAX_DATA_BYTES = 200_000;

/** Kolom klien yang disalin ke identitas penghadap. */
const CLIENT_FOR_DEED = { fullName: true, nik: true, address: true, city: true, companyName: true, clientType: true, occupation: true, npwp: true, birthPlace: true, birthDate: true, nationality: true } as const;

/** Jenis perubahan PT yang dipilih saat membuat pekerjaan (tersimpan di keterangan job). */
function parsePtChanges(description: string | null): string[] {
  const m = /Perubahan: (.+)$/.exec(description ?? "");
  if (!m) return [];
  const opts: readonly string[] = PT_CHANGE_OPTIONS;
  return m[1].split(", ").filter((o) => opts.includes(o));
}

/** Identitas dari hasil baca KTP klien oleh AI (analisis terbaru yang NIK-nya cocok). */
async function ktpOfClient(clientId: string, nik: string | null): Promise<Partial<Person>> {
  const rows = await prisma.documentAiAnalysis.findMany({
    where: { documentType: "KTP", document: { clientId, status: "ACTIVE" } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { extractedFields: true }
  });
  for (const r of rows) {
    const f = (r.extractedFields ?? {}) as ExtractedFields;
    // Hanya KTP yang NIK-nya sama persis dengan NIK klien di database (data
    // klien sendiri tidak dipakai untuk mengisi identitas akta tanpa cocok).
    if (!nik || !f.nik || f.nik !== nik.replace(/\D/g, "")) continue;
    const sapaan = f.gender === "LAKI-LAKI" ? "Tuan" : f.gender === "PEREMPUAN" ? "Nyonya" : undefined;
    const p: Partial<Person> = {
      sapaan,
      tempatLahir: f.birthPlace ?? undefined,
      tanggalLahir: f.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(f.birthDate) ? f.birthDate : undefined,
      pekerjaan: f.occupation ?? undefined,
      kewarganegaraan: f.nationality && /wni/i.test(f.nationality) ? "Indonesia" : f.nationality ?? undefined,
      rt: f.rt ?? undefined,
      rw: f.rw ?? undefined,
      kelurahan: f.kelurahan ? `Kelurahan ${f.kelurahan.replace(/^(kel(urahan)?|desa)\.?\s+/i, "")}` : undefined,
      kecamatan: f.kecamatan ?? undefined,
      nik: f.nik ?? undefined
    };
    return Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Partial<Person>;
  }
  return {};
}

/** Saksi dari draft terakhir yang sudah mengisinya. */
async function lastWitnesses(): Promise<Record<string, unknown>> {
  const recent = await prisma.deedDraft.findMany({ orderBy: { updatedAt: "desc" }, take: 20, select: { data: true } });
  for (const r of recent) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    const s1 = d.saksi1 as Person | undefined;
    if (s1?.nama) return { saksi1: d.saksi1, saksi2: d.saksi2 };
  }
  return {};
}

/** Buat draft akta baru dari halaman Draft Akta (job dipilih di form). */
export async function createDeedDraftFromList(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  if (!jobId) return;
  return createDeedDraft(jobId, formData);
}

/** Buat draft akta baru untuk job, terisi awal dari data klien/job. */
export async function createDeedDraft(jobId: string, formData: FormData) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const templateKey = String(formData.get("templateKey") ?? "");
  const template = getDeedTemplate(templateKey);
  if (!template) return;

  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, clientId: true, description: true, client: { select: CLIENT_FOR_DEED }, company: true }
  });
  if (!job) return;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [ktp, saksi] = await Promise.all([ktpOfClient(job.clientId, job.client.nik), lastWitnesses()]);
  const ptChanges = parsePtChanges(job.description);
  const prefilled = template.prefill?.({ client: { ...job.client, ktp }, job: { description: job.description, ptChanges } }) ?? {};
  // Saksi biasanya karyawan kantor yang sama: ambil dari draft terakhir yang mengisinya.
  // Data Perseroan: bagian "Data perseroan" (nama, kedudukan, akta pendirian/perubahan, nominal) terisi
  // dari data badan usaha yang dihubungkan ke pekerjaan ini.
  const perseroan: Record<string, unknown> = {};
  if (job.company) Object.assign(perseroan, prefillForTemplate(templateKey, job.company));
  const data = { tanggalAkta: today, ...saksi, ...prefilled, ...perseroan };

  const draft = await prisma.deedDraft.create({
    data: { jobId, templateKey, title: template.title, data: data as Prisma.InputJsonValue, createdById: user.id, updatedById: user.id }
  });
  await writeAuditLog({ userId: user.id, action: "deed_draft_created", entityType: "DeedDraft", entityId: draft.id, newValue: { jobId, templateKey } });
  // Mulai menyusun akta = pekerjaan berjalan; PIC kosong -> pembuat draft menjadi PIC.
  await prisma.job.updateMany({ where: { id: jobId, picId: null }, data: { picId: user.id } });
  await autoSetJobStatus(jobId, "IN_PROGRESS", "draft akta mulai disusun", user.id, { onlyFrom: ["INBOX"] });
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/deeds");
  redirect(`/jobs/${jobId}/deeds/${draft.id}`);
}

/** Kolom identitas yang bersumber dari data klien / KTP klien. */
const CLIENT_PERSON_KEYS: (keyof Person)[] = ["nama", "nik", "alamat", "kota", "pekerjaan", "npwp", "sapaan", "tempatLahir", "tanggalLahir", "rt", "rw", "kelurahan", "kecamatan"];
const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/**
 * Timpa identitas penghadap di draft dengan data klien terbaru. Hanya orang
 * yang di draft masih orang yang sama (NIK atau nama cocok dengan data klien
 * lama/baru, atau isian masih kosong) yang diperbarui; penghadap lain tidak disentuh.
 */
function mergeClientPerson(target: unknown, fresh: unknown, known: { names: string[]; niks: string[] }): { value: unknown; changed: number } {
  if (Array.isArray(fresh)) {
    const arr = Array.isArray(target) ? [...target] : [];
    let changed = 0;
    fresh.forEach((f, i) => {
      const r = mergeClientPerson(arr[i], f, known);
      arr[i] = r.value;
      changed += r.changed;
    });
    return { value: arr, changed };
  }
  if (!fresh || typeof fresh !== "object") return { value: target, changed: 0 };
  const f = fresh as Record<string, unknown>;
  const t = target && typeof target === "object" && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  if ("nama" in f) {
    // Objek identitas orang.
    const same = (!norm(t.nama) && !norm(t.nik)) || (norm(t.nik) && known.niks.includes(norm(t.nik))) || (norm(t.nama) && known.names.includes(norm(t.nama)));
    if (!same) return { value: target, changed: 0 };
    let changed = 0;
    for (const k of CLIENT_PERSON_KEYS) {
      const v = f[k];
      if (typeof v === "string" && v.trim() && norm(t[k]) !== norm(v)) {
        t[k] = v;
        changed++;
      }
    }
    return { value: t, changed };
  }
  let changed = 0;
  for (const [k, v] of Object.entries(f)) {
    if (!v || typeof v !== "object") continue; // nilai biasa (kapasitas, uraian) tidak ditimpa
    const r = mergeClientPerson(t[k], v, known);
    t[k] = r.value;
    changed += r.changed;
  }
  return { value: t, changed };
}

/** Ganti identitas setiap orang di draft yang cocok (nama/NIK) dengan data terbaru `fresh`. */
function replacePeople(value: unknown, fresh: Record<string, string>, known: { names: string[]; niks: string[] }): { value: unknown; changed: number } {
  if (Array.isArray(value)) {
    let changed = 0;
    const out = value.map((v) => {
      const r = replacePeople(v, fresh, known);
      changed += r.changed;
      return r.value;
    });
    return { value: out, changed };
  }
  if (!value || typeof value !== "object") return { value, changed: 0 };
  const t = { ...(value as Record<string, unknown>) };
  if ("nama" in t && ((norm(t.nik) && known.niks.includes(norm(t.nik))) || (norm(t.nama) && known.names.includes(norm(t.nama))))) {
    let changed = 0;
    for (const k of CLIENT_PERSON_KEYS) {
      const v = fresh[k];
      if (typeof v === "string" && v.trim() && norm(t[k]) !== norm(v)) {
        t[k] = v;
        changed++;
      }
    }
    return { value: t, changed };
  }
  let changed = 0;
  for (const [k, v] of Object.entries(t)) {
    if (!v || typeof v !== "object") continue;
    const r = replacePeople(v, fresh, known);
    t[k] = r.value;
    changed += r.changed;
  }
  return { value: t, changed };
}

/** "Perbarui dari data klien": identitas penghadap mengikuti data klien terbaru. */
export async function refreshDraftFromClient(draftId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const draft = await prisma.deedDraft.findUnique({
    where: { id: draftId },
    select: { id: true, templateKey: true, data: true, deedId: true, ppatDeedId: true, job: { select: { id: true, clientId: true, description: true, client: { select: CLIENT_FOR_DEED } } } }
  });
  const template = draft ? getDeedTemplate(draft.templateKey) : null;
  if (!draft || !template || draft.deedId || draft.ppatDeedId) return;
  const back = `/jobs/${draft.job.id}/deeds/${draftId}`;
  if (!template.prefill) redirect(`${back}?synced=0-${Date.now()}`);

  const client = draft.job.client;
  const ktp = await ktpOfClient(draft.job.clientId, client.nik);
  const ctx: PrefillContext = { client: { ...client, ktp }, job: { description: draft.job.description, ptChanges: parsePtChanges(draft.job.description) } };
  const fresh = template.prefill!(ctx);
  // Nama/NIK lama klien (dari riwayat perubahan) supaya penghadap tetap dikenali setelah datanya dikoreksi.
  const history = await prisma.auditLog.findMany({
    where: { entityType: "Client", entityId: draft.job.clientId, action: { in: ["client_updated", "client_created"] } },
    orderBy: { timestamp: "desc" },
    take: 20,
    select: { previousValue: true }
  });
  const now = personFromClient(ctx.client);
  const names = new Set([norm(now.nama)]);
  const niks = new Set([norm(now.nik)]);
  const current = (draft.data ?? {}) as DeedData;
  for (const h of history) {
    const pv = (h.previousValue ?? {}) as { fullName?: string; nik?: string | null };
    if (pv.fullName) names.add(norm(pv.fullName));
    if (pv.nik) niks.add(norm(pv.nik));
  }
  names.delete("");
  niks.delete("");
  let merged = mergeClientPerson(current, fresh, { names: [...names], niks: [...niks] });
  // Para pihak: penghadap yang namanya / NIK-nya cocok dengan data pihak ikut diperbarui.
  const parties = await prisma.jobParty.findMany({ where: { jobId: draft.job.id }, select: { client: { select: CLIENT_FOR_DEED } } });
  for (const { client: pc } of parties) {
    const p = personFromClient(pc);
    const known = { names: [norm(p.nama)].filter(Boolean), niks: [norm(p.nik)].filter(Boolean) };
    if (!known.names.length && !known.niks.length) continue;
    const r = replacePeople(merged.value, p as unknown as Record<string, string>, known);
    merged = { value: r.value, changed: merged.changed + r.changed };
  }
  if (merged.changed > 0) {
    const saved = await prisma.deedDraft.updateMany({
      where: { id: draftId, deedId: null, ppatDeedId: null },
      data: { data: merged.value as Prisma.InputJsonValue, updatedById: user.id }
    });
    if (saved.count > 0) {
      await syncDraftToVault(draftId, user.id);
      await writeAuditLog({ userId: user.id, action: "deed_draft_synced_from_client", entityType: "DeedDraft", entityId: draftId, newValue: { fields: merged.changed } });
    }
  }
  revalidatePath(back);
  revalidatePath("/documents");
  redirect(`${back}?synced=${merged.changed}-${Date.now()}`);
}

const CHANGED_DURING_FINALIZE = "Draft diubah orang lain saat sedang disahkan. Periksa isinya lalu sahkan lagi.";

/** true bila draft tidak disimpan siapa pun sejak waktu `since` (cegah balapan simpan vs sahkan). */
async function unchangedSince(draftId: string, since: Date): Promise<boolean> {
  const now = await prisma.deedDraft.findUnique({ where: { id: draftId }, select: { updatedAt: true } });
  return Boolean(now && now.updatedAt.getTime() === since.getTime());
}

/** Simpan isian draft (JSON dari form). */
export async function saveDeedDraft(
  draftId: string,
  json: string,
  /** Waktu simpan terakhir yang dilihat layar ini: mencegah menimpa perubahan orang lain. */
  base?: string
): Promise<{ ok: boolean; conflict?: boolean; error?: string; warning?: string; savedAt?: string; vaultFiles?: number }> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  if (json.length > MAX_DATA_BYTES) return { ok: false, error: "Data terlalu besar." };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: "Data tidak valid." };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "Data tidak valid." };

  const draft = await prisma.deedDraft.findUnique({ where: { id: draftId }, select: { id: true, jobId: true, deedId: true, ppatDeedId: true, data: true, updatedAt: true, updatedById: true } });
  if (!draft) return { ok: false, error: "Draft tidak ditemukan." };
  if (draft.deedId || draft.ppatDeedId) return { ok: false, error: "Draft sudah disahkan dan terkunci." };
  const sama = sameJson(draft.data, data);
  if (base && !sama && draft.updatedAt.toISOString() !== base) {
    const oleh = draft.updatedById ? await prisma.user.findUnique({ where: { id: draft.updatedById }, select: { name: true } }) : null;
    return {
      ok: false,
      conflict: true,
      error: `Belum tersimpan: draft ini sudah diubah ${oleh?.name ?? "orang lain"} pada ${formatDateTime(draft.updatedAt)}, setelah Anda membukanya.`
    };
  }
  // Tidak ada perubahan -> tidak perlu versi dokumen baru di Document Vault.
  if (sama) {
    const hasVault = await prisma.document.count({ where: { jobId: draft.jobId, description: { contains: `[draft-akta:${draftId}:` } } });
    if (hasVault > 0) return { ok: true, savedAt: draft.updatedAt.toISOString(), vaultFiles: 0 };
  }
  // Hanya tersimpan bila draft belum disahkan (bersamaan dengan pengesahan -> ditolak).
  const saved = await prisma.deedDraft.updateMany({
    where: { id: draftId, deedId: null, ppatDeedId: null, updatedAt: draft.updatedAt },
    data: { data: data as Prisma.InputJsonValue, updatedById: user.id }
  });
  if (saved.count === 0) return { ok: false, error: "Draft baru saja disahkan atau diubah orang lain. Muat ulang halaman untuk melihat isi terbarunya." };
  const updated = await prisma.deedDraft.findUniqueOrThrow({ where: { id: draftId }, select: { updatedAt: true } });
  // Minuta & Salinan (.docx) ikut tersimpan di Document Vault sebagai Dokumen Kerja.
  const vault = await syncDraftToVault(draftId, user.id);
  revalidatePath(`/jobs/${draft.jobId}`);
  revalidatePath("/documents");
  return { ok: true, savedAt: updated.updatedAt.toISOString(), vaultFiles: vault.saved, warning: vault.error };
}

export async function deleteDeedDraft(draftId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const draft = await prisma.deedDraft.findUnique({ where: { id: draftId }, select: { id: true, jobId: true, templateKey: true, deedId: true, ppatDeedId: true } });
  if (!draft || draft.deedId || draft.ppatDeedId) return; // draft yang sudah disahkan tidak boleh dihapus
  await prisma.deedDraft.delete({ where: { id: draftId } });
  // File Word draft ini di Document Vault ikut diarsipkan (tidak dihapus, riwayat tetap ada).
  const archived = await prisma.document.updateMany({
    where: { jobId: draft.jobId, status: "ACTIVE", description: { contains: `[draft-akta:${draftId}:` } },
    data: { status: "ARCHIVED" }
  });
  await writeAuditLog({ userId: user.id, action: "deed_draft_deleted", entityType: "DeedDraft", entityId: draftId, previousValue: { ...draft, archivedDocuments: archived.count } });
  revalidatePath(`/jobs/${draft.jobId}`);
  revalidatePath("/documents");
  revalidatePath("/deeds");
  redirect(`/jobs/${draft.jobId}`);
}

export interface FinalizeState {
  error?: string;
  /** Hal yang perlu ditegaskan Notaris (kotak centang) sebelum akta boleh disahkan. */
  confirm?: { name: string; text: string }[];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * "Sahkan & Daftarkan" (khusus Notaris): setelah akta ditandatangani,
 * nomor akta final dimasukkan, lalu dalam satu langkah:
 *  1. Minuta & Salinan dibuat ulang dengan nomor final dan disimpan ke
 *     Document Vault sebagai Dokumen Final;
 *  2. dibuat Akta (Lemari Arsip), Repertorium (nomor urut tahun akta),
 *     Minuta dan Salinan yang menunjuk ke dokumen tadi -- dalam satu transaksi;
 *  3. draft dikunci (deedId terisi).
 * Nomor akta disimpan sebagai "nomor/bulan/tahun" karena penomoran akta
 * berulang setiap bulan sementara nomor akta di arsip wajib unik.
 */
export async function finalizeDeedDraft(draftId: string, _prev: FinalizeState, formData: FormData): Promise<FinalizeState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_MINUTA);
  await assertPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);

  const nomor = String(formData.get("nomor") ?? "").trim().replace(/\.$/, "");
  const tanggal = String(formData.get("tanggal") ?? "").trim();
  if (!/^\d{1,4}$/.test(nomor)) return { error: "Nomor akta harus angka, mis. 12." };
  const tanggalSalah = officialDateError(tanggal);
  if (tanggalSalah) return { error: tanggalSalah };
  if (formData.get("cekBaca") !== "on") return { error: "Centang bahwa akta sudah dibacakan di hadapan penghadap dan saksi." };
  if (formData.get("ditandatangani") !== "on") return { error: "Centang konfirmasi bahwa akta sudah ditandatangani." };

  const draft = await prisma.deedDraft.findUnique({
    where: { id: draftId },
    select: { id: true, deedId: true, ppatDeedId: true, templateKey: true, data: true, job: { select: { id: true, clientId: true } } }
  });
  const template = draft ? getDeedTemplate(draft.templateKey) : null;
  if (!draft || !template) return { error: "Draft tidak ditemukan." };
  if (draft.deedId || draft.ppatDeedId) return { error: "Draft ini sudah disahkan." };

  // Pengaman: isian kosong dan persetujuan klien diperiksa sebelum akta dikunci.
  const kosong = renderDeed(template, { ...((draft.data ?? {}) as DeedData), nomorAkta: nomor, tanggalAkta: tanggal }, "minuta", { notes: false }).placeholders;
  if (kosong > 0 && formData.get("abaikanKosong") !== "on") {
    return { error: `Masih ada ${kosong} isian kosong ([...]) di akta. Lengkapi dan simpan draft dulu, atau centang konfirmasi isian kosong.` };
  }
  const latestReview = await prisma.deedDraftReview.findFirst({ where: { draftId }, orderBy: { sharedAt: "desc" }, select: { dataHash: true, decision: true } });
  const persetujuan = reviewState(latestReview, draftHash(draft.data));
  if (persetujuan !== "none" && persetujuan !== "approved" && formData.get("abaikanPersetujuan") !== "on") {
    return {
      error:
        persetujuan === "changes"
          ? "Klien masih meminta koreksi atas draft ini. Selesaikan koreksinya, atau centang konfirmasi persetujuan klien."
          : persetujuan === "outdated"
            ? "Draft diubah setelah disetujui/dibagikan ke klien. Bagikan ulang, atau centang konfirmasi persetujuan klien."
            : "Klien belum menyetujui draft yang dibagikan. Tunggu persetujuannya, atau centang konfirmasi persetujuan klien."
    };
  }
  // Akta PPAT peralihan hak: PPh & BPHTB harus sudah tervalidasi sebelum akta ditandatangani.
  let pajakBelum: string[] = [];
  if (template.ppat) {
    const wajib = stagesFor(template.ppat.deedType).filter((s) => s.key === "VALIDASI_PPH" || s.key === "VALIDASI_BPHTB");
    if (wajib.length) {
      const done = await prisma.ppatStage.findMany({ where: { jobId: draft.job.id, step: { in: wajib.map((s) => s.key) } }, select: { step: true } });
      pajakBelum = wajib.filter((s) => !done.some((x) => x.step === s.key)).map((s) => s.label);
      if (pajakBelum.length && formData.get("abaikanPajak") !== "on") {
        return { error: `Tahap pajak belum ditandai selesai: ${pajakBelum.join("; ")}. Tandai tahapnya di halaman pekerjaan, atau centang konfirmasi pajak.` };
      }
    }
  }
  if (!template.ppat && formData.get("cekSidik") !== "on") return { error: "Centang bahwa sidik jari penghadap sudah dilekatkan pada minuta." };
  const signingChecks = { dibacakan: true, ditandatangani: true, ...(template.ppat ? {} : { sidikJari: true }), dicatat: new Date().toISOString(), oleh: user.name ?? user.id };

  // PMPJ pekerjaan ini (Permenkum 10/2026): identitas, risiko, bertemu langsung, cek daftar, analisis.
  // Setiap pengguna jasa dalam pekerjaan (klien utama dan para pihak) diperiksa.
  const orang = pmpjPeople(
    await prisma.job.findUniqueOrThrow({ where: { id: draft.job.id }, select: { clientRole: true, client: true, parties: { select: { role: true, client: true } }, pmpjChecks: true } })
  );
  const pmpjBelum = orang.filter((p) => p.missing.length).map((p) => `${p.client.fullName}: ${p.missing.join(", ")}`);
  if (pmpjBelum.length && formData.get("abaikanPmpj") !== "on") {
    return { error: "PMPJ pekerjaan ini belum lengkap. Lengkapi di halaman pekerjaan, atau centang konfirmasi PMPJ." };
  }

  // Hal yang tidak otomatis salah tetapi harus disadari Notaris sebelum akta dikunci.
  const confirm: { name: string; text: string }[] = [];
  const ask = (name: string, text: string) => {
    if (formData.get(name) !== "on") confirm.push({ name, text });
  };
  const urutan = template.ppat ? await ppatOrderIssues(Number(nomor), tanggal) : await deedOrderIssues(Number(nomor), tanggal);
  if (urutan.length) ask("abaikanUrutan", `Urutan nomor akta: ${urutan.join("; ")}. Centang bila memang benar (mis. akta lain belum dicatat di Nexora).`);
  const aktaDate = new Date(`${tanggal}T00:00:00.000Z`);
  const rapatRaw = (draft.data as Record<string, unknown> | null)?.tanggalRapat;
  const rapat = typeof rapatRaw === "string" ? fromDateInput(rapatRaw) : null;
  if (rapat && !template.ppat) {
    const jarak = Math.round((aktaDate.getTime() - rapat.getTime()) / 86400000);
    if (jarak < 0) return { error: "Tanggal rapat di draft lebih baru daripada tanggal akta. Perbaiki salah satunya." };
    if (jarak > 30) ask("abaikanRapat", `Rapat sudah ${jarak} hari sebelum akta ini. Keputusan RUPS PT tidak boleh lagi dinyatakan dalam akta setelah lewat 30 hari (UUPT Pasal 21 ayat 5-6). Centang hanya bila aturan itu tidak berlaku untuk akta ini.`);
  }
  if (template.ppat) {
    const cek = await prisma.ppatStage.findUnique({ where: { jobId_step: { jobId: draft.job.id, step: "CEK_SERTIFIKAT" } }, select: { doneAt: true } });
    const umur = cek ? Math.floor((aktaDate.getTime() - cek.doneAt.getTime()) / 86400000) : null;
    if (umur === null) ask("abaikanCek", "Pengecekan sertipikat belum ditandai selesai. PPAT wajib mengecek ke Kantor Pertanahan sebelum membuat akta. Centang hanya bila sudah dicek.");
    else if (umur > 7) ask("abaikanCek", `Pengecekan sertipikat sudah ${umur} hari sebelum akta. Hasil cek berlaku 7 hari kalender (Permen ATR 19/2020). Centang bila sudah dicek ulang.`);
  }
  if (confirm.length) return { error: "Ada yang perlu ditegaskan dulu. Periksa daftar di bawah.", confirm };
  const pengaman = { isianKosong: kosong, persetujuanKlien: persetujuan, pajakBelum, pmpjBelum, urutan, rapat: rapatRaw ?? undefined };

  // Akta PPAT: nomor urut per tahun di Buku Daftar Akta PPAT (bukan repertorium notaris).
  if (template.ppat) {
    const year = Number(tanggal.slice(0, 4));
    const seq = Number(nomor);
    if (await prisma.ppatDeed.findUnique({ where: { year_sequence: { year, sequence: seq } }, select: { id: true } })) {
      return { error: `Nomor akta PPAT ${seq}/${year} sudah terdaftar.` };
    }
    const pdata = { ...((draft.data ?? {}) as Record<string, unknown>), nomorAkta: `${seq}/${year}`, tanggalAkta: tanggal };
    const plock = await prisma.deedDraft.update({ where: { id: draftId }, data: { data: pdata as Prisma.InputJsonValue, updatedById: user.id }, select: { updatedAt: true } });
    const pvault = await syncDraftToVault(draftId, user.id, { final: true });
    if (!pvault.error && !(await unchangedSince(draftId, plock.updatedAt))) pvault.error = CHANGED_DURING_FINALIZE;
    if (pvault.error) {
      await prisma.deedDraft.update({ where: { id: draftId }, data: { data: (draft.data ?? {}) as Prisma.InputJsonValue } }).catch(() => undefined);
      return { error: pvault.error };
    }
    const reg = template.ppat.register(pdata);
    let ppatId: string;
    try {
      const deed = await registerPpatDeed(
        {
          deedDate: new Date(`${tanggal}T00:00:00.000Z`),
          deedType: template.ppat.deedType,
          jobId: draft.job.id,
          clientId: draft.job.clientId,
          partyFrom: reg.partyFrom,
          partyTo: reg.partyTo,
          rightType: reg.rightType,
          location: reg.location,
          landArea: reg.landArea,
          buildingArea: reg.buildingArea,
          transactionValue: reg.transactionValue,
          njopValue: reg.njopValue,
          nop: reg.nop,
          sspDate: reg.sspDate ? fromDateInput(reg.sspDate) : null,
          sspAmount: reg.sspAmount,
          sspdDate: reg.sspdDate ? fromDateInput(reg.sspdDate) : null,
          sspdAmount: reg.sspdAmount,
          notes: null,
          landRegistered: reg.landRegistered ?? null,
          signingChecks
        },
        user.id,
        seq
      );
      ppatId = deed.id;
    } catch (err) {
      // Nomor & tanggal final dilepas lagi dari draft supaya bisa dicoba ulang.
      await prisma.deedDraft.update({ where: { id: draftId }, data: { data: (draft.data ?? {}) as Prisma.InputJsonValue } }).catch(() => undefined);
      // Pesan teknis (database) tidak ditampilkan ke pengguna.
      console.error("[deeds] gagal mendaftarkan akta PPAT", err);
      const known = err instanceof Error && !(err instanceof Prisma.PrismaClientKnownRequestError) && !/prisma|invocation/i.test(err.message);
      return { error: known ? (err as Error).message : "Gagal mendaftarkan akta PPAT. Coba lagi atau hubungi admin." };
    }
    const plocked = await prisma.deedDraft.updateMany({ where: { id: draftId, updatedAt: plock.updatedAt, ppatDeedId: null }, data: { ppatDeedId: ppatId } });
    if (plocked.count === 0) {
      // Seharusnya tidak terjadi (draft dikunci sebelum ini); catat untuk diperiksa.
      console.error("[deeds] draft PPAT berubah saat disahkan", { draftId, ppatId });
      await prisma.deedDraft.update({ where: { id: draftId }, data: { ppatDeedId: ppatId } });
    }
    await writeAuditLog({ userId: user.id, action: "deed_draft_finalized", entityType: "PpatDeed", entityId: ppatId, newValue: { draftId, deedNumber: `${seq}/${year}`, ...pengaman } });
    revalidatePath(`/jobs/${draft.job.id}`);
    revalidatePath("/ppat");
    revalidatePath("/deeds");
    redirect(`/ppat/${ppatId}?ok=created`);
  }

  const [y, m] = tanggal.split("-").map(Number);
  const deedNumber = `${Number(nomor)}/${pad2(m)}/${y}`;
  if (await prisma.deed.findUnique({ where: { deedNumber }, select: { id: true } })) {
    return { error: `Nomor akta ${nomor} untuk bulan ${pad2(m)}/${y} sudah terdaftar di arsip.` };
  }

  // 1. Kunci nomor & tanggal final ke isian draft, lalu buat file final.
  // Notaris Pengganti (bila tanggal akta di masa cuti) ikut dikunci, supaya file yang dibuat ulang
  // kelak tetap memakai pejabat yang menandatangani, walau pengaturan cuti sudah berubah.
  const data = await withOfficeIdentity({ ...((draft.data ?? {}) as Record<string, unknown>), nomorAkta: String(Number(nomor)), tanggalAkta: tanggal });
  const lock = await prisma.deedDraft.update({ where: { id: draftId }, data: { data: data as Prisma.InputJsonValue, updatedById: user.id }, select: { updatedAt: true } });
  const vault = await syncDraftToVault(draftId, user.id, { final: true });
  if (!vault.error && !(await unchangedSince(draftId, lock.updatedAt))) vault.error = CHANGED_DURING_FINALIZE;
  if (vault.error || !vault.documentIds.minuta) {
    await prisma.deedDraft.update({ where: { id: draftId }, data: { data: (draft.data ?? {}) as Prisma.InputJsonValue } }).catch(() => undefined);
    return { error: vault.error ?? "Gagal menyimpan file akta. Coba lagi." };
  }

  const signers = template.signers(data).map((p) => (typeof p.nama === "string" ? p.nama.trim().toUpperCase() : "")).filter(Boolean);
  const deedDate = new Date(`${tanggal}T00:00:00.000Z`);

  // 2. Arsip + repertorium dalam satu transaksi (nomor urut repertorium tidak
  //    "terpakai" bila langkah lain gagal).
  let deedId: string;
  try {
    deedId = await prisma.$transaction(async (tx) => {
      const deed = await tx.deed.create({
        data: {
          deedNumber,
          deedDate,
          deedType: template.title.replace(/^Akta\s+/i, ""),
          clientId: draft.job.clientId,
          jobId: draft.job.id,
          notaryId: user.id,
          status: "DONE",
          signingChecks
        }
      });
      const seq = await tx.$queryRaw<{ value: number }[]>`
        INSERT INTO repertorium_counters (year, value) VALUES (${y}, 1)
        ON CONFLICT (year) DO UPDATE SET value = repertorium_counters.value + 1
        RETURNING value
      `;
      const repertorium = await tx.repertorium.create({
        data: {
          sequenceNumber: seq[0].value,
          year: y,
          deedId: deed.id,
          deedDate,
          deedType: deed.deedType,
          appearerName: signers.join(", ").slice(0, 500) || "[...]",
          description: `Nomor akta ${deedNumber}`,
          clientId: draft.job.clientId,
          jobId: draft.job.id,
          createdBy: user.id
        }
      });
      await tx.minuta.create({
        data: { deedId: deed.id, jobId: draft.job.id, documentId: vault.documentIds.minuta, repertoriumId: repertorium.id, notes: "Dibuat otomatis dari draft akta" }
      });
      if (vault.documentIds.salinan) {
        await tx.salinan.create({ data: { deedId: deed.id, jobId: draft.job.id, documentId: vault.documentIds.salinan, createdBy: user.id } });
      }
      // Kunci draft hanya bila isinya tidak berubah sejak file final dibuat.
      const locked = await tx.deedDraft.updateMany({ where: { id: draftId, updatedAt: lock.updatedAt, deedId: null }, data: { deedId: deed.id } });
      if (locked.count === 0) throw new Error(CHANGED_DURING_FINALIZE);
      return deed.id;
    });
  } catch (err) {
    console.error("[akta] gagal mengesahkan draft", err);
    await prisma.deedDraft.update({ where: { id: draftId }, data: { data: (draft.data ?? {}) as Prisma.InputJsonValue } }).catch(() => undefined);
    if (err instanceof Error && err.message === CHANGED_DURING_FINALIZE) return { error: CHANGED_DURING_FINALIZE };
    return { error: "Gagal mendaftarkan akta. Periksa apakah nomor akta sudah dipakai, lalu coba lagi." };
  }

  await writeAuditLog({
    userId: user.id,
    action: "deed_draft_finalized",
    entityType: "Deed",
    entityId: deedId,
    newValue: { draftId, deedNumber, templateKey: draft.templateKey, ...pengaman }
  });
  // Kewajiban setelah akta (fidusia, pengesahan PT, dst) menjadi tugas bertenggat.
  const jobInfo = await prisma.job.findUnique({ where: { id: draft.job.id }, select: { picId: true } });
  await createStatutoryTasks({
    templateKey: draft.templateKey,
    jobId: draft.job.id,
    deedNumber,
    deedDate,
    assigneeId: jobInfo?.picId ?? user.id,
    meetingDate: rapat
  });
  // Berita Acara Pembetulan: otomatis tercatat pada akta asal (bila nomor & tanggalnya cocok di arsip).
  if (draft.templateKey === "ba_pembetulan") {
    const dd = (draft.data ?? {}) as Record<string, unknown>;
    const asalNomor = String(dd.aktaNomor ?? "").trim().replace(/\D/g, "");
    const asalTanggal = String(dd.aktaTanggal ?? "").trim();
    if (asalNomor && /^\d{4}-\d{2}-\d{2}$/.test(asalTanggal)) {
      const [ay, am] = asalTanggal.split("-").map(Number);
      const asal = await prisma.deed.findUnique({ where: { deedNumber: `${Number(asalNomor)}/${pad2(am)}/${ay}` }, select: { id: true } });
      if (asal && asal.id !== deedId) {
        const items = Array.isArray(dd.pembetulan) ? (dd.pembetulan as { letak?: string; semula?: string; seharusnya?: string }[]) : [];
        const uraian = items.map((r, i) => `${i + 1}. ${r.letak ?? ""}: semula "${r.semula ?? ""}", seharusnya "${r.seharusnya ?? ""}".`).join("\n").slice(0, 2000) || "Lihat akta berita acara pembetulan.";
        await prisma.deedCorrection.create({ data: { deedId: asal.id, baNumber: deedNumber, baDate: deedDate, description: uraian, createdById: user.id } });
        await writeAuditLog({ userId: user.id, action: "deed_correction_recorded", entityType: "Deed", entityId: asal.id, newValue: { baNumber: deedNumber, viaDraft: draftId } });
        revalidatePath(`/archive/deed/${asal.id}`);
      }
    }
  }
  // Akta wasiat otomatis masuk register Wasiat (dilaporkan lewat Laporan Bulanan).
  if (draft.templateKey === "wasiat" || KUNCI_LAPOR_WASIAT.includes(draft.templateKey)) {
    const rep = await prisma.repertorium.findUnique({ where: { deedId }, select: { id: true } });
    await prisma.wasiat.create({
      data: {
        clientId: draft.job.clientId,
        jobId: draft.job.id,
        deedNumber,
        date: deedDate,
        wasiatType: template.title.replace(/^Akta\s+/i, ""),
        repertoriumId: rep?.id ?? null,
        status: "DICATAT"
      }
    });
    revalidatePath("/wasiat");
  }

  // Data Perseroan diperbarui dari akta yang baru disahkan (susunan saham, pengurus, perubahan AD terakhir).
  const jobCo = await prisma.job.findUnique({ where: { id: draft.job.id }, select: { companyId: true } });
  const coArgs = { templateKey: draft.templateKey, data, deedNumber, tanggalHuruf: tanggalHuruf(tanggal), notarisNama: namaPenandatanganNotaris(data).nama, userId: user.id };
  if (jobCo?.companyId) {
    await updateCompanyAfterDeed({ companyId: jobCo.companyId, ...coArgs }).catch((e) => console.error("[perseroan] gagal memperbarui", e));
    await updateEntityAfterChange({ companyId: jobCo.companyId, ...coArgs }).catch((e) => console.error("[perseroan] gagal memperbarui", e));
  } else if (draft.templateKey.startsWith("pendirian_")) {
    // Akta pendirian badan usaha: Data Perseroan dibuat otomatis dan dihubungkan ke pekerjaan.
    await createCompanyFromFounding({ jobId: draft.job.id, clientId: draft.job.clientId, ...coArgs }).catch((e) => console.error("[perseroan] gagal membuat", e));
  }

  // Semua draft akta job ini sudah disahkan -> pekerjaan otomatis selesai.
  const openDrafts = await prisma.deedDraft.count({ where: { jobId: draft.job.id, deedId: null, ppatDeedId: null } });
  if (openDrafts === 0) {
    const done = await autoSetJobStatus(draft.job.id, "COMPLETED", `akta ${deedNumber} disahkan`, user.id, { force: true });
    if (done) await notifyJobPeople(draft.job.id, `Akta ${deedNumber} disahkan; pekerjaan selesai.`, { pic: true });
  }
  revalidatePath(`/jobs/${draft.job.id}`);
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  revalidatePath("/archive");
  revalidatePath("/notary-record");
  revalidatePath("/deeds");
  redirect(`/archive/deed/${deedId}`);
}

/** Usulan nomor akta berikutnya (notaris: per bulan; PPAT: urut per tahun) untuk form pengesahan. */
export async function suggestDeedNumber(ymd: string, ppat = false): Promise<string> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_MINUTA);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "";
  return ppat ? String(await nextPpatSequence(Number(ymd.slice(0, 4)))) : nextDeedNumber(ymd);
}

/** Bagikan draft ke portal klien untuk dibaca & disetujui (versi isian saat ini). */
export async function shareDraftWithClient(draftId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const draft = await prisma.deedDraft.findUnique({
    where: { id: draftId },
    select: { id: true, data: true, deedId: true, ppatDeedId: true, title: true, job: { select: { id: true, jobNumber: true, clientId: true } } }
  });
  if (!draft || draft.deedId || draft.ppatDeedId) return;
  const review = await prisma.deedDraftReview.create({ data: { draftId, sharedById: user.id, dataHash: draftHash(draft.data) } });
  await createClientNotification({
    clientId: draft.job.clientId,
    type: "info",
    message: `Draft ${draft.title ?? "akta"} untuk ${draft.job.jobNumber} siap Anda baca. Mohon periksa nama, identitas, dan angka, lalu setujui atau kirim koreksi.`,
    relatedEntityType: "Job",
    relatedEntityId: draft.job.id
  });
  await writeAuditLog({ userId: user.id, action: "deed_draft_shared", entityType: "DeedDraft", entityId: draftId, newValue: { reviewId: review.id } });
  revalidatePath(`/jobs/${draft.job.id}/deeds/${draftId}`);
  revalidatePath(`/portal/jobs/${draft.job.id}`);
  redirect(`/jobs/${draft.job.id}/deeds/${draftId}?shared=1`);
}
