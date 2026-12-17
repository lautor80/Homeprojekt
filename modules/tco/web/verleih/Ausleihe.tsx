import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, DateTimePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, RadioButton, Select, StepInput, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { eur } from '@core/zahlen';
import { TCO } from '../util';

/**
 * Ausleihe (Issue #810): Mitglieder reservieren Vereinsgegenstände (Ballmaschine, Leihschläger …), holen sie per QR-Code ab
 * (?g=<Inventarnummer>) und geben sie per Scan zurück. Mit dem Inventar-Recht: Verwaltung aller Reservierungen.
 */
const V = `${TCO}/verleih`;

interface Gegenstand {
  id: number; nummer: string; bezeichnung: string; anzahl: number; ablageort: string | null; minuten: number; preis: number | null;
  gesperrt: boolean; frei_jetzt: number; belegt: { von: string; bis: string; menge: number }[];
}
interface Meine { id: number; menge: number; von: string; bis: string; status: string; status_text: string; zustand: string | null; rgnr: string | null; nummer: string; bezeichnung: string; ablageort: string | null }
interface Scan {
  gegenstand: { id: number; nummer: string; bezeichnung: string; anzahl: number; ablageort: string | null; minuten: number; gesperrt: boolean; preis: number | null };
  frei_jetzt: number; meine: { id: number; menge: number; von: string; bis: string; status: string; abholbar: boolean }[];
}
interface Buchung { bid: string; datum: string; von: string; bis: string; platz: string; status: string }

const z = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
/** lokale Zeit für den DateTimePicker */
const lokal = (d: Date) => `${d.toLocaleDateString('sv-SE')}T${d.toTimeString().slice(0, 5)}`;
const preisText = (p: number | null) => (p && p > 0 ? `${eur(p)} je Ausleihe` : 'kostenlos');
const STATE: Record<string, 'Information' | 'Critical' | 'Positive' | 'None' | 'Negative'> = {
  RESERVIERT: 'Information', AUSGELIEHEN: 'Critical', ZURUECK: 'Positive', STORNIERT: 'None', VERFALLEN: 'None',
};

export function Ausleihe() {
  const [params, setParams] = useSearchParams();
  const can = useCan();
  const nummer = params.get('g');
  const [d, setD] = useState<{ gegenstaende: Gegenstand[]; meine: Meine[] } | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [res, setRes] = useState<Gegenstand | null>(null);
  const [rueck, setRueck] = useState<{ id: number; titel: string; verwalter?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verw, setVerw] = useState(0);
  const laden = async () => {
    try {
      setD(await api.get(V));
      if (nummer) setScan(await api.get<Scan>(`${V}/scan/${encodeURIComponent(nummer)}`));
      setVerw((x) => x + 1);
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { laden(); }, [nummer]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 6000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const scanZu = () => { const p = new URLSearchParams(params); p.delete('g'); setParams(p, { replace: true }); setScan(null); };
  const offen = (d?.meine ?? []).filter((m) => ['RESERVIERT', 'AUSGELIEHEN'].includes(m.status));
  const frueher = (d?.meine ?? []).filter((m) => !['RESERVIERT', 'AUSGELIEHEN'].includes(m.status));

  return (
    <AppPage title="Ausleihe" subtitle="Ballmaschine, Leihschläger und mehr reservieren – abholen und zurückgeben per QR-Code am Gegenstand. Nur für Mitglieder.">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {params.get('buchung') && <MessageStrip design="Information" onClose={() => { const p = new URLSearchParams(params); p.delete('buchung'); setParams(p, { replace: true }); }} style={{ marginBottom: '0.5rem' }}>
        Beim Reservieren kannst du „Zu meiner Platzbuchung“ wählen – Zeit und Dauer werden übernommen.</MessageStrip>}
      {scan && (
        <Section title={`Gescannt: ${scan.gegenstand.bezeichnung}`} actions={<Button design="Transparent" icon="decline" onClick={scanZu}>Schließen</Button>}>
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <Text>{scan.gegenstand.nummer}{scan.gegenstand.ablageort ? ` · ${scan.gegenstand.ablageort}` : ''} · {preisText(scan.gegenstand.preis)}</Text>
            {scan.gegenstand.gesperrt && <MessageStrip design="Negative" hideCloseButton>Gesperrt – ein Defekt ist gemeldet.</MessageStrip>}
            {scan.meine.map((m) => (
              <div key={m.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span>Deine {m.status === 'AUSGELIEHEN' ? 'Ausleihe' : 'Reservierung'}: {z(m.von)} – {uhr(m.bis)}{m.menge > 1 ? ` (${m.menge} Stück)` : ''}</span>
                {m.status === 'AUSGELIEHEN'
                  ? <Button design="Emphasized" icon="inbox" onClick={() => setRueck({ id: m.id, titel: scan.gegenstand.bezeichnung })}>Zurückgeben</Button>
                  : <Button design="Emphasized" icon="outbox" disabled={busy || !m.abholbar} tooltip={m.abholbar ? undefined : 'Abholen geht ab 30 Minuten vor Beginn'}
                            onClick={() => lauf(() => api.post(`${V}/scan/${encodeURIComponent(scan.gegenstand.nummer)}/abholen`, { rid: m.id }))}>Abholen</Button>}
              </div>
            ))}
            {!scan.meine.some((m) => m.status === 'AUSGELIEHEN' || m.abholbar) && (
              scan.frei_jetzt > 0
                ? <div><Button design="Emphasized" icon="outbox" disabled={busy} onClick={() => lauf(() => api.post(`${V}/scan/${encodeURIComponent(scan.gegenstand.nummer)}/abholen`, {}))}>
                    Jetzt ausleihen ({scan.gegenstand.minuten} Minuten)</Button></div>
                : <Text className="portal-muted">Gerade nicht frei.</Text>
            )}
          </div>
        </Section>
      )}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          {offen.length > 0 && (
            <Section title="Meine Reservierungen und Ausleihen" count={offen.length}>
              <div style={{ display: 'grid', gap: '0.4rem' }}>
                {offen.map((m) => (
                  <div key={m.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong style={{ flex: '1 1 12rem' }}>{m.bezeichnung}{m.menge > 1 ? ` (${m.menge})` : ''}</strong>
                    <span>{z(m.von)} – {uhr(m.bis)}</span>
                    <ObjectStatus state={m.status === 'AUSGELIEHEN' && new Date(m.bis) < new Date() ? 'Negative' : STATE[m.status]}>{m.status === 'AUSGELIEHEN' && new Date(m.bis) < new Date() ? 'überfällig' : m.status_text}</ObjectStatus>
                    {m.status === 'RESERVIERT' && <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.del(`${V}/meine/${m.id}`))}>Stornieren</Button>}
                    {m.status === 'AUSGELIEHEN' && <Button design="Transparent" icon="inbox" onClick={() => setRueck({ id: m.id, titel: m.bezeichnung })}>Zurückgeben</Button>}
                  </div>
                ))}
              </div>
            </Section>
          )}
          <Section title="Zum Ausleihen" count={d.gegenstaende.length}>
            {!d.gegenstaende.length ? <Text className="portal-muted">Zurzeit ist nichts zum Ausleihen eingerichtet.</Text> : (
              <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(17rem, 1fr))' }}>
                {d.gegenstaende.map((g) => (
                  <div key={g.id} style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.75rem', display: 'grid', gap: '0.35rem', alignContent: 'start' }}>
                    <strong>{g.bezeichnung}</strong>
                    <span className="portal-muted portal-small">{g.anzahl > 1 ? `${g.anzahl} Stück · ` : ''}{g.ablageort ?? 'Ablageort beim Verein erfragen'} · {preisText(g.preis)}</span>
                    {g.gesperrt ? <ObjectStatus state="Negative">gesperrt (defekt gemeldet)</ObjectStatus>
                      : <ObjectStatus state={g.frei_jetzt ? 'Positive' : 'Critical'}>{g.frei_jetzt ? `jetzt frei${g.anzahl > 1 ? ` (${g.frei_jetzt})` : ''}` : 'jetzt belegt'}</ObjectStatus>}
                    {g.belegt.length > 0 && <span className="portal-small">Belegt: {g.belegt.slice(0, 4).map((b) => `${z(b.von)}–${uhr(b.bis)}${g.anzahl > 1 ? ` (${b.menge})` : ''}`).join(', ')}{g.belegt.length > 4 ? ' …' : ''}</span>}
                    <div><Button icon="appointment" disabled={g.gesperrt} onClick={() => setRes(g)}>Reservieren</Button></div>
                  </div>
                ))}
              </div>
            )}
          </Section>
          {frueher.length > 0 && (
            <Section title="Frühere" count={frueher.length} einklappbar>
              {frueher.map((m) => <div key={m.id} className="portal-small">{z(m.von)} · {m.bezeichnung} · {m.status_text}{m.zustand === 'DEFEKT' ? ' · defekt gemeldet' : ''}{m.rgnr ? ` · Rechnung ${m.rgnr}` : ''}</div>)}
            </Section>
          )}
          {can('tco.inventar:display') && <Verwaltung key={verw} edit={can('tco.inventar:edit')} onRueck={(id, titel) => setRueck({ id, titel, verwalter: true })} onFehler={setError} onGeaendert={laden} />}
        </>
      )}
      {res && <ReservierenDialog g={res} onClose={(ok) => { setRes(null); if (ok) laden(); }} />}
      {rueck && <RueckgabeDialog {...rueck} onClose={(ok) => { setRueck(null); if (ok) laden(); }} />}
    </AppPage>
  );
}

function ReservierenDialog({ g, onClose }: { g: Gegenstand; onClose: (ok: boolean) => void }) {
  const can = useCan();
  const start = new Date(); start.setMinutes(0, 0, 0); start.setHours(start.getHours() + 1);
  const [von, setVon] = useState(lokal(start));
  const [dauer, setDauer] = useState(g.minuten);
  const [menge, setMenge] = useState(1);
  const [bid, setBid] = useState<string | null>(null);
  const [buchungen, setBuchungen] = useState<Buchung[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!can('tco.platzbuchung:edit')) return;
    api.get<{ einzel: Buchung[] }>(`${TCO}/platz/meine?zeitraum=kommend`).then((r) => setBuchungen(r.einzel.filter((b) => b.status !== '2'))).catch(() => setBuchungen([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const zuBuchung = (b: Buchung | undefined) => {
    if (!b) { setBid(null); return; }
    setBid(b.bid); setVon(`${b.datum}T${b.von}`);
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    setDauer(Math.max(15, m(b.bis) - m(b.von)));
  };
  async function senden() {
    setBusy(true); setError(null);
    try {
      const v = new Date(von);
      const r = await api.post<{ text: string }>(`${V}/reservieren`, { gegenstand_id: g.id, menge, von: v.toISOString(), bis: new Date(v.getTime() + dauer * 60_000).toISOString(), bid });
      toast(r.text, 6000); onClose(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText={`Reservieren: ${g.bezeichnung}`} onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={senden}>Reservieren</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {buchungen.length > 0 && <>
          <Label showColon>Zu meiner Platzbuchung</Label>
          <Select onChange={(e) => zuBuchung(buchungen.find((b) => b.bid === (e.detail.selectedOption as HTMLElement).dataset.b))}>
            <Option data-b="" selected={!bid}>– frei wählen –</Option>
            {buchungen.map((b) => <Option key={b.bid + b.datum} data-b={b.bid} selected={bid === b.bid}>{b.datum.split('-').reverse().join('.')} {b.von}–{b.bis} · {b.platz}</Option>)}
          </Select>
        </>}
        <Label showColon required>Beginn</Label>
        <DateTimePicker value={von} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" onChange={(e) => { setVon(e.detail.value); setBid(null); }} />
        <Label showColon required>Dauer (Minuten)</Label>
        <StepInput value={dauer} min={15} max={10080} step={15} onChange={(e) => setDauer(Number(e.target.value))} />
        {g.anzahl > 1 && <>
          <Label showColon required>Stück</Label>
          <StepInput value={menge} min={1} max={g.anzahl} onChange={(e) => setMenge(Number(e.target.value))} />
        </>}
        <Text className="portal-muted portal-small">{preisText(g.preis)}{g.preis && g.preis > 0 ? ' – kommt nach der Rückgabe auf deine Hallenrechnung' : ''}. Abholen ab 30 Minuten vor Beginn per QR-Code am Gegenstand{g.ablageort ? ` (${g.ablageort})` : ''}.</Text>
      </div>
    </Dialog>, document.body);
}

function RueckgabeDialog({ id, titel, verwalter, onClose }: { id: number; titel: string; verwalter?: boolean; onClose: (ok: boolean) => void }) {
  const [zustand, setZustand] = useState<'OK' | 'DEFEKT'>('OK');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function senden() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(verwalter ? `${V}/reservierung/${id}/zurueck` : `${V}/meine/${id}/zurueck`, { zustand, beschreibung: text || null });
      toast(r.text, 7000); onClose(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText={`Zurückgeben: ${titel}`} onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={senden}>Zurückgeben</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <RadioButton name={`z${id}`} text="Alles in Ordnung" checked={zustand === 'OK'} onChange={() => setZustand('OK')} />
        <RadioButton name={`z${id}`} text="Defekt" checked={zustand === 'DEFEKT'} onChange={() => setZustand('DEFEKT')} />
        {zustand === 'DEFEKT' && <>
          <Label showColon required>Was ist defekt?</Label>
          <TextArea rows={3} maxlength={1000} value={text} onInput={(e) => setText(e.target.value)} />
          <Text className="portal-muted portal-small">Es entsteht eine Schadensmeldung; bis sie erledigt ist, kann niemand den Gegenstand ausleihen.</Text>
        </>}
      </div>
    </Dialog>, document.body);
}

interface VRes { id: number; menge: number; von: string; bis: string; status: string; status_text: string; zustand: string | null; rgnr: string | null; name: string; bid: string | null; nummer: string; bezeichnung: string; ueberfaellig: boolean; verlauf: { am: string; von: string; text: string }[] }
function Verwaltung({ edit, onRueck, onFehler, onGeaendert }: { edit: boolean; onRueck: (id: number, titel: string) => void; onFehler: (t: string) => void; onGeaendert: () => void }) {
  const [l, setL] = useState<VRes[] | null>(null);
  const [offen, setOffen] = useState<number | null>(null);
  useEffect(() => { api.get<{ reservierungen: VRes[] }>(`${V}/verwaltung`).then((r) => setL(r.reservierungen)).catch((e) => onFehler((e as Error).message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null;
  return (
    <Section title="Verwaltung: alle Reservierungen und Ausleihen" count={l.length} einklappbar anfangsOffen={new URLSearchParams(window.location.search).has('verwaltung')}>
      <div style={{ display: 'grid', gap: '0.35rem' }}>
        {l.map((r) => (
          <div key={r.id}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 14rem' }}><strong>{r.bezeichnung}</strong>{r.menge > 1 ? ` (${r.menge})` : ''} · {r.name}</span>
              <span>{z(r.von)} – {uhr(r.bis)}</span>
              <ObjectStatus state={r.ueberfaellig ? 'Negative' : STATE[r.status]}>{r.ueberfaellig ? 'überfällig' : r.status_text}</ObjectStatus>
              {r.rgnr && <span className="portal-small">Rechnung {r.rgnr}</span>}
              {edit && r.status === 'AUSGELIEHEN' && <Button design="Transparent" icon="inbox" onClick={() => onRueck(r.id, `${r.bezeichnung} von ${r.name}`)}>Rückgabe</Button>}
              {edit && r.status === 'RESERVIERT' && <Button design="Transparent" onClick={async () => {
                try { toast((await api.del<{ text: string }>(`${V}/reservierung/${r.id}`)).text); onGeaendert(); } catch (e) { onFehler((e as Error).message); }
              }}>Stornieren</Button>}
              <Button design="Transparent" icon="history" tooltip="Verlauf" accessibleName="Verlauf" onClick={() => setOffen(offen === r.id ? null : r.id)} />
            </div>
            {offen === r.id && r.verlauf.map((v, i) => <div key={i} className="portal-small" style={{ marginLeft: '1rem' }}><span className="portal-muted">{z(v.am)} · {v.von}:</span> {v.text}</div>)}
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Inventar → Gegenstand: Verleih an Mitglieder einstellen (ausleihbar, Produkt, Standarddauer, Ablageort, QR-Code, Sperre) */
export function VerleihEinstellung({ id, edit, onQr }: { id: number; edit: boolean; onQr: (url: string) => void }) {
  const [d, setD] = useState<{ ausleihbar: boolean; prod_key: string | null; minuten: number; ablageort: string | null; gesperrt: boolean; meldung: string | null; produkte: { prod_key: string; text: string; preis: number | null }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<NonNullable<typeof d>>(`${V}/gegenstand/${id}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  async function sichern() {
    try { toast((await api.put<{ text: string }>(`${V}/gegenstand/${id}`, { ausleihbar: d!.ausleihbar, prod_key: d!.prod_key, minuten: d!.minuten, ablageort: d!.ablageort })).text); setError(null); laden(); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <Section title="Verleih an Mitglieder">
      <div className="portal-bk__form" style={{ maxWidth: '36rem' }}>
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {d.gesperrt && (
          <MessageStrip design="Critical" hideCloseButton>
            Für den Verleih gesperrt{d.meldung ? ` bis zur Erledigung der Schadensmeldung ${d.meldung}` : ' (defekt zurückgegeben)'}.
            {edit && <Button design="Transparent" onClick={async () => { toast((await api.post<{ text: string }>(`${V}/gegenstand/${id}/entsperren`)).text); laden(); }}>Sperre aufheben</Button>}
          </MessageStrip>
        )}
        <Select disabled={!edit} accessibleName="ausleihbar" onChange={(e) => setD({ ...d, ausleihbar: (e.detail.selectedOption as HTMLElement).dataset.a === '1' })}>
          <Option data-a="0" selected={!d.ausleihbar}>nicht für Mitglieder ausleihbar</Option>
          <Option data-a="1" selected={d.ausleihbar}>für Mitglieder ausleihbar</Option>
        </Select>
        {d.ausleihbar && <>
          <Label showColon required>Produkt (Preis je Ausleihe, 0 = kostenlos)</Label>
          <Select disabled={!edit} onChange={(e) => setD({ ...d, prod_key: (e.detail.selectedOption as HTMLElement).dataset.p || null })}>
            <Option data-p="" selected={!d.prod_key}>Bitte wählen …</Option>
            {d.produkte.map((p) => <Option key={p.prod_key} data-p={p.prod_key} selected={d.prod_key === p.prod_key}>{p.prod_key} {p.text}{p.preis != null ? ` (${eur(p.preis)})` : ''}</Option>)}
          </Select>
          <Label showColon>Standarddauer der Reservierung (Minuten)</Label>
          <StepInput disabled={!edit} value={d.minuten} min={15} max={10080} step={15} onChange={(e) => setD({ ...d, minuten: Number(e.target.value) })} />
          <Label showColon>Ablageort (wo man ihn abholt)</Label>
          <Input disabled={!edit} value={d.ablageort ?? ''} maxlength={120} placeholder="z. B. Geräteraum Halle" onInput={(e) => setD({ ...d, ablageort: e.target.value })} />
        </>}
        {edit && (
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <Button design="Emphasized" onClick={sichern}>Verleih sichern</Button>
            {d.ausleihbar && <Button icon="qr-code" onClick={() => onQr(`${V}/qr.pdf?id=${id}`)}>QR-Code drucken</Button>}
          </div>
        )}
      </div>
    </Section>
  );
}
