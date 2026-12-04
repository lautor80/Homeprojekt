/**
 * Diagramm in der Voransicht einer Folie – Linie bzw. Säulen im Stil der Vereinsübersicht (dashboard/Chart.tsx:
 * LineChart, BarChart: gleiche Farben, Raster, Skala und Legende), aber mit beliebig vielen Reihen, Farbe und Strichart
 * je Reihe aus der Voransicht des Servers (`serien[].farbe`, `gestrichelt`). Die Größe (viewBox) entspricht dem Bereich
 * auf der Folie, damit Schrift und Linien wie auf der Folie wirken.
 *
 * Kombi (art KOMBI oder Reihen mit gemischtem `typ`): wie ComboChart/FinChart der Übersicht – Säulenreihen gruppiert an
 * der linken Achse (negative Werte nach unten, Nulllinie), Linienreihen an der rechten Achse.
 */
import type { ReactNode } from 'react';
import { kurz, std } from '../dashboard/typen';
import type { ReihenTyp, VorschauDiagramm, VorschauSerie } from './folien';

const GRID = 'var(--sapList_BorderColor, #e5e5e5)';
const TXT = 'var(--sapContent_LabelColor, #6a6d70)';
const DARK = 'var(--sapTextColor, #32363a)';
const BG = 'var(--sapGroup_ContentBackground, #fff)';
const FONT = 'var(--sapFontFamily, "72", Arial, sans-serif)';
/** Farben der Vorlage auf die Theme-Farben der Übersicht abbilden (Hell/Dunkel); andere Farben bleiben */
const THEME: Record<string, string> = {
  '#0070f2': 'var(--sapChart_OrderedColor_1, #0070f2)',
  '#e76500': 'var(--sapChart_OrderedColor_2, #e76500)',
  '#188918': 'var(--sapChart_Good, #188918)',
  '#bb0000': 'var(--sapChart_Bad, #bb0000)',
};
const farbe = (f: string) => THEME[(f || '').toLowerCase()] ?? (f || THEME['#0070f2']);

function nice(raw: number): number {
  if (raw <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const f of [1, 2, 2.5, 3, 4, 5, 6, 8]) if (raw <= f * mag) return f * mag;
  return 10 * mag;
}

const Frame = ({ w, h, children }: { w: number; h: number; children: ReactNode }) => (
  <svg viewBox={`0 0 ${w} ${h}`} className="portal-chart portal-vs__folie-chart" fontFamily={FONT} role="img" preserveAspectRatio="xMidYMid meet">
    <rect x={0.5} y={0.5} width={w - 1} height={h - 1} fill={BG} stroke={GRID} rx={8} />
    {children}
  </svg>
);

/** Typ einer Reihe: eigener Typ, sonst nach Art des Diagramms (KOMBI ohne Typ: Säulen, wie im Server) */
const typVon = (s: VorschauSerie, art: VorschauDiagramm['art']): ReihenTyp => s.typ ?? (art === 'LINIE' ? 'linie' : 'saeulen');

/** Achse mit runden Schritten über [lo, hi] (enthält 0 nicht zwingend) */
function skala(lo: number, hi: number, ganz: boolean): { lo: number; hi: number; schritte: number } {
  if (hi <= lo) hi = lo + 1;
  const schritt = ganz && hi - lo <= 4 ? 1 : nice(((hi - lo) * 1.1) / 4);
  const a = Math.floor(lo / schritt) * schritt, b = Math.max(Math.ceil(hi / schritt) * schritt, a + schritt);
  return { lo: a, hi: b, schritte: Math.round((b - a) / schritt) };
}

export function FolienDiagramm({ d, breite, hoehe }: { d: VorschauDiagramm; breite: number; hoehe: number }) {
  const W = Math.max(320, Math.round(breite)), H = Math.max(160, Math.round(hoehe));
  const n = d.kategorien.length;
  const serien = d.serien.filter((s) => s.werte.length);
  if (!n || !serien.length) {
    return <Frame w={W} h={H}><text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill={TXT}>{d.titel}: keine Daten</text></Frame>;
  }
  // gemischte Reihen (Säulen + Linien) → Kombi; nur eine Sorte → wie bisher Linie bzw. Säulen
  const typen = new Set(serien.map((s) => typVon(s, d.art)));
  if (typen.size > 1) return <KombiDiagramm d={d} serien={serien} W={W} H={H} />;
  const saeulen = typen.has('saeulen');
  const alle = serien.flatMap((s) => s.werte);
  const ganz = alle.every((v) => Number.isInteger(v));
  let min = Math.min(0, ...alle), max = Math.max(0, ...alle);
  if (max <= min) max = min + 1;
  max = ganz && max - min <= 4 ? min + 4 : min + 4 * nice(((max - min) * 11) / 10 / 4);
  const fmt = (v: number) => (ganz ? (Number.isInteger(v) ? kurz(v) : '') : kurz(v));
  const wert = (v: number) => (ganz ? v.toLocaleString('de-DE') : std(v));

  // Legende (mit Umbruch), darunter die Zeichenfläche
  const legende: ReactNode[] = [];
  const ML = 56, MR = 20, MB = 32;
  let lx = ML, ly = 40;
  serien.forEach((s, i) => {
    const iw = 26 + s.name.length * 6.2 + 18;
    if (lx + iw > W - MR && lx > ML) { lx = ML; ly += 16; }
    const c = farbe(s.farbe);
    legende.push(saeulen
      ? <g key={i}><rect x={lx} y={ly - 9} width={12} height={10} fill={c} rx={2} /><text x={lx + 18} y={ly} fontSize={11} fill={TXT}>{s.name}</text></g>
      : <g key={i}><line x1={lx} y1={ly - 4} x2={lx + 18} y2={ly - 4} stroke={c} strokeWidth={3} strokeDasharray={s.gestrichelt ? '6 3' : undefined} /><text x={lx + 24} y={ly} fontSize={11} fill={TXT}>{s.name}</text></g>);
    lx += iw;
  });
  const MT = ly + 16, y0 = H - MB, ph = Math.max(40, y0 - MT), pw = W - ML - MR;
  const y = (v: number) => y0 - ((v - min) / (max - min)) * ph;
  const step = Math.max(1, Math.ceil(n / Math.max(4, Math.floor(pw / 60))));

  let inhalt: ReactNode;
  if (saeulen) {
    const slot = pw / n, gruppe = slot * 0.8, bw = gruppe / serien.length, luecke = n * serien.length > 120 ? 0 : Math.min(4, bw * 0.15);
    const mitWerten = n * serien.length <= 31;
    inhalt = d.kategorien.map((k, i) => (
      <g key={i}>
        {serien.map((s, si) => {
          const v = s.werte[i] ?? 0, x = ML + slot * i + (slot - gruppe) / 2 + bw * si + luecke / 2, w = Math.max(0.6, bw - luecke);
          const yv = y(Math.max(v, 0)), h = Math.abs(y(v) - y(0));
          return (
            <g key={si}>
              {v !== 0 && <rect x={x} y={v >= 0 ? yv : y(0)} width={w} height={Math.max(h, 1)} fill={farbe(s.farbe)} opacity={s.gestrichelt ? 0.55 : 1} rx={n > 60 ? 0 : 2}><title>{`${s.name} ${k}: ${wert(v)}`}</title></rect>}
              {mitWerten && v !== 0 && <text x={x + w / 2} y={(v >= 0 ? yv : y(v)) - 4} textAnchor="middle" fontSize={10} fontWeight="bold" fill={DARK}>{kurz(v)}</text>}
            </g>
          );
        })}
        {(i % step === 0 || i === n - 1) && <text x={ML + slot * i + slot / 2} y={y0 + 18} textAnchor="middle" fontSize={10} fill={TXT}>{k}</text>}
      </g>
    ));
  } else {
    const x = (i: number) => (n > 1 ? ML + (pw * i) / (n - 1) : ML + pw / 2);
    const mitWerten = serien.length === 1 && n <= 13;
    inhalt = (
      <>
        {d.kategorien.map((k, i) => ((i % step === 0 && (n - 1 - i >= step / 2 || i === n - 1)) || i === n - 1
          ? <text key={i} x={x(i)} y={y0 + 18} textAnchor={step > 1 && i === n - 1 ? 'end' : 'middle'} fontSize={10} fill={TXT}>{k}</text> : null))}
        {serien.map((s, si) => {
          const c = farbe(s.farbe);
          return (
            <g key={si}>
              <polyline points={s.werte.slice(0, n).map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={c} strokeWidth={2}
                        strokeDasharray={s.gestrichelt ? '6 3' : undefined} strokeLinejoin="round" strokeLinecap="round" />
              {n <= 40 && s.werte.slice(0, n).map((v, i) => {
                const anchor = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
                const tx = anchor === 'start' ? x(i) + 4 : anchor === 'end' ? x(i) - 4 : x(i);
                return (
                  <g key={i}>
                    <circle cx={x(i)} cy={y(v)} r={3} fill={c}><title>{`${s.name} ${d.kategorien[i]}: ${wert(v)}`}</title></circle>
                    {mitWerten && <text x={tx} y={y(v) - 9} textAnchor={anchor} fontSize={10} fontWeight="bold" fill={DARK}>{kurz(v)}</text>}
                  </g>
                );
              })}
            </g>
          );
        })}
      </>
    );
  }

  return (
    <Frame w={W} h={H}>
      {[0, 1, 2, 3, 4].map((k) => {
        const yy = y0 - (ph * k) / 4;
        return <g key={k}><line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} /><text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{fmt(min + ((max - min) * k) / 4)}</text></g>;
      })}
      {inhalt}
      <line x1={ML} y1={y(0)} x2={W - MR} y2={y(0)} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      <text x={ML} y={20} fontSize={13} fontWeight="bold" fill={DARK}>{d.titel}</text>
      {legende}
    </Frame>
  );
}

// ---------------------------------------------------------------- Kombi (Säulen links, Linien rechts)

function KombiDiagramm({ d, serien, W, H }: { d: VorschauDiagramm; serien: VorschauSerie[]; W: number; H: number }) {
  const n = d.kategorien.length;
  const saeulen = serien.filter((s) => typVon(s, d.art) === 'saeulen');
  const linien = serien.filter((s) => typVon(s, d.art) === 'linie');
  const bWerte = saeulen.flatMap((s) => s.werte.slice(0, n));
  const lWerte = linien.flatMap((s) => s.werte.slice(0, n));
  const bGanz = bWerte.every((v) => Number.isInteger(v)), lGanz = lWerte.every((v) => Number.isInteger(v));
  // linke Achse: Säulen inkl. 0 (negative Werte nach unten)
  const L = skala(Math.min(0, ...bWerte), Math.max(0, ...bWerte), bGanz);
  const K = L.schritte;
  // rechte Achse: Linien mit etwas Luft (wie ComboChart); nicht unter 0, wenn alle Werte ≥ 0
  let rlo = Math.min(...lWerte), rhi = Math.max(...lWerte);
  const span = rhi - rlo || Math.abs(rhi) || 1;
  rlo -= span / 8; rhi += span / 8;
  if (Math.min(...lWerte) >= 0 && rlo < 0) rlo = 0;
  if (rhi <= rlo) rhi = rlo + 1;
  const wert = (v: number, ganz: boolean) => (ganz ? v.toLocaleString('de-DE') : std(v));

  // Legende (mit Umbruch): Säulen als Kästchen, Linien als Strich „(rechte Achse)“
  const legende: ReactNode[] = [];
  const ML = 56, MR = 56, MB = 32;
  let lx = ML, ly = 40;
  serien.forEach((s, i) => {
    const linie = typVon(s, d.art) === 'linie';
    const text = linie ? `${s.name} (rechte Achse)` : s.name;
    const iw = 26 + text.length * 6.2 + 18;
    if (lx + iw > W - MR && lx > ML) { lx = ML; ly += 16; }
    const c = farbe(s.farbe);
    legende.push(linie
      ? <g key={i}><line x1={lx} y1={ly - 4} x2={lx + 18} y2={ly - 4} stroke={c} strokeWidth={3} strokeDasharray={s.gestrichelt ? '6 3' : undefined} /><text x={lx + 24} y={ly} fontSize={11} fill={TXT}>{text}</text></g>
      : <g key={i}><rect x={lx} y={ly - 9} width={12} height={10} fill={c} opacity={s.gestrichelt ? 0.55 : 1} rx={2} /><text x={lx + 18} y={ly} fontSize={11} fill={TXT}>{text}</text></g>);
    lx += iw;
  });
  const MT = ly + 16, y0 = H - MB, ph = Math.max(40, y0 - MT), pw = W - ML - MR;
  const by = (v: number) => y0 - ((v - L.lo) / (L.hi - L.lo)) * ph;
  const ry = (v: number) => y0 - ((v - rlo) / (rhi - rlo)) * ph;
  const slot = pw / n;
  const xm = (i: number) => ML + slot * i + slot / 2;
  const step = Math.max(1, Math.ceil(n / Math.max(4, Math.floor(pw / 60))));
  const gruppe = slot * (linien.length ? 0.7 : 0.8), bw = gruppe / Math.max(1, saeulen.length);
  const luecke = n * saeulen.length > 120 ? 0 : Math.min(4, bw * 0.15);
  const mitWerten = n * saeulen.length <= 24;
  const rFarbe = farbe(linien[0]?.farbe ?? '');

  return (
    <Frame w={W} h={H}>
      {Array.from({ length: K + 1 }, (_, k) => {
        const yy = y0 - (ph * k) / K;
        return (
          <g key={k}>
            <line x1={ML} y1={yy} x2={W - MR} y2={yy} stroke={GRID} />
            <text x={ML - 8} y={yy + 4} textAnchor="end" fontSize={10} fill={TXT}>{kurz(L.lo + ((L.hi - L.lo) * k) / K)}</text>
            <text x={W - MR + 8} y={yy + 4} textAnchor="start" fontSize={10} fill={rFarbe}>{kurz(rlo + ((rhi - rlo) * k) / K)}</text>
          </g>
        );
      })}
      {d.kategorien.map((k, i) => (
        <g key={i}>
          {saeulen.map((s, si) => {
            const v = s.werte[i] ?? 0, x = ML + slot * i + (slot - gruppe) / 2 + bw * si + luecke / 2, w = Math.max(0.6, bw - luecke);
            const h = Math.abs(by(v) - by(0));
            return v === 0 ? null : (
              <g key={si}>
                <rect x={x} y={v >= 0 ? by(v) : by(0)} width={w} height={Math.max(h, 1)} fill={farbe(s.farbe)} opacity={s.gestrichelt ? 0.55 : 1} rx={n > 60 ? 0 : 2}>
                  <title>{`${s.name} ${k}: ${wert(v, bGanz)}`}</title>
                </rect>
                {mitWerten && <text x={x + w / 2} y={v >= 0 ? by(v) - 4 : by(v) + 11} textAnchor="middle" fontSize={9} fill={farbe(s.farbe)}>{kurz(v)}</text>}
              </g>
            );
          })}
          {(i % step === 0 || i === n - 1) && <text x={xm(i)} y={y0 + 18} textAnchor="middle" fontSize={10} fill={TXT}>{k}</text>}
        </g>
      ))}
      <line x1={ML} y1={y0} x2={W - MR} y2={y0} stroke={TXT} />
      <line x1={ML} y1={MT} x2={ML} y2={y0} stroke={TXT} />
      {L.lo < 0 && <line x1={ML} y1={by(0)} x2={W - MR} y2={by(0)} stroke={TXT} />}
      {linien.map((s, si) => {
        const c = farbe(s.farbe), werte = s.werte.slice(0, n);
        return (
          <g key={si}>
            <polyline points={werte.map((v, i) => `${xm(i)},${ry(v)}`).join(' ')} fill="none" stroke={c} strokeWidth={2.5}
                      strokeDasharray={s.gestrichelt ? '6 4' : undefined} strokeLinejoin="round" strokeLinecap="round" opacity={s.gestrichelt ? 0.8 : 1} />
            {n <= 40 && werte.map((v, i) => (
              <circle key={i} cx={xm(i)} cy={ry(v)} r={s.gestrichelt ? 2.5 : 3} fill={s.gestrichelt ? c : BG} stroke={c} strokeWidth={2}>
                <title>{`${s.name} ${d.kategorien[i]}: ${wert(v, lGanz)}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
      <text x={ML} y={20} fontSize={13} fontWeight="bold" fill={DARK}>{d.titel}</text>
      {legende}
    </Frame>
  );
}
