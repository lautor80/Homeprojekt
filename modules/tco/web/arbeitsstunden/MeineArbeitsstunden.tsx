import { useEffect, useState } from 'react';
import { BusyIndicator, Button, DatePicker, Input, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { AS, STATUS_STATE, heute, std, wasText, type Einsatz, type MitgliedStand } from './typen';
import '../haushalt/haushalt.css';
import './arbeitsstunden.css';

/**
 * Mein Bereich → Meine Arbeitsstunden: Stand der Pflicht-Arbeitsstunden des Jahres (Soll, geleistet, Fehlstunden,
 * voraussichtlicher Betrag) und eigene Stunden melden. Der Server ermittelt das Mitglied aus der Anmeldung. Gemeldete
 * Stunden zählen erst, wenn die Verwaltung sie bestätigt hat; bis dahin lässt sich die Meldung zurückziehen.
 * Der Betrag ist eine Vorschau – gebucht wird hier nichts.
 */
interface Daten extends MitgliedStand { mitglied: { adrnr: string; name: string } | null; hinweis: string | null; jahre: number[]; einsaetze: Einsatz[] }

export function MeineArbeitsstunden() {
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ datum: heute(), stunden: '2', taetigkeit: '', einsatz: 0 });
  const laden = (jahr?: number) => api.get<Daten>(`${AS}/meine${jahr ? `?jahr=${jahr}` : ''}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);

  async function tun(fn: () => Promise<Daten & { text?: string }>, danach?: () => void) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r.text) toast(r.text, 4000); setD(r); danach?.(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const z = d?.zeile ?? null;
  const e = d?.einstellung;
  return (
    <AppPage title="Meine Arbeitsstunden" subtitle="Stand der Pflicht-Arbeitsstunden und eigene Stunden melden">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d || !e ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : d.hinweis ? (
        <MessageStrip design="Information" hideCloseButton>{d.hinweis}</MessageStrip>
      ) : (
        <>
          <Section title={`Mein Stand ${d.jahr}`}
                   actions={d.jahre.length > 1 ? (
                     <Select accessibleName="Jahr" style={{ width: '7rem' }} onChange={(ev) => laden(Number((ev.detail.selectedOption as HTMLElement).dataset.j))}>
                       {d.jahre.map((j) => <Option key={j} data-j={j} selected={j === d.jahr}>{j}</Option>)}
                     </Select>
                   ) : undefined}>
            {!z ? <Text className="portal-muted">Für {d.jahr} besteht keine Mitgliedschaft – es fallen keine Arbeitsstunden an.</Text> : (
              <>
                <div className="as-kpis">
                  <div className="as-kpi"><span>Soll</span><b>{std(z.soll)} Std.</b>
                    <small>{z.pflicht === 'PFLICHT' ? (z.monate < 12 ? `anteilig für ${z.monate} von 12 Monaten` : `${std(e.soll)} Std. je Jahr`) : z.pflicht_text}</small></div>
                  <div className="as-kpi"><span>Geleistet (bestätigt)</span><b>{std(z.ist)} Std.</b>
                    {z.projekt > 0 && <small>davon {std(z.projekt)} Std. aus Projekten</small>}</div>
                  <div className="as-kpi"><span>Gemeldet, noch offen</span><b>{std(z.gemeldet)} Std.</b><small>zählt nach der Bestätigung</small></div>
                  <div className="as-kpi"><span>Fehlstunden</span><b>{std(z.fehl)} Std.</b>
                    <small>{z.pflicht !== 'PFLICHT' ? 'keine Pflicht' : z.fehl === 0 ? 'Soll erfüllt' : e.betrag > 0 ? `voraussichtlich ${eur(z.betrag)}` : 'ohne Betrag'}</small></div>
                </div>
                {z.pflicht === 'BEFREIT' && <Text className="portal-muted" style={{ display: 'block', marginTop: '0.75rem' }}>Sie sind für {d.jahr} von den Arbeitsstunden befreit{z.grund ? ` (${z.grund})` : ''}.</Text>}
                {z.pflicht === 'PFLICHT' && z.fehl > 0 && e.betrag > 0 && (
                  <Text className="portal-muted" style={{ display: 'block', marginTop: '0.75rem' }}>
                    Je nicht geleisteter Stunde sind {eur(e.betrag)} vorgesehen. Der Betrag ist eine Vorschau zum heutigen Stand – hier wird nichts gebucht.
                  </Text>
                )}
              </>
            )}
          </Section>
          <Section title="Stunden melden">
            <div className="hh-leiste" style={{ paddingBottom: '0.5rem' }}>
              <label className="hh-feld"><span>Datum</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} maxDate={heute()} onChange={(ev) => setF({ ...f, datum: ev.detail.value })} /></label>
              {d.einsaetze.length > 0 && (
                <label className="hh-feld" style={{ flex: '1 1 12rem' }}><span>Arbeitseinsatz (Vereinskalender)</span>
                  <Select onChange={(ev) => {
                    const id = Number((ev.detail.selectedOption as HTMLElement).dataset.e ?? 0);
                    const einsatz = d.einsaetze.find((x) => x.id === id);
                    setF({ ...f, einsatz: id, datum: einsatz ? einsatz.datum : f.datum });
                  }}>
                    <Option data-e="0" selected={!f.einsatz}>– ohne –</Option>
                    {d.einsaetze.map((x) => <Option key={x.id} data-e={x.id} selected={f.einsatz === x.id}>{dat(x.datum)} {x.titel}</Option>)}
                  </Select></label>
              )}
              <label className="hh-feld"><span>Stunden</span><Input style={{ width: '6rem' }} value={f.stunden} accessibleName="Stunden" onInput={(ev) => setF({ ...f, stunden: ev.target.value })} /></label>
              <label className="hh-feld" style={{ flex: '2 1 14rem' }}><span>Tätigkeit</span><Input style={{ width: '100%' }} value={f.taetigkeit} maxlength={300} placeholder="Was wurde gemacht?" onInput={(ev) => setF({ ...f, taetigkeit: ev.target.value })} /></label>
              <Button design="Emphasized" icon="accept" disabled={busy || !f.stunden.trim() || !f.datum || (!f.taetigkeit.trim() && !f.einsatz)}
                      onClick={() => tun(() => api.post<Daten & { text: string }>(`${AS}/meine`, { datum: f.datum, stunden: f.stunden, taetigkeit: f.taetigkeit, event_id: f.einsatz || null }), () => setF({ ...f, taetigkeit: '', einsatz: 0 }))}>Melden</Button>
            </div>
            <Text className="portal-muted">Die Stunden zählen, sobald die Verwaltung sie bestätigt hat. Stunden aus Projekten melden Sie weiter unter „Meine Zeiten“{e.projektzeiten ? ' – bestätigte Projektstunden werden hier angerechnet' : ''}.</Text>
          </Section>
          <Section title={`Meine Stunden ${d.jahr}`} count={d.stunden.length} flush>
            {d.stunden.length === 0 ? <Empty>Noch keine Stunden gemeldet.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Datum</th><th className="z">Stunden</th><th>Tätigkeit</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {d.stunden.map((s) => (
                      <tr key={s.id}>
                        <td>{dat(s.datum)}</td><td className="z">{std(s.stunden)}</td>
                        <td className="name">{wasText(s)}{s.grund && <small>Begründung: {s.grund}</small>}</td>
                        <td><ObjectStatus state={STATUS_STATE[s.status]}>{s.status_text}</ObjectStatus></td>
                        <td>{s.status !== 'BESTAETIGT' && <Button design="Transparent" icon="delete" tooltip="Meldung zurückziehen" accessibleName="Meldung zurückziehen" disabled={busy}
                                                               onClick={() => tun(() => api.post<Daten & { text: string }>(`${AS}/meine/${s.id}/loeschen?jahr=${d.jahr}`))} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          {d.projektzeiten.length > 0 && (
            <Section title="Angerechnete Projektstunden" count={d.projektzeiten.length} flush>
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Datum</th><th className="z">Stunden</th><th>Projekt</th><th>Tätigkeit</th></tr></thead>
                  <tbody>
                    {d.projektzeiten.map((p, i) => <tr key={i}><td>{dat(p.datum)}</td><td className="z">{std(p.stunden)}</td><td>{p.projekt}</td><td className="name">{p.taetigkeit}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      )}
    </AppPage>
  );
}
