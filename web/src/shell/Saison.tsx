import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { useSession } from '../session';
import { heute } from '../datum';
import { auftritt, type Auftritt, type Stil } from '../saison';
import { MOTIVE } from './saisonMotive';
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

/** Zeiträume mit Lichterkette im Kopf */
const KETTE = new Set<Stil>(['weihnachten', 'nikolaus', 'christkind']);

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
      {KETTE.has(a.stil) ? <div className="portal-saison-kopf__rahmen">{kette}</div> : <div className="portal-saison-linie" />}
    </div>
  );
}

/** Teilchen je Motiv: Schnee, Blüten, Laub, im Tennisjahr auch hüpfende Bälle und Ziegelmehl – der Sommer bleibt ruhig */
const TEILCHEN: Partial<Record<Stil, { anzahl: number; klasse: string }>> = {
  winter: { anzahl: 28, klasse: 'flocke' },
  weihnachten: { anzahl: 28, klasse: 'flocke' },
  nikolaus: { anzahl: 28, klasse: 'flocke' },
  christkind: { anzahl: 22, klasse: 'flocke' },
  silvester: { anzahl: 18, klasse: 'funke' },
  fruehling: { anzahl: 12, klasse: 'bluete' },
  herbst: { anzahl: 12, klasse: 'blatt' },
  hallensaison: { anzahl: 18, klasse: 'flocke' },
  melbourne: { anzahl: 6, klasse: 'ball' },
  platzaufbereitung: { anzahl: 16, klasse: 'staub' },
  saisoneroeffnung: { anzahl: 20, klasse: 'funke' },
  medenspiele: { anzahl: 6, klasse: 'ball' },
  sandplatz: { anzahl: 18, klasse: 'staub' },
  rasen: { anzahl: 12, klasse: 'bluete' },
  jugendcamp: { anzahl: 7, klasse: 'ball' },
  clubmeisterschaften: { anzahl: 22, klasse: 'funke' },
  spaetsommer: { anzahl: 10, klasse: 'funke' },
  saisonabschluss: { anzahl: 16, klasse: 'blatt' },
  winterfest: { anzahl: 10, klasse: 'blatt' },
};

/** Größe der Teilchen in px je Art (von, Spanne) */
const GROESSE: Record<string, [number, number]> = { flocke: [3, 5], funke: [3, 3], ball: [7, 3], staub: [2, 3] };

function Teilchen({ stil }: { stil: Stil }) {
  const art = TEILCHEN[stil];
  const liste = useMemo(() => {
    if (!art) return [];
    const r = zufall(42);
    return Array.from({ length: art.anzahl }, (_, i) => {
      const [von, spanne] = GROESSE[art.klasse] ?? [8, 6];
      const g = von + r() * spanne;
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

/** ruhiges Motiv rechts im Band – eins der drei Bilder des Zeitraums (saisonMotive.tsx) */
function Motiv({ a }: { a: Auftritt }) {
  const datum = heute();
  // Silvester zeigt das kommende Jahr, an Neujahr das gerade begonnene
  const jahr = Number(datum.slice(0, 4)) + (datum.slice(5, 7) === '12' ? 1 : 0);
  const bilder = MOTIVE[a.stil];
  const zeichnen = bilder[a.bild % bilder.length]!;
  return (
    <svg className="portal-saison-motiv" viewBox="0 0 240 100" preserveAspectRatio="xMaxYMax meet" aria-hidden data-bild={a.bild}>
      {zeichnen({ jahr })}
    </svg>
  );
}

/** Startseite: Band hinter Begrüßung und Datum – mit Gruß, Motiv und (wenn eingeschaltet) fallenden Teilchen */
export function SaisonBand({ className, kopf, rest }: { className: string; kopf: ReactNode; rest: ReactNode }) {
  const a = useAuftritt();
  if (!a) return <div className={className}><div>{kopf}</div>{rest}</div>;
  return (
    <div className={`${className} portal-saison-band portal-saison--${a.stil}${a.bewegung ? '' : ' portal-saison--ruhig'}`} data-saison={a.saison}>
      <Motiv a={a} />
      <Teilchen stil={a.stil} />
      <div className="portal-saison-band__text">
        {kopf}
        {a.gruss && <div className="portal-saison-band__gruss">{a.gruss}</div>}
      </div>
      <div className="portal-saison-band__rest">{rest}</div>
    </div>
  );
}
