import { useCallback, useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Input, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { PdfDialog, download } from '@core/components/PdfDialog';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import './trainingsplan.css';

/**
 * Trainingsplan (Menü Jugend): Jahreskalender des Jugendtrainings wie der Aushang – zwölf Monatsspalten, Ferien rot, Feiertage
 * gelb, Sonntage grau, Sondertermine blau. An Schulferien und gesetzlichen Feiertagen des Saarlands ist nie Training.
 * Wer pflegt (Jugendwart, tco.trainingsplan:edit), wählt je Jahr die Wochenenden vor/nach den Ferien, trägt Sondertermine ein
 * (auch aus dem Vereinskalender) und gibt den Plan frei; alle anderen sehen freigegebene Pläne und drucken sie als PDF.
 * Daten: GET /trainingsplan?jahr=, PUT /trainingsplan/:jahr, POST …/ferien, GET …/pdf (server/trainingsplan/).
 * Zwei Apps: „Trainingsplan erstellen“ (Jugend, mit Pflege) und „Trainingsplan“ (Mein Bereich, TrainingsplanAnsicht): nur der
 * freigegebene Plan und „PDF herunterladen“ – auch für Benutzer, die pflegen dürfen (GET …?ansicht=1).
 */
type Tagart = 'FERIEN' | 'FEIERTAG' | 'FREI' | 'SONDER' | 'SONNTAG' | 'NORMAL';
interface Tag { datum: string; wochentag: number; art: Tagart; text: string | null; sonder: string[]; training: boolean }
interface Termin { datum: string; titel: string; kein_training: boolean; event_id?: number | null }
interface Plan {
  jahr: number; sa_vor: boolean; so_vor: boolean; sa_nach: boolean; so_nach: boolean; hinweis: string | null; freigegeben: boolean;
  gesichert: boolean; geaendert_am: string | null; geaendert_von: string | null; termine: Termin[];
}
interface Daten {
  jahr: number; jahre: number[]; pflege: boolean; freigegeben: boolean; text?: string; plan?: Plan; tage?: Tag[];
  zahlen?: { ferien: number; feiertage: number; frei: number; sonder: number }; ferienGeladen?: boolean; ferienFehler?: string | null;
  kalender?: { id: number; datum: string; titel: string }[];
}
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SCHALTER: [keyof Pick<Plan, 'sa_vor' | 'so_vor' | 'sa_nach' | 'so_nach'>, string][] = [
  ['sa_vor', 'Samstag vor Ferienbeginn'], ['so_vor', 'Sonntag vor Ferienbeginn'],
  ['sa_nach', 'Samstag nach Ferienende'], ['so_nach', 'Sonntag nach Ferienende'],
];

/** Mein Bereich → Trainingsplan: nur ansehen und als PDF herunterladen */
export function TrainingsplanAnsicht() { return <Trainingsplan ansicht />; }

export function Trainingsplan({ ansicht = false }: { ansicht?: boolean }) {
  const [jahr, setJahr] = useState<number | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);
  const [wechselNach, setWechselNach] = useState<number | null>(null);

  const laden = useCallback(async (j: number | null) => {
    setError(null);
    try {
      const x = await api.get<Daten>(`${TCO}/trainingsplan?${[j ? `jahr=${j}` : '', ansicht ? 'ansicht=1' : ''].filter(Boolean).join('&')}`);
      setD(x); setPlan(x.plan ?? null); setJahr(x.jahr); setGeaendert(false);
    } catch (e) { setError((e as Error).message); }
  }, [ansicht]);
  useEffect(() => { void laden(null); }, [laden]);

  const aendern = (x: Partial<Plan>) => { if (plan) { setPlan({ ...plan, ...x }); setGeaendert(true); } };
  const termin = (i: number, x: Partial<Termin>) => plan && aendern({ termine: plan.termine.map((t, j) => (j === i ? { ...t, ...x } : t)) });
  const termineOk = !plan || plan.termine.every((t) => t.titel.trim() && t.datum.startsWith(`${plan.jahr}-`));

  async function sichern(freigabe?: boolean) {
    if (!plan || !termineOk) return;
    setBusy(true); setError(null);
    try {
      const r = await api.put<{ text: string }>(`${TCO}/trainingsplan/${plan.jahr}`, { ...plan, freigegeben: freigabe ?? plan.freigegeben });
      toast(r.text);
      await laden(plan.jahr);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function ferienLaden() {
    if (!d) return;
    setBusy(true); setError(null);
    try {
      toast((await api.post<{ text: string }>(`${TCO}/trainingsplan/${d.jahr}/ferien`, {})).text);
      await laden(d.jahr);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  // Raster: je Monat 31 Zellen; Tage, die es nicht gibt (30.02.), bleiben leer
  const raster = useMemo(() => {
    const je = new Map((d?.tage ?? []).map((t) => [t.datum.slice(5), t]));
    return Array.from({ length: 31 }, (_, z) => Array.from({ length: 12 }, (_, m) => je.get(`${String(m + 1).padStart(2, '0')}-${String(z + 1).padStart(2, '0')}`) ?? null));
  }, [d]);

  const pflege = !!d?.pflege;
  const untertitel = d ? `Jugendtraining ${d.jahr}${pflege ? (d.freigegeben ? ' · für Mitglieder freigegeben' : ' · Entwurf, noch nicht freigegeben') : ''}` : 'Jugendtraining';
  const drucken = () => d && setPdf(`${TCO}/trainingsplan/${d.jahr}/pdf?t=${Date.now()}`);
  async function herunterladen() {
    if (!d) return;
    setBusy(true); setError(null);
    try { await download(`${TCO}/trainingsplan/${d.jahr}/pdf`, `Trainingsplan ${d.jahr}.pdf`); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <AppPage title="Trainingsplan" subtitle={untertitel}
             actions={<>
               {d && d.jahre.length > 0 && (
                 <Select key={wechselNach ?? 'aktuell'} accessibleName="Jahr" style={{ width: '7rem' }} disabled={busy}
                         onChange={(e) => {
                           const j = Number((e.detail.selectedOption as HTMLElement).dataset.j);
                           if (geaendert) { setWechselNach(j); return; }   // Rückfrage; die Auswahl springt zurück (key)
                           void laden(j);
                         }}>
                   {d.jahre.map((j) => <Option key={j} data-j={j} selected={j === d.jahr}>{j}</Option>)}
                 </Select>
               )}
               {d?.tage && d.ferienGeladen && !pflege && <Button icon="download" design="Emphasized" disabled={busy} onClick={herunterladen}
                                                                  tooltip="Trainingsplan als PDF (A4 quer) herunterladen">PDF herunterladen</Button>}
               {d?.tage && d.ferienGeladen && <Button icon="print" design="Default" disabled={busy || geaendert} onClick={drucken}
                                                        tooltip={geaendert ? 'Bitte zuerst sichern' : 'PDF ansehen und drucken (A4 quer)'}>{pflege ? 'PDF drucken' : 'Ansehen und drucken'}</Button>}
               {pflege && plan && <Button design="Emphasized" icon="save" disabled={busy || !termineOk || (!geaendert && plan.gesichert)} onClick={() => sichern()}>Sichern</Button>}
               {pflege && plan && (plan.freigegeben
                 ? <Button icon="hide" disabled={busy} onClick={() => sichern(false)} tooltip="Mitglieder sehen den Plan dann nicht mehr">Freigabe zurücknehmen</Button>
                 : <Button icon="show" disabled={busy || !termineOk || !d?.ferienGeladen} onClick={() => sichern(true)} tooltip="Sichern und für Mitglieder sichtbar machen">Freigeben</Button>)}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : !d.tage ? <Empty>{d.text ?? 'Noch kein Trainingsplan veröffentlicht.'}</Empty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {pflege && !d.ferienGeladen && (
            <MessageStrip design="Critical" hideCloseButton>
              Für {d.jahr} sind noch keine Schulferien und Feiertage geladen{d.ferienFehler ? ` (${d.ferienFehler})` : ''} – der Kalender zeigt deshalb nur Sonntage und Sondertermine.{' '}
              Die Termine künftiger Jahre gibt es erst, wenn sie veröffentlicht sind.
            </MessageStrip>
          )}

          {pflege && plan && (
            <Section title={`Vorgaben ${d.jahr}`}>
              <FormGrid>
                <FieldBox label="Immer ohne Training">
                  <Text>Schulferien und gesetzliche Feiertage im Saarland{d.zahlen ? ` – ${d.zahlen.ferien} Ferientage, ${d.zahlen.feiertage} Feiertage` : ''}</Text>
                  <div><Button icon="synchronize" design="Transparent" disabled={busy} onClick={ferienLaden} tooltip="Schulferien und Feiertage des Jahres neu laden (n8n)">Ferien laden</Button></div>
                </FieldBox>
                <FieldBox label="Zusätzlich ohne Training">
                  {SCHALTER.map(([k, text]) => <CheckBox key={k} text={text} checked={plan[k]} disabled={busy} onChange={(e) => aendern({ [k]: e.target.checked } as Partial<Plan>)} />)}
                </FieldBox>
                <FieldBox label="Hinweis unter dem Plan">
                  <Input value={plan.hinweis ?? ''} maxlength={300} disabled={busy} style={{ width: '100%' }} placeholder="z. B. Hallentraining ab 01.10."
                         onInput={(e) => aendern({ hinweis: e.target.value })} />
                </FieldBox>
              </FormGrid>
              <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <Text style={{ fontWeight: 600 }}>Sondertermine</Text>
                {plan.termine.length === 0 && <Text className="portal-muted">Noch keine – z. B. Weihnachtsfeier, Saisoneröffnung, Jugendcamp.</Text>}
                {plan.termine.map((t, i) => (
                  <div key={i} className="tp-termin">
                    <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={t.datum} disabled={busy} accessibleName={`Datum Sondertermin ${i + 1}`}
                                valueState={t.datum.startsWith(`${plan.jahr}-`) ? 'None' : 'Negative'} onChange={(e) => termin(i, { datum: e.detail.value })} />
                    <Input value={t.titel} maxlength={60} disabled={busy} placeholder="Bezeichnung, z. B. Weihnachtsfeier" accessibleName={`Bezeichnung Sondertermin ${i + 1}`}
                           valueState={t.titel.trim() ? 'None' : 'Negative'} onInput={(e) => termin(i, { titel: e.target.value })} />
                    <CheckBox text="kein Training" checked={t.kein_training} disabled={busy} onChange={(e) => termin(i, { kein_training: e.target.checked })} />
                    <Button design="Transparent" icon="delete" disabled={busy} tooltip="Sondertermin entfernen" accessibleName={`Sondertermin ${i + 1} entfernen`}
                            onClick={() => aendern({ termine: plan.termine.filter((_, j) => j !== i) })} />
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button icon="add" disabled={busy} onClick={() => aendern({ termine: [...plan.termine, { datum: `${plan.jahr}-12-01`, titel: '', kein_training: false }] })}>Sondertermin hinzufügen</Button>
                  {(d.kalender?.length ?? 0) > 0 && (
                    <Select accessibleName="Aus dem Vereinskalender übernehmen" style={{ minWidth: '18rem' }} disabled={busy}
                            onChange={(e) => {
                              const id = Number((e.detail.selectedOption as HTMLElement).dataset.id);
                              const k = d.kalender?.find((x) => x.id === id);
                              if (k && !plan.termine.some((t) => t.event_id === k.id)) aendern({ termine: [...plan.termine, { datum: k.datum, titel: k.titel.slice(0, 60), kein_training: false, event_id: k.id }] });
                            }}>
                      <Option data-id="0" selected>Aus dem Vereinskalender übernehmen …</Option>
                      {d.kalender!.map((k) => <Option key={k.id} data-id={k.id}>{dat(k.datum)} · {k.titel}</Option>)}
                    </Select>
                  )}
                </div>
              </div>
              {geaendert && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>Noch nicht gesichert – der Kalender unten zeigt den gesicherten Stand.</MessageStrip>}
              {plan.geaendert_am && <Text className="portal-small portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>Zuletzt gesichert am {dat(plan.geaendert_am)}{plan.geaendert_von ? ` von ${plan.geaendert_von}` : ''}.</Text>}
            </Section>
          )}

          <div className="tp-legende">
            <span><i style={{ background: '#f1948a' }} />Ferien – kein Training</span>
            <span><i style={{ background: '#f7d154' }} />Feiertag – kein Training</span>
            <span><i style={{ background: '#a9cce3' }} />Sondertermin</span>
            <span><i style={{ background: '#e2e2e2' }} />Sonntag</span>
            {pflege && <ObjectStatus state={d.freigegeben ? 'Positive' : 'Critical'}>{d.freigegeben ? 'Freigegeben' : 'Entwurf'}</ObjectStatus>}
          </div>
          <div className="tp-wrap">
            <div className="tp-gitter">
              {MONATE.map((m) => <div key={m} className="tp-monat">{m}</div>)}
              {raster.map((zeile, z) => zeile.map((t, m) => (
                <div key={`${z}-${m}`} className={`tp-tag ${m === 0 ? 'tp-erste' : ''} ${t ? `tp-${t.art}${t.sonder.length && t.art !== 'SONDER' ? ' tp-mit-sonder' : ''}` : 'tp-leer'}`}
                     title={t ? [t.text, ...(t.art === 'SONDER' ? [] : t.sonder), t.training ? '' : 'kein Training'].filter(Boolean).join(' · ') || undefined : undefined}>
                  {t && <><span>{WT[t.wochentag - 1]}</span><span>{t.datum.slice(8, 10)}.{t.datum.slice(5, 7)}.</span>{t.sonder.length > 0 && <span className="tp-sonder">{t.sonder.join(', ')}</span>}</>}
                </div>
              )))}
            </div>
          </div>
          {d.plan && d.plan.termine.length > 0 && (
            <Text><b>Sondertermine:</b> {d.plan.termine.map((t) => `${dat(t.datum)} ${t.titel}${t.kein_training ? ' (kein Training)' : ''}`).join(' · ')}</Text>
          )}
          {d.plan?.hinweis && <Text>{d.plan.hinweis}</Text>}
        </div>
      )}
      <PdfDialog url={pdf} title={`Trainingsplan ${d?.jahr ?? ''}`} filename={`Trainingsplan ${d?.jahr ?? ''}.pdf`} onClose={() => setPdf(null)} />
      <ConfirmDialog open={wechselNach !== null} title="Jahr wechseln"
                     text="Die Änderungen an diesem Jahr sind noch nicht gesichert. Trotzdem wechseln?" confirmText="Wechseln" danger
                     onConfirm={() => { const j = wechselNach; setWechselNach(null); if (j !== null) void laden(j); }}
                     onCancel={() => setWechselNach(null)} />
    </AppPage>
  );
}
