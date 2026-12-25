import { useState } from 'react';
import { SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { useBreite } from '@core/components/useBreite';
import { DIAGRAMM_RAHMEN, GRID, GUT, SCHLECHT, TEXT, achse, legende, monatsNamen, zeichenBreite } from '@core/components/diagramm';
import { kombiJahr, mittel7, type PvTagW } from './pvAuswertung';

/**
 * Balkonkraftwerk – Erzeugung und Netzbezug zusammen (25.12.2026, Torsten): Erzeugung nach oben, Netzbezug nach unten, beide mit
 * derselben Einheit und Skala. Je Monat mit der Bilanz (Erzeugung − Netzbezug) als Linie und der Deckung des Hausverbrauchs in
 * Prozent, je Tag mit gleitendem Mittel über sieben Tage. Bilanz und Deckung zählen nur Tage, an denen der Netzbezug gemessen ist.
 */
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const ERZ = GUT, NETZ = SCHLECHT, LINIE = 'var(--sapTextColor, #1d2d3e)';
const zahl = (v: number, stellen = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: stellen });
const mitVz = (v: number, stellen = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${zahl(Math.abs(v), stellen)}`;
const tagText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export function PvKombiDiagramm({ tage, jahr }: { tage: PvTagW[]; jahr: number }) {
  const [ref, breite] = useBreite();
  const [modus, setModus] = useState<'monat' | 'tag'>('monat');
  const k = kombiJahr(tage, jahr);
  const w = zeichenBreite(breite, 1400, 260);
  const links = 48, rechts = w - 8, oben = 18, hoehe = 230, unten = oben + hoehe;
  const imJahr = tage.filter((t) => +t.datum.slice(0, 4) === jahr);
  const monat = modus === 'monat';

  const hoch = monat ? k.monate.map((m) => m?.erzeugung ?? 0) : imJahr.map((t) => t.erzeugung);
  const tief = monat ? k.monate.map((m) => m?.netz ?? 0) : imJahr.map((t) => t.netzimport);
  // Skala knapp um die Werte (Platz für die Zahlen an den Säulen) statt bis zur nächsten Rasterlinie – sonst bliebe die halbe Höhe leer
  const spanne = Math.max(1, ...hoch) + Math.max(0, ...tief);
  const raster = achse(-Math.max(0, ...tief), Math.max(1, ...hoch));
  const a = { lo: -Math.max(0, ...tief) - spanne * 0.07, hi: Math.max(1, ...hoch) + spanne * 0.07 };
  const linien = raster.linien.filter((v) => v >= a.lo && v <= a.hi);
  const y = (v: number) => unten - ((v - a.lo) / (a.hi - a.lo)) * hoehe;
  const texte = monat ? ['Erzeugung', 'Netzbezug', 'Bilanz (Erzeugung − Netzbezug)'] : ['Erzeugung je Tag', 'Netzbezug je Tag', 'Mittel über 7 Tage'];
  const leg = legende(texte, links, rechts, unten + (monat ? 60 : 36));

  const feld = (rechts - links) / 12, sb = Math.min(48, feld * 0.62);
  const namen = monatsNamen(feld);
  const mx = (i: number) => links + i * feld + feld / 2;
  const dw = (rechts - links) / Math.max(1, imJahr.length);
  // Bilanz als zusammenhängende Abschnitte: Monate ohne gemessenen Netzbezug unterbrechen die Linie
  const punkte = k.monate.map((m, i) => (m?.bilanz == null ? null : { x: mx(i), y: y(m.bilanz) }));
  const abschnitte = punkte.reduce<{ x: number; y: number }[][]>((l, p, i) => { if (p) { if (i && punkte[i - 1]) l[l.length - 1].push(p); else l.push([p]); } return l; }, []);
  const ab = k.ab ? imJahr.findIndex((t) => t.datum === k.ab) : -1;
  const linie = (werte: number[], von: number) => mittel7(werte).map((v, i) => `${links + (von + i) * dw + dw / 2},${y(v)}`).join(' ');

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.25rem' }}>
        <SegmentedButton onSelectionChange={(e) => setModus(((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'monat' | 'tag') ?? 'monat')}>
          <SegmentedButtonItem data-m="monat" selected={monat}>je Monat</SegmentedButtonItem>
          <SegmentedButtonItem data-m="tag" selected={!monat}>je Tag</SegmentedButtonItem>
        </SegmentedButton>
      </div>
      <div ref={ref} style={DIAGRAMM_RAHMEN}>
        <svg width={w} height={unten + (monat ? 54 : 30) + leg.hoehe} role="img" aria-label={`Erzeugung und Netzbezug ${jahr}`} style={{ display: 'block', fontSize: 11 }}>
          {linien.map((v) => <g key={v}>
            <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
            <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{zahl(Math.abs(v), 1)}</text>
          </g>)}
          {monat ? <>
            {k.monate.map((m, i) => <g key={MON[i]}>
              {m && <>
                <rect x={mx(i) - sb / 2} y={y(m.erzeugung)} width={sb} height={y(0) - y(m.erzeugung)} fill={ERZ}><title>{`${MON[i]} ${jahr} – Erzeugung: ${zahl(m.erzeugung, 1)} kWh`}</title></rect>
                <rect x={mx(i) - sb / 2} y={y(0)} width={sb} height={y(-m.netz) - y(0)} fill={NETZ}><title>{`${MON[i]} ${jahr} – Netzbezug: ${zahl(m.netz, 1)} kWh`}</title></rect>
                {feld >= 40 && <text x={mx(i)} y={y(m.erzeugung) - 4} textAnchor="middle" fill={TEXT}>{zahl(m.erzeugung)}</text>}
                {feld >= 40 && m.netz > 0 && <text x={mx(i)} y={y(-m.netz) + 12} textAnchor="middle" fill={TEXT}>{zahl(m.netz)}</text>}
              </>}
              <text x={mx(i)} y={unten + 24} textAnchor="middle" fill={TEXT}>{namen[i]}</text>
              {m?.deckung != null && <text x={mx(i)} y={unten + 38} textAnchor="middle" fill={TEXT} style={{ fontWeight: 600 }}>
                {Math.round(m.deckung * 100)}{feld >= 32 ? ' %' : ''}<title>{`${MON[i]} ${jahr} – ${Math.round(m.deckung * 100)} % des Hausverbrauchs aus der Anlage`}</title></text>}
            </g>)}
            {abschnitte.map((l) => <polyline key={l[0].x} fill="none" stroke={LINIE} strokeWidth={2} style={{ pointerEvents: 'none' }} points={l.map((p) => `${p.x},${p.y}`).join(' ')} />)}
            {punkte.map((p, i) => p && <circle key={MON[i]} cx={p.x} cy={p.y} r={4} fill={LINIE} stroke="var(--sapBackgroundColor, #fff)" strokeWidth={1.5}>
              <title>{`${MON[i]} ${jahr} – Bilanz: ${mitVz(k.monate[i]!.bilanz!, 1)} kWh`}</title></circle>)}
          </> : <>
            {imJahr.map((t, i) => <g key={t.datum}>
              {t.datum.endsWith('-01') && <>
                <line x1={links + i * dw} x2={links + i * dw} y1={oben} y2={unten + 5} stroke={GRID} />
                <text x={links + i * dw + 3} y={unten + 16} fill={TEXT}>{monatsNamen(dw * 30)[+t.datum.slice(5, 7) - 1]}</text>
              </>}
              <rect x={links + i * dw} y={y(t.erzeugung)} width={Math.max(1, dw * 0.8)} height={y(0) - y(t.erzeugung)} fill={ERZ} opacity={0.4} />
              <rect x={links + i * dw} y={y(0)} width={Math.max(1, dw * 0.8)} height={y(-t.netzimport) - y(0)} fill={NETZ} opacity={0.4} />
              <rect x={links + i * dw} y={oben} width={Math.max(1, dw)} height={hoehe} fill="transparent">
                <title>{`${tagText(t.datum)}${jahr}: ${zahl(t.erzeugung, 1)} kWh erzeugt${k.ab && t.datum >= k.ab ? `, ${zahl(t.netzimport, 1)} kWh aus dem Netz` : ''}`}</title></rect>
            </g>)}
            {imJahr.length > 1 && <polyline fill="none" stroke={ERZ} strokeWidth={2} style={{ pointerEvents: 'none' }} points={linie(hoch, 0)} />}
            {ab >= 0 && <polyline fill="none" stroke={NETZ} strokeWidth={2} style={{ pointerEvents: 'none' }} points={linie(tief.slice(ab).map((v) => -v), ab)} />}
          </>}
          <line x1={links} x2={rechts} y1={y(0)} y2={y(0)} stroke={TEXT} />
          {texte.map((t, i) => <g key={t} transform={`translate(${leg.pos[i].x},${leg.pos[i].y - 10})`}>
            {i < 2 ? <rect width={12} height={12} rx={2} fill={i ? NETZ : ERZ} opacity={monat ? 1 : 0.4} />
              : monat ? <line x1={0} x2={12} y1={6} y2={6} stroke={LINIE} strokeWidth={2} />
                : <><line x1={0} x2={12} y1={3} y2={3} stroke={ERZ} strokeWidth={2} /><line x1={0} x2={12} y1={9} y2={9} stroke={NETZ} strokeWidth={2} /></>}
            <text x={18} y={10} fill={TEXT}>{t}</text>
          </g>)}
        </svg>
      </div>
      <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
        {k.ab ? <>
          {`An ${k.plusTage} von ${k.gemessen} Tagen hat die Anlage mehr erzeugt, als aus dem Netz kam. Bilanz ${jahr}: ${mitVz(k.bilanz)} kWh. `}
          {monat && 'Prozent unter den Monaten: Anteil des Hausverbrauchs, den die Anlage gedeckt hat. '}
          Ein Plus im Sommer gleicht den Netzbezug im Winter nicht aus – es zeigt nur, wie sich beide gegenüberstehen.
          {k.ab !== imJahr[0].datum && ` Netzbezug wird erst ab ${tagText(k.ab)}${jahr} gemessen; Bilanz und Prozent zählen ab dann.`}
        </> : `Für ${jahr} ist kein Netzbezug gemessen – das Diagramm zeigt nur die Erzeugung.`}
      </div>
    </div>
  );
}
