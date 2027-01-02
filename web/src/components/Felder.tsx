import type { ReactNode } from 'react';
import { DatePicker, Input, Option, Select } from '@ui5/webcomponents-react';
import { FieldBox } from './FormFields';
import { eur } from '../zahlen';

/** Formularfelder, Jahresauswahl und schlichte Tabelle – gemeinsam für Vermietung und Versorgungsverträge (Verein, Vermietung) */

export function dat(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export const jahre = () => { const j = new Date().getFullYear(); return [j + 1, j, j - 1, j - 2, j - 3, j - 4]; };

export function JahrAuswahl({ jahr, onChange }: { jahr: number; onChange: (j: number) => void }) {
  return (
    <Select style={{ width: '7rem' }} onChange={(e) => onChange(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
      {jahre().map((j) => <Option key={j} data-j={j} selected={j === jahr}>{j}</Option>)}
    </Select>
  );
}

export function DatumFeld({ label, value, onChange, required, readonly }: { label: string; value: string | null; onChange: (v: string) => void; required?: boolean; readonly?: boolean }) {
  return (
    <FieldBox label={label} required={required}>
      <DatePicker readonly={readonly} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={value ?? ''} style={{ width: '100%' }} onChange={(e) => onChange(e.detail.value)} />
    </FieldBox>
  );
}

export function ZahlFeld({ label, value, onChange, required, einheit = '€' }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; einheit?: string }) {
  return (
    <FieldBox label={`${label}${einheit ? ` (${einheit})` : ''}`} required={required}>
      <Input style={{ width: '100%', textAlign: 'right' }} value={value} data-kein-autofill onInput={(e) => onChange(e.target.value)} />
    </FieldBox>
  );
}

/** Auswahlliste; leer = „(keine)“, wenn `leer` gesetzt ist */
export function AuswahlFeld<T extends string | number>({ label, value, optionen, onChange, leer, required }: {
  label: string; value: T | null; optionen: { key: T; text: string }[]; onChange: (v: T | null) => void; leer?: string; required?: boolean;
}) {
  return (
    <FieldBox label={label} required={required}>
      <Select style={{ width: '100%' }} onChange={(e) => {
        const k = (e.detail.selectedOption as HTMLElement).dataset.k ?? '';
        const o = optionen.find((x) => String(x.key) === k);
        onChange(o ? o.key : null);
      }}>
        {leer !== undefined && <Option data-k="" selected={value === null}>{leer}</Option>}
        {optionen.map((o) => <Option key={String(o.key)} data-k={String(o.key)} selected={o.key === value}>{o.text}</Option>)}
      </Select>
    </FieldBox>
  );
}

const zelle = { padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--sapList_BorderColor)', textAlign: 'left' as const, verticalAlign: 'top' as const };
export interface Spalte<T> { titel: string; wert: (z: T) => ReactNode; rechts?: boolean; summe?: (zeilen: T[]) => ReactNode; /** nicht umbrechen (z. B. Datum, Monat) */ fest?: boolean }

/** schlichte Tabelle mit fixiertem Kopf (portal-tabrahmen), Beträge rechtsbündig, optional Summenzeile */
export function Tabelle<T>({ spalten, zeilen, leer = 'Keine Einträge', onZeile, schluessel }: {
  spalten: Spalte<T>[]; zeilen: T[]; leer?: string; onZeile?: (z: T) => void; schluessel: (z: T) => string | number;
}) {
  if (!zeilen.length) return <div className="portal-empty">{leer}</div>;
  const mitSumme = spalten.some((s) => s.summe);
  return (
    <div className="portal-tabrahmen">
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>{spalten.map((s) => <th key={s.titel} style={{ ...zelle, textAlign: s.rechts ? 'right' : 'left', whiteSpace: 'nowrap' }}>{s.titel}</th>)}</tr></thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={schluessel(z)} onClick={onZeile ? () => onZeile(z) : undefined} style={{ cursor: onZeile ? 'pointer' : undefined }}>
              {spalten.map((s) => <td key={s.titel} style={{ ...zelle, textAlign: s.rechts ? 'right' : 'left', whiteSpace: s.rechts || s.fest ? 'nowrap' : undefined }}>{s.wert(z)}</td>)}
            </tr>
          ))}
        </tbody>
        {mitSumme && (
          <tfoot><tr>{spalten.map((s) => <td key={s.titel} style={{ ...zelle, fontWeight: 'bold', textAlign: s.rechts ? 'right' : 'left', whiteSpace: 'nowrap' }}>{s.summe?.(zeilen) ?? ''}</td>)}</tr></tfoot>
        )}
      </table>
    </div>
  );
}

/** Fließtext in einer Karte mit Tabelle: bricht um, statt die Karte zu verbreitern (Karten in Reitern sind so breit wie ihr Inhalt) */
export const TEXT_IN_TABELLENKARTE = { width: 0, minWidth: '100%', boxSizing: 'border-box' as const };

export const summe = <T,>(f: (z: T) => number) => (zeilen: T[]) => eur(zeilen.reduce((s, z) => s + f(z), 0));
