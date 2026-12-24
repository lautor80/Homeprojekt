import { api } from '@core/api';
import type { KachelBlock, StartKachel } from '@core/platform';
import { euro, kachelInhalt, type KachelPrognose } from '@core/pages/einstellungen/claudeZeitraum';

/**
 * Breite Kachel „KI-Verbrauch“ auf der Startseite (hinter „Einstellungen“): Claude und OpenAI nebeneinander, je mit Restguthaben in
 * Euro, Balken für den verbrauchten Anteil und Reichweite bis zum errechneten Termin (nächste automatische Aufladung bzw.
 * Guthaben leer). Ohne Startguthaben stehen die Kosten des laufenden Monats da. Ein Klick öffnet das Kapitel
 * Einstellungen → TC Oberthal → Claude-Verbrauch. Daten wie im Kapitel (/api/kiverbrauch/tco), umgerechnet mit dem festen
 * Kurs aus dem Kapitel (beide Anbieter rechnen in Dollar ab).
 */
type Stand = { verbraucht: number; startBetrag: number; aufgeladen: number } | null;
interface Antwort {
  eurKurs: number;
  bis: string;
  kostenJe: { anthropic: number; openai: number };
  zugang: { openai: { adminKey: string; abgerufenAm: string | null } };
  guthaben: Stand; prognose: KachelPrognose | null;
  openaiGuthaben: Stand; openaiPrognose: KachelPrognose | null;
}

async function claudeInhalt(): Promise<KachelBlock[]> {
  const d = await api.get<Antwort>('/api/kiverbrauch/tco');
  const monat = new Date(`${d.bis}T00:00:00Z`).toLocaleString('de-DE', { month: 'long', timeZone: 'UTC' });
  const block = (name: string, g: Stand, p: KachelPrognose | null, kosten: number): KachelBlock => {
    const k = kachelInhalt(g, p, d.eurKurs);
    if (!k) return { name, kpi: { value: euro(kosten * d.eurKurs), label: `Kosten im ${monat}` }, zeile: 'kein Startguthaben' };
    return {
      name,
      kpi: { value: k.rest, label: `übrig von ${k.vonGesamt}` },
      anteil: k.anteil,
      zeile: k.reichtBis ? `reicht bis ${k.reichtBis}${k.unsicher ? ' (unsicher)' : ''}` : p ? 'reicht über 5 Jahre' : undefined,
      zeileState: k.knapp ? 'Critical' : undefined,
    };
  };
  const mitOpenai = !!d.zugang.openai.adminKey || !!d.zugang.openai.abgerufenAm;
  return [
    block('Claude', d.guthaben, d.prognose, d.kostenJe.anthropic),
    ...(mitOpenai ? [block('OpenAI', d.openaiGuthaben, d.openaiPrognose, d.kostenJe.openai)] : []),
  ];
}

export const claudeKachel: StartKachel = {
  text: 'KI-Verbrauch',
  subtitle: 'Guthaben und Reichweite je Anbieter',
  breit: true,
  icon: 'line-chart',
  path: '/admin/einstellungen?kapitel=tco.claude',
  permission: 'tco.kiverbrauch:display',
  neben: '/admin/einstellungen',
  inhalt: claudeInhalt,
};
