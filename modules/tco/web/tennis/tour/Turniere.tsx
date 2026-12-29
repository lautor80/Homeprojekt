import { useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip } from '@ui5/webcomponents-react';
import { fehlerText, STATUS_TEXT, tagKurz, tourApi, wocheKurz, type SpielKurz, type SpielSeite, type TurnierKurz, type TurnierVoll } from './api';
import { Forderungen } from './Forderungen';
import { TurnierMeldung } from './MeinSpieler';
import { ansehbar, PUNKTE, RUNDEN_NAME } from './regeln';
import { Karte, Formkurve, KatMarke, ProfilKnopf } from './teile';

const kurzText = (t: TurnierKurz): string =>
  t.meinErgebnis ? `Du: ${t.meinErgebnis.runde}` : t.status === 'fertig' && t.sieger ? `Sieger: ${t.sieger}` : t.ichGemeldet ? `${STATUS_TEXT[t.status]} · du bist dabei` : STATUS_TEXT[t.status];

function Seite({ x, saetze, i, sieger }: { x: SpielSeite | null; saetze: [number, number][] | null; i: 0 | 1; sieger: 0 | 1 | null }) {
  return (
    <span className="tco-tour-seite" data-sieger={sieger === i} data-ich={!!x?.ich}>
      <span className="tco-tour-seite__name">{x ? <>{x.gesetzt ? <small>{x.gesetzt} </small> : null}{x.name}{x.cpu ? <small> (CPU)</small> : null}</> : '–'}</span>
      {saetze && <span className="tco-tour-seite__saetze">{saetze.map((s, n) => <span key={n}>{s[i]}</span>)}</span>}
    </span>
  );
}
function Spiel({ s, onSpiel }: { s: SpielKurz; onSpiel: (id: string) => void }) {
  const ich = !!(s.a?.ich || s.b?.ich), namen = `${s.a?.name ?? 'offen'} gegen ${s.b?.name ?? 'offen'}`;
  const inhalt = (
    <>
      {s.status === 'laeuft' && <span className="tco-tour-marke" data-art="live">Live</span>}
      <Seite x={s.a} saetze={s.saetze} i={0} sieger={s.sieger} /><Seite x={s.b} saetze={s.saetze} i={1} sieger={s.sieger} />
    </>
  );
  return s.status === 'offen' || !s.a || !s.b || (s.status === 'fertig' && !ansehbar(s.termin))
    ? <div className="tco-tour-spiel" data-ich={ich}>{inhalt}</div>
    : <button type="button" className="tco-tour-spiel" data-ich={ich} onClick={() => onSpiel(s.id)} aria-label={`${namen}: ${s.status === 'laeuft' ? 'live zuschauen' : 'Spiel ansehen'}`} title={s.status === 'laeuft' ? 'Live zuschauen' : 'Spiel ansehen'}>{inhalt}</button>;
}

/** Tableau als Baum: eine Spalte je Runde, die Spiele einer Runde stehen zwischen ihren beiden Vorgängern */
function Tableau({ t, onSpiel }: { t: TurnierVoll; onSpiel: (id: string) => void }) {
  const runden = Array.from({ length: t.runden }, (_, r) => t.spiele.filter((s) => s.runde === r).sort((a, b) => a.pos - b.pos));
  if (!t.spiele.length) return <span className="tco-tour-leise">Das Tableau wird nach dem Meldeschluss ausgelost. Gesetzt wird nach der Rangliste, freie Plätze füllt der Computer.</span>;
  return (
    <div className="tco-tour-tableau" tabIndex={0} role="group" aria-label={`Tableau ${t.name}`}>
      {runden.map((spiele, r) => (
        <div key={r} className="tco-tour-runde">
          <h4>{RUNDEN_NAME(t.runden, r)}{spiele[0] && <span className="tco-tour-leise"> · {tagKurz(spiele[0].termin)}</span>}</h4>
          <div className="tco-tour-runde__spiele">{spiele.map((s) => <Spiel key={s.id} s={s} onSpiel={onSpiel} />)}</div>
        </div>
      ))}
    </div>
  );
}

export function Turniere({ stand, spieler, onSpiel, onProfil, onNeu }: { /** Profil eines Teilnehmers öffnen */ onProfil: (wer: string) => void; /** ändert sich, wenn neu geladen werden soll */ stand: number; /** false: noch kein eigener Tour-Spieler */ spieler: boolean; onSpiel: (id: string) => void; onNeu: () => void }) {
  const [liste, setListe] = useState<TurnierKurz[] | null>(null);
  const [woche, setWoche] = useState<string | null>(null);
  const [voll, setVoll] = useState<TurnierVoll | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [nr, setNr] = useState(0);
  const gewaehlt = liste?.find((t) => t.woche === woche) ?? null, id = gewaehlt?.id ?? null;

  useEffect(() => {
    let alt = false;
    tourApi.turniere().then((l) => {
      if (alt) return;
      setListe(l);
      setWoche((w) => (w && l.some((t) => t.woche === w) ? w : (l.find((t) => t.status === 'laeuft') ?? l.find((t) => t.status === 'anmeldung') ?? l[l.length - 1])?.woche ?? null));
    }).catch((e) => { if (!alt) setFehler(`Der Turnierkalender konnte nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, [stand, nr]);
  useEffect(() => {
    if (!id) return;
    let alt = false;
    tourApi.turnier(id).then((t) => { if (!alt) setVoll(t); }).catch((e) => { if (!alt) setFehler(`Das Turnier konnte nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, [id, stand, nr]);
  const tableau = voll && voll.id === id ? voll : null;
  /** vor der Auslosung: Rundenzahl aus der Feldgröße */
  const runden = tableau?.runden ?? Math.max(1, Math.round(Math.log2(Math.max(2, gewaehlt?.feld ?? 8))));
  /** nach An- oder Abmelden lädt die Seite den Stand neu; der Zähler „stand“ ändert sich und holt Kalender und Tableau frisch */
  const neu = onNeu;

  return (
    <div className="tco-tour-turniere">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {!liste && !fehler && <BusyIndicator active delay={300} />}
      {liste && !liste.length && <Karte><span className="tco-tour-leise">Es gibt noch keine Turniere.</span></Karte>}
      {liste && liste.length > 0 && (
        <div className="tco-tour-kalender" role="radiogroup" aria-label="Turnierkalender">
          {liste.map((t) => (
            <button key={t.woche} type="button" role="radio" aria-checked={t.woche === woche} className="tco-tour-woche" onClick={() => setWoche(t.woche)}>
              <span className="tco-tour-leise">Woche ab {wocheKurz(t.woche)}</span><KatMarke kat={t.kategorie} /><b>{t.name}</b><span className="tco-tour-leise">{kurzText(t)}</span>
            </button>
          ))}
        </div>
      )}
      {gewaehlt && (
        <div className="tco-tour-turnier">
          <Karte titel="Tableau" zusatz="freie Plätze füllt der Computer auf (CPU)" rechts={<Button icon="refresh" design="Transparent" accessibleName="Aktualisieren" tooltip="Aktualisieren" onClick={() => setNr((n) => n + 1)} />}>
            {!id ? <span className="tco-tour-leise">Dieses Turnier ist noch nicht angelegt. Die Anmeldung öffnet in der Woche davor.</span>
              : tableau ? <Tableau t={tableau} onSpiel={onSpiel} /> : !fehler && <BusyIndicator active delay={300} />}
            {tableau && tableau.spiele.some((s) => s.status !== 'offen') && <span className="tco-tour-leise tco-tour-klein">Tippe auf ein laufendes oder beendetes Spiel, um es in 3D anzusehen. Das Ergebnis eines laufenden Spiels steht erst nach dem Ende im Tableau.</span>}
          </Karte>
          <div className="tco-tour-spalte">
            <Karte titel="Turnier"><TurnierMeldung key={`${gewaehlt.id}-${gewaehlt.meinPlan}`} t={gewaehlt} onGeaendert={neu} /></Karte>
            {tableau && tableau.teilnehmer.length > 0 && (
              <Karte titel={gewaehlt.status === 'anmeldung' ? 'Schon gemeldet' : 'Teilnehmer'} zusatz="Stärke: höchstens 5 Sterne">
                <ul className="tco-tour-liste tco-tour-teilnehmer">
                  {tableau.teilnehmer.map((x) => (
                    <li key={x.wer ?? x.name}>
                      <span><ProfilKnopf wer={x.wer} name={x.name} onProfil={onProfil} />{x.ich && <span className="tco-tour-marke" data-art="marke">du</span>}{x.gesetzt !== null && <span className="tco-tour-leise tco-tour-klein"> gesetzt {x.gesetzt}</span>}{x.cpu && <span className="tco-tour-leise tco-tour-klein"> CPU</span>}</span>
                      <span className="tco-tour-teilnehmer__wert"><Formkurve kurve={x.kurve} />{x.sterne !== null && <span role="img" className="tco-tour-sterne" aria-label={`Stärke ${x.sterne.toLocaleString('de-DE')} von 5 Sternen`}>{x.sterne.toLocaleString('de-DE')} ★</span>}</span>
                    </li>
                  ))}
                </ul>
                <span className="tco-tour-leise tco-tour-klein">Tippe auf einen Namen, um Stärken, Schwächen und Ergebnisse zu sehen.</span>
              </Karte>
            )}
            <Karte titel="Ranglistenpunkte" zusatz={`Kategorie ${gewaehlt.kategorie}`}>
              <ul className="tco-tour-liste">
                {PUNKTE[gewaehlt.kategorie].slice(0, runden).map((p, i) => (
                  <li key={i}><span>{i === 0 ? 'Turniersieg' : `${RUNDEN_NAME(runden, runden - i)} erreicht`}</span><b>{p.toLocaleString('de-DE')}</b></li>
                ))}
              </ul>
              <span className="tco-tour-leise tco-tour-klein">Gezählt wird die Runde, in der du ausscheidest. Wer in der ersten Runde verliert, bekommt keine Punkte.</span>
            </Karte>
          </div>
        </div>
      )}
      <Forderungen stand={stand} spieler={spieler} onSpiel={onSpiel} onNeu={onNeu} />
    </div>
  );
}
