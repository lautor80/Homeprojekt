/**
 * Sammelrechnung: Prüfung der Rechnungsempfänger (Konzept docs/transport/konzept-rechnungen-festschreiben.md, Abschnitt 6).
 *
 * Empfänger eines Auftrags ist der abweichende Rechnungsempfänger, sonst der Kunde (wie kaeufer() in data.ts). Auf der
 * Sammelrechnung steht der Empfänger des ersten Auftrags in Nummernfolge (fakturaAuftraege sortiert nach auftragsnr).
 * Verschiedene Empfänger sind erlaubt (kommt fachlich vor), aber nur nach Bestätigung einer Warnung beim Erstellen.
 *
 * Reine Funktionen ohne Datenbank – getestet in server/test/transport_sammelrechnung_empfaenger.test.ts.
 */

export interface EmpfaengerZeile {
  auftragsnr: string;
  /** coalesce(rechnungsempfaenger, kunde) – null = ohne Kunde */
  adrnr: number | null;
  name: string | null;
  anschrift: string | null;
}

export interface EmpfaengerGruppe {
  adrnr: number | null;
  name: string;
  anschrift: string;
  auftraege: string[];
}

export interface EmpfaengerPruefung {
  /** je Empfänger die Aufträge – der Empfänger auf der Rechnung zuerst */
  empfaenger: EmpfaengerGruppe[];
  /** mehr als ein Empfänger: Warnung zeigen, Erstellen nur mit Bestätigung */
  verschieden: boolean;
  /** Warntext für Rückfrage und Änderungsbeleg ('' bei einem Empfänger) */
  text: string;
}

const nameVon = (z: EmpfaengerZeile) => (z.name ?? '').trim() || (z.adrnr ? `Adresse ${z.adrnr}` : 'ohne Kunde');

export function empfaengerPruefen(zeilen: EmpfaengerZeile[]): EmpfaengerPruefung {
  const sortiert = [...zeilen].sort((a, b) => a.auftragsnr.localeCompare(b.auftragsnr));
  const gruppen = new Map<string, EmpfaengerGruppe>();
  for (const z of sortiert) {
    const key = z.adrnr == null ? 'ohne' : String(z.adrnr);
    const g = gruppen.get(key) ?? { adrnr: z.adrnr, name: nameVon(z), anschrift: (z.anschrift ?? '').trim(), auftraege: [] };
    g.auftraege.push(z.auftragsnr);
    gruppen.set(key, g);
  }
  const empfaenger = [...gruppen.values()];
  const verschieden = empfaenger.length > 1;
  if (!verschieden) return { empfaenger, verschieden, text: '' };
  const [erster, ...andere] = empfaenger;
  const liste = empfaenger.map((g) => `${g.name} (Auftrag ${g.auftraege.join(', ')})`).join(', ');
  const fremd = andere.flatMap((g) => g.auftraege);
  const text = `Die Aufträge haben ${empfaenger.length} verschiedene Rechnungsempfänger: ${liste}. `
    + `Auf der Sammelrechnung steht nur ${erster.name}${erster.anschrift ? `, ${erster.anschrift}` : ''} – `
    + `${fremd.length === 1 ? 'Auftrag' : 'die Aufträge'} ${fremd.join(', ')} ${fremd.length === 1 ? 'wird' : 'werden'} damit an ${erster.name} berechnet.`;
  return { empfaenger, verschieden, text };
}
