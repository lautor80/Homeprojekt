import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Label, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { useCan } from '@core/session';
import { TCO } from '../util';
import { EventBilder } from './Bilder';

/**
 * App „Bilder hochladen“ (23.12.2026): Veranstaltung wählen, Fotos hineinziehen oder am Handy auswählen bzw. aufnehmen.
 * Dieselben Bilder und Routen wie im Detail des Vereinskalenders (EventBilder) – nur ohne den Weg über den Kalender.
 * Vorgewählt ist die jüngste Veranstaltung, die schon begonnen hat; `?veranstaltung=…` öffnet eine bestimmte.
 */
interface Termin { id: number; titel: string; beginn: string; abgesagt: boolean; bilder: number }
const tag = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

export function BilderHochladen() {
  const navigate = useNavigate();
  const pflege = useCan()('tco.kalender:edit');
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<{ eingerichtet: boolean; termine: Termin[] } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => { api.get<{ eingerichtet: boolean; termine: Termin[] }>(`${TCO}/kalender/bilder/termine`).then(setD).catch((e: Error) => setFehler(e.message)); }, []);

  const termine = useMemo(() => (d?.termine ?? []).filter((t) => !t.abgesagt || t.bilder), [d]);
  const gewaehlt = termine.find((t) => t.id === Number(params.get('veranstaltung')))
    ?? termine.find((t) => new Date(t.beginn).getTime() <= Date.now()) ?? termine[termine.length - 1] ?? null;
  const waehlen = (id: string | null) => { if (id) setParams({ veranstaltung: id }, { replace: true }); };

  return (
    <AppPage title="Bilder hochladen" subtitle="Fotos zu einer Veranstaltung – sie kommen in das Album der Veranstaltung in der Fotoverwaltung des Vereins"
             actions={pflege && d?.eingerichtet ? <Button icon="search" design="Transparent" onClick={() => navigate('/tco/bilder/person')}>Bilder einer Person</Button> : undefined}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {!d ? !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />
        : !d.eingerichtet ? <MessageStrip design="Information" hideCloseButton>Bilder lassen sich noch nicht hochladen: Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).</MessageStrip>
          : !gewaehlt ? <div className="portal-empty">In den letzten 12 Monaten gab es keine Veranstaltung, zu der du Bilder hochladen kannst.</div> : (
            <div style={{ display: 'grid', gap: '1rem', maxWidth: '60rem' }}>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                <Label showColon>Veranstaltung</Label>
                <AuswahlBox key={gewaehlt.id} wert={String(gewaehlt.id)} style={{ width: '100%' }} placeholder="Titel oder Datum suchen …" onWaehle={waehlen} leerErlaubt={false}
                            eintraege={termine.map((t) => ({ key: String(t.id), text: `${tag(t.beginn)} · ${t.titel}`, zusatz: t.bilder ? `${t.bilder} ${t.bilder === 1 ? 'Bild' : 'Bilder'}` : undefined }))} />
              </div>
              <EventBilder key={gewaehlt.id} id={gewaehlt.id} titel={gewaehlt.titel} pflege={pflege} ablageOben
                           onAnzahl={(id, n) => setD((x) => (x && x.termine.some((t) => t.id === id && t.bilder !== n) ? { ...x, termine: x.termine.map((t) => (t.id === id ? { ...t, bilder: n } : t)) } : x))} />
            </div>
          )}
    </AppPage>
  );
}
