/**
 * Modul der Seite unter `pfad` (erster Pfadteil = Modul-Id, z. B. /miete/versorgung → „miete“); null = allgemeine Seite
 * (Startseite, Administration). Damit arbeiten modulübergreifende Bausteine im Kontext der App (20.12.2026, Torsten:
 * „Suche nach Paperless muss im Kontext stehen“) – in der Vermietung das Paperless der Vermietung, nicht das des TCO.
 */
export function modulAusPfad(pfad: string, ids: string[]): string | null {
  const erster = pfad.split('/').filter(Boolean)[0] ?? '';
  return ids.includes(erster) ? erster : null;
}

/** Baustein eines Moduls gehört auf diese Seite: eigene Seiten und allgemeine Seiten, nicht die eines anderen Moduls */
export function bausteinImKontext(modulId: string, pfad: string, ids: string[]): boolean {
  const m = modulAusPfad(pfad, ids);
  return m === null || m === modulId;
}
