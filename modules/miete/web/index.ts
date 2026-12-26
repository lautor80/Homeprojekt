import { nachSeite } from '@core/nachladen';
import { claudeVerbrauch } from '@core/pages/einstellungen/ClaudeVerbrauch';
import { api } from '@core/api';
import type { TileKpi, WebModule } from '@core/platform';
import { appPfad, HAUS_RECHTE, imHaus, menueBauen, type HausKurz } from './bereiche';

// Seiten der Apps: erst beim Öffnen geladen (web/src/nachladen.ts) – nur Komponenten, die ausschließlich als Route dienen
const HausSeite = nachSeite(() => import('./HausSeite'), 'HausSeite');
// bisherige Adressen der Apps: führen in das Haus (HausSeite.tsx)
const Uebersicht = nachSeite(() => import('./HausSeite'), 'UebersichtAdresse');
const Einnahmen = nachSeite(() => import('./HausSeite'), 'EinnahmenAdresse');
const LaufendeKosten = nachSeite(() => import('./HausSeite'), 'KostenAdresse');
const ZaehlerSeite = nachSeite(() => import('./HausSeite'), 'ZaehlerAdresse');
const VersorgungSeite = nachSeite(() => import('./HausSeite'), 'VersorgungAdresse');
const BalkonkraftwerkSeite = nachSeite(() => import('./HausSeite'), 'BalkonkraftwerkAdresse');
const Abrechnung = nachSeite(() => import('./HausSeite'), 'AbrechnungAdresse');
const HausUndMieter = nachSeite(() => import('./HausSeite'), 'HausUndMieterAdresse');
const ZaehlerErfassenSeite = nachSeite(() => import('./ZaehlerErfassen'), 'ZaehlerErfassenSeite');
const MeineWohnung = nachSeite(() => import('./MeineWohnung'), 'MeineWohnung');
const LinkSuche = nachSeite(() => import('./PaperlessSuche'), 'LinkSuche');

/** Kachel Balkonkraftwerk: Erzeugung im Jahr der letzten Daten, Vergleich mit demselben Zeitraum im Vorjahr */
async function kpiPv(): Promise<TileKpi> {
  const k = await api.get<{ wert: number | null; vorjahr?: number | null; vergleich?: number; letzter?: string }>('/api/m/miete/pv/kpi');
  if (k.wert === null || !k.letzter) return { value: '–', label: 'noch keine Daten importiert' };
  const bis = `${k.letzter.slice(8, 10)}.${k.letzter.slice(5, 7)}.${k.letzter.slice(0, 4)}`;
  // gegen dieselben Tage im Vorjahr (nur Tage mit Daten in beiden Jahren)
  const diff = k.vorjahr ? Math.round(((k.vergleich ?? k.wert) / k.vorjahr - 1) * 100) : null;
  return {
    value: `${k.wert.toLocaleString('de-DE')} kWh`,
    label: diff === null ? `bis ${bis}` : `Vorjahr ${diff >= 0 ? '+' : '−'}${Math.abs(diff)} %`,
    state: diff === null ? 'None' : diff >= 0 ? 'Positive' : 'Critical',
  };
}

/** offene Punkte für die Kacheln – alle Häuser teilen sich eine Anfrage */
let offen: { zeit: number; liste: Promise<{ pfad: string }[]> } | null = null;
const kennzahl = (haeuser: number) => (haus: number | null) => async (): Promise<TileKpi> => {
  if (!offen || Date.now() - offen.zeit > 10_000) offen = { zeit: Date.now(), liste: api.get<{ aufgaben: { pfad: string }[]; belege: { pfad: string }[] }>('/api/m/miete/cockpit').then((c) => [...c.aufgaben, ...c.belege]) };
  const liste = await offen.liste;
  const n = haus === null ? liste.length : imHaus(liste, haus, haeuser).length;
  return { value: String(n), label: n ? 'zu erledigen' : 'nichts offen', state: n ? 'Critical' : 'Positive' };
};

/** Vermietung: Mieteinnahmen, laufende Kosten, Zähler und Nebenkostenabrechnung eines Hauses */
const mod: WebModule = {
  id: 'miete',
  name: 'Vermietung',
  icon: 'home',
  // Feste Apps: Grundlage für Rechte, Funktionsschalter, Hilfe und Statistik; Mieter und reine Ableser sehen sie im Menü.
  // Alle anderen sehen stattdessen „Alle Häuser“ und je Haus einen Eintrag (`navDaten`, 26.12.2026)
  nav: [
    {
      text: 'Vermietung',
      children: [
        { text: 'Übersicht', icon: 'bar-chart', path: '/miete/uebersicht', permission: 'miete.uebersicht:display' },
        // Seite für Mieter; der Vermieter öffnet sie als Vorschau aus dem Mietverhältnis
        { text: 'Meine Wohnung', icon: 'building', path: '/miete/meine-wohnung', permission: 'miete.meine:display', nurOhne: 'miete.stammdaten:edit' },
        { text: 'Mieteinnahmen', icon: 'lead', path: '/miete/einnahmen', permission: 'miete.zahlungen:display', buendel: 'Mieter und Mieten' },
        { text: 'Haus und Mieter', icon: 'home', path: '/miete/haus', permission: 'miete.stammdaten:display', buendel: 'Mieter und Mieten' },
        { text: 'Laufende Kosten', icon: 'receipt', path: '/miete/kosten', permission: 'miete.kosten:display', buendel: 'Kosten und Verträge' },
        { text: 'Versorgungsverträge', icon: 'document-text', path: '/miete/versorgung', permission: 'miete.versorgung:display', buendel: 'Kosten und Verträge' },
        { text: 'Zähler', icon: 'measure', path: '/miete/zaehler', permission: 'miete.zaehler:display|miete.ablesung:edit', buendel: 'Zähler und Energie' },
        { text: 'Balkonkraftwerk', icon: 'energy-saving-lightbulb', path: '/miete/balkonkraftwerk', permission: 'miete.pv:display', buendel: 'Zähler und Energie' },
        { text: 'Nebenkostenabrechnung', icon: 'accounting-document-verification', path: '/miete/abrechnung', permission: 'miete.abrechnung:display' },
      ],
    },
  ],
  navDaten: {
    permission: `${HAUS_RECHTE}|miete.ablesung:edit`,
    laden: () => api.get<HausKurz[]>('/api/m/miete/haeuser').then((hs) => hs.map(({ id, bezeichnung, nutzung, sort, pv, zugriff }) => ({ id, bezeichnung, nutzung, sort, pv, zugriff }))),
    bauen: (eintraege, haeuser: HausKurz[] | null | undefined, can) => menueBauen(eintraege, haeuser, can, kennzahl(haeuser?.length ?? 0)),
  },
  appPfad,
  // Kapitel „Vermietung“ der App Einstellungen (Administration → Einstellungen)
  einstellungen: [
    { id: 'claude', text: 'Claude-Verbrauch', icon: 'line-chart', permission: 'miete.kiverbrauch:display', component: claudeVerbrauch('miete', 'miete.kiverbrauch.abruf') },
  ],
  routes: [
    // ein Haus mit allem, was dazugehört; die einzelnen Rechte prüft die Seite je Bereich
    { path: '/miete/h/:haus', component: HausSeite, permission: HAUS_RECHTE },
    { path: '/miete/h/:haus/:bereich', component: HausSeite, permission: HAUS_RECHTE },
    { path: '/miete/uebersicht', component: Uebersicht, permission: 'miete.uebersicht:display' },
    { path: '/miete/meine-wohnung', component: MeineWohnung, permission: 'miete.meine:display|miete.stammdaten:edit' },
    { path: '/miete/einnahmen', component: Einnahmen, permission: 'miete.zahlungen:display' },
    { path: '/miete/kosten', component: LaufendeKosten, permission: 'miete.kosten:display' },
    // „Nur Zählerstände erfassen“ kommt über dieselbe Kachel direkt zur Handy-Erfassung (keine eigene Kachel, Torsten 20.12.2026)
    { path: '/miete/zaehler', component: ZaehlerSeite, permission: 'miete.zaehler:display|miete.ablesung:edit' },
    // Handy-Erfassung am Zähler (QR-Code, Rundgang) – wie /tco/zaehler/erfassen
    { path: '/miete/zaehler/erfassen', component: ZaehlerErfassenSeite, permission: 'miete.ablesung:edit|miete.zaehler:edit' },
    { path: '/miete/versorgung', component: VersorgungSeite, permission: 'miete.versorgung:display' },
    { path: '/miete/balkonkraftwerk', component: BalkonkraftwerkSeite, permission: 'miete.pv:display' },
    { path: '/miete/abrechnung', component: Abrechnung, permission: 'miete.abrechnung:display' },
    { path: '/miete/haus', component: HausUndMieter, permission: 'miete.stammdaten:display' },
  ],
  tiles: [
    { text: 'Vermietung', subtitle: 'Einnahmen gegen laufende Kosten je Monat', icon: 'bar-chart', path: '/miete/uebersicht', permission: 'miete.uebersicht:display' },
    { text: 'Meine Wohnung', subtitle: 'Zähler, Verbrauch, Nebenkosten', icon: 'building', path: '/miete/meine-wohnung', permission: 'miete.meine:display' },
    { text: 'Mieteinnahmen', subtitle: 'Kaltmiete und Nebenkosten-Abschlag', icon: 'lead', path: '/miete/einnahmen', permission: 'miete.zahlungen:display' },
    { text: 'Haus und Mieter', subtitle: 'Wohnungen, Mietverhältnisse, Kostenarten', icon: 'home', path: '/miete/haus', permission: 'miete.stammdaten:display' },
    { text: 'Laufende Kosten', subtitle: 'Rechnungen und Belege (Paperless)', icon: 'receipt', path: '/miete/kosten', permission: 'miete.kosten:display' },
    { text: 'Versorgungsverträge', subtitle: 'Strom, Wärmepumpe: Fristen, Kosten, Tarifvergleich', icon: 'document-text', path: '/miete/versorgung', permission: 'miete.versorgung:display' },
    { text: 'Zähler', subtitle: 'Heizstrom, Hausstrom, Unterzähler', icon: 'measure', path: '/miete/zaehler', permission: 'miete.zaehler:display|miete.ablesung:edit' },
    { text: 'Balkonkraftwerk', subtitle: 'Erzeugung, Eigenverbrauch, Ersparnis über die Jahre', icon: 'energy-saving-lightbulb', path: '/miete/balkonkraftwerk', permission: 'miete.pv:display', kpi: kpiPv },
    { text: 'Nebenkostenabrechnung', subtitle: 'Jährlich je Mietverhältnis', icon: 'accounting-document-verification', path: '/miete/abrechnung', permission: 'miete.abrechnung:display' },
  ],
  // „Paperless-Dokument verknüpfen“ im Anlagen-Rahmen der Vermietung: sucht im Paperless der Vermietung (nicht im TCO)
  anlagenLinkSuche: { knopf: 'Paperless-Dokument verknüpfen', icon: 'search', permission: 'miete.versorgung:display|miete.kosten:display', component: LinkSuche },
};

export default mod;
