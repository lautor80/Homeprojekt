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


// ------------------------------------------------------------------ Tennisjahr (12.12.2026)
// Je Abschnitt der Vereinssaison ein Motiv (Platz in Perspektive, Netz, Ball, Schläger …); ein Bild je Zeitraum – der
// Bildwechsel greift erst, wenn ein Zeitraum mehrere Bilder hat. Farben und Bausteine in saison.css.

/** Hallensaison (07.01.–28.02.) */
const HALLENSAISON: Zeichnung[] = [
  () => (
    <>
      <path d="M104 100V60Q172 6 240 54V100Z" className="portal-saison-motiv__halle" />
      <path d="M104 60Q172 6 240 54" fill="none" stroke="#3a6ea5" strokeWidth="2" strokeOpacity=".7" />
      <path d="M140 35V100M172 26V100M206 31V100" stroke="#3a6ea5" strokeOpacity=".3" strokeWidth="1" />
      <path d="M152 41L136 74H180L164 41Z" className="portal-saison-motiv__licht" />
      <path d="M196 41L184 74H226L208 41Z" className="portal-saison-motiv__licht" />
      <rect x="152" y="38" width="12" height="3" rx="1" fill="#fff3c4" />
      <rect x="196" y="38" width="12" height="3" rx="1" fill="#fff3c4" />
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(47,109,176,.28)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#2f6db0" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <g>
      <circle cx="204" cy="90" r="4" fill="#d4e157" />
      <path d="M200.8 87.76Q203.6 90 200.8 92.24M207.2 87.76Q204.4 90 207.2 92.24" className="portal-saison-motiv__naht" />
      </g>
      <path d="M0 100Q50 91 104 95V100Z" className="portal-saison-motiv__huegel" />
    </>
  ),
];

/** Grand-Slam-Auftakt Melbourne (17.01.–01.02.) */
const MELBOURNE: Zeichnung[] = [
  () => (
    <>
      <g className="portal-saison-motiv__sonne">
      <circle cx="214" cy="20" r="9" />
      <path d="M227 20L231 20M223.19 29.19L226.02 32.02M214 33L214 37M204.81 29.19L201.98 32.02M201 20L197 20M204.81 10.81L201.98 7.98M214 7L214 3M223.19 10.81L226.02 7.98" />
      </g>
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(27,95,168,.45)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#2a86d6" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <path d="M138 50h18M146 45h12M142 55h12" stroke="#d4e157" strokeWidth="1.4" strokeLinecap="round" opacity=".75" />
      <g>
      <circle cx="164" cy="50" r="4.5" fill="#d4e157" />
      <path d="M160.4 47.48Q163.55 50 160.4 52.52M167.6 47.48Q164.45 50 167.6 52.52" className="portal-saison-motiv__naht" />
      </g>
    </>
  ),
];

/** Platzaufbereitung (01.03.–10.04.) */
const PLATZAUFBEREITUNG: Zeichnung[] = [
  () => (
    <>
      <path d="M0 100Q60 90 120 94T240 90V100Z" className="portal-saison-motiv__wiese" />
      <path d="M118 100L146 64H222L234 100Z" fill="#c4552b" opacity=".8" />
      <path d="M146 64H222M118 100L146 64" fill="none" stroke="#fff" strokeWidth="1.1" strokeDasharray="6 5" strokeOpacity=".85" />
      <g transform="translate(140 80) scale(1)">
      <path d="M30 7L52 -20H60" fill="none" stroke="#4a4f55" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="0" y="0" width="36" height="14" rx="7" fill="#6b7179" />
      <rect x="2" y="1.5" width="32" height="3.5" rx="1.75" fill="#fff" opacity=".22" />
      </g>
      <path d="M206 98V80Q206 76 210 76H228Q232 76 232 80V98Z" fill="#e9dcc4" />
      <path d="M208 76Q219 70 230 76" fill="#d8c6a4" />
      <text x="219" y="90.5" textAnchor="middle" className="portal-saison-motiv__etikett">ZIEGEL</text>
    </>
  ),
];

/** Saisoneröffnung (11.04.–30.04.) */
const SAISONEROEFFNUNG: Zeichnung[] = [
  ({ jahr }) => (
    <>
      <path d="M0 100Q60 86 120 92T240 86V100Z" className="portal-saison-motiv__wiese" />
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(143,207,106,.4)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#c4552b" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <path d="M110 14Q175 38 240 16" fill="none" className="portal-saison-motiv__faden" />
      <path d="M113.8 16.71L121.8 16.71L117.8 25.71Z" fill="#e2701f" />
      <path d="M124.98 20.03L132.98 20.03L128.98 29.03Z" fill="#ffffff" />
      <path d="M136.16 22.66L144.16 22.66L140.16 31.66Z" fill="#d4e157" />
      <path d="M147.34 24.61L155.34 24.61L151.34 33.61Z" fill="#e2701f" />
      <path d="M158.52 25.88L166.52 25.88L162.52 34.88Z" fill="#ffffff" />
      <path d="M169.7 26.48L177.7 26.48L173.7 35.48Z" fill="#d4e157" />
      <path d="M180.88 26.39L188.88 26.39L184.88 35.39Z" fill="#e2701f" />
      <path d="M192.06 25.62L200.06 25.62L196.06 34.62Z" fill="#ffffff" />
      <path d="M203.24 24.17L211.24 24.17L207.24 33.17Z" fill="#d4e157" />
      <path d="M214.42 22.04L222.42 22.04L218.42 31.04Z" fill="#e2701f" />
      <path d="M225.6 19.23L233.6 19.23L229.6 28.23Z" fill="#ffffff" />
      <text x="112" y="44" className="portal-saison-motiv__jahr">Saison {jahr}</text>
      <path d="M150 72Q168 32 192 42" fill="none" stroke="#d4e157" strokeWidth="1.2" strokeDasharray="2 3" opacity=".8" />
      <g>
      <circle cx="196" cy="44" r="4" fill="#d4e157" />
      <path d="M192.8 41.76Q195.6 44 192.8 46.24M199.2 41.76Q196.4 44 199.2 46.24" className="portal-saison-motiv__naht" />
      </g>
    </>
  ),
];

/** Medenrunde (01.05.–24.05.) */
const MEDENSPIELE: Zeichnung[] = [
  () => (
    <>
      <path d="M0 100Q60 88 120 93T240 88V100Z" className="portal-saison-motiv__wiese" />
      <path d="M164 66V98M220 66V98" stroke="#4a4f55" strokeWidth="3" />
      <rect x="150" y="16" width="84" height="52" rx="4" className="portal-saison-motiv__tafel" />
      <text x="192" y="27" textAnchor="middle" className="portal-saison-motiv__tafeltitel">MEDENSPIEL</text>
      <text x="171" y="39" textAnchor="middle" className="portal-saison-motiv__tafelname">HEIM</text>
      <text x="213" y="39" textAnchor="middle" className="portal-saison-motiv__tafelname">GAST</text>
      <text x="171" y="61" textAnchor="middle" className="portal-saison-motiv__ziffer">5</text>
      <text x="192" y="59" textAnchor="middle" className="portal-saison-motiv__ziffer">:</text>
      <text x="213" y="61" textAnchor="middle" className="portal-saison-motiv__ziffer">4</text>
      <g transform="translate(126 99) rotate(-24) scale(0.85)">
      <ellipse cx="0" cy="-22" rx="11" ry="14" fill="#e2701f" fillOpacity=".12" stroke="#e2701f" strokeWidth="2.6" />
      <path d="M-6 -33V-11M-2 -35.5V-8.5M2 -35.5V-8.5M6 -33V-11M-10 -28H10M-11 -22H11M-10 -16H10M-7 -11.5H7M-7 -32.5H7" className="portal-saison-motiv__saite" />
      <path d="M-4 -8.5L-2 0H2L4 -8.5" fill="#e2701f" />
      <rect x="-2.2" y="-.5" width="4.4" height="16" rx="1.6" className="portal-saison-motiv__griff" />
      </g>
      <g transform="translate(130 99) rotate(24) scale(0.85)">
      <ellipse cx="0" cy="-22" rx="11" ry="14" fill="#2f7d4f" fillOpacity=".12" stroke="#2f7d4f" strokeWidth="2.6" />
      <path d="M-6 -33V-11M-2 -35.5V-8.5M2 -35.5V-8.5M6 -33V-11M-10 -28H10M-11 -22H11M-10 -16H10M-7 -11.5H7M-7 -32.5H7" className="portal-saison-motiv__saite" />
      <path d="M-4 -8.5L-2 0H2L4 -8.5" fill="#2f7d4f" />
      <rect x="-2.2" y="-.5" width="4.4" height="16" rx="1.6" className="portal-saison-motiv__griff" />
      </g>
      <g>
      <circle cx="146" cy="94" r="4" fill="#d4e157" />
      <path d="M142.8 91.76Q145.6 94 142.8 96.24M149.2 91.76Q146.4 94 149.2 96.24" className="portal-saison-motiv__naht" />
      </g>
    </>
  ),
];

/** Sandplatz-Hochsaison (25.05.–21.06.) */
const SANDPLATZ: Zeichnung[] = [
  () => (
    <>
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(200,80,30,.32)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#c4552b" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <path d="M146 96Q168 91 190 92" stroke="#e8a07a" strokeWidth="5" strokeLinecap="round" opacity=".75" fill="none" />
      <circle cx="193" cy="89" r="3" fill="#e8a07a" opacity=".6" />
      <circle cx="199" cy="86" r="2.2" fill="#e8a07a" opacity=".5" />
      <circle cx="189" cy="85" r="1.8" fill="#e8a07a" opacity=".45" />
      <path d="M176 60Q190 40 202 64" fill="none" stroke="#d4e157" strokeWidth="1.2" strokeDasharray="2 3" opacity=".8" />
      <g>
      <circle cx="204" cy="68" r="4" fill="#d4e157" />
      <path d="M200.8 65.76Q203.6 68 200.8 70.24M207.2 65.76Q204.4 68 207.2 70.24" className="portal-saison-motiv__naht" />
      </g>
    </>
  ),
];

/** Rasenwochen (22.06.–14.07.) */
const RASEN: Zeichnung[] = [
  () => (
    <>
      <defs>
      <clipPath id="tco-rasen-clip">
      <path d="M96 100L130 58H236L240 100Z" />
      </clipPath>
      </defs>
      <g clipPath="url(#tco-rasen-clip)">
      <rect x="90" y="56" width="152" height="46" fill="#4f9a3a" />
      <rect x="90" y="62" width="152" height="6" fill="#63ad4c" />
      <rect x="90" y="74" width="152" height="7" fill="#63ad4c" />
      <rect x="90" y="87" width="152" height="8" fill="#63ad4c" />
      </g>
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <g>
      <circle cx="196" cy="58" r="4" fill="#d4e157" />
      <path d="M192.8 55.76Q195.6 58 192.8 60.24M199.2 55.76Q196.4 58 199.2 60.24" className="portal-saison-motiv__naht" />
      </g>
      <ellipse cx="114" cy="86" rx="4" ry="5" fill="#d7263d" />
      <ellipse cx="124" cy="84" rx="4" ry="5" fill="#d7263d" />
      <ellipse cx="134" cy="86" rx="4" ry="5" fill="#d7263d" />
      <ellipse cx="124" cy="80" rx="5" ry="2.6" fill="#fffbe9" />
      <path d="M111 81.5l3 1.5 3-1.5M121 79.5l3 1.5 3-1.5M131 81.5l3 1.5 3-1.5" fill="none" stroke="#3f8f3a" strokeWidth="1.2" />
      <path d="M104 88H144Q142 100 124 100Q106 100 104 88Z" fill="#fff" opacity=".95" />
      <path d="M104 88H144" stroke="#6b3fa0" strokeWidth="1.6" />
    </>
  ),
];

/** Sommerferien / Jugendcamp (15.07.–15.08.) */
const JUGENDCAMP: Zeichnung[] = [
  () => (
    <>
      <g className="portal-saison-motiv__sonne">
      <circle cx="222" cy="18" r="9" />
      <path d="M235 18L239 18M231.19 27.19L234.02 30.02M222 31L222 35M212.81 27.19L209.98 30.02M209 18L205 18M212.81 8.81L209.98 5.98M222 5L222 1M231.19 8.81L234.02 5.98" />
      </g>
      <path d="M0 100Q60 88 120 93T240 88V100Z" className="portal-saison-motiv__wiese" />
      <path d="M180 98L186 76M204 98L198 76" stroke="#4a4f55" strokeWidth="2" />
      <g>
      <circle cx="184" cy="62" r="3.4" fill="#d4e157" />
      <path d="M181.28 60.1Q183.66 62 181.28 63.9M186.72 60.1Q184.34 62 186.72 63.9" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="193" cy="66" r="3.4" fill="#d4e157" />
      <path d="M190.28 64.1Q192.66 66 190.28 67.9M195.72 64.1Q193.34 66 195.72 67.9" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="201" cy="60" r="3.4" fill="#d4e157" />
      <path d="M198.28 58.1Q200.66 60 198.28 61.9M203.72 58.1Q201.34 60 203.72 61.9" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="188" cy="54" r="3.4" fill="#d4e157" />
      <path d="M185.28 52.1Q187.66 54 185.28 55.9M190.72 52.1Q188.34 54 190.72 55.9" className="portal-saison-motiv__naht" />
      </g>
      <path d="M174 50H210L206 76H178Z" fill="none" stroke="#6b7179" strokeWidth="1.6" />
      <path d="M174.6 58H209.4M175.7 66H208.3M183 50V76M192 50V76M201 50V76" stroke="#6b7179" strokeWidth=".7" />
      <g>
      <circle cx="180" cy="46" r="4" fill="#d4e157" />
      <path d="M176.8 43.76Q179.6 46 176.8 48.24M183.2 43.76Q180.4 46 183.2 48.24" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="189" cy="44" r="4" fill="#d4e157" />
      <path d="M185.8 41.76Q188.6 44 185.8 46.24M192.2 41.76Q189.4 44 192.2 46.24" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="198" cy="45" r="4" fill="#d4e157" />
      <path d="M194.8 42.76Q197.6 45 194.8 47.24M201.2 42.76Q198.4 45 201.2 47.24" className="portal-saison-motiv__naht" />
      </g>
      <g>
      <circle cx="206" cy="47" r="3.6" fill="#d4e157" />
      <path d="M203.12 44.98Q205.64 47 203.12 49.02M208.88 44.98Q206.36 47 208.88 49.02" className="portal-saison-motiv__naht" />
      </g>
      <path d="M140 98L145 86L150 98Z" fill="#e2701f" />
      <path d="M222 98L227 86L232 98Z" fill="#e2701f" />
      <g transform="translate(160 99) rotate(-14) scale(0.72)">
      <ellipse cx="0" cy="-22" rx="11" ry="14" fill="#1e7fc9" fillOpacity=".12" stroke="#1e7fc9" strokeWidth="2.6" />
      <path d="M-6 -33V-11M-2 -35.5V-8.5M2 -35.5V-8.5M6 -33V-11M-10 -28H10M-11 -22H11M-10 -16H10M-7 -11.5H7M-7 -32.5H7" className="portal-saison-motiv__saite" />
      <path d="M-4 -8.5L-2 0H2L4 -8.5" fill="#1e7fc9" />
      <rect x="-2.2" y="-.5" width="4.4" height="16" rx="1.6" className="portal-saison-motiv__griff" />
      </g>
    </>
  ),
];

/** Clubmeisterschaften (16.08.–06.09.) */
const CLUBMEISTERSCHAFTEN: Zeichnung[] = [
  ({ jahr }) => (
    <>
      <rect x="150" y="78" width="26" height="22" className="portal-saison-motiv__podest" />
      <rect x="176" y="66" width="26" height="34" className="portal-saison-motiv__podest" />
      <rect x="202" y="84" width="26" height="16" className="portal-saison-motiv__podest" />
      <text x="163" y="93" textAnchor="middle" className="portal-saison-motiv__podestzahl">2</text>
      <text x="189" y="83" textAnchor="middle" className="portal-saison-motiv__podestzahl">1</text>
      <text x="215" y="96" textAnchor="middle" className="portal-saison-motiv__podestzahl">3</text>
      <path d="M180 38Q173 38 174 44Q175 49 181 48M198 38Q205 38 204 44Q203 49 197 48" fill="none" stroke="#c9a94a" strokeWidth="2" />
      <path d="M180 34H198Q198 51 189 53Q180 51 180 34Z" className="portal-saison-motiv__pokal" />
      <path d="M184 37Q184 46 188 50" fill="none" stroke="#fff" strokeWidth="1.2" opacity=".6" />
      <rect x="187.5" y="53" width="3" height="7" fill="#c9a94a" />
      <rect x="183" y="60" width="12" height="5" rx="1" fill="#b8862a" />
      <g>
      <circle cx="189" cy="29" r="3.4" fill="#d4e157" />
      <path d="M186.28 27.1Q188.66 29 186.28 30.9M191.72 27.1Q189.34 29 191.72 30.9" className="portal-saison-motiv__naht" />
      </g>
      <text x="116" y="94" className="portal-saison-motiv__jahr">{jahr}</text>
    </>
  ),
];

/** Spätsommer (07.09.–30.09.) */
const SPAETSOMMER: Zeichnung[] = [
  () => (
    <>
      <circle cx="196" cy="66" r="28" fill="#f4a24e" opacity=".55" />
      <circle cx="196" cy="66" r="18" fill="#f4c24e" opacity=".6" />
      <path d="M150 26q3-3 6 0q3-3 6 0M166 18q2.4-2.4 4.8 0q2.4-2.4 4.8 0" stroke="#3b2a1a" strokeWidth="1.1" fill="none" opacity=".7" />
      <path d="M0 100Q60 86 120 90T240 84V100Z" fill="#7a3a2a" opacity=".3" />
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(122,58,42,.35)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#b54d29" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M131 76.5H229V82H132Z" className="portal-saison-motiv__netz" />
      <path d="M131 76.5H229" stroke="#fff" strokeWidth="1.3" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <g>
      <circle cx="170" cy="58" r="3.6" fill="#d4e157" />
      <path d="M167.12 55.98Q169.64 58 167.12 60.02M172.88 55.98Q170.36 58 172.88 60.02" className="portal-saison-motiv__naht" />
      </g>
    </>
  ),
];

/** Saisonabschluss (01.10.–25.10.) */
const SAISONABSCHLUSS: Zeichnung[] = [
  () => (
    <>
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(200,80,30,.3)" />
      <path d="M118 100L146 64H222L234 100Z" fill="#c4552b" />
      <path d="M118 100L146 64H222L234 100M125.8 90H230.7M138.2 74H225.3M178.2 90L181.8 74" fill="none" stroke="#fff" strokeWidth="1.1" strokeOpacity=".9" />
      <path d="M130 75V83M230 75V83" stroke="#4a4a4a" strokeWidth="1.6" />
      <ellipse cx="160" cy="80" rx="3.2" ry="1.6" transform="rotate(20 160 80)" fill="#c8501e" opacity=".85" />
      <ellipse cx="196" cy="90" rx="3.2" ry="1.6" transform="rotate(-30 196 90)" fill="#b8862a" opacity=".85" />
      <ellipse cx="214" cy="72" rx="3.2" ry="1.6" transform="rotate(60 214 72)" fill="#d2691e" opacity=".85" />
      <ellipse cx="176" cy="96" rx="3.2" ry="1.6" transform="rotate(10 176 96)" fill="#b8862a" opacity=".85" />
      <ellipse cx="150" cy="92" rx="3.2" ry="1.6" transform="rotate(-50 150 92)" fill="#d2691e" opacity=".85" />
      <path d="M106 76H150" stroke="#8a6a4a" strokeWidth="3" />
      <path d="M106 85H150" stroke="#8a6a4a" strokeWidth="4" />
      <path d="M110 76V98M146 76V98" stroke="#5a4632" strokeWidth="2.4" />
      <path d="M118 70h6l-1 13h-4zM130 70h6l-1 13h-4z" fill="#f4c24e" opacity=".85" />
      <path d="M118 70q3-3.5 6 0M130 70q3-3.5 6 0" fill="#fff" />
      <g transform="translate(158 99) rotate(-12) scale(0.8)">
      <ellipse cx="0" cy="-22" rx="11" ry="14" fill="#e2701f" fillOpacity=".12" stroke="#e2701f" strokeWidth="2.6" />
      <path d="M-6 -33V-11M-2 -35.5V-8.5M2 -35.5V-8.5M6 -33V-11M-10 -28H10M-11 -22H11M-10 -16H10M-7 -11.5H7M-7 -32.5H7" className="portal-saison-motiv__saite" />
      <path d="M-4 -8.5L-2 0H2L4 -8.5" fill="#e2701f" />
      <rect x="-2.2" y="-.5" width="4.4" height="16" rx="1.6" className="portal-saison-motiv__griff" />
      </g>
    </>
  ),
];

/** Plätze winterfest (26.10.–30.11.) */
const WINTERFEST: Zeichnung[] = [
  () => (
    <>
      <path d="M146 66Q194 26 240 58V100H146Z" className="portal-saison-motiv__halle" />
      <path d="M146 66Q194 26 240 58" fill="none" stroke="#6b7f99" strokeWidth="2" strokeOpacity=".7" />
      <rect x="198" y="48" width="18" height="9" rx="1" fill="#fff3c4" opacity=".85" />
      <path d="M96 100L130 58H236L240 100Z" fill="rgba(107,127,153,.3)" />
      <path d="M118 100L146 64H222L234 100Z" className="portal-saison-motiv__plane" />
      <path d="M132 100L154 64M162 100L176 64M192 100L198 64M220 100L216 64M122 92H232M134 76H226" stroke="#fff" strokeOpacity=".35" strokeWidth="1" />
      <path d="M130 74V84M230 74V84" stroke="#4a4a4a" strokeWidth="1.6" />
      <rect x="127.5" y="72" width="5" height="3" rx="1" fill="#e2701f" />
      <rect x="227.5" y="72" width="5" height="3" rx="1" fill="#e2701f" />
      <g transform="translate(98 84) scale(0.75)">
      <path d="M30 7L52 -20H60" fill="none" stroke="#4a4f55" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="0" y="0" width="36" height="14" rx="7" fill="#6b7179" />
      <rect x="2" y="1.5" width="32" height="3.5" rx="1.75" fill="#fff" opacity=".22" />
      </g>
    </>
  ),
];

export const MOTIVE: Record<Stil, Zeichnung[]> = {
  winter: WINTER, weihnachten: ADVENT, nikolaus: NIKOLAUS, christkind: CHRISTKIND, silvester: SILVESTER,
  fruehling: FRUEHLING, sommer: SOMMER, herbst: HERBST,
  hallensaison: HALLENSAISON, melbourne: MELBOURNE, platzaufbereitung: PLATZAUFBEREITUNG, saisoneroeffnung: SAISONEROEFFNUNG,
  medenspiele: MEDENSPIELE, sandplatz: SANDPLATZ, rasen: RASEN, jugendcamp: JUGENDCAMP, clubmeisterschaften: CLUBMEISTERSCHAFTEN,
  spaetsommer: SPAETSOMMER, saisonabschluss: SAISONABSCHLUSS, winterfest: WINTERFEST,
};
