import { useState } from 'react';
import { Button, Dialog, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { betragEntscheidung } from '../../server/vorstand/ressort-regeln';
import { useRessorts } from './Ressorts';

/**
 * „An den Vorstand geben“ (Zusammenspiel, Punkt 8): aus einem Vorgang einer anderen App wird ein Thema im Themenparkplatz.
 * Der Dialog ist für alle Quellen derselbe (zuerst die Schadensmeldung): Titel, Ressort mit Vorschlag, voraussichtlicher
 * Betrag und der Hinweis, wer entscheidet. `url` ist die Route der Quelle, sie bekommt { titel, ressort_id, betrag }.
 */
export function AnDenVorstandDialog({ url, titel, hinweis, ressortVorschlag, betrag, onClose, onFertig }: {
  url: string; titel: string; hinweis: string; ressortVorschlag?: number | null; betrag?: number | null; onClose: () => void; onFertig: (themaId: number) => void;
}) {
  const [rd] = useRessorts();
  const [f, setF] = useState({ titel, ressort_id: ressortVorschlag ?? null, betrag: betrag == null ? '' : String(betrag).replace('.', ',') });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const b = zahlLesen(f.betrag);
  const ressort = rd?.ressorts.find((r) => r.id === f.ressort_id) ?? null;
  const entscheidung = rd && b != null && !Number.isNaN(b)
    ? betragEntscheidung(b, ressort && { name: ressort.name, betrag_max: ressort.betrag_max, zustaendig: ressort.handelt && ressort.vertretung_aktiv ? `${ressort.handelt} (Vertretung)` : ressort.handelt }, rd.grenzen) : null;
  async function anlegen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ thema_id: number; text: string }>(url, { titel: f.titel.trim(), ressort_id: f.ressort_id, betrag: b });
      toast(r.text, 5000);
      onFertig(r.thema_id);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="An den Vorstand geben" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="bookmark" disabled={busy || !f.titel.trim() || Number.isNaN(b)} onClick={anlegen}>Thema anlegen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FormGrid columns={1}>
        <FieldBox label="Thema" required><Input style={{ width: '100%' }} value={f.titel} maxlength={200} onInput={(e) => setF({ ...f, titel: e.target.value })} /></FieldBox>
        <Text className="portal-muted">{hinweis}</Text>
        {(rd?.ressorts.length ?? 0) > 0 && (
          <FieldBox label={`Ressort (Zuständigkeit)${ressortVorschlag && f.ressort_id === ressortVorschlag ? ' – Vorschlag' : ''}`}>
            <Select accessibleName="Ressort" style={{ width: '100%' }} onChange={(e) => setF({ ...f, ressort_id: Number((e.detail.selectedOption as HTMLElement).dataset.r) || null })}>
              <Option data-r="" selected={f.ressort_id == null}>– kein Ressort –</Option>
              {rd!.ressorts.map((r) => <Option key={r.id} data-r={r.id} selected={f.ressort_id === r.id}>{r.name}{r.zustaendig ? ` – ${r.zustaendig}` : ''}</Option>)}
            </Select>
          </FieldBox>
        )}
        <FieldBox label="Voraussichtlicher Betrag (€)">
          <Input value={f.betrag} placeholder="leer = kein Betrag" accessibleName="Voraussichtlicher Betrag in Euro" valueState={Number.isNaN(b) ? 'Negative' : 'None'} onInput={(e) => setF({ ...f, betrag: e.target.value })} />
        </FieldBox>
        {entscheidung && (
          <MessageStrip design={entscheidung.stufe === 'RESSORT' ? 'Positive' : entscheidung.stufe === 'UMLAUF' ? 'Information' : 'Critical'} hideCloseButton>{entscheidung.text}</MessageStrip>
        )}
      </FormGrid>
    </Dialog>
  );
}
