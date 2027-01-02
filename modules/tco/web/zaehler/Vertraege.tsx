import { useMemo } from 'react';
import { Versorgungsvertraege, type VertragApp } from '@core/components/zaehler/Versorgung';
import { TCO } from '../util';

/**
 * Reiter „Verträge“ der Zählerstände (02.01.2027, Torsten: gleiche Funktionen wie in der Vermietung): Versorgungsvertrag je Zähler mit
 * Preisen ab Stichtag, Fristen, Hochrechnung, Tarifvergleich und Dokumenten – gemeinsame Seite (@core/components/zaehler/Versorgung).
 */
export function Vertraege() {
  const app = useMemo<VertragApp>(() => ({
    basis: `${TCO}/versorgung`, recht: 'tco.versorgung:edit', objekt: 'ZAEHLERVERTRAG',
    rahmen: ({ untertitel, aktionen, children }) => <div className="portal-mischkarten">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', margin: '0.75rem 0' }}>
        <span className="portal-muted" style={{ marginRight: 'auto' }}>{untertitel}</span>{aktionen}
      </div>
      {children}
    </div>,
    inaktiv: { kurz: 'inaktiv', viele: 'Inaktive' },
    leer: 'Noch keine Zähler – zuerst im Reiter „Stammdaten“ anlegen.',
    umrechnung: 'in den Stammdaten des Zählers Faktor (Brennwert × Zustandszahl von der Gasrechnung) und Verbrauchseinheit kWh eintragen',
    hinweis: <>
      Je Zähler ein Vertrag. Die Kosten rechnet das Portal aus Verbrauch (Ablesungen) × Arbeitspreis plus Grundpreis, der Bonus wird auf das erste Vertragsjahr verteilt.
      Solange ein Vertrag läuft, rechnen auch Auswertung und Kosten-Prognose mit seinen Preisen statt mit denen der Stammdaten. Gebucht wird dadurch nichts.
      Dokumente (Auftrags-/Vertragsbestätigung, Preisänderung) einfach auf die Seite oder die Karte des Zählers ziehen oder mit Strg+V einfügen:
      Sie gehen nach Paperless, erkannte Angaben werden vorbelegt – passend zum laufenden Vertrag landen sie dort, sonst als neuer Vertrag.
    </>,
  }), []);
  return <Versorgungsvertraege app={app} />;
}
