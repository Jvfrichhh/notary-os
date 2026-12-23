"use client";

import { usePhrase } from "@/components/i18n/LocaleProvider";
import { ISSUE_BASIS } from "@/lib/archiveBasis";

const cls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

/** Isian penyerahan salinan/grosse/kutipan. */
export function IssueFields({ recipient = "", issuedAt = "", basis = "" }: { recipient?: string; issuedAt?: string; basis?: string }) {
  const tp = usePhrase();
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label>
        <span className="mb-1 block text-sm font-medium text-foreground">{tp("Diberikan kepada")}</span>
        <input name="recipient" maxLength={200} defaultValue={recipient} placeholder={tp("mis. Tuan Budi (Pihak Pertama)")} className={cls} />
      </label>
      <label>
        <span className="mb-1 block text-sm font-medium text-foreground">{tp("Tanggal diberikan")}</span>
        <input type="date" name="issuedAt" defaultValue={issuedAt} className={cls} />
      </label>
      <label className="sm:col-span-2">
        <span className="mb-1 block text-sm font-medium text-foreground">{tp("Dasar pemberian")}</span>
        <select name="basis" defaultValue={basis} className={cls}>
          <option value="">{tp("— Pilih —")}</option>
          {ISSUE_BASIS.map((b) => (
            <option key={b} value={b}>
              {tp(b)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
