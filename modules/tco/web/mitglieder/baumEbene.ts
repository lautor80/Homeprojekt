/**
 * Ebenen im Vertragsbaum (VertragsBaum.tsx): unter wem eine Person steht.
 *
 * 1. Abweichender Zahler aus den Stammdaten (`zahlt_ueber`), wenn er zur Familie gehört.
 * 2. Sonst der Zahler an den laufenden Verträgen der Person: Zahlt die Person selbst, steht aber an einem ihrer laufenden
 *    Verträge eine andere Person der Familie als Zahler (z. B. „Mitgliedsbeitrag Familien“ über die Mutter), steht sie unter
 *    dieser Person. Bevorzugt wird der unbefristete Vertrag, dann der mit dem spätesten Beginn – ein auslaufender eigener
 *    Vertrag ändert daran nichts.
 * Ringe (A unter B und B unter A) werden aufgelöst: die vertragsbezogene Ebene entfällt dann.
 */
export interface EbenePerson { adrnr: string; zahlt_ueber?: string }
export interface EbeneVertrag { adrnr: string; zahler_adrnr: string; laeuft: boolean; vertragende: string | null; vertragbegin: string | null }

export interface Ebene {
  /** Adressnummer der Person, unter der diese Person im Baum steht ('' = oberste Ebene) */
  ueber: string;
  /** true = nur über den Zahler an einem Vertrag (die Person zahlt laut Stammdaten selbst) */
  perVertrag: boolean;
}

export function baumEbenen(personen: EbenePerson[], vertraege: EbeneVertrag[]): Map<string, Ebene> {
  const ids = new Set(personen.map((p) => p.adrnr));
  const out = new Map<string, Ebene>();
  for (const p of personen) {
    if (p.zahlt_ueber && p.zahlt_ueber !== p.adrnr && ids.has(p.zahlt_ueber)) { out.set(p.adrnr, { ueber: p.zahlt_ueber, perVertrag: false }); continue; }
    const kandidaten = vertraege
      .filter((v) => v.adrnr === p.adrnr && v.laeuft && v.zahler_adrnr && v.zahler_adrnr !== p.adrnr && ids.has(v.zahler_adrnr))
      .sort((a, b) => Number(!!a.vertragende) - Number(!!b.vertragende) || (b.vertragbegin ?? '').localeCompare(a.vertragbegin ?? ''));
    out.set(p.adrnr, kandidaten.length ? { ueber: kandidaten[0].zahler_adrnr, perVertrag: true } : { ueber: '', perVertrag: false });
  }
  // Ringe auflösen: läuft die Kette von p wieder zu p, entfällt die vertragsbezogene Ebene auf dem Ring
  for (const p of personen) {
    const weg: string[] = [];
    let x = p.adrnr;
    while (x && !weg.includes(x)) { weg.push(x); x = out.get(x)?.ueber ?? ''; }
    if (x !== p.adrnr) continue;
    const vertragsKante = weg.find((a) => out.get(a)?.perVertrag);
    if (vertragsKante) out.set(vertragsKante, { ueber: '', perVertrag: false });
  }
  return out;
}
