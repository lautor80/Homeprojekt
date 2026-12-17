import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, ComboBox, ComboBoxItem, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { fotoVerkleinern, zeitpunkt, type Foto } from '../instandhaltung/foto';

/**
 * App „Fundsachen“ (Issue #808): Fundliste für Mitglieder mit „Gehört mir“, Fund melden (Foto, Fundort, Ablageort),
 * für Verwalter (Clubwirt, Trainer, Vorstand) zusätzlich Ablageort, Fall übernehmen, Bestätigen, Umlagern, Übergabe, Abschluss.
 */
const F = `${TCO}/fundsachen`;
const FOTO = (id: number) => `/api/m/tco/fundsachen/foto/${id}`;

interface Fund {
  id: number; nummer: string; beschreibung: string; fundort: string; fund_datum: string; wertsache: boolean; status: string; status_text: string;
  fotos: number[]; frist_ende: string; frist_abgelaufen: boolean; ablage: string | null; ablage_id: number | null; ablage_person: string | null;
  nur_uebergabe: boolean; mein_anspruch: boolean; selbst_abholen: boolean; angefragt: boolean;
  gemeldet_von?: string; gemeldet_am?: string; bearbeiter_name?: string | null; bearbeiter_ich?: boolean; anspruch_name?: string | null;
  abschluss_am?: string | null; abschluss_von?: string | null; empfaenger?: string | null; notiz?: string | null;
}
interface Stamm { fundorte: string[]; ablageorte: { id: number; name: string }[]; frist_tage: number }
interface Cfg { frist_tage: number; foto_frist_tage: number; ablageorte: { id: number | null; name: string; aktiv: boolean }[] }

const STATE: Record<string, 'Information' | 'Critical' | 'Positive' | 'None'> = {
  OFFEN: 'Information', ANGEFRAGT: 'Critical', BESTAETIGT: 'Critical', ZURUECK: 'Positive', GESPENDET: 'None', ENTSORGT: 'None', BESTAND: 'None',
};
const heute = () => new Date().toLocaleDateString('sv-SE');

export function Fundsachen() {
  const [params, setParams] = useSearchParams();
  const [funde, setFunde] = useState<Fund[] | null>(null);
  const [verwalten, setVerwalten] = useState(false);
  const [alle, setAlle] = useState(false);
  const [stamm, setStamm] = useState<Stamm | null>(null);
  const [suche, setSuche] = useState('');
  const [ort, setOrt] = useState('');
  const [melden, setMelden] = useState(false);
  const [cfg, setCfg] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const detail = Number(params.get('id')) || null;

  const laden = async () => {
    try {
      const l = await api.get<{ funde: Fund[]; verwalten: boolean }>(`${F}/liste`);
      setVerwalten(l.verwalten);
      setFunde(alle && l.verwalten ? (await api.get<{ funde: Fund[] }>(`${F}?alle=1`)).funde : l.funde);
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { laden(); }, [alle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get<Stamm>(`${F}/stamm`).then(setStamm).catch(() => setStamm(null)); }, [cfg]);

  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const oeffnen = (id: number | null) => { const p = new URLSearchParams(params); if (id) p.set('id', String(id)); else p.delete('id'); setParams(p, { replace: true }); };

  const s = suche.trim().toLowerCase();
  const liste = (funde ?? []).filter((f) => (!ort || f.fundort === ort) && (!s || `${f.nummer} ${f.beschreibung} ${f.fundort}`.toLowerCase().includes(s)));
  const orte = [...new Set((funde ?? []).map((f) => f.fundort))].sort();

  return (
    <AppPage title="Fundsachen" subtitle="Etwas verloren? Hier liegt, was im Verein gefunden wurde. Etwas gefunden? Mit Foto melden."
             actions={<>
               {verwalten && <Button icon="action-settings" design="Transparent" onClick={() => setCfg(true)}>Einstellungen</Button>}
               <Button icon="camera" design="Emphasized" onClick={() => setMelden(true)}>Fund melden</Button>
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.75rem' }}>
        <Input placeholder="Suchen …" icon={null} value={suche} accessibleName="Suchen" style={{ width: 'min(18rem, 100%)' }} onInput={(e) => setSuche(e.target.value)} />
        <Select accessibleName="Fundort" style={{ width: 'min(14rem, 100%)' }} onChange={(e) => setOrt((e.detail.selectedOption as HTMLElement).dataset.o ?? '')}>
          <Option data-o="" selected={!ort}>Alle Fundorte</Option>
          {orte.map((o) => <Option key={o} data-o={o} selected={o === ort}>{o}</Option>)}
        </Select>
        {verwalten && <CheckBox text="Auch abgeschlossene" checked={alle} onChange={(e) => setAlle(e.target.checked)} />}
      </div>
      {!funde ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : liste.length === 0 ? (
        <Text className="portal-muted">{funde.length ? 'Nichts gefunden.' : 'Zurzeit liegen keine Fundsachen im Verein.'}</Text>
      ) : (
        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))' }}>
          {liste.map((f) => (
            <div key={f.id} className="portal-karte" style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.75rem', display: 'grid', gap: '0.4rem', alignContent: 'start' }}>
              {f.fotos.length > 0 && (
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  {f.fotos.map((x) => <a key={x} href={FOTO(x)} target="_blank" rel="noreferrer"><img src={FOTO(x)} alt={`Foto ${f.beschreibung}`} style={{ width: '4.5rem', height: '4.5rem', objectFit: 'cover', borderRadius: '0.35rem' }} /></a>)}
                </div>
              )}
              <strong>{f.beschreibung}</strong>
              <span className="portal-muted portal-small">{f.nummer} · {f.fundort} · gefunden {dat(f.fund_datum)}{f.wertsache ? ' · Wertsache' : ''}</span>
              <ObjectStatus state={STATE[f.status] ?? 'None'}>{f.mein_anspruch && f.status === 'ANGEFRAGT' ? 'Deine Meldung wird geprüft' : f.status_text}</ObjectStatus>
              {f.ablage && <span>Liegt: <b>{f.ablage}</b></span>}
              {f.mein_anspruch && f.status === 'BESTAETIGT' && f.nur_uebergabe && <Text>Ein Verantwortlicher übergibt dir die Sache – bitte absprechen.</Text>}
              {verwalten && f.bearbeiter_name && <span className="portal-muted portal-small">übernommen von {f.bearbeiter_name}</span>}
              {verwalten && f.status === 'OFFEN' && f.frist_abgelaufen && <ObjectStatus state="Critical">Frist abgelaufen ({dat(f.frist_ende)})</ObjectStatus>}
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {f.status === 'OFFEN' && <Button disabled={busy} onClick={() => lauf(() => api.post(`${F}/${f.id}/meins`, {}))}>Gehört mir</Button>}
                {f.selbst_abholen && <Button design="Emphasized" disabled={busy} onClick={() => lauf(() => api.post(`${F}/${f.id}/abgeholt`, {}))}>Abgeholt</Button>}
                {f.mein_anspruch && ['ANGEFRAGT', 'BESTAETIGT'].includes(f.status) && (
                  <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.del(`${F}/${f.id}/meins`))}>Doch nicht meins</Button>
                )}
                {verwalten && <Button design="Transparent" icon="edit" onClick={() => oeffnen(f.id)}>Bearbeiten</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {melden && stamm && <MeldenDialog stamm={stamm} onClose={(neu) => { setMelden(false); if (neu) laden(); }} />}
      {cfg && <CfgDialog onClose={() => setCfg(false)} />}
      {verwalten && detail && stamm && <DetailDialog id={detail} stamm={stamm} onClose={() => { oeffnen(null); laden(); }} />}
    </AppPage>
  );
}

function AblageWahl({ stamm, id, person, onChange }: { stamm: Stamm; id: number | null; person: string | null; onChange: (a: { ablage_id: number | null; ablage_person: string | null }) => void }) {
  const beiPerson = person !== null;
  return (
    <>
      <Select accessibleName="Ablageort" onChange={(e) => {
        const k = (e.detail.selectedOption as HTMLElement).dataset.k ?? '';
        onChange(k === 'P' ? { ablage_id: null, ablage_person: '' } : { ablage_id: Number(k) || null, ablage_person: null });
      }}>
        <Option data-k="" selected={!id && !beiPerson}>Bitte wählen …</Option>
        {stamm.ablageorte.map((o) => <Option key={o.id} data-k={String(o.id)} selected={!beiPerson && id === o.id}>{o.name}</Option>)}
        <Option data-k="P" selected={beiPerson}>bei Person …</Option>
      </Select>
      {beiPerson && <Input value={person ?? ''} maxlength={120} placeholder="Name, z. B. Clubwirt" accessibleName="bei Person" onInput={(e) => onChange({ ablage_id: null, ablage_person: e.target.value })} />}
    </>
  );
}

function MeldenDialog({ stamm, onClose }: { stamm: Stamm; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({ beschreibung: '', fundort: '', fund_datum: heute(), wertsache: false, ablage_id: null as number | null, ablage_person: null as string | null });
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const datei = useRef<HTMLInputElement>(null);
  async function fotosWaehlen(l: FileList | null) {
    if (!l?.length) return;
    try { const neu: Foto[] = []; for (const x of Array.from(l).slice(0, 3 - fotos.length)) neu.push(await fotoVerkleinern(x)); setFotos([...fotos, ...neu]); }
    catch (e) { setError((e as Error).message); }
    if (datei.current) datei.current.value = '';
  }
  async function senden() {
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string }>(F, { ...f, fotos }); toast(r.text, 5000); onClose(true); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText="Fund melden" onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy} onClick={senden}>Melden</Button>
              <Button onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Label showColon>Fotos (höchstens 3)</Label>
        <input ref={datei} type="file" accept="image/*" capture="environment" multiple style={{ display: 'none' }} onChange={(e) => fotosWaehlen(e.target.files)} />
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {fotos.map((x, i) => (
            <div key={i} style={{ position: 'relative' }}>
              <img src={x.data} alt={x.name} style={{ width: '4.5rem', height: '4.5rem', objectFit: 'cover', borderRadius: '0.35rem' }} />
              <Button design="Transparent" icon="decline" tooltip="Foto entfernen" style={{ position: 'absolute', top: 0, right: 0 }} onClick={() => setFotos(fotos.filter((_, j) => j !== i))} />
            </div>
          ))}
          {fotos.length < 3 && <Button icon="camera" onClick={() => datei.current?.click()}>Foto aufnehmen / wählen</Button>}
        </div>
        <Label showColon required>Was wurde gefunden?</Label>
        <TextArea rows={2} maxlength={500} value={f.beschreibung} placeholder="z. B. blaue Trinkflasche, Schläger Wilson" onInput={(e) => setF({ ...f, beschreibung: e.target.value })} />
        <Label showColon required>Fundort</Label>
        <ComboBox value={f.fundort} placeholder="z. B. Clubhaus, Platz 3, Umkleide" onInput={(e) => setF({ ...f, fundort: e.target.value })} onChange={(e) => setF({ ...f, fundort: e.target.value })}>
          {stamm.fundorte.map((o) => <ComboBoxItem key={o} text={o} />)}
        </ComboBox>
        <Label showColon required>Funddatum</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.fund_datum} maxDate={heute()} onChange={(e) => setF({ ...f, fund_datum: e.detail.value })} />
        <Label showColon required>Wo liegt die Sache jetzt?</Label>
        <AblageWahl stamm={stamm} id={f.ablage_id} person={f.ablage_person} onChange={(a) => setF({ ...f, ...a })} />
        <CheckBox text="Wertsache (Schlüssel, Schmuck, Geldbörse …) – nur über einen Verantwortlichen zurückgeben" checked={f.wertsache} onChange={(e) => setF({ ...f, wertsache: e.target.checked })} wrappingType="Normal" />
        <Text className="portal-muted portal-small">Bitte keine Personen fotografieren. Der Ablageort ist nur für die Verantwortlichen sichtbar.</Text>
      </div>
    </Dialog>, document.body);
}

function DetailDialog({ id, stamm, onClose }: { id: number; stamm: Stamm; onClose: () => void }) {
  const [d, setD] = useState<{ fund: Fund; historie: { am: string; von: string; aktion: string; text: string }[] } | null>(null);
  const [f, setF] = useState({ beschreibung: '', fundort: '', wertsache: false, notiz: '' });
  const [ablage, setAblage] = useState<{ ablage_id: number | null; ablage_person: string | null }>({ ablage_id: null, ablage_person: null });
  const [empfaenger, setEmpfaenger] = useState('');
  const [grund, setGrund] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<NonNullable<typeof d>>(`${F}/${id}`).then((x) => {
    setD(x); setF({ beschreibung: x.fund.beschreibung, fundort: x.fund.fundort, wertsache: x.fund.wertsache, notiz: x.fund.notiz ?? '' });
    setAblage({ ablage_id: x.fund.ablage_id, ablage_person: x.fund.ablage_person });
  }).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const x = d?.fund;
  const offen = !!x && ['OFFEN', 'ANGEFRAGT', 'BESTAETIGT'].includes(x.status);
  return createPortal(
    <Dialog open headerText={x ? `${x.nummer} – ${x.beschreibung}` : 'Fundsache'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              {offen && <Button design="Emphasized" disabled={busy} onClick={() => lauf(() => api.put(`${F}/${id}`, f))}>Sichern</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {!x ? <BusyIndicator active /> : (
        <div className="portal-bk__form">
          {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <ObjectStatus state={STATE[x.status] ?? 'None'}>{x.status_text}</ObjectStatus>
            <span className="portal-muted portal-small">gemeldet von {x.gemeldet_von} am {zeitpunkt(x.gemeldet_am)} · aufbewahren bis {dat(x.frist_ende)}</span>
          </div>
          {x.fotos.length > 0 && <div style={{ display: 'flex', gap: '0.35rem' }}>{x.fotos.map((p) => <a key={p} href={FOTO(p)} target="_blank" rel="noreferrer"><img src={FOTO(p)} alt="Foto" style={{ width: '5rem', height: '5rem', objectFit: 'cover', borderRadius: '0.35rem' }} /></a>)}</div>}
          {offen && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span>{x.bearbeiter_name ? `Fall: ${x.bearbeiter_name}` : 'Niemand kümmert sich bisher.'}</span>
              {x.bearbeiter_ich
                ? <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/uebernehmen`, { an: false }))}>Fall abgeben</Button>
                : <Button disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/uebernehmen`, { an: true }))}>Fall übernehmen</Button>}
            </div>
          )}
          {x.status === 'ANGEFRAGT' && (
            <MessageStrip design="Critical" hideCloseButton>
              <div style={{ display: 'grid', gap: '0.4rem' }}>
                <span><b>{x.anspruch_name}</b> meldet „Gehört mir“.</span>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Button design="Positive" disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/entscheiden`, { ok: true }))}>Bestätigen</Button>
                  <Input value={grund} placeholder="Grund (optional)" accessibleName="Grund der Ablehnung" onInput={(e) => setGrund(e.target.value)} />
                  <Button design="Negative" disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/entscheiden`, { ok: false, grund }))}>Ablehnen</Button>
                </div>
              </div>
            </MessageStrip>
          )}
          {offen && <>
            <Label showColon>Beschreibung</Label>
            <TextArea rows={2} maxlength={500} value={f.beschreibung} onInput={(e) => setF({ ...f, beschreibung: e.target.value })} />
            <Label showColon>Fundort</Label>
            <Input value={f.fundort} maxlength={120} onInput={(e) => setF({ ...f, fundort: e.target.value })} />
            <CheckBox text="Wertsache" checked={f.wertsache} onChange={(e) => setF({ ...f, wertsache: e.target.checked })} />
            <Label showColon>Notiz (intern)</Label>
            <Input value={f.notiz} maxlength={500} onInput={(e) => setF({ ...f, notiz: e.target.value })} />
            <Label showColon>Liegt jetzt: {x.ablage}</Label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <AblageWahl stamm={stamm} id={ablage.ablage_id} person={ablage.ablage_person} onChange={setAblage} />
              <Button disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/umlagern`, ablage))}>Umlagern</Button>
            </div>
            <Label showColon>Rückgabe bzw. Übergabe</Label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <Input value={empfaenger} placeholder={x.anspruch_name ? `Empfänger (${x.anspruch_name})` : 'Empfänger'} accessibleName="Empfänger" onInput={(e) => setEmpfaenger(e.target.value)} />
              <Button disabled={busy} onClick={() => lauf(() => api.post(`${F}/${id}/zurueck`, { empfaenger: empfaenger || null }))}>Übergeben</Button>
            </div>
            {x.status === 'OFFEN' && (
              <>
                <Label showColon>Nach der Frist ({x.frist_abgelaufen ? 'abgelaufen' : `bis ${dat(x.frist_ende)}`})</Label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {([['GESPENDET', 'Spenden'], ['ENTSORGT', 'Entsorgen'], ['BESTAND', 'Vereinsbestand']] as const).map(([k, t]) => (
                    <Button key={k} disabled={busy || !x.frist_abgelaufen} onClick={() => lauf(() => api.post(`${F}/${id}/abschliessen`, { art: k, notiz: f.notiz || null }))}>{t}</Button>
                  ))}
                </div>
              </>
            )}
          </>}
          {!offen && <Text>{x.status_text}{x.empfaenger ? ` an ${x.empfaenger}` : ''} · {zeitpunkt(x.abschluss_am)} von {x.abschluss_von}{x.notiz ? ` · ${x.notiz}` : ''}</Text>}
          <Label showColon>Verlauf</Label>
          <div style={{ display: 'grid', gap: '0.2rem' }}>
            {d!.historie.map((h, i) => <span key={i} className="portal-small"><span className="portal-muted">{zeitpunkt(h.am)} · {h.von}:</span> {h.text}</span>)}
          </div>
        </div>
      )}
    </Dialog>, document.body);
}

function CfgDialog({ onClose }: { onClose: () => void }) {
  const [c, setC] = useState<Cfg | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Cfg>(`${F}/cfg`).then(setC).catch((e) => setError((e as Error).message)); }, []);
  async function sichern() {
    try { const r = await api.put<{ text: string }>(`${F}/cfg`, c); toast(r.text); onClose(); } catch (e) { setError((e as Error).message); }
  }
  const setOrt = (i: number, w: Partial<Cfg['ablageorte'][number]>) => c && setC({ ...c, ablageorte: c.ablageorte.map((o, j) => (j === i ? { ...o, ...w } : o)) });
  return createPortal(
    <Dialog open headerText="Fundsachen – Einstellungen" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!c} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      {!c ? <BusyIndicator active /> : (
        <div className="portal-bk__form">
          {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
          <Label showColon>Aufbewahrungsfrist (Tage)</Label>
          <Input type="Number" value={String(c.frist_tage)} onInput={(e) => setC({ ...c, frist_tage: Number(e.target.value) })} />
          <Label showColon>Fotos abgeschlossener Funde löschen nach (Tagen)</Label>
          <Input type="Number" value={String(c.foto_frist_tage)} onInput={(e) => setC({ ...c, foto_frist_tage: Number(e.target.value) })} />
          <Label showColon>Ablageorte</Label>
          {c.ablageorte.map((o, i) => (
            <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <Input value={o.name} maxlength={80} accessibleName="Ablageort" style={{ flex: 1 }} onInput={(e) => setOrt(i, { name: e.target.value })} />
              <CheckBox text="aktiv" checked={o.aktiv} onChange={(e) => setOrt(i, { aktiv: e.target.checked })} />
            </div>
          ))}
          <Button icon="add" design="Transparent" onClick={() => setC({ ...c, ablageorte: [...c.ablageorte, { id: null, name: '', aktiv: true }] })}>Ablageort</Button>
        </div>
      )}
    </Dialog>, document.body);
}
