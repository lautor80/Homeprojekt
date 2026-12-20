import { nachSeite } from '@core/nachladen';
import { claudeVerbrauch } from '@core/pages/einstellungen/ClaudeVerbrauch';
import type { WebModule } from '@core/platform';

// Seiten der Apps: erst beim Öffnen geladen (web/src/nachladen.ts) – nur Komponenten, die ausschließlich als Route dienen
const Uebersicht = nachSeite(() => import('./Uebersicht'), 'Uebersicht');
const Einnahmen = nachSeite(() => import('./Einnahmen'), 'Einnahmen');
const LaufendeKosten = nachSeite(() => import('./Kosten'), 'LaufendeKosten');
const ZaehlerSeite = nachSeite(() => import('./Zaehler'), 'ZaehlerSeite');
const ZaehlerErfassenSeite = nachSeite(() => import('./ZaehlerErfassen'), 'ZaehlerErfassenSeite');
const VersorgungSeite = nachSeite(() => import('./Versorgung'), 'VersorgungSeite');
const Abrechnung = nachSeite(() => import('./Abrechnung'), 'Abrechnung');
const HausUndMieter = nachSeite(() => import('./HausUndMieter'), 'HausUndMieter');
const LinkSuche = nachSeite(() => import('./PaperlessSuche'), 'LinkSuche');

/** Vermietung: Mieteinnahmen, laufende Kosten, Zähler und Nebenkostenabrechnung eines Hauses */
const mod: WebModule = {
  id: 'miete',
  name: 'Vermietung',
  icon: 'home',
  nav: [
    {
      text: 'Vermietung',
      children: [
        { text: 'Übersicht', icon: 'bar-chart', path: '/miete/uebersicht', permission: 'miete.uebersicht:display' },
        { text: 'Mieteinnahmen', icon: 'lead', path: '/miete/einnahmen', permission: 'miete.zahlungen:display' },
        { text: 'Laufende Kosten', icon: 'receipt', path: '/miete/kosten', permission: 'miete.kosten:display' },
        { text: 'Zähler', icon: 'measure', path: '/miete/zaehler', permission: 'miete.zaehler:display|miete.ablesung:edit' },
        { text: 'Versorgungsverträge', icon: 'document-text', path: '/miete/versorgung', permission: 'miete.versorgung:display' },
        { text: 'Nebenkostenabrechnung', icon: 'accounting-document-verification', path: '/miete/abrechnung', permission: 'miete.abrechnung:display' },
        { text: 'Haus und Mieter', icon: 'home', path: '/miete/haus', permission: 'miete.stammdaten:display' },
      ],
    },
  ],
  // Kapitel „Vermietung“ der App Einstellungen (Administration → Einstellungen)
  einstellungen: [
    { id: 'claude', text: 'Claude-Verbrauch', icon: 'line-chart', permission: 'miete.kiverbrauch:display', component: claudeVerbrauch('miete', 'miete.kiverbrauch.abruf') },
  ],
  routes: [
    { path: '/miete/uebersicht', component: Uebersicht, permission: 'miete.uebersicht:display' },
    { path: '/miete/einnahmen', component: Einnahmen, permission: 'miete.zahlungen:display' },
    { path: '/miete/kosten', component: LaufendeKosten, permission: 'miete.kosten:display' },
    // „Nur Zählerstände erfassen“ kommt über dieselbe Kachel direkt zur Handy-Erfassung (keine eigene Kachel, Torsten 20.12.2026)
    { path: '/miete/zaehler', component: ZaehlerSeite, permission: 'miete.zaehler:display|miete.ablesung:edit' },
    // Handy-Erfassung am Zähler (QR-Code, Rundgang) – wie /tco/zaehler/erfassen
    { path: '/miete/zaehler/erfassen', component: ZaehlerErfassenSeite, permission: 'miete.ablesung:edit|miete.zaehler:edit' },
    { path: '/miete/versorgung', component: VersorgungSeite, permission: 'miete.versorgung:display' },
    { path: '/miete/abrechnung', component: Abrechnung, permission: 'miete.abrechnung:display' },
    { path: '/miete/haus', component: HausUndMieter, permission: 'miete.stammdaten:display' },
  ],
  tiles: [
    { text: 'Vermietung', subtitle: 'Einnahmen gegen laufende Kosten je Monat', icon: 'bar-chart', path: '/miete/uebersicht', permission: 'miete.uebersicht:display' },
    { text: 'Mieteinnahmen', subtitle: 'Kaltmiete und Nebenkosten-Abschlag', icon: 'lead', path: '/miete/einnahmen', permission: 'miete.zahlungen:display' },
    { text: 'Laufende Kosten', subtitle: 'Rechnungen und Belege (Paperless)', icon: 'receipt', path: '/miete/kosten', permission: 'miete.kosten:display' },
    { text: 'Zähler', subtitle: 'Heizstrom, Hausstrom, Unterzähler', icon: 'measure', path: '/miete/zaehler', permission: 'miete.zaehler:display|miete.ablesung:edit' },
    { text: 'Versorgungsverträge', subtitle: 'Strom, Wärmepumpe: Fristen, Kosten, Tarifvergleich', icon: 'document-text', path: '/miete/versorgung', permission: 'miete.versorgung:display' },
    { text: 'Nebenkostenabrechnung', subtitle: 'Jährlich je Mietverhältnis', icon: 'accounting-document-verification', path: '/miete/abrechnung', permission: 'miete.abrechnung:display' },
    { text: 'Haus und Mieter', subtitle: 'Wohnungen, Mietverhältnisse, Kostenarten', icon: 'home', path: '/miete/haus', permission: 'miete.stammdaten:display' },
  ],
  // „Paperless-Dokument verknüpfen“ im Anlagen-Rahmen der Vermietung: sucht im Paperless der Vermietung (nicht im TCO)
  anlagenLinkSuche: { knopf: 'Paperless-Dokument verknüpfen', icon: 'search', permission: 'miete.versorgung:display|miete.kosten:display', component: LinkSuche },
};

export default mod;
