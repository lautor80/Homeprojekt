import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Text, ToggleButton,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { heute } from '@core/datum';
import { DIALOG_BREITE, istKlein } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';

/**
 * Platz buchen: „Freie Zeit suchen“ und Warteliste (server/platz/frei.ts).
 */
const PB = `${TCO}/platz`;
const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const tagKurz = (d: string) => WT[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7];
const UHR = Array.from({ length: 33 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`).concat(['23:00', '23:30', '24:00']).filter((u, i, a) => a.indexOf(u) === i);

export interface Treffer { platz_id: number; platz: string; art: string; datum: string; von: string; bis: string }

/** Suche: Zeitraum, Wochentage, Uhrzeit, Dauer, Art → freie Zeiten; Antippen öffnet den Buchungsdialog */
export function FreieZeitDialog({ arten, onClose, onWahl }: { arten: ('HALLE' | 'FREI')[]; onClose: () => void; onWahl: (t: Treffer, dauer: number) => void }) {
  // die letzte Suche merken – wer jede Woche dienstags abends spielt, sucht so mit einem Tipp
  const gemerkt = (() => { try { return JSON.parse(localStorage.getItem('tco.platz.suche') ?? 'null'); } catch { return null; } })() as null | { tage: number; wt: string; von: string; bis: string; dauer: number; art: string };
  const [tage, setTage] = useState(gemerkt?.tage ?? 7);
  const [wt, setWt] = useState(gemerkt?.wt ?? '1234567');
  const [von, setVon] = useState(gemerkt?.von ?? '17:00');
  const [bis, setBis] = useState(gemerkt?.bis ?? '22:00');
  const [dauer, setDauer] = useState(gemerkt?.dauer ?? 60);
  const [art, setArt] = useState<'ALLE' | 'HALLE' | 'FREI'>((gemerkt?.art as 'ALLE') ?? 'ALLE');
  const [erg, setErg] = useState<{ treffer: Treffer[]; mehr: boolean } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function suchen() {
    setBusy(true); setFehler(null);
    try {
      setErg(await api.post<{ treffer: Treffer[]; mehr: boolean }>(`${PB}/suche`, { ab: heute(), tage, wochentage: wt, zeit_von: von, zeit_bis: bis, dauer, art }));
      try { localStorage.setItem('tco.platz.suche', JSON.stringify({ tage, wt, von, bis, dauer, art })); } catch { /* egal */ }
    } catch (e) { setFehler((e as Error).message); setErg(null); } finally { setBusy(false); }
  }
  useEffect(() => { void suchen(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tageListe = [...new Set((erg?.treffer ?? []).map((t) => t.datum))];
  const umschalten = (n: number) => { const s = String(n); setWt(wt.includes(s) ? wt.replace(s, '') : [...wt, s].sort().join('')); };
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Freie Zeit suchen" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="search" disabled={busy || !wt || von >= bis} onClick={suchen}>Suchen</Button>
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <FormGrid>
          <FieldBox label="Zeitraum" wide>
            <SegmentedButton onSelectionChange={(e) => setTage(Number((e.detail.selectedItems[0] as HTMLElement).dataset.n))}>
              {[7, 14].map((n) => <SegmentedButtonItem key={n} data-n={n} selected={tage === n}>nächste {n} Tage</SegmentedButtonItem>)}
            </SegmentedButton>
          </FieldBox>
          <FieldBox label="Wochentage" wide>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem' }}>
              {WT.map((t, i) => <ToggleButton key={t} pressed={wt.includes(String(i + 1))} onClick={() => umschalten(i + 1)}>{t}</ToggleButton>)}
            </div>
          </FieldBox>
          <FieldBox label="ab">
            <Select style={{ width: '100%' }} onChange={(e) => setVon((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(0, -1).map((u) => <Option key={u} data-u={u} selected={u === von}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="bis spätestens">
            <Select style={{ width: '100%' }} onChange={(e) => setBis((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(1).map((u) => <Option key={u} data-u={u} selected={u === bis}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Dauer">
            <Select style={{ width: '100%' }} onChange={(e) => setDauer(Number((e.detail.selectedOption as HTMLElement).dataset.d))}>
              {[60, 90, 120].map((d) => <Option key={d} data-d={d} selected={d === dauer}>{d === 60 ? '1 Std.' : d === 90 ? '1,5 Std.' : '2 Std.'}</Option>)}
            </Select>
          </FieldBox>
          {arten.length > 1 && (
            <FieldBox label="Plätze">
              <Select style={{ width: '100%' }} onChange={(e) => setArt((e.detail.selectedOption as HTMLElement).dataset.a as 'ALLE')}>
                <Option data-a="ALLE" selected={art === 'ALLE'}>alle</Option>
                <Option data-a="HALLE" selected={art === 'HALLE'}>Halle</Option>
                <Option data-a="FREI" selected={art === 'FREI'}>Freiplätze</Option>
              </Select>
            </FieldBox>
          )}
        </FormGrid>
        {busy && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
        {!busy && erg && !erg.treffer.length && <Empty>In diesem Zeitraum ist nichts frei. Tipp: Tippe im Kalender eine belegte Zeit an und setz dich auf die Warteliste.</Empty>}
        {!busy && erg && tageListe.map((d) => (
          <Section key={d} title={`${tagKurz(d)} ${dat(d)}`} flush>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem' }}>
              {erg.treffer.filter((t) => t.datum === d).map((t) => (
                <Button key={`${t.platz_id}-${t.von}`} onClick={() => onWahl(t, dauer)} tooltip={`${t.platz} am ${dat(d)} ab ${t.von} Uhr buchen`}>
                  {t.von} · {t.platz}
                </Button>
              ))}
            </div>
          </Section>
        ))}
        {!busy && erg?.mehr && <Text className="portal-muted portal-small">Es gibt noch mehr freie Zeiten – Zeitraum oder Uhrzeit enger fassen.</Text>}
      </div>
    </Dialog>,
    document.body,
  );
}

interface Stand { wartende: number; erreichbar: boolean; frist: number; kurz: number; alle_stunden: number }
const zeitText = (m: number) => (m % 60 ? `${m} Minuten` : m === 60 ? '1 Stunde' : `${m / 60} Stunden`);

/** belegte Zeit antippen → auf die Warteliste (für diesen Platz oder jeden Platz der Art); bei langen Belegungen ist die Wunschzeit wählbar */
export function WartelisteDialog({ platz, platzId, art, datum, von, bis, raster, dauerMin, dauerMax, ab, onClose }: {
  platz: string; platzId: number; art: 'HALLE' | 'FREI'; datum: string; von: string; bis: string; raster: number; dauerMin: number; dauerMax: number;
  /** Minute des Tages, ab der noch gebucht werden kann */
  ab: number; onClose: (eingetragen: boolean) => void;
}) {
  const ende = min(bis) || 1440;
  const uhr = (m: number) => (m >= 1440 ? '24:00' : hhmm(m));
  const beginne: number[] = [];
  for (let m = min(von); m < ende; m += raster) if (m >= ab && (m + dauerMin <= ende || m === min(von))) beginne.push(m);
  const [start, setStart] = useState(beginne[0] ?? min(von));
  const [dauer, setDauer] = useState(Math.min(dauerMax, ende - (beginne[0] ?? min(von))));
  const enden: number[] = [];
  for (let m = start + Math.min(dauerMin, ende - start); m <= Math.min(ende, start + dauerMax); m += raster) enden.push(m);
  const schluss = enden.includes(start + dauer) ? start + dauer : enden[enden.length - 1];
  const [jeder, setJeder] = useState(false);
  const [stand, setStand] = useState<Stand | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    let aktiv = true;
    api.get<Stand>(`${PB}/vormerkungen/stand?platz_id=${platzId}&datum=${datum}&von=${uhr(start)}&bis=${uhr(schluss)}`)
      .then((s) => { if (aktiv) setStand(s); }).catch(() => { if (aktiv) setStand(null); });
    return () => { aktiv = false; };
  }, [platzId, datum, start, schluss]);
  async function eintragen() {
    setBusy(true); setFehler(null);
    try {
      toast((await api.post<{ text: string }>(`${PB}/vormerkungen`, { platz_id: platzId, datum, von: uhr(start), bis: uhr(schluss), jeder_platz: jeder })).text, 6000);
      onClose(true);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText="Belegt – auf die Warteliste?" style={{ width: DIALOG_BREITE.S }} onClose={() => onClose(false)}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="bell" disabled={busy || !beginne.length} onClick={eintragen}>Auf die Warteliste</Button>
              <Button onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <Text><b>{platz}</b>, {tagKurz(datum)} {dat(datum)}, {von}–{bis} Uhr ist belegt.</Text>
        {!beginne.length && <MessageStrip design="Critical" hideCloseButton>Diese Zeit lässt sich nicht mehr buchen.</MessageStrip>}
        {beginne.length > 0 && (beginne.length > 1 || enden.length > 1) && (
          <FormGrid>
            <FieldBox label="Wunschzeit von">
              <Select style={{ width: '100%' }} accessibleName="Wunschzeit von" onChange={(e) => setStart(Number((e.detail.selectedOption as HTMLElement).dataset.m))}>
                {beginne.map((m) => <Option key={m} data-m={m} selected={m === start}>{uhr(m)} Uhr</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="bis">
              <Select style={{ width: '100%' }} accessibleName="Wunschzeit bis" onChange={(e) => setDauer(Number((e.detail.selectedOption as HTMLElement).dataset.m) - start)}>
                {enden.map((m) => <Option key={m} data-m={m} selected={m === schluss}>{uhr(m)} Uhr</Option>)}
              </Select>
            </FieldBox>
          </FormGrid>
        )}
        {stand && <Text>{stand.wartende ? `Vor dir ${stand.wartende === 1 ? 'wartet schon 1 Person' : `warten schon ${stand.wartende} Personen`}.` : 'Bisher wartet niemand – du kämst zuerst an die Reihe.'}</Text>}
        {stand && <Text>{stand.frist > 0
          ? `Wird die Zeit frei, bekommst du eine Nachricht, sobald du an der Reihe bist. Sie ist dann ${zeitText(stand.frist)} für dich reserviert (am letzten Tag ${zeitText(stand.kurz)}, nachts läuft die Frist nicht).${stand.alle_stunden ? ` ${stand.alle_stunden === 1 ? 'In der letzten Stunde' : `In den letzten ${stand.alle_stunden} Stunden`} vor Buchungsschluss erfahren es alle gleichzeitig, und wer zuerst bucht, bekommt den Platz.` : ''}`
          : 'Wird die Zeit frei, bekommen alle Wartenden eine Nachricht. Wer zuerst bucht, bekommt den Platz.'}</Text>}
        {stand && !stand.erreichbar && (
          <MessageStrip design="Critical" hideCloseButton>Die Nachricht erreicht dich zurzeit nicht. Schalte Push auf deinem Handy ein (Benutzermenü → Benachrichtigungen, Platz buchen → Warteliste) oder hinterlege eine E-Mail-Adresse.</MessageStrip>
        )}
        <CheckBox text={art === 'HALLE' ? 'auch ein anderer Hallenplatz ist recht' : 'auch ein anderer Freiplatz ist recht'} checked={jeder} onChange={(e) => setJeder(e.target.checked)} />
      </div>
    </Dialog>,
    document.body,
  );
}

export interface WartelistenAngebot { platz_id: number; platz: string; von: string; bis: string; frist: string }
interface Vormerkung { id: number; platz: string; art: string; jeder_platz: boolean; datum: string; von: string; bis: string; position: number; angebot: WartelistenAngebot | null }

/** eigene Einträge der Warteliste; `stand` ändert sich, wenn neu zu laden ist */
export function useWarteliste(stand: unknown) {
  const [liste, setListe] = useState<Vormerkung[]>([]);
  const laden = () => api.get<{ liste: Vormerkung[] }>(`${PB}/vormerkungen`).then((r) => setListe(r.liste)).catch(() => setListe([]));
  useEffect(() => { void laden(); }, [stand]);
  return { liste, laden };
}

/** mir angebotene Zeiten: über allen Reitern, mit „Jetzt buchen“ (Buchungsdialog) und „Ablehnen“ */
export function WartelistenAngebote({ liste, onBuchen, onGeaendert }: { liste: Vormerkung[]; onBuchen: (datum: string, a: WartelistenAngebot) => void; onGeaendert: () => void }) {
  const [busy, setBusy] = useState(false);
  const angebote = liste.filter((v) => v.angebot);
  if (!angebote.length) return null;
  async function ablehnen(id: number) {
    setBusy(true);
    try { toast((await api.del<{ text: string }>(`${PB}/vormerkungen/${id}`)).text); } catch (e) { toast((e as Error).message); } finally { setBusy(false); onGeaendert(); }
  }
  return (
    <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>
      <b>Warteliste: Du bist an der Reihe.</b> Diese Zeit ist für dich reserviert:
      {angebote.map((v) => (
        <div key={v.id} className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.25rem' }}>
          <Text>{v.angebot!.platz}, {tagKurz(v.datum)} {dat(v.datum)}, {v.angebot!.von}–{v.angebot!.bis} Uhr · bis {v.angebot!.frist} Uhr</Text>
          <Button design="Emphasized" icon="accept" disabled={busy} onClick={() => onBuchen(v.datum, v.angebot!)}>Jetzt buchen</Button>
          <Button design="Transparent" icon="decline" disabled={busy} onClick={() => ablehnen(v.id)}>Ablehnen</Button>
        </div>
      ))}
    </MessageStrip>
  );
}

/** Meine Buchungen: worauf ich warte, mit Position und Löschen */
export function MeineWarteliste({ liste, onGeaendert }: { liste: Vormerkung[]; onGeaendert: () => void }) {
  const wartend = liste.filter((v) => !v.angebot);
  if (!wartend.length) return null;
  async function loeschen(id: number) {
    try { toast((await api.del<{ text: string }>(`${PB}/vormerkungen/${id}`)).text); } catch (e) { toast((e as Error).message); } finally { onGeaendert(); }
  }
  return (
    <Section title="Warteliste" count={wartend.length} flush>
      <div className="portal-mz__liste">
        {wartend.map((v) => (
          <div key={v.id} className="portal-mz__eintrag portal-mz__eintrag--gesperrt" style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto' }}>
            <div className="portal-mz__tag">
              <span className="portal-mz__tag-nr">{Number(v.datum.slice(8, 10))}</span>
              <span className="portal-mz__tag-wt">{tagKurz(v.datum)}</span>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="portal-mz__art">{v.jeder_platz ? (v.art === 'HALLE' ? 'Halle (jeder Platz)' : 'jeder Freiplatz') : v.platz} · {v.von}–{v.bis} Uhr</div>
              <div className="portal-mz__info"><span>{dat(v.datum)}</span><span>Position {v.position}{v.position === 1 ? ' – als Nächster dran' : ''}</span></div>
            </div>
            <Button design="Transparent" icon="delete" tooltip="Warteliste verlassen" onClick={() => loeschen(v.id)} />
          </div>
        ))}
      </div>
    </Section>
  );
}

interface Angebot { an: boolean; felder: string[]; je_woche: number; seit: string | null; geraet: boolean; kanal: string; tageszeiten: { k: string; text: string; von: string; bis: string }[] }

/** Freie Stunden anbieten lassen (server/platz/angebot.ts): Wunschzeiten wählen und ausdrücklich einschalten – jederzeit abschaltbar */
export function AngebotDialog({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState<Angebot | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get<Angebot>(`${PB}/angebot`).then(setA).catch((e) => setFehler((e as Error).message)); }, []);
  const umschalten = (f: string) => setA((x) => x && ({ ...x, felder: x.felder.includes(f) ? x.felder.filter((y) => y !== f) : [...x.felder, f] }));
  async function tun(f: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { toast((await f()).text, 6000); onClose(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const stunde = (u: string) => String(Number(u.slice(0, 2)));
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Freie Stunden anbieten lassen" style={istKlein() ? undefined : { width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste
              startContent={a?.an ? <Button design="Negative" icon="bell" disabled={busy} onClick={() => tun(() => api.del<{ text: string }>(`${PB}/angebot`))}>Ausschalten</Button> : undefined}
              endContent={<>
                <Button design="Emphasized" disabled={busy || !a?.felder.length} onClick={() => a && tun(() => api.put<{ text: string }>(`${PB}/angebot`, { felder: a.felder, je_woche: a.je_woche }))}>
                  {a?.an ? 'Sichern' : 'Ja, Angebote schicken'}
                </Button>
                <Button onClick={onClose}>Abbrechen</Button>
              </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {!a && !fehler && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
        {a && <>
          <Text>Wann könntest du spontan spielen (Uhrzeiten von–bis)? Ist am nächsten Tag zu einer dieser Zeiten die Halle frei, bekommst du am Abend vorher eine Nachricht. Gebucht wird dadurch nichts – wer zuerst bucht, bekommt den Platz.</Text>
          {a.an && <MessageStrip design="Positive" hideCloseButton>Eingeschaltet seit {dat(a.seit ?? '')}.</MessageStrip>}
          {a.kanal === 'push' && !a.geraet && (
            <MessageStrip design="Critical" hideCloseButton>Die Nachricht kommt als Push aufs Handy. Schalte dafür Push auf deinem Handy ein: Benutzermenü → Benachrichtigungen.</MessageStrip>
          )}
          <div role="group" aria-label="Wunschzeiten" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {WT.map((t, i) => (
              <div key={t} className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem', alignItems: 'center' }}>
                <Text style={{ width: '2rem', fontWeight: 'bold' }}>{t}</Text>
                {a.tageszeiten.map((z) => {
                  const f = `${i + 1}${z.k}`;
                  return <ToggleButton key={f} pressed={a.felder.includes(f)} accessibleName={`${t} ${z.text}, ${stunde(z.von)} bis ${stunde(z.bis)} Uhr`} onClick={() => umschalten(f)}>{stunde(z.von)}–{stunde(z.bis)}</ToggleButton>;
                })}
              </div>
            ))}
          </div>
          <FieldBox label="Höchstens">
            <Select style={{ width: '100%', maxWidth: '16rem' }} onChange={(e) => { const n = Number((e.detail.selectedOption as HTMLElement).dataset.n); setA({ ...a, je_woche: n }); }}>
              {[1, 2, 3].map((n) => <Option key={n} data-n={n} selected={n === a.je_woche}>{n === 1 ? 'eine Nachricht je Woche' : `${n} Nachrichten je Woche`}</Option>)}
            </Select>
          </FieldBox>
        </>}
      </div>
    </Dialog>,
    document.body,
  );
}
