import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, CheckBox, DatePicker, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { Empty, Section } from '@core/components/Section';
import { api } from '@core/api';
import { dateiLesen } from '@core/datei';
import { heute } from '@core/datum';
import { toast } from '@core/toast';
import { TCO, dat, herunterladen } from '../util';
import { euro, zahlText } from '../haushalt/typen';
import { PdfDialog } from '@core/components/PdfDialog';
import { FormatEditor, FormatText } from '../vorstand/FormatText';
import '../vorstand/vorstand.css';

/**
 * Reiter „Förderung“ im Projekt und Dialog „Förderschreiben“ (docs/tco/foerderung.md): Zuschüsse je Förderstelle mit Stand,
 * Bescheid und Frist für den Verwendungsnachweis. Das Schreiben entsteht aus den Textbausteinen der Einstellungen als PDF im
 * TCO-Layout (führend, mit Vorschau) oder als Word-Datei im selben Layout – mit allen Daten, die das Portal schon kennt.
 * Lücken sind gelb markiert; die Freitexte des Projekts pflegt man hier mit dem Editor der Protokolle. Eigene Word-Vorlagen
 * (Formulare einer Förderstelle) bleiben daneben möglich.
 */
const PJ = `${TCO}/projekte`;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF = 'application/pdf';

type FoeStatus = 'GEPLANT' | 'BEANTRAGT' | 'BEWILLIGT' | 'NACHWEIS' | 'AUSGEZAHLT' | 'ABGELEHNT';
type Vorzeitig = 'NEIN' | 'BEANTRAGEN' | 'BEANTRAGT' | 'GENEHMIGT';
type TextKey = 'anlass' | 'baubeschreibung' | 'finanzierung' | 'kommentierung';
export interface Hinweis { art: 'Critical' | 'Negative' | 'Information'; text: string }
interface Schreiben { id: number; titel: string; art: string; format: 'PDF' | 'WORD'; datum: string; erstellt_am: string; erstellt_von: string | null; paperless_id: number | null; abgelegt_am: string | null }
export interface Foerderung {
  id: number; stelle_id: number; stelle: string; programm: string | null; aktenzeichen: string | null; status: FoeStatus; status_text: string;
  beantragt: number | null; bewilligt: number | null; ausgezahlt: number | null; beantragt_am: string | null; bescheid_am: string | null;
  vorzeitig: Vorzeitig; vorzeitig_am: string | null; vergabe_geplant: string | null; frist_nachweis: string | null; nachweis_am: string | null; ausgezahlt_am: string | null;
  unterzeichner_adrnr: string | null; unterzeichner: string | null; antwort_privat: boolean; helfer_namen: boolean; brutto: boolean; zuschuss_position: boolean;
  frist_schritt_id: number | null; frist_status: string | null; notiz: string | null; schreiben: Schreiben[]; hinweise: Hinweis[];
}
interface Stelle { id: number; name: string; abteilung: string | null }
export interface Vorlage { key: string; name: string; art: 'ANTRAG' | 'NACHWEIS' | 'FREI'; stelle_id: number | null; mitgeliefert: boolean; textbausteine?: boolean }
export interface FoeDaten {
  foerderungen: Foerderung[]; texte: Record<TextKey, string>; texte_titel: Record<TextKey, string>; stellen: Stelle[]; vorlagen: Vorlage[];
  status: Record<FoeStatus, string>; vorzeitig: Record<Vorzeitig, string>; pflege: boolean; paperless: boolean;
}
interface Pruefpunkt { name: string; text: string; gruppe: string; ok: boolean }
interface Unterlage { id: number; art_text: string; bezeichnung: string; anlage: string; gueltig_bis: string | null; laeuft_ab: boolean }
interface Vorbereitung { titel: string; anlagen: string[]; hinweise: Hinweis[]; pruefliste: Pruefpunkt[]; unbekannt: string[]; unterlagen: Unterlage[]; quelle: 'STELLE' | 'ALLE' | 'STANDARD' | null }
interface Erstellt { name: string; datei: string; mime: string; text: string; warnungen?: string[] }
const blobUrl = (base64: string, mime: string) => {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
};

export const FOE_STATE: Record<FoeStatus, 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative'> = {
  GEPLANT: 'None', BEANTRAGT: 'Information', BEWILLIGT: 'Positive', NACHWEIS: 'Critical', AUSGEZAHLT: 'Positive', ABGELEHNT: 'Negative',
};

/** Förderungen eines Projekts laden; von Reiter und Dialog gemeinsam genutzt */
export function useFoerderung(projektId: number | null) {
  const [d, setD] = useState<FoeDaten | null>(null);
  const laden = useCallback(async () => {
    if (!projektId) { setD(null); return; }
    setD(await api.get<FoeDaten>(`${PJ}/${projektId}/foerderung`));
  }, [projektId]);
  useEffect(() => { laden().catch(() => setD(null)); }, [laden]);
  return { d, laden, projektId };
}
export type FoeHook = ReturnType<typeof useFoerderung>;

/** Entwurf im Dialog: Beträge als Text (deutsche Schreibweise) */
type FE = Omit<Foerderung, 'id' | 'stelle' | 'status_text' | 'beantragt' | 'bewilligt' | 'ausgezahlt' | 'unterzeichner' | 'frist_schritt_id' | 'frist_status' | 'schreiben' | 'hinweise'>
  & { id: number | null; beantragt: string; bewilligt: string; ausgezahlt: string };
const betragT = (v: number | null) => (v === null ? '' : zahlText(v));
function entwurf(f: Foerderung | null, stelle: number): FE {
  return {
    id: f?.id ?? null, stelle_id: f?.stelle_id ?? stelle, programm: f?.programm ?? '', aktenzeichen: f?.aktenzeichen ?? '', status: f?.status ?? 'GEPLANT',
    beantragt: betragT(f?.beantragt ?? null), bewilligt: betragT(f?.bewilligt ?? null), ausgezahlt: betragT(f?.ausgezahlt ?? null),
    beantragt_am: f?.beantragt_am ?? '', bescheid_am: f?.bescheid_am ?? '', vorzeitig: f?.vorzeitig ?? 'NEIN', vorzeitig_am: f?.vorzeitig_am ?? '',
    vergabe_geplant: f?.vergabe_geplant ?? '', frist_nachweis: f?.frist_nachweis ?? '', nachweis_am: f?.nachweis_am ?? '', ausgezahlt_am: f?.ausgezahlt_am ?? '',
    unterzeichner_adrnr: f?.unterzeichner_adrnr ?? '', antwort_privat: f?.antwort_privat ?? false, helfer_namen: f?.helfer_namen ?? true,
    brutto: f?.brutto ?? false, zuschuss_position: f?.zuschuss_position ?? true, notiz: f?.notiz ?? '',
  };
}

const feld = (label: string, inhalt: React.ReactNode, flex = '1 1 12rem') => <label className="hh-feld" style={{ flex }}><span>{label}</span>{inhalt}</label>;
const datum = (wert: string | null, set: (v: string) => void, name: string) => (
  <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={wert ?? ''} accessibleName={name} onChange={(ev) => set(ev.detail.value)} />
);
const hinweisStrips = (h: Hinweis[]) => h.map((x, i) => (
  <MessageStrip key={i} design={x.art} hideCloseButton style={{ marginBottom: '0.375rem' }}>{x.text}</MessageStrip>
));

// ---------------------------------------------------------------- Reiter
export function FoerderungReiter({ foe, mitglieder, aenderbar, onWord, onFehler }: {
  foe: FoeHook; mitglieder: { key: string; text: string }[]; aenderbar: boolean;
  /** Dialog „Förderschreiben“ für diese Förderung öffnen */
  onWord: (fid: number) => void; onFehler: (text: string | null) => void;
}) {
  const { d, laden, projektId } = foe;
  const [fe, setFe] = useState<FE | null>(null);
  const [weg, setWeg] = useState<Foerderung | null>(null);
  const [texte, setTexte] = useState<Record<TextKey, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const datei = useRef<HTMLInputElement>(null);
  const [ablegen, setAblegen] = useState<number | null>(null);
  useEffect(() => { setTexte(d?.texte ?? null); }, [d]);
  const pflege = !!d?.pflege && aenderbar;

  async function tun(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true); onFehler(null);
    try { const r = await fn(); if (r.text) toast(r.text, 4000); await laden(); danach?.(); } catch (x) { onFehler((x as Error).message); } finally { setBusy(false); }
  }
  function sichern() {
    if (!fe || !projektId) return;
    const { id, ...body } = fe;
    const b = { ...body, unterzeichner_adrnr: body.unterzeichner_adrnr || null };
    tun(() => (id ? api.put(`${PJ}/${projektId}/foerderung/${id}`, b) : api.post(`${PJ}/${projektId}/foerderung`, b)), () => setFe(null));
  }
  async function hochladen(files: FileList | null) {
    const f = files?.[0];
    const sid = ablegen;
    if (datei.current) datei.current.value = '';
    if (!f || !sid || !projektId) return;
    await tun(async () => {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${PJ}/${projektId}/foerderung/schreiben/${sid}/ablegen`, { name: f.name, data: await dateiLesen(f) });
      if (r.warnungen.length) onFehler(r.warnungen.join('\n'));
      return r;
    });
  }
  if (!d) return <Section title="Förderung"><Empty>Wird geladen …</Empty></Section>;

  const summe = (k: 'beantragt' | 'bewilligt' | 'ausgezahlt') => d.foerderungen.filter((f) => f.status !== 'ABGELEHNT').reduce((s, f) => s + (f[k] ?? 0), 0);
  const geaendert = texte && (Object.keys(d.texte) as TextKey[]).some((k) => (texte[k] ?? '') !== (d.texte[k] ?? ''));

  return (
    <>
      <Section title="Förderungen" count={d.foerderungen.length} flush
               status={d.foerderungen.length ? <Text className="portal-muted portal-small">beantragt {euro(summe('beantragt'))} · bewilligt {euro(summe('bewilligt'))} · ausgezahlt {euro(summe('ausgezahlt'))}</Text> : undefined}
               actions={pflege && <Button design="Transparent" icon="add" disabled={busy || !d.stellen.length} onClick={() => setFe(entwurf(null, d.stellen[0]?.id ?? 0))}>Förderung</Button>}>
        {d.foerderungen.length === 0 ? (
          <Empty>Noch keine Förderung. Mit „Förderung“ die Förderstelle (z. B. Ministerium, LSVS, Gemeinde) und den beantragten Betrag eintragen – daraus entstehen Antrag und Verwendungsnachweis als PDF im Vereinslayout. Die Förderstellen pflegt man unter Einstellungen → Förderung.</Empty>
        ) : (
          <div className="pj-foe">
            {d.foerderungen.map((f) => (
              <div key={f.id} className="pj-foe-karte">
                <div className="pj-foe-kopf">
                  <div>
                    <b>{f.stelle}</b>
                    <small className="portal-muted">{[f.programm, f.aktenzeichen && `Az. ${f.aktenzeichen}`].filter(Boolean).join(' · ') || 'ohne Programm und Aktenzeichen'}</small>
                  </div>
                  <ObjectStatus state={FOE_STATE[f.status]} inverted>{f.status_text}</ObjectStatus>
                </div>
                <div className="pj-kpis">
                  <div className="pj-kpi"><span>beantragt</span><b>{euro(f.beantragt)}</b><small>{f.beantragt_am ? `am ${dat(f.beantragt_am)}` : 'noch nicht gestellt'}</small></div>
                  <div className="pj-kpi"><span>bewilligt</span><b>{euro(f.bewilligt)}</b><small>{f.bescheid_am ? `Bescheid vom ${dat(f.bescheid_am)}` : 'kein Bescheid'}</small></div>
                  <div className="pj-kpi"><span>ausgezahlt</span><b>{euro(f.ausgezahlt)}</b>{f.ausgezahlt_am && <small>am {dat(f.ausgezahlt_am)}</small>}</div>
                  <div className="pj-kpi"><span>Verwendungsnachweis</span><b>{f.nachweis_am ? `eingereicht ${dat(f.nachweis_am)}` : f.frist_nachweis ? `bis ${dat(f.frist_nachweis)}` : '–'}</b>
                    {f.frist_schritt_id && <small>als Aufgabe im Terminplan{f.frist_status === 'ERLEDIGT' ? ' (erledigt)' : ''}</small>}</div>
                  <div className="pj-kpi"><span>vorzeitiger Maßnahmebeginn</span><b>{d.vorzeitig[f.vorzeitig]}</b>{f.vorzeitig_am && <small>am {dat(f.vorzeitig_am)}</small>}</div>
                  <div className="pj-kpi"><span>Unterschrift</span><b>{f.unterzeichner ?? 'Projektverantwortlicher'}</b><small>{f.brutto ? 'Beträge brutto' : 'Beträge netto'}{f.helfer_namen ? '' : ' · Helfer nur als Summe'}</small></div>
                </div>
                {f.hinweise.length > 0 && <div style={{ marginTop: '0.5rem' }}>{hinweisStrips(f.hinweise)}</div>}
                {f.schreiben.length > 0 && (
                  <ul className="pj-vorstand" style={{ marginTop: '0.5rem' }}>
                    {f.schreiben.map((s) => (
                      <li key={s.id}>
                        <Text>{s.titel}</Text>
                        <Text className="portal-muted"> · {s.format === 'PDF' ? 'PDF' : 'Word'} · Stand {dat(s.datum)}, erstellt von {s.erstellt_von ?? '–'}
                          {s.paperless_id ? ` · in Paperless (DOKID ${String(s.paperless_id).padStart(6, '0')}, ${dat((s.abgelegt_am ?? '').slice(0, 10))})` : ''}</Text>
                        {pflege && d.paperless && <> <Link onClick={() => { setAblegen(s.id); datei.current?.click(); }}>{s.paperless_id ? 'unterschriebene Fassung als neue Version ablegen' : 'unterschriebene Fassung in Paperless ablegen'}</Link></>}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="pj-foe-fuss">
                  {pflege && <Button design="Emphasized" icon="doc-attachment" disabled={busy} onClick={() => onWord(f.id)}>Förderschreiben</Button>}
                  {pflege && <Button icon="edit" disabled={busy} onClick={() => setFe(entwurf(f, f.stelle_id))}>Bearbeiten</Button>}
                  {pflege && <Button design="Transparent" icon="delete" disabled={busy} onClick={() => setWeg(f)}>Löschen</Button>}
                  {f.notiz && <Text className="portal-muted" style={{ whiteSpace: 'pre-line' }}>{f.notiz}</Text>}
                </div>
              </div>
            ))}
          </div>
        )}
        <input ref={datei} type="file" accept=".pdf,.docx,application/pdf" style={{ display: 'none' }} onChange={(ev) => hochladen(ev.target.files)} />
      </Section>

      {texte && (
        <Section title="Freitexte des Projekts für die Schreiben"
                 status={<Text className="portal-muted portal-small">Was das Portal nicht kennt. Formatierung wie in den Protokollen; leer = im Schreiben gelb markiert zum Ergänzen.</Text>}
                 actions={pflege && <Button design="Transparent" icon="save" disabled={busy || !geaendert}
                   onClick={() => projektId && tun(() => api.put(`${PJ}/${projektId}/foerdertexte`, texte))}>Texte sichern</Button>}>
          <div className="hh-dialog" style={{ width: '100%' }}>
            {(Object.keys(d.texte_titel) as TextKey[]).map((k) => {
              const titel = `${d.texte_titel[k]}${k === 'anlass' ? ' (leer = Beschreibung des Projekts)' : ''}`;
              return (
                <div key={k} className="hh-feld"><span>{titel}</span>
                  {pflege ? (
                    <FormatEditor label={titel} rows={4} value={texte[k] ?? ''} onChange={(v) => setTexte((t) => (t ? { ...t, [k]: v.slice(0, 20000) } : t))}
                                  placeholder={k === 'anlass' ? 'Warum ist die Maßnahme nötig, was soll sie bewirken?' : k === 'baubeschreibung' ? 'Was genau wird gebaut oder beschafft?'
                                    : k === 'finanzierung' ? 'z. B. Folgekosten, Amortisation, Eigenmittel' : 'Warum weichen die Kosten vom Antrag ab? (für den Verwendungsnachweis)'} />
                  ) : (texte[k] ?? '').trim() ? <FormatText text={texte[k]} /> : <Text className="portal-muted">–</Text>}
                </div>
              );
            })}
            <Text className="portal-muted">Der feste Wortlaut der Schreiben steht unter Einstellungen → Förderung → „Texte der Schreiben“.</Text>
          </div>
        </Section>
      )}

      <Dialog open={!!fe} headerText={fe?.id ? 'Förderung bearbeiten' : 'Neue Förderung'} onClose={() => setFe(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={busy || !fe?.stelle_id} onClick={sichern}>Sichern</Button>
                <Button onClick={() => setFe(null)}>Abbrechen</Button>
              </>} />}>
        {fe && (
          <div className="hh-dialog" style={{ width: 'min(46rem, 90vw)' }}>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('Förderstelle', (
                <Select accessibleName="Förderstelle" onChange={(ev) => setFe({ ...fe, stelle_id: Number((ev.detail.selectedOption as HTMLElement).dataset.k) })}>
                  {d.stellen.map((s) => <Option key={s.id} data-k={s.id} selected={fe.stelle_id === s.id}>{[s.name, s.abteilung].filter(Boolean).join(', ')}</Option>)}
                </Select>), '2 1 18rem')}
              {feld('Stand', (
                <Select accessibleName="Stand" onChange={(ev) => setFe({ ...fe, status: (ev.detail.selectedOption as HTMLElement).dataset.k as FoeStatus })}>
                  {(Object.keys(d.status) as FoeStatus[]).map((k) => <Option key={k} data-k={k} selected={fe.status === k}>{d.status[k]}</Option>)}
                </Select>))}
            </div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('Programm (optional)', <Input value={fe.programm ?? ''} maxlength={200} placeholder="z. B. Sportstättenbauförderung" onInput={(ev) => setFe({ ...fe, programm: ev.target.value })} />, '2 1 16rem')}
              {feld('Aktenzeichen der Förderstelle', <Input value={fe.aktenzeichen ?? ''} maxlength={100} onInput={(ev) => setFe({ ...fe, aktenzeichen: ev.target.value })} />)}
            </div>
            <h4>Beträge und Termine</h4>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('beantragt (€)', <Input value={fe.beantragt} onInput={(ev) => setFe({ ...fe, beantragt: ev.target.value })} />, '1 1 8rem')}
              {feld('beantragt am', datum(fe.beantragt_am, (v) => setFe({ ...fe, beantragt_am: v }), 'beantragt am'), '1 1 9rem')}
              {feld('bewilligt (€)', <Input value={fe.bewilligt} onInput={(ev) => setFe({ ...fe, bewilligt: ev.target.value })} />, '1 1 8rem')}
              {feld('Bescheid vom', datum(fe.bescheid_am, (v) => setFe({ ...fe, bescheid_am: v }), 'Bescheid vom'), '1 1 9rem')}
            </div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('Verwendungsnachweis bis', datum(fe.frist_nachweis, (v) => setFe({ ...fe, frist_nachweis: v }), 'Frist Verwendungsnachweis'), '1 1 9rem')}
              {feld('eingereicht am', datum(fe.nachweis_am, (v) => setFe({ ...fe, nachweis_am: v }), 'Verwendungsnachweis eingereicht am'), '1 1 9rem')}
              {feld('ausgezahlt (€)', <Input value={fe.ausgezahlt} onInput={(ev) => setFe({ ...fe, ausgezahlt: ev.target.value })} />, '1 1 8rem')}
              {feld('ausgezahlt am', datum(fe.ausgezahlt_am, (v) => setFe({ ...fe, ausgezahlt_am: v }), 'ausgezahlt am'), '1 1 9rem')}
            </div>
            <Text className="portal-muted">Mit einer Frist legt das Portal die Aufgabe „Verwendungsnachweis einreichen“ im Terminplan an (verantwortlich: wer unterschreibt).</Text>
            <h4>Vorzeitiger Maßnahmebeginn und Vergabe</h4>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('vorzeitiger Maßnahmebeginn', (
                <Select accessibleName="vorzeitiger Maßnahmebeginn" onChange={(ev) => setFe({ ...fe, vorzeitig: (ev.detail.selectedOption as HTMLElement).dataset.k as Vorzeitig })}>
                  {(Object.keys(d.vorzeitig) as Vorzeitig[]).map((k) => <Option key={k} data-k={k} selected={fe.vorzeitig === k}>{d.vorzeitig[k]}</Option>)}
                </Select>))}
              {feld('genehmigt am', datum(fe.vorzeitig_am, (v) => setFe({ ...fe, vorzeitig_am: v }), 'vorzeitiger Beginn genehmigt am'), '1 1 9rem')}
              {feld('Vergabe geplant (Text)', <Input value={fe.vergabe_geplant ?? ''} maxlength={100} placeholder="z. B. Januar 2027" onInput={(ev) => setFe({ ...fe, vergabe_geplant: ev.target.value })} />)}
            </div>
            <Text className="portal-muted">Wird ein Auftrag gebucht, bevor die Förderung bewilligt oder der vorzeitige Beginn genehmigt ist, warnt das Portal – sonst kann der Zuschuss verloren gehen.</Text>
            <h4>Schreiben</h4>
            {feld('unterschreibt (leer = Projektverantwortlicher)', (
              <AuswahlBox eintraege={mitglieder} wert={fe.unterzeichner_adrnr} max={60} placeholder="Mitglied suchen" style={{ width: '100%' }}
                          onWaehle={(k) => setFe({ ...fe, unterzeichner_adrnr: k ?? '' })} />))}
            <div className="pj-foe-haken">
              <CheckBox text="Rückantwort an die Privatanschrift" checked={fe.antwort_privat} onChange={(ev) => setFe({ ...fe, antwort_privat: ev.target.checked })} />
              <CheckBox text="Helfer mit Namen aufführen" checked={fe.helfer_namen} onChange={(ev) => setFe({ ...fe, helfer_namen: ev.target.checked })} />
              <CheckBox text="Beträge brutto (Verein nicht vorsteuerabzugsberechtigt)" checked={fe.brutto} onChange={(ev) => setFe({ ...fe, brutto: ev.target.checked })} />
              <CheckBox text="als Zuschuss in die Finanzierung übernehmen" checked={fe.zuschuss_position} onChange={(ev) => setFe({ ...fe, zuschuss_position: ev.target.checked })} />
            </div>
            {feld('Notiz', <TextArea rows={2} growing value={fe.notiz ?? ''} maxlength={4000} onInput={(ev) => setFe({ ...fe, notiz: ev.target.value })} />)}
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!weg} title="Förderung löschen" confirmText="Löschen" danger
                     text={weg ? `Förderung „${weg.stelle}“ löschen? Der Zuschuss in der Finanzierung und die Frist-Aufgabe werden mit entfernt.` : ''}
                     onCancel={() => setWeg(null)} onConfirm={() => { const w = weg; setWeg(null); if (w && projektId) tun(() => api.post(`${PJ}/${projektId}/foerderung/${w.id}/loeschen`, {})); }} />
    </>
  );
}

// ---------------------------------------------------------------- Dialog „Förderschreiben“
export function FoerderSchreibenDialog({ foe, fid, onClose }: { foe: FoeHook; fid: number | null | 'wahl'; onClose: () => void }) {
  const { d, laden, projektId } = foe;
  const offen = fid !== null;
  const [f, setF] = useState<number | null>(null);
  const [vorlage, setVorlage] = useState('');
  const [tag, setTag] = useState(heute());
  const [anlagen, setAnlagen] = useState<string | null>(null);
  const [v, setV] = useState<Vorbereitung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Vorschau des PDFs (Blob-Adresse) */
  const [vorschau, setVorschau] = useState<{ url: string; name: string } | null>(null);
  const zuVorschau = () => setVorschau((x) => { if (x) URL.revokeObjectURL(x.url); return null; });

  const foerderung = d?.foerderungen.find((x) => x.id === f) ?? null;
  const vorlagen = useMemo(() => (d?.vorlagen ?? []).filter((x) => !foerderung || x.stelle_id === null || x.stelle_id === foerderung.stelle_id), [d, foerderung]);
  // beim Öffnen: Förderung und passende Vorlage vorschlagen (nach der Bewilligung der Verwendungsnachweis)
  useEffect(() => {
    if (!offen || !d) return;
    const g = fid === 'wahl' ? d.foerderungen[0] : d.foerderungen.find((x) => x.id === fid);
    setF(g?.id ?? null); setAnlagen(null); setV(null); setFehler(null); setTag(heute());
    const art = g && ['BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT'].includes(g.status) ? 'NACHWEIS' : 'ANTRAG';
    const passend = d.vorlagen.filter((x) => x.stelle_id === null || x.stelle_id === g?.stelle_id);
    setVorlage((passend.find((x) => x.art === art && x.stelle_id !== null) ?? passend.find((x) => x.art === art) ?? passend[0])?.key ?? '');
  }, [offen, fid, d]);
  const liste = (t: string | null) => (t === null ? null : t.split('\n').map((x) => x.trim()).filter(Boolean));
  // Prüfliste neu holen, wenn sich Förderung, Vorlage oder Datum ändern
  useEffect(() => {
    if (!offen || !f || !vorlage || !projektId) return;
    let ab = false;
    api.post<Vorbereitung>(`${PJ}/${projektId}/foerderung/${f}/vorbereiten`, { vorlage, datum: tag || null, anlagen: liste(anlagen) })
      .then((r) => { if (ab) return; setV(r); setAnlagen((a) => a ?? r.anlagen.join('\n')); setFehler(null); })
      .catch((x) => !ab && setFehler((x as Error).message));
    return () => { ab = true; };
    // Anlagen absichtlich nicht: die Prüfliste hängt nicht vom Text ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, f, vorlage, tag, projektId]);

  const gewaehlt = (d?.vorlagen ?? []).find((x) => x.key === vorlage) ?? null;
  const tb = !!gewaehlt?.textbausteine;
  const eingabe = (extra: Record<string, unknown>) => ({ vorlage, datum: tag || null, anlagen: liste(anlagen), ...extra });

  /** PDF (führend) oder Word erstellen: wird am Schreiben vermerkt, das PDF geht – wenn eingerichtet – gleich nach Paperless */
  async function erstellen(format: 'PDF' | 'WORD') {
    if (!f || !projektId) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<Erstellt>(`${PJ}/${projektId}/foerderung/${f}/schreiben`, eingabe({ format }));
      herunterladen(r.name, r.datei, r.mime || (format === 'PDF' ? PDF : DOCX));
      toast(r.text, 6000);
      await laden();
      if (r.warnungen?.length) setFehler(r.warnungen.join('\n')); else onClose();
    } catch (x) { setFehler((x as Error).message); } finally { setBusy(false); }
  }
  /** PDF ansehen, ohne etwas festzuhalten */
  async function ansehen() {
    if (!f || !projektId) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<Erstellt>(`${PJ}/${projektId}/foerderung/${f}/schreiben`, eingabe({ format: 'PDF', vorschau: true }));
      zuVorschau();
      setVorschau({ url: blobUrl(r.datei, PDF), name: r.name });
    } catch (x) { setFehler((x as Error).message); } finally { setBusy(false); }
  }
  /** Vereinsunterlage als Anlage an- bzw. abwählen (eine Zeile in der Anlagenliste) */
  const zeilen = liste(anlagen) ?? [];
  const unterlageSetzen = (u: Unterlage, an: boolean) => setAnlagen((an ? [...zeilen.filter((x) => x !== u.anlage), u.anlage] : zeilen.filter((x) => x !== u.anlage)).join('\n'));

  const gruppen = useMemo(() => {
    const m = new Map<string, Pruefpunkt[]>();
    for (const p of v?.pruefliste ?? []) m.set(p.gruppe, [...(m.get(p.gruppe) ?? []), p]);
    return [...m];
  }, [v]);
  const fehlt = v?.pruefliste.filter((p) => !p.ok).length ?? 0;

  return (
    <><Dialog open={offen} headerText="Förderschreiben erstellen" onClose={onClose}
            footer={<FussLeiste endContent={<>
              {tb && <Button icon="show" disabled={busy || !f || !d?.pflege} onClick={ansehen}>Vorschau</Button>}
              {tb && <Button design="Emphasized" icon="pdf-attachment" disabled={busy || !f || !d?.pflege} onClick={() => erstellen('PDF')}>PDF erstellen</Button>}
              <Button design={tb ? 'Default' : 'Emphasized'} icon="download" disabled={busy || !f || !vorlage || !d?.pflege} onClick={() => erstellen('WORD')}>{tb ? 'Als Word-Datei' : 'Word-Datei erstellen'}</Button>
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {offen && d && (
        <div className="hh-dialog" style={{ width: 'min(52rem, 92vw)' }}>
          {d.foerderungen.length === 0 ? <Empty>Für dieses Projekt ist noch keine Förderung eingetragen. Bitte zuerst im Reiter „Förderung“ die Förderstelle und den Betrag anlegen.</Empty> : (<>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              {feld('Förderung', (
                <Select accessibleName="Förderung" onChange={(ev) => { setF(Number((ev.detail.selectedOption as HTMLElement).dataset.k)); setAnlagen(null); }}>
                  {d.foerderungen.map((x) => <Option key={x.id} data-k={x.id} selected={f === x.id}>{x.stelle} ({x.status_text})</Option>)}
                </Select>), '2 1 16rem')}
              {feld('Vorlage', (
                <Select accessibleName="Vorlage" onChange={(ev) => { setVorlage((ev.detail.selectedOption as HTMLElement).dataset.k ?? ''); setAnlagen(null); }}>
                  {vorlagen.map((x) => <Option key={x.key} data-k={x.key} selected={vorlage === x.key}>{x.name}</Option>)}
                </Select>), '2 1 16rem')}
              {feld('Datum des Schreibens', datum(tag, setTag, 'Datum des Schreibens'), '1 1 9rem')}
            </div>
            {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
            {v && (<>
              {hinweisStrips(v.hinweise)}
              {v.unbekannt.length > 0 && <MessageStrip design="Critical" hideCloseButton>{tb ? 'Die Texte der Schreiben enthalten' : 'Die Vorlage enthält'} Platzhalter, die das Portal nicht kennt: {v.unbekannt.join(', ')}. Sie bleiben gelb markiert stehen.</MessageStrip>}
              <div>
                <h4>Was das Portal einträgt {fehlt ? <ObjectStatus state="Critical">{fehlt} Stelle{fehlt === 1 ? '' : 'n'} fehlen noch – im Schreiben gelb markiert</ObjectStatus> : <ObjectStatus state="Positive">alles vorbelegt</ObjectStatus>}</h4>
                <div className="pj-foe-pruef">
                  {gruppen.map(([g, pp]) => (
                    <div key={g}><b>{g}</b>
                      <ul>{pp.map((p) => <li key={p.name} className={p.ok ? 'ok' : 'fehlt'} title={`{{${p.name}}}`}>{p.ok ? '✓' : '!'} {p.text}</li>)}</ul>
                    </div>
                  ))}
                </div>
              </div>
              {feld('Anlagen (eine je Zeile, Vorschlag des Portals)', (
                <TextArea rows={4} growing growingMaxRows={12} value={anlagen ?? ''} onInput={(ev) => setAnlagen(ev.target.value)} />))}
              {v.unterlagen.length > 0 && (
                <div>
                  <h4>Vereinsunterlagen als Anlage</h4>
                  <div className="pj-foe-haken">
                    {v.unterlagen.map((u) => (
                      <CheckBox key={u.id} checked={zeilen.includes(u.anlage)} onChange={(ev) => unterlageSetzen(u, ev.target.checked)}
                                text={`${u.anlage}${u.gueltig_bis ? ` (gültig bis ${dat(u.gueltig_bis)}${u.laeuft_ab ? ', läuft bald ab' : ''})` : ''}`} />
                    ))}
                  </div>
                  <Text className="portal-muted">Aus dem Register unter Einstellungen → Vereinsunterlagen. Die Dateien liegen in Paperless und werden dem Schreiben beigelegt.</Text>
                </div>
              )}
              <Text className="portal-muted">{tb
                ? `Das PDF ist die führende Fassung im Vereinslayout${d.paperless ? ' und wird beim Erstellen in Paperless abgelegt' : ''}; die unterschriebene Fassung legt man danach im Reiter ab. Den festen Wortlaut pflegt man unter Einstellungen → Förderung → „Texte der Schreiben“${v.quelle === 'STELLE' ? ' (für diese Förderstelle gelten eigene Texte)' : ''}, die Freitexte des Projekts im Reiter Förderung.`
                : 'Eigene Word-Vorlage: Fehlende Stellen sind im Word gelb markiert. Nach dem Unterschreiben lässt sich die fertige Fassung im Reiter in Paperless ablegen.'}</Text>
            </>)}
          </>)}
        </div>
      )}
    </Dialog>
    <PdfDialog url={vorschau?.url ?? null} title="Vorschau des Förderschreibens" filename={vorschau?.name ?? 'Foerderschreiben.pdf'} onClose={zuVorschau} /></>
  );
}
