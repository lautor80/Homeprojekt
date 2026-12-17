import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Input, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { zeitpunkt } from '../instandhaltung/foto';
import { IdeeKarte, type Idee } from './Ideenbox';

/**
 * Reiter „Ideen“ in den Vorstandssitzungen (Issue #809) – getrennt vom Themenparkplatz: Ideen der Mitglieder sichten,
 * in ein Thema umwandeln, öffentlich antworten, Stand setzen (Ablehnen mit Begründung), unpassende Beiträge ausblenden.
 */
const I = `${TCO}/ideen`;

export function IdeenVorstand({ onFehler, onThema }: { onFehler: (t: string) => void; onThema?: (id: number) => void }) {
  const [d, setD] = useState<{ ideen: Idee[]; pflege: boolean } | null>(null);
  const [filter, setFilter] = useState('OFFEN');
  const laden = () => api.get<NonNullable<typeof d>>(`${I}/vorstand`).then(setD).catch((e) => onFehler((e as Error).message));
  useEffect(() => { laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const liste = d.ideen.filter((i) => filter === 'ALLE' || (filter === 'OFFEN' ? ['EINGEREICHT', 'VORSTAND'].includes(i.status) && !i.ausgeblendet : i.status === filter));
  return (
    <div style={{ display: 'grid', gap: '0.75rem', paddingTop: '0.5rem' }}>
      <Text className="portal-muted">Ideen der Mitglieder – sie landen nicht von selbst im Themenparkplatz. Bei anonymen Ideen ist der Einreicher auch hier nicht zu sehen.</Text>
      <Select accessibleName="Stand" style={{ width: '14rem' }} onChange={(e) => setFilter((e.detail.selectedOption as HTMLElement).dataset.f ?? 'OFFEN')}>
        {[['OFFEN', 'Offen (eingereicht, im Vorstand)'], ['EINGEREICHT', 'Eingereicht'], ['VORSTAND', 'Im Vorstand'], ['UMGESETZT', 'Umgesetzt'], ['ABGELEHNT', 'Abgelehnt'], ['ALLE', 'Alle (auch ausgeblendete)']]
          .map(([k, t]) => <Option key={k} data-f={k} selected={filter === k}>{t}</Option>)}
      </Select>
      {liste.length === 0 ? <Text className="portal-muted">Keine Ideen.</Text> : (
        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(22rem, 1fr))' }}>
          {liste.map((i) => <IdeeKarte key={i.id} i={i} kinder={<Aktionen i={i} pflege={d.pflege} onFehler={onFehler} onThema={onThema} onGeaendert={laden} />} />)}
        </div>
      )}
    </div>
  );
}

function Aktionen({ i, pflege, onFehler, onThema, onGeaendert }: { i: Idee; pflege: boolean; onFehler: (t: string) => void; onThema?: (id: number) => void; onGeaendert: () => void }) {
  const [antwort, setAntwort] = useState('');
  const [grund, setGrund] = useState('');
  const [busy, setBusy] = useState(false);
  const [verlauf, setVerlauf] = useState(false);
  async function lauf(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true);
    try { const r = await fn(); if (r?.text) toast(r.text, 5000); danach?.(); onGeaendert(); } catch (e) { onFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div style={{ display: 'grid', gap: '0.4rem', borderTop: '1px solid var(--sapList_BorderColor)', paddingTop: '0.4rem' }}>
      {pflege && <>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {i.thema_id
            ? onThema && <Button design="Transparent" icon="bookmark" onClick={() => onThema(i.thema_id!)}>Thema öffnen</Button>
            : <Button icon="bookmark" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/thema`, {}))}>In Thema umwandeln</Button>}
          {i.status !== 'UMGESETZT' && <Button design="Positive" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/stand`, { status: 'UMGESETZT', begruendung: grund || null }), () => setGrund(''))}>Umgesetzt</Button>}
          {i.status !== 'ABGELEHNT' && <Button design="Negative" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/stand`, { status: 'ABGELEHNT', begruendung: grund }), () => setGrund(''))}>Abgelehnt</Button>}
          {['UMGESETZT', 'ABGELEHNT'].includes(i.status) && <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/stand`, { status: i.thema_id ? 'VORSTAND' : 'EINGEREICHT' }))}>Wieder öffnen</Button>}
        </div>
        <Input value={grund} placeholder="Begründung (bei „Abgelehnt“ Pflicht, sonst für das Ausblenden)" accessibleName="Begründung" onInput={(e) => setGrund(e.target.value)} />
        <TextArea rows={2} value={antwort} maxlength={2000} placeholder="Öffentliche Antwort an der Idee" onInput={(e) => setAntwort(e.target.value)} />
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <Button disabled={busy || antwort.trim().length < 2} onClick={() => lauf(() => api.post(`${I}/${i.id}/antwort`, { text: antwort }), () => setAntwort(''))}>Antworten</Button>
          {i.ausgeblendet
            ? <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/ausblenden`, { aus: false }))}>Wieder einblenden</Button>
            : <Button design="Transparent" icon="hide" disabled={busy} onClick={() => lauf(() => api.post(`${I}/${i.id}/ausblenden`, { aus: true, grund }), () => setGrund(''))}>Ausblenden</Button>}
          <Button design="Transparent" onClick={() => setVerlauf(!verlauf)}>{verlauf ? 'Verlauf ausblenden' : 'Verlauf'}</Button>
        </div>
      </>}
      {!pflege && <Button design="Transparent" onClick={() => setVerlauf(!verlauf)}>{verlauf ? 'Verlauf ausblenden' : 'Verlauf'}</Button>}
      {verlauf && (i.verlauf ?? []).map((v, k) => <span key={k} className="portal-small"><span className="portal-muted">{zeitpunkt(v.am)} · {v.von}:</span> {v.text}</span>)}
    </div>
  );
}
