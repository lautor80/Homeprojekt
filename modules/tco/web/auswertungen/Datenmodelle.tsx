import { useEffect, useState } from 'react';
import { Button, Dialog, Input, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { EW } from '../werte/typen';

/**
 * Datenmodelle (#656, Stufe 4): Start-Tabelle + aufgeklappte Wege im Datenbaum sichern und wiederverwenden – z. B.
 * „Hallenrechnung › Mitglied“. Wählen setzt die Datenquelle und klappt die Wege auf; Werte und Rechte enthält ein Modell nicht.
 */
export interface Datenmodell { id: number; name: string; beschreibung: string | null; quelle: string; quelleName: string; pfade: string[]; angelegt_von: string | null }

export function Datenmodelle({ quelle, offen, darfSichern, onWaehlen }: {
  quelle: string | null;
  /** aufgeklappte Wege („konto“, „konto.bereich“, „*vz_posten.adrnr“) */
  offen: Set<string>;
  darfSichern: boolean;
  onWaehlen: (m: Datenmodell) => void;
}) {
  const [liste, setListe] = useState<Datenmodell[]>([]);
  const [wahl, setWahl] = useState<number | null>(null);
  const [neu, setNeu] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const [name, setName] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Datenmodell[]>(`${EW}/modelle`).then(setListe).catch(() => setListe([]));
  useEffect(() => { laden(); }, []);
  const m = liste.find((x) => x.id === wahl) ?? null;
  // wechselt die Datenquelle von Hand, passt das gewählte Modell nicht mehr
  useEffect(() => { if (m && m.quelle !== quelle) setWahl(null); }, [quelle, m]);
  if (!liste.length && !(darfSichern && quelle && offen.size)) return null;

  async function sichern() {
    setError(null);
    try {
      const r = await api.post<{ id: number; text: string }>(`${EW}/modelle`, { name, beschreibung, quelle, pfade: [...offen] });
      toast(r.text); setNeu(false); await laden(); setWahl(r.id);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="portal-aw__modelle">
      <div className="portal-ew__zeile">
        {liste.length > 0 && (
          <Select style={{ flex: 1, minWidth: 0 }} accessibleName="Datenmodell"
                  onChange={(e) => { const id = Number((e.detail.selectedOption as HTMLElement).dataset.id); const x = liste.find((y) => y.id === id); setWahl(x?.id ?? null); if (x) onWaehlen(x); }}>
            <Option data-id="0" selected={!m}>– Datenmodell wählen –</Option>
            {liste.map((x) => <Option key={x.id} data-id={String(x.id)} selected={x.id === wahl} additionalText={x.quelleName}>{x.name}</Option>)}
          </Select>
        )}
        {darfSichern && quelle && offen.size > 0 && (
          <Button design="Transparent" icon="save" tooltip="Wege als Datenmodell sichern"
                  onClick={() => { setName(m?.name ?? ''); setBeschreibung(m?.beschreibung ?? ''); setError(null); setNeu(true); }}>Als Modell</Button>
        )}
        {darfSichern && m && <Button design="Transparent" icon="delete" tooltip={`Datenmodell „${m.name}“ löschen`} onClick={() => setLoeschen(true)} />}
      </div>
      {m?.beschreibung && <Text className="portal-muted portal-small">{m.beschreibung}</Text>}
      {neu && (
        <Dialog open headerText="Datenmodell sichern" style={{ width: DIALOG_BREITE.S }} onClose={() => setNeu(false)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={!name.trim()} onClick={sichern}>Sichern</Button>
                  <Button design="Transparent" onClick={() => setNeu(false)}>Abbrechen</Button>
                </>} />}>
          {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
          <Text className="portal-small">Gesichert werden die Datenquelle und die aufgeklappten Wege ({offen.size}) – keine Werte. Wer das Modell
            wählt, sieht nur Tabellen, die er lesen darf. Gleicher Name ersetzt das Modell.</Text>
          <div style={{ marginTop: '0.5rem' }}><Label required>Name</Label>
            <Input style={{ width: '100%' }} value={name} maxlength={80} placeholder="z. B. Hallenrechnung › Mitglied" onInput={(e) => setName(e.target.value)} /></div>
          <div><Label>Beschreibung</Label>
            <Input style={{ width: '100%' }} value={beschreibung} maxlength={500} onInput={(e) => setBeschreibung(e.target.value)} /></div>
        </Dialog>
      )}
      <ConfirmDialog open={loeschen} danger title="Datenmodell löschen" confirmText="Löschen"
                     text={`„${m?.name}“ löschen? Gesicherte Auswertungen bleiben, wie sie sind.`}
                     onCancel={() => setLoeschen(false)}
                     onConfirm={async () => {
                       setLoeschen(false);
                       try { const r = await api.del<{ text: string }>(`${EW}/modelle/${m!.id}`); toast(r.text); setWahl(null); laden(); }
                       catch (e) { toast((e as Error).message); }
                     }} />
    </div>
  );
}
