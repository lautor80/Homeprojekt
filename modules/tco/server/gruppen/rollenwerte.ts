/**
 * Werteliste „Rolle in der Gruppe“ (Mitgliedergruppen): statt Freitext nur vorgegebene Werte (tco.gruppen_rollen),
 * gepflegt unter Mitgliedergruppen → „Rollen pflegen“. Die Rolle steuert Rechte (Mannschaftsführer → Spielberichte der
 * Mannschaft) und Vorstandslisten – ein Tippfehler würde dort still etwas verfälschen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';

const vergleich = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

export async function rollenwerteLesen(db: Db): Promise<string[]> {
  return (await db`select name from tco.gruppen_rollen order by position, lower(name)`).map((r) => r.name as string);
}

/** Rolle auf den Wert der Liste bringen (gleiche Schreibweise); leer → null; unbekannt → Fehler */
export async function rolleNormieren(db: Db, rolle: string | null | undefined): Promise<string | null> {
  const r = (rolle ?? '').replace(/\s+/g, ' ').trim();
  if (!r) return null;
  const werte = await rollenwerteLesen(db);
  const treffer = werte.find((w) => vergleich(w) === vergleich(r));
  if (!treffer) throw new BusinessError(`Die Rolle „${r}“ ist nicht vorgesehen. Bitte einen Wert aus der Liste wählen (Mitgliedergruppen → „Rollen pflegen“).`);
  return treffer;
}

/** Liste speichern: Reihenfolge = Position; entfernte Werte nur, wenn sie niemand mehr hat */
export async function rollenwerteSpeichern(tx: Db, werte: string[]): Promise<string> {
  const neu: string[] = [];
  for (const w of werte.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (w.length > 60) throw new BusinessError(`„${w.slice(0, 30)}…“ ist zu lang (höchstens 60 Zeichen).`);
    if (neu.some((x) => vergleich(x) === vergleich(w))) throw new BusinessError(`„${w}“ steht doppelt in der Liste.`);
    neu.push(w);
  }
  if (!neu.length) throw new BusinessError('Die Liste braucht mindestens einen Wert.');
  const alt = await rollenwerteLesen(tx);
  const weg = alt.filter((a) => !neu.some((n) => vergleich(n) === vergleich(a)));
  if (weg.length) {
    const benutzt = await tx`select rolle, count(*)::int as n from tco.kal_gruppe_mitglieder where rolle = any(${weg}) group by rolle order by rolle`;
    if (benutzt.length) {
      throw new BusinessError(`Noch in Verwendung – erst bei den Mitgliedern ändern: ${benutzt.map((b) => `„${b.rolle}“ (${b.n}×)`).join(', ')}.`);
    }
    await tx`delete from tco.gruppen_rollen where name = any(${weg})`;
  }
  // Schreibweise geändert (z. B. nur Groß/Klein): Zuordnungen mitziehen
  for (const n of neu) {
    const a = alt.find((x) => vergleich(x) === vergleich(n));
    if (a && a !== n) {
      // umbenennen statt löschen: die Portalrollen des Amts (tco.vorstand_rollen) ziehen mit
      await tx`update tco.gruppen_rollen set name = ${n} where name = ${a}`;
      await tx`update tco.kal_gruppe_mitglieder set rolle = ${n} where rolle = ${a}`;
    }
  }
  for (const [i, n] of neu.entries()) {
    await tx`insert into tco.gruppen_rollen (name, position) values (${n}, ${(i + 1) * 10})
             on conflict (name) do update set position = excluded.position`;
  }
  return `${neu.length} Rollen gespeichert${weg.length ? `, ${weg.length} entfernt` : ''}.`;
}
