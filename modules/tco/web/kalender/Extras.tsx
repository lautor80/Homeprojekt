import { useEffect, useState } from 'react';
import { Button, CheckBox, Input, Label, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Vereinskalender – Bausteine des Veranstaltungsdialogs:
 *  - Helferplan: Aufgaben bzw. Schichten mit der Zahl der gesuchten Helfer; Mitglieder tragen sich ein und aus,
 *    die Pflege legt die Aufgaben an.
 *  - Gebuehren: Stand der Teilnahmegebühren; mit dem Recht der Sollstellung als Forderungen stellen und zurücknehmen.
 */
const K = `${TCO}/kalender`;
const euro = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

interface Aufgabe { id: number; titel: string; zeit: string | null; anzahl: number; besetzt: number; namen: string[]; ich: boolean; helfer: { adrnr: string; name: string }[] }
interface HelferDaten { aufgaben: Aufgabe[]; pflege: boolean; mitglied: boolean }
interface Zeile { id: number | null; titel: string; zeit: string; anzahl: string }

export function Helferplan({ id, onError }: { id: number; onError: (t: string) => void }) {
  const [d, setD] = useState<HelferDaten | null>(null);
  const [plan, setPlan] = useState<Zeile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<HelferDaten>(`${K}/${id}/helfer`).then(setD).catch(() => setD(null));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true);
    try { const r = await fn(); if (r?.text) toast(r.text, 4000); danach?.(); await laden(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  if (!d || (!d.aufgaben.length && !d.pflege)) return null;
  const bearbeiten = () => setPlan(d.aufgaben.length
    ? d.aufgaben.map((a) => ({ id: a.id, titel: a.titel, zeit: a.zeit ?? '', anzahl: String(a.anzahl) }))
    : [{ id: null, titel: '', zeit: '', anzahl: '1' }]);
  const setze = (i: number, w: Partial<Zeile>) => setPlan((p) => (p ?? []).map((z, j) => (j === i ? { ...z, ...w } : z)));
  const sichern = () => lauf(() => api.put<{ text: string }>(`${K}/${id}/helfer`, {
    aufgaben: (plan ?? []).filter((z) => z.titel.trim()).map((z) => ({ id: z.id, titel: z.titel, zeit: z.zeit || null, anzahl: Number(z.anzahl) || 1 })),
  }), () => setPlan(null));
  return (
    <section>
      <Label showColon>Helferplan</Label>
      {plan ? (
        <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.25rem' }}>
          {plan.map((z, i) => (
            <div key={i} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <Input value={z.titel} maxlength={120} placeholder="Aufgabe, z. B. Grill" accessibleName="Aufgabe" style={{ flex: '2 1 12rem' }} onInput={(x) => setze(i, { titel: x.target.value })} />
              <Input value={z.zeit} maxlength={60} placeholder="Zeit, z. B. 14–16 Uhr" accessibleName="Zeit" style={{ flex: '1 1 8rem' }} onInput={(x) => setze(i, { zeit: x.target.value })} />
              <Input type="Number" value={z.anzahl} accessibleName="Gesuchte Helfer" title="Gesuchte Helfer" style={{ width: '5rem' }} onInput={(x) => setze(i, { anzahl: x.target.value })} />
              <Button design="Transparent" icon="delete" tooltip="Aufgabe entfernen (samt Einträgen)" accessibleName="Aufgabe entfernen" onClick={() => setPlan(plan.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button icon="add" onClick={() => setPlan([...plan, { id: null, titel: '', zeit: '', anzahl: '1' }])}>Aufgabe</Button>
            <Button design="Emphasized" disabled={busy} onClick={sichern}>Helferplan sichern</Button>
            <Button design="Transparent" onClick={() => setPlan(null)}>Abbrechen</Button>
          </div>
        </div>
      ) : (
        <>
          {d.aufgaben.length === 0 && <Text className="portal-muted">Noch keine Aufgaben angelegt.</Text>}
          <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.25rem' }}>
            {d.aufgaben.map((a) => (
              <div key={a.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 14rem' }}>
                  <strong>{a.titel}</strong>{a.zeit ? ` · ${a.zeit}` : ''}
                  <div className="portal-muted portal-small">{a.namen.length ? a.namen.join(', ') : a.besetzt ? `${a.besetzt} eingetragen` : 'noch niemand'}</div>
                </div>
                <ObjectStatus state={a.besetzt >= a.anzahl ? 'Positive' : 'Critical'}>{a.besetzt} von {a.anzahl}</ObjectStatus>
                {d.mitglied && (a.ich
                  ? <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${K}/${id}/helfer/${a.id}`, { dabei: false }))}>Austragen</Button>
                  : <Button disabled={busy || a.besetzt >= a.anzahl} onClick={() => lauf(() => api.post<{ text: string }>(`${K}/${id}/helfer/${a.id}`, { dabei: true }))}>Ich helfe</Button>)}
              </div>
            ))}
          </div>
          {d.pflege && <Button design="Transparent" icon="edit" style={{ marginTop: '0.25rem' }} onClick={bearbeiten}>{d.aufgaben.length ? 'Helferplan bearbeiten' : 'Helferplan anlegen'}</Button>}
        </>
      )}
    </section>
  );
}

interface GebZeile { adrnr: string; name: string; personen: number; betrag: number; status: string; status_text: string; forderung_id: number | null; gestellt: number | null; abweichend: boolean }
interface GebDaten { gebuehr: number | null; konto: string | null; anmeldung_laeuft: boolean; zeilen: GebZeile[]; neu: number; neu_betrag: number; abrechnen: boolean }

export function Gebuehren({ id, onError }: { id: number; onError: (t: string) => void }) {
  const [d, setD] = useState<GebDaten | null>(null);
  const [trotzdem, setTrotzdem] = useState(false);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<GebDaten>(`${K}/${id}/gebuehren`).then(setD).catch(() => setD(null));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true);
    try { const r = await fn(); if (r?.text) toast(r.text, 6000); await laden(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  if (!d || !d.gebuehr) return null;
  const gestellt = d.zeilen.filter((z) => z.status !== 'NEU');
  return (
    <section>
      <Label showColon>Teilnahmegebühr ({euro(d.gebuehr)} je Person)</Label>
      {!d.konto && <MessageStrip design="Critical" hideCloseButton>Für die Gebühr ist kein Erlöskonto festgelegt – bitte in der Veranstaltung eintragen.</MessageStrip>}
      <Text className="portal-muted">
        {d.neu ? `${d.neu} Zusage${d.neu === 1 ? '' : 'n'} ohne Forderung (${euro(d.neu_betrag)}).` : 'Für alle Zusagen ist die Gebühr gestellt.'}
        {gestellt.length ? ` Gestellt: ${gestellt.length}.` : ''} Eingezogen wird mit der nächsten Sollstellung („Sonstige Forderungen“).
      </Text>
      {gestellt.length > 0 && (
        <div style={{ display: 'grid', gap: '0.25rem', marginTop: '0.25rem' }}>
          {gestellt.map((z) => (
            <div key={z.adrnr} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 12rem' }}>{z.name}{z.personen > 1 ? ` (${z.personen} Personen)` : ''}</span>
              <span>{z.gestellt === null ? '' : euro(z.gestellt)}</span>
              <ObjectStatus state={z.abweichend ? 'Critical' : z.status === 'BEZAHLT' ? 'Positive' : 'Information'}>{z.status_text}{z.abweichend && z.status !== 'ENTFAELLT' ? ` – heute ${euro(z.betrag)}` : ''}</ObjectStatus>
              {d.abrechnen && (z.status === 'GESTELLT' || z.status === 'ENTFAELLT') && z.forderung_id !== null && (
                <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${K}/${id}/gebuehren/${z.forderung_id}/zuruecknehmen`, {}))}>Zurücknehmen</Button>
              )}
            </div>
          ))}
        </div>
      )}
      {d.abrechnen && d.neu > 0 && d.konto && (
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.35rem' }}>
          {d.anmeldung_laeuft && <CheckBox text="Die Anmeldung läuft noch – trotzdem jetzt stellen" checked={trotzdem} onChange={(x) => setTrotzdem(x.target.checked)} />}
          <Button disabled={busy || (d.anmeldung_laeuft && !trotzdem)} onClick={() => lauf(() => api.post<{ text: string }>(`${K}/${id}/gebuehren`, { bestaetigt: trotzdem }))}>
            {d.neu} Gebühr{d.neu === 1 ? '' : 'en'} stellen ({euro(d.neu_betrag)})
          </Button>
        </div>
      )}
    </section>
  );
}
