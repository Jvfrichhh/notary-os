/** Kirim pesan singkat ke <Toaster/> (dipasang di layout kantor) dari komponen klien mana pun. */
export const TOAST_EVENT = "nexora:toast";
export function toast(message: string, kind: "ok" | "error" = "ok") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { message, kind } }));
}
