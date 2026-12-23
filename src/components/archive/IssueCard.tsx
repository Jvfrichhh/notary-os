import { Card } from "@/components/ui/Card";
import { Facts } from "@/components/ui/Facts";
import { Popup } from "@/components/popup/Popup";
import { PopupForm } from "@/components/popup/PopupForm";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { IssueFields } from "@/components/archive/IssueFields";
import { updateDerivativeIssue } from "@/app/(dashboard)/archive/actions";
import { formatDate, toDateInput } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

/** Kepada siapa, kapan, dan atas dasar apa salinan/grosse/kutipan diberikan (UUJN Pasal 54-55). */
export async function IssueCard({ kind, id, recipient, issuedAt, basis, canEdit }: { kind: "salinan" | "grosse" | "kutipan"; id: string; recipient: string | null; issuedAt: Date | null; basis: string | null; canEdit: boolean }) {
  const { tp } = await getT();
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-foreground">{tp("Penyerahan")}</h2>
        {canEdit && (
          <Popup trigger={tp("Ubah")} title={tp("Data penyerahan")} description={tp("Hanya boleh diberikan kepada pihak dalam akta, ahli waris, atau penerima hak.")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
            <PopupForm action={updateDerivativeIssue.bind(null, kind, id)} className="space-y-4">
              <IssueFields recipient={recipient ?? ""} issuedAt={toDateInput(issuedAt)} basis={basis ?? ""} />
              <PopupSubmit>{tp("Simpan")}</PopupSubmit>
            </PopupForm>
          </Popup>
        )}
      </div>
      <Facts
        items={[
          { label: tp("Diberikan kepada"), value: recipient },
          { label: tp("Tanggal diberikan"), value: issuedAt && formatDate(issuedAt) },
          { label: tp("Dasar pemberian"), value: basis && tp(basis), wide: true }
        ]}
      />
    </Card>
  );
}
