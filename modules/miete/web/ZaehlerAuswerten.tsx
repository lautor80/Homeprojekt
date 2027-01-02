import { useState } from 'react';
import { MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { Jahresvergleich, ZaehlerAuswertung, type AuswertAnsicht } from '@core/components/zaehler/Auswertung';
import { useCan } from '@core/session';
import { AuswahlFeld, M, type Zaehler } from './util';
import { HausAuswahl, mitHaus } from './haus';

/** Zähler des Hauses vergleichen (Monate oder Jahre, Verbrauch oder Kosten) und Jahresvergleich je Zähler – gleiche Auswertung wie im Verein */
export const ZaehlerAuswerten = mitHaus(Inhalt);

function Inhalt() {
  const can = useCan();
  const zs = useLoad(() => api.get<Zaehler[]>(`${M}/zaehler`), []);
  const [ansicht, setAnsicht] = useState<AuswertAnsicht>({ raster: 'monat', wert: 'verbrauch' });
  const [fehler, setFehler] = useState<string | null>(null);
  const [wahl, setWahl] = useState<number | null>(null);
  const alle = [...(zs.data ?? [])].sort((a, b) => Number(b.aktiv) - Number(a.aktiv));
  const z = alle.find((x) => x.id === wahl) ?? alle.find((x) => x.ablesungen.length > 1) ?? alle[0];
  // Gas mit Brennwert und Zustandszahl zählt in kWh (wie im Verbrauchsdiagramm)
  const einheit = z && z.brennwert && z.zustandszahl ? 'kWh' : z?.masseinheit ?? '';
  return (
    <AppPage title="Zähler auswerten" subtitle="Zähler vergleichen, Jahre gegenüberstellen" actions={<HausAuswahl />}>
      {(fehler ?? zs.error) && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler ?? zs.error}</MessageStrip>}
      {zs.data && !alle.length && <Empty>Noch keine Zähler.</Empty>}
      {z && <>
        <ZaehlerAuswertung adresse={`${M}/zaehler/auswertung`} ansicht={ansicht} setAnsicht={(x) => setAnsicht((a) => ({ ...a, ...x }))} onError={setFehler}
          zaehler={alle.map((x) => ({ id: x.id, text: x.bezeichnung, aktiv: x.aktiv }))} ohneKosten={!can('miete.versorgung:display')}
          hinweisKosten="Für Zähler ohne Versorgungsvertrag sind keine Kosten berechnet." />
        <Section title="Jahresvergleich">
          <AuswahlFeld label="Zähler" value={z.id} onChange={setWahl} optionen={alle.map((x) => ({ key: x.id, text: x.bezeichnung }))} />
          <Jahresvergleich key={z.id} adresse={`${M}/zaehler/${z.id}/jahresvergleich`} einheit={einheit} />
        </Section>
      </>}
    </AppPage>
  );
}
