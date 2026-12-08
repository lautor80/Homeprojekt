import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import {
  AS, EINZUG_STATE, PFLICHT_STATE, STATUS_STATE, heute, std, wasText, type Einsatz, type Einzug, type JahrEinstellung, type MitgliedStand, type Pflicht, type Status, type Stunde, type Summen, type Zeile,
} from './typen';
import '../haushalt/haushalt.css';
import './arbeitsstunden.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Mitglieder → Arbeitsstunden: Pflicht-Arbeitsstunden je Jahr. Die Übersicht zeigt je Mitglied Soll (anteilig bei Ein-/Austritt,
 * 0 bei Befreiung oder außerhalb der Altersgrenzen), Ist (eigene Stunden und angerechnete Projektstunden getrennt), Fehlstunden
 * und Betrag – mit Filter, Summen und CSV. Mit Pflegerecht: Einstellungen des Jahres, Befreiungen, Stunden erfassen, Meldungen
 * der Mitglieder bestätigen oder ablehnen. Die Übersicht ist eine Auswertung; mit dem Recht „Fehlbeträge einziehen“ lassen sich
 * die Beträge eines Jahres als Forderungen stellen (EinzugDialog) – eingezogen wird mit dem nächsten Lauf der Sollstellung.
 */
interface Daten {
  jahr: number; jahre: number[]; einstellung: JahrEinstellung; zeilen: Zeile[]; summen: Summen; meldungen: Stunde[]; einsaetze: Einsatz[]; pflege: boolean; abrechnen: boolean;
}
type Sicht = 'ALLE' | 'FEHL' | Pflicht;
const SICHTEN: [Sicht, string][] = [['ALLE', 'alle'], ['PFLICHT', 'pflichtig'], ['FEHL', 'mit Fehlstunden'], ['BEFREIT', 'befreit'], ['ALTER', 'außerhalb der Altersgrenzen']];

function EinstellungDialog({ e, onClose, onDone }: { e: JahrEinstellung; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ soll: std(e.soll), betrag: std(e.betrag), alter_von: String(e.alter_von), alter_bis: String(e.alter_bis), projektzeiten: e.projektzeiten, konto: e.konto ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function sichern() {
    setBusy(true); setError(null);
    try { const r = await api.put<{ text: string }>(`${AS}/einstellungen/${e.jahr}`, f); toast(r.text, 5000); onDone(); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={`Einstellungen Arbeitsstunden ${e.jahr}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!e.gepflegt && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>Für {e.jahr} ist noch nichts gesichert – vorbelegt sind die Werte des letzten gepflegten Jahres bzw. die Vorgabe.</MessageStrip>}
      <div className="as-felder">
        <label><span>Soll-Stunden je Mitglied und Jahr (0 = keine Pflicht)</span><Input value={f.soll} accessibleName="Soll-Stunden" onInput={(x) => setF({ ...f, soll: x.target.value })} /></label>
        <label><span>Betrag je nicht geleisteter Stunde (€)</span><Input value={f.betrag} accessibleName="Betrag je Stunde" onInput={(x) => setF({ ...f, betrag: x.target.value })} /></label>
        <label><span>Pflichtig ab Alter (im Jahr erreicht)</span><Input type="Number" value={f.alter_von} accessibleName="Alter von" onInput={(x) => setF({ ...f, alter_von: x.target.value })} /></label>
        <label><span>Pflichtig bis Alter (einschließlich)</span><Input type="Number" value={f.alter_bis} accessibleName="Alter bis" onInput={(x) => setF({ ...f, alter_bis: x.target.value })} /></label>
        <label className="as-breit"><span>Erlöskonto für Fehlbeträge (Kontenstamm; nur nötig, wenn die Beträge eingezogen werden)</span><Input value={f.konto} maxlength={20} accessibleName="Erlöskonto" onInput={(x) => setF({ ...f, konto: x.target.value })} /></label>
        <div className="as-breit"><CheckBox text="Bestätigte Projektstunden (App Projekte) anrechnen" checked={f.projektzeiten} onChange={(x) => setF({ ...f, projektzeiten: x.target.checked })} /></div>
      </div>
      <Text className="portal-muted portal-small">
        Bei Eintritt oder Austritt im Jahr gilt das Soll anteilig je Monat (Eintritts- und Austrittsmonat zählen mit), gerundet auf halbe Stunden.
        Die Beträge für Fehlstunden sind zunächst eine Auswertung – eine Forderung entsteht erst mit „Fehlbeträge einziehen“.
      </Text>
    </Dialog>
  );
}

function ErfassenDialog({ d, adrnr, onClose, onDone }: { d: Daten; adrnr: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ adrnr, datum: heute() < `${d.jahr}-12-31` ? (heute() > `${d.jahr}-01-01` ? heute() : `${d.jahr}-01-01`) : `${d.jahr}-12-31`, stunden: '2', taetigkeit: '', einsatz: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mitglieder = useMemo(() => d.zeilen.map((z) => ({ key: z.adrnr, text: z.name, zusatz: z.mitglnr || z.adrnr })), [d]);
  async function sichern(weiter: boolean) {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(`${AS}/stunden`, { adrnr: f.adrnr, datum: f.datum, stunden: f.stunden, taetigkeit: f.taetigkeit, event_id: f.einsatz || null });
      toast(r.text);
      if (weiter) setF({ ...f, adrnr: '' }); else onDone();
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }
  const fertig = !!f.adrnr && !!f.datum && !!f.stunden.trim() && (!!f.taetigkeit.trim() || !!f.einsatz);
  return (
    <Dialog open headerText="Stunden für ein Mitglied erfassen" onClose={onDone} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || !fertig} onClick={() => sichern(false)}>Sichern</Button>
              <Button disabled={busy || !fertig} tooltip="Sichern und dieselben Angaben für das nächste Mitglied behalten" onClick={() => sichern(true)}>Sichern und weiter</Button>
              <Button design="Transparent" onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div className="as-felder">
        <label className="as-breit"><span>Mitglied</span>
          <AuswahlBox eintraege={mitglieder} wert={f.adrnr} max={60} placeholder="Mitglied suchen" style={{ width: '100%' }} onWaehle={(k) => setF({ ...f, adrnr: k ?? '' })} /></label>
        {d.einsaetze.length > 0 && (
          <label className="as-breit"><span>Arbeitseinsatz (Vereinskalender)</span>
            <Select onChange={(x) => {
              const id = Number((x.detail.selectedOption as HTMLElement).dataset.e ?? 0);
              const einsatz = d.einsaetze.find((y) => y.id === id);
              setF({ ...f, einsatz: id, datum: einsatz && einsatz.datum <= heute() ? einsatz.datum : f.datum });
            }}>
              <Option data-e="0" selected={!f.einsatz}>– ohne –</Option>
              {d.einsaetze.map((y) => <Option key={y.id} data-e={y.id} selected={f.einsatz === y.id}>{dat(y.datum)} {y.titel}</Option>)}
            </Select></label>
        )}
        <label><span>Datum</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} maxDate={heute()} onChange={(x) => setF({ ...f, datum: x.detail.value })} /></label>
        <label><span>Stunden</span><Input value={f.stunden} accessibleName="Stunden" onInput={(x) => setF({ ...f, stunden: x.target.value })} /></label>
        <label className="as-breit"><span>Tätigkeit</span><Input value={f.taetigkeit} maxlength={300} placeholder="Was wurde gemacht?" onInput={(x) => setF({ ...f, taetigkeit: x.target.value })} /></label>
      </div>
      <Text className="portal-muted portal-small">Von der Verwaltung erfasste Stunden sind gleich bestätigt und zählen im Jahr ihres Datums.</Text>
    </Dialog>
  );
}

/** Stunden, Projektstunden und Befreiung eines Mitglieds im Jahr */
function MitgliedDialog({ jahr, adrnr, pflege, onClose, onGeaendert, onErfassen }: { jahr: number; adrnr: string; pflege: boolean; onClose: () => void; onGeaendert: () => void; onErfassen: () => void }) {
  const [m, setM] = useState<MitgliedStand | null>(null);
  const [grund, setGrund] = useState('');
  const [ablehnen, setAblehnen] = useState<Stunde | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<MitgliedStand>(`${AS}/mitglied/${encodeURIComponent(adrnr)}?jahr=${jahr}`).then((r) => { setM(r); setGrund(r.zeile?.grund ?? ''); }).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [adrnr, jahr]);
  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); toast(r.text); await laden(); onGeaendert(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const entscheiden = (s: Stunde, status: Status, g?: string) => tun(() => api.post<{ text: string }>(`${AS}/stunden/${s.id}/entscheiden`, { status, grund: g ?? null }));
  const z = m?.zeile ?? null;
  return (
    <>
    <Dialog open headerText={z ? `${z.name} · Arbeitsstunden ${jahr}` : `Arbeitsstunden ${jahr}`} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste startContent={<ChangeHistoryButton objectType="ARBEITSSTUNDEN" objectKey={adrnr} />} endContent={<>
              {pflege && <Button icon="add" onClick={onErfassen}>Stunden erfassen</Button>}
              <Button design="Transparent" onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!m || !z ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          <div className="as-kpis" style={{ marginBottom: '1rem' }}>
            <div className="as-kpi"><span>Status</span><b>{z.pflicht_text}</b><small>{[z.alter === null ? 'Geburtsdatum fehlt' : `${z.alter} Jahre in ${jahr}`, z.monate < 12 ? `${z.monate} von 12 Monaten Mitglied` : ''].filter(Boolean).join(' · ')}</small></div>
            <div className="as-kpi"><span>Soll</span><b>{std(z.soll)} Std.</b></div>
            <div className="as-kpi"><span>Ist</span><b>{std(z.ist)} Std.</b><small>eigene {std(z.eigen)} · Projekte {std(z.projekt)}</small></div>
            <div className="as-kpi"><span>Fehlstunden</span><b>{std(z.fehl)} Std.</b><small>{eur(z.betrag)} (Auswertung)</small></div>
          </div>
          <Section title="Befreiung" status={z.grund ? <ObjectStatus state="Information">befreit für {jahr}</ObjectStatus> : undefined}>
            {pflege ? (
              <div className="hh-leiste" style={{ paddingBottom: 0 }}>
                <label className="hh-feld" style={{ flex: '1 1 16rem' }}><span>Grund (kurz, z. B. Vorstand, Ehrenmitglied, gesundheitlich – bitte keine Einzelheiten zur Gesundheit)</span>
                  <Input style={{ width: '100%' }} value={grund} maxlength={200} accessibleName="Grund der Befreiung" onInput={(e) => setGrund(e.target.value)} /></label>
                <Button disabled={busy || !grund.trim() || grund.trim() === (z.grund ?? '')} onClick={() => tun(() => api.put<{ text: string }>(`${AS}/befreiung`, { jahr, adrnr, grund }))}>{z.grund ? 'Grund ändern' : 'Befreien'}</Button>
                {z.grund && <Button design="Transparent" disabled={busy} onClick={() => tun(() => api.del<{ text: string }>(`${AS}/befreiung/${jahr}/${encodeURIComponent(adrnr)}`))}>Befreiung aufheben</Button>}
              </div>
            ) : <Text className="portal-muted">{z.grund ? `Befreit: ${z.grund}` : 'Keine Befreiung.'}</Text>}
          </Section>
          <Section title="Stunden" count={m.stunden.length} flush>
            {m.stunden.length === 0 ? <Empty>Keine Stunden in {jahr}.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Datum</th><th className="z">Stunden</th><th>Tätigkeit</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {m.stunden.map((s) => (
                      <tr key={s.id}>
                        <td>{dat(s.datum)}</td><td className="z">{std(s.stunden)}</td>
                        <td className="name">{wasText(s)}<small>{s.quelle === 'MITGLIED' ? 'vom Mitglied gemeldet' : `erfasst von ${s.erfasst_von ?? 'der Verwaltung'}`}{s.grund ? ` · Begründung: ${s.grund}` : ''}</small></td>
                        <td><ObjectStatus state={STATUS_STATE[s.status]}>{s.status_text}</ObjectStatus></td>
                        <td>{pflege && (
                          <div className="as-knoepfe">
                            {s.status !== 'BESTAETIGT' && <Button design="Transparent" icon="accept" tooltip="Bestätigen" accessibleName="Bestätigen" disabled={busy} onClick={() => entscheiden(s, 'BESTAETIGT')} />}
                            {s.status !== 'ABGELEHNT' && <Button design="Transparent" icon="decline" tooltip="Ablehnen" accessibleName="Ablehnen" disabled={busy} onClick={() => setAblehnen(s)} />}
                            <Button design="Transparent" icon="delete" tooltip="Eintrag löschen" accessibleName="Eintrag löschen" disabled={busy} onClick={() => tun(() => api.del<{ text: string }>(`${AS}/stunden/${s.id}`))} />
                          </div>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          {m.projektzeiten.length > 0 && (
            <Section title="Angerechnete Projektstunden (bestätigt, App Projekte)" count={m.projektzeiten.length} flush>
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Datum</th><th className="z">Stunden</th><th>Projekt</th><th>Tätigkeit</th></tr></thead>
                  <tbody>
                    {m.projektzeiten.map((p, i) => <tr key={i}><td>{dat(p.datum)}</td><td className="z">{std(p.stunden)}</td><td>{p.projekt}</td><td className="name">{p.taetigkeit}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      )}
    </Dialog>
    {/* eigene Ebene neben dem Dialog – nicht in dessen Inhalt */}
    <ConfirmDialog open={!!ablehnen} title="Stunden ablehnen" askReason confirmText="Ablehnen" danger
                   text={ablehnen ? `${std(ablehnen.stunden)} Stunden vom ${dat(ablehnen.datum)} ablehnen? Das Mitglied sieht die Begründung.` : ''}
                   onConfirm={(g) => { const s = ablehnen!; setAblehnen(null); entscheiden(s, 'ABGELEHNT', g); }} onCancel={() => setAblehnen(null)} />
    </>
  );
}

/** Fehlbeträge eines Jahres als Forderungen stellen, zurücknehmen oder als anders bezahlt vermerken */
function EinzugDialog({ jahr, onClose }: { jahr: number; onClose: () => void }) {
  const [d, setD] = useState<Einzug | null>(null);
  const [ohne, setOhne] = useState<Set<string>>(new Set());
  const [laufend, setLaufend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Einzug>(`${AS}/einzug?jahr=${jahr}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [jahr]);
  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); toast(r.text, 6000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const neu = (d?.zeilen ?? []).filter((z) => z.status === 'NEU' && !ohne.has(z.adrnr));
  const summe = neu.reduce((s, z) => s + z.betrag, 0);
  const kann = !!d && d.abrechnen && !!d.konto && neu.length > 0 && (!d.laeuft || laufend);
  return (
    <Dialog open headerText={`Fehlbeträge ${jahr} einziehen`} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {d?.abrechnen && <Button design="Emphasized" disabled={busy || !kann} onClick={() => tun(() => api.post<{ text: string }>(`${AS}/einzug`, { jahr, ohne: [...ohne], laufend }))}>
                {neu.length ? `${neu.length} Forderung${neu.length === 1 ? '' : 'en'} stellen (${eur(summe)})` : 'Forderungen stellen'}</Button>}
              <Button design="Transparent" onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
            „Stellen“ macht aus dem Fehlbetrag eine Forderung. Eingezogen wird sie erst mit dem nächsten Lauf unter Finanzen → Sollstellungen
            (Haken „Sonstige Forderungen“) – dort lässt sich jede Position noch abwählen. Wer nicht per Lastschrift zahlt, steht dort unter
            „Ausgeschlossen“; die Zahlung wird dann hier vermerkt.
          </Text>
          {!d.konto && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Für {jahr} ist kein Erlöskonto festgelegt – bitte unter „Einstellungen {jahr}“ eintragen.</MessageStrip>}
          {d.konto && <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>Erlöskonto {d.konto}{d.konto_text ? ` ${d.konto_text}` : ''} · {eur(d.betrag_je_stunde)} je Stunde</Text>}
          {d.laeuft && d.abrechnen && (
            <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
              Das Jahr {jahr} läuft noch – Stunden können noch geleistet werden.
              <CheckBox text="Trotzdem jetzt stellen" checked={laufend} onChange={(e) => setLaufend(e.target.checked)} />
            </MessageStrip>
          )}
          {d.summen.meldung_offen > 0 && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.summen.meldung_offen} Mitglied{d.summen.meldung_offen === 1 ? ' hat' : 'er haben'} noch unentschiedene Meldungen und wird erst gestellt, wenn sie bestätigt oder abgelehnt sind.</MessageStrip>}
          {d.zeilen.length === 0 ? <Empty>Für {jahr} gibt es keine Fehlbeträge.</Empty> : (
            <div className="hh-roll">
              <table className="hh-tab">
                <thead><tr><th /><th>Mitglied</th><th className="z">Fehlstunden</th><th className="z">Betrag heute</th><th className="z">Gestellt</th><th>Stand</th><th /></tr></thead>
                <tbody>
                  {d.zeilen.map((z) => (
                    <tr key={z.adrnr}>
                      <td>{z.status === 'NEU' && d.abrechnen && <CheckBox accessibleName={`${z.name} stellen`} checked={!ohne.has(z.adrnr)}
                            onChange={(e) => { const n = new Set(ohne); if (e.target.checked) n.delete(z.adrnr); else n.add(z.adrnr); setOhne(n); }} />}</td>
                      <td className="name"><b>{z.name}</b>{z.abweichend && <small>gestellter Betrag weicht vom heutigen Stand ab – zurücknehmen und neu stellen</small>}</td>
                      <td className="z">{std(z.fehl)}</td><td className="z">{eur(z.betrag)}</td><td className="z">{z.gestellt === null ? '' : eur(z.gestellt)}</td>
                      <td><ObjectStatus state={z.abweichend ? 'Critical' : EINZUG_STATE[z.status]}>{z.status_text}{z.laufid ? ` ${Number(z.laufid)}` : ''}</ObjectStatus></td>
                      <td>{d.abrechnen && z.forderung_id !== null && !z.laufid && (
                        <div className="as-knoepfe">
                          {z.status === 'GESTELLT' && <Button design="Transparent" disabled={busy} tooltip="Zahlung außerhalb der Lastschrift (bar, Überweisung) mit heutigem Datum vermerken"
                            onClick={() => tun(() => api.post<{ text: string }>(`${AS}/einzug/${z.forderung_id}/bezahlt`, { datum: heute() }))}>Bezahlt</Button>}
                          {z.status === 'GESTELLT' && <Button design="Transparent" disabled={busy} onClick={() => tun(() => api.post<{ text: string }>(`${AS}/einzug/${z.forderung_id}/zuruecknehmen`, {}))}>Zurücknehmen</Button>}
                          {z.status === 'BEZAHLT' && <Button design="Transparent" disabled={busy} tooltip="Vermerk „bezahlt“ zurücknehmen"
                            onClick={() => tun(() => api.post<{ text: string }>(`${AS}/einzug/${z.forderung_id}/bezahlt`, { datum: null }))}>Vermerk zurücknehmen</Button>}
                        </div>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

export function Arbeitsstunden() {
  const [d, setD] = useState<Daten | null>(null);
  const [jahr, setJahr] = useState<number | null>(null);
  const [suche, setSuche] = useState('');
  const [sicht, setSicht] = useState<Sicht>('ALLE');
  const [dialog, setDialog] = useState<'einstellung' | 'erfassen' | 'einzug' | null>(null);
  const [offen, setOffen] = useState<string | null>(null);
  const [ablehnen, setAblehnen] = useState<Stunde | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const laden = (j: number | null = jahr) => api.get<Daten>(`${AS}${j ? `?jahr=${j}` : ''}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(jahr); }, [jahr]);

  async function entscheiden(s: Stunde, status: Status, grund?: string) {
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string }>(`${AS}/stunden/${s.id}/entscheiden`, { status, grund: grund ?? null }); toast(r.text); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
  const zeilen = (d?.zeilen ?? []).filter((z) => (sicht === 'ALLE' || (sicht === 'FEHL' ? z.fehl > 0 : z.pflicht === sicht))
    && worte.every((w) => z.name.toLowerCase().includes(w) || z.mitglnr.toLowerCase().includes(w)));
  const e = d?.einstellung;
  const s = d?.summen;

  return (
    <AppPage title="Arbeitsstunden" subtitle="Pflicht-Arbeitsstunden der Mitglieder je Jahr: Soll, Ist, Fehlstunden und Betrag"
             actions={d ? <>
               {d.pflege && <Button icon="add" design="Emphasized" onClick={() => setDialog('erfassen')}>Stunden erfassen</Button>}
               {d.pflege && <Button icon="settings" tooltip={`Soll, Betrag und Altersgrenzen für ${d.jahr}`} onClick={() => setDialog('einstellung')}>Einstellungen {d.jahr}</Button>}
               {(d.abrechnen || d.einstellung.betrag > 0) && <Button icon="money-bills" tooltip={`Beträge für nicht geleistete Stunden ${d.jahr} als Forderungen stellen – eingezogen wird mit der Sollstellung`} onClick={() => setDialog('einzug')}>Fehlbeträge einziehen</Button>}
               <Button icon="excel-attachment" tooltip="Jahresübersicht als CSV für Excel – nur Auswertung, es wird nichts gebucht" onClick={() => window.open(`${AS}/csv?jahr=${d.jahr}`, '_blank')}>CSV</Button>
             </> : undefined}
             header={d && s ? (
               <Filters>
                 <Filter label="Jahr" width="7rem">
                   <Select style={{ width: '100%' }} accessibleName="Jahr" onChange={(x) => setJahr(Number((x.detail.selectedOption as HTMLElement).dataset.j))}>
                     {d.jahre.map((j) => <Option key={j} data-j={j} selected={j === d.jahr}>{j}</Option>)}
                   </Select>
                 </Filter>
                 <Filter label="Suche" width="14rem"><Input style={{ width: '100%' }} placeholder="Name oder Mitgliedsnummer" value={suche} showClearIcon onInput={(x) => setSuche(x.target.value)} /></Filter>
                 <Filter label="Anzeigen" width="14rem">
                   <Select style={{ width: '100%' }} accessibleName="Anzeigen" onChange={(x) => setSicht((x.detail.selectedOption as HTMLElement).dataset.s as Sicht)}>
                     {SICHTEN.map(([k, t]) => <Option key={k} data-s={k} selected={k === sicht}>{t}</Option>)}
                   </Select>
                 </Filter>
                 <HeaderKpi label="Soll erfüllt" value={`${s.erfuellt} von ${s.pflichtig}`} state={s.pflichtig && s.erfuellt === s.pflichtig ? 'Positive' : 'None'} />
                 <HeaderKpi label="Fehlstunden" value={`${std(s.fehl)} Std.`} state={s.fehl > 0 ? 'Critical' : 'Positive'} />
                 <HeaderKpi label="Betrag (Auswertung)" value={eur(s.betrag)} />
               </Filters>
             ) : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d || !e || !s ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          {!(e.soll > 0) ? (
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
              Für {d.jahr} sind keine Pflichtstunden festgelegt (Soll 0). Stunden lassen sich trotzdem erfassen und melden.{d.pflege ? ' Soll, Betrag und Altersgrenzen stehen unter „Einstellungen“.' : ''}
            </MessageStrip>
          ) : (
            <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
              {d.jahr}: {std(e.soll)} Stunden je Mitglied von {e.alter_von} bis {e.alter_bis} Jahren, {eur(e.betrag)} je nicht geleisteter Stunde, Projektstunden {e.projektzeiten ? 'angerechnet' : 'nicht angerechnet'}
              {e.gepflegt ? '' : ' (aus dem Vorjahr übernommen, für dieses Jahr noch nicht gesichert)'}. Die Beträge sind eine Auswertung – eine Forderung entsteht erst mit „Fehlbeträge einziehen“.
            </Text>
          )}
          {d.meldungen.length > 0 && (
            <Section title="Meldungen der Mitglieder – zu bestätigen" count={d.meldungen.length} flush>
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Datum</th><th>Mitglied</th><th className="z">Stunden</th><th>Tätigkeit</th><th /></tr></thead>
                  <tbody>
                    {d.meldungen.map((m) => (
                      <tr key={m.id}>
                        <td>{dat(m.datum)}</td><td>{m.name}</td><td className="z">{std(m.stunden)}</td><td className="name">{wasText(m)}</td>
                        <td>{d.pflege && (
                          <div className="as-knoepfe">
                            <Button icon="accept" disabled={busy} onClick={() => entscheiden(m, 'BESTAETIGT')}>Bestätigen</Button>
                            <Button design="Transparent" icon="decline" disabled={busy} onClick={() => setAblehnen(m)}>Ablehnen</Button>
                          </div>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
          <Section title={`Jahresübersicht ${d.jahr}`} count={zeilen.length === d.zeilen.length ? zeilen.length : `${zeilen.length} von ${d.zeilen.length}`} flush>
            {zeilen.length === 0 ? <Empty>Keine Mitglieder zu dieser Auswahl.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Mitglied</th><th>Status</th><th className="z">Soll</th><th className="z">Eigene</th><th className="z">Projekte</th><th className="z">Ist</th><th className="z">Gemeldet</th><th className="z">Fehlstunden</th><th className="z">Betrag</th></tr></thead>
                  <tbody>
                    {zeilen.map((z) => (
                      <tr key={z.adrnr} className="as-klick" title="Stunden und Befreiung anzeigen" onClick={() => setOffen(z.adrnr)}>
                        <td className="name"><b>{z.name}</b><small>{[z.mitglnr, z.alter === null ? 'Geburtsdatum fehlt' : `${z.alter} J.`, z.monate < 12 ? `${z.monate} Monate` : ''].filter(Boolean).join(' · ')}</small></td>
                        <td>{z.pflicht === 'PFLICHT'
                          ? (z.fehl === 0 ? <ObjectStatus state="Positive">erfüllt</ObjectStatus> : <ObjectStatus state="Critical">offen</ObjectStatus>)
                          : <ObjectStatus state={PFLICHT_STATE[z.pflicht]}>{z.pflicht === 'BEFREIT' && z.grund ? `befreit: ${z.grund}` : z.pflicht_text}</ObjectStatus>}</td>
                        <td className="z">{std(z.soll)}</td><td className="z">{std(z.eigen)}</td><td className="z">{std(z.projekt)}</td><td className="z">{std(z.ist)}</td>
                        <td className="z">{z.gemeldet ? std(z.gemeldet) : ''}</td><td className="z">{z.fehl ? std(z.fehl) : ''}</td><td className="z">{z.betrag ? eur(z.betrag) : ''}</td>
                      </tr>
                    ))}
                    <tr className="hh-summe">
                      <td colSpan={2}>Summe aller {s.personen} Mitglieder · {s.pflichtig} pflichtig · {s.befreit} befreit</td>
                      <td className="z">{std(s.soll)}</td><td className="z">{std(s.eigen)}</td><td className="z">{std(s.projekt)}</td><td className="z">{std(s.ist)}</td>
                      <td className="z">{std(s.gemeldet)}</td><td className="z">{std(s.fehl)}</td><td className="z">{eur(s.betrag)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          {dialog === 'einzug' && <EinzugDialog jahr={d.jahr} onClose={() => { setDialog(null); laden(); }} />}
          {dialog === 'einstellung' && <EinstellungDialog e={e} onClose={() => setDialog(null)} onDone={() => { setDialog(null); laden(); }} />}
          {dialog === 'erfassen' && <ErfassenDialog d={d} adrnr={offen ?? ''} onClose={() => { setDialog(null); laden(); }} onDone={() => { setDialog(null); laden(); }} />}
          {offen && dialog !== 'erfassen' && <MitgliedDialog jahr={d.jahr} adrnr={offen} pflege={d.pflege} onClose={() => setOffen(null)} onGeaendert={() => laden()} onErfassen={() => setDialog('erfassen')} />}
        </>
      )}
      <ConfirmDialog open={!!ablehnen} title="Stunden ablehnen" askReason confirmText="Ablehnen" danger
                     text={ablehnen ? `${std(ablehnen.stunden)} Stunden von ${ablehnen.name} (${dat(ablehnen.datum)}) ablehnen? Das Mitglied sieht die Begründung.` : ''}
                     onConfirm={(g) => { const m = ablehnen!; setAblehnen(null); entscheiden(m, 'ABGELEHNT', g); }} onCancel={() => setAblehnen(null)} />
    </AppPage>
  );
}
