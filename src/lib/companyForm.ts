import type { Company } from "@prisma/client";
import { holdersOf, officersOf } from "@/lib/companies";
import type { CompanyFormValues } from "@/components/companies/CompanyForm";

export function companyToForm(c: Company | null, defaults: Partial<CompanyFormValues> = {}): CompanyFormValues {
  const n = (v: unknown) => (v == null ? "" : String(Number(v)));
  return {
    id: c?.id,
    jenis: c?.jenis ?? defaults.jenis ?? "PT",
    nama: c?.nama ?? defaults.nama ?? "",
    kedudukan: c?.kedudukan ?? defaults.kedudukan ?? "",
    alamat: c?.alamat ?? "",
    npwp: c?.npwp ?? "",
    nib: c?.nib ?? "",
    aktaPendirian: c?.aktaPendirian ?? "",
    aktaPerubahan: c?.aktaPerubahan ?? "",
    modalDasar: n(c?.modalDasar),
    modalDisetor: n(c?.modalDisetor),
    nilaiNominal: n(c?.nilaiNominal),
    pemegangSaham: holdersOf(c?.pemegangSaham).map((h) => ({ nama: h.nama, jumlah: String(h.jumlah) })),
    pengurus: officersOf(c?.pengurus),
    notes: c?.notes ?? "",
    annualReportYear: c?.annualReportYear ? String(c.annualReportYear) : "",
    beneficialOwnerReportedAt: c?.beneficialOwnerReportedAt ? c.beneficialOwnerReportedAt.toISOString().slice(0, 10) : "",
    clientId: c?.clientId ?? defaults.clientId ?? ""
  };
}
