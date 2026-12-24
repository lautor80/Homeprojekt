import { api, qs } from '@core/api';
import type { KachelBlock, KachelKarte, StartKachel } from '@core/platform';
import { ANBIETER_FARBE, anteilJePeriode, euro, kachelInhalt, periodeText, verdichten, zeitraum, type KachelPrognose } from '@core/pages/einstellungen/claudeZeitraum';

/**
 * Karte „KI-Verbrauch“ auf der Startseite (hinter „Einstellungen“): Claude und OpenAI nebeneinander, je mit Restguthaben in
 * Euro, Balken für den verbrauchten Anteil und Reichweite bis zum errechneten Termin (nächste automatische Aufladung bzw.
 * Guthaben leer). Ohne Startguthaben stehen die Kosten der letzten 30 Tage da. Darunter die Kosten
 * je Tag der letzten 30 Tage, gestapelt nach Anbieter. Ein Klick öffnet das Kapitel
 * Einstellungen → TC Oberthal → Claude-Verbrauch. Daten wie im Kapitel (/api/kiverbrauch/tco), umgerechnet mit dem festen
 * Kurs aus dem Kapitel (beide Anbieter rechnen in Dollar ab).
 */
type Stand = { verbraucht: number; startBetrag: number; aufgeladen: number } | null;
interface Antwort {
  eurKurs: number;
  kosten: number;
  tage: { tag: string; summe: number; kosten: number; je: Record<'anthropic' | 'openai', { summe: number; kosten: number }> }[];
  kostenJe: { anthropic: number; openai: number };
  zugang: { openai: { adminKey: string; abgerufenAm: string | null } };
  guthaben: Stand; prognose: KachelPrognose | null;
  openaiGuthaben: Stand; openaiPrognose: KachelPrognose | null;
}

async function claudeInhalt(): Promise<KachelKarte> {
  const { von, bis } = zeitraum('30');
  const d = await api.get<Antwort>(`/api/kiverbrauch/tco${qs({ von, bis })}`);
  const block = (name: string, farbe: number, g: Stand, p: KachelPrognose | null, kosten: number): KachelBlock => {
    const k = kachelInhalt(g, p, d.eurKurs);
    if (!k) return { name, farbe, kpi: { value: euro(kosten * d.eurKurs), label: 'Kosten in 30 Tagen' }, zeile: 'kein Startguthaben' };
    return {
      name, farbe,
      kpi: { value: k.rest, label: `übrig von ${k.vonGesamt}` },
      anteil: k.anteil,
      zeile: k.reichtBis ? `reicht bis ${k.reichtBis}${k.unsicher ? ' (unsicher)' : ''}` : p ? 'reicht über 5 Jahre' : undefined,
      zeileState: k.knapp ? 'Critical' : undefined,
    };
  };
  const mitOpenai = !!d.zugang.openai.adminKey || !!d.zugang.openai.abgerufenAm;
  const tage = verdichten(d.tage, 'tag', von, bis).map((t) => t.periode);
  const reihe = (name: string, a: 'anthropic' | 'openai') =>
    ({ name, farbe: ANBIETER_FARBE[a], werte: anteilJePeriode(d.tage, a, 'tag', tage, 'kosten').map((x) => x * d.eurKurs) });
  const stapel = [reihe('Claude', 'anthropic'), ...(mitOpenai ? [reihe('OpenAI', 'openai')] : [])];
  return {
    bloecke: [
      block('Claude', ANBIETER_FARBE.anthropic, d.guthaben, d.prognose, d.kostenJe.anthropic),
      ...(mitOpenai ? [block('OpenAI', ANBIETER_FARBE.openai, d.openaiGuthaben, d.openaiPrognose, d.kostenJe.openai)] : []),
    ],
    diagramm: {
      titel: `Kosten je Tag, letzte 30 Tage: ${euro(d.kosten * d.eurKurs)}`,
      punkte: tage.map((t) => ({ key: t, label: periodeText(t) })),
      stapel,
      achsenText: euro,
      tooltip: (i) => `${periodeText(tage[i], true)}\n${stapel.map((s) => `${s.name}: ${euro(s.werte[i])}`).join('\n')}`,
    },
  };
}

export const claudeKachel: StartKachel = {
  text: 'KI-Verbrauch',
  subtitle: 'Guthaben, Reichweite und Kosten je Anbieter',
  karte: true,
  icon: 'line-chart',
  path: '/admin/einstellungen?kapitel=tco.claude',
  permission: 'tco.kiverbrauch:display',
  neben: '/admin/einstellungen',
  inhalt: claudeInhalt,
};
