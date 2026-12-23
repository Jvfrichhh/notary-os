/** Potongan setelah koma yang merupakan gelar, bukan nama orang: "S.H.", "M.Kn.", "Sarjana Hukum", "Ph.D.". */
const GELAR = /^((prof|dr|drs|dra|ir|h|hj|st|se|sh|mm|mh|mkn|msi|skom|spd|mba|phd|bsc|msc|ba|ma|cpa|ak|apt|ners|amd)\.?$|[a-z]{1,4}\.([a-z]{0,4}\.?)*$|[a-z]{1,3}\.? ?[a-z]{1,4}\.$|(sarjana|magister|doktor|ahli madya|diploma|insinyur|profesor)\b)/i;

/** "BUDI, S.H., M.KN., SITI" -> ["BUDI, S.H., M.KN.", "SITI"]: gelar tetap menempel pada namanya. */
export function splitAppearers(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[,;\n]/).map((p) => p.trim()).filter(Boolean)) {
    if (out.length && GELAR.test(part)) out[out.length - 1] += `, ${part}`;
    else out.push(part);
  }
  return out;
}
