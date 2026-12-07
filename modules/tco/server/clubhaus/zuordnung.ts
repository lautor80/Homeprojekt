/**
 * Clubhausabrechnung – Zuordnung der Belegzeilen einer Getränkerechnung zu den Produkten der Preisliste (#521).
 * Ohne Datenbank, damit die Regeln allein testbar sind.
 *
 * Reihenfolge je Zeile:
 *   1. Auswahl im Dialog („abrechnen als …“)
 *   2. gemerkte Zuordnung (tco.ch_zuordnung) – Handzuordnungen gewinnen immer
 *   3. Zeilenart aus dem JSON (Pfand, Pfandrückgabe, Logistik)
 *   4. feste Stichwortliste
 *   5. Vorschlag der KI aus dem JSON – nur ein Vorschlag, wird nicht still übernommen
 *   6. nicht zugeordnet
 */

const runden = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export const REGELN: [string, string | null, string][] = [
  ['PFANDR', null, 'PFANDRÜCKGABE'], ['RÜCKGABE', null, 'PFANDRÜCKGABE'], ['LEERGUT', null, 'PFANDRÜCKGABE'], ['PFAND', null, 'PFAND'],
  ['DIESEL', null, 'DIESELPAUSCHALE'], ['LOGISTIK', null, 'DIESELPAUSCHALE'],
  ['PAULAN', 'RADLER', 'PAULANER WEIZENRADLER'], ['PAULAN', null, 'PAULANER WEIZENBIER'],
  ['FRANZISK', 'DUNKEL', 'FRANZISKANER DUNKEL'], ['FRANZISK', null, 'FRANZISKANER HEFE-TRÜB'], ['ERDINGER', null, 'ERDINGER ALKOHOLFREI'],
  ['BITBURG', 'RADLER', 'BITBURGER RADLER'], ['BITBURG', '0,0', 'BITBURGER 0,0%'], ['BITBURG', null, 'BITBURGER PILS'],
  ['GRAPEFRUIT', null, 'KARLSBERG GRÜNDELS GRAPEFRUIT'], ['FRESH', null, 'KARLSBERG GRÜNDELS FRESH'], ['FEINGOLD', null, 'KARLSBERG FEINGOLD'],
  ['GRÜNDELS', null, 'KARLSBERG GRÜNDELS'], ['KARLSBERG', 'LIGHT', 'KARLSBERG LIGHT'], ['KARLSBERG', null, 'KARLSBERG URPILS'],
  ['UR-PILS', null, 'KARLSBERG URPILS'], ['URPILS', null, 'KARLSBERG URPILS'], ['KB ', null, 'KARLSBERG GRÜNDELS GRAPEFRUIT'],
  ['MALZ', null, 'MALZBIER'], ['ORANGINA', null, 'ORANGINA'], ['COLA', null, 'COLA, LIMO 0,2 L'], ['LIMO', null, 'COLA, LIMO 0,2 L'],
  ['SPRUDEL', '0,7', 'MINERALWASSER 0,7 L'], ['SPRUDEL', null, 'MINERALWASSER 0,25 L'], ['GEROLST', '0,7', 'MINERALWASSER 0,7 L'],
  ['GEROLST', null, 'MINERALWASSER 0,25 L'], ['WASSER', '0,7', 'MINERALWASSER 0,7 L'], ['WASSER', null, 'MINERALWASSER 0,25 L'],
  ['SCHWEPPES', null, 'SCHWEPPES'], ['SÄFTE', '1 L', 'SÄFTE 1 L'], ['SAFT', null, 'SÄFTE 0,2 L'], ['SÄFTE', null, 'SÄFTE 0,2 L'],
  ['WEIN', null, 'WEIN'], ['SPIRITUOSE', null, 'SPIRITUOSEN'],
];

export function produktZuText(zeile: string): string | null {
  const z = zeile.toUpperCase();
  return REGELN.find(([k1, k2]) => z.includes(k1) && (!k2 || z.includes(k2)))?.[2] ?? null;
}

/** Zeilenart aus dem JSON (Schema 2) → Produkt der Preisliste */
const TYP_PRODUKT: Record<string, string> = { pfand: 'PFAND', pfandrueckgabe: 'PFANDRÜCKGABE', logistik: 'DIESELPAUSCHALE' };

export interface Zuordnung { id?: number; muster: string; produkt: string; flaschen: number | null }

/** Vergleichsform: Großbuchstaben, ein Leerzeichen, Dezimalpunkt zwischen Ziffern als Komma („0.5“ = „0,5“) */
export function norm(t: string): string {
  return String(t ?? '').toUpperCase().replace(/(\d)\.(\d)/g, '$1,$2').replace(/\s+/g, ' ').trim();
}

/** Ein Muster passt, wenn jedes seiner Wörter im Belegtext vorkommt („HELLES 0,5“ passt auf „KB Helles 20x0,5 l“). */
export function musterPasst(muster: string, text: string): boolean {
  const m = norm(muster), t = norm(text);
  return !!m && m.split(' ').every((w) => t.includes(w));
}

/** Passende gemerkte Zuordnung – bei mehreren die genaueste (längstes Muster). */
export function zuordnungFinden(zs: Zuordnung[], text: string): Zuordnung | null {
  let best: Zuordnung | null = null;
  for (const z of zs) if (musterPasst(z.muster, text) && (!best || norm(z.muster).length > norm(best.muster).length)) best = z;
  return best;
}

/** „20x0,5“, „24 x 0,33 l“ → Flaschen je Kiste */
export function flaschenAusGebinde(gebinde: string | null | undefined): number | null {
  const m = /(\d{1,3})\s*[xX×]\s*\d/.exec(String(gebinde ?? ''));
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

export type ZeilenArt = 'hand' | 'gemerkt' | 'typ' | 'regel' | 'ki' | 'offen';
export interface BelegZeile { text: string; menge: number; preis: number; gesamt?: number | null; typ?: string | null; gebinde?: string | null; produkt?: string | null; produkt_grund?: string | null }
export interface ZeileErgebnis {
  text: string; menge: number; preis: number;
  /** Produkt der Preisliste, als das die Zeile abgerechnet wird; bei art „ki“ nur der Vorschlag */
  produkt: string | null;
  art: ZeilenArt;
  /** Anzahl und EK-Preis, mit denen die Zeile in die Rechnung eingeht (nach Gebinde-Umrechnung) */
  anzahl: number; ekpreis: number;
  hinweis: string;
  /** true = in die Positionen übernommen */
  uebernommen: boolean;
}
export interface ZuordnungKontext {
  zuordnungen?: Zuordnung[];
  /** Produkt (Großbuchstaben) → Flaschen je Kiste laut Preisliste; zugleich die Liste der gültigen Produkte */
  flaschen?: Map<string, number>;
  /** Auswahl im Dialog: Belegtext → Produkt */
  wahl?: { text: string; produkt: string }[];
}

export function zeileZuordnen(z: BelegZeile, k: ZuordnungKontext = {}): ZeileErgebnis {
  const text = String(z.text ?? '').trim();
  const menge = Number(z.menge ?? 0);
  let preis = Number(z.preis ?? 0);
  const hinweise: string[] = [];
  const gesamt = z.gesamt === null || z.gesamt === undefined ? null : Number(z.gesamt);
  // Preis aus der Zeilensumme korrigieren, wenn Menge × Preis nicht passt (OCR-/Lesefehler)
  if (gesamt && menge > 0 && Math.abs(menge * preis - gesamt) > 0.02) {
    const c = runden(gesamt / menge);
    if (c !== 0 && Math.abs(c) < 1000) { preis = c; hinweise.push('Preis aus dem Gesamtbetrag korrigiert'); }
  }
  const kennt = (p: string | null | undefined): p is string => !!p && (!k.flaschen || k.flaschen.has(p.toUpperCase()));
  const n = norm(text);
  const hand = (k.wahl ?? []).find((w) => norm(w.text) === n && w.produkt);
  const gem = zuordnungFinden(k.zuordnungen ?? [], text);
  const typ = TYP_PRODUKT[String(z.typ ?? '').toLowerCase()];
  const regel = produktZuText(text);
  const ki = z.produkt ? String(z.produkt).trim().toUpperCase() : '';

  let produkt: string | null = null, art: ZeilenArt = 'offen', flaschenBeleg: number | null = null;
  if (hand) { produkt = hand.produkt.toUpperCase(); art = 'hand'; }
  else if (gem && kennt(gem.produkt)) { produkt = gem.produkt.toUpperCase(); art = 'gemerkt'; flaschenBeleg = gem.flaschen ? Number(gem.flaschen) : null; }
  else if (kennt(typ)) { produkt = typ; art = 'typ'; }
  else if (regel) { produkt = regel; art = 'regel'; }
  else if (kennt(ki)) { produkt = ki; art = 'ki'; }

  if (gem && !kennt(gem.produkt)) hinweise.push(`gemerkte Zuordnung auf ${gem.produkt} – Produkt fehlt in der Preisliste`);
  if (art === 'ki' && z.produkt_grund) hinweise.push(`Vorschlag: ${String(z.produkt_grund).trim()}`);

  let anzahl = menge, ekpreis = preis;
  let uebernommen = art !== 'ki' && art !== 'offen';
  if (uebernommen && produkt && k.flaschen && !k.flaschen.has(produkt)) { hinweise.push(`${produkt} nicht in der Produktliste`); uebernommen = false; }
  if (uebernommen && !(menge > 0)) { hinweise.push('keine Menge erkannt'); uebernommen = false; }

  // Gebinde: weicht die Kiste des Belegs von der Kiste des Abrechnungsprodukts ab, wird auf dessen Kisten umgerechnet
  const proKiste = produkt ? k.flaschen?.get(produkt) ?? 0 : 0;
  if (uebernommen && proKiste > 1) {
    const ausJson = flaschenAusGebinde(z.gebinde) ?? flaschenAusGebinde(text);
    if (flaschenBeleg && flaschenBeleg !== proKiste) {
      const neu = (menge * flaschenBeleg) / proKiste;
      if (Number.isInteger(neu) && neu > 0) {
        anzahl = neu; ekpreis = runden((menge * preis) / neu);
        hinweise.push(`Gebinde umgerechnet: ${menge} × ${flaschenBeleg} Flaschen = ${neu} Kiste(n) zu ${proKiste}`);
      } else {
        hinweise.push(`Gebinde weicht ab (${flaschenBeleg} statt ${proKiste} Flaschen je Kiste) – Anzahl bitte prüfen`);
      }
    } else if (!flaschenBeleg && ausJson && ausJson !== proKiste) {
      hinweise.push(`Gebinde laut Beleg ${ausJson} Flaschen, ${produkt} rechnet mit ${proKiste} je Kiste – Anzahl bitte prüfen`);
    }
  }
  return { text, menge, preis, produkt, art, anzahl, ekpreis, hinweis: hinweise.join('; '), uebernommen };
}

/** Auftragsnummer aus dem JSON eines Belegs – als Text oder Zahl, auch aus nicht ganz sauberem JSON */
export function auftragsnummerLesen(json: string | null | undefined): string {
  if (!json) return '';
  try {
    const a = (JSON.parse(json) as { auftragsnummer?: unknown }).auftragsnummer;
    if (a !== null && a !== undefined) return String(a).trim();
  } catch { /* unten per Muster */ }
  return /"auftragsnummer"\s*:\s*"?([^",}\s]*)"?/.exec(json)?.[1]?.trim() ?? '';
}

export const ART_TEXT: Record<ZeilenArt, string> = {
  hand: 'von Hand', gemerkt: 'gemerkte Zuordnung', typ: 'Zeilenart', regel: 'Stichwort', ki: 'Vorschlag', offen: 'nicht zugeordnet',
};

/**
 * Belegzeilen, die als ein **anderes** Produkt abgerechnet werden, als ihr Text nennt (#521): gemerkte Zuordnung, Auswahl im
 * Dialog oder bestätigter KI-Vorschlag, bei denen die feste Stichwortliste zu einem anderen (oder keinem) Produkt käme –
 * z. B. „KB Helles 0,5 l“ → FRANZISKANER HEFE-TRÜB. Für die Clubhausabrechnung (PDF), damit nachvollziehbar bleibt, was gekauft wurde.
 */
export function abweichendAbgerechnet(zeilen: ZeileErgebnis[]): { text: string; produkt: string; anzahl: number }[] {
  return zeilen
    .filter((x) => x.uebernommen && !!x.produkt && (x.art === 'gemerkt' || x.art === 'hand' || x.art === 'ki') && produktZuText(x.text) !== x.produkt)
    .map((x) => ({ text: x.text.trim(), produkt: x.produkt!, anzahl: x.anzahl }));
}
