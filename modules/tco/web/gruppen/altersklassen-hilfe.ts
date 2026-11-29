/**
 * Altersklassen Folgejahr – Texte und Rollposition ohne React (auch im Test genutzt).
 */
export interface AkPerson { name: string; irrelevant: boolean; gemeldet: boolean }

/** Kurzinfo am Ankreuzfeld einer Person: was der Haken bewirkt – ohne Vorwissen verständlich */
export function hakenHinweis(m: AkPerson, jahr: number): string {
  if (m.irrelevant) return `${m.name} ist für ${jahr} ausgenommen und wird nicht mitgezählt. Haken entfernen = wieder einplanen. Wird sofort gespeichert.`;
  const wirkung = m.gemeldet
    ? 'Gilt nur für diese Auswertung – die Meldung in nuLiga bleibt bestehen.'
    : 'Setzt zugleich das Kennzeichen „Für Meldung irrelevant“ (Sport → Spielerdaten).';
  return `Anhaken = ${m.name} für ${jahr} nicht einplanen (wird nicht mehr mitgezählt). ${wirkung} Wird sofort gespeichert.`;
}

/** Meldung nach dem Speichern: sagt auch, wohin die Zeile verschwunden ist */
export function gespeichertText(serverText: string, ausgenommen: boolean, anzeige: 'OHNE' | 'ALLE' | 'NUR'): string {
  if (ausgenommen && anzeige === 'OHNE') return `${serverText} Die Zeile ist jetzt ausgeblendet – über „Auswahl ändern“ wieder sichtbar.`;
  if (!ausgenommen && anzeige === 'NUR') return `${serverText} Die Zeile steht nicht mehr unter „nur ausgenommene“.`;
  return serverText;
}

/**
 * Merkt sich die Rollposition eines Bereichs und liefert eine Funktion, die sie nach dem Neuzeichnen wieder einstellt.
 * Die Tabelle springt beim Nachladen der Daten sonst an den Anfang; deshalb wird die Position über einige Bilder gehalten.
 */
export function positionHalten(
  finde: () => { scrollTop: number } | null | undefined,
  naechstesBild: (f: () => void) => void,
  bilder = 4,
): () => void {
  const pos = finde()?.scrollTop;
  return () => {
    if (pos == null) return;
    let rest = bilder;
    const setzen = () => {
      const e = finde();
      if (e && e.scrollTop !== pos) e.scrollTop = pos;
      if (rest-- > 0) naechstesBild(setzen);
    };
    setzen();
  };
}
