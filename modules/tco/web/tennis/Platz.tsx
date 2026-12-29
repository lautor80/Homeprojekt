import { useEffect, useRef, useState } from 'react';
import { fehlerMelden } from '@core/fehler';
import { Button, Icon, ObjectStatus } from '@ui5/webcomponents-react';
import { useKlein } from '@core/geraet';
import { AMPEL, type Analyse, type Note, type Urteil } from './logik/coach';
import { GRADE, LAUF_NAME, TIMING, TIMING_VORLAUF, TREFF_NAME, type LaufStufe, type TreffStufe } from './logik/grad';
import { LAENGE, type Punkt2 } from './logik/platz';
import { Spiel, type SpielOpt } from './logik/spiel';
import { AUFSCHLAEGE, SCHLAGARTEN, type AufschlagArt, type SchlagArt } from './logik/taktik';
import { formMatchball, rolleName, SPIELFORMEN } from './logik/spielformen';
import { DURCHGAENGE } from './logik/uebungen';
import { FORMATE, grosserPunkt, punkteText } from './logik/zaehlen';
import { figurenBild } from './szene/bild';
import { Szene, type Bild } from './szene/szene';
import type { Zeit } from './speicher';
import { Ton } from './ton';
import { cpuAussehen, type Aussehen } from './tour/regeln';

/**
 * Tennissimulator – das Spielfeld: 3D-Ansicht, Bedienung (Ziel antippen, Schlagart wählen, Stellung setzen) und die
 * Anzeigen darüber (Spielstand, Coach, Bewertung). Der Ablauf selbst steckt in logik/spiel.ts.
 */
const NOTE_STATE: Record<Note, 'Positive' | 'Information' | 'Critical' | 'Negative'> = { stark: 'Positive', gut: 'Information', ok: 'Critical', schwach: 'Negative' };
const ARTEN = Object.keys(SCHLAGARTEN) as SchlagArt[], AUF = Object.keys(AUFSCHLAEGE) as AufschlagArt[];

interface Hud {
  amZug: boolean; aufschlag: boolean; wartet: boolean; gewaehlt: boolean; stellbar: boolean; volley: boolean;
  analyse: Analyse | null; urteil: Urteil | null; ende: { sieger: 0 | 1; grund: string } | null; meldung: string | null; fertig: boolean; nr: number;
  /** Schwierigkeitsgrad: jetzt im Treffmoment tippen / jetzt loslaufen / Rückmeldung zum letzten Treffen und Start */
  treffen: boolean; laufen: boolean; treff: TreffStufe | null; lauf: LaufStufe | null;
  /** Übung: Die gewählte Lösung liegt außerhalb des Schwerpunkts */ warnung: string | null;
  /** Anleitung: Die Aufgabe des Schritts ist erfüllt */ geschafft: boolean;
}
const LEER: Hud = { amZug: false, aufschlag: false, wartet: false, gewaehlt: false, stellbar: false, volley: false, analyse: null, urteil: null, ende: null, meldung: null, fertig: false, nr: 0, treffen: false, laufen: false, treff: null, lauf: null, warnung: null, geschafft: false };

/**
 * Anleitung: ein Schritt auf dem echten Platz. `ziel` sagt, womit die Aufgabe erfüllt ist: ein eigener Schlag, ein Schlag
 * mit „Ans Netz“, die eigene Stellung, ein Schlag im Schwerpunkt der Übung, ein selbst getroffener Ball oder der eigene Start.
 */
export interface Lektion { schritt: string; titel: string; text: string; /** die Aufgabe in einer Zeile (Spielstand, kleine Bildschirme) */ kurz: string; ziel: 'schlag' | 'netz' | 'stellung' | 'schwerpunkt' | 'timing' | 'lauf'; geschafft: string }

export function Platz({ opt, zeit, ton, verein, aussehen, lektion, onLektion, onFertig, onAbbruch }: {
  opt: SpielOpt; zeit: Zeit; ton: boolean; verein: string;
  /** Club-Tour (Reiter „Training“): Aussehen der eigenen Figur, null = Standardfigur. Der Gegner sieht dann aus wie auf der Tour. */ aussehen?: Aussehen | null;
  /** Anleitung: Aufgabe dieses Schritts; `onLektion` geht zum nächsten Schritt */ lektion?: Lektion; onLektion?: () => void;
  onFertig: (s: Spiel) => void; onAbbruch: () => void;
}) {
  const rahmen = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), frist = useRef<HTMLDivElement>(null), ring = useRef<HTMLButtonElement>(null);
  const spiel = useRef<Spiel | null>(null), szene = useRef<Szene | null>(null), klang = useRef(new Ton());
  const [hud, setHud] = useState<Hud>(LEER);
  const [art, setArt] = useState<SchlagArt>('topspin');
  const [auf, setAuf] = useState<AufschlagArt>('slice');
  const [vor, setVor] = useState(false);
  const [pause, setPause] = useState(false);
  const [tipp, setTipp] = useState((opt.modus === 'coach' && !opt.form) || !!lektion);
  const [fehler, setFehler] = useState<string | null>(null);
  const [, neu] = useState(0);
  const klein = useKlein();
  const [mehr, setMehr] = useState(false);
  // aktuelle Werte für die Zeichenschleife (läuft außerhalb von React)
  const z = useRef({
    art, auf, vor, pause, tipp, ziel: null as Punkt2 | null, stellung: null as Punkt2 | null, weiterAb: 0, zonenVon: null as unknown,
    // Timing: Lage, für die gerade getippt werden muss, Zeitfaktor bis zum Treffmoment und echte Sekunden danach
    timingLage: null as unknown, tFaktor: 1, spaet: 0,
    // Anleitung: Aufgabe gelesen („Los geht es“), Aufgabe erfüllt; ab wann das Spiel dafür anhält
    bereit: !lektion, geschafft: false, gezeigt: false, haltAb: 0,
  });
  const [bereit, setBereit] = useState(!lektion);
  Object.assign(z.current, { art, auf, vor, pause, tipp });
  klang.current.an = ton; klang.current.belag = opt.belag;
  useEffect(() => { klang.current.vorladen(); }, [ton]);
  const halten = opt.modus !== 'match' || zeit === 'halt';
  const grad = GRADE[opt.grad ?? 'einsteiger'], istLektion = !!lektion;
  const geschafft = () => {
    // Die Karte „Geschafft“ kommt erst mit dem Anhalten kurz danach: Sonst erschiene sie unter dem Finger, der gerade tippt
    if (!lektion || z.current.geschafft) return;
    z.current.geschafft = true; z.current.gezeigt = false; z.current.haltAb = performance.now() + 900;
  };
  const geschafftRef = useRef(geschafft); geschafftRef.current = geschafft;

  const waehlen = (ziel: Punkt2 | null = z.current.ziel) => {
    const sp = spiel.current, p = sp?.punkt;
    if (!sp || !p?.amZug || p.laufOffen || !ziel) return;
    const w = { ziel, art: p.lage!.aufschlag ? z.current.auf : z.current.art, vor: z.current.vor };
    // Spielform: Ein Ziel in der falschen Richtung zählt nicht als Wahl – kein Punktverlust, einfach neu wählen
    const falsch = sp.o.form ? p.verstossBei(w) : null;
    if (falsch) { setHud((h) => ({ ...h, warnung: falsch })); return; }
    z.current.ziel = ziel;
    p.waehlen(w);
    klang.current.wahl();
    // Übung: vor dem Schlag warnen, wenn die Wahl den Schwerpunkt verlässt
    setHud((h) => ({ ...h, gewaehlt: true, wartet: false, warnung: p.verstossBei(w) }));
  };
  /** Schwierigkeitsgrad: im Treffmoment tippen (Platz, Knopf oder Leertaste) */
  const treffen = (): boolean => {
    const p = spiel.current?.punkt, zc = z.current;
    if (!p?.wartetAufTreffen || zc.pause || zc.timingLage !== p.lage) return false;
    const t = p.treffen(zc.spaet > 0 ? zc.spaet : -(p.lage!.kontakt.t - p.t) / zc.tFaktor);
    if (t) setHud((h) => ({ ...h, treffen: false, treff: t.stufe }));
    return !!t;
  };
  /** Schwierigkeitsgrad: loslaufen (eigene Hälfte antippen oder Pfeiltasten) */
  const laufen = (seite: -1 | 0 | 1) => {
    const p = spiel.current?.punkt; if (!p?.mussLaufen || z.current.pause) return;
    if (p.laufen(seite) === 'falsch') setHud((h) => ({ ...h, meldung: 'Andere Seite! Der Ball kommt auf die andere Seite.' }));
  };
  const weiter = (nochmal = false) => {
    const sp = spiel.current; if (!sp || !sp.punkt.ende) return;
    if (sp.fertig && !nochmal && !lektion) return onFertig(sp);
    sp.neuerPunkt(nochmal);
    z.current.ziel = null; z.current.stellung = null; z.current.weiterAb = 0; z.current.timingLage = null; z.current.spaet = 0;
    setVor(false);
    setHud({ ...LEER, nr: sp.punktNr });
  };
  const weiterRef = useRef(weiter); weiterRef.current = weiter;
  const waehlenRef = useRef(waehlen); waehlenRef.current = waehlen;
  const treffenRef = useRef(treffen); treffenRef.current = treffen;
  const laufenRef = useRef(laufen); laufenRef.current = laufen;

  useEffect(() => {
    const c = canvas.current!, r = rahmen.current!;
    let s: Szene;
    const sp = new Spiel(opt);
    spiel.current = sp;
    try { s = new Szene(c, opt.belag, verein, [opt.ich.hand === 'links', sp.gegner.hand === 'links'], aussehen === undefined ? undefined : [aussehen, cpuAussehen(sp.gegner.name)]); } catch (e) {
      setFehler(`Die 3D-Ansicht startet in diesem Browser nicht (${(e as Error).message}).`);
      return;
    }
    if (opt.ich.rueckhandArt === 'ein' || sp.gegner.rueckhandArt === 'ein') s.rueckhand([opt.ich.rueckhandArt === 'ein', sp.gegner.rueckhandArt === 'ein']);
    szene.current = s;
    setHud({ ...LEER, nr: 1 });
    const messen = () => s.groesse(r.clientWidth, r.clientHeight);
    messen();
    const ro = new ResizeObserver(messen); ro.observe(r);
    let zuletzt = performance.now(), lauf = 0, jubel: [number, number] = [0, 0];
    const bild = (): Bild => {
      const p = sp.punkt, f = figurenBild(p, jubel);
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
      // Profi: Solange du nicht losgelaufen bist, wartet das Spiel nicht auf deine Entscheidung
      if (faktor && p.amZug && !p.wahl && !p.lage!.aufschlag && p.schlag && !p.laufOffen) {
        const seit = p.t - p.schlag.weg.t0, rest = p.lage!.kontakt.t - p.t;
        if (halten) faktor = seit > Math.min(0.32, p.schlag.weg.bogen.dauer * 0.4) || rest < 0.25 ? 0 : 1;
        else if (zeit === 'lupe') faktor = 0.4;
      }
      // Anleitung: nach erfüllter Aufgabe anhalten; beim Schritt „Stellung“ wartet das Spiel nach deinem Schlag auf dein Tippen
      if (lektion && faktor) {
        if (!zc.bereit || (zc.geschafft && performance.now() > zc.haltAb)) faktor = 0;
        if (zc.geschafft && !zc.gezeigt && performance.now() > zc.haltAb) { zc.gezeigt = true; setHud((h) => ({ ...h, geschafft: true })); }
        else if (lektion.ziel === 'stellung' && !zc.geschafft && p.lage?.schlaeger === 1 && p.schlag?.lage.schlaeger === 0 && p.t - p.schlag.weg.t0 > 0.3) faktor = 0;
      }
      let dt = echt * faktor;
      // Timing: Zwischen Entscheidung und Treffmoment bleiben mindestens 0,75 s echte Zeit (sonst läuft das Spiel langsamer).
      // Im Treffmoment wartet der Ball bis zu 0,45 s auf dein Tippen, danach ist er nicht getroffen.
      let restEcht = -1;
      if (p.wartetAufTreffen && faktor) {
        const rest = p.lage!.kontakt.t - p.t;
        if (zc.timingLage !== p.lage) { zc.timingLage = p.lage; zc.tFaktor = Math.max(0.001, Math.min(1, rest / TIMING_VORLAUF)); zc.spaet = 0; setHud((h) => ({ ...h, treffen: true, treff: null })); }
        dt = echt * faktor * zc.tFaktor;
        if (dt >= rest - 1e-4) {
          dt = Math.max(0, rest - 1e-4);
          zc.spaet += echt;
          if (zc.spaet > TIMING.rand) { p.treffen(null); setHud((h) => ({ ...h, treffen: false })); }
        }
        restEcht = zc.spaet > 0 ? 0 : rest / zc.tFaktor;
      }
      if (ring.current) {
        // Zielring: schrumpft bis zum Treffmoment auf den festen Ring; ohne Bewegung (reduzierte Bewegung) zählen vier Punkte herunter
        const r = ring.current, schritt = restEcht < 0 ? '' : restEcht <= TIMING.gut ? 'jetzt' : restEcht > 0.9 ? '0' : restEcht > 0.6 ? '1' : restEcht > 0.35 ? '2' : '3';
        r.style.setProperty('--tn-ring', String(1 + 1.6 * Math.min(1, Math.max(0, restEcht) / 1.2)));
        if (r.dataset.schritt !== schritt) r.dataset.schritt = schritt;
      }
      // auch im Stillstand abholen: Loslaufen und Verstöße melden sich, während das Spiel auf die Entscheidung wartet
      if (dt > 0 || p.ereignisse.length) {
        for (const e of sp.weiter(dt)) {
          if (e.typ === 'schlag') {
            klang.current.schlag(e.hart, { art: e.art, aufschlag: e.aufschlag, volley: e.kontakt.volley, rahmen: e.treff === 'rahmen' });
            if (e.seite === 0) {
              zc.stellung = null;
              setHud((h) => ({ ...h, amZug: false, gewaehlt: false, analyse: null, urteil: sp.letztes, stellbar: true, meldung: null, treffen: false, treff: e.treff ?? null, lauf: null, warnung: null }));
              const zl = lektion?.ziel;
              if (!e.aufschlag && (zl === 'schlag' || zl === 'schwerpunkt' || (zl === 'netz' && !!p.schlag?.wahl.vor) || (zl === 'timing' && !!e.treff && e.treff !== 'rahmen'))) geschafftRef.current();
            } else { zc.ziel = null; setHud((h) => ({ ...h, stellbar: false, laufen: sp.punkt.mussLaufen, lauf: null, treff: null })); }
          } else if (e.typ === 'lauf') {
            setHud((h) => ({ ...h, laufen: false, lauf: e.stufe, meldung: null }));
            if (lektion?.ziel === 'lauf' && e.stufe !== 'vorbei') geschafftRef.current();
          } else if (e.typ === 'verstoss') { zc.ziel = null; }
          else if (e.typ === 'aufsprung') { klang.current.aufsprung(); s.aufsprung(e.ort, e.gut); }
          else if (e.typ === 'netz') klang.current.netz();
          else if (e.typ === 'fehler') { zc.ziel = null; setHud((h) => ({ ...h, meldung: e.text, urteil: null })); }
          else if (e.typ === 'ende') {
            klang.current.punkt(e.sieger === 0); jubel = e.sieger === 0 ? [0.01, 0] : [0, 0.01];
            zc.weiterAb = opt.modus === 'match' && !sp.fertig ? performance.now() + 2600 : 0;
            if (lektion) { zc.weiterAb = 0; zc.gezeigt = true; }
            setHud((h) => ({ ...h, amZug: false, stellbar: false, treffen: false, laufen: false, warnung: null, geschafft: h.geschafft || zc.geschafft, ende: e, fertig: sp.fertig, urteil: sp.letztes ?? h.urteil }));
          }
        }
      }
      for (const i of [0, 1]) if (jubel[i] > 0) jubel[i] = jubel[i] > 1.2 ? 0 : jubel[i] + echt;
      if (p !== sp.punkt) jubel = [0, 0];
      if (zc.weiterAb && performance.now() > zc.weiterAb) { zc.weiterAb = 0; weiterRef.current(); }
      // du bist am Zug: Anzeige und Zielzonen einmal je Lage
      if (p.amZug && !p.laufOffen && zc.zonenVon !== p.lage) {
        zc.zonenVon = p.lage; zc.ziel = null;
        const an = opt.modus === 'match' ? null : sp.analyse();
        setHud((h) => ({ ...h, amZug: true, aufschlag: !!p.lage!.aufschlag, wartet: p.wartet, gewaehlt: false, volley: p.lage!.kontakt.volley, analyse: an, urteil: p.lage!.aufschlag && p.zweiter ? h.urteil : null, stellbar: false, meldung: p.lage!.aufschlag && p.zweiter ? h.meldung : null, laufen: false, warnung: null }));
      }
      const zeigen = p.amZug && !p.laufOffen && zc.tipp && opt.modus !== 'match' ? sp.analyse() : null;
      s.zonenZeigen(zeigen ? zeigen.zonen : null, zeigen?.spanne);
      if (frist.current) {
        const l = p.lage, offen = p.amZug && !p.laufOffen && l && !l.aufschlag && p.schlag;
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
    const p = sp.punkt;
    // Timing: Steht die Entscheidung, zählt jedes Tippen auf den Platz als Treffen
    if (p.wartetAufTreffen) { treffen(); return; }
    const o = s.platzOrt(e.clientX, e.clientY); if (!o) return;
    // Profi: loslaufen – eigene Hälfte auf der Seite antippen, auf die der Ball kommt
    if (p.laufOffen) { if (o.z > 0.3) { const dx = o.x - p.ort(0).x; laufen(Math.abs(dx) < 0.3 ? 0 : dx < 0 ? -1 : 1); } return; }
    if (p.amZug && o.z < 0.5) waehlen({ x: Math.max(-5.2, Math.min(5.2, o.x)), z: Math.max(-LAENGE - 1.2, Math.min(-0.8, o.z)) });
    else if (!p.amZug && o.z > 0.6 && p.stellen({ x: Math.max(-5, Math.min(5, o.x)), z: Math.min(LAENGE + 3, o.z) })) {
      z.current.stellung = { x: Math.max(-5, Math.min(5, o.x)), z: Math.max(1.4, Math.min(LAENGE + 3, o.z)) };
      if (lektion?.ziel === 'stellung') { geschafft(); setHud((h) => ({ ...h, stellbar: false })); }
    }
  };
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, ui5-input, ui5-dialog')) return;
      const sp = spiel.current; if (!sp) return;
      // Schwierigkeitsgrad: Leertaste trifft, Pfeiltasten laufen los
      if (e.key === ' ' && sp.punkt.wartetAufTreffen) { e.preventDefault(); treffenRef.current(); return; }
      if (e.key.startsWith('Arrow') && sp.punkt.mussLaufen) { e.preventDefault(); laufenRef.current(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0); return; }
      const n = Number(e.key);
      if (n >= 1 && n <= 5) {
        if (sp.punkt.lage?.aufschlag && sp.punkt.amZug) { if (AUF[n - 1]) { setAuf(AUF[n - 1]); z.current.auf = AUF[n - 1]; waehlenRef.current(); } }
        else if (ARTEN[n - 1]) { setArt(ARTEN[n - 1]); z.current.art = ARTEN[n - 1]; waehlenRef.current(); }
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (sp.punkt.ende) { if (!istLektion) weiterRef.current(); } else if (e.key === ' ') { z.current.vor = !z.current.vor; setVor(z.current.vor); waehlenRef.current(); }
      } else if (e.key.toLowerCase() === 'p') setPause((x) => !x);
      else if (e.key.toLowerCase() === 't') setTipp((x) => !x);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [istLektion]);

  const sp = spiel.current, st = sp?.stand, pt = st ? punkteText(st) : ['', ''], gp = st && !hud.ende ? grosserPunkt(st) : null;
  const fs = sp?.formStand ?? null, fm = fs && !hud.ende ? formMatchball(fs) : null;
  const fuer = (s: 0 | 1) => (s === 0 ? 'für dich' : `für ${sp?.gegner.name}`);
  const formFuss = !fs || !sp ? '' : [
    fm !== null ? `Matchball ${fuer(fm)}` : fs.offen !== null ? `${fs.offen === 0 ? 'Du musst' : `${sp.gegner.name} muss`} bestätigen` : SPIELFORMEN[fs.form].name,
    sp.rolle ? `du spielst ${rolleName(sp.rolle)}` : '',
  ].filter(Boolean).join(' · ');
  const vollbild = () => { const r = rahmen.current!; if (document.fullscreenElement) void document.exitFullscreen(); else void r.requestFullscreen?.().catch(fehlerMelden('Vollbild')); neu((x) => x + 1); };
  const arten = hud.amZug && hud.aufschlag ? AUF.map((a) => ({ id: a, ...AUFSCHLAEGE[a], aktiv: auf === a })) : ARTEN.map((a) => ({ id: a, ...SCHLAGARTEN[a], aktiv: art === a }));
  const an = hud.analyse, ue = opt.uebung;
  const ampelName = !an ? '' : hud.aufschlag ? (sp?.punkt.zweiter ? 'Zweiter Aufschlag' : 'Dein Aufschlag') : AMPEL[an.ampel].name;
  const tippKnoepfe = an ? an.tipps.map((t, i) => (
    <button key={i} type="button" className="tco-tennis__tipp" onClick={() => { const w = t.b.wahl; if (hud.aufschlag) setAuf(w.art as AufschlagArt); else setArt(w.art as SchlagArt); setVor(w.vor); Object.assign(z.current, hud.aufschlag ? { auf: w.art } : { art: w.art }, { vor: w.vor }); waehlen(w.ziel); }}>
      <b>{i === 0 ? 'Empfehlung' : 'Auch gut'}: {t.name}</b><span>{t.grund}</span>
    </button>
  )) : null;
  return (
    <div className="tco-tennis" ref={rahmen} data-uebung={!!ue && !lektion} data-lektion={!!lektion} data-tipp={tipp}>
      <canvas ref={canvas} className="tco-tennis__bild" onPointerDown={tippen} aria-label="Tennisplatz: Ziel auf der gegnerischen Hälfte antippen" />
      {fehler && <div className="tco-tennis__mitte"><div className="tco-tennis__karte"><strong>Tennissimulator</strong><p>{fehler}</p><Button onClick={onAbbruch}>Zurück</Button></div></div>}

      {/* Spielstand */}
      {sp && st && (
        <div className="tco-tennis__stand" role="status" aria-label="Spielstand">
          {sp.training ? (
            lektion ? <><div className="tco-tennis__stand-titel">Anleitung · {lektion.schritt}</div><div className="tco-tennis__stand-zeile"><span>{lektion.kurz}</span></div></> :
            <><div className="tco-tennis__stand-titel">{ue!.name}</div>
              <div className="tco-tennis__stand-zeile"><span>Schwerpunkt</span><b>{ue!.schwerpunkt.name}</b></div>
              <div className="tco-tennis__stand-zeile"><span>Durchgang</span><b>{Math.min(sp.punktNr, DURCHGAENGE)} / {DURCHGAENGE}</b></div>
              <div className="tco-tennis__stand-zeile"><span>Taktik-Wert</span><b>{sp.bewertet.length ? sp.schnitt : '–'}</b></div></>
          ) : fs ? (
            <>{[0, 1].map((i) => (
              <div key={i} className="tco-tennis__stand-zeile">
                <span className="tco-tennis__auf" data-an={fs.offen === i} title={fs.offen === i ? 'muss bestätigen' : undefined}>●</span>
                <span className="tco-tennis__name">{sp.u.profile[i].name}</span>
                <b className="tco-tennis__punkte">{fs.punkte[i]}</b>
              </div>
            ))}
              <div className="tco-tennis__stand-fuss">{formFuss}</div></>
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
        {/* Handy: Der Platz füllt den Bildschirm schon, das iPhone kennt kein Vollbild für Seitenteile – der Knopf würde nur dem Spielstand den Platz nehmen */}
        {document.fullscreenEnabled && !klein && <Button icon={document.fullscreenElement ? 'exit-full-screen' : 'full-screen'} tooltip="Vollbild" accessibleName="Vollbild" onClick={vollbild} />}
        <Button icon="decline" tooltip={lektion ? 'Anleitung beenden' : 'Spiel beenden'} accessibleName={lektion ? 'Anleitung beenden' : 'Spiel beenden'} onClick={onAbbruch} />
      </div>

      {/* Coach: Lage, Empfehlung, Bewertung */}
      <div className="tco-tennis__coach" aria-live="polite">
        {lektion && bereit && !hud.ende && !hud.geschafft && (
          <div className="tco-tennis__karte tco-tennis__karte--lektion">
            <strong>{lektion.titel}</strong>
            <p>{lektion.text}</p>
          </div>
        )}
        {hud.amZug && an && !lektion && !hud.treffen && (
          <div className="tco-tennis__karte" data-ampel={an.ampel} data-offen={mehr}>
            {/* kleine Bildschirme: nur die Ampel, damit der Platz frei bleibt – der Text klappt auf Antippen auf */}
            {klein
              ? <button type="button" className="tco-tennis__ampel" aria-expanded={mehr} title="Hinweise des Coachs ein- oder ausblenden" onClick={() => setMehr(!mehr)}><i /><i /><i /><strong>{ampelName}</strong><Icon name={mehr ? 'slim-arrow-up' : 'slim-arrow-down'} /></button>
              : <div className="tco-tennis__ampel"><i /><i /><i /><strong>{ampelName}</strong></div>}
            {!hud.aufschlag && <p>{AMPEL[an.ampel].text}</p>}
            {sp?.rolle && <p className="tco-tennis__aufgabe"><b>Du spielst {rolleName(sp.rolle)}.</b> {sp.gegner.name} spielt {rolleName(-sp.rolle)}.</p>}
            {ue && sp!.eintraege.filter((e) => e.punktNr === sp!.punktNr).length === 0 && <p className="tco-tennis__aufgabe">{ue.text}</p>}
            {ue && ue.schwerpunkt.regel && (sp!.punkt.eigene === 0
              ? <p className="tco-tennis__aufgabe"><b>Schwerpunkt {ue.schwerpunkt.name}:</b> {ue.schwerpunkt.regel} Sonst ist der Punkt weg.</p>
              : <p className="tco-tennis__aufgabe"><b>Schwerpunkt {ue.schwerpunkt.name}</b> gilt weiter.</p>)}
            {tipp ? !klein && tippKnoepfe : <p className="tco-tennis__leise">Entscheide selbst. Mit dem Lampen-Knopf zeigt der Coach Zielzonen und Empfehlung.</p>}
          </div>
        )}
        {!hud.amZug && hud.urteil && !hud.ende && !lektion && (
          <div className="tco-tennis__karte tco-tennis__karte--urteil" data-note={hud.urteil.note}>
            <ObjectStatus state={NOTE_STATE[hud.urteil.note]} inverted>{hud.urteil.titel} · {hud.urteil.punkte}</ObjectStatus>
            {opt.modus !== 'match' && <p>{hud.urteil.text}</p>}
            {opt.modus !== 'match' && hud.urteil.note !== 'stark' && <p className="tco-tennis__leise">Besser: {hud.urteil.empfehlung}</p>}
          </div>
        )}
      </div>

      {/* kleine Bildschirme: Empfehlungen in einer Zeile über der Schlagwahl statt in der Karte */}
      {klein && tipp && hud.amZug && an && !lektion && !hud.treffen && !pause && <div className="tco-tennis__tipps">{tippKnoepfe}</div>}
      {hud.meldung && !hud.ende && <div className="tco-tennis__meldung">{hud.meldung}</div>}
      {/* Schwierigkeitsgrad: loslaufen, treffen, Rückmeldung */}
      {hud.laufen && !hud.ende && !pause && <div className="tco-tennis__hinweis tco-tennis__hinweis--los" role="status">Lauf los: Tippe auf deine Hälfte, auf die Seite des Balls{klein ? '' : ' (Pfeiltasten)'}</div>}
      {hud.warnung && hud.amZug && !hud.ende && <div className="tco-tennis__hinweis tco-tennis__hinweis--warnung" role="alert">{fs ? `${hud.warnung}: Wähle ein Ziel in dieser Richtung.` : <>Außerhalb des Schwerpunkts: {hud.warnung}. {klein ? 'Sonst ist der Punkt weg.' : 'Ändere Schlag oder Ziel, sonst ist der Punkt weg.'}</>}</div>}
      {!hud.ende && !hud.amZug && !hud.laufen && (hud.treff || hud.lauf) && (
        <div className="tco-tennis__hinweis tco-tennis__hinweis--guete" role="status" data-gut={hud.treff ? hud.treff === 'perfekt' || hud.treff === 'gut' : hud.lauf === 'frueh' || hud.lauf === 'gut'}>{hud.treff ? TREFF_NAME[hud.treff] : LAUF_NAME[hud.lauf!]}</div>
      )}
      {hud.amZug && hud.lauf && !hud.gewaehlt && !hud.ende && <div className="tco-tennis__hinweis tco-tennis__hinweis--guete tco-tennis__hinweis--oben" role="status" data-gut={hud.lauf === 'frueh' || hud.lauf === 'gut'}>{LAUF_NAME[hud.lauf]}</div>}
      {grad.timing && (
        <button ref={ring} type="button" className="tco-tennis__treffen" data-an={hud.treffen && !hud.ende && !pause} tabIndex={hud.treffen ? 0 : -1} aria-hidden={!hud.treffen}
                aria-label="Treffen: im richtigen Moment drücken (Leertaste)" onPointerDown={(e) => { e.preventDefault(); treffen(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); treffen(); } }}>
          <i className="tco-tennis__treffen-ring" aria-hidden="true" />
          <span className="tco-tennis__treffen-punkte" aria-hidden="true"><i /><i /><i /><i /></span>
          <b className="tco-tennis__treffen-text">Treffen</b>
        </button>
      )}
      {hud.amZug && !hud.gewaehlt && !pause && (
        <div className="tco-tennis__hinweis tco-tennis__hinweis--zug">{hud.aufschlag ? 'Aufschlag wählen und ins Aufschlagfeld tippen' : hud.volley ? 'Volley: Ziel auf der anderen Seite antippen' : 'Schlag wählen und Ziel auf der anderen Seite antippen'}</div>
      )}
      {hud.stellbar && !hud.ende && !hud.treff && opt.modus !== 'match' && lektion?.ziel !== 'stellung' && <div className="tco-tennis__hinweis tco-tennis__hinweis--klein">{klein ? 'Deine Hälfte antippen: Dorthin stellst du dich' : 'Eigene Hälfte antippen: dorthin stellst du dich'}</div>}

      {/* Anleitung: Aufgabe lesen, dann geht es los */}
      {lektion && !bereit && !fehler && (
        <div className="tco-tennis__mitte">
          <div className="tco-tennis__karte tco-tennis__karte--ende tco-tennis__karte--start" data-sieg="true">
            <span className="tco-tennis__leise">{lektion.schritt}</span>
            <strong>{lektion.titel}</strong>
            <p>{lektion.text}</p>
            <div className="tco-tennis__zeile">
              <Button onClick={onLektion}>Schritt überspringen</Button>
              <Button design="Emphasized" onClick={() => { z.current.bereit = true; setBereit(true); }}>Los geht es</Button>
            </div>
          </div>
        </div>
      )}
      {lektion?.ziel === 'stellung' && bereit && hud.stellbar && !hud.geschafft && !hud.ende && <div className="tco-tennis__hinweis tco-tennis__hinweis--los" role="status">Jetzt: Tippe auf deine eigene Hälfte</div>}
      {/* Anleitung: Aufgabe erfüllt */}
      {lektion && hud.geschafft && !hud.ende && (
        <div className="tco-tennis__mitte">
          <div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg="true" role="status">
            <strong>Geschafft</strong>
            <p>{lektion.geschafft}</p>
            {hud.urteil && lektion.ziel === 'schlag' && <div className="tco-tennis__urteil"><ObjectStatus state={NOTE_STATE[hud.urteil.note]} inverted>{hud.urteil.titel} · {hud.urteil.punkte}</ObjectStatus><p>{hud.urteil.text}</p></div>}
            {(hud.treff || hud.lauf) && <p><b>{hud.treff ? TREFF_NAME[hud.treff] : LAUF_NAME[hud.lauf!]}</b></p>}
            <div className="tco-tennis__zeile">
              <Button onClick={() => { const s2 = spiel.current; if (!s2) return; s2.neuerPunkt(); Object.assign(z.current, { ziel: null, stellung: null, timingLage: null, spaet: 0, geschafft: false }); setVor(false); setHud({ ...LEER, nr: s2.punktNr }); }}>Noch einmal üben</Button>
              <Button design="Emphasized" onClick={onLektion}>Weiter</Button>
            </div>
          </div>
        </div>
      )}
      {/* Anleitung: Punkt zu Ende, Aufgabe noch offen */}
      {lektion && hud.ende && (
        <div className="tco-tennis__mitte">
          <div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg={hud.geschafft} role="status">
            <strong>{hud.geschafft ? 'Geschafft' : 'Noch nicht ganz'}</strong>
            <span>{hud.ende.grund}</span>
            <p>{hud.geschafft ? lektion.geschafft : lektion.text}</p>
            <div className="tco-tennis__zeile">
              <Button design={hud.geschafft ? 'Default' : 'Emphasized'} onClick={() => { z.current.geschafft = false; weiter(); }}>{hud.geschafft ? 'Noch einmal üben' : 'Noch einmal versuchen'}</Button>
              <Button design={hud.geschafft ? 'Emphasized' : 'Default'} onClick={onLektion}>{hud.geschafft ? 'Weiter' : 'Schritt überspringen'}</Button>
            </div>
          </div>
        </div>
      )}
      {/* Punktende */}
      {hud.ende && !lektion && (
        <div className="tco-tennis__mitte">
          <div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg={hud.ende.sieger === 0}>
            <strong>{sp?.formText ?? (hud.ende.sieger === 0 ? 'Punkt für dich' : `Punkt für ${sp?.gegner.name}`)}</strong>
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
                {opt.modus !== 'match' && !opt.form && !hud.fertig && <Button onClick={() => weiter(true)} tooltip="Dieselbe Lage noch einmal spielen">Noch einmal</Button>}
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
