import { useState } from 'react';
import { SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { useBreite } from '@core/components/useBreite';
import { DIAGRAMM_RAHMEN, FARBE, GRID, GUT, SCHLECHT, TEXT, achse, legende, monatsNamen, zeichenBreite } from '@core/components/diagramm';
import { mittel7, netzMonate, type PvTagW } from './pvAuswertung';

/**
 * Balkonkraftwerk – Netzbezug (20.12.2026, Torsten): Was kam im gewählten Jahr aus dem Netz, was aus der Anlage – und was hat die
 * Anlage für sich selbst gebraucht bzw. eingespeist? Je Monat zwei Säulen: links der Hausverbrauch (Netzbezug + selbst genutzter
 * Solarstrom), rechts der Rest der Erzeugung (Eigenbedarf und Verluste der Anlage + Einspeisung). Je Tag: Netzbezug mit
 * gleitendem Mittel über sieben Tage.
 */
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const NETZ = SCHLECHT, SOLAR = GUT, EIGEN = 'var(--sapCriticalColor, #e76500)', EINSP = FARBE(1);
const k1 = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const k0 = (v: number) => Math.round(v).toLocaleString('de-DE');
const tagText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export function PvNetzDiagramm({ tage, jahr }: { tage: PvTagW[]; jahr: number }) {
  const [ref, breite] = useBreite();
  const [modus, setModus] = useState<'monat' | 'tag'>('monat');
  const w = zeichenBreite(breite, 1400, 260);
  const links = 44, rechts = w - 8, oben = 10, hoehe = 190, unten = oben + hoehe;
  const texte = ['Netzbezug', 'Solarstrom selbst genutzt', 'Eigenbedarf und Verluste der Anlage', 'Einspeisung'];
  const farben = [NETZ, SOLAR, EIGEN, EINSP];
  const leg = legende(modus === 'monat' ? texte : ['Netzbezug je Tag', 'Mittel über 7 Tage'], links, rechts, unten + 36);

  const monate = netzMonate(tage, jahr);
  const imJahr = tage.filter((t) => +t.datum.slice(0, 4) === jahr);
  // Netzbezug wird erst gemessen, seit ein Zähler (Smart Meter) an der Anlage hängt – davor steht im Export 0
  const erster = imJahr.find((t) => t.netzimport > 0);
  const ab = erster && erster.datum > imJahr[0].datum ? erster.datum : null;

  let inhalt;
  if (modus === 'monat') {
    const max = Math.max(1, ...monate.map((m) => (m ? Math.max(m.netz + m.genutzt, Math.max(0, m.eigenbedarf) + m.einspeisung) : 0)));
    const a = achse(0, max);
    const y = (v: number) => unten - (v / a.hi) * hoehe;
    const feld = (rechts - links) / 12;
    const sb = Math.min(36, feld * 0.36);
    const namen = monatsNamen(feld);
    // Summen über den Säulen nur, wenn zwei Zahlen nebeneinander Platz haben (nicht auf dem Handy – dort der Tooltip bzw. der Reiter Monate)
    const mitSumme = feld >= 46;
    const stapel = (x: number, teile: [number, string, string][]) => {
      let s = 0;
      return teile.map(([v, farbe, text]) => {
        const h = (Math.max(0, v) / a.hi) * hoehe; const y0 = y(s) - h; s += Math.max(0, v);
        return <g key={text}>
          <rect x={x} y={y0} width={sb} height={h} fill={farbe}><title>{text}</title></rect>
          {h > 15 && sb > 22 && <text x={x + sb / 2} y={y0 + h / 2 + 4} textAnchor="middle" fill="#fff" style={{ fontWeight: 600, pointerEvents: 'none' }}>{k0(v)}</text>}
        </g>;
      });
    };
    inhalt = <>
      {a.linien.map((v) => <g key={v}>
        <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
        <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{v.toLocaleString('de-DE')}</text>
      </g>)}
      {monate.map((m, i) => {
        const x = links + i * feld + (feld - 2 * sb - 3) / 2;
        return <g key={MON[i]}>
          {m && stapel(x, [
            [m.netz, NETZ, `${MON[i]} ${jahr} – Netzbezug: ${k1(m.netz)} kWh`],
            [m.genutzt, SOLAR, `${MON[i]} ${jahr} – Solarstrom selbst genutzt: ${k1(m.genutzt)} kWh (Hausverbrauch ${k1(m.netz + m.genutzt)} kWh)`],
          ])}
          {m && stapel(x + sb + 3, [
            [m.eigenbedarf, EIGEN, `${MON[i]} ${jahr} – Eigenbedarf und Verluste der Anlage: ${k1(m.eigenbedarf)} kWh${m.netzSpeicher > 0.005 ? `, davon ${k1(m.netzSpeicher)} kWh aus dem Netz in den Speicher` : ''}`],
            [m.einspeisung, EINSP, `${MON[i]} ${jahr} – Einspeisung: ${k1(m.einspeisung)} kWh`],
          ])}
          {m && mitSumme && <text x={x + sb / 2} y={y(m.netz + m.genutzt) - 4} textAnchor="middle" fill={TEXT}>{k0(m.netz + m.genutzt)}</text>}
          {m && mitSumme && <text x={x + sb + 3 + sb / 2} y={y(Math.max(0, m.eigenbedarf) + m.einspeisung) - 4} textAnchor="middle" fill={TEXT}>{k0(m.eigenbedarf + m.einspeisung)}</text>}
          <text x={links + i * feld + feld / 2} y={unten + 16} textAnchor="middle" fill={TEXT}>{namen[i]}</text>
        </g>;
      })}
      {texte.map((t, k) => <g key={t} transform={`translate(${leg.pos[k].x},${leg.pos[k].y - 10})`}>
        <rect width={12} height={12} rx={2} fill={farben[k]} /><text x={18} y={10} fill={TEXT}>{t}</text>
      </g>)}
    </>;
  } else {
    const werte = imJahr.map((t) => t.netzimport);
    const von = ab ? imJahr.findIndex((t) => t.datum === ab) : 0;
    const m7 = mittel7(werte.slice(von));
    const a = achse(0, Math.max(1, ...werte));
    const y = (v: number) => unten - (v / a.hi) * hoehe;
    const dw = (rechts - links) / Math.max(1, imJahr.length);
    inhalt = <>
      {a.linien.map((v) => <g key={v}>
        <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
        <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{v.toLocaleString('de-DE')}</text>
      </g>)}
      {imJahr.map((t, i) => <g key={t.datum}>
        {t.datum.endsWith('-01') && <>
          <line x1={links + i * dw} x2={links + i * dw} y1={oben} y2={unten + 5} stroke={GRID} />
          <text x={links + i * dw + 3} y={unten + 16} fill={TEXT}>{monatsNamen(dw * 30)[+t.datum.slice(5, 7) - 1]}</text>
        </>}
        <rect x={links + i * dw} y={y(t.netzimport)} width={Math.max(1, dw * 0.8)} height={unten - y(t.netzimport)} fill={NETZ} opacity={0.4}>
          <title>{`${tagText(t.datum)}${jahr}: ${k1(t.netzimport)} kWh aus dem Netz`}</title>
        </rect>
      </g>)}
      {m7.length > 1 && <polyline fill="none" stroke={NETZ} strokeWidth={2} style={{ pointerEvents: 'none' }}
        points={m7.map((v, i) => `${links + (von + i) * dw + dw / 2},${y(v)}`).join(' ')} />}
      <g transform={`translate(${leg.pos[0].x},${leg.pos[0].y - 10})`}><rect width={12} height={12} rx={2} fill={NETZ} opacity={0.4} /><text x={18} y={10} fill={TEXT}>Netzbezug je Tag</text></g>
      <g transform={`translate(${leg.pos[1].x},${leg.pos[1].y - 10})`}><line x1={0} x2={12} y1={6} y2={6} stroke={NETZ} strokeWidth={2} /><text x={18} y={10} fill={TEXT}>Mittel über 7 Tage</text></g>
    </>;
  }

  const spitzeTag = imJahr.reduce<PvTagW | null>((a, t) => (!a || t.netzimport > a.netzimport ? t : a), null);
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.25rem' }}>
        <SegmentedButton onSelectionChange={(e) => setModus(((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'monat' | 'tag') ?? 'monat')}>
          <SegmentedButtonItem data-m="monat" selected={modus === 'monat'}>je Monat</SegmentedButtonItem>
          <SegmentedButtonItem data-m="tag" selected={modus === 'tag'}>je Tag</SegmentedButtonItem>
        </SegmentedButton>
      </div>
      <div ref={ref} style={DIAGRAMM_RAHMEN}>
        <svg width={w} height={unten + 30 + leg.hoehe} role="img" aria-label={`Netzbezug ${jahr}`} style={{ display: 'block', fontSize: 11 }}>{inhalt}</svg>
      </div>
      <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
        {modus === 'monat'
          ? 'Linke Säule: Hausverbrauch = Netzbezug + selbst genutzter Solarstrom. Rechte Säule: der Rest der Erzeugung – Eigenbedarf und Verluste der Anlage (Speicher, Wandlung, Standby; einschließlich Netzstrom, den der Speicher gezogen hat) und Einspeisung. '
          : spitzeTag && spitzeTag.netzimport > 0 ? `Höchster Tag: ${k1(spitzeTag.netzimport)} kWh am ${tagText(spitzeTag.datum)}${jahr}. ` : ''}
        {ab && `Netzbezug wird in diesen Daten erst ab ${tagText(ab)}${jahr} gemessen – davor steht 0.`}
      </div>
    </div>
  );
}
