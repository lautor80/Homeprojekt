/**
 * Werteliste „Rolle in der Gruppe“ (Mitgliedergruppen): statt Freitext nur vorgegebene Werte (tco.gruppen_rollen),
 * gepflegt unter Mitgliedergruppen → „Rollen pflegen“. Die Rolle steuert Rechte (Mannschaftsführer → Spielberichte der
 * Mannschaft) und Vorstandslisten – ein Tippfehler würde dort still etwas verfälschen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';

const vergleich = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Rollen einer Person in einer Gruppe – mehrere stehen durch Komma getrennt in einem Feld */
export const rollenTeile = (rolle: string | null | undefined): string[] => (rolle ?? '').split(',').map((x) => x.trim()).filter(Boolean);

export async function rollenwerteLesen(db: Db): Promise<string[]> {
  return (await db`select name from tco.gruppen_rollen order by position, lower(name)`).map((r) => r.name as string);
}

/** Rolle auf den Wert der Liste bringen (gleiche Schreibweise); leer → null; unbekannt → Fehler */
export async function rolleNormieren(db: Db, rolle: string | null | undefined): Promise<string | null> {
  const r = (rolle ?? '').replace(/\s+/g, ' ').trim();
  if (!r) return null;
  const werte = await rollenwerteLesen(db);
  // mehrere Rollen bzw. Ämter einer Person: „VizepräsidentIn, SportwartIn“ (25.12.2026) – die erste ist die Hauptrolle
  const teile = rollenTeile(r);
  if (teile.length > 1) {
    const l: string[] = [];
    for (const t of teile) { const w = (await rolleNormieren(db, t))!; if (!l.includes(w)) l.push(w); }
    return l.join(', ');
  }
  const treffer = werte.find((w) => vergleich(w) === vergleich(teile[0] ?? r));
  if (!treffer) throw new BusinessError(`Die Rolle „${r}“ ist nicht vorgesehen. Bitte einen Wert aus der Liste wählen (Mitgliedergruppen → „Rollen pflegen“).`);
  return treffer;
}

/** Liste speichern: Reihenfolge = Position; entfernte Werte nur, wenn sie niemand mehr hat */
export async function rollenwerteSpeichern(tx: Db, werte: string[]): Promise<string> {
  const neu: string[] = [];
  for (const w of werte.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (w.includes(',')) throw new BusinessError(`„${w}“ darf kein Komma enthalten – es trennt mehrere Rollen einer Person.`);
    if (w.length > 60) throw new BusinessError(`„${w.slice(0, 30)}…“ ist zu lang (höchstens 60 Zeichen).`);
    if (neu.some((x) => vergleich(x) === vergleich(w))) throw new BusinessError(`„${w}“ steht doppelt in der Liste.`);
    neu.push(w);
  }
  if (!neu.length) throw new BusinessError('Die Liste braucht mindestens einen Wert.');
  const alt = await rollenwerteLesen(tx);
  const weg = alt.filter((a) => !neu.some((n) => vergleich(n) === vergleich(a)));
  if (weg.length) {
    const benutzt = await tx`select x.rolle, count(*)::int as n from tco.kal_gruppe_mitglieder g cross join lateral (select trim(t) as rolle from unnest(string_to_array(g.rolle, ',')) t) x
                                where x.rolle = any(${weg}) group by x.rolle order by x.rolle`;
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
      await tx`update tco.kal_gruppe_mitglieder g set rolle = (select string_agg(case when trim(t) = ${a} then ${n} else trim(t) end, ', ' order by o) from unnest(string_to_array(g.rolle, ',')) with ordinality u(t, o))
                where ${a} = any(select trim(t) from unnest(string_to_array(g.rolle, ',')) t)`;
    }
  }
  for (const [i, n] of neu.entries()) {
    await tx`insert into tco.gruppen_rollen (name, position) values (${n}, ${(i + 1) * 10})
             on conflict (name) do update set position = excluded.position`;
  }
  return `${neu.length} Rollen gespeichert${weg.length ? `, ${weg.length} entfernt` : ''}.`;
}
