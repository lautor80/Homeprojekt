import { useEffect, useState } from 'react';
import { Button, Icon, Input, Label, Popover, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Vereinskalender – Fahrgemeinschaften (Issue #807): bei Auswärtsspielen automatisch, sonst per Schalter der Pflege.
 * Darstellung (19.12.2026): in der Teilnehmerliste je Auto eine Karte – Fahrer blau mit Auto, Mitfahrer grün mit Person, freie
 * Plätze gestrichelt („+ Mitfahren“), Zugesagte ohne Fahrt orange, „kommt selbst“ grau. Wer zugesagt und noch keine Fahrt hat,
 * sieht oben „Wie kommst du hin?“ mit „Ich fahre“, „Ich fahre mit …“ und „Komme selbst“. Mannschaftsführer und Pflege tippen
 * einen orangen Namen an und ordnen ihn einem Auto zu.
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

/** Kopfzeile der Teilnehmerliste: „2 Autos · 3 Plätze frei · 1 noch ohne Fahrt“ */
export function fahrtKurz(d: FahrtDaten | null): string {
  if (!d?.aktiv) return '';
  const frei = d.fahrten.reduce((s, f) => s + f.frei, 0);
  const teile = [d.fahrten.length === 1 ? '1 Auto' : `${d.fahrten.length} Autos`];
  if (d.fahrten.length) teile.push(frei === 1 ? '1 Platz frei' : `${frei} Plätze frei`);
  if (d.ohne.length) teile.push(`${d.ohne.length} noch ohne Fahrt`);
  return ` · ${teile.join(' · ')}`;
}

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

export function Fahrgemeinschaft({ id, d, laden, pflege, zugesagt, onError }: {
  id: number; d: FahrtDaten | null; laden: () => Promise<unknown>; pflege: boolean; zugesagt: boolean; onError: (t: string) => void;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  /** offenes Zuordnen-Menü: für wen (adrnr) bzw. „ich“ für „Ich fahre mit …“ */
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
    : { plaetze: '3', abfahrt: '', treffpunkt: 'Clubhaus', notiz: '' });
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
          <Icon name="question-mark" className="portal-fg__ico" />
          <span className="portal-fg__frage-text"><strong>Wie kommst du hin?</strong> Du hast zugesagt, aber noch keine Fahrt.</span>
          <Button icon="car-rental" disabled={busy} onClick={oeffnen}>Ich fahre</Button>
          <Button id={`fg-ich-${id}`} icon="person-placeholder" disabled={busy || !mitFrei.length} tooltip={mitFrei.length ? undefined : 'Noch kein Fahrer mit freien Plätzen'}
                  onClick={() => setMenue({ adrnr: null, name: 'Du', opener: `fg-ich-${id}` })}>Ich fahre mit …</Button>
          <Button design="Transparent" disabled={busy} onClick={() => selbst(true)}>Komme selbst</Button>
        </div>
      )}
      {d.ich.selbst && (
        <div className="portal-fg__info">
          <Text>Du kommst selbst.</Text>
          <Button design="Transparent" disabled={busy} onClick={() => selbst(false)}>Doch fahren oder mitfahren</Button>
        </div>
      )}
      {meineFahrt && (
        <div className="portal-fg__info">
          <Text>Du fährst bei <strong>{meineFahrt.fahrer}</strong> mit{meineFahrt.abfahrt ? ` · ${meineFahrt.abfahrt} Uhr` : ''} ab {meineFahrt.treffpunkt}.</Text>
        </div>
      )}

      {/* 2) Autos */}
      {d.fahrten.length === 0 && !form && <Text className="portal-muted portal-small">Noch kein Fahrer – wer fährt, bietet hier Plätze an.</Text>}
      <div className="portal-fg__autos">
        {d.fahrten.map((f) => (
          <div key={f.id} className={`portal-fg__auto${f.frei ? '' : ' portal-fg__auto--voll'}`}>
            <div className="portal-fg__kopf">
              <Chip art="fahrer" icon="car-rental" text={f.fahrer} ich={f.eigen} />
              <span className="portal-fg__wann">{[f.abfahrt && `${f.abfahrt} Uhr`, f.treffpunkt].filter(Boolean).join(' · ')}</span>
              <span className={`portal-fg__frei${f.frei ? '' : ' portal-fg__frei--voll'}`}>{f.frei ? `${f.frei} frei` : 'voll'}</span>
            </div>
            <div className="portal-fg__sitze">
              {f.mitfahrer.map((m) => {
                const ich = m.adrnr === d.ich.adrnr;
                return (ich || d.verwalten)
                  ? <Chip key={m.adrnr} art="mit" icon="person-placeholder" text={m.name} ich={ich} titel={ich ? 'Austragen' : `${m.name} austragen`}
                          onClick={busy ? undefined : () => mit(f.id, false, ich ? undefined : m.adrnr)}><Icon name="decline" className="portal-fg__x" /></Chip>
                  : <Chip key={m.adrnr} art="mit" icon="person-placeholder" text={m.name} />;
              })}
              {Array.from({ length: f.frei }, (_, i) => (i === 0 && kannMit(f)
                ? <Chip key={i} art="los" icon="add" text="Mitfahren" onClick={busy ? undefined : () => mit(f.id, true)} />
                : <Chip key={i} art="frei" icon="person-placeholder" text="frei" />))}
            </div>
            {f.notiz && <div className="portal-muted portal-small">{f.notiz}</div>}
            {(f.eigen || d.verwalten) && (
              <div className="portal-fg__aktionen">
                {f.eigen && <Button design="Transparent" icon="edit" disabled={busy} onClick={oeffnen}>Ändern</Button>}
                <Button design="Transparent" icon="delete" disabled={busy} tooltip="Fahrt zurückziehen (Mitfahrer werden benachrichtigt)"
                        onClick={() => zurueck(f.id)}>Zurückziehen</Button>
              </div>
            )}
          </div>
        ))}
        {/* nicht doppelt: solange „Wie kommst du hin?“ steht, bietet der Hinweis schon „Ich fahre“ an */}
        {mitglied && !eigene && !form && !(zugesagt && offen) && (
          <button type="button" className="portal-fg__auto portal-fg__auto--neu" disabled={busy} onClick={oeffnen}>
            <Icon name="car-rental" className="portal-fg__ico" />Ich fahre – Plätze anbieten
          </button>
        )}
      </div>

      {form && (
        <div className="portal-fg__form">
          <div><Label>Freie Plätze</Label><Input type="Number" value={form.plaetze} style={{ width: '5rem' }} onInput={(x) => setForm({ ...form, plaetze: x.target.value })} /></div>
          <div><Label>Abfahrt</Label><Input value={form.abfahrt} maxlength={5} placeholder="HH:MM" style={{ width: '6rem' }} onInput={(x) => setForm({ ...form, abfahrt: x.target.value })} /></div>
          <div style={{ flex: '1 1 10rem' }}><Label>Treffpunkt</Label><Input value={form.treffpunkt} maxlength={120} style={{ width: '100%' }} onInput={(x) => setForm({ ...form, treffpunkt: x.target.value })} /></div>
          <div style={{ flex: '2 1 12rem' }}><Label>Notiz</Label><Input value={form.notiz} maxlength={300} placeholder="z. B. Kombi, Taschen passen" style={{ width: '100%' }} onInput={(x) => setForm({ ...form, notiz: x.target.value })} /></div>
          <Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button>
          <Button design="Transparent" onClick={() => setForm(null)}>Abbrechen</Button>
        </div>
      )}

      {/* 3) noch ohne Fahrt / kommt selbst */}
      {d.ohne.length > 0 && (
        <div>
          <Label showColon>{d.verwalten ? 'Noch ohne Fahrt (antippen zum Zuordnen)' : 'Noch ohne Fahrt'}</Label>
          <div className="portal-fg__sitze">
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
          <div className="portal-fg__sitze">
            {d.selbst.map((o) => (d.verwalten && o.adrnr !== d.ich.adrnr
              ? <Chip key={o.adrnr} art="selbst" icon="journey-arrive" text={o.name} titel="Wieder auf „noch ohne Fahrt“ setzen" onClick={busy ? undefined : () => selbst(false, o.adrnr)}><Icon name="decline" className="portal-fg__x" /></Chip>
              : <Chip key={o.adrnr} art="selbst" icon="journey-arrive" text={o.name} ich={o.adrnr === d.ich.adrnr} />))}
          </div>
        </div>
      )}

      <div className="portal-fg__legende">
        <Chip art="fahrer" icon="car-rental" text="fährt" />
        <Chip art="mit" icon="person-placeholder" text="fährt mit" />
        <Chip art="ohne" icon="question-mark" text="noch offen" />
        <Chip art="selbst" icon="journey-arrive" text="kommt selbst" />
      </div>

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
