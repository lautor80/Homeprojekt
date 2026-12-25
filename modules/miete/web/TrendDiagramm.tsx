import { useState } from 'react';
import { SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { useBreite } from '@core/components/useBreite';
import { DIAGRAMM_RAHMEN, FARBE, GRID, GUT, TEXT, achse, monatsNamen, zeichenBreite } from '@core/components/diagramm';

/**
 * Trend eines Jahres (20.12.2026, Torsten) – gemeinsam für Versorgungsverträge (Verbrauch je Zähler) und Balkonkraftwerk (Ertrag):
 * Ist, Prognose für den Rest des Jahres (Saisonprofil aus eigenen Jahren + Standardprofil + aktuelle Entwicklung, Server
 * `trend.ts`), Vorjahr, Plan und Spanne. Ansicht je Monat (Säulen) oder aufgelaufen (Linien).
 */
export interface TrendMonat { monat: number; ist: number | null; prognose: number | null; vorjahr: number | null; plan: number | null }
export interface Trend {
  jahr: number; bis: string | null; ist: number; anteil: number; entwicklung: number | null; vorjahr: number | null; prognose: number | null;
  spanne: [number, number] | null; plan: number | null; erfahrungsjahre: number[]; standard: string; profil: number[]; monate: TrendMonat[];
  /** selbst genutzter Solarstrom je Monat (Balkonkraftwerk im Haus), null = keine Daten für den Monat */
  pv?: (number | null)[] | null;
}

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const STANDARD_TEXT: Record<string, string> = {
  heizung: 'Gradtagszahlen (Heizung)', waermepumpe: 'Gradtagszahlen mit Warmwasser (Wärmepumpe)', strom: 'BDEW-Standardlastprofil Haushalt',
  pv: 'typischer PV-Jahresgang in Deutschland', gleich: 'gleichmäßig über das Jahr',
};
const zahl = (v: number) => Math.round(v).toLocaleString('de-DE');
const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Kurztext zur Prognose, z. B. für Kacheln */
export const trendText = (t: Trend, einheit: string) => (t.prognose === null ? null
  : `≈ ${zahl(t.prognose)} ${einheit}${t.spanne ? ` (${zahl(t.spanne[0])} – ${zahl(t.spanne[1])})` : ''}`);

export function TrendDiagramm({ trend: t, einheit, farbe = FARBE(5), was = 'Verbrauch', einfach = false }: { trend: Trend; einheit: string; farbe?: string; was?: string; /** ohne die Erklärung des Saisonprofils (Seite für Mieter) */ einfach?: boolean }) {
  const [ref, breite] = useBreite();
  const [modus, setModus] = useState<'monat' | 'summe'>('monat');
  const fertig = t.bis === `${t.jahr}-12-31`;
  if (t.prognose === null && !t.monate.some((m) => m.ist)) return null;
  const w = zeichenBreite(breite, 1400, 260);
  const links = 48, rechts = w - 8, oben = 10, hoehe = 150, unten = oben + hoehe;
  const feld = (rechts - links) / 12;
  const pv = t.pv ?? null;
  const VJ = 'var(--sapNeutralColor, #a9b4be)', PLAN = 'var(--sapCriticalColor, #e76500)';

  // aufgelaufene Werte: Ist bis zum letzten Wert, danach Prognose; Spanne am Jahresende
  const kum = (f: (m: TrendMonat) => number | null) => { let s = 0; return t.monate.map((m) => { const v = f(m); if (v === null) return null; s += v; return s; }); };
  const istKum = kum((m) => m.ist);
  const progKum = (() => { let s = 0; return t.monate.map((m) => { if (m.ist === null && m.prognose === null) return null; s += (m.ist ?? 0) + (m.prognose ?? 0); return m.prognose !== null ? s : null; }); })();
  const vjKum = kum((m) => m.vorjahr), planKum = kum((m) => m.plan);
  const letzterIst = istKum.reduce<number>((a, v, i) => (v !== null ? i : a), -1);

  const max = modus === 'monat'
    ? Math.max(1, ...t.monate.map((m, i) => Math.max((m.ist ?? 0) + (m.prognose ?? 0) + (pv?.[i] ?? 0), m.vorjahr ?? 0, m.plan ?? 0)))
    : Math.max(1, t.prognose ?? 0, t.spanne?.[1] ?? 0, t.vorjahr ?? 0, t.plan ?? 0, t.ist);
  const a = achse(0, max);
  const y = (v: number) => unten - (v / a.hi) * hoehe;
  const mitte = (i: number) => links + i * feld + feld / 2;
  const linie = (werte: (number | null)[], stroke: string, extra: Record<string, string | number> = {}) => {
    const p = werte.map((v, i) => (v === null ? null : `${mitte(i)},${y(v)}`)).filter(Boolean);
    return p.length > 1 ? <polyline fill="none" points={p.join(' ')} stroke={stroke} strokeWidth={2} {...extra} /> : null;
  };
  const sb = Math.min(34, feld * 0.6);
  const id = `trend-${t.jahr}-${Math.round(t.ist)}`;

  return (
    <div style={{ marginTop: '1rem' }}>
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.4rem' }}>
        <h4 style={{ margin: 0 }}>Trend {t.jahr} ({einheit})</h4>
        <SegmentedButton onSelectionChange={(e) => setModus((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'monat' | 'summe')}>
          <SegmentedButtonItem data-m="monat" selected={modus === 'monat'}>je Monat</SegmentedButtonItem>
          <SegmentedButtonItem data-m="summe" selected={modus === 'summe'}>aufgelaufen</SegmentedButtonItem>
        </SegmentedButton>
        <span className="portal-muted" style={{ fontSize: '0.85rem' }}>
          {t.bis ? `bisher ${zahl(t.ist)} ${einheit} (bis ${dat(t.bis)})` : 'noch keine Werte im Jahr'}
          {!fertig && t.prognose !== null && <> · <b style={{ color: 'var(--sapTextColor)' }}>Prognose {trendText(t, einheit)}</b></>}
          {t.vorjahr !== null && ` · Vorjahr ${zahl(t.vorjahr)} ${einheit}`}
          {t.plan !== null && ` · Plan ${zahl(t.plan)} ${einheit}`}
        </span>
      </div>
      <div ref={ref} style={DIAGRAMM_RAHMEN}>
        <svg width={w} height={unten + 24} role="img" aria-label={`Trend ${t.jahr}`} style={{ display: 'block', fontSize: 11 }}>
          <defs>
            <pattern id={`${id}-p`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={3} height={6} fill={farbe} opacity={0.45} /></pattern>
            <pattern id={`${id}-g`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={3} height={6} fill={GUT} opacity={0.45} /></pattern>
          </defs>
          {a.linien.map((v) => <g key={v}>
            <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
            <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{v.toLocaleString('de-DE')}</text>
          </g>)}
          {monatsNamen(feld).map((m, i) => <text key={MON[i]} x={mitte(i)} y={unten + 16} textAnchor="middle" fill={TEXT}>{m}</text>)}
          {modus === 'monat' ? <>
            {t.monate.map((m, i) => {
              const ist = m.ist ?? 0, prog = m.prognose ?? 0, sonne = pv?.[i] ?? 0, x = mitte(i) - sb / 2;
              return <g key={m.monat}>
                <title>{`${MON[i]} ${t.jahr}: ${m.ist !== null ? `${zahl(ist)} ${einheit}` : ''}${prog ? `${m.ist !== null ? ' + ' : ''}Prognose ${zahl(prog)} ${einheit}` : ''}${sonne ? ` · Balkonkraftwerk ${zahl(sonne)} kWh` : ''}${m.vorjahr !== null ? ` · Vorjahr ${zahl(m.vorjahr)}` : ''}`}</title>
                {ist > 0 && <rect x={x} y={y(ist)} width={sb} height={unten - y(ist)} fill={farbe} rx={2} />}
                {prog > 0 && <rect x={x} y={y(ist + prog)} width={sb} height={y(ist) - y(ist + prog)} fill={`url(#${id}-p)`} stroke={farbe} strokeDasharray="3 2" />}
                {sonne > 0 && <rect x={x} y={y(ist + prog + sonne)} width={sb} height={y(ist + prog) - y(ist + prog + sonne)} fill={GUT} opacity={0.85} rx={2} />}
              </g>;
            })}
            {linie(t.monate.map((m) => m.vorjahr), VJ)}
            {linie(t.monate.map((m) => m.plan), PLAN, { strokeDasharray: '2 3' })}
          </> : <>
            {t.spanne && letzterIst >= 0 && letzterIst < 11 && <polygon fill={farbe} opacity={0.15}
              points={`${mitte(letzterIst)},${y(istKum[letzterIst] ?? 0)} ${mitte(11)},${y(t.spanne[1])} ${mitte(11)},${y(t.spanne[0])}`} />}
            {linie(vjKum, VJ)}
            {linie(planKum, PLAN)}
            {linie(istKum, farbe, { strokeWidth: 3 })}
            {linie(progKum.map((v, i) => (i === letzterIst ? istKum[i] : i < letzterIst ? null : v)), farbe, { strokeWidth: 3, strokeDasharray: '6 4' })}
          </>}
        </svg>
      </div>
      <div className="portal-muted" style={{ fontSize: '0.8rem', display: 'flex', gap: '0.9rem', flexWrap: 'wrap' }}>
        <span><Punkt farbe={farbe} /> {was} {t.jahr}</span>
        {!fertig && t.prognose !== null && <span><Punkt farbe={farbe} hell /> Prognose{modus === 'summe' && t.spanne ? ' mit Spanne' : ''}</span>}
        {pv && modus === 'monat' && <span><Punkt farbe={GUT} /> vom Balkonkraftwerk selbst genutzt</span>}
        {t.vorjahr !== null && <span><Punkt farbe={VJ} /> {t.jahr - 1}</span>}
        {t.plan !== null && <span><Punkt farbe={PLAN} /> Plan nach Saison verteilt</span>}
      </div>
      {!einfach && <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>
        Saisonprofil: {t.erfahrungsjahre.length
          ? `eigene Jahre ${t.erfahrungsjahre.length > 2 ? `${t.erfahrungsjahre[0]}–${t.erfahrungsjahre.at(-1)}` : t.erfahrungsjahre.join(', ')}, ergänzt um ${STANDARD_TEXT[t.standard] ?? t.standard}`
          : `noch kein vollständiges eigenes Jahr – ${STANDARD_TEXT[t.standard] ?? t.standard}`}.
        {!fertig && t.entwicklung !== null && t.vorjahr !== null && ` Bis ${dat(t.bis!)} sind üblicherweise ${Math.round(t.anteil * 100)} % des Jahres erreicht; die Prognose gewichtet das laufende Jahr entsprechend, den Rest das Vorjahr.`}
        {pv && ' Der Zähler misst den Netzbezug – der Ertrag des Balkonkraftwerks ist darin schon abgezogen, deshalb zählen als Erfahrung nur Jahre seit dem Einbau.'}
      </div>}
    </div>
  );
}

const Punkt = ({ farbe, hell }: { farbe: string; hell?: boolean }) => (
  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: farbe, opacity: hell ? 0.45 : 1, verticalAlign: 'middle' }} />
);
