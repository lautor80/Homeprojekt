import { useEffect, useRef, useState } from 'react';
import { fehlerMelden } from '@core/fehler';
import { Button, Icon, ObjectStatus } from '@ui5/webcomponents-react';
import { useKlein } from '@core/geraet';
import { AMPEL, type Analyse, type Note, type Urteil } from './logik/coach';
import { LAENGE, type Punkt2 } from './logik/platz';
import { Spiel, type SpielOpt } from './logik/spiel';
import { AUFSCHLAEGE, SCHLAGARTEN, type AufschlagArt, type Kontakt, type SchlagArt } from './logik/taktik';
import { DURCHGAENGE } from './logik/uebungen';
import { FORMATE, grosserPunkt, punkteText } from './logik/zaehlen';
import type { Schwung } from './szene/figur';
import { Szene, type Bild } from './szene/szene';
import type { Zeit } from './speicher';
import { Ton } from './ton';

/**
 * Tennissimulator – das Spielfeld: 3D-Ansicht, Bedienung (Ziel antippen, Schlagart wählen, Stellung setzen) und die
 * Anzeigen darüber (Spielstand, Coach, Bewertung). Der Ablauf selbst steckt in logik/spiel.ts.
 */
const NOTE_STATE: Record<Note, 'Positive' | 'Information' | 'Critical' | 'Negative'> = { stark: 'Positive', gut: 'Information', ok: 'Critical', schwach: 'Negative' };
const ARTEN = Object.keys(SCHLAGARTEN) as SchlagArt[], AUF = Object.keys(AUFSCHLAEGE) as AufschlagArt[];

interface Hud {
  amZug: boolean; aufschlag: boolean; wartet: boolean; gewaehlt: boolean; stellbar: boolean; volley: boolean;
  analyse: Analyse | null; urteil: Urteil | null; ende: { sieger: 0 | 1; grund: string } | null; meldung: string | null; fertig: boolean; nr: number;
}
const LEER: Hud = { amZug: false, aufschlag: false, wartet: false, gewaehlt: false, stellbar: false, volley: false, analyse: null, urteil: null, ende: null, meldung: null, fertig: false, nr: 0 };

export function Platz({ opt, zeit, ton, verein, onFertig, onAbbruch }: {
  opt: SpielOpt; zeit: Zeit; ton: boolean; verein: string; onFertig: (s: Spiel) => void; onAbbruch: () => void;
}) {
  const rahmen = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), frist = useRef<HTMLDivElement>(null);
  const spiel = useRef<Spiel | null>(null), szene = useRef<Szene | null>(null), klang = useRef(new Ton());
  const [hud, setHud] = useState<Hud>(LEER);
  const [art, setArt] = useState<SchlagArt>('topspin');
  const [auf, setAuf] = useState<AufschlagArt>('slice');
  const [vor, setVor] = useState(false);
  const [pause, setPause] = useState(false);
  const [tipp, setTipp] = useState(opt.modus === 'coach');
  const [fehler, setFehler] = useState<string | null>(null);
  const [, neu] = useState(0);
  const klein = useKlein();
  // aktuelle Werte für die Zeichenschleife (läuft außerhalb von React)
  const z = useRef({ art, auf, vor, pause, tipp, ziel: null as Punkt2 | null, stellung: null as Punkt2 | null, weiterAb: 0, zonenVon: null as unknown });
  Object.assign(z.current, { art, auf, vor, pause, tipp });
  klang.current.an = ton;
  const halten = opt.modus !== 'match' || zeit === 'halt';

  const waehlen = (ziel: Punkt2 | null = z.current.ziel) => {
    const sp = spiel.current, p = sp?.punkt;
    if (!sp || !p?.amZug || !ziel) return;
    z.current.ziel = ziel;
    p.waehlen({ ziel, art: p.lage!.aufschlag ? z.current.auf : z.current.art, vor: z.current.vor });
    klang.current.wahl();
    setHud((h) => ({ ...h, gewaehlt: true, wartet: false }));
  };
  const weiter = (nochmal = false) => {
    const sp = spiel.current; if (!sp || !sp.punkt.ende) return;
    if (sp.fertig && !nochmal) return onFertig(sp);
    sp.neuerPunkt(nochmal);
    z.current.ziel = null; z.current.stellung = null; z.current.weiterAb = 0;
    setVor(false);
    setHud({ ...LEER, nr: sp.punktNr });
  };
  const weiterRef = useRef(weiter); weiterRef.current = weiter;
  const waehlenRef = useRef(waehlen); waehlenRef.current = waehlen;

  useEffect(() => {
    const c = canvas.current!, r = rahmen.current!;
    let s: Szene;
    const sp = new Spiel(opt);
    spiel.current = sp;
    try { s = new Szene(c, opt.belag, verein, [opt.ich.hand === 'links', sp.gegner.hand === 'links']); } catch (e) {
      setFehler(`Die 3D-Ansicht startet in diesem Browser nicht (${(e as Error).message}).`);
      return;
    }
    szene.current = s;
    setHud({ ...LEER, nr: 1 });
    const messen = () => s.groesse(r.clientWidth, r.clientHeight);
    messen();
    const ro = new ResizeObserver(messen); ro.observe(r);
    let zuletzt = performance.now(), lauf = 0, jubel: [number, number] = [0, 0];
    const schwung = (k: Kontakt, aufschlag: boolean): Schwung => (aufschlag ? 'aufschlag' : k.volley ? (k.ball.y > 2.15 ? 'schmetter' : k.schlag === 'VH' ? 'volleyVH' : 'volleyRH') : k.schlag);
    const bild = (): Bild => {
      const p = sp.punkt, f = [0, 1].map((i) => {
        const o = p.ort(i as 0 | 1), v = p.lauf(i as 0 | 1), l = p.lage, le = p.letzter[i];
        let sw: Schwung | null = null, bis = 0, hoehe = 1;
        if (l && l.schlaeger === i && l.kontakt.t - p.t < 1) { sw = schwung(l.kontakt, !!l.aufschlag); bis = l.kontakt.t - p.t; hoehe = l.kontakt.ball.y; }
        else if (le && p.t - le.t < 0.75) { sw = schwung(le.kontakt, le.aufschlag); bis = le.t - p.t; hoehe = le.kontakt.ball.y; }
        return { x: o.x, z: o.z, vx: v.x, vz: v.z, schwung: sw, bis, hoehe, jubel: jubel[i] };
      }) as Bild['figuren'];
      const zuMir = p.schlag && p.schlag.lage.schlaeger === 1 && p.schlag.ausgang !== 'netz';
      return {
        ball: p.ball(), ballSichtbar: true, figuren: f,
        ziel: p.amZug || (p.schlag?.lage.schlaeger === 0 && p.t - p.schlag.weg.t0 < 0.6) ? z.current.ziel : null,
        stellung: z.current.stellung, landung: zuMir && p.t < p.schlag!.weg.t0 + p.schlag!.weg.bogen.dauer ? p.schlag!.landung : null,
        treffpunkt: p.amZug && !p.lage!.aufschlag ? p.lage!.kontakt.stand : null,
      };
    };
    const schleife = (jetzt: number) => {
      lauf = requestAnimationFrame(schleife);
      const echt = Math.min(0.05, (jetzt - zuletzt) / 1000); zuletzt = jetzt;
      const p = sp.punkt, zc = z.current;
      // Zeit: Pause, Anhalten bzw. Zeitlupe, solange du am Zug bist und noch nichts gewählt hast
      let faktor = zc.pause ? 0 : 1;
      if (faktor && p.amZug && !p.wahl && !p.lage!.aufschlag && p.schlag) {
        const seit = p.t - p.schlag.weg.t0, rest = p.lage!.kontakt.t - p.t;
        if (halten) faktor = seit > Math.min(0.32, p.schlag.weg.bogen.dauer * 0.4) || rest < 0.25 ? 0 : 1;
        else if (zeit === 'lupe') faktor = 0.4;
      }
      const dt = echt * faktor;
      if (dt > 0) {
        for (const e of sp.weiter(dt)) {
          if (e.typ === 'schlag') {
            klang.current.schlag(e.hart);
            if (e.seite === 0) { zc.stellung = null; setHud((h) => ({ ...h, amZug: false, gewaehlt: false, analyse: null, urteil: sp.letztes, stellbar: true, meldung: null })); }
            else { zc.ziel = null; setHud((h) => ({ ...h, stellbar: false })); }
          } else if (e.typ === 'aufsprung') { klang.current.aufsprung(); s.aufsprung(e.ort, e.gut); }
          else if (e.typ === 'netz') klang.current.netz();
          else if (e.typ === 'fehler') { zc.ziel = null; setHud((h) => ({ ...h, meldung: e.text, urteil: null })); }
          else if (e.typ === 'ende') {
            klang.current.punkt(e.sieger === 0); jubel = e.sieger === 0 ? [0.01, 0] : [0, 0.01];
            zc.weiterAb = opt.modus === 'match' && !sp.fertig ? performance.now() + 2600 : 0;
            setHud((h) => ({ ...h, amZug: false, stellbar: false, ende: e, fertig: sp.fertig, urteil: sp.letztes ?? h.urteil }));
          }
        }
      }
      for (const i of [0, 1]) if (jubel[i] > 0) jubel[i] = jubel[i] > 1.2 ? 0 : jubel[i] + echt;
      if (p !== sp.punkt) jubel = [0, 0];
      if (zc.weiterAb && performance.now() > zc.weiterAb) { zc.weiterAb = 0; weiterRef.current(); }
      // du bist am Zug: Anzeige und Zielzonen einmal je Lage
      if (p.amZug && zc.zonenVon !== p.lage) {
        zc.zonenVon = p.lage; zc.ziel = null;
        const an = opt.modus === 'match' ? null : sp.analyse();
        setHud((h) => ({ ...h, amZug: true, aufschlag: !!p.lage!.aufschlag, wartet: p.wartet, gewaehlt: false, volley: p.lage!.kontakt.volley, analyse: an, urteil: p.lage!.aufschlag && p.zweiter ? h.urteil : null, stellbar: false, meldung: p.lage!.aufschlag && p.zweiter ? h.meldung : null }));
      }
      const zeigen = p.amZug && zc.tipp && opt.modus !== 'match' ? sp.analyse() : null;
      s.zonenZeigen(zeigen ? zeigen.zonen : null, zeigen?.spanne);
      if (frist.current) {
        const l = p.lage, offen = p.amZug && l && !l.aufschlag && p.schlag;
        frist.current.style.transform = `scaleX(${offen ? Math.max(0, Math.min(1, (l.kontakt.t - p.t) / (l.kontakt.t - p.schlag!.weg.t0))) : 0})`;
      }
      s.zeichnen(bild(), dt);
    };
    lauf = requestAnimationFrame(schleife);
    return () => { cancelAnimationFrame(lauf); ro.disconnect(); s.entsorgen(); szene.current = null; spiel.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- ein Spiel je Einbau; Einstellungen kommen über Refs

  // Ziel antippen (gegnerische Hälfte) bzw. eigene Stellung setzen (eigene Hälfte)
  const tippen = (e: React.PointerEvent) => {
    const sp = spiel.current, s = szene.current; if (!sp || !s || pause) return;
    const o = s.platzOrt(e.clientX, e.clientY); if (!o) return;
    const p = sp.punkt;
    if (p.amZug && o.z < 0.5) waehlen({ x: Math.max(-5.2, Math.min(5.2, o.x)), z: Math.max(-LAENGE - 1.2, Math.min(-0.8, o.z)) });
    else if (!p.amZug && o.z > 0.6 && p.stellen({ x: Math.max(-5, Math.min(5, o.x)), z: Math.min(LAENGE + 3, o.z) })) z.current.stellung = { x: Math.max(-5, Math.min(5, o.x)), z: Math.max(1.4, Math.min(LAENGE + 3, o.z)) };
  };
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, ui5-input, ui5-dialog')) return;
      const sp = spiel.current; if (!sp) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 5) {
        if (sp.punkt.lage?.aufschlag && sp.punkt.amZug) { if (AUF[n - 1]) { setAuf(AUF[n - 1]); z.current.auf = AUF[n - 1]; waehlenRef.current(); } }
        else if (ARTEN[n - 1]) { setArt(ARTEN[n - 1]); z.current.art = ARTEN[n - 1]; waehlenRef.current(); }
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (sp.punkt.ende) weiterRef.current(); else if (e.key === ' ') { z.current.vor = !z.current.vor; setVor(z.current.vor); waehlenRef.current(); }
      } else if (e.key.toLowerCase() === 'p') setPause((x) => !x);
      else if (e.key.toLowerCase() === 't') setTipp((x) => !x);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const sp = spiel.current, st = sp?.stand, pt = st ? punkteText(st) : ['', ''], gp = st && !hud.ende ? grosserPunkt(st) : null;
  const vollbild = () => { const r = rahmen.current!; if (document.fullscreenElement) void document.exitFullscreen(); else void r.requestFullscreen?.().catch(fehlerMelden('Vollbild')); neu((x) => x + 1); };
  const arten = hud.amZug && hud.aufschlag ? AUF.map((a) => ({ id: a, ...AUFSCHLAEGE[a], aktiv: auf === a })) : ARTEN.map((a) => ({ id: a, ...SCHLAGARTEN[a], aktiv: art === a }));
  const an = hud.analyse, ue = opt.uebung;
  return (
    <div className="tco-tennis" ref={rahmen}>
      <canvas ref={canvas} className="tco-tennis__bild" onPointerDown={tippen} aria-label="Tennisplatz: Ziel auf der gegnerischen Hälfte antippen" />
      {fehler && <div className="tco-tennis__mitte"><div className="tco-tennis__karte"><strong>Tennissimulator</strong><p>{fehler}</p><Button onClick={onAbbruch}>Zurück</Button></div></div>}

      {/* Spielstand */}
      {sp && st && (
        <div className="tco-tennis__stand" role="status" aria-label="Spielstand">
          {sp.training ? (
            <><div className="tco-tennis__stand-titel">{ue!.name}</div>
              <div className="tco-tennis__stand-zeile"><span>Durchgang</span><b>{Math.min(sp.punktNr, DURCHGAENGE)} / {DURCHGAENGE}</b></div>
              <div className="tco-tennis__stand-zeile"><span>Taktik-Wert</span><b>{sp.bewertet.length ? sp.schnitt : '–'}</b></div></>
          ) : (
            <>{[0, 1].map((i) => (
              <div key={i} className="tco-tennis__stand-zeile">
                <span className="tco-tennis__auf" data-an={st.aufschlag === i && st.sieger === null}>●</span>
                <span className="tco-tennis__name">{sp.u.profile[i].name}</span>
                {st.saetze.map((x, j) => <b key={j} className="tco-tennis__satz">{x[i]}</b>)}
                {st.sieger === null && <b className="tco-tennis__satz">{st.tiebreak ? '' : st.spiele[i]}</b>}
                {st.sieger === null && <b className="tco-tennis__punkte">{pt[i]}</b>}
              </div>
            ))}
              <div className="tco-tennis__stand-fuss">{gp ? `${gp.text} ${gp.seite === 0 ? 'für dich' : `für ${sp.gegner.name}`}` : st.tiebreak ? (st.tbBis === 10 ? 'Match-Tiebreak' : 'Tiebreak') : FORMATE[st.format].name}{sp.bewertet.length ? ` · Taktik ${sp.schnitt}` : ''}</div></>
          )}
        </div>
      )}
      <div className="tco-tennis__knoepfe">
        {opt.modus !== 'match' && <Button icon="lightbulb" design={tipp ? 'Emphasized' : 'Default'} tooltip="Zielzonen und Empfehlung des Coachs ein- oder ausblenden (T)" accessibleName="Tipp des Coachs" onClick={() => setTipp(!tipp)} />}
        <Button icon={pause ? 'play' : 'pause'} tooltip={pause ? 'Weiter (P)' : 'Pause (P)'} accessibleName="Pause" onClick={() => setPause(!pause)} />
        <Button icon={document.fullscreenElement ? 'exit-full-screen' : 'full-screen'} tooltip="Vollbild" accessibleName="Vollbild" onClick={vollbild} />
        <Button icon="decline" tooltip="Spiel beenden" accessibleName="Spiel beenden" onClick={onAbbruch} />
      </div>

      {/* Coach: Lage, Empfehlung, Bewertung */}
      <div className="tco-tennis__coach" aria-live="polite">
        {hud.amZug && an && (
          <div className="tco-tennis__karte" data-ampel={an.ampel}>
            <div className="tco-tennis__ampel"><i /><i /><i /><strong>{hud.aufschlag ? (sp?.punkt.zweiter ? 'Zweiter Aufschlag' : 'Dein Aufschlag') : AMPEL[an.ampel].name}</strong></div>
            {!hud.aufschlag && <p>{AMPEL[an.ampel].text}</p>}
            {ue && sp!.eintraege.filter((e) => e.punktNr === sp!.punktNr).length === 0 && <p className="tco-tennis__aufgabe">{ue.text}</p>}
            {tipp ? an.tipps.map((t, i) => (
              <button key={i} type="button" className="tco-tennis__tipp" onClick={() => { const w = t.b.wahl; if (hud.aufschlag) setAuf(w.art as AufschlagArt); else setArt(w.art as SchlagArt); setVor(w.vor); Object.assign(z.current, hud.aufschlag ? { auf: w.art } : { art: w.art }, { vor: w.vor }); waehlen(w.ziel); }}>
                <b>{i === 0 ? 'Empfehlung' : 'Auch gut'}: {t.name}</b><span>{t.grund}</span>
              </button>
            )) : <p className="tco-tennis__leise">Entscheide selbst. Mit dem Lampen-Knopf zeigt der Coach Zielzonen und Empfehlung.</p>}
          </div>
        )}
        {!hud.amZug && hud.urteil && !hud.ende && (
          <div className="tco-tennis__karte tco-tennis__karte--urteil" data-note={hud.urteil.note}>
            <ObjectStatus state={NOTE_STATE[hud.urteil.note]} inverted>{hud.urteil.titel} · {hud.urteil.punkte}</ObjectStatus>
            {opt.modus !== 'match' && <p>{hud.urteil.text}</p>}
            {opt.modus !== 'match' && hud.urteil.note !== 'stark' && <p className="tco-tennis__leise">Besser: {hud.urteil.empfehlung}</p>}
          </div>
        )}
      </div>

      {hud.meldung && !hud.ende && <div className="tco-tennis__meldung">{hud.meldung}</div>}
      {hud.amZug && !hud.gewaehlt && !pause && (
        <div className="tco-tennis__hinweis">{hud.aufschlag ? 'Aufschlag wählen und ins Aufschlagfeld tippen' : hud.volley ? 'Volley: Ziel auf der anderen Seite antippen' : 'Schlag wählen und Ziel auf der anderen Seite antippen'}</div>
      )}
      {hud.stellbar && !hud.ende && opt.modus !== 'match' && <div className="tco-tennis__hinweis tco-tennis__hinweis--klein">Eigene Hälfte antippen: dorthin stellst du dich</div>}

      {/* Punktende */}
      {hud.ende && (
        <div className="tco-tennis__mitte">
          <div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg={hud.ende.sieger === 0}>
            <strong>{hud.ende.sieger === 0 ? 'Punkt für dich' : `Punkt für ${sp?.gegner.name}`}</strong>
            <span>{hud.ende.grund}</span>
            {hud.urteil && (
              <div className="tco-tennis__urteil">
                <ObjectStatus state={NOTE_STATE[hud.urteil.note]} inverted>{hud.urteil.titel} · {hud.urteil.punkte}</ObjectStatus>
                <p><b>Dein letzter Schlag:</b> {hud.urteil.deine}. {hud.urteil.text}</p>
                {hud.urteil.note !== 'stark' && <p><b>Besser:</b> {hud.urteil.empfehlung}. {hud.urteil.grund}</p>}
              </div>
            )}
            {ue && <p className="tco-tennis__merksatz"><Icon name="lightbulb" /> {ue.merksatz}</p>}
            {(opt.modus !== 'match' || hud.fertig) && (
              <div className="tco-tennis__zeile">
                {opt.modus !== 'match' && !hud.fertig && <Button onClick={() => weiter(true)} tooltip="Dieselbe Lage noch einmal spielen">Noch einmal</Button>}
                <Button design="Emphasized" onClick={() => weiter()}>{hud.fertig ? 'Zur Auswertung' : 'Weiter'}</Button>
              </div>
            )}
          </div>
        </div>
      )}
      {pause && !hud.ende && <div className="tco-tennis__mitte"><div className="tco-tennis__karte tco-tennis__karte--ende"><strong>Pause</strong><div className="tco-tennis__zeile"><Button onClick={onAbbruch}>Spiel beenden</Button><Button design="Emphasized" onClick={() => setPause(false)}>Weiter</Button></div></div></div>}

      {/* Schlagwahl */}
      <div className="tco-tennis__leiste">
        <div className="tco-tennis__frist"><div ref={frist} /></div>
        <div className="tco-tennis__arten" role="group" aria-label={hud.aufschlag ? 'Aufschlagart' : 'Schlagart'}>
          {arten.map((a, i) => (
            <button key={a.id} type="button" className="tco-tennis__art" aria-pressed={a.aktiv} title={`${a.text} (Taste ${i + 1})`}
                    onClick={() => { if (hud.amZug && hud.aufschlag) { setAuf(a.id as AufschlagArt); z.current.auf = a.id as AufschlagArt; } else { setArt(a.id as SchlagArt); z.current.art = a.id as SchlagArt; } waehlen(); }}>
              <b>{klein && a.id === 'druck' ? 'Druck' : a.name}</b><span>{a.kurz}</span><kbd>{i + 1}</kbd>
            </button>
          ))}
          <button type="button" className="tco-tennis__art tco-tennis__art--netz" aria-pressed={vor} title="Nach dem Schlag ans Netz aufrücken (Leertaste)"
                  onClick={() => { z.current.vor = !vor; setVor(!vor); waehlen(); }}>
            <b>Ans Netz</b><span>nachrücken</span><kbd>␣</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
