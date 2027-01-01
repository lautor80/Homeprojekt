/**
 * SVG-Diagramme der Vereinsübersicht – Port von build_chart_svg, build_combo_svg,
 * build_stacked_bar_svg und build_fin_svg (Z2UI5_CL_TCO_REPORTING).
 *
 * Gezeichnet wird in der **gemessenen Breite** des Platzes (Kern: `useBreite`, `zeichenBreite`): Schrift, Legende (`legende`, im Fluss
 * mit Umbruch), Titel (`titelZeilen`) und die Dichte der Achsenbeschriftung (`beschriftungsSchritt`) passen sich an – auf dem Handy
 * bleibt die Schrift lesbar, statt ein 800 px breites Bild zu verkleinern. Farben und Achsen aus dem gemeinsamen Baukasten
 * `@core/components/diagramm`.
 *
 * Jedes Diagramm trägt rechts oben den Knopf „Zur Folie“ (folien/ZurFolie.tsx): `zurFolie` mit `schluessel` legt das
 * Katalog-Diagramm auf die Folie, sonst die Festwerte dieser Grafik (aus ihren Daten gebaut); `zurFolie={false}` ohne Knopf.
 */
import { useMemo, type ReactNode } from 'react';
import { DUNKEL, FARBE, GRID as KERN_GRID, GUT, HINTERGRUND, SCHLECHT, SCHRIFT, TEXT, beschriftungsSchritt, legende, titelZeilen, zeichenBreite } from '@core/components/diagramm';
import { useBreite, useUnterGrenze } from '@core/components/useBreite';
import { betrag } from '../util';
import { FOLIEN_FARBE, FolienEcke, REIHEN_FARBEN, festwerte, folieInfo, type FestReihe, type ZurFolieInfo } from '../folien/ZurFolie';
import { kurz, std, type Combo, type Point, type Stacked, type Verlauf } from './typen';

const C1 = FARBE(1);
const C2 = FARBE(2);
const C3 = FARBE(3);
const GOOD = GUT;
const BAD = SCHLECHT;
const GRID = KERN_GRID;
const TXT = TEXT;
const DARK = DUNKEL;

/** Platz messen und das Diagramm in dieser Breite zeichnen (höchstens `max`, mindestens 300 px – darunter rollt der Rahmen) */
function Gemessen({ max, children }: { max: number; children: (w: number) => ReactNode }) {
  const [ref, breite] = useBreite();
  return <div ref={ref} className="portal-chart-mess" style={{ maxWidth: max }}>{breite > 0 && children(zeichenBreite(breite, max))}</div>;
}

const Frame = ({ w, h, children, zurFolie }: { w: number; h: number; children: ReactNode; zurFolie?: ZurFolieInfo | null }) => (
  <FolienEcke zurFolie={zurFolie} maxWidth={w}>
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="portal-chart" fontFamily={SCHRIFT} role="img">
      <rect x={0} y={0} width={w} height={h} fill={HINTERGRUND} stroke={GRID} rx={8} />
      {children}
    </svg>
  </FolienEcke>
);

/** Titel oben links, bei Bedarf umbrochen; liefert die Elemente und die Grundlinie der letzten Zeile */
function Titel({ text, x, breite }: { text: string; x: number; breite: number }) {
  const z = titelZeilen(text, breite);
  return <>{z.map((t, i) => <text key={i} x={x} y={20 + i * 16} fontSize={13} fontWeight="bold" fill={DARK}>{t}</text>)}</>;
}
const titelHoehe = (text: string, breite: number) => (titelZeilen(text, breite).length - 1) * 16;

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** Hex-Farbe für die Folie (Theme-Variablen tragen die Ersatzfarbe: „var(--x, #0070f2)“) */
const hex = (c: string | undefined, ersatz: string) => (c && /#[0-9a-f]{6}/i.exec(c)?.[0]) || ersatz;

/** Runde Skala (1-2-2,5-3-4-5-6-8 × 10^n) mit Platz über dem höchsten Punkt */
function nice(raw: number): number {
  if (raw <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const f of [1, 2, 2.5, 3, 4, 5, 6, 8]) if (raw <= f * mag) return f * mag;
  return 10 * mag;
}

// ---------------------------------------------------------------- Linien (build_chart_svg)

interface LineProps { title: string; name1: string; name2?: string; name3?: string; data: Point[]; values?: boolean; placeholder?: boolean; anzahl?: boolean; zurFolie?: ZurFolieInfo | false }

/** Ein bis drei Linien je Beschriftung; `values` zeigt Werte (Stunden) an den Punkten und nutzt eine runde Skala */
/** `anzahl`: Werte sind Stückzahlen (z. B. Benutzer) – ganze Zahlen statt Euro */
export function LineChart(p: LineProps) {
  if (!p.data.length) return null;
  return <Gemessen max={820}>{(w) => <Linie {...p} W={w} />}</Gemessen>;
}
function Linie({ title, name1, name2, name3, data, values, placeholder, anzahl, zurFolie, W }: LineProps & { W: number }) {
  const ML = W < 500 ? 52 : 74, MR = 24, MB = 44;
  const n = data.length;
  const two = !!name2, drei = two && !!name3;
  const th = titelHoehe(title, W - ML - 40);
  const lg = legende([name1, ...(two ? [name2!] : []), ...(drei ? [name3!] : [])], ML, W - MR, 36 + th);
  const MT = 36 + th + lg.hoehe, H = 280 + th + lg.hoehe - 12;
  const pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph;
  let min = 0, max = 0;
  for (const p of data) { const w = [p.val1, two ? p.val2 : 0, drei ? p.val3 ?? 0 : 0]; min = Math.min(min, ...w); max = Math.max(max, ...w); }
  if (max <= min) max = min + 1;
  if (values) max = min + 4 * nice(((max - min) * 11) / 10 / 4);
  const x = (i: number) => (n > 1 ? ML + (pw * i) / (n - 1) : ML + pw / 2);
  const y = (v: number) => y0 - ((v - min) / (max - min)) * ph;
  const fmt = (v: number) => (values ? std(v) : anzahl && max - min <= 8 ? (Number.isInteger(v) ? String(v) : '') : kurz(v));
  const wert = (v: number) => (values ? std(v) : anzahl ? Math.round(v).toLocaleString('de-DE') : betrag(v));
  // bei vielen Punkten bzw. wenig Platz nur jede k-te Beschriftung (letzte immer)
  const step = beschriftungsSchritt(n, pw, Math.max(...data.map((p) => p.label.length)));
  const folie = placeholder ? null : folieInfo(zurFolie, {
    titel: title,
    daten: () => festwerte(title, 'LINIE', data.map((p) => p.label), [
      { name: name1, werte: data.map((p) => p.val1), farbe: FOLIEN_FARBE.blau },
      ...(two ? [{ name: name2!, werte: data.map((p) => p.val2), farbe: FOLIEN_FARBE.orange, gestrichelt: true }] : []),
      ...(drei ? [{ name: name3!, werte: data.map((p) => p.val3 ?? 0), farbe: FOLIEN_FARBE.gruen }] : []),
    ]),
  });
  return (
    <Frame w={W} h={H} zurFolie={folie}>
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = y0 - (ph * k) / 4;
        return <g key={k}><line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} /><text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{fmt(min + ((max - min) * k) / 4)}</text></g>;
      })}
      {data.map((p, i) => ((i % step === 0 && (n - 1 - i >= step / 2 || i === n - 1)) || i === n - 1
        ? <text key={i} x={x(i)} y={y0 + 18} textAnchor={step > 1 && i === n - 1 ? 'end' : 'middle'} fontSize={10} fill={TXT}>{p.label}</text> : null))}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      {placeholder ? (
        <text x={ML + pw / 2} y={MT + ph / 2} textAnchor="middle" fontSize={13} fill={TXT}>Platzhalter - noch keine Datenquelle angebunden</text>
      ) : (
        <>
          <polyline points={data.map((p, i) => `${x(i)},${y(p.val1)}`).join(' ')} fill="none" stroke={C1} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {two && <polyline points={data.map((p, i) => `${x(i)},${y(p.val2)}`).join(' ')} fill="none" stroke={C2} strokeWidth={2} strokeDasharray="6 3" strokeLinejoin="round" strokeLinecap="round" />}
          {drei && <polyline points={data.map((p, i) => `${x(i)},${y(p.val3 ?? 0)}`).join(' ')} fill="none" stroke={C3} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {data.map((p, i) => {
            const anchor = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
            const tx = anchor === 'start' ? x(i) + 4 : anchor === 'end' ? x(i) - 4 : x(i);
            return (
              <g key={i}>
                <circle cx={x(i)} cy={y(p.val1)} r={3} fill={C1}><title>{`${name1} ${p.label}: ${wert(p.val1)}`}</title></circle>
                {values && <text x={tx} y={y(p.val1) - 9} textAnchor={anchor} fontSize={10} fontWeight="bold" fill={DARK}>{std(p.val1)}</text>}
                {two && <circle cx={x(i)} cy={y(p.val2)} r={3} fill={C2}><title>{`${name2} ${p.label}: ${wert(p.val2)}`}</title></circle>}
                {drei && <circle cx={x(i)} cy={y(p.val3 ?? 0)} r={3} fill={C3}><title>{`${name3} ${p.label}: ${wert(p.val3 ?? 0)}`}</title></circle>}
              </g>
            );
          })}
        </>
      )}
      <Titel text={title} x={ML} breite={W - ML - 40} />
      <line x1={lg.pos[0].x} y1={lg.pos[0].y - 4} x2={lg.pos[0].x + 18} y2={lg.pos[0].y - 4} stroke={C1} strokeWidth={3} />
      <text x={lg.pos[0].x + 24} y={lg.pos[0].y} fontSize={11} fill={TXT}>{name1}</text>
      {two && <>
        <line x1={lg.pos[1].x} y1={lg.pos[1].y - 4} x2={lg.pos[1].x + 18} y2={lg.pos[1].y - 4} stroke={C2} strokeWidth={3} strokeDasharray="6 3" />
        <text x={lg.pos[1].x + 24} y={lg.pos[1].y} fontSize={11} fill={TXT}>{name2}</text>
      </>}
      {drei && <>
        <line x1={lg.pos[2].x} y1={lg.pos[2].y - 4} x2={lg.pos[2].x + 18} y2={lg.pos[2].y - 4} stroke={C3} strokeWidth={3} />
        <text x={lg.pos[2].x + 24} y={lg.pos[2].y} fontSize={11} fill={TXT}>{name3}</text>
      </>}
    </Frame>
  );
}

// ---------------------------------------------------------------- Balken (Stückzahlen)

export interface Balken { key: string; label: string; titel: string; wert: number; zusatz?: string; blass?: boolean; hervor?: boolean }

/**
 * Einfache Balken für Stückzahlen (z. B. Einzelbuchungen je Tag/Woche/Monat/Jahr). Viele Balken (365 Tage) werden schmal
 * ohne Abstand gezeichnet, beschriftet wird dann nur der Monatsanfang bzw. jede k-te Säule; Werte über den Balken bis 31 Säulen.
 * `blass`: zukünftig (schraffiert-hell), `hervor`: betonte Säule.
 */
type BarProps = { title: string; name: string; data: Balken[]; achse?: (b: Balken, i: number) => string | null; zurFolie?: ZurFolieInfo | false };
export function BarChart(p: BarProps) {
  if (!p.data.length) return null;
  return <Gemessen max={820}>{(w) => <Saeulen {...p} W={w} />}</Gemessen>;
}
function Saeulen({ title, name, data, achse, zurFolie, W }: BarProps & { W: number }) {
  const ML = 46, MR = 16, MB = 44;
  const n = data.length;
  const blass = data.some((b) => b.blass);
  const th = titelHoehe(title, W - ML - 40);
  const lg = legende(blass ? [name, 'gebucht, noch nicht gespielt'] : [name], ML, W - MR, 36 + th);
  const MT = 36 + th + lg.hoehe, H = 280 + th + lg.hoehe - 12;
  const pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph;
  const roh = Math.max(1, ...data.map((b) => b.wert));
  const max = roh <= 4 ? 4 : 4 * nice((roh * 11) / 10 / 4);
  const bw = pw / n, luecke = n > 120 ? 0 : Math.min(6, bw * 0.2);
  const step = beschriftungsSchritt(n, pw, Math.max(...data.map((b) => b.label.length)));
  // Werte über den Säulen nur, wenn sie hineinpassen
  const werteZeigen = n <= 31 && bw >= 16;
  const folie = folieInfo(zurFolie, {
    titel: title,
    daten: () => festwerte(title, 'SAEULEN', data.map((b) => b.label), [{ name, werte: data.map((b) => b.wert), farbe: FOLIEN_FARBE.blau }]),
  });
  return (
    <Frame w={W} h={H} zurFolie={folie}>
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = y0 - (ph * k) / 4, v = (max * k) / 4;
        return <g key={k}><line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} /><text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{Number.isInteger(v) ? v.toLocaleString('de-DE') : ''}</text></g>;
      })}
      {data.map((b, i) => {
        const h = (b.wert / max) * ph, x = ML + i * bw + luecke / 2;
        const t = achse ? achse(b, i) : i % step === 0 ? b.label : null;
        return (
          <g key={b.key}>
            {/* ganze Spalte als Fläche für den Tooltip, auch bei 0 */}
            <rect x={ML + i * bw} y={MT} width={bw} height={ph} fill="transparent"><title>{`${b.titel}: ${b.wert.toLocaleString('de-DE')} ${name}${b.zusatz ? ` · ${b.zusatz}` : ''}`}</title></rect>
            {b.wert > 0 && <rect x={x} y={y0 - h} width={Math.max(0.6, bw - luecke)} height={h} fill={b.hervor ? C2 : C1} opacity={b.blass ? 0.45 : 1} rx={n > 60 ? 0 : 2} pointerEvents="none" />}
            {werteZeigen && b.wert > 0 && <text x={x + (bw - luecke) / 2} y={y0 - h - 4} textAnchor="middle" fontSize={10} fontWeight="bold" fill={DARK} pointerEvents="none">{b.wert.toLocaleString('de-DE')}</text>}
            {t && <text x={achse ? ML + i * bw : x + (bw - luecke) / 2} y={y0 + 18} textAnchor={achse ? 'start' : 'middle'} fontSize={10} fill={TXT}>{t}</text>}
            {achse && t && <line x1={ML + i * bw} y1={y0} x2={ML + i * bw} y2={y0 + 5} stroke={TXT} />}
          </g>
        );
      })}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      <Titel text={title} x={ML} breite={W - ML - 40} />
      <rect x={lg.pos[0].x} y={lg.pos[0].y - 9} width={12} height={10} fill={C1} rx={2} />
      <text x={lg.pos[0].x + 18} y={lg.pos[0].y} fontSize={11} fill={TXT}>{name}</text>
      {blass && <>
        <rect x={lg.pos[1].x} y={lg.pos[1].y - 9} width={12} height={10} fill={C1} opacity={0.45} rx={2} />
        <text x={lg.pos[1].x + 18} y={lg.pos[1].y} fontSize={11} fill={TXT}>gebucht, noch nicht gespielt</text>
      </>}
    </Frame>
  );
}

// ---------------------------------------------------------------- Kombi (build_combo_svg)

interface ComboProps { title: string; nameLine: string; namePos: string; nameNeg: string; data: Combo[]; zurFolie?: ZurFolieInfo | false }

/** Linie (Bestand, rechte Achse) mit Balken nach oben (Eintritte) und unten (Austritte) um eine Nulllinie */
export function ComboChart(p: ComboProps) {
  if (!p.data.length) return null;
  return <Gemessen max={820}>{(w) => <Kombi {...p} W={w} />}</Gemessen>;
}
function Kombi({ title, nameLine, namePos, nameNeg, data, zurFolie, W }: ComboProps & { W: number }) {
  const ML = W < 500 ? 44 : 58, MR = ML, MB = 40;
  const n = data.length;
  const th = titelHoehe(title, W - ML - 40);
  const lg = legende([nameLine, namePos, nameNeg], ML, W - MR, 36 + th);
  const MT = 40 + th + lg.hoehe, H = 300 + th + lg.hoehe - 12;
  const pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph, zero = MT + ph / 2;
  const step = beschriftungsSchritt(n, pw, Math.max(...data.map((p) => p.label.length)));
  let bmax = 0, lmin = data[0].val_line, lmax = data[0].val_line;
  for (const p of data) { bmax = Math.max(bmax, Math.abs(p.bar_pos), Math.abs(p.bar_neg)); lmin = Math.min(lmin, p.val_line); lmax = Math.max(lmax, p.val_line); }
  // Säulenachse in ganzen Schritten (Personen): oben/unten ein gerades Vielfaches, damit auch die halben Linien ganze Zahlen tragen
  bmax = bmax <= 10 ? Math.max(2, Math.ceil(bmax / 2) * 2) : 2 * nice(bmax / 2);
  const span = lmax - lmin || 1;
  lmin -= span / 8; lmax += span / 8;
  // Linienachse: bei kleiner Spanne mit einer Nachkommastelle statt gleicher gerundeter Werte
  const lfmt = (v: number) => (lmax - lmin < 8 ? v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : kurz(v));
  const bw = Math.max(pw / (n * 3), 4);
  const x = (i: number) => ML + (pw * (2 * i + 1)) / (2 * n);
  const ly = (v: number) => y0 - ((v - lmin) / (lmax - lmin)) * ph;
  const folie = folieInfo(zurFolie, {
    titel: title,
    daten: () => festwerte(title, 'KOMBI', data.map((p) => p.label), [
      { name: namePos, typ: 'saeulen', werte: data.map((p) => p.bar_pos), farbe: FOLIEN_FARBE.gruen },
      { name: nameNeg, typ: 'saeulen', werte: data.map((p) => -Math.abs(p.bar_neg)), farbe: FOLIEN_FARBE.rot },
      { name: nameLine, typ: 'linie', werte: data.map((p) => p.val_line), farbe: FOLIEN_FARBE.blau },
    ]),
  });
  return (
    <Frame w={W} h={H} zurFolie={folie}>
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = MT + (ph * k) / 4;
        return (
          <g key={k}>
            <line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} />
            <text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{kurz(bmax - (2 * bmax * k) / 4)}</text>
            <text x={W - MR + 8} y={yy + 4} textAnchor="start" fontSize={10} fill={C1}>{lfmt(lmax - ((lmax - lmin) * k) / 4)}</text>
          </g>
        );
      })}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      <line x1={ML} y1={zero} x2={W - MR} y2={zero} stroke={TXT} />
      {data.map((p, i) => {
        const hp = Math.max((Math.abs(p.bar_pos) / bmax) * ph / 2, 1), hn = Math.max((Math.abs(p.bar_neg) / bmax) * ph / 2, 1);
        return (
          <g key={i}>
            {p.bar_pos !== 0 && <>
              <rect x={x(i) - bw / 2} y={zero - hp} width={bw} height={hp} fill={GOOD} rx={2}><title>{`${namePos} ${p.label}: ${p.bar_pos}`}</title></rect>
              {step === 1 && <text x={x(i)} y={zero - hp - 4} textAnchor="middle" fontSize={9} fill={GOOD}>{kurz(p.bar_pos)}</text>}
            </>}
            {p.bar_neg !== 0 && <>
              <rect x={x(i) - bw / 2} y={zero} width={bw} height={hn} fill={BAD} rx={2}><title>{`${nameNeg} ${p.label}: ${Math.abs(p.bar_neg)}`}</title></rect>
              {step === 1 && <text x={x(i)} y={zero + hn + 11} textAnchor="middle" fontSize={9} fill={BAD}>{kurz(p.bar_neg)}</text>}
            </>}
            {(i % step === 0 || i === n - 1) && <text x={x(i)} y={y0 + 16} textAnchor="middle" fontSize={10} fill={TXT}>{p.label}</text>}
          </g>
        );
      })}
      <polyline points={data.map((p, i) => `${x(i)},${ly(p.val_line)}`).join(' ')} fill="none" stroke={C1} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {data.map((p, i) => <circle key={i} cx={x(i)} cy={ly(p.val_line)} r={3} fill={C1}><title>{`${nameLine} ${p.label}: ${p.val_line}`}</title></circle>)}
      <Titel text={title} x={ML} breite={W - ML - 40} />
      <line x1={lg.pos[0].x} y1={lg.pos[0].y - 4} x2={lg.pos[0].x + 18} y2={lg.pos[0].y - 4} stroke={C1} strokeWidth={3} />
      <text x={lg.pos[0].x + 24} y={lg.pos[0].y} fontSize={11} fill={TXT}>{nameLine}</text>
      <rect x={lg.pos[1].x} y={lg.pos[1].y - 8} width={14} height={9} fill={GOOD} rx={2} />
      <text x={lg.pos[1].x + 20} y={lg.pos[1].y} fontSize={11} fill={TXT}>{namePos}</text>
      <rect x={lg.pos[2].x} y={lg.pos[2].y - 8} width={14} height={9} fill={BAD} rx={2} />
      <text x={lg.pos[2].x + 20} y={lg.pos[2].y} fontSize={11} fill={TXT}>{nameNeg}</text>
    </Frame>
  );
}

// ---------------------------------------------------------------- Gestapelte Balken (build_stacked_bar_svg)

/** Gruppierte, gestapelte Balken: Gruppe = x-Achse (Monat), Balken je Gruppe (Jahr), Segmente je Balken (Trainer / Buchungsart) */
type StackedProps = Stacked & { zurFolie?: ZurFolieInfo | false };
export function StackedBarChart(p: StackedProps) {
  if (!p.groups.length || !p.bars.length) return null;
  return <Gemessen max={1100}>{(w) => <Gestapelt {...p} W={w} />}</Gemessen>;
}
function Gestapelt({ groups, bars, stacks, values, mainBar, title, unit, emptyText, zurFolie, W }: StackedProps & { W: number }) {
  const pid = useMemo(() => `h${Math.random().toString(36).slice(2, 8)}`, []);
  const ML = 56, MR = 20, PH = useUnterGrenze(W, 500) ? 200 : 260;
  const ng = groups.length, nb = bars.length;
  const th = titelHoehe(title, W - ML - 40);
  // Summen je Balken und Skala
  const sum = new Map<string, number>();
  for (const v of values) sum.set(`${v.grp}|${v.bar}`, (sum.get(`${v.grp}|${v.bar}`) ?? 0) + v.value);
  const max = Math.max(0, ...sum.values());
  let step = Math.ceil(max / 4);
  if (step < 1) step = 1; else if (step > 10) step = Math.floor((step + 4) / 5) * 5;
  const top = step * 4;
  // Legende Segmente (mit Zeilenumbruch)
  const legend: ReactNode[] = [];
  let lx = ML, ly = 46 + th;
  stacks.forEach((s, i) => {
    const iw = 20 + s.text.length * 6 + 18;
    if (lx + iw > W - MR && lx > ML) { lx = ML; ly += 18; }
    legend.push(<g key={`s${i}`}><rect x={lx} y={ly - 9} width={14} height={10} fill={s.hatch ? `url(#${pid}-${i})` : s.color} rx={2} /><text x={lx + 20} y={ly} fontSize={11} fill={TXT}>{s.text}</text></g>);
    lx += iw;
  });
  if (nb > 1) {
    lx = ML; ly += 20;
    bars.forEach((b, i) => {
      const main = b.key === mainBar;
      legend.push(<g key={`b${i}`}><rect x={lx} y={ly - 9} width={14} height={10} fill={DARK} fillOpacity={main ? 1 : 0.4} rx={2} /><text x={lx + 20} y={ly} fontSize={11} fill={DARK} fontWeight={main ? 'bold' : undefined}>{b.text}</text></g>);
      lx += 20 + b.text.length * 6 + 18;
    });
  }
  const MT = ly + 30, y0 = MT + PH, ylab = y0 + (nb > 1 ? 26 : 18), H = ylab + 16, pw = W - ML - MR;
  // Folie: ein Balken je Gruppe → Reihe je Segment, gestapelt wie hier; sonst Reihe je Balken (Summe), nebeneinander
  const folie = folieInfo(zurFolie, {
    titel: title,
    daten: () => {
      const wert = (gi: number, bar: string | null, stack: string | null) => values
        .filter((v) => v.grp === gi + 1 && (bar === null || v.bar === bar) && (stack === null || v.stack === stack))
        .reduce((s, v) => s + v.value, 0);
      let reihen: FestReihe[];
      if (nb === 1) {
        reihen = stacks.map((s, i) => ({ name: s.text, werte: groups.map((_, gi) => wert(gi, bars[0].key, s.key)), farbe: hex(s.color, REIHEN_FARBEN[i % REIHEN_FARBEN.length]) }));
        if (reihen.length > 8) {
          const rest = stacks.slice(7);
          reihen = [...reihen.slice(0, 7), { name: 'Übrige', werte: groups.map((_, gi) => rest.reduce((s, x) => s + wert(gi, bars[0].key, x.key), 0)), farbe: '#6A6D70' }];
        }
      } else {
        reihen = bars.map((b, i) => ({ name: b.text, werte: groups.map((_, gi) => wert(gi, b.key, null)), farbe: REIHEN_FARBEN[i % REIHEN_FARBEN.length] }));
      }
      return festwerte(unit ? `${title} (${unit})` : title, 'SAEULEN', groups, reihen.filter((r) => r.werte.some((v) => v)), { gestapelt: nb === 1 });
    },
  });
  const fs = nb > 2 ? 8 : 9;
  const gStep = beschriftungsSchritt(ng, pw, Math.max(...groups.map((g) => g.length)));
  const gw = pw / ng, bw = (gw * 8) / 10 / nb, bwi = Math.max(Math.trunc(bw) - 2, 3);
  const balken: ReactNode[] = [];
  groups.forEach((g, gi) => {
    bars.forEach((b, bi) => {
      const main = b.key === mainBar || nb === 1;
      const x = Math.trunc(ML + gw * gi + gw / 10 + bw * bi + 1), cx = x + bwi / 2;
      let cum = 0, yprev = y0;
      stacks.forEach((s, si) => {
        const v = values.find((z) => z.grp === gi + 1 && z.bar === b.key && z.stack === s.key);
        if (!v || v.value <= 0) return;
        cum += v.value;
        let y = y0 - (cum / top) * PH, hgt = yprev - y;
        if (hgt < 1) { hgt = 1; y = yprev - 1; }
        const t = std(v.value);
        balken.push(
          <g key={`${gi}-${bi}-${si}`}>
            <rect x={x} y={y} width={bwi} height={hgt} fill={s.hatch ? `url(#${pid}-${si})` : s.color} fillOpacity={main ? 1 : 0.4} stroke="#fff" strokeWidth={0.5}>
              <title>{`${g} ${b.key} · ${s.key === 'GESAMT' ? 'gesamt' : s.text.replace(/\s*\(.*$/, '')}: ${t} ${unit}`}</title>
            </rect>
            {hgt >= 12 && bwi >= t.length * 5 + 2 && <text x={cx} y={y + hgt / 2 + 3} textAnchor="middle" fontSize={fs} fill={main && !s.hatch ? '#fff' : DARK}>{t}</text>}
          </g>,
        );
        yprev = y;
      });
      if (cum > 0 && bwi >= std(cum).length * 5) balken.push(<text key={`t${gi}-${bi}`} x={cx} y={yprev - 4} textAnchor="middle" fontSize={fs} fontWeight="bold" fill={main ? DARK : TXT}>{std(cum)}</text>);
      if (nb > 1 && bwi >= 14) balken.push(<text key={`k${gi}-${bi}`} x={cx} y={y0 + 12} textAnchor="middle" fontSize={8} fill={TXT}>{b.kurz}</text>);
    });
    if (gi % gStep === 0) balken.push(<text key={`g${gi}`} x={ML + gw * gi + gw / 2} y={ylab} textAnchor="middle" fontSize={10} fill={TXT}>{g}</text>);
  });
  return (
    <Frame w={W} h={H} zurFolie={folie}>
      <defs>
        {stacks.map((s, i) => s.hatch && (
          <pattern key={i} id={`${pid}-${i}`} patternUnits="userSpaceOnUse" width={6} height={6} patternTransform="rotate(45)">
            <rect x={0} y={0} width={6} height={6} fill={s.color} fillOpacity={0.2} />
            <line x1={0} y1={0} x2={0} y2={6} stroke={s.color} strokeWidth={2.5} strokeOpacity={0.7} />
          </pattern>
        ))}
      </defs>
      <Titel text={title} x={ML} breite={W - ML - 40} />
      {legend}
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = y0 - (PH * k) / 4;
        return <g key={k}><line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} /><text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{std(step * k)}</text></g>;
      })}
      {unit && <text x={ML - 8} y={MT - 12} textAnchor="end" fontSize={10} fill={TXT}>{unit}</text>}
      {balken}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      {max === 0 && emptyText && <text x={ML + pw / 2} y={MT + PH / 2} textAnchor="middle" fontSize={13} fill={TXT}>{emptyText}</text>}
    </Frame>
  );
}

// ---------------------------------------------------------------- Finanzen (build_fin_svg)

/** Säulen Einnahmen/Ausgaben je Monat (linke Achse) + Linie Kontostand Monatsende (rechte Achse) */
type FinProps = { title: string; data: (Verlauf & { erwartet?: number })[]; mehrjahr: boolean; zurFolie?: ZurFolieInfo | false };
export function FinChart(p: FinProps) {
  if (!p.data.length) return null;
  return <Gemessen max={1200}>{(w) => <Finanzen {...p} W={w} />}</Gemessen>;
}
function Finanzen({ title, data, mehrjahr, zurFolie, W }: FinProps & { W: number }) {
  const ML = W < 500 ? 46 : 64, MR = W < 500 ? 50 : 72, MB = 44;
  const n = data.length;
  const th = titelHoehe(title, W - ML - 40);
  let bmax = 0, lmin = 0, lmax = 0, first = true;
  for (const p of data) {
    bmax = Math.max(bmax, p.einnahmen, p.ausgaben);
    if (!p.zukunft) {
      const mit = p.bestand + (p.offen ?? 0);
      if (first) { lmin = Math.min(p.bestand, mit); lmax = Math.max(p.bestand, mit); first = false; }
      else { lmin = Math.min(lmin, p.bestand, mit); lmax = Math.max(lmax, p.bestand, mit); }
    }
  }
  for (const p of data) if (p.erwartet !== undefined) { lmin = Math.min(lmin, p.erwartet); lmax = Math.max(lmax, p.erwartet); }
  if (bmax <= 0) bmax = 1;
  lmin = Math.min(lmin, 0);                        // Kontostand-Achse ab 0, damit die Linie nicht überzeichnet wirkt
  if (lmax <= lmin) lmax = lmin + 1;
  const mm = (p: Verlauf) => String(p.monat).padStart(2, '0');
  const ist = data.filter((p) => !p.zukunft);
  // Kontostand inkl. fälliger, nicht bezahlter Rechnungen (#28) – nur, wenn es welche gibt; danach der Ausblick auf die
  // nächsten Monate mit den dann fälligen Rechnungen
  const ausblick = data.flatMap((p, i) => (p.erwartet !== undefined ? [i] : []));
  const mitOffen = ausblick.length > 0 || ist.some((p) => (p.offen ?? 0) !== 0);
  const inkl = (p: (typeof data)[number]) => (p.zukunft ? p.erwartet ?? null : p.bestand + (p.offen ?? 0));
  const lg = legende(['Einnahmen (linke Achse)', 'Ausgaben (linke Achse)', 'Kontostand Monatsende (rechte Achse)', ...(mitOffen ? ['inkl. fälliger Rechnungen'] : [])], ML, W - MR, 38 + th);
  const MT = 44 + th + lg.hoehe, H = 320 + th + lg.hoehe - 12;
  const pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph;
  const lStep = beschriftungsSchritt(n, pw, mehrjahr ? 5 : 2);
  const slot = pw / n, bw = Math.max(Math.trunc(slot * 0.32), 2);
  const x = (i: number) => Math.trunc(ML + slot * i + slot / 2);
  const ly = (v: number) => MT + ((lmax - v) / (lmax - lmin)) * ph;
  const folie = folieInfo(zurFolie, {
    titel: title,
    daten: () => festwerte(title, 'KOMBI', data.map((p) => (mehrjahr || p.jahr !== data[0].jahr ? `${mm(p)}/${String(p.jahr).slice(2)}` : MON[p.monat - 1] ?? mm(p))), [
      { name: 'Einnahmen', typ: 'saeulen', werte: data.map((p) => p.einnahmen), farbe: FOLIEN_FARBE.gruen },
      { name: 'Ausgaben', typ: 'saeulen', werte: data.map((p) => p.ausgaben), farbe: FOLIEN_FARBE.orange },
      { name: 'Kontostand', typ: 'linie', werte: data.map((p) => (p.zukunft ? null : p.bestand)), farbe: FOLIEN_FARBE.blau },
      ...(mitOffen ? [{ name: 'inkl. fälliger Rechnungen', typ: 'linie' as const, werte: data.map(inkl), farbe: FOLIEN_FARBE.blau, gestrichelt: true }] : []),
    ]),
  });
  return (
    <Frame w={W} h={H} zurFolie={folie}>
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = MT + (ph * k) / 4;
        return (
          <g key={k}>
            <line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} />
            <text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{kurz(bmax - (bmax * k) / 4)}</text>
            <text x={W - MR + 8} y={yy + 4} textAnchor="start" fontSize={10} fill={C1}>{kurz(lmax - ((lmax - lmin) * k) / 4)}</text>
          </g>
        );
      })}
      {ausblick.length > 0 && <>
        <rect x={ML + slot * ausblick[0]} y={MT} width={slot * ausblick.length} height={ph} fill={C1} opacity={0.08} />
        <text x={ML + slot * (ausblick.at(-1)! + 1)} y={y0 + 32} textAnchor="end" fontSize={10} fill={TXT}>Ausblick</text>
      </>}
      {data.map((p, i) => (
        <g key={i}>
          {mehrjahr && p.monat === 1 && i > 0 && <>
            <line x1={Math.trunc(ML + slot * i)} y1={MT} x2={Math.trunc(ML + slot * i)} y2={y0} stroke={TXT} strokeDasharray="3,3" />
            <text x={Math.trunc(ML + slot * i) + 4} y={MT + 10} fontSize={10} fill={TXT}>{p.jahr}</text>
          </>}
          {p.einnahmen > 0 && <rect x={x(i) - bw - 1} y={y0 - (p.einnahmen / bmax) * ph} width={bw} height={(p.einnahmen / bmax) * ph} fill={GOOD} rx={2}><title>{`Einnahmen ${mm(p)}/${p.jahr}: ${betrag(p.einnahmen)} EUR`}</title></rect>}
          {p.ausgaben > 0 && <rect x={x(i) + 1} y={y0 - (p.ausgaben / bmax) * ph} width={bw} height={(p.ausgaben / bmax) * ph} fill={C2} rx={2}><title>{`Ausgaben ${mm(p)}/${p.jahr}: ${betrag(p.ausgaben)} EUR`}</title></rect>}
          {i % lStep === 0 && <text x={x(i)} y={y0 + 16} textAnchor="middle" fontSize={10} fill={TXT}>{mehrjahr || p.jahr !== data[0].jahr ? `${mm(p)}/${String(p.jahr).slice(2)}` : mm(p)}</text>}
        </g>
      ))}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      {ist.length > 0 && <>
        <polyline points={data.map((p, i) => (p.zukunft ? null : `${x(i)},${ly(p.bestand)}`)).filter(Boolean).join(' ')} fill="none" stroke={C1} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {data.map((p, i) => !p.zukunft && <circle key={i} cx={x(i)} cy={ly(p.bestand)} r={3} fill="#fff" stroke={C1} strokeWidth={2}><title>{`Kontostand Ende ${mm(p)}/${p.jahr}: ${betrag(p.bestand)} EUR`}</title></circle>)}
      </>}
      {mitOffen && <>
        <polyline points={data.map((p, i) => { const v = inkl(p); return v === null ? null : `${x(i)},${ly(v)}`; }).filter(Boolean).join(' ')} fill="none" stroke={C1}
                  strokeWidth={2} strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" opacity={0.75} />
        {data.map((p, i) => !p.zukunft && (
          <circle key={`o${i}`} cx={x(i)} cy={ly(p.bestand + (p.offen ?? 0))} r={2.5} fill={C1} opacity={0.75}>
            <title>{`Kontostand inkl. fälliger Rechnungen Ende ${mm(p)}/${p.jahr}: ${betrag(p.bestand + (p.offen ?? 0))} EUR (fällig ${betrag(p.offen ?? 0)} EUR)`}</title>
          </circle>
        ))}
        {ausblick.map((i) => (
          <circle key={`a${i}`} cx={x(i)} cy={ly(data[i].erwartet!)} r={3} fill="#fff" stroke={C1} strokeWidth={1.5} opacity={0.75}>
            <title>{`Ausblick Ende ${mm(data[i])}/${data[i].jahr}: ${betrag(data[i].erwartet!)} EUR (heutiger Kontostand, bis dahin fällige Rechnungen und offene eigene Rechnungen)`}</title>
          </circle>
        ))}
      </>}
      <Titel text={title} x={ML} breite={W - ML - 40} />
      <rect x={lg.pos[0].x} y={lg.pos[0].y - 8} width={14} height={9} fill={GOOD} rx={2} />
      <text x={lg.pos[0].x + 20} y={lg.pos[0].y} fontSize={11} fill={TXT}>Einnahmen (linke Achse)</text>
      <rect x={lg.pos[1].x} y={lg.pos[1].y - 8} width={14} height={9} fill={C2} rx={2} />
      <text x={lg.pos[1].x + 20} y={lg.pos[1].y} fontSize={11} fill={TXT}>Ausgaben (linke Achse)</text>
      <line x1={lg.pos[2].x} y1={lg.pos[2].y - 3} x2={lg.pos[2].x + 20} y2={lg.pos[2].y - 3} stroke={C1} strokeWidth={2.5} />
      <circle cx={lg.pos[2].x + 10} cy={lg.pos[2].y - 3} r={3} fill="#fff" stroke={C1} strokeWidth={2} />
      <text x={lg.pos[2].x + 26} y={lg.pos[2].y} fontSize={11} fill={TXT}>Kontostand Monatsende (rechte Achse)</text>
      {mitOffen && <>
        <line x1={lg.pos[3].x} y1={lg.pos[3].y - 3} x2={lg.pos[3].x + 20} y2={lg.pos[3].y - 3} stroke={C1} strokeWidth={2} strokeDasharray="6 4" />
        <text x={lg.pos[3].x + 26} y={lg.pos[3].y} fontSize={11} fill={TXT}>inkl. fälliger Rechnungen</text>
      </>}
    </Frame>
  );
}
