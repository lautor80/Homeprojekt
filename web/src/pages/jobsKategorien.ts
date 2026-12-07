/**
 * Gliederung der Jobs-Seite (Administration → System → Jobs): Der Bereich eines Jobs lautet „Kategorie → Unterbereich“
 * (z. B. „Finanzen → Mahnwesen“). Die Seite zeigt je Kategorie eine Tabelle; der Unterbereich steht als eigene Spalte.
 * Rein (ohne React), damit server/test/jobs_kategorien.test.ts sie prüfen kann.
 */
export interface MitBereich { bereich: string; text: string }

/** „Finanzen → Mahnwesen“ → { kategorie: „Finanzen“, unterbereich: „Mahnwesen“ }; ohne Pfeil ist der Unterbereich leer */
export function bereichTeile(bereich: string): { kategorie: string; unterbereich: string } {
  const i = bereich.indexOf('→');
  if (i < 0) return { kategorie: bereich.trim(), unterbereich: '' };
  return { kategorie: bereich.slice(0, i).trim(), unterbereich: bereich.slice(i + 1).trim() };
}

/** Jobs je Kategorie, Kategorien alphabetisch, darin nach Unterbereich und Name sortiert */
export function nachKategorie<T extends MitBereich>(jobs: T[]): [string, T[]][] {
  const de = (a: string, b: string) => a.localeCompare(b, 'de');
  const liste = jobs.map((j) => ({ j, ...bereichTeile(j.bereich) }))
    .sort((a, b) => de(a.kategorie, b.kategorie) || de(a.unterbereich, b.unterbereich) || de(a.j.text, b.j.text));
  const m = new Map<string, T[]>();
  for (const x of liste) m.set(x.kategorie, [...(m.get(x.kategorie) ?? []), x.j]);
  return [...m];
}
