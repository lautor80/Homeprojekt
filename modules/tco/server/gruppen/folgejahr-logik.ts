/**
 * Altersklassen im Folgejahr – reine Rechenlogik ohne Datenbank.
 *
 * Auswertung analog den Mitgliedergruppen: derselbe Baum, dieselben aktiven Regeln (Alter, Geschlecht, „Kalenderjahr zählt“),
 * aber gerechnet für ein anderes Jahr (Vorgabe: das Folgejahr) – „in welcher Gruppe spielt wer nächstes Jahr?“.
 * Gespeicherte Zuordnungen spielen keine Rolle: Es zählt allein das Regelwerk. Deshalb erscheinen nur Gruppen mit
 * aktiver Regel und die Gruppen darüber.
 *
 * Stichtag ist der 31.12. des Jahres: Das angezeigte Alter ist das Alter, das die Person in dem Jahr erreicht
 * (Jahr − Geburtsjahr); Regeln ohne „Kalenderjahr zählt“ prüfen genau dieses Alter.
 * Wie im Regelwerk gilt die Hierarchie: Wer zu einer Untergruppe passt, steht nicht noch einmal direkt in der Gruppe darüber.
 */
import { passtZurRegel, regelText, type AltersRegel, type RegelGeschlecht } from './alter.js';

/** Nicht zu berücksichtigende (für Meldung irrelevant oder von der Planung ausgenommen): 'OHNE' = ausblenden, 'ALLE' = mit anzeigen, 'NUR' = nur diese */
export type FjIrrelevante = 'OHNE' | 'ALLE' | 'NUR';
/** Gruppen in Baumreihenfolge (Eltern vor Kindern), wie sie gruppenLesen liefert */
export interface FjGruppe { id: number; parent_id: number | null; name: string; pfad: string; ebene: number }
export interface FjRegel extends AltersRegel { gruppe_id: number }
export interface FjPerson {
  adrnr: string; name: string; geburtsdatum: string | null; geschlecht: RegelGeschlecht;
  /** nicht berücksichtigen: „Für Meldung irrelevant“ oder – auch bei Gemeldeten – „von der Planung ausgenommen“ */
  irrelevant: boolean;
  /** hat eine ID-Nr. (ist gemeldet) */
  gemeldet: boolean;
}
export interface FjMitglied { adrnr: string; name: string; geburtsjahr: number; alter: number; irrelevant: boolean; gemeldet: boolean }
export interface FjKnoten extends FjGruppe {
  /** aktive Regeln als Text; null = Gruppe ohne eigene Regel (nur Gliederung) */
  regel: string | null;
  /** Personen, die im Jahr direkt in diese Gruppe fallen (nicht schon über eine Untergruppe) */
  mitglieder: FjMitglied[];
  /** Personen einschließlich aller Untergruppen (jede Person einmal) */
  gesamt: number;
}

export const stichtagFuer = (jahr: number) => `${jahr}-12-31`;

export function folgejahrBaum(gruppen: FjGruppe[], regeln: FjRegel[], personen: FjPerson[], jahr: number, irrelevante: FjIrrelevante = 'ALLE'): FjKnoten[] {
  const stichtag = stichtagFuer(jahr);
  const auswahl = personen.filter((p) => (irrelevante === 'ALLE' ? true : irrelevante === 'NUR' ? p.irrelevant : !p.irrelevant));
  const jeGruppe = new Map<number, FjRegel[]>();
  for (const r of regeln) jeGruppe.set(r.gruppe_id, [...(jeGruppe.get(r.gruppe_id) ?? []), r]);

  // passend je Gruppe mit Regel
  const passend = new Map<number, Set<string>>();
  for (const [gid, eigene] of jeGruppe) {
    passend.set(gid, new Set(auswahl.filter((p) => eigene.some((r) => passtZurRegel(p.geburtsdatum, r, stichtag, p.geschlecht))).map((p) => p.adrnr)));
  }
  // Baumreihenfolge: von hinten nach vorn sammeln die Eltern ihre Untergruppen ein
  const ids = new Set(gruppen.map((g) => g.id));
  const unter = new Map<number, Set<string>>();   // Personen aller Untergruppen
  const mitRegel = new Map<number, boolean>();    // Gruppe oder eine Untergruppe hat eine Regel
  for (let i = gruppen.length - 1; i >= 0; i--) {
    const g = gruppen[i];
    const eigene = passend.get(g.id) ?? new Set<string>();
    const alle = new Set([...eigene, ...(unter.get(g.id) ?? [])]);
    const relevant = jeGruppe.has(g.id) || !!mitRegel.get(g.id);
    if (g.parent_id != null && ids.has(g.parent_id)) {
      const u = unter.get(g.parent_id) ?? new Set<string>();
      for (const a of alle) u.add(a);
      unter.set(g.parent_id, u);
      if (relevant) mitRegel.set(g.parent_id, true);
    }
  }
  const person = new Map(auswahl.map((p) => [p.adrnr, p]));
  const out: FjKnoten[] = [];
  for (const g of gruppen) {
    if (!jeGruppe.has(g.id) && !mitRegel.get(g.id)) continue;
    const u = unter.get(g.id) ?? new Set<string>();
    const eigene = [...(passend.get(g.id) ?? [])];
    const mitglieder = eigene.filter((a) => !u.has(a)).map((a) => {
      const p = person.get(a)!;
      const geburtsjahr = Number(p.geburtsdatum!.slice(0, 4));
      return { adrnr: p.adrnr, name: p.name, geburtsjahr, alter: jahr - geburtsjahr, irrelevant: p.irrelevant, gemeldet: p.gemeldet };
    }).sort((a, b) => a.name.localeCompare(b.name, 'de') || a.adrnr.localeCompare(b.adrnr));
    out.push({
      id: g.id, parent_id: g.parent_id != null && ids.has(g.parent_id) ? g.parent_id : null, name: g.name, pfad: g.pfad, ebene: g.ebene,
      regel: jeGruppe.has(g.id) ? jeGruppe.get(g.id)!.map(regelText).join(' oder ') : null,
      mitglieder, gesamt: new Set([...eigene, ...u]).size,
    });
  }
  return out;
}
