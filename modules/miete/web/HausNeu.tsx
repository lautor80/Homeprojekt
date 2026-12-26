import { useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FormGrid, TextField } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, M } from './util';

export const NUTZUNG = [
  { key: 'vermietet' as const, text: 'Vermietet (Mieter, Mieteinnahmen, Nebenkostenabrechnung)' },
  { key: 'eigen' as const, text: 'Selbst bewohnt (nur Verträge, Verbräuche und Kosten dokumentieren)' },
];

/** weiteres Haus anlegen – z. B. das eigene Wohnhaus nur zur Dokumentation von Verträgen und Verbräuchen */
export function HausNeuDialog({ onClose }: { onClose: (id: number | null) => void }) {
  const [f, setF] = useState({ bezeichnung: '', nutzung: 'eigen' as 'vermietet' | 'eigen', strasse: '', plz: '', ort: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    try { const r = await api.post<{ id: number }>(`${M}/haeuser`, f); toast('Haus angelegt'); onClose(r.id); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText="Weiteres Haus anlegen" style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(null)}
      footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.bezeichnung.trim()} onClick={sichern}>Anlegen</Button><Button onClick={() => onClose(null)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={(x) => setF({ ...f, bezeichnung: x })} placeholder="Unser Wohnhaus" />
        <AuswahlFeld label="Nutzung" value={f.nutzung} optionen={NUTZUNG} onChange={(x) => setF({ ...f, nutzung: x ?? 'eigen' })} />
        <TextField label="Straße" value={f.strasse} onChange={(x) => setF({ ...f, strasse: x })} />
        <TextField label="PLZ" value={f.plz} onChange={(x) => setF({ ...f, plz: x })} />
        <TextField label="Ort" value={f.ort} onChange={(x) => setF({ ...f, ort: x })} />
      </FormGrid>
      <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Das neue Haus bekommt die Kostenarten des ersten Hauses als Vorlage. Es steht danach als eigener Eintrag im Menü und auf der Startseite.
      </MessageStrip>
    </Dialog>
  );
}
