import { toast } from './toast';

/**
 * Fehler beim Laden von Zusatzdaten sichtbar machen statt verschlucken (Prüfung 08.12.2026).
 *
 * Vorher stand an vielen Stellen `.catch(() => undefined)`: Schlug ein Abruf fehl (Netz, Rechte, Serverfehler), blieben
 * Auswahllisten oder Vorbelegungen ohne jede Meldung leer – z. B. die Beitragsarten der Mitgliedsanträge. Jetzt:
 *
 *   api.get(…).then(setArten).catch(fehlerMelden('Beitragsarten'));
 *
 * Die Meldung erscheint unten im Bild („Beitragsarten konnten nicht geladen werden: …“). Die Hauptdaten einer Seite
 * zeigen ihren Fehler weiter in der Seite (useLoad bzw. MessageStrip). Bewusst still bleiben nur Vorgänge, deren
 * Fehlschlag niemanden betrifft: Kopieren in die Zwischenablage, Teilen, Abmelden, Nutzungsstatistik, Sperren freigeben.
 */
export function fehlerMelden(was: string): (e: unknown) => void {
  return (e: unknown) => {
    const text = e instanceof Error ? e.message : String(e ?? '');
    console.warn(`${was}:`, e);
    toast(`${was} konnten nicht geladen werden${text ? `: ${text}` : '.'}`, 7000);
  };
}
