import { AppPage } from '@core/components/AppPage';
import { api } from '@core/api';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { Versorgungsvertraege, type VertragApp, type VertragKostenart } from '@core/components/zaehler/Versorgung';
import { HausAuswahl, mitHaus } from './haus';
import { M, type Zaehler } from './util';
import { ZaehlerAktionen } from './ZaehlerAktionen';

/**
 * Versorgungsverträge eines Hauses (19.12.2026) – die Seite selbst ist seit 02.01.2027 gemeinsam mit den Zählern des Vereins
 * (@core/components/zaehler/Versorgung). Hier: Hausauswahl, Kostenarten (die Vertragskosten gehen direkt in Übersicht und
 * Nebenkostenabrechnung und ersetzen dort die Belege dieser Kostenart) und die Zähler-Aktionen.
 */
export const VersorgungSeite = mitHaus(VersorgungInhalt);

function VersorgungInhalt() {
  const can = useCan();
  const zs = useLoad(() => api.get<Zaehler[]>(`${M}/zaehler`), []);
  const app: VertragApp = {
    basis: `${M}/versorgung`, recht: 'miete.versorgung:edit', objekt: 'VERSORGUNG',
    kostenarten: () => api.get<VertragKostenart[]>(`${M}/kostenarten`),
    rahmen: ({ untertitel, aktionen, children }) => <AppPage title="Versorgungsverträge" subtitle={untertitel} actions={<><HausAuswahl />{aktionen}</>}>{children}</AppPage>,
    aktionen: (z, vertraege, geaendert) => (can('miete.zaehler:edit') ? <ZaehlerAktionen z={z} vertraege={vertraege} ablesungen={zs.data?.find((x) => x.id === z.id)?.ablesungen.length ?? 0}
      unter={(zs.data ?? []).filter((u) => u.haupt_id === z.id).map((u) => u.bezeichnung)} onGeaendert={() => { geaendert(); zs.reload(); }} /> : null),
    inaktiv: { kurz: 'ausgeblendet', viele: 'Ausgeblendete' },
    leer: 'Noch keine Zähler – zuerst unter „Zähler“ anlegen.',
    umrechnung: 'unter „Zähler“ → Zähler ändern Brennwert und Zustandszahl von der Gasrechnung eintragen',
    hinweis: <>
      Je Zähler ein Vertrag. Die Kosten rechnet das Portal aus Verbrauch (Ablesungen) × Arbeitspreis plus Grundpreis, der Bonus wird auf das erste Vertragsjahr verteilt.
      Mit Kostenart gehen sie direkt in Übersicht und Nebenkostenabrechnung und ersetzen dort die Belege dieser Kostenart im Vertragszeitraum.
      Dokumente (Auftrags-/Vertragsbestätigung, Preisänderung) einfach auf die Seite oder die Karte des Zählers ziehen oder mit Strg+V einfügen:
      Sie gehen nach Paperless (Vermietung), erkannte Angaben werden vorbelegt – passend zum laufenden Vertrag landen sie dort, sonst als neuer Vertrag.
    </>,
    loeschHinweis: 'Belege derselben Kostenart zählen in diesem Zeitraum wieder in Übersicht und Nebenkosten; festgeschriebene Abrechnungen bleiben unverändert.',
  };
  return <Versorgungsvertraege app={app} />;
}
