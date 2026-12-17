import { useEffect, useState } from 'react';
import { Button, Input, Label, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Vereinskalender – Fahrgemeinschaften (Issue #807): bei Auswärtsspielen automatisch, sonst per Schalter der Pflege.
 * Fahrer bieten Plätze an, Mitfahrer tragen sich ein; Mannschaftsführer sehen Zugesagte ohne Mitfahrt und ordnen sie zu.
 */
const K = `${TCO}/kalender`;

interface Fahrt {
  id: number; fahrer_adrnr: string; fahrer: string; plaetze: number; frei: number; abfahrt: string | null; treffpunkt: string; notiz: string | null;
  mitfahrer: { adrnr: string; name: string }[]; eigen: boolean;
}
interface Daten {
  aktiv: boolean; automatisch: boolean; fahrten: Fahrt[]; ohne: { adrnr: string; name: string }[];
  ich: { adrnr: string | null; fahrer: boolean; mitfahrt: number | null }; verwalten: boolean;
}
interface Form { plaetze: string; abfahrt: string; treffpunkt: string; notiz: string }

export function Fahrgemeinschaft({ id, pflege, onError }: { id: number; pflege: boolean; onError: (t: string) => void }) {
  const [d, setD] = useState<Daten | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<Daten>(`${K}/${id}/fahrten`).then(setD).catch(() => setD(null));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true);
    try { const r = await fn(); if (r?.text) toast(r.text, 4000); danach?.(); await laden(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  if (!d) return null;
  const schalter = (an: boolean | null) => lauf(() => api.put<{ text: string }>(`${K}/${id}/fahrgemeinschaft`, { an }));
  if (!d.aktiv) {
    return pflege ? (
      <section>
        <Label showColon>Fahrgemeinschaft</Label>
        <div><Button design="Transparent" icon="car-rental" disabled={busy} onClick={() => schalter(true)}>Fahrgemeinschaft anbieten</Button></div>
      </section>
    ) : null;
  }
  const eigene = d.fahrten.find((f) => f.eigen);
  const oeffnen = () => setForm(eigene
    ? { plaetze: String(eigene.plaetze), abfahrt: eigene.abfahrt ?? '', treffpunkt: eigene.treffpunkt, notiz: eigene.notiz ?? '' }
    : { plaetze: '3', abfahrt: '', treffpunkt: 'Clubhaus', notiz: '' });
  const sichern = () => form && lauf(() => api.put<{ text: string }>(`${K}/${id}/fahrten/ich`, {
    plaetze: Number(form.plaetze) || 1, abfahrt: form.abfahrt || null, treffpunkt: form.treffpunkt, notiz: form.notiz || null,
  }), () => setForm(null));
  const mit = (fid: number, dabei: boolean, adrnr?: string) => lauf(() => api.post<{ text: string }>(`${K}/${id}/fahrten/${fid}`, { dabei, ...(adrnr ? { adrnr } : {}) }));
  const freiGesamt = d.fahrten.reduce((s, f) => s + f.frei, 0);
  return (
    <section>
      <Label showColon>Fahrgemeinschaft</Label>
      {d.fahrten.length === 0 && <Text className="portal-muted">Noch kein Fahrer – wer fährt, bietet hier Plätze an.</Text>}
      <div style={{ display: 'grid', gap: '0.4rem', marginTop: '0.25rem' }}>
        {d.fahrten.map((f) => (
          <div key={f.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 14rem' }}>
              <strong>{f.fahrer}</strong>{f.abfahrt ? ` · ${f.abfahrt} Uhr` : ''} · ab {f.treffpunkt}
              <div className="portal-muted portal-small">
                {f.mitfahrer.length ? `Mit: ${f.mitfahrer.map((m) => m.name).join(', ')}` : 'noch keine Mitfahrer'}{f.notiz ? ` · ${f.notiz}` : ''}
              </div>
            </div>
            <ObjectStatus state={f.frei ? 'Positive' : 'Critical'}>{f.frei ? `${f.frei} frei` : 'voll'}</ObjectStatus>
            {f.eigen
              ? <>
                  <Button design="Transparent" icon="edit" disabled={busy} onClick={oeffnen}>Ändern</Button>
                  <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.del<{ text: string }>(`${K}/${id}/fahrten/${f.id}`))}>Zurückziehen</Button>
                </>
              : d.ich.adrnr && !d.ich.fahrer && (d.ich.mitfahrt === f.id
                ? <Button design="Transparent" disabled={busy} onClick={() => mit(f.id, false)}>Austragen</Button>
                : <Button disabled={busy || !f.frei} onClick={() => mit(f.id, true)}>Mitfahren</Button>)}
            {!f.eigen && d.verwalten && (
              <Button design="Transparent" icon="delete" tooltip="Fahrt zurückziehen (Mitfahrer werden benachrichtigt)" accessibleName="Fahrt zurückziehen"
                      disabled={busy} onClick={() => lauf(() => api.del<{ text: string }>(`${K}/${id}/fahrten/${f.id}`))} />
            )}
          </div>
        ))}
      </div>

      {form ? (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end', marginTop: '0.5rem' }}>
          <div><Label>Freie Plätze</Label><Input type="Number" value={form.plaetze} style={{ width: '5rem' }} onInput={(x) => setForm({ ...form, plaetze: x.target.value })} /></div>
          <div><Label>Abfahrt</Label><Input value={form.abfahrt} maxlength={5} placeholder="HH:MM" style={{ width: '6rem' }} onInput={(x) => setForm({ ...form, abfahrt: x.target.value })} /></div>
          <div style={{ flex: '1 1 10rem' }}><Label>Treffpunkt</Label><Input value={form.treffpunkt} maxlength={120} style={{ width: '100%' }} onInput={(x) => setForm({ ...form, treffpunkt: x.target.value })} /></div>
          <div style={{ flex: '2 1 12rem' }}><Label>Notiz</Label><Input value={form.notiz} maxlength={300} placeholder="z. B. Kombi, Taschen passen" style={{ width: '100%' }} onInput={(x) => setForm({ ...form, notiz: x.target.value })} /></div>
          <Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button>
          <Button design="Transparent" onClick={() => setForm(null)}>Abbrechen</Button>
        </div>
      ) : d.ich.adrnr && !eigene && (
        <Button design="Transparent" icon="car-rental" style={{ marginTop: '0.25rem' }} disabled={busy} onClick={oeffnen}>Ich fahre</Button>
      )}

      {d.verwalten && d.ohne.length > 0 && (
        <div style={{ marginTop: '0.5rem' }}>
          <Label showColon>Zugesagt, noch ohne Mitfahrt</Label>
          <div style={{ display: 'grid', gap: '0.3rem' }}>
            {d.ohne.map((o) => (
              <div key={o.adrnr} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 10rem' }}>{o.name}</span>
                <Select accessibleName={`Fahrer für ${o.name}`} style={{ width: '14rem' }} disabled={busy || !freiGesamt}
                        onChange={(x) => { const fid = Number((x.detail.selectedOption as HTMLElement).dataset.f); if (fid) mit(fid, true, o.adrnr); }}>
                  <Option data-f="0">{freiGesamt ? 'Fahrer zuordnen …' : 'keine Plätze frei'}</Option>
                  {d.fahrten.filter((f) => f.frei).map((f) => <Option key={f.id} data-f={String(f.id)}>{f.fahrer} ({f.frei} frei)</Option>)}
                </Select>
              </div>
            ))}
          </div>
        </div>
      )}
      {pflege && (
        <div style={{ marginTop: '0.25rem' }}>
          {d.automatisch
            ? <Button design="Transparent" disabled={busy} onClick={() => schalter(false)}>Fahrgemeinschaft ausschalten</Button>
            : <Button design="Transparent" disabled={busy} onClick={() => schalter(null)}>Automatisch (nur Auswärtsspiele)</Button>}
        </div>
      )}
    </section>
  );
}
