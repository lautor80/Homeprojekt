import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Input, MessageBox, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO } from '../util';
import {
  MAX_ANWESEND, bedarfText, benoetigt, einzelPunkte, gleicheLage, paarKey, paareDerAnwesenden, prognose, rueckpruefung, type DcPaar, type DcSpieler,
} from '../../server/doppel/logik';
import type { DcDaten, DcSpieltag, LadeStand } from '../../server/doppel/daten';
import './doppelcheck.css';

/**
 * App „Doppel-Check“ (Sport, 25.12.2026): Mannschaftsführer haken an, wer beim Gegner da ist, stellen den Spielstand nach den Einzeln
 * ein und sehen die bisherigen Doppel der Anwesenden mit Sieg/Niederlage und die wahrscheinlichste Aufstellung. Gerechnet wird im
 * Browser (doppel/logik.ts). Anwesende und Spielstand merkt sich das Gerät je Spieltag; ein Spielbericht ist nicht nötig, steht dort
 * aber schon etwas, wird es vorbelegt.
 */
const DC = `${TCO}/doppel-check`;
interface Auswahl { heute: string; loeschen: boolean; spieltage: DcSpieltag[] }
interface Eingabe { anwesend: string[]; punkte: number }

const datum = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const datumKurz = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const anteil = (x: number) => (x < 0.01 ? '< 1 %' : `${Math.round(x * 100)} %`);
const nachname = (n: string) => n.split(',')[0];
const merkKey = (id: number) => `tco.doppelcheck.${id}`;
function gemerkt(id: number): Eingabe | null {
  try { const x = JSON.parse(localStorage.getItem(merkKey(id)) ?? 'null'); return x && Array.isArray(x.anwesend) && typeof x.punkte === 'number' ? x : null; } catch { return null; }
}

export function DoppelCheck() {
  const [params, setParams] = useSearchParams();
  const [a, setA] = useState<Auswahl | null>(null);
  const [d, setD] = useState<DcDaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [lade, setLade] = useState<LadeStand | null>(null);
  const [frage, setFrage] = useState<'gegner' | 'alle' | null>(null);

  useEffect(() => { api.get<Auswahl>(DC).then(setA).catch((e) => setFehler((e as Error).message)); }, []);
  // Vorauswahl: das nächste Spiel, sonst das letzte
  const id = Number(params.get('spieltag')) || (a ? (a.spieltage.find((s) => s.datum >= a.heute) ?? a.spieltage[a.spieltage.length - 1])?.id ?? null : null);
  const holen = useCallback(async (n: number) => {
    setFehler(null);
    try { const [x, l] = await Promise.all([api.get<DcDaten>(`${DC}/${n}`), api.get<LadeStand>(`${DC}/${n}/laden`)]); setD(x); setLade(l.laeuft ? l : null); }
    catch (e) { setD(null); setFehler((e as Error).message); }
  }, []);
  useEffect(() => { if (id) { setD(null); holen(id); } }, [id, holen]);

  // Laden läuft auf dem Server weiter – Stand alle zwei Sekunden holen
  const laeuft = !!lade?.laeuft;
  useEffect(() => {
    if (!laeuft || !id) return;
    const t = setInterval(() => {
      api.get<LadeStand>(`${DC}/${id}/laden`).then((l) => {
        setLade(l);
        if (l.laeuft) return;
        if (l.fehler) setFehler(l.fehler); else { if (l.text) toast(l.text, 7000); holen(id); }
      }).catch(() => { /* kurze Netzstörung: der nächste Takt versucht es wieder */ });
    }, 2000);
    return () => clearInterval(t);
  }, [laeuft, id, holen]);

  const starten = async () => { setFehler(null); try { setLade(await api.post<LadeStand>(`${DC}/${id}/laden`)); } catch (e) { setFehler((e as Error).message); } };
  const loeschen = async (was: 'gegner' | 'alle') => {
    try { toast((await api.del<{ text: string }>(was === 'alle' ? `${DC}/doppel` : `${DC}/${id}/doppel`)).text, 5000); await holen(id!); }
    catch (e) { setFehler((e as Error).message); }
  };

  return (
    <AppPage title="Doppel-Check" subtitle="Bisherige Doppel des Gegners am Spieltag"
             actions={<>
               {id && <Button icon="download-from-cloud" design="Emphasized" disabled={laeuft} onClick={starten}>{laeuft ? 'Lädt …' : 'Doppel laden'}</Button>}
               {a?.loeschen && d && <Button icon="delete" disabled={laeuft || !d.stand} onClick={() => setFrage('gegner')}>Gegner löschen</Button>}
               {a?.loeschen && <Button icon="delete" design="Transparent" disabled={laeuft} onClick={() => setFrage('alle')}>Alle Doppel löschen</Button>}
             </>}>
      <div className="dc">
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {laeuft && <MessageStrip design="Information" hideCloseButton>Spielberichte werden aus nuLiga geladen – {lade!.seiten} Seiten gelesen. Das dauert meist ein bis zwei Minuten, du kannst die Seite offen lassen.</MessageStrip>}
        {!a && !fehler && <BusyIndicator active />}
        {a && !a.spieltage.length && <Empty>Keine Spieltage der Aktiven und Senioren gefunden – oder du bist keiner Mannschaft als Mannschaftsführer zugeordnet.</Empty>}
        {a && a.spieltage.length > 0 && (
          <Select accessibleName="Spieltag" className="dc-wahl" onChange={(e) => setParams({ spieltag: (e.detail.selectedOption as HTMLElement).dataset.id! }, { replace: true })}>
            {a.spieltage.map((s) => <Option key={s.id} data-id={s.id} selected={s.id === id}>{datum(s.datum)} · {s.mannschaft} · {s.heim ? 'gegen' : 'bei'} {s.gegner}</Option>)}
          </Select>
        )}
        {id && !d && !fehler && <BusyIndicator active />}
        {d && <Spieltag key={d.spieltag.id} d={d} />}
      </div>
      <MessageBox open={!!frage} type="Confirm" titleText={frage === 'alle' ? 'Alle geladenen Doppel löschen?' : `Doppel von ${d?.spieltag.gegner ?? ''} löschen?`}
                  actions={['Löschen', 'Abbrechen']} emphasizedAction="Löschen"
                  onClose={(x) => { const f = frage; setFrage(null); if (x === 'Löschen' && f) loeschen(f); }}>
        {frage === 'alle' ? 'Das betrifft alle Gegner und alle Mannschaften.' : 'Das betrifft diesen Gegner in dieser Altersklasse. Begegnungen mit einem anderen Gegner fehlen dann auch dort.'} Neu laden kannst
        du nur, was nuLiga dann noch ohne Anmeldung zeigt. Eure eigenen Spielberichte bleiben erhalten.
      </MessageBox>
    </AppPage>
  );
}

function Spieltag({ d }: { d: DcDaten }) {
  const { spieltag: st, spiele } = d;
  const n = st.doppelZahl, alle = einzelPunkte(n);
  const [ein, setEin] = useState<Eingabe>(() => gemerkt(st.id) ?? { anwesend: d.bericht?.anwesend ?? [], punkte: d.bericht?.punkte ?? alle / 2 });
  const [nurLage, setNurLage] = useState(false);
  const [offen, setOffen] = useState<string | null>(null);
  const setze = (e: Eingabe) => { setEin(e); try { localStorage.setItem(merkKey(st.id), JSON.stringify(e)); } catch { /* ohne Speicher gilt es nur bis zum Neuladen */ } };

  const bedarfWir = benoetigt(ein.punkte, n), bedarfGegner = benoetigt(alle - ein.punkte, n);
  const anwesend = useMemo(() => { const k = new Set(ein.anwesend); return d.spieler.filter((s) => k.has(s.key)); }, [d.spieler, ein.anwesend]);
  const p = useMemo(() => prognose(anwesend, n, spiele, bedarfGegner), [anwesend, n, spiele, bedarfGegner]);
  const inLage = useMemo(() => spiele.filter((s) => gleicheLage(s, bedarfGegner, n)), [spiele, bedarfGegner, n]);
  const bisher = useMemo(() => new Map(paareDerAnwesenden(new Set(ein.anwesend), spiele).map((x) => [x.key, x])), [ein.anwesend, spiele]);
  const liste = useMemo(() => paareDerAnwesenden(new Set(ein.anwesend), nurLage ? inLage : spiele)
    .sort((x, y) => (p.paare.get(y.key) ?? 0) - (p.paare.get(x.key) ?? 0) || y.spiele.length - x.spiele.length), [ein.anwesend, nurLage, inLage, spiele, p]);
  const probe = useMemo(() => rueckpruefung(spiele, new Map(d.spieler.map((s) => [s.key, s.rang]))), [spiele, d.spieler]);

  return (
    <div className="dc-spalten">
      <div className="dc-links">
        <Section title="Spielstand nach den Einzeln">
          <div className="dc-stand">
            <span><strong>{ein.punkte}</strong>{st.eigene}</span><span aria-hidden="true">:</span><span><strong>{alle - ein.punkte}</strong>{st.gegner}</span>
          </div>
          <div className="dc-knoepfe">
            <Button disabled={ein.punkte >= alle} onClick={() => setze({ ...ein, punkte: ein.punkte + 2 })}>+ Einzel für uns</Button>
            <Button disabled={ein.punkte <= 0} onClick={() => setze({ ...ein, punkte: ein.punkte - 2 })}>+ Einzel für Gegner</Button>
          </div>
          <p className="dc-bedarf" aria-live="polite"><strong>{st.eigene} {bedarfText(bedarfWir, n)}.</strong><br />{st.gegner} {bedarfText(bedarfGegner, n)}.
            {n === 2 && ein.punkte * 2 === alle && ' Bei 1:1 in den Doppeln steht es 7:7, dann zählen die Sätze.'}</p>
        </Section>
        <Anwesende d={d} ein={ein} n={n} onAendern={(k) => setze({ ...ein, anwesend: k })} />
      </div>
      <div className="dc-rechts">
        <Section title="Wahrscheinliche Doppelaufstellung">
          {!spiele.length ? <Empty>Noch keine Doppel dieses Gegners gespeichert. Tippe oben auf „Doppel laden“.</Empty>
            : anwesend.length > MAX_ANWESEND ? <Empty>Bitte höchstens {MAX_ANWESEND} Anwesende wählen.</Empty>
            : !p.aufstellungen.length ? <Empty>Hake links mindestens {2 * n} Spieler an ({anwesend.length} gewählt).</Empty> : (
              <>
                <div className="dc-aufstellungen">
                  {p.aufstellungen.map((x, i) => (
                    <div key={x.paare.map((y) => y.a.key).join()} className={`dc-aufstellung${i ? '' : ' dc-aufstellung--erste'}`}>
                      <span className="dc-anteil">{anteil(x.anteil)}</span> <span className="portal-muted portal-small">{i ? `Alternative ${i}` : 'am wahrscheinlichsten'}</span>
                      <ol>
                        {x.paare.map((y, j) => {
                          const b = bisher.get(paarKey(y.a.key, y.b.key));
                          return (
                            <li key={y.a.key}><b>D{j + 1}</b><span>{nachname(y.a.name)} / {nachname(y.b.name)}
                              <span className="portal-muted portal-small dc-block">{b ? `${b.siege} gewonnen, ${b.niederlagen} verloren` : 'noch nie zusammen'}{y.summe != null && ` · Summe\u00a0${y.summe}`}</span></span></li>
                          );
                        })}
                      </ol>
                    </div>
                  ))}
                </div>
                <MessageStrip design={spiele.length < 5 || inLage.length < 3 ? 'Critical' : 'Information'} hideCloseButton>
                  Schätzung aus {spiele.length} Spieltagen, davon {inLage.length} in gleicher Ausgangslage.
                  {spiele.length < 5 || inLage.length < 3 ? ' Die Datenlage dafür ist dünn.' : ''}
                  {probe.geprueft > 0 && ` Rückblick: An ${probe.ersteDrei} von ${probe.geprueft} früheren Spieltagen war die gespielte Aufstellung unter den ersten drei.`}
                </MessageStrip>
              </>
            )}
        </Section>
        <Section title="Bisherige Paarungen der Anwesenden" count={liste.length}>
          <SegmentedButton accessibleName="Spieltage" onSelectionChange={(e) => setNurLage((e.detail.selectedItems[0] as HTMLElement).dataset.f === 'lage')}>
            <SegmentedButtonItem data-f="alle" selected={!nurLage}>Alle Spieltage</SegmentedButtonItem>
            <SegmentedButtonItem data-f="lage" selected={nurLage}>Gleiche Lage ({inLage.length})</SegmentedButtonItem>
          </SegmentedButton>
          {liste.length ? (
            <div className="dc-liste">
              {liste.map((x) => <Paar key={x.key} x={x} anteilHeute={p.aufstellungen.length ? p.paare.get(x.key) ?? 0 : null} offen={offen === x.key} onKlick={() => setOffen(offen === x.key ? null : x.key)} />)}
            </div>
          ) : <Empty>{ein.anwesend.length < 2 ? 'Hake links an, wer beim Gegner da ist.' : 'Von den Anwesenden hat hier noch kein Paar zusammen gespielt.'}</Empty>}
          <Text className="portal-muted portal-small">
            {d.stand ? `Aus nuLiga geladen am ${new Date(d.stand).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.` : 'Aus nuLiga noch nichts geladen.'}
            {d.offen > 0 && ` ${d.offen} Spielberichte noch nicht geladen.`}{d.gesperrt > 0 && ` ${d.gesperrt} Spielberichte zeigt nuLiga nur nach Anmeldung.`}
          </Text>
        </Section>
      </div>
    </div>
  );
}

function Anwesende({ d, ein, n, onAendern }: { d: DcDaten; ein: Eingabe; n: 2 | 3; onAendern: (keys: string[]) => void }) {
  const [alleZeigen, setAlleZeigen] = useState(false);
  const [suche, setSuche] = useState('');
  const gewaehlt = new Set(ein.anwesend);
  // zuerst, wer in dieser Mannschaft gemeldet ist oder zuletzt Doppel gespielt hat – die ganze Meldeliste ist oft sehr lang
  const einsaetze = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of d.spiele.slice(0, 20)) for (const x of s.doppel) for (const k of x.keys) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [d.spiele]);
  const nr = Number(/\s(\d{1,2})$/.exec(d.spieltag.gegner)?.[1] ?? 1);
  const wichtig = (s: DcSpieler) => gewaehlt.has(s.key) || s.mannschaft === nr || einsaetze.has(s.key);
  const kurz = d.spieler.filter(wichtig);
  const basis = alleZeigen || suche || kurz.length < 2 * n ? d.spieler : kurz;
  const zeilen = suche ? basis.filter((s) => s.name.toLowerCase().includes(suche.toLowerCase())) : basis;
  const reihenfolge = d.spieler.filter((s) => gewaehlt.has(s.key));
  return (
    <Section title="Wer ist beim Gegner da?" count={reihenfolge.length}
             actions={<Button design="Transparent" disabled={!reihenfolge.length} onClick={() => onAendern([])}>Leeren</Button>}>
      {!d.spieler.length ? <Empty>Keine Meldeliste und keine Doppel dieses Gegners im Portal. Tippe oben auf „Doppel laden“.</Empty> : (
        <>
          {d.spieler.length > 12 && <Input value={suche} placeholder="Name suchen" showClearIcon accessibleName="Name suchen" className="dc-suche" onInput={(e) => setSuche(e.target.value)} />}
          <div className="dc-spieler">
            {zeilen.map((s) => {
              const da = gewaehlt.has(s.key), platz = reihenfolge.indexOf(s);
              return (
                <button key={s.key} type="button" role="checkbox" aria-checked={da} className="dc-person" onClick={() => onAendern(da ? ein.anwesend.filter((k) => k !== s.key) : [...ein.anwesend, s.key])}>
                  <span className="dc-haken" aria-hidden="true">{da ? '✓' : ''}</span>
                  <span className="dc-person__name">{s.name}
                    <span className="portal-muted portal-small dc-block">{[s.rang != null && `Rang ${s.rang}`, s.lk != null && `LK ${s.lk.toFixed(1).replace('.', ',')}`, einsaetze.has(s.key) && `${einsaetze.get(s.key)} Doppel zuletzt`].filter(Boolean).join(' · ')}</span></span>
                  {da && s.rang != null && <ObjectStatus state="None">{platz < 2 * n ? `Platzziffer ${platz + 1}` : 'nur Doppel'}</ObjectStatus>}
                </button>
              );
            })}
            {!zeilen.length && <Empty>Kein Name gefunden.</Empty>}
          </div>
          {!suche && kurz.length < d.spieler.length && kurz.length >= 2 * n && (
            <Button design="Transparent" onClick={() => setAlleZeigen(!alleZeigen)}>{alleZeigen ? 'Weniger zeigen' : `Ganze Meldeliste zeigen (${d.spieler.length})`}</Button>
          )}
        </>
      )}
    </Section>
  );
}

function Paar({ x, anteilHeute, offen, onKlick }: { x: DcPaar; anteilHeute: number | null; offen: boolean; onKlick: () => void }) {
  return (
    <div>
      <button type="button" className="dc-paar" aria-expanded={offen} onClick={onKlick}>
        <strong className="dc-paar__name">{nachname(x.namen[0])} / {nachname(x.namen[1])}</strong>
        <span className="dc-paar__heute">{anteilHeute != null && <><span className="portal-small">heute {anteil(anteilHeute)}</span><span className="dc-balken" aria-hidden="true"><i style={{ width: `${anteilHeute * 100}%` }} /></span></>}</span>
        <span className="dc-paar__bilanz"><span className="dc-sieg">{x.siege} {x.siege === 1 ? 'Sieg' : 'Siege'}</span> · <span className="dc-nieder">{x.niederlagen} {x.niederlagen === 1 ? 'Niederlage' : 'Niederlagen'}</span></span>
        <span className="dc-paar__form" aria-label="Letzte Spiele, neuestes zuerst">
          {x.spiele.slice(0, 5).map((s, i) => <span key={i} className={`dc-form ${s.doppel.gewonnen ? 'dc-form--s' : s.doppel.gewonnen === false ? 'dc-form--n' : ''}`}>{s.doppel.gewonnen ? 'S' : s.doppel.gewonnen === false ? 'N' : '–'}</span>)}
        </span>
      </button>
      {offen && (
        <div className="dc-spiele">
          {x.spiele.map(({ spiel, doppel }) => (
            <div key={`${spiel.id}-${doppel.nr}`}>
              <span>{datumKurz(spiel.datum)}</span>
              <span>gegen {spiel.gegen}, Doppel {doppel.nr}<span className="portal-muted portal-small dc-block">{spiel.konkurrenz.replace(/^./, (c) => c.toUpperCase())}{spiel.einzel ? ` · nach den Einzeln ${spiel.einzel[0]}:${spiel.einzel[1]}` : ''}</span></span>
              <span className={doppel.gewonnen ? 'dc-sieg' : doppel.gewonnen === false ? 'dc-nieder' : ''}>{doppel.gewonnen ? 'Sieg' : doppel.gewonnen === false ? 'Niederlage' : 'offen'} {doppel.saetze}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
