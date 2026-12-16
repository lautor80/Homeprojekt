import { api } from '@core/api';
import type { KachelInhalt, StartKachel } from '@core/platform';
import { kachelInhalt, type KachelPrognose } from '@core/pages/einstellungen/claudeZeitraum';

/**
 * Kachel „Claude-Verbrauch“ auf der Startseite (hinter „Einstellungen“): genutztes Guthaben in Euro mit Balken und die
 * Reichweite bis zum errechneten Termin (nächste automatische Aufladung bzw. Guthaben leer). Ein Klick öffnet das Kapitel
 * Einstellungen → TC Oberthal → Claude-Verbrauch. Daten wie im Kapitel (/api/kiverbrauch/tco), umgerechnet mit dem festen
 * Kurs aus dem Kapitel (Anthropic rechnet in Dollar ab).
 */
interface Antwort {
  eurKurs: number;
  guthaben: { verbraucht: number; startBetrag: number; aufgeladen: number } | null;
  prognose: KachelPrognose | null;
}

async function claudeInhalt(): Promise<KachelInhalt> {
  const d = await api.get<Antwort>('/api/kiverbrauch/tco');
  const k = kachelInhalt(d.guthaben, d.prognose, d.eurKurs);
  if (!k) return { kpi: { value: '–', label: 'kein Startguthaben' } };
  return {
    kpi: { value: k.genutzt, label: `genutzt von ${k.vonGesamt}`, state: 'Critical' },
    anteil: k.anteil,
    zeile: k.reichtBis ? `reicht bis ${k.reichtBis}${k.unsicher ? ' (unsicher)' : ''}` : d.prognose ? 'reicht länger als 5 Jahre' : undefined,
    zeileState: k.knapp ? 'Critical' : undefined,
  };
}

export const claudeKachel: StartKachel = {
  text: 'Claude-Verbrauch',
  subtitle: 'Guthaben und Prognose der KI-Nutzung',
  icon: 'line-chart',
  path: '/admin/einstellungen?kapitel=tco.claude',
  permission: 'tco.kiverbrauch:display',
  neben: '/admin/einstellungen',
  inhalt: claudeInhalt,
};
