import { useEffect, useRef, useState } from 'react';
import { Button } from '@ui5/webcomponents-react';
import { useSession } from '@core/session';
import { FORMATE, grosserPunkt, punkteText, type Stand } from '../logik/zaehlen';
import { figurenBild } from '../szene/bild';
import { Szene } from '../szene/szene';
import { Ton } from '../ton';
import { Duell, type DuellErgebnis, type DuellOpt } from './duell';
import type { Aussehen } from './regeln';
import '../tennis.css';

/**
 * Club-Tour – ein Spiel in 3D nachspielen: Center Court am Abend, beide Seiten spielt der Computer nach den Matchplänen.
 * Der Verlauf steht mit den Eingaben fest (`Duell`); hier wird er nur gezeigt. `ab`: Sekunden Spielzeit, die das Spiel
 * schon läuft – so weit wird beim Einstieg vorgespult. Die Spielzeit samt Pause zwischen den Punkten (`PUNKT_PAUSE`)
 * zählt `Duell` selbst, damit die Stelle hier dieselbe ist, die der Server für einen Matchplan-Wechsel ausrechnet.
 */
const TEMPI = [1, 2, 4];
interface Anzeige { stand: Stand; grund: string | null; sieger: 0 | 1 | null; ergebnis: DuellErgebnis | null }

export function Zuschauen(p: { duell: DuellOpt; namen: [string, string]; aussehen: [Aussehen | null, Aussehen | null]; ab?: number; tempo?: number; onEnde?: (e: DuellErgebnis) => void; onSchliessen: () => void }) {
  const { me } = useSession();
  const verein = String(me.settings['org.name'] ?? 'Tennisclub');
  const rahmen = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), klang = useRef(new Ton());
  const [an, setAn] = useState<Anzeige | null>(null);
  const [spulen, setSpulen] = useState<number | null>((p.ab ?? 0) > 0 ? 0 : null);
  const [pause, setPause] = useState(false);
  const [tempo, setTempo] = useState(TEMPI.includes(p.tempo ?? 1) ? p.tempo ?? 1 : 1);
  const [ton, setTon] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const z = useRef({ pause, tempo, onEnde: p.onEnde });
  Object.assign(z.current, { pause, tempo, onEnde: p.onEnde });
  klang.current.an = ton && spulen === null; klang.current.belag = 'hart';

  useEffect(() => {
    const c = canvas.current!, r = rahmen.current!, d = new Duell(p.duell);
    let s: Szene;
    try { s = new Szene(c, 'hart', verein, [d.u.profile[0].hand === 'links', d.u.profile[1].hand === 'links'], p.aussehen); } catch (e) {
      setFehler(`Die 3D-Ansicht startet in diesem Browser nicht (${(e as Error).message}).`);
      return;
    }
    s.rueckhand([d.u.profile[0].rueckhandArt === 'ein', d.u.profile[1].rueckhandArt === 'ein']);
    s.fernsehen(true);
    const messen = () => s.groesse(r.clientWidth, r.clientHeight);
    messen();
    const ro = new ResizeObserver(messen); ro.observe(r);
    let lauf = 0, frist = 0, zuletzt = 0, weg = false, gemeldet = false;
    let jubel: [number, number] = [0, 0];
    const zeigen = (grund: string | null = null, sieger: 0 | 1 | null = null) => setAn({ stand: d.stand, grund, sieger, ergebnis: d.fertig ? d.ergebnis() : null });
    const fertig = () => { if (!gemeldet) { gemeldet = true; z.current.onEnde?.(d.ergebnis()); } };
    /** Spielzeit weiterdrehen; `still`: ohne Ton und Bild (Vorspulen) */
    const schritt = (dt: number, still: boolean) => {
      for (const e of d.weiter(dt)) {
        if (e.typ === 'ende') { jubel = e.sieger === 0 ? [0.01, 0] : [0, 0.01]; if (!still) { klang.current.punkt(true); zeigen(e.grund, e.sieger); } }
        else if (e.typ === 'neu') { jubel = [0, 0]; if (!still) zeigen(); }
        else if (still) continue;
        else if (e.typ === 'schlag') klang.current.schlag(e.hart, { art: e.art, aufschlag: e.aufschlag, volley: e.kontakt.volley });
        else if (e.typ === 'aufsprung') { klang.current.aufsprung(); s.aufsprung(e.ort, e.gut); }
        else if (e.typ === 'netz') klang.current.netz();
      }
      for (const i of [0, 1]) if (jubel[i] > 0) jubel[i] = jubel[i] > 1.2 ? 0 : jubel[i] + dt;
    };
    const bild = (dt: number) => s.zeichnen({ ball: d.punkt.ball(), ballSichtbar: true, figuren: figurenBild(d.punkt, jubel), ziel: null, stellung: null, landung: null, treffpunkt: null }, dt);
    const schleife = (jetzt: number) => {
      lauf = requestAnimationFrame(schleife);
      const echt = Math.min(0.05, (jetzt - zuletzt) / 1000); zuletzt = jetzt;
      const dt = z.current.pause ? 0 : echt * z.current.tempo;
      // in kleinen Schritten rechnen, damit die Bewegung auch bei vierfachem Tempo rund bleibt
      for (let rest = dt; rest > 1e-6; rest -= 0.04) schritt(Math.min(0.04, rest), false);
      if (d.fertig) fertig();
      bild(dt);
    };
    const los = () => { setSpulen(null); zeigen(d.punkt.ende?.grund ?? null, d.punkt.ende?.sieger ?? null); if (d.fertig) fertig(); zuletzt = performance.now(); lauf = requestAnimationFrame(schleife); };
    // Live-Einstieg: die schon vergangene Zeit in Häppchen nachrechnen, dazwischen bekommt der Browser Luft
    const ab = Math.max(0, p.ab ?? 0);
    let offen = ab;
    const vor = () => {
      if (weg) return;
      const bis = performance.now() + 12;
      while (offen > 0 && !d.fertig && performance.now() < bis) { const dt = Math.min(0.1, offen); schritt(dt, true); offen -= dt; }
      if (offen > 0 && !d.fertig) { setSpulen(1 - offen / ab); frist = window.setTimeout(vor, 0); } else los();
    };
    bild(0);
    if (ab > 0) frist = window.setTimeout(vor, 30); else los();
    return () => { weg = true; cancelAnimationFrame(lauf); window.clearTimeout(frist); ro.disconnect(); s.entsorgen(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- ein Spiel je Einbau; Einstellungen kommen über Refs

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, ui5-input, ui5-dialog')) return;
      if (e.key.toLowerCase() === 'p' || e.key === ' ') { e.preventDefault(); setPause((x) => !x); }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const st = an?.stand, pt = st ? punkteText(st) : ['', ''], gp = st && !an?.grund ? grosserPunkt(st) : null, e = an?.ergebnis;
  const fuss = !st ? '' : gp ? `${gp.text} ${p.namen[gp.seite]}` : an?.grund ? `Punkt ${p.namen[an.sieger ?? 0]} · ${an.grund}` : st.tiebreak ? (st.tbBis === 10 ? 'Match-Tiebreak' : 'Tiebreak') : FORMATE[st.format].name;
  const zeile = (name: string, w: [number, number] | undefined) => w && <tr><td>{w[0]}</td><th scope="row">{name}</th><td>{w[1]}</td></tr>;
  return (
    <div className="tco-tennis tco-tennis--zuschauen" ref={rahmen}>
      <canvas ref={canvas} className="tco-tennis__bild" aria-label={`Tennisspiel ${p.namen[0]} gegen ${p.namen[1]} auf dem Center Court`} />
      {fehler && <div className="tco-tennis__mitte"><div className="tco-tennis__karte"><strong>Club-Tour</strong><p>{fehler}</p><Button onClick={p.onSchliessen}>Zurück</Button></div></div>}

      {st && spulen === null && (
        <div className="tco-tennis__stand tco-tennis__tafel" role="status" aria-label="Spielstand">
          <div className="tco-tennis__tafel-kopf"><span>Club-Tour</span><span>Center Court</span></div>
          {[0, 1].map((i) => (
            <div key={i} className="tco-tennis__stand-zeile" data-sieger={st.sieger === i}>
              <span className="tco-tennis__auf" data-an={st.aufschlag === i && st.sieger === null}>●</span>
              <span className="tco-tennis__name">{p.namen[i]}</span>
              {st.saetze.map((x, j) => <b key={j} className="tco-tennis__satz" data-gewonnen={x[i] > x[1 - i]}>{x[i]}</b>)}
              {st.sieger === null && <b className="tco-tennis__satz tco-tennis__satz--laeuft">{st.tiebreak && st.format === 'tiebreak' ? '' : st.spiele[i]}</b>}
              {st.sieger === null && <b className="tco-tennis__punkte">{pt[i]}</b>}
            </div>
          ))}
          <div className="tco-tennis__stand-fuss">{st.sieger !== null ? `Sieg für ${p.namen[st.sieger]}` : fuss}</div>
        </div>
      )}
      <div className="tco-tennis__knoepfe">
        {spulen === null && !e && (
          <>
            <div className="tco-tennis__tempo" role="group" aria-label="Tempo">
              {TEMPI.map((t) => <Button key={t} design={tempo === t ? 'Emphasized' : 'Default'} tooltip={`Tempo ${t}-fach`} accessibleName={`Tempo ${t}-fach${tempo === t ? ' (gewählt)' : ''}`} onClick={() => setTempo(t)}>{t}×</Button>)}
            </div>
            <Button icon={pause ? 'play' : 'pause'} tooltip={pause ? 'Weiter (P)' : 'Pause (P)'} accessibleName={pause ? 'Weiter' : 'Pause'} onClick={() => setPause(!pause)} />
          </>
        )}
        <Button icon={ton ? 'sound-loud' : 'sound-off'} tooltip={ton ? 'Ton ausschalten' : 'Ton einschalten'} accessibleName={ton ? 'Ton ausschalten' : 'Ton einschalten'} onClick={() => setTon(!ton)} />
        <Button icon="decline" tooltip="Schließen" accessibleName="Schließen" onClick={p.onSchliessen} />
      </div>

      {spulen !== null && !fehler && (
        <div className="tco-tennis__mitte"><div className="tco-tennis__karte" role="status">
          <strong>Das Spiel läuft schon</strong>
          <p>Einen Moment – wir holen den Spielstand auf.</p>
          <div className="tco-tennis__spulen" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(spulen * 100)} aria-label="Spielstand aufholen"><div style={{ transform: `scaleX(${spulen})` }} /></div>
        </div></div>
      )}
      {pause && spulen === null && !e && <div className="tco-tennis__hinweis">Pause</div>}

      {e && st && spulen === null && (
        <div className="tco-tennis__mitte"><div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg="true">
          <span className="tco-tennis__leise">Spiel, Satz und Sieg</span>
          <strong>{p.namen[e.sieger]}</strong>
          <p className="tco-tennis__ergebnis">{e.saetze.map((x) => `${x[0]}:${x[1]}`).join('  ')}</p>
          <div className="portal-tabrahmen"><table className="tco-tennis__statistik">
            <thead><tr><th scope="col">{p.namen[0]}</th><td /><th scope="col">{p.namen[1]}</th></tr></thead>
            <tbody>
              {zeile('Punkte', e.punkte)}{zeile('Asse', e.asse)}{zeile('Doppelfehler', e.doppelfehler)}{zeile('Gewinnschläge', e.gewinner)}{zeile('Fehler', e.fehler)}{zeile('Lange Ballwechsel', e.lange)}
            </tbody>
          </table></div>
          <span className="tco-tennis__leise">{st.format === 'tiebreak' ? '' : `${e.spiele} Spiele · `}{e.schlaege} Schläge</span>
          <Button design="Emphasized" onClick={p.onSchliessen}>Schließen</Button>
        </div></div>
      )}
    </div>
  );
}
