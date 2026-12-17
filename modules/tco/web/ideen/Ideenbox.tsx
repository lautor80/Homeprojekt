import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus, Option, Select, Switch, Tab, TabContainer, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { fotoVerkleinern, zeitpunkt, type Foto } from '../instandhaltung/foto';

/**
 * App „Ideenbox“ (Issue #809): Ideen einreichen (auf Wunsch anonym), alle Ideen mit Stand und Antworten, „Daumen hoch“,
 * Reiter „Meine Ideen“. Der Vorstand sichtet sie im Reiter „Ideen“ der Vorstandssitzungen (IdeenVorstand).
 */
const I = `${TCO}/ideen`;
export const IDEE_FOTO = (id: number) => `/api/m/tco/ideen/${id}/foto`;

export interface Idee {
  id: number; titel: string; text: string; kategorie: string; kategorie_text: string; anonym: boolean; einreicher: string;
  status: 'EINGEREICHT' | 'VORSTAND' | 'UMGESETZT' | 'ABGELEHNT'; status_text: string; begruendung: string | null; stimmen: number; ich_gestimmt: boolean;
  mein: boolean; foto: boolean; eingereicht_am: string; antworten: { id: number; text: string; von: string; am: string }[];
  thema_id: number | null; ausgeblendet: boolean; ausgeblendet_grund: string | null;
  verlauf?: { am: string; von: string; aktion: string; text: string }[];
}
export const STAND_STATE: Record<string, 'Information' | 'Critical' | 'Positive' | 'Negative'> = {
  EINGEREICHT: 'Information', VORSTAND: 'Critical', UMGESETZT: 'Positive', ABGELEHNT: 'Negative',
};

/** Karte einer Idee – Mitgliederliste und Reiter des Vorstands */
export function IdeeKarte({ i, onStimme, kinder }: { i: Idee; onStimme?: (an: boolean) => void; kinder?: React.ReactNode }) {
  return (
    <div style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.75rem', display: 'grid', gap: '0.4rem', alignContent: 'start', opacity: i.ausgeblendet ? 0.6 : 1 }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'start' }}>
        <div style={{ flex: 1 }}>
          <strong>{i.titel}</strong>
          <div className="portal-muted portal-small">{i.kategorie_text} · {i.einreicher} · {zeitpunkt(i.eingereicht_am)}</div>
        </div>
        {onStimme
          ? <Button design={i.ich_gestimmt ? 'Emphasized' : 'Default'} icon="thumb-up" tooltip={i.ich_gestimmt ? 'Zustimmung zurücknehmen' : 'Daumen hoch'}
                    accessibleName="Daumen hoch" onClick={() => onStimme(!i.ich_gestimmt)}>{i.stimmen}</Button>
          : <ObjectStatus icon={<Icon name="thumb-up" />}>{i.stimmen}</ObjectStatus>}
      </div>
      <Text style={{ whiteSpace: 'pre-wrap' }}>{i.text}</Text>
      {i.foto && <a href={IDEE_FOTO(i.id)} target="_blank" rel="noreferrer"><img src={IDEE_FOTO(i.id)} alt={`Foto zu ${i.titel}`} style={{ maxWidth: '10rem', maxHeight: '7rem', objectFit: 'cover', borderRadius: '0.35rem' }} /></a>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <ObjectStatus state={STAND_STATE[i.status]}>{i.status_text}</ObjectStatus>
        {i.begruendung && <span className="portal-small">{i.begruendung}</span>}
        {i.ausgeblendet && <ObjectStatus state="Negative">ausgeblendet{i.ausgeblendet_grund ? `: ${i.ausgeblendet_grund}` : ''}</ObjectStatus>}
      </div>
      {i.antworten.map((a) => (
        <div key={a.id} style={{ borderLeft: '3px solid var(--sapBrandColor)', paddingLeft: '0.5rem' }}>
          <span className="portal-small portal-muted">{a.von} · {zeitpunkt(a.am)}</span>
          <div style={{ whiteSpace: 'pre-wrap' }}>{a.text}</div>
        </div>
      ))}
      {kinder}
    </div>
  );
}

export function Ideenbox() {
  const [params, setParams] = useSearchParams();
  const reiter = params.get('reiter') === 'meine' ? 'meine' : 'alle';
  const [d, setD] = useState<{ ideen: Idee[]; kategorien: Record<string, string> } | null>(null);
  const [sortierung, setSortierung] = useState('zustimmung');
  const [kategorie, setKategorie] = useState('');
  const [neu, setNeu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<NonNullable<typeof d>>(`${I}?sortierung=${sortierung}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [sortierung]); // eslint-disable-line react-hooks/exhaustive-deps
  const stimme = async (id: number, an: boolean) => {
    try { await api.post(`${I}/${id}/stimme`, { an }); await laden(); } catch (e) { setError((e as Error).message); }
  };
  const liste = (d?.ideen ?? []).filter((i) => (reiter === 'meine' ? i.mein : true) && (!kategorie || i.kategorie === kategorie));
  const meine = (d?.ideen ?? []).filter((i) => i.mein).length;
  const setReiter = (r: string) => { const p = new URLSearchParams(params); if (r === 'meine') p.set('reiter', 'meine'); else p.delete('reiter'); setParams(p, { replace: true }); };

  return (
    <AppPage title="Ideenbox" subtitle="Ideen, Wünsche und Kritik für den Verein – alle sehen sie und stimmen zu, der Vorstand antwortet."
             actions={<Button icon="lightbulb" design="Emphasized" onClick={() => setNeu(true)}>Idee einreichen</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TabContainer onTabSelect={(e) => setReiter((e.detail.tab as HTMLElement).dataset.key ?? 'alle')}>
        <Tab data-key="alle" text={`Alle Ideen (${d?.ideen.length ?? 0})`} selected={reiter === 'alle'} />
        <Tab data-key="meine" text={`Meine Ideen (${meine})`} selected={reiter === 'meine'} />
      </TabContainer>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', margin: '0.75rem 0' }}>
        <Select accessibleName="Sortierung" style={{ width: '13rem' }} onChange={(e) => setSortierung((e.detail.selectedOption as HTMLElement).dataset.s ?? 'zustimmung')}>
          {[['zustimmung', 'Meiste Zustimmung'], ['datum', 'Neueste zuerst'], ['stand', 'Nach Stand']].map(([k, t]) => <Option key={k} data-s={k} selected={sortierung === k}>{t}</Option>)}
        </Select>
        <Select accessibleName="Kategorie" style={{ width: '13rem' }} onChange={(e) => setKategorie((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
          <Option data-k="" selected={!kategorie}>Alle Kategorien</Option>
          {Object.entries(d?.kategorien ?? {}).map(([k, t]) => <Option key={k} data-k={k} selected={kategorie === k}>{t}</Option>)}
        </Select>
      </div>
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : liste.length === 0 ? (
        <Text className="portal-muted">{reiter === 'meine' ? 'Du hast noch keine Idee eingereicht.' : 'Noch keine Ideen – reich die erste ein!'}</Text>
      ) : (
        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(19rem, 1fr))' }}>
          {liste.map((i) => <IdeeKarte key={i.id} i={i} onStimme={i.ausgeblendet ? undefined : (an) => stimme(i.id, an)} />)}
        </div>
      )}
      {neu && d && <EinreichenDialog kategorien={d.kategorien} onClose={(ok) => { setNeu(false); if (ok) laden(); }} />}
    </AppPage>
  );
}

function EinreichenDialog({ kategorien, onClose }: { kategorien: Record<string, string>; onClose: (ok: boolean) => void }) {
  const [f, setF] = useState({ titel: '', text: '', kategorie: '', anonym: false });
  const [foto, setFoto] = useState<Foto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const datei = useRef<HTMLInputElement>(null);
  async function senden() {
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string }>(I, { ...f, foto }); toast(r.text, 6000); onClose(true); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText="Idee einreichen" onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={senden}>Einreichen</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Label showColon required>Titel</Label>
        <Input value={f.titel} maxlength={120} placeholder="z. B. Ballwand am Platz 5" onInput={(e) => setF({ ...f, titel: e.target.value })} />
        <Label showColon required>Kategorie</Label>
        <Select onChange={(e) => setF({ ...f, kategorie: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
          <Option data-k="" selected={!f.kategorie}>Bitte wählen …</Option>
          {Object.entries(kategorien).map(([k, t]) => <Option key={k} data-k={k} selected={f.kategorie === k}>{t}</Option>)}
        </Select>
        <Label showColon required>Deine Idee</Label>
        <TextArea rows={5} maxlength={4000} value={f.text} placeholder="Was schlägst du vor? Warum?" onInput={(e) => setF({ ...f, text: e.target.value })} />
        <Label showColon>Foto (optional)</Label>
        <input ref={datei} type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => {
          const x = e.target.files?.[0]; if (!x) return;
          try { setFoto(await fotoVerkleinern(x)); } catch (err) { setError((err as Error).message); }
          if (datei.current) datei.current.value = '';
        }} />
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {foto && <img src={foto.data} alt={foto.name} style={{ width: '4.5rem', height: '4.5rem', objectFit: 'cover', borderRadius: '0.35rem' }} />}
          {foto ? <Button design="Transparent" icon="decline" onClick={() => setFoto(null)}>Foto entfernen</Button> : <Button icon="camera" onClick={() => datei.current?.click()}>Foto wählen</Button>}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Switch checked={f.anonym} accessibleName="anonym einreichen" onChange={(e) => setF({ ...f, anonym: e.target.checked })} />
          <Label>anonym einreichen</Label>
        </div>
        <Text className="portal-muted portal-small">
          {f.anonym ? 'Dein Name ist für niemanden sichtbar – auch nicht für den Vorstand. Nur du siehst die Idee unter „Meine Ideen“ und bekommst Nachrichten dazu.'
            : 'Dein Name steht an der Idee. Alle Mitglieder sehen sie und können zustimmen.'}
        </Text>
      </div>
    </Dialog>, document.body);
}
