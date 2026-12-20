import { useEffect, useState } from 'react';
import { Button, Icon, Input, Label, Popover, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Vereinskalender – Fahrgemeinschaften (Issue #807): bei Auswärtsspielen automatisch, sonst per Schalter der Pflege.
 * Darstellung (20.12.2026): Seitenleiste „Anfahrt“ rechts im Termin (`Anfahrt`), auf dem Handy eine Zeile (`AnfahrtZeile`),
 * die die Anfahrt in einem eigenen Fenster öffnet. Je Auto eine kompakte Karte: Fahrer, Abfahrt, freie Plätze und je Sitz ein
 * Kreis – grün mit Kürzel (Mitfahrer), „+“ (Mitfahren), gestrichelt (frei). Darunter „Noch ohne Fahrt“ (orange) und
 * „Kommt selbst“ (grau). In der Teilnehmerliste zeigt die Farbe jedes Namens die Fahrt (`fahrtArt`). Wer zugesagt und noch
 * keine Fahrt hat, sieht „Wie kommst du hin?“; Mannschaftsführer und Pflege tippen einen orangen Namen an und ordnen zu.
 */
const K = `${TCO}/kalender`;

interface Person { adrnr: string; name: string }
interface Fahrt {
  id: number; fahrer_adrnr: string; fahrer: string; plaetze: number; frei: number; abfahrt: string | null; treffpunkt: string; notiz: string | null;
  mitfahrer: Person[]; eigen: boolean;
}
export interface FahrtDaten {
  aktiv: boolean; automatisch: boolean; fahrten: Fahrt[]; ohne: Person[]; selbst: Person[];
  ich: { adrnr: string | null; fahrer: boolean; mitfahrt: number | null; selbst: boolean }; verwalten: boolean;
}
interface Form { plaetze: string; abfahrt: string; treffpunkt: string; notiz: string }

/** Kurzfassung: „2 Autos · 3 frei · 1 ohne Fahrt“ */
export function fahrtKurz(d: FahrtDaten | null): string {
  if (!d?.aktiv) return '';
  const frei = d.fahrten.reduce((s, f) => s + f.frei, 0);
  const teile = [d.fahrten.length === 1 ? '1 Auto' : `${d.fahrten.length} Autos`];
  if (d.fahrten.length) teile.push(`${frei} frei`);
  if (d.ohne.length) teile.push(`${d.ohne.length} ohne Fahrt`);
  return teile.join(' · ');
}

export type FahrtArt = 'fahrer' | 'mit' | 'ohne' | 'selbst';
/** Wie kommt jemand hin? – nach Adressnummer (Pflege) oder Name (Mitglieder sehen nur Namen) */
export function fahrtArt(d: FahrtDaten | null, p: { adrnr?: string; name: string }): FahrtArt | null {
  if (!d?.aktiv) return null;
  const gleich = (x: Person) => (p.adrnr ? x.adrnr === p.adrnr : x.name === p.name);
  if (d.fahrten.some((f) => (p.adrnr ? f.fahrer_adrnr === p.adrnr : f.fahrer === p.name))) return 'fahrer';
  if (d.fahrten.some((f) => f.mitfahrer.some(gleich))) return 'mit';
  if (d.selbst.some(gleich)) return 'selbst';
  if (d.ohne.some(gleich)) return 'ohne';
  return null;
}
export const FAHRT_TEXT: Record<FahrtArt, string> = { fahrer: 'fährt', mit: 'fährt mit', ohne: 'noch ohne Fahrt', selbst: 'kommt selbst' };

/** Kürzel für den Sitz-Kreis: „Jan Klein“ → „JK“ */
const kuerzel = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

/** Daten der Fahrgemeinschaft laden; `stand` lädt neu (z. B. nach einer geänderten Rückmeldung) */
export function useFahrten(id: number, stand: unknown) {
  const [d, setD] = useState<FahrtDaten | null>(null);
  const laden = () => api.get<FahrtDaten>(`${K}/${id}/fahrten`).then(setD).catch(() => setD(null));
  useEffect(() => { laden(); }, [id, stand]); // eslint-disable-line react-hooks/exhaustive-deps
  return { d, laden };
}

function Chip({ art, icon, text, ich, onClick, id, titel, children }: {
  art: 'fahrer' | 'mit' | 'ohne' | 'selbst' | 'frei' | 'los'; icon: string; text: string; ich?: boolean; onClick?: () => void; id?: string; titel?: string; children?: React.ReactNode;
}) {
  const cls = `portal-fg__chip portal-fg__chip--${art}${ich ? ' portal-fg__chip--ich' : ''}`;
  const inhalt = <><Icon name={icon} className="portal-fg__ico" />{text}{children}</>;
  return onClick
    ? <button type="button" id={id} className={cls} title={titel} onClick={onClick}>{inhalt}</button>
    : <span id={id} className={cls} title={titel}>{inhalt}</span>;
}

export function Anfahrt({ id, d, laden, pflege, zugesagt, vorschlagAbfahrt, onError }: {
  id: number; d: FahrtDaten | null; laden: () => Promise<unknown>; pflege: boolean; zugesagt: boolean;
  /** „Losfahren spätestens“ aus der Route – Vorschlag für die Abfahrt einer neuen Fahrt */
  vorschlagAbfahrt?: string; onError: (t: string) => void;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  /** offenes Zuordnen-Menü: für wen (adrnr) bzw. null für „Ich fahre mit …“ */
  const [menue, setMenue] = useState<{ adrnr: string | null; name: string; opener: string } | null>(null);
  async function lauf(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true);
    try { const r = await fn(); if (r?.text) toast(r.text, 4000); danach?.(); await laden(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  if (!d) return null;
  const schalter = (an: boolean | null) => lauf(() => api.put<{ text: string }>(`${K}/${id}/fahrgemeinschaft`, { an }));
  if (!d.aktiv) {
    return pflege ? (
      <div><Button design="Transparent" icon="car-rental" disabled={busy} onClick={() => schalter(true)}>Fahrgemeinschaft anbieten</Button></div>
    ) : null;
  }
  const eigene = d.fahrten.find((f) => f.eigen);
  const oeffnen = () => setForm(eigene
    ? { plaetze: String(eigene.plaetze), abfahrt: eigene.abfahrt ?? '', treffpunkt: eigene.treffpunkt, notiz: eigene.notiz ?? '' }
    : { plaetze: '3', abfahrt: vorschlagAbfahrt ?? '', treffpunkt: 'Clubhaus', notiz: '' });
  const sichern = () => form && lauf(() => api.put<{ text: string }>(`${K}/${id}/fahrten/ich`, {
    plaetze: Number(form.plaetze) || 1, abfahrt: form.abfahrt || null, treffpunkt: form.treffpunkt, notiz: form.notiz || null,
  }), () => setForm(null));
  const mit = (fid: number, dabei: boolean, adrnr?: string) => lauf(() => api.post<{ text: string }>(`${K}/${id}/fahrten/${fid}`, { dabei, ...(adrnr ? { adrnr } : {}) }));
  const selbst = (an: boolean, adrnr?: string) => lauf(() => api.post<{ text: string }>(`${K}/${id}/fahrten/selbst`, { an, ...(adrnr ? { adrnr } : {}) }));
  const zurueck = (fid: number) => lauf(() => api.del<{ text: string }>(`${K}/${id}/fahrten/${fid}`));
  const mitglied = !!d.ich.adrnr;
  const offen = mitglied && !d.ich.fahrer && !d.ich.mitfahrt && !d.ich.selbst;
  const kannMit = (f: Fahrt) => mitglied && !d.ich.fahrer && d.ich.mitfahrt !== f.id && f.frei > 0;
  const mitFrei = d.fahrten.filter((f) => f.frei > 0);
  const meineFahrt = d.fahrten.find((f) => f.id === d.ich.mitfahrt);

  return (
    <div className="portal-fg">
      {/* 1) Wie kommst du hin? – nur, wer zugesagt hat und noch nichts gewählt hat */}
      {zugesagt && offen && !form && (
        <div className="portal-fg__frage">
          <strong>Wie kommst du hin?</strong>
          <div className="portal-fg__knoepfe">
            <Button icon="car-rental" disabled={busy} tooltip={vorschlagAbfahrt ? `Abfahrt ${vorschlagAbfahrt} vorgeschlagen` : undefined} onClick={oeffnen}>Ich fahre</Button>
            <Button id={`fg-ich-${id}`} icon="person-placeholder" disabled={busy || !mitFrei.length} tooltip={mitFrei.length ? 'Bei einem Auto mitfahren' : 'Noch kein Fahrer mit freien Plätzen'}
                    onClick={() => setMenue({ adrnr: null, name: 'Du', opener: `fg-ich-${id}` })}>Mitfahren …</Button>
            <Button design="Transparent" disabled={busy} tooltip="Ich komme selbst hin" onClick={() => selbst(true)}>Selbst</Button>
          </div>
        </div>
      )}
      {d.ich.selbst && (
        <div className="portal-fg__info">
          <Text>Du kommst selbst.</Text>
          <Button design="Transparent" disabled={busy} onClick={() => selbst(false)}>Ändern</Button>
        </div>
      )}
      {meineFahrt && (
        <div className="portal-fg__info portal-fg__info--ok">
          <Text>Du fährst bei <strong>{meineFahrt.fahrer}</strong> mit{meineFahrt.abfahrt ? `, ${meineFahrt.abfahrt} Uhr` : ''} ab {meineFahrt.treffpunkt}.</Text>
        </div>
      )}

      {/* 2) Autos, kompakt */}
      {d.fahrten.length === 0 && !form && <Text className="portal-muted portal-small">Noch kein Fahrer – wer fährt, bietet hier Plätze an.</Text>}
      {d.fahrten.map((f) => (
        <div key={f.id} className={`portal-fg__auto${f.frei ? '' : ' portal-fg__auto--voll'}${f.eigen ? ' portal-fg__auto--eigen' : ''}`}>
          <div className="portal-fg__kopf">
            <Icon name="car-rental" className="portal-fg__ico portal-fg__ico--auto" />
            <strong className="portal-fg__fahrer">{f.fahrer}{f.eigen ? ' (du)' : ''}</strong>
            <span className="portal-fg__wann">{[f.abfahrt, f.treffpunkt].filter(Boolean).join(' ')}</span>
            <span className={`portal-fg__frei${f.frei ? '' : ' portal-fg__frei--voll'}`}>{f.frei ? `${f.frei} frei` : 'voll'}</span>
          </div>
          <div className="portal-fg__sitze">
            {f.mitfahrer.map((m) => {
              const ich = m.adrnr === d.ich.adrnr;
              const weg = ich || d.verwalten;
              return weg
                ? <button key={m.adrnr} type="button" className={`portal-fg__sitz portal-fg__sitz--mit${ich ? ' portal-fg__sitz--ich' : ''}`} disabled={busy}
                          title={ich ? 'Du – antippen zum Austragen' : `${m.name} – antippen zum Austragen`} aria-label={ich ? 'Mich austragen' : `${m.name} austragen`}
                          onClick={() => mit(f.id, false, ich ? undefined : m.adrnr)}>{kuerzel(m.name)}</button>
                : <span key={m.adrnr} className="portal-fg__sitz portal-fg__sitz--mit" title={m.name}>{kuerzel(m.name)}</span>;
            })}
            {Array.from({ length: f.frei }, (_, i) => (i === 0 && kannMit(f)
              ? <button key={i} type="button" className="portal-fg__sitz portal-fg__sitz--los" disabled={busy} title={`Bei ${f.fahrer} mitfahren`} aria-label={`Bei ${f.fahrer} mitfahren`}
                        onClick={() => mit(f.id, true)}><Icon name="add" /></button>
              : <span key={i} className="portal-fg__sitz portal-fg__sitz--frei" title="freier Platz" />))}
          </div>
          {(f.mitfahrer.length > 0 || f.notiz) && (
            <div className="portal-muted portal-small">{[f.mitfahrer.map((m) => m.name).join(', '), f.notiz].filter(Boolean).join(' · ')}</div>
          )}
          {(f.eigen || d.verwalten) && (
            <div className="portal-fg__aktionen">
              {f.eigen && <Button design="Transparent" icon="edit" disabled={busy} onClick={oeffnen}>Ändern</Button>}
              <Button design="Transparent" icon="delete" disabled={busy} tooltip="Fahrt zurückziehen (Mitfahrer werden benachrichtigt)" onClick={() => zurueck(f.id)}>Zurückziehen</Button>
            </div>
          )}
        </div>
      ))}
      {mitglied && !eigene && !form && !(zugesagt && offen) && (
        <button type="button" className="portal-fg__neu" disabled={busy} onClick={oeffnen}>
          <Icon name="car-rental" className="portal-fg__ico" />Ich fahre – Plätze anbieten
        </button>
      )}

      {form && (
        <div className="portal-fg__form">
          <div className="portal-fg__form-zeile">
            <div><Label>Freie Plätze</Label><Input type="Number" value={form.plaetze} style={{ width: '100%' }} onInput={(x) => setForm({ ...form, plaetze: x.target.value })} /></div>
            <div><Label>Abfahrt</Label><Input value={form.abfahrt} maxlength={5} placeholder="HH:MM" style={{ width: '100%' }} onInput={(x) => setForm({ ...form, abfahrt: x.target.value })} /></div>
          </div>
          <div><Label>Treffpunkt</Label><Input value={form.treffpunkt} maxlength={120} style={{ width: '100%' }} onInput={(x) => setForm({ ...form, treffpunkt: x.target.value })} /></div>
          <div><Label>Notiz</Label><Input value={form.notiz} maxlength={300} placeholder="z. B. Kombi, Taschen passen" style={{ width: '100%' }} onInput={(x) => setForm({ ...form, notiz: x.target.value })} /></div>
          <div className="portal-fg__knoepfe">
            <Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button>
            <Button design="Transparent" onClick={() => setForm(null)}>Abbrechen</Button>
          </div>
        </div>
      )}

      {/* 3) noch ohne Fahrt / kommt selbst */}
      {d.ohne.length > 0 && (
        <div>
          <Label showColon>{d.verwalten ? 'Noch ohne Fahrt (antippen zum Zuordnen)' : 'Noch ohne Fahrt'}</Label>
          <div className="portal-fg__namen">
            {d.ohne.map((o) => (d.verwalten
              ? <Chip key={o.adrnr} id={`fg-o-${id}-${o.adrnr}`} art="ohne" icon="question-mark" text={o.adrnr === d.ich.adrnr ? `${o.name} (du)` : o.name} ich={o.adrnr === d.ich.adrnr}
                      onClick={busy ? undefined : () => setMenue({ adrnr: o.adrnr, name: o.name, opener: `fg-o-${id}-${o.adrnr}` })} />
              : <Chip key={o.adrnr} art="ohne" icon="question-mark" text={o.adrnr === d.ich.adrnr ? `${o.name} (du)` : o.name} ich={o.adrnr === d.ich.adrnr} />))}
          </div>
        </div>
      )}
      {d.selbst.length > 0 && (
        <div>
          <Label showColon>Kommt selbst</Label>
          <div className="portal-fg__namen">
            {d.selbst.map((o) => (d.verwalten && o.adrnr !== d.ich.adrnr
              ? <Chip key={o.adrnr} art="selbst" icon="journey-arrive" text={o.name} titel="Wieder auf „noch ohne Fahrt“ setzen" onClick={busy ? undefined : () => selbst(false, o.adrnr)}><Icon name="decline" className="portal-fg__x" /></Chip>
              : <Chip key={o.adrnr} art="selbst" icon="journey-arrive" text={o.name} ich={o.adrnr === d.ich.adrnr} />))}
          </div>
        </div>
      )}

      {menue && (
        <Popover open opener={menue.opener} placement="Bottom" headerText={menue.adrnr ? `${menue.name} fährt mit …` : 'Bei wem fährst du mit?'} onClose={() => setMenue(null)}>
          <div className="portal-fg__menue">
            {mitFrei.length === 0 && <Text className="portal-muted">Kein Auto mit freiem Platz.</Text>}
            {mitFrei.map((f) => (
              <Button key={f.id} design="Transparent" icon="car-rental" disabled={busy}
                      onClick={() => { const a = menue.adrnr; setMenue(null); mit(f.id, true, a ?? undefined); }}>
                {f.fahrer} ({f.frei} frei{f.abfahrt ? `, ${f.abfahrt} Uhr` : ''})
              </Button>
            ))}
            {menue.adrnr && (
              <Button design="Transparent" icon="journey-arrive" disabled={busy} onClick={() => { const a = menue.adrnr!; setMenue(null); selbst(true, a); }}>kommt selbst</Button>
            )}
          </div>
        </Popover>
      )}

      {pflege && (
        <div>
          {d.automatisch
            ? <Button design="Transparent" disabled={busy} onClick={() => schalter(false)}>Fahrgemeinschaft ausschalten</Button>
            : <Button design="Transparent" disabled={busy} onClick={() => schalter(null)}>Automatisch (nur Auswärtsspiele)</Button>}
        </div>
      )}
    </div>
  );
}

/** Handy/schmal: eine Zeile „Anfahrt · 3 frei · du: noch offen“, öffnet die Anfahrt in einem eigenen Fenster */
export function AnfahrtZeile({ d, route, onOeffnen }: { d: FahrtDaten; route?: string; onOeffnen: () => void }) {
  const ich = d.ich.fahrer ? { t: 'du fährst', k: 'mit' } : d.ich.mitfahrt ? { t: 'du fährst mit', k: 'mit' } : d.ich.selbst ? { t: 'du kommst selbst', k: 'selbst' }
    : d.ohne.some((o) => o.adrnr === d.ich.adrnr) ? { t: 'du: noch offen', k: 'ohne' } : null;
  return (
    <button type="button" className="portal-fg__zeile" onClick={onOeffnen}>
      <Icon name="car-rental" className="portal-fg__ico portal-fg__ico--auto" />
      <span className="portal-fg__zeile-text"><strong>Anfahrt</strong> · {route ?? fahrtKurz(d)}</span>
      {ich && <span className={`portal-fg__chip portal-fg__chip--${ich.k}`}>{ich.t}</span>}
      <Icon name="slim-arrow-right" className="portal-fg__ico" />
    </button>
  );
}
