import { addCustomCSS } from '@ui5/webcomponents-base/dist/Theming.js';
import { BREITE } from './geraet';

/**
 * Auswahllisten am Handy (02.01.2027, Torsten: „Darstellung ist nicht sauber, es fehlt die Möglichkeit abzubrechen“). UI5 öffnet
 * ComboBox, MultiComboBox und Eingaben mit Vorschlägen dort als eigenes Vollbild mit Suchfeld oben und OK/Abbrechen unten.
 * Drei Dinge passten nicht, zentral für alle Auswahlfelder des Portals:
 *
 *  1. Das Suchfeld hatte 14 px Schrift. Das iPhone vergrößert die Seite bei Feldern unter 16 px: Titel, linker Rand und Knöpfe
 *     lagen außerhalb des Bilds. Die Regel in styles.css erreicht nur das Feld in der Seite, nicht das im Schatten-DOM.
 *  2. Die Tastatur verdeckte OK/Abbrechen: Sie verkleinert nur den sichtbaren Ausschnitt (visualViewport), nicht das Fenster.
 *     Das Vollbild nimmt jetzt genau den sichtbaren Ausschnitt ein.
 *  3. „Abbrechen“ (und Esc am Rechner) stellt den alten Wert nur im Feld wieder her, ohne es zu melden. Apps, die bei jeder
 *     Eingabe mitschreiben, behielten das Getippte und sicherten es. Jetzt folgt eine Meldung „input“ mit dem alten Wert.
 */
const FELDER = ['ui5-combobox', 'ui5-multi-combobox', 'ui5-input', 'ui5-multi-input'];
/** Felder, in deren Schatten-DOM das Eingabefeld selbst noch einmal ein UI5-Feld ist – auch dort galten 14 px */
const MIT_INNEREM_FELD = ['ui5-date-picker', 'ui5-daterange-picker', 'ui5-datetime-picker', 'ui5-time-picker', 'ui5-step-input', 'ui5-time-selection-inputs'];
/** ab dieser Verkleinerung (px) ist es die Tastatur und nicht nur eine Leiste des Browsers */
const TASTATUR_AB = 120;

export function auswahlHandyInitialisieren() {
  // nur am Handy steckt im ResponsivePopover ein Suchfeld
  for (const feld of FELDER) addCustomCSS(feld, '[ui5-responsive-popover] [ui5-input] { font-size: 1rem; }');
  for (const feld of MIT_INNEREM_FELD) {
    addCustomCSS(feld, `@media (max-width: ${BREITE.klein}px) { [ui5-datetime-input], [ui5-input] { font-size: 1rem; } }`);
  }
  addCustomCSS('ui5-responsive-popover', `
[ui5-dialog][stretch] {
  top: var(--portal-sicht-oben, 0px) !important;
  height: var(--portal-sicht-hoehe, 100%);
  min-height: 0;
}`);
  sichtbarenAusschnittMessen();
  verworfeneEingabenMelden();
}

function sichtbarenAusschnittMessen() {
  const sicht = window.visualViewport;
  if (!sicht) return;
  const stil = document.documentElement.style;
  const messen = () => {
    // beim Vergrößern mit zwei Fingern wird der Ausschnitt auch kleiner – dann nichts anpassen
    const tastatur = Math.abs(sicht.scale - 1) < 0.01 && document.documentElement.clientHeight - sicht.height > TASTATUR_AB;
    if (tastatur) {
      stil.setProperty('--portal-sicht-hoehe', `${Math.round(sicht.height)}px`);
      stil.setProperty('--portal-sicht-oben', `${Math.round(sicht.offsetTop)}px`);
    } else {
      stil.removeProperty('--portal-sicht-hoehe');
      stil.removeProperty('--portal-sicht-oben');
    }
  };
  sicht.addEventListener('resize', messen);
  sicht.addEventListener('scroll', messen);
}

type Ui5Feld = HTMLElement & { value: string; fireDecoratorEvent(name: string, detail?: object): boolean };

function verworfeneEingabenMelden() {
  /** zuletzt gemeldeter getippter Text je Feld; leer, sobald ein Eintrag gewählt oder die Eingabe abgeschlossen ist */
  const getippt = new WeakMap<EventTarget, string>();
  const feldAus = (e: Event) => (e.target instanceof HTMLElement && FELDER.includes(e.target.localName) ? e.target as Ui5Feld : null);
  const abgleichen = (e: Event) => {
    const feld = feldAus(e);
    const text = feld && getippt.get(feld);
    if (!feld || text === undefined) return;
    getippt.delete(feld);
    if (feld.value !== text) feld.fireDecoratorEvent('input', { inputType: '' });
  };
  document.addEventListener('ui5-input', (e) => { const f = feldAus(e); if (f) getippt.set(f, f.value); }, true);
  document.addEventListener('ui5-selection-change', (e) => { const f = feldAus(e); if (f) getippt.delete(f); }, true);
  document.addEventListener('ui5-close', abgleichen, true);
  document.addEventListener('keyup', (e) => { if (e.key === 'Escape') abgleichen(e); }, true);
}
