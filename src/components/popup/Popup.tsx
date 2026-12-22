"use client";

import { useState } from "react";
import { DialogShell } from "@/components/popup/DialogShell";

/** Tombol yang membuka form (isi `children`) sebagai pop up. Form dipasang baru setiap kali dibuka. */
export function Popup({
  trigger,
  title,
  description,
  className = "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90",
  wide,
  children
}: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  className?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={className}>
        {trigger}
      </button>
      {open && (
        <DialogShell label={title} title={title} description={description} wide={wide} onClosed={() => setOpen(false)}>
          {children}
        </DialogShell>
      )}
    </>
  );
}
