import { prisma } from "@/lib/prisma";
import { createClientNotification } from "@/lib/clientNotifications";
import { missingPmpj } from "@/lib/pmpj";

/** Peran yang sering dipakai; boleh juga diketik sendiri. */
export const PARTY_ROLES = [
  "Penjual",
  "Pembeli",
  "Pemberi Hibah",
  "Penerima Hibah",
  "Ahli Waris",
  "Pemberi Kuasa",
  "Penerima Kuasa",
  "Debitur",
  "Kreditur",
  "Penjamin",
  "Pemegang Saham",
  "Pihak Pertama",
  "Pihak Kedua"
];

type Pmpj = Parameters<typeof missingPmpj>[0] & { clientId: string };
type Who = Parameters<typeof missingPmpj>[1] & { id: string; fullName: string };

/** Semua pengguna jasa pekerjaan (klien utama lebih dulu) beserta kekurangan PMPJ masing-masing. */
export function pmpjPeople<C extends Who, P extends Pmpj>(job: { client: C; clientRole?: string | null; parties?: { role: string | null; client: C }[]; pmpjChecks: P[] }) {
  const people = [{ client: job.client, role: job.clientRole ?? null, main: true }, ...(job.parties ?? []).map((p) => ({ client: p.client, role: p.role, main: false }))];
  return people.map((p) => {
    const check = job.pmpjChecks.find((c) => c.clientId === p.client.id) ?? null;
    return { ...p, check, missing: missingPmpj(check, p.client) };
  });
}

/** Klien yang boleh melihat pekerjaan di portal: klien utama + pihak yang diizinkan kantor. */
export async function portalAudience(jobId: string, mainClientId: string): Promise<string[]> {
  const parties = await prisma.jobParty.findMany({ where: { jobId, portalAccess: true }, select: { clientId: true } });
  return [mainClientId, ...parties.map((p) => p.clientId).filter((id) => id !== mainClientId)];
}

/** Notifikasi status pekerjaan untuk semua klien yang boleh melihatnya di portal. */
export async function notifyJobClients(job: { id: string; clientId: string }, message: string) {
  for (const clientId of await portalAudience(job.id, job.clientId)) {
    await createClientNotification({ clientId, type: "status_changed", message, relatedEntityType: "Job", relatedEntityId: job.id });
  }
}

/** Syarat Prisma: pekerjaan yang melibatkan klien ini (sebagai klien utama atau pihak). */
export const involvesClient = (clientId: string) => ({ OR: [{ clientId }, { parties: { some: { clientId } } }] });
