/**
 * Datenauskunft: Aufbereitung der Werte für Ansicht, PDF und CSV – ohne Abhängigkeiten, auch von der Oberfläche genutzt
 * (Test server/test/tco_datenauskunft_regeln.test.ts).
 *
 * Darstellung eines Feldes:
 *  text      unverändert als Text            datum     JJJJ-MM-TT                zeitpunkt  JJJJ-MM-TT HH:MM (Europe/Berlin)
 *  betrag    Zahl mit zwei Nachkommastellen  zahl      Zahl                      janein     Ja/Nein
 *  minuten   Minuten ab Mitternacht → HH:MM
 *  iban, bic, inhaber  Bankdaten – ohne `tco.bankdaten:display` maskiert (README „Sensible Daten“)
 */
export type FeldArt = 'text' | 'datum' | 'zeitpunkt' | 'betrag' | 'zahl' | 'janein' | 'minuten' | 'iban' | 'bic' | 'inhaber';

export type Wert = string | number | boolean | null;

const zwei = (n: number) => String(n).padStart(2, '0');

/** JJJJ-MM-TT → TT.MM.JJJJ */
export const datText = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso ?? '');

/** deutsche Zahl mit festen bzw. höchstens zwei Nachkommastellen – ohne Intl, damit Server und Browser dasselbe zeigen */
function zahlText(n: number, fest: boolean): string {
  const s = fest ? n.toFixed(2) : String(Math.round(n * 100) / 100);
  const [ganz, nach] = s.split('.');
  const gruppiert = fest ? ganz.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ganz;
  return nach ? `${gruppiert},${nach}` : gruppiert;
}

/** Wert für Ansicht, PDF und CSV */
export function anzeige(wert: Wert | undefined, art: FeldArt = 'text'): string {
  if (wert === null || wert === undefined || wert === '') return '';
  if (art === 'janein' || typeof wert === 'boolean') return wert === true || wert === 'true' ? 'Ja' : 'Nein';
  if (art === 'datum') return datText(String(wert));
  if (art === 'zeitpunkt') { const s = String(wert); return `${datText(s.slice(0, 10))}${s.length > 10 ? ` ${s.slice(11, 16)}` : ''}`; }
  if (art === 'betrag') { const n = Number(wert); return Number.isFinite(n) ? `${zahlText(n, true)} €` : String(wert); }
  if (art === 'minuten') { const n = Number(wert); return Number.isFinite(n) ? `${zwei(Math.floor(n / 60))}:${zwei(n % 60)}` : String(wert); }
  if (art === 'zahl') return typeof wert === 'number' && Number.isFinite(wert) ? zahlText(wert, false) : String(wert);
  return String(wert);
}
