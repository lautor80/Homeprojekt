/**
 * Vorname aus einem Anzeigenamen (#646) – für die Begrüßung, wenn kein Modul einen Vornamen kennt.
 * „Laub, Torsten“ → „Torsten“ (Nachname, Vorname), „Torsten Laub“ → „Torsten“, „Dr. Mia Matchball“ → „Mia“,
 * „Mia Matchball (Jugend)“ → „Mia“. Ohne verwertbaren Teil bleibt der ganze Name.
 */
const TITEL = /^(dr|prof|dipl|ing|mag|herr|frau|hr|fr)\.?$/i;
export function vornameAusAnzeigename(name: string): string {
  const ohneKlammer = name.replace(/\([^)]*\)/g, ' ').trim();
  const komma = ohneKlammer.indexOf(',');
  // „Nachname, Vorname“: der Teil nach dem Komma
  const teil = komma >= 0 && ohneKlammer.slice(komma + 1).trim() ? ohneKlammer.slice(komma + 1) : ohneKlammer.replace(/,/g, ' ');
  const woerter = teil.split(/\s+/).filter(Boolean).filter((w) => !TITEL.test(w));
  return woerter[0] || name.trim() || name;
}
