"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { assertPermission, PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { requireUser } from "@/lib/session";
import { createJobWithTemplate } from "@/lib/jobCreation";
import { firstActiveNotaryId } from "@/lib/jobDefaults";
import { isNotary } from "@/lib/trash";
import { fromDateInput, getJakartaToday } from "@/lib/format";
import { createPortalAccountForNewClient } from "@/lib/portalAccounts";
import { createInvoiceForJob, parseMoney } from "@/lib/billing";
import { normalizeClientName } from "@/lib/clientNames";

const clientSchema = z.object({
  fullName: z.string().min(2, "Nama minimal 2 karakter"),
  clientType: z.enum(["Individu", "Perusahaan"]).optional(),
  nik: z.string().optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  email: z.string().email("Format email tidak valid").optional().or(z.literal("")),
  address: z.string().optional().or(z.literal("")),
  city: z.string().optional().or(z.literal("")),
  companyName: z.string().optional().or(z.literal("")),
  npwp: z.string().optional().or(z.literal("")),
  occupation: z.string().max(60, "Maksimal 60 karakter").optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal(""))
});

/** "3271 0104 0385 0001" -> "3271010403850001"; nomor paspor (ada huruf) dibiarkan apa adanya. */
function cleanNik(v: FormDataEntryValue | null): string {
  const raw = String(v ?? "").trim();
  const angka = raw.replace(/[\s.-]/g, "");
  return /^\d+$/.test(angka) ? angka : raw;
}

const MARITAL = ["Belum Kawin", "Kawin", "Cerai Hidup", "Cerai Mati"];

/**
 * Status perkawinan, wakil badan usaha, dan identitas lengkap untuk PMPJ (Permenkum 10/2026 Pasal 7).
 * Sumber dana, risiko, dan pemeriksaan lain dicatat per pekerjaan (jobs/pmpj-actions.ts).
 */
function profileFromForm(formData: FormData) {
  const text = (k: string, max: number) => {
    const v = String(formData.get(k) ?? "").trim().slice(0, max);
    return v === "" ? null : v;
  };
  const marital = String(formData.get("maritalStatus") ?? "").trim();
  return {
    maritalStatus: MARITAL.includes(marital) ? marital : null,
    representative: text("representative", 200),
    birthPlace: text("birthPlace", 100),
    birthDate: fromDateInput(String(formData.get("birthDate") ?? "")),
    nationality: text("nationality", 60),
    currentAddress: text("currentAddress", 300),
    businessField: text("businessField", 200),
    businessLicense: text("businessLicense", 100)
  };
}

/** Tanggal lahir masuk akal? (kosong boleh) */
function birthDateError(formData: FormData): string | null {
  const raw = String(formData.get("birthDate") ?? "").trim();
  if (!raw) return null;
  const d = fromDateInput(raw);
  return !d || d.getTime() > Date.now() || d.getUTCFullYear() < 1900 ? "Tanggal lahir tidak benar." : null;
}

export type ClientFormState = {
  errors?: Partial<Record<keyof z.infer<typeof clientSchema> | "serviceTypeId" | "birthDate", string[]>>;
  formError?: string;
  /** NIK sudah dipakai klien lain -> form menampilkan pilihan "tetap simpan". */
  duplicateNik?: boolean;
  /** Nama mirip klien yang sudah ada -> form menampilkan klien tersebut dan pilihan "tetap simpan". */
  duplicateName?: { id: string; fullName: string; clientNumber: string }[];
};

/** Validasi isian bagian "pekerjaan baru" (layanan wajib, izin create_jobs). */
async function checkNewJobInput(
  userId: string,
  formData: FormData
): Promise<{ service: { id: string; name: string } } | { error: ClientFormState }> {
  if (!(await userHasPermission(userId, PERMISSIONS.CREATE_JOBS))) {
    return { error: { formError: "Akun Anda belum punya izin membuat pekerjaan. Minta Notaris mengaturnya di Admin → Peran." } };
  }
  const serviceTypeId = String(formData.get("serviceTypeId") ?? "").trim();
  if (!serviceTypeId) return { error: { errors: { serviceTypeId: ["Pilih layanan yang diminta."] } } };
  const service = await prisma.serviceType.findFirst({ where: { id: serviceTypeId, isActive: true }, select: { id: true, name: true } });
  if (!service) return { error: { errors: { serviceTypeId: ["Layanan tidak ditemukan."] } } };
  return { service };
}

/** Buat job dari isian bagian "pekerjaan baru"; Notaris pembuat menjadi Notaris penanggung jawab. */
async function createJobFromForm(clientId: string, service: { id: string; name: string }, formData: FormData, userId: string) {
  const ptChanges = formData.getAll("ptChanges").map(String).filter(Boolean);
  const note = String(formData.get("jobDescription") ?? "").trim();
  const description = [note || service.name, ptChanges.length ? `Perubahan: ${ptChanges.join(", ")}` : ""].filter(Boolean).join(" — ");
  const deadlineRaw = String(formData.get("jobDeadline") ?? "").trim();
  const picRaw = String(formData.get("jobPicId") ?? "").trim();
  const priority = String(formData.get("jobPriority") ?? "NORMAL");
  // Staf yang membuat pekerjaan tanpa memilih PIC otomatis menjadi PIC-nya;
  // Notaris tetap tercatat sebagai Notaris penanggung jawab.
  const creatorIsNotary = await isNotary(userId);
  const picId = picRaw || (creatorIsNotary ? "" : userId);
  const notaryId = creatorIsNotary ? userId : await firstActiveNotaryId();
  const job = await createJobWithTemplate(
    {
      clientId,
      serviceTypeId: service.id,
      description: description.slice(0, 500),
      deadline: fromDateInput(deadlineRaw),
      picId: picId || null,
      priority: (["LOW", "NORMAL", "HIGH", "URGENT"].includes(priority) ? priority : "NORMAL") as "LOW" | "NORMAL" | "HIGH" | "URGENT",
      notaryId
    },
    userId
  );
  // Biaya jasa diisi -> tagihan langsung dibuat (+ kuitansi DP bila sudah dibayar).
  const fee = parseMoney(formData.get("jobFee"));
  if (fee > 0 && (await userHasPermission(userId, PERMISSIONS.EDIT_FINANCE))) {
    const dp = parseMoney(formData.get("jobDp"));
    const method = String(formData.get("jobDpMethod") ?? "").trim() || null;
    await createInvoiceForJob({ clientId, jobId: job.id, total: fee, downPayment: dp, method, userId });
  }
  return job;
}

/** "+ Pekerjaan baru" dari halaman klien (klien lama datang lagi). */
export async function createJobForClient(clientId: string, _prev: ClientFormState, formData: FormData): Promise<ClientFormState> {
  const user = await requireUser();
  const checked = await checkNewJobInput(user.id, formData);
  if ("error" in checked) return checked.error;
  const client = await prisma.client.findFirst({ where: { id: clientId, status: "ACTIVE" }, select: { id: true } });
  if (!client) return { formError: "Klien tidak ditemukan." };
  const job = await createJobFromForm(client.id, checked.service, formData, user.id);
  revalidatePath(`/clients/${client.id}`);
  revalidatePath("/jobs");
  revalidatePath("/deeds");
  revalidatePath("/dashboard");
  redirect(`/jobs/${job.id}?created=job`);
}

/**
 * CLI-0001, CLI-0002, ... = nomor TERBESAR yang ada + 1. (Sebelumnya memakai
 * klien yang terakhir dibuat; bila urutan createdAt tidak sama dengan urutan
 * nomor -- mis. data impor/seed -- nomor bisa bentrok.)
 */
async function generateClientNumber(offset = 0): Promise<string> {
  const rows = await prisma.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING("clientNumber" FROM '([0-9]+)$') AS INTEGER)) AS max FROM clients
  `;
  const next = Number(rows[0]?.max ?? 0) + 1 + offset;
  return `CLI-${String(next).padStart(4, "0")}`;
}

const isUniqueClientNumberError = (err: unknown) =>
  typeof err === "object" &&
  err !== null &&
  (err as { code?: string }).code === "P2002" &&
  JSON.stringify((err as { meta?: unknown }).meta ?? "").includes("clientNumber");

function toNullable(value: string | undefined) {
  return value && value.trim() !== "" ? value.trim() : null;
}

export async function createClient(_prevState: ClientFormState, formData: FormData): Promise<ClientFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.CREATE_CLIENTS);

  const parsed = clientSchema.safeParse({
    fullName: formData.get("fullName"),
    clientType: formData.get("clientType") || undefined,
    nik: cleanNik(formData.get("nik")),
    phone: formData.get("phone") || "",
    email: formData.get("email") || "",
    address: formData.get("address") || "",
    city: formData.get("city") || "",
    companyName: formData.get("companyName") || "",
    npwp: formData.get("npwp") || "",
    occupation: formData.get("occupation") || "",
    notes: formData.get("notes") || ""
  });

  if (!parsed.success) {
    return { errors: parsed.error.flatten().fieldErrors };
  }
  const lahirSalah = birthDateError(formData);
  if (lahirSalah) return { errors: { birthDate: [lahirSalah] } };
  // NIK 16 angka; paspor (WNA) memuat huruf dan tidak diperiksa panjangnya.
  const nikAngka = cleanNik(formData.get("nik"));
  if (nikAngka && /^\d+$/.test(nikAngka) && nikAngka.length !== 16) return { errors: { nik: [`NIK harus 16 angka (sekarang ${nikAngka.length}).`] } };

  // Bagian "Langsung buat job": divalidasi SEBELUM klien disimpan supaya
  // tidak ada klien tersimpan setengah jalan karena layanan belum dipilih.
  const withJob = formData.get("withJob") === "on";
  let service: { id: string; name: string } | null = null;
  if (withJob) {
    const checked = await checkNewJobInput(user.id, formData);
    if ("error" in checked) return checked.error;
    service = checked.service;
  }

  if (formData.get("dataConsent") !== "on") {
    return { formError: "Centang persetujuan pemrosesan data pribadi klien (UU PDP) sebelum menyimpan." };
  }

  // Klien lama datang lagi: jangan buat data ganda, arahkan ke halaman kliennya.
  const nikInput = toNullable(parsed.data.nik ?? "");
  if (nikInput && formData.get("allowDuplicateNik") !== "on") {
    const existing = await prisma.client.findFirst({
      where: { nik: nikInput, status: "ACTIVE" },
      select: { fullName: true, clientNumber: true }
    });
    if (existing) {
      return {
        errors: {
          nik: [
            `NIK ini sudah terdaftar atas ${existing.fullName} (${existing.clientNumber}). Buka halaman klien tersebut lalu klik "+ Pekerjaan baru", atau centang "Tetap simpan sebagai klien baru".`
          ]
        },
        duplicateNik: true
      };
    }
  }

  const data = parsed.data;

  // Nama sama dengan klien yang sudah ada (tanpa melihat sapaan/gelar/huruf besar-kecil):
  // peringatkan dulu, karena klien lama cukup dibuatkan pekerjaan baru. Dilewati bila
  // kedua NIK terisi dan berbeda (orang lain yang kebetulan bernama sama).
  // NIK ganda yang sudah disetujui ("tetap simpan") tidak ditanyakan lagi lewat namanya.
  const nikGandaDisetujui = !!nikInput && formData.get("allowDuplicateNik") === "on";
  if (formData.get("allowDuplicateName") !== "on") {
    const kunci = normalizeClientName(data.fullName);
    const kataTerpanjang = kunci.split(" ").sort((a, b) => b.length - a.length)[0] ?? "";
    if (kunci && kataTerpanjang.length >= 2) {
      const calon = await prisma.client.findMany({
        where: { status: "ACTIVE", fullName: { contains: kataTerpanjang, mode: "insensitive" } },
        select: { id: true, fullName: true, clientNumber: true, nik: true },
        orderBy: { createdAt: "desc" },
        take: 200
      });
      const mirip = calon.filter((c) => normalizeClientName(c.fullName) === kunci && !(nikInput && c.nik && c.nik !== nikInput) && !(nikGandaDisetujui && c.nik === nikInput)).slice(0, 3);
      if (mirip.length) {
        return {
          errors: {
            fullName: [
              `Nama ini sama dengan klien yang sudah ada: ${mirip.map((c) => `${c.fullName} (${c.clientNumber})`).join(", ")}. Buka klien tersebut lalu klik "+ Pekerjaan baru", atau centang "Tetap simpan sebagai klien baru" bila memang orang berbeda.`
            ]
          },
          duplicateName: mirip.map(({ id, fullName, clientNumber }) => ({ id, fullName, clientNumber }))
        };
      }
    }
  }

  // Simpan dengan nomor berikutnya; bila bentrok (dua orang menyimpan
  // bersamaan), coba nomor sesudahnya sampai 5 kali.
  let client: Awaited<ReturnType<typeof prisma.client.create>> | null = null;
  for (let attempt = 0; attempt < 5 && !client; attempt++) {
    const clientNumber = await generateClientNumber(attempt);
    try {
      client = await prisma.client.create({
        data: {
          clientNumber,
          fullName: data.fullName,
          clientType: data.clientType ?? null,
          nik: toNullable(data.nik),
          phone: toNullable(data.phone),
          email: toNullable(data.email),
          address: toNullable(data.address),
          city: toNullable(data.city),
          companyName: toNullable(data.companyName),
          npwp: toNullable(data.npwp),
          occupation: toNullable(data.occupation),
          notes: toNullable(data.notes),
          ...profileFromForm(formData),
          createdBy: user.id,
          // Persetujuan pemrosesan data pribadi (UU PDP) dicatat saat pendaftaran.
          dataConsentAt: new Date(),
          dataConsentById: user.id
        }
      });
    } catch (err) {
      if (!isUniqueClientNumberError(err)) throw err;
    }
  }
  if (!client) return { formError: "Gagal membuat nomor klien. Coba simpan lagi." };

  await writeAuditLog({
    userId: user.id,
    action: "client_created",
    entityType: "Client",
    entityId: client.id,
    newValue: client
  });

  revalidatePath("/clients");

  if (withJob && service) {
    let jobId: string;
    try {
      jobId = (await createJobFromForm(client.id, service, formData, user.id)).id;
    } catch (err) {
      // Klien + job harus jadi bersama: bila job gagal, klien yang baru dibuat dibatalkan.
      console.error("[clients] gagal membuat job untuk klien baru", err);
      // Job yang mungkin sudah setengah jadi ikut dihapus (tugas/checklist ikut terhapus berantai).
      const rolledBack = await prisma
        .$transaction([prisma.job.deleteMany({ where: { clientId: client.id } }), prisma.client.delete({ where: { id: client.id } })])
        .then(() => true)
        .catch((e) => {
          console.error("[clients] gagal membatalkan klien baru", e);
          return false;
        });
      if (!rolledBack) {
        // Klien sudah tersimpan tetapi pekerjaan gagal: arahkan ke klien agar pekerjaan dibuat ulang dari sana.
        redirect(`/clients/${client.id}?jobFailed=1`);
      }
      return { formError: "Gagal membuat pekerjaan; klien belum disimpan. Coba simpan lagi." };
    }
    revalidatePath("/jobs");
    revalidatePath("/deeds");
    revalidatePath("/dashboard");
    const portal = await maybeCreatePortal(client, formData, user.id, `/jobs/${jobId}`);
    redirect(`/jobs/${jobId}?created=client${portal}`);
  }

  const portal = await maybeCreatePortal(client, formData, user.id, `/clients/${client.id}`);
  redirect(`/clients/${client.id}${portal ? `?${portal.slice(1)}` : ""}`);
}

/** Centang "Buatkan akses portal" di Tambah Klien -> akun portal langsung dibuat. */
async function maybeCreatePortal(
  client: { id: string; email: string | null; fullName: string },
  formData: FormData,
  userId: string,
  showOnPath: string
): Promise<string> {
  if (formData.get("withPortal") !== "on" || !client.email) return "";
  if (!(await userHasPermission(userId, PERMISSIONS.EDIT_CLIENTS))) return "";
  try {
    const res = await createPortalAccountForNewClient({ clientId: client.id, email: client.email, name: client.fullName, userId, showOnPath });
    return res.ok ? "&portal=created" : "&portal=taken";
  } catch (err) {
    console.error("[clients] gagal membuat akses portal", err);
    return "&portal=failed";
  }
}

export async function updateClient(
  clientId: string,
  _prevState: ClientFormState,
  formData: FormData
): Promise<ClientFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_CLIENTS);

  const parsed = clientSchema.safeParse({
    fullName: formData.get("fullName"),
    clientType: formData.get("clientType") || undefined,
    nik: cleanNik(formData.get("nik")),
    phone: formData.get("phone") || "",
    email: formData.get("email") || "",
    address: formData.get("address") || "",
    city: formData.get("city") || "",
    companyName: formData.get("companyName") || "",
    npwp: formData.get("npwp") || "",
    occupation: formData.get("occupation") || "",
    notes: formData.get("notes") || ""
  });

  if (!parsed.success) {
    return { errors: parsed.error.flatten().fieldErrors };
  }
  const lahirSalah = birthDateError(formData);
  if (lahirSalah) return { errors: { birthDate: [lahirSalah] } };
  // NIK 16 angka; paspor (WNA) memuat huruf dan tidak diperiksa panjangnya.
  const nikAngka = cleanNik(formData.get("nik"));
  if (nikAngka && /^\d+$/.test(nikAngka) && nikAngka.length !== 16) return { errors: { nik: [`NIK harus 16 angka (sekarang ${nikAngka.length}).`] } };

  const before = await prisma.client.findUnique({ where: { id: clientId } });
  if (!before) {
    return { formError: "Klien tidak ditemukan." };
  }

  // NIK diganti menjadi NIK yang sudah dipakai klien lain: cegah data ganda (boleh dilanjutkan dengan centang).
  const nikBaru = toNullable(parsed.data.nik ?? "");
  if (nikBaru && nikBaru !== before.nik && formData.get("allowDuplicateNik") !== "on") {
    const existing = await prisma.client.findFirst({
      where: { nik: nikBaru, status: "ACTIVE", id: { not: clientId } },
      select: { fullName: true, clientNumber: true }
    });
    if (existing) {
      return {
        errors: { nik: [`NIK ini sudah terdaftar atas ${existing.fullName} (${existing.clientNumber}). Periksa kembali, atau centang "Tetap simpan".`] },
        duplicateNik: true
      };
    }
  }

  const data = parsed.data;
  const client = await prisma.client.update({
    where: { id: clientId },
    data: {
      fullName: data.fullName,
      clientType: data.clientType ?? null,
      nik: toNullable(data.nik),
      phone: toNullable(data.phone),
      email: toNullable(data.email),
      address: toNullable(data.address),
      city: toNullable(data.city),
      companyName: toNullable(data.companyName),
      npwp: toNullable(data.npwp),
      occupation: toNullable(data.occupation),
      notes: toNullable(data.notes),
      ...profileFromForm(formData)
    }
  });

  await writeAuditLog({
    userId: user.id,
    action: "client_updated",
    entityType: "Client",
    entityId: client.id,
    previousValue: before,
    newValue: client
  });

  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}`);
}

export async function archiveClient(clientId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.DELETE_CLIENTS);

  const before = await prisma.client.findUnique({ where: { id: clientId } });
  if (!before) return;

  const client = await prisma.client.update({
    where: { id: clientId },
    data: { status: "ARCHIVED" }
  });

  await writeAuditLog({
    userId: user.id,
    action: "client_archived",
    entityType: "Client",
    entityId: client.id,
    previousValue: { status: before.status },
    newValue: { status: client.status }
  });

  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
}

export async function restoreClient(clientId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_CLIENTS);

  const before = await prisma.client.findUnique({ where: { id: clientId } });
  if (!before) return;

  const client = await prisma.client.update({
    where: { id: clientId },
    data: { status: "ACTIVE" }
  });

  await writeAuditLog({
    userId: user.id,
    action: "client_restored",
    entityType: "Client",
    entityId: client.id,
    previousValue: { status: before.status },
    newValue: { status: client.status }
  });

  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
}

/** Catat persetujuan data pribadi untuk klien lama (sebelum fitur ini ada). */
export async function recordDataConsent(clientId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_CLIENTS);
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { dataConsentAt: true } });
  if (!c || c.dataConsentAt) return;
  await prisma.client.update({ where: { id: clientId }, data: { dataConsentAt: new Date(), dataConsentById: user.id } });
  await writeAuditLog({ userId: user.id, action: "client_data_consent", entityType: "Client", entityId: clientId });
  revalidatePath(`/clients/${clientId}`);
}

/**
 * Catat bahwa transaksi/pengguna jasa ini sudah dilaporkan ke PPATK lewat
 * goAML. Hanya Notaris (izin edit klien + hapus klien tidak cukup): dipagari
 * izin audit karena sifatnya rahasia (anti tipping-off).
 */
export async function recordPpatkReport(clientId: string, formData: FormData) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.VIEW_AUDIT_LOG);
  const kind = String(formData.get("kind") ?? "") === "LAINNYA" ? "LAINNYA" : "LTKM";
  const date = String(formData.get("reportedAt") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000);
  const reportedAt = fromDateInput(date);
  if (!reportedAt || reportedAt > getJakartaToday() || notes.length < 5) redirect(`/clients/${clientId}?ppatk=invalid#ppatk`);
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) redirect("/clients");
  const row = await prisma.ppatkReport.create({
    data: { clientId, kind, reportedAt, reference: String(formData.get("reference") ?? "").trim().slice(0, 120) || null, notes, createdById: user.id }
  });
  // Isi catatan tidak ditulis ke log audit umum; cukup jejak bahwa pelaporan dicatat.
  await writeAuditLog({ userId: user.id, action: "ppatk_report_recorded", entityType: "Client", entityId: clientId, newValue: { reportId: row.id, kind } });
  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}?ppatk=ok#ppatk`);
}
