/**
 * Dichte der Oberfläche (Fiori „Content Density“): Mit Maus oder Touchpad als Hauptzeiger gilt die kompakte Dichte –
 * Felder, Knöpfe, Menüs und Tabellenzeilen werden niedriger, auf großen Bildschirmen passt mehr hin. Auf Handy und
 * Tablet (Finger) bleibt die große Touch-Dichte. Wechselt das Gerät den Hauptzeiger (Tablet an Tastatur mit Touchpad),
 * zieht die Dichte mit.
 *
 * Technisch: Attribut `data-ui5-compact-size` am <body> – daran hängen die UI5 Web Components und die Tabellen
 * (AnalyticalTable: Zeilenhöhe 32 statt 44 px). Muss vor dem ersten Zeichnen gesetzt sein, sonst messen Tabellen falsch.
 */
const MAUS = '(pointer: fine) and (hover: hover)';

export function istKompakt(): boolean {
  return window.matchMedia?.(MAUS).matches ?? false;
}

function setzen(kompakt: boolean): void {
  document.body.toggleAttribute('data-ui5-compact-size', kompakt);
  document.documentElement.dataset.portalDichte = kompakt ? 'kompakt' : 'touch';
}

/** beim Start aufrufen (vor dem ersten Zeichnen) */
export function dichteInitialisieren(): void {
  setzen(istKompakt());
  window.matchMedia?.(MAUS).addEventListener?.('change', (e) => setzen(e.matches));
}
