import { useState } from 'react';
import { CheckBox, ObjectStatus, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { planStand } from './planStand';
import { useBreite } from '../useBreite';
import { DIAGRAMM_RAHMEN, FARBE, GRID, GUT, TEXT, achse, monatsNamen, zeichenBreite } from '../diagramm';

/**
 * Trend eines Jahres (20.12.2026, Torsten) – gemeinsam für Versorgungsverträge (Verbrauch je Zähler) und Balkonkraftwerk (Ertrag):
 * Balken = Werte aus Ablesungen bzw. Tageswerten, dagegen die errechnete Kurve (Erwartung ohne das laufende Jahr: Vorjahr bzw.
 * Plan nach Saisonprofil, Server `trend.ts`), dazu Vorjahr und Plan. Zuschaltbar: Linie „aktualisierte Schätzung“ (Prognose
 * aus der aktuellen Entwicklung nach demselben Profil) mit Spanne (25.12.2026, Torsten). Ansicht je Monat oder aufgelaufen.
 * Der Rest des laufenden Monats und die kommenden Monate stehen als schraffierte Balken „hochgerechnet“ (02.01.2027, Torsten).
 */
export interface TrendMonat { monat: number; ist: number | null; prognose: number | null; vorjahr: number | null; plan: number | null; erwartet: number | null; aktualisiert: number | null }
export interface Trend {
  jahr: number; bis: string | null; ist: number; anteil: number; entwicklung: number | null; vorjahr: number | null; prognose: number | null;
  spanne: [number, number] | null; plan: number | null; erwartet: number | null; erwartetAus: 'vorjahr' | 'plan' | 'teilvorjahr' | null; erwartetBis: number | null; erfahrungsjahre: number[]; standard: string; profil: number[]; monate: TrendMonat[];
  /** selbst genutzter Solarstrom je Monat (Balkonkraftwerk im Haus), null = keine Daten für den Monat */
  pv?: (number | null)[] | null;
  /** Teil der Monatswerte, der seit der letzten Ablesung mit dem Shelly fortgeschrieben ist */
  shelly?: number[] | null;
}

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const STANDARD_TEXT: Record<string, string> = {
  heizung: 'Gradtagszahlen (Heizung)', waermepumpe: 'Gradtagszahlen mit Warmwasser (Wärmepumpe)', strom: 'BDEW-Standardlastprofil Haushalt',
  pv: 'typischer PV-Jahresgang in Deutschland', gleich: 'gleichmäßig über das Jahr',
};
const zahl = (v: number) => Math.round(v).toLocaleString('de-DE');
const prozent = (ist: number, soll: number) => { const p = Math.round((ist / soll - 1) * 100); return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)} %`; };
const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Kurztext zur Prognose, z. B. für Kacheln */
export const trendText = (t: Trend, einheit: string) => (t.prognose === null ? null
  : `≈ ${zahl(t.prognose)} ${einheit}${t.spanne ? ` (${zahl(t.spanne[0])} – ${zahl(t.spanne[1])})` : ''}`);

/** Gibt es etwas zu zeichnen? */
export const trendZeigen = (t: Trend) => t.prognose !== null || t.erwartet !== null || t.monate.some((m) => m.ist);

export function TrendDiagramm({ trend: t, einheit, farbe = FARBE(5), was = 'Verbrauch', einfach = false, mitSchaetzung: vorgabe = false, ampel = false, planName = 'Plan des Vertrags' }: { /** woher der Plan kommt */ planName?: string; trend: Trend; einheit: string; farbe?: string; was?: string; /** Seite für Mieter: Balken und Vorjahr, ohne errechnete Kurve, zuschaltbare Schätzung und Erklärung des Saisonprofils */ einfach?: boolean; /** Linie „aktualisierte Schätzung“ gleich eingeschaltet (App „Zähler“) */ mitSchaetzung?: boolean; /** Ampel, ob der Plan (sonst die errechnete Kurve) getroffen wird */ ampel?: boolean }) {
  const [ref, breite] = useBreite();
  const [modus, setModus] = useState<'monat' | 'summe'>('monat');
  const [schaetzung, setSchaetzung] = useState(vorgabe);
  const fertig = t.bis === `${t.jahr}-12-31`;
  if (einfach ? t.prognose === null && !t.monate.some((m) => m.ist) : !trendZeigen(t)) return null;
  const w = zeichenBreite(breite, 1400, 260);
  const links = 48, rechts = w - 8, oben = 10, hoehe = 150, unten = oben + hoehe;
  const feld = (rechts - links) / 12;
  const pv = t.pv ?? null;
  const plan = ampel ? planStand(t) : null;
  // letzter Wert am Monatsende: Der Monat ist vollständig und lässt sich mit der Kurve vergleichen
  const monatVoll = !!t.bis && new Date(Date.parse(t.bis) + 86_400_000).getUTCDate() === 1;
  const VJ = 'var(--sapNeutralColor, #a9b4be)', PLAN = 'var(--sapCriticalColor, #e76500)', KURVE = FARBE(1), NEU = FARBE(6);
  const mitSchaetzung = schaetzung && !fertig && t.prognose !== null;

  // aufgelaufene Werte: Ist bis zum letzten Wert, danach Prognose; Spanne am Jahresende
  const kum = (f: (m: TrendMonat) => number | null) => { let s = 0; return t.monate.map((m) => { const v = f(m); if (v === null) return null; s += v; return s; }); };
  const istKum = kum((m) => m.ist);
  const shellyKum = (() => { let s = 0; return t.monate.map((_, i) => (s += t.shelly?.[i] ?? 0)); })();
  // Hochrechnung je Monat: Rest des laufenden und die kommenden Monate; aufgelaufen auf den Stand der letzten Ablesung gesetzt
  const offen = fertig ? t.monate.map(() => 0) : t.monate.map((m) => m.prognose ?? 0);
  const offenKum = (() => { let s = t.ist; return offen.map((x) => (x > 0 ? (s += x) : 0)); })();
  const mitOffen = offen.some((x) => x > 0);
  const kurve = einfach ? t.monate.map(() => null) : modus === 'monat' ? t.monate.map((m) => m.erwartet) : kum((m) => m.erwartet);
  const vjKum = kum((m) => m.vorjahr), planKum = kum((m) => m.plan);
  const letzterIst = istKum.reduce<number>((a, v, i) => (v !== null ? i : a), -1);
  // aktualisierte Schätzung: Jahresprognose nach demselben Saisonprofil wie die errechnete Kurve, über das ganze Jahr
  const neu = modus === 'monat' ? t.monate.map((m) => m.aktualisiert) : kum((m) => m.aktualisiert);

  const max = modus === 'monat'
    ? Math.max(1, ...t.monate.map((m, i) => Math.max((m.ist ?? 0) + offen[i] + (pv?.[i] ?? 0), mitSchaetzung ? m.aktualisiert ?? 0 : 0, m.vorjahr ?? 0, m.plan ?? 0, einfach ? 0 : m.erwartet ?? 0)))
    : Math.max(1, ...(mitSchaetzung ? [t.prognose ?? 0, t.spanne?.[1] ?? 0] : []), t.erwartet ?? 0, t.vorjahr ?? 0, t.plan ?? 0, t.ist, ...offenKum);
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
        {plan && <ObjectStatus state={plan.state} showDefaultIcon>{plan.text}</ObjectStatus>}
        <SegmentedButton onSelectionChange={(e) => setModus((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'monat' | 'summe')}>
          <SegmentedButtonItem data-m="monat" selected={modus === 'monat'}>je Monat</SegmentedButtonItem>
          <SegmentedButtonItem data-m="summe" selected={modus === 'summe'}>aufgelaufen</SegmentedButtonItem>
        </SegmentedButton>
        {!einfach && !fertig && t.prognose !== null && <CheckBox text="aktualisierte Schätzung" checked={schaetzung} onChange={(e) => setSchaetzung(e.target.checked)} />}
        <span className="portal-muted" style={{ fontSize: '0.85rem' }}>
          {t.bis ? `bisher ${zahl(t.ist)} ${einheit} (bis ${dat(t.bis)})` : 'noch keine Werte im Jahr'}
          {!einfach && t.erwartetBis !== null && t.erwartetBis > 0 && ` · errechnet ${zahl(t.erwartetBis)} ${einheit} (Abweichung ${prozent(t.ist, t.erwartetBis)})`}
          {!fertig && t.prognose !== null && <> · <b style={{ color: 'var(--sapTextColor)' }}>Schätzung {t.jahr} {trendText(t, einheit)}</b></>}
          {t.vorjahr !== null && ` · Vorjahr ${zahl(t.vorjahr)} ${einheit}`}
          {t.plan !== null && ` · Plan ${zahl(t.plan)} ${einheit}`}
        </span>
      </div>
      <div ref={ref} style={DIAGRAMM_RAHMEN}>
        <svg width={w} height={unten + 24} role="img" aria-label={`Trend ${t.jahr}`} style={{ display: 'block', fontSize: 11 }}>
          <defs>
            <pattern id={`${id}-p`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={3} height={6} fill={farbe} opacity={0.6} /></pattern>
            <pattern id={`${id}-h`} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width={7} height={7} fill={farbe} opacity={0.1} /><rect width={1.5} height={7} fill={farbe} opacity={0.55} /></pattern>
          </defs>
          {a.linien.map((v) => <g key={v}>
            <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
            <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{v.toLocaleString('de-DE')}</text>
          </g>)}
          {monatsNamen(feld).map((m, i) => <text key={MON[i]} x={mitte(i)} y={unten + 16} textAnchor="middle" fill={TEXT}>{m}</text>)}
          {mitSchaetzung && modus === 'summe' && t.spanne && letzterIst >= 0 && letzterIst < 11 && <polygon fill={NEU} opacity={0.15}
            points={`${mitte(letzterIst)},${y(istKum[letzterIst] ?? 0)} ${mitte(11)},${y(t.spanne[1])} ${mitte(11)},${y(t.spanne[0])}`} />}
          {t.monate.map((m, i) => {
            const gesamt = (modus === 'monat' ? m.ist : istKum[i]) ?? 0, shelly = Math.min(gesamt, modus === 'monat' ? t.shelly?.[i] ?? 0 : m.ist === null ? 0 : shellyKum[i]);
            const abgelesen = gesamt - shelly, sonne = modus === 'monat' ? pv?.[i] ?? 0 : 0, x = mitte(i) - sb / 2;
            // hochgerechneter Teil sitzt auf dem abgelesenen
            const rest = modus === 'monat' ? offen[i] : Math.max(0, offenKum[i] - gesamt), oberkante = gesamt + rest;
            const titel = [
              m.ist !== null && (gesamt > 0 || !rest) && `${was} ${zahl(gesamt)} ${einheit}${i === letzterIst && !fertig ? ` (bis ${dat(t.bis!)})` : ''}`,
              rest > 0 && (gesamt > 0 ? `${modus === 'monat' ? 'ganzer Monat' : 'bis Monatsende'} hochgerechnet ${zahl(oberkante)} ${einheit}` : `hochgerechnet ${zahl(oberkante)} ${einheit}`),
              shelly > 0 && `davon mit Shelly fortgeschrieben ${zahl(shelly)}`,
              kurve[i] !== null && `errechnet ${zahl(kurve[i]!)}`,
              // angebrochener Monat: kein Vergleich mit dem ganzen Monat
              m.ist !== null && kurve[i] !== null && kurve[i]! >= 1 && (i < letzterIst || monatVoll) && `Abweichung ${prozent(gesamt, kurve[i]!)}`,
              mitSchaetzung && neu[i] !== null && `aktualisierte Schätzung ${zahl(neu[i]!)}`,
              sonne > 0 && `Balkonkraftwerk ${zahl(sonne)} kWh`,
              (modus === 'monat' ? m.vorjahr : vjKum[i]) !== null && `Vorjahr ${zahl((modus === 'monat' ? m.vorjahr : vjKum[i])!)}`,
            ].filter(Boolean).join(' · ');
            return <g key={m.monat}>
              <title>{`${modus === 'summe' ? 'bis ' : ''}${MON[i]} ${t.jahr}: ${titel}`}</title>
              <rect x={links + i * feld} y={oben} width={feld} height={hoehe} fill="transparent" />
              {abgelesen > 0 && <rect x={x} y={y(abgelesen)} width={sb} height={unten - y(abgelesen)} fill={farbe} rx={2} />}
              {shelly > 0 && <rect x={x} y={y(gesamt)} width={sb} height={y(abgelesen) - y(gesamt)} fill={`url(#${id}-p)`} stroke={farbe} />}
              {rest > 0 && <rect x={x + 0.5} y={y(oberkante)} width={sb - 1} height={y(gesamt) - y(oberkante)} fill={`url(#${id}-h)`} stroke={farbe} strokeDasharray="3 2" rx={2} />}
              {sonne > 0 && <rect x={x} y={y(oberkante + sonne)} width={sb} height={y(oberkante) - y(oberkante + sonne)} fill={GUT} opacity={0.85} rx={2} />}
            </g>;
          })}
          <g style={{ pointerEvents: 'none' }}>
            {linie(modus === 'monat' ? t.monate.map((m) => m.vorjahr) : vjKum, VJ, { strokeWidth: 1.5 })}
            {linie(modus === 'monat' ? t.monate.map((m) => m.plan) : planKum, PLAN, { strokeDasharray: '2 3' })}
            {linie(kurve, KURVE, { strokeWidth: 3, strokeLinejoin: 'round' })}
            {mitSchaetzung && linie(neu, NEU, { strokeWidth: 3, strokeDasharray: '6 4' })}
          </g>
        </svg>
      </div>
      <div className="portal-muted" style={{ fontSize: '0.8rem', display: 'flex', gap: '0.9rem', flexWrap: 'wrap' }}>
        <span><Punkt farbe={farbe} /> {was} {t.jahr}{t.standard === 'pv' ? '' : ' laut Ablesungen'}</span>
        {t.shelly && <span><Punkt farbe={farbe} hell /> seit der letzten Ablesung laut Shelly</span>}
        {mitOffen && <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, border: `1px dashed ${farbe}`, background: `repeating-linear-gradient(45deg, ${farbe} 0 1px, transparent 1px 4px)`, verticalAlign: 'middle' }} /> hochgerechnet</span>}
        {!einfach && t.erwartet !== null && <span><Punkt farbe={KURVE} /> errechnete Kurve</span>}
        {mitSchaetzung && <span><Punkt farbe={NEU} /> aktualisierte Schätzung{modus === 'summe' && t.spanne ? ' mit Spanne' : ''}</span>}
        {pv && modus === 'monat' && <span><Punkt farbe={GUT} /> vom Balkonkraftwerk selbst genutzt</span>}
        {t.vorjahr !== null && <span><Punkt farbe={VJ} /> {t.jahr - 1}</span>}
        {t.plan !== null && <span><Punkt farbe={PLAN} /> Plan nach Saison verteilt</span>}
      </div>
      {!einfach && <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>
        {t.erwartet !== null
          ? `Errechnete Kurve: ${t.erwartetAus === 'vorjahr' ? `${was} ${t.jahr - 1}` : t.erwartetAus === 'plan' ? planName : `${was} ${t.jahr - 1}, nur teilweise abgelesen und auf das ganze Jahr hochgerechnet`} (${zahl(t.erwartet)} ${einheit}) nach Saisonprofil verteilt, ohne die Werte aus ${t.jahr}. `
          : 'Eine errechnete Kurve gibt es, sobald Ablesungen über einige Monate des Vorjahres oder ein geplanter Jahresverbrauch im Versorgungsvertrag vorliegen. '}
        Saisonprofil: {t.erfahrungsjahre.length
          ? `eigene Jahre ${t.erfahrungsjahre.length > 2 ? `${t.erfahrungsjahre[0]}–${t.erfahrungsjahre.at(-1)}` : t.erfahrungsjahre.join(', ')}, ergänzt um ${STANDARD_TEXT[t.standard] ?? t.standard}`
          : `noch kein vollständiges eigenes Jahr – ${STANDARD_TEXT[t.standard] ?? t.standard}`}.
        {!fertig && t.entwicklung !== null && t.vorjahr !== null && ` Bis ${dat(t.bis!)} sind üblicherweise ${Math.round(t.anteil * 100)} % des Jahres erreicht; die aktualisierte Schätzung (${zahl(t.prognose!)} ${einheit}) gewichtet das laufende Jahr entsprechend, den Rest das Vorjahr.`}
        {pv && ' Der Zähler misst den Netzbezug – der Ertrag des Balkonkraftwerks ist darin schon abgezogen, deshalb zählen als Erfahrung nur Jahre seit dem Einbau.'}
      </div>}
    </div>
  );
}

const Punkt = ({ farbe, hell }: { farbe: string; hell?: boolean }) => (
  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: farbe, opacity: hell ? 0.45 : 1, verticalAlign: 'middle' }} />
);
