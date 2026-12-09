import type { ReactNode } from 'react';
import type { Stil } from '../saison';

/**
 * Motive der saisonalen Gestaltung (web/src/saison.ts): je Jahreszeit bzw. Anlass drei Bilder, die alle paar Tage
 * wechseln (`Auftritt.bild`). Gezeichnet als SVG im Raster 240 × 100, rechts unten im Band der Startseite – ohne
 * Bilddateien, damit sie in Hell und Dunkel, auf dem Handy und ohne Nachladen gleich aussehen.
 * Wiederkehrende Teile (Tanne, Tennisball, Geschenk, Kerze, Stern …) als kleine Bausteine oben.
 */

const BALL = '#d4e157';
const ORANGE = '#E2701F';
const GOLD = '#F4C24E';
const ROT = '#c8283a';
const TANNE = '#1f5a45';

export interface MotivDaten { jahr: number }
type Zeichnung = (d: MotivDaten) => ReactNode;

// ------------------------------------------------------------------ Bausteine
const huegel = (k = 'portal-saison-motiv__huegel') => <path d="M0 100Q60 82 120 92T240 88V100z" className={k} />;
const boden = (k: string) => <path d="M0 100Q80 86 160 94T240 90V100z" className={k} />;

function tanne(x: number, h: number, schnee = true, unten = 100): ReactNode {
  const w = h * 0.55;
  let d = '';
  for (let k = 0; k < 3; k++) {
    const oben = unten - h + k * h * 0.26, u = unten - h * 0.08 - (2 - k) * h * 0.2, ww = w * (0.55 + k * 0.22);
    d += `M${x} ${oben}L${x + ww / 2} ${u}L${x - ww / 2} ${u}z`;
  }
  return (
    <g key={`t${x}`}>
      <path d={d} className="portal-saison-motiv__tanne" />
      {schnee && <path d={`M${x} ${unten - h}L${x + w * 0.14} ${unten - h + h * 0.18}L${x - w * 0.14} ${unten - h + h * 0.18}z`} className="portal-saison-motiv__schnee" />}
    </g>
  );
}

function ball(x: number, y: number, r: number, k?: string | number): ReactNode {
  const n = r * 0.8;
  return (
    <g key={k ?? `b${x}-${y}`}>
      <circle cx={x} cy={y} r={r} fill={BALL} />
      <path d={`M${x - n} ${y - n * 0.7}Q${x - r * 0.1} ${y} ${x - n} ${y + n * 0.7}M${x + n} ${y - n * 0.7}Q${x + r * 0.1} ${y} ${x + n} ${y + n * 0.7}`}
            className="portal-saison-motiv__naht" />
    </g>
  );
}

/** Christbaumkugel am Faden – als Tennisball oder im Vereinsorange */
function kugel(x: number, faden: number, alsBall: boolean): ReactNode {
  return (
    <g key={`k${x}`}>
      <line x1={x} y1={0} x2={x} y2={faden} className="portal-saison-motiv__faden" />
      <rect x={x - 2.5} y={faden - 1} width={5} height={4} rx={1} className="portal-saison-kette__fassung" />
      {alsBall ? ball(x, faden + 11, 10, 'k') : (
        <>
          <circle cx={x} cy={faden + 11} r={10} fill={ORANGE} />
          <circle cx={x - 3.5} cy={faden + 7} r={2.5} fill="#fff" opacity={0.55} />
        </>
      )}
    </g>
  );
}

function stern(x: number, y: number, r: number, fill = GOLD, k?: string): ReactNode {
  const p = Array.from({ length: 10 }, (_, i) => {
    const w = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
    return `${(x + rr * Math.cos(w)).toFixed(1)} ${(y + rr * Math.sin(w)).toFixed(1)}`;
  }).join('L');
  return <path key={k ?? `s${x}-${y}`} d={`M${p}z`} fill={fill} />;
}

function geschenk(x: number, y: number, w: number, h: number, fill: string, band = GOLD): ReactNode {
  return (
    <g key={`g${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} rx={1.5} fill={fill} />
      <rect x={x + w / 2 - 1.5} y={y} width={3} height={h} fill={band} />
      <rect x={x} y={y + h * 0.35} width={w} height={3} fill={band} />
      <path d={`M${x + w / 2} ${y}q-7 -8 -9 -2q2 4 9 2q7 -8 9 -2q-2 4 -9 2`} fill="none" stroke={band} strokeWidth={1.6} />
    </g>
  );
}

function kerze(x: number, unten: number, h: number, brennt = true, fill = '#f4ece0'): ReactNode {
  return (
    <g key={`c${x}`}>
      <rect x={x - 3} y={unten - h} width={6} height={h} rx={1} fill={fill} />
      <line x1={x} y1={unten - h} x2={x} y2={unten - h - 2.5} stroke="#3b2a1a" strokeWidth={0.8} />
      {brennt && <path d={`M${x} ${unten - h - 10}q4 5 0 8q-4 -3 0 -8z`} fill={GOLD} className="portal-saison-motiv__flamme" />}
    </g>
  );
}

function feuerwerk(x: number, y: number, r: number, fill: string, k: string): ReactNode {
  return (
    <g key={k} className="portal-saison-motiv__funken" stroke={fill} strokeWidth={1.6} strokeLinecap="round">
      {Array.from({ length: 12 }, (_, i) => {
        const w = (Math.PI / 6) * i, a = r * 0.35;
        return <line key={i} x1={x + a * Math.cos(w)} y1={y + a * Math.sin(w)} x2={x + r * Math.cos(w)} y2={y + r * Math.sin(w)} />;
      })}
      <circle cx={x} cy={y} r={1.8} fill={fill} stroke="none" />
    </g>
  );
}

function blatt(x: number, y: number, w: number, fill: string, s = 1): ReactNode {
  return <path key={`l${x}-${y}`} d={`M${x} ${y}q${10 * s} ${-14 * s} 0 ${-26 * s}q${-10 * s} ${12 * s} 0 ${26 * s}z`} fill={fill} transform={`rotate(${w} ${x} ${y})`} />;
}

function bluete(x: number, y: number, r: number, fill = '#f7b6c8'): ReactNode {
  return (
    <g key={`f${x}-${y}`}>
      {[0, 72, 144, 216, 288].map((w) => <ellipse key={w} cx={x} cy={y - r} rx={r * 0.5} ry={r} transform={`rotate(${w} ${x} ${y})`} fill={fill} />)}
      <circle cx={x} cy={y} r={r * 0.45} fill={GOLD} />
    </g>
  );
}

/** Tennisschläger (Kopf oval mit Saiten, Griff) */
function schlaeger(x: number, y: number, w: number, fill = ORANGE): ReactNode {
  return (
    <g key={`r${x}`} transform={`rotate(${w} ${x} ${y})`}>
      <rect x={x - 2.5} y={y + 18} width={5} height={26} rx={2} fill="#3b2a1a" />
      <path d={`M${x - 2.5} ${y + 18}L${x} ${y + 12}L${x + 2.5} ${y + 18}`} fill={fill} />
      <ellipse cx={x} cy={y} rx={11} ry={14} fill="none" stroke={fill} strokeWidth={3} />
      <g stroke="#fff" strokeWidth={0.7} opacity={0.8}>
        {[-6, -2, 2, 6].map((d) => <line key={`v${d}`} x1={x + d} y1={y - 12} x2={x + d} y2={y + 12} />)}
        {[-8, -4, 0, 4, 8].map((d) => <line key={`h${d}`} x1={x - 10} y1={y + d} x2={x + 10} y2={y + d} />)}
      </g>
    </g>
  );
}

// ------------------------------------------------------------------ Motive
const WINTER: Zeichnung[] = [
  () => <>{huegel()}{[150, 190, 222].map((x, i) => tanne(x, [62, 80, 54][i]!))}</>,
  // Schneemann mit Tennisball-Knöpfen und Schläger
  () => (
    <>
      {huegel()}
      <circle cx={190} cy={80} r={16} fill="#fff" stroke="#c9d6e0" />
      <circle cx={190} cy={54} r={11} fill="#fff" stroke="#c9d6e0" />
      <rect x={181} y={38} width={18} height={4} fill="#222" /><rect x={184} y={26} width={12} height={13} fill="#222" />
      <rect x={184} y={35} width={12} height={2.5} fill={ORANGE} />
      <circle cx={186} cy={52} r={1.3} fill="#222" /><circle cx={194} cy={52} r={1.3} fill="#222" />
      <path d="M190 55l8 2l-8 1z" fill={ORANGE} />
      <path d="M181 62q9 5 18 0" stroke={ROT} strokeWidth={4} fill="none" strokeLinecap="round" />
      {ball(190, 74, 2.6, 'k1')}{ball(190, 84, 2.6, 'k2')}
      {schlaeger(218, 56, 20)}
      {tanne(150, 50)}
    </>
  ),
  // verschneiter Platz: Netz mit Schneehaube, Ball im Schnee
  () => (
    <>
      {huegel()}
      <rect x={110} y={66} width={3} height={26} fill="#5b6b78" /><rect x={226} y={66} width={3} height={26} fill="#5b6b78" />
      <path d="M113 70H226V86H113z" fill="none" stroke="#5b6b78" strokeWidth={0.6} />
      <g stroke="#5b6b78" strokeWidth={0.4} opacity={0.7}>
        {Array.from({ length: 22 }, (_, i) => <line key={i} x1={118 + i * 5} y1={70} x2={118 + i * 5} y2={86} />)}
        {[74, 78, 82].map((y) => <line key={y} x1={113} y1={y} x2={226} y2={y} />)}
      </g>
      <path d="M110 68q58 -8 119 0v3h-119z" fill="#fff" />
      {ball(150, 92, 6, 'b')}
      <path d="M141 96q9 -6 18 0z" fill="#fff" />
    </>
  ),
];

const ADVENT: Zeichnung[] = [
  () => <>{huegel()}{[150, 190, 222].map((x, i) => tanne(x, [62, 80, 54][i]!))}{[40, 78, 112].map((x, i) => kugel(x, [14, 30, 8][i]!, i !== 1))}</>,
  // Adventskranz mit vier Kerzen
  () => (
    <>
      {[0, 1, 2, 3].map((i) => kerze(150 + i * 20, 82 - (i % 2) * 3, 26))}
      <ellipse cx={180} cy={88} rx={46} ry={10} fill={TANNE} />
      <ellipse cx={180} cy={85} rx={40} ry={7} fill="#2c7a5c" />
      {[140, 162, 198, 220].map((x, i) => <circle key={x} cx={x} cy={88 + (i % 2) * 2} r={3.2} fill={i % 2 ? ROT : BALL} />)}
      {[30, 60].map((x, i) => kugel(x, [10, 24][i]!, i === 0))}
    </>
  ),
  // geschmückter Baum mit Stern und Geschenken
  () => (
    <>
      {huegel()}
      {tanne(190, 88, false)}
      {stern(190, 10, 8)}
      {[[178, 50], [200, 58], [186, 72], [206, 80], [170, 82]].map(([x, y], i) => (i % 2 ? <circle key={x} cx={x} cy={y} r={4} fill={ORANGE} /> : ball(x!, y!, 4, `bb${i}`)))}
      {geschenk(130, 78, 18, 16, ROT)}{geschenk(150, 84, 14, 11, '#2a6aa0', '#fff')}{geschenk(222, 82, 14, 13, ORANGE, '#fff')}
    </>
  ),
];

const NIKOLAUS: Zeichnung[] = [
  // Stiefel voller Tennisbälle und Süßem
  () => (
    <>
      {huegel()}
      <path d="M170 40h28v40q0 8 14 10v8h-46z" fill={ROT} />
      <rect x={167} y={36} width={34} height={9} rx={3} fill="#fff" />
      {ball(176, 32, 7, 'n1')}{ball(192, 30, 7, 'n2')}
      <path d="M184 34v-22a6 6 0 0 1 12 0" stroke="#fff" strokeWidth={4} fill="none" />
      <path d="M184 34v-22a6 6 0 0 1 12 0" stroke={ROT} strokeWidth={4} fill="none" strokeDasharray="3 3" />
      {stern(220, 18, 6)}{stern(140, 26, 4)}
    </>
  ),
  // Nikolaus mit Mitra und Rauschebart
  () => (
    <>
      {huegel()}
      <path d="M170 100l10 -46h24l10 46z" fill={ROT} />
      <circle cx={192} cy={44} r={11} fill="#f3d2b5" />
      <path d="M179 44q13 40 26 0q-6 8 -13 8q-7 0 -13 -8z" fill="#fff" stroke="#e6e6f0" />
      <path d="M181 36l11 -26l11 26z" fill={ROT} /><path d="M181 36h22" stroke={GOLD} strokeWidth={3} />
      {stern(192, 22, 3.5, GOLD, 'mi')}
      <circle cx={188} cy={43} r={1.2} fill="#222" /><circle cx={196} cy={43} r={1.2} fill="#222" />
      <line x1={218} y1={20} x2={218} y2={100} stroke={GOLD} strokeWidth={2.5} />
      <path d="M218 20q10 0 10 9q0 7 -7 7" stroke={GOLD} strokeWidth={2.5} fill="none" />
    </>
  ),
  // Sack mit Geschenken und Schläger
  () => (
    <>
      {huegel()}
      <path d="M160 96q-8 -30 14 -46l24 -2q22 16 14 48z" fill="#8a5a3a" />
      <path d="M172 52q14 6 28 -2" stroke="#5a3a24" strokeWidth={3} fill="none" />
      {schlaeger(196, 28, 18)}
      {geschenk(166, 34, 14, 14, ROT)}{ball(182, 44, 6, 's1')}
      {geschenk(216, 80, 16, 15, '#2a6aa0', '#fff')}
    </>
  ),
];

const CHRISTKIND: Zeichnung[] = [
  // Stern über dem Stall
  () => (
    <>
      {huegel()}
      {stern(200, 16, 9)}
      <path d="M200 26L176 70M200 26L224 70" stroke={GOLD} strokeWidth={0.8} opacity={0.6} />
      <path d="M160 96V70l26 -16l26 16v26z" fill="#6b4a30" />
      <path d="M154 72l32 -22l32 22" stroke="#3b2a1a" strokeWidth={4} fill="none" strokeLinecap="round" />
      <path d="M176 96v-16h20v16z" fill="#f4dca0" opacity={0.85} />
      {tanne(132, 46)}{tanne(232, 40)}
    </>
  ),
  // Christkind: Engel mit goldenem Haar, Flügeln und Heiligenschein
  () => (
    <>
      {huegel()}
      <path d="M176 60q-26 -16 -30 6q14 4 30 2z" fill="#fff" stroke="#e6e6f0" />
      <path d="M208 60q26 -16 30 6q-14 4 -30 2z" fill="#fff" stroke="#e6e6f0" />
      <path d="M178 100l8 -44h12l8 44z" fill="#fff" stroke="#e6e6f0" />
      <circle cx={192} cy={46} r={10} fill="#f3d2b5" />
      <path d="M181 46q0 -14 11 -14q11 0 11 14q-3 -8 -11 -8q-8 0 -11 8z" fill={GOLD} />
      <ellipse cx={192} cy={30} rx={10} ry={3} fill="none" stroke={GOLD} strokeWidth={2} />
      {stern(150, 20, 4)}{stern(230, 14, 5)}{stern(126, 40, 3)}
    </>
  ),
  // Bescherung: Kerzen, Geschenke, Baum mit Stern
  () => (
    <>
      {tanne(210, 80, false)}{stern(210, 18, 7)}
      {[196, 220, 206].map((x, i) => <circle key={x} cx={x} cy={[60, 70, 84][i]} r={3.5} fill={i === 1 ? ORANGE : BALL} />)}
      {geschenk(140, 80, 20, 18, ROT)}{geschenk(164, 86, 16, 12, GOLD, ROT)}{geschenk(228, 84, 12, 14, '#2a6aa0', '#fff')}
      {kerze(110, 98, 20)}{kerze(122, 98, 14)}
    </>
  ),
];

const SILVESTER: Zeichnung[] = [
  // Feuerwerk über dem Horizont
  () => (
    <>
      {feuerwerk(190, 30, 20, GOLD, 'f1')}{feuerwerk(222, 52, 13, ORANGE, 'f2')}{feuerwerk(150, 48, 12, '#7fd18b', 'f3')}
      <path d="M0 100Q60 92 120 96T240 94V100z" fill="#2a3440" opacity={0.6} />
    </>
  ),
  // Anstoßen aufs neue Jahr
  ({ jahr }) => (
    <>
      <g transform="rotate(-12 170 70)">
        <path d="M162 40h16l-2 22q-6 6 -12 0z" fill="#fff6d8" stroke="#c9a94a" />
        <rect x={168.5} y={62} width={3} height={22} fill="#c9a94a" /><rect x={162} y={84} width={16} height={2.5} rx={1} fill="#c9a94a" />
      </g>
      <g transform="rotate(12 206 70)">
        <path d="M198 40h16l-2 22q-6 6 -12 0z" fill="#fff6d8" stroke="#c9a94a" />
        <rect x={204.5} y={62} width={3} height={22} fill="#c9a94a" /><rect x={198} y={84} width={16} height={2.5} rx={1} fill="#c9a94a" />
      </g>
      {feuerwerk(188, 26, 10, GOLD, 'g1')}
      <text x={188} y={99} textAnchor="middle" className="portal-saison-motiv__jahr">{jahr}</text>
    </>
  ),
  // Uhr kurz vor zwölf und Rakete
  () => (
    <>
      <circle cx={190} cy={60} r={26} fill="#fff" stroke="#3b3b3b" strokeWidth={3} />
      {Array.from({ length: 12 }, (_, i) => <line key={i} x1={190} y1={37} x2={190} y2={i % 3 ? 40 : 42} stroke="#3b3b3b" strokeWidth={1.5} transform={`rotate(${i * 30} 190 60)`} />)}
      <line x1={190} y1={60} x2={190} y2={42} stroke="#3b3b3b" strokeWidth={2.5} strokeLinecap="round" />
      <line x1={190} y1={60} x2={188} y2={46} stroke={ORANGE} strokeWidth={2} strokeLinecap="round" transform="rotate(-6 190 60)" />
      <path d="M140 70l10 -40l4 2z" fill={ROT} /><path d="M146 30l6 -8l2 10z" fill={GOLD} />
      {feuerwerk(150, 18, 10, GOLD, 'r1')}{feuerwerk(228, 24, 9, '#7fd18b', 'r2')}
    </>
  ),
];

const FRUEHLING: Zeichnung[] = [
  () => (
    <>
      {boden('portal-saison-motiv__wiese')}
      {[150, 178, 206].map((x, i) => (
        <g key={x}>
          <path d={`M${x} 96Q${x - 3} ${80 - i * 6} ${x} ${66 - i * 6}`} className="portal-saison-motiv__stiel" />
          {bluete(x, 66 - i * 6, 7)}
        </g>
      ))}
    </>
  ),
  // Platzaufbereitung: Walze, frische Linien, Gießkanne
  () => (
    <>
      <path d="M100 100L130 78H240V100z" fill="#d98a4e" opacity={0.55} />
      <path d="M118 92L136 80H240M128 100L150 86" stroke="#fff" strokeWidth={1.6} fill="none" />
      <rect x={186} y={70} width={30} height={16} rx={8} fill="#5b6b78" />
      <path d="M201 74L176 44" stroke="#3b3b3b" strokeWidth={2.5} /><path d="M170 44h12" stroke="#3b3b3b" strokeWidth={3} strokeLinecap="round" />
      <path d="M150 72h16l-2 16h-12z" fill="#6fb84a" /><path d="M166 76l12 -8" stroke="#6fb84a" strokeWidth={3} />
      {bluete(228, 58, 5)}{ball(140, 94, 5, 'p')}
    </>
  ),
  // blühender Zweig mit Schmetterling
  () => (
    <>
      <path d="M240 20Q190 30 140 58" stroke="#6b4a30" strokeWidth={3} fill="none" />
      <path d="M200 30q-6 12 -20 16M170 44q-2 10 -12 16" stroke="#6b4a30" strokeWidth={1.8} fill="none" />
      {[[212, 26], [186, 40], [160, 54], [180, 48], [146, 62]].map(([x, y]) => bluete(x!, y!, 5, '#fbd3e0'))}
      <g transform="translate(160 82)">
        <ellipse cx={-6} cy={-4} rx={7} ry={5} fill={ORANGE} transform="rotate(-20)" /><ellipse cx={6} cy={-4} rx={7} ry={5} fill={ORANGE} transform="rotate(20)" />
        <ellipse cx={-4} cy={4} rx={4} ry={3} fill={GOLD} /><ellipse cx={4} cy={4} rx={4} ry={3} fill={GOLD} />
        <rect x={-1} y={-7} width={2} height={13} rx={1} fill="#3b2a1a" />
      </g>
    </>
  ),
];

const SOMMER: Zeichnung[] = [
  () => (
    <>
      <g className="portal-saison-motiv__sonne">
        {Array.from({ length: 12 }, (_, i) => <line key={i} x1={190} y1={8} x2={190} y2={0} transform={`rotate(${i * 30} 190 32)`} />)}
        <circle cx={190} cy={32} r={16} />
      </g>
      {boden('portal-saison-motiv__sand')}
      {ball(120, 84, 9, 'b')}
    </>
  ),
  // Schläger und Ball auf dem Sandplatz
  () => (
    <>
      <path d="M90 100L120 76H240V100z" fill="#d98a4e" opacity={0.5} />
      <path d="M110 92L128 80H240" stroke="#fff" strokeWidth={1.6} fill="none" />
      {schlaeger(196, 44, -30)}
      {ball(160, 84, 8, 's')}
      <g className="portal-saison-motiv__sonne"><circle cx={226} cy={16} r={9} /></g>
    </>
  ),
  // Sonnenschirm und kühles Getränk
  () => (
    <>
      {boden('portal-saison-motiv__sand')}
      <line x1={190} y1={30} x2={196} y2={96} stroke="#5a3a24" strokeWidth={2.5} />
      <path d="M150 38q40 -36 80 0z" fill={ORANGE} />
      <path d="M163 38q27 -30 54 0" fill="#fff" opacity={0.85} />
      <path d="M177 38q13 -28 26 0" fill={ORANGE} />
      <path d="M150 70h12l-2 22h-8z" fill="#fff6d8" stroke="#c9a94a" /><path d="M156 70l6 -12" stroke={ROT} strokeWidth={1.5} />
      <circle cx={162} cy={72} r={3} fill={BALL} />
      {ball(222, 90, 6, 't')}
    </>
  ),
];

const HERBST: Zeichnung[] = [
  () => (
    <>
      {boden('portal-saison-motiv__laub')}
      {blatt(160, 70, -20, '#c8501e')}{blatt(190, 58, 25, ORANGE)}{blatt(214, 76, 60, '#b8862a')}
    </>
  ),
  // Baum in Herbstfarben
  () => (
    <>
      {boden('portal-saison-motiv__laub')}
      <path d="M188 96V60M188 70l-12 -10M188 66l12 -12" stroke="#5a3a24" strokeWidth={4} fill="none" strokeLinecap="round" />
      {[[172, 44, 18, '#c8501e'], [196, 36, 20, ORANGE], [210, 54, 14, '#b8862a'], [178, 58, 13, '#d2691e'], [190, 50, 12, GOLD]].map(([x, y, r, f]) => (
        <circle key={`${x}-${y}`} cx={x as number} cy={y as number} r={r as number} fill={f as string} opacity={0.9} />
      ))}
      {blatt(140, 90, 70, ORANGE, 0.6)}{blatt(228, 94, -40, '#c8501e', 0.6)}
    </>
  ),
  // Kürbisse, Regenwolke und Ball – Hallensaison naht
  () => (
    <>
      {boden('portal-saison-motiv__laub')}
      <path d="M170 24a10 10 0 0 1 18 -6a12 12 0 0 1 22 4a8 8 0 0 1 -2 16h-36a8 8 0 0 1 -2 -14z" fill="#9aa8b5" />
      <g stroke="#7fb3dc" strokeWidth={1.5} strokeLinecap="round">{[176, 188, 200].map((x) => <line key={x} x1={x} y1={44} x2={x - 3} y2={52} />)}</g>
      {[[164, 84, 14], [190, 88, 10]].map(([x, y, r]) => (
        <g key={x}>
          <ellipse cx={x} cy={y} rx={r! * 1.2} ry={r} fill={ORANGE} />
          <path d={`M${x} ${y! - r!}v${2 * r!}`} stroke="#c8501e" strokeWidth={1.2} />
          <rect x={x! - 1.5} y={y! - r! - 5} width={3} height={6} fill="#4f9a3a" />
        </g>
      ))}
      {ball(220, 90, 7, 'h')}
    </>
  ),
];

export const MOTIVE: Record<Stil, Zeichnung[]> = {
  winter: WINTER, weihnachten: ADVENT, nikolaus: NIKOLAUS, christkind: CHRISTKIND, silvester: SILVESTER,
  fruehling: FRUEHLING, sommer: SOMMER, herbst: HERBST,
};
