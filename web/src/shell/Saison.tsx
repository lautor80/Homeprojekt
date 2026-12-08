import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { useSession } from '../session';
import { heute } from '../datum';
import { auftritt, type Auftritt, type Stil } from '../saison';
import './saison.css';

/**
 * Saisonale Gestaltung (web/src/saison.ts) – die Bausteine für Kopf und Startseite. Alles liegt in Shell und Startseite;
 * die Apps selbst bleiben unberührt. Bewegung nur, wenn eingeschaltet und der Benutzer keine reduzierte Bewegung wünscht
 * (CSS: prefers-reduced-motion).
 */
export function useAuftritt(): Auftritt | null {
  const { me } = useSession();
  const roh = me.settings['portal.saison'];
  return useMemo(() => auftritt(roh, heute()), [roh]);
}

/** fester Zufall, damit Flocken und Birnen bei jedem Aufbau gleich liegen */
function zufall(start: number) {
  let s = start | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Farben der Lichterkette – wie im Weihnachtsvideo, mit dem TCO-Orange */
const BIRNEN = ['#E2701F', '#F4C24E', '#d8364a', '#fff6d8', '#7fd18b'];

/**
 * Kopf: schmale Leiste unter der Kopfzeile, über jeder Seite – im Advent eine Lichterkette, sonst eine feine Linie in der
 * Farbe der Jahreszeit. Liegt über dem Inhalt (sticky, ohne Höhe) und fängt keine Klicks ab.
 */
export function SaisonKopf() {
  const a = useAuftritt();
  const kette = useMemo(() => {
    const r = zufall(7);
    const bogen = 120, boegen = 24, tief = 9;
    const teile: ReactNode[] = [];
    for (let b = 0; b < boegen; b++) {
      const x0 = b * bogen;
      teile.push(<path key={`d${b}`} d={`M${x0} 1Q${x0 + bogen / 2} ${1 + tief * 2} ${x0 + bogen} 1`} className="portal-saison-kette__draht" />);
      for (let k = 1; k <= 3; k++) {
        const x = x0 + (k * bogen) / 4;
        const y = 1 + tief * 2 * (k / 4) * (1 - k / 4) * 2;
        const farbe = BIRNEN[(b * 3 + k) % BIRNEN.length];
        const stil = { '--fd': `${(1.2 + r() * 1.4).toFixed(2)}s`, '--fv': `${(-r() * 2).toFixed(2)}s` } as CSSProperties;
        teile.push(
          <g key={`b${b}-${k}`}>
            <circle cx={x} cy={y + 7} r={7} fill={farbe} opacity={0.25} className="portal-saison-kette__birne" style={stil} />
            <rect x={x - 2} y={y - 1} width={4} height={3} rx={1} className="portal-saison-kette__fassung" />
            <ellipse cx={x} cy={y + 6} rx={3} ry={4.5} fill={farbe} className="portal-saison-kette__birne" style={stil} />
          </g>,
        );
      }
    }
    return <svg className="portal-saison-kette" width={bogen * boegen} height={30} viewBox={`0 0 ${bogen * boegen} 30`} aria-hidden>{teile}</svg>;
  }, []);
  if (!a) return null;
  return (
    <div className={`portal-saison-kopf portal-saison--${a.stil}`} aria-hidden>
      {a.stil === 'weihnachten' ? <div className="portal-saison-kopf__rahmen">{kette}</div> : <div className="portal-saison-linie" />}
    </div>
  );
}

/** Teilchen je Motiv: Schnee, Blüten, Laub – der Sommer bleibt ruhig */
const TEILCHEN: Partial<Record<Stil, { anzahl: number; klasse: string }>> = {
  winter: { anzahl: 28, klasse: 'flocke' },
  weihnachten: { anzahl: 28, klasse: 'flocke' },
  fruehling: { anzahl: 12, klasse: 'bluete' },
  herbst: { anzahl: 12, klasse: 'blatt' },
};

function Teilchen({ stil }: { stil: Stil }) {
  const art = TEILCHEN[stil];
  const liste = useMemo(() => {
    if (!art) return [];
    const r = zufall(42);
    return Array.from({ length: art.anzahl }, (_, i) => {
      const g = art.klasse === 'flocke' ? 3 + r() * 5 : 8 + r() * 6;
      return (
        <i key={i} className={`portal-saison-teil portal-saison-teil--${art.klasse}`}
           style={{
             left: `${(r() * 100).toFixed(1)}%`, width: g, height: g,
             '--y': `${(r() * 90).toFixed(0)}%`, '--fd': `${(7 + r() * 8).toFixed(1)}s`, '--fv': `${(-r() * 15).toFixed(1)}s`,
             '--wd': `${(2 + r() * 2).toFixed(1)}s`, '--wx': `${(4 + r() * 10).toFixed(0)}px`, '--dreh': `${(r() * 360).toFixed(0)}deg`,
           } as CSSProperties}><b /></i>
      );
    });
  }, [art]);
  return <span className="portal-saison-teilchen" aria-hidden>{liste}</span>;
}

/** ruhiges Motiv rechts im Band */
function Motiv({ stil }: { stil: Stil }) {
  const tanne = (x: number, h: number, schnee: boolean) => {
    const w = h * 0.55;
    let d = '';
    for (let k = 0; k < 3; k++) {
      const oben = 100 - h + k * h * 0.26, unten = 100 - h * 0.08 - (2 - k) * h * 0.2, ww = w * (0.55 + k * 0.22);
      d += `M${x} ${oben}L${x + ww / 2} ${unten}L${x - ww / 2} ${unten}z`;
    }
    return (
      <g key={x}>
        <path d={d} className="portal-saison-motiv__tanne" />
        {schnee && <path d={`M${x} ${100 - h}L${x + w * 0.14} ${100 - h + h * 0.18}L${x - w * 0.14} ${100 - h + h * 0.18}z`} className="portal-saison-motiv__schnee" />}
      </g>
    );
  };
  /** Christbaumkugel als Tennisball (gelbgrün mit Naht) oder im Vereinsorange */
  const kugel = (x: number, faden: number, ball: boolean) => (
    <g key={x} className="portal-saison-motiv__kugel">
      <line x1={x} y1={0} x2={x} y2={faden} className="portal-saison-motiv__faden" />
      <rect x={x - 2.5} y={faden - 1} width={5} height={4} rx={1} className="portal-saison-kette__fassung" />
      <circle cx={x} cy={faden + 11} r={10} fill={ball ? '#d4e157' : '#E2701F'} />
      {ball
        ? <path d={`M${x - 8} ${faden + 5}Q${x - 1} ${faden + 11} ${x - 8} ${faden + 17}M${x + 8} ${faden + 5}Q${x + 1} ${faden + 11} ${x + 8} ${faden + 17}`} className="portal-saison-motiv__naht" />
        : <circle cx={x - 3.5} cy={faden + 7} r={2.5} fill="#fff" opacity={0.55} />}
    </g>
  );
  let inhalt: ReactNode = null;
  if (stil === 'winter' || stil === 'weihnachten') {
    inhalt = (
      <>
        <path d="M0 100Q60 82 120 92T240 88V100z" className="portal-saison-motiv__huegel" />
        {[150, 190, 222].map((x, i) => tanne(x, [62, 80, 54][i]!, true))}
        {stil === 'weihnachten' && [40, 78, 112].map((x, i) => kugel(x, [14, 30, 8][i]!, i !== 1))}
      </>
    );
  } else if (stil === 'fruehling') {
    inhalt = (
      <>
        <path d="M0 100Q80 86 160 94T240 90V100z" className="portal-saison-motiv__wiese" />
        {[150, 178, 206].map((x, i) => (
          <g key={x}>
            <path d={`M${x} 96Q${x - 3} ${80 - i * 6} ${x} ${66 - i * 6}`} className="portal-saison-motiv__stiel" />
            {[0, 72, 144, 216, 288].map((w) => (
              <ellipse key={w} cx={x} cy={60 - i * 6} rx={4} ry={8} transform={`rotate(${w} ${x} ${66 - i * 6})`} className="portal-saison-motiv__bluete" />
            ))}
            <circle cx={x} cy={66 - i * 6} r={3.5} fill="#F4C24E" />
          </g>
        ))}
      </>
    );
  } else if (stil === 'sommer') {
    inhalt = (
      <>
        <g className="portal-saison-motiv__sonne">
          {Array.from({ length: 12 }, (_, i) => <line key={i} x1={190} y1={8} x2={190} y2={0} transform={`rotate(${i * 30} 190 32)`} />)}
          <circle cx={190} cy={32} r={16} />
        </g>
        <path d="M0 100Q90 84 180 92T240 88V100z" className="portal-saison-motiv__sand" />
        {/* Tennisball */}
        <circle cx={120} cy={84} r={9} fill="#d4e157" />
        <path d="M113 78Q119 84 113 90M127 78Q121 84 127 90" className="portal-saison-motiv__naht" />
      </>
    );
  } else if (stil === 'herbst') {
    inhalt = (
      <>
        <path d="M0 100Q70 88 150 94T240 90V100z" className="portal-saison-motiv__laub" />
        {[[160, 70, -20, '#c8501e'], [190, 58, 25, '#E2701F'], [214, 76, 60, '#b8862a']].map(([x, y, w, f]) => (
          <path key={String(x)} d={`M${x} ${y}q10 -14 0 -26q-10 12 0 26z`} fill={f as string} transform={`rotate(${w} ${x} ${y})`} />
        ))}
      </>
    );
  }
  return <svg className="portal-saison-motiv" viewBox="0 0 240 100" preserveAspectRatio="xMaxYMax meet" aria-hidden>{inhalt}</svg>;
}

/** Startseite: Band hinter Begrüßung und Datum – mit Gruß, Motiv und (wenn eingeschaltet) fallenden Teilchen */
export function SaisonBand({ className, kopf, rest }: { className: string; kopf: ReactNode; rest: ReactNode }) {
  const a = useAuftritt();
  if (!a) return <div className={className}><div>{kopf}</div>{rest}</div>;
  return (
    <div className={`${className} portal-saison-band portal-saison--${a.stil}${a.bewegung ? '' : ' portal-saison--ruhig'}`} data-saison={a.saison}>
      <Motiv stil={a.stil} />
      <Teilchen stil={a.stil} />
      <div className="portal-saison-band__text">
        {kopf}
        {a.gruss && <div className="portal-saison-band__gruss">{a.gruss}</div>}
      </div>
      <div className="portal-saison-band__rest">{rest}</div>
    </div>
  );
}
