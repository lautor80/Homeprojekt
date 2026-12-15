import type { Stimme } from './signatur-regeln.js';

/**
 * Abstimmung über einen Beschluss per QR-Code – Regeln ohne Datenbank (Test: server/test/tco_vorstand_beschluss_qr_regeln.test.ts).
 */

/** Adresse im QR-Code: die Seite für das eigene Handy; die Person kommt aus der Anmeldung, der Code bestimmt die Abstimmung */
export const beschlussLink = (portal: string, code: string) => `${portal.replace(/\/+$/, '')}/tco/beschluss?c=${encodeURIComponent(code)}`;

/** Abgestimmt wird, während die Sitzung läuft oder das Protokoll im Entwurf ist (wie bei den digitalen Stimmen) */
export const abstimmenMoeglich = (status: string) => status === 'LAEUFT' || status === 'ENTWURF';

/** Kommentar: getrimmt, leer = keiner, höchstens 500 Zeichen */
export function kommentarNormal(k: string | null | undefined): string | null {
  const t = (k ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 500) : null;
}

export interface QrStimme { adrnr: string; name: string; stimme: Stimme; kommentar: string | null; weg: 'QR' | 'HAND'; zeit: string }

/** Zahlen der Abstimmung und wer von den Stimmberechtigten noch fehlt */
export function standAus(stimmen: QrStimme[], berechtigte: { adrnr: string; name: string }[]) {
  const n = (s: Stimme) => stimmen.filter((x) => x.stimme === s).length;
  const ja = n('JA'), nein = n('NEIN'), enthaltung = n('ENTHALTUNG');
  const abgegeben = new Set(stimmen.map((s) => s.adrnr));
  const offen = berechtigte.filter((b) => !abgegeben.has(b.adrnr));
  return {
    ja, nein, enthaltung, abgegeben: stimmen.length,
    // Stimmberechtigt: alle Anwesenden; wer abgestimmt hat, ohne (noch) auf der Liste zu stehen, zählt mit
    berechtigt: berechtigte.length + stimmen.filter((s) => !berechtigte.some((b) => b.adrnr === s.adrnr)).length,
    offen,
    /** Stand jetzt nach einfacher Mehrheit (mehr Ja als Nein, Enthaltungen zählen nicht) – null ohne Ja- und Nein-Stimmen */
    tendenz: ja + nein === 0 ? null : ja > nein ? 'ANGENOMMEN' as const : 'ABGELEHNT' as const,
  };
}
