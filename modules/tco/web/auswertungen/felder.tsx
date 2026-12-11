import { Button, Input, Option, Select } from '@ui5/webcomponents-react';
import { OPERATOR_TEXT, TYP_ICON, type Feld, type Filter, type Operator } from '../werte/typen';

/**
 * Bausteine des Designers „Auswertungen“ für Felder und Filter (früher in der App „Eigene Werte“).
 */
/** Auswahl eines Felds (leer erlaubt) */
export function FeldWahl({ felder, wert, onWahl, leer = '–', typen, breite = '100%' }: {
  felder: (Feld & { ref: string; gruppe: string })[]; wert: string | null | undefined; onWahl: (ref: string | null) => void; leer?: string; typen?: Feld['typ'][]; breite?: string;
}) {
  const l = typen ? felder.filter((f) => typen.includes(f.typ)) : felder;
  return (
    <Select style={{ width: breite }} onChange={(e) => onWahl((e.detail.selectedOption as HTMLElement).dataset.ref || null)}>
      <Option data-ref="" selected={!wert}>{leer}</Option>
      {l.map((f) => <Option key={f.ref} data-ref={f.ref} selected={f.ref === wert} icon={TYP_ICON[f.typ]}>{f.text}</Option>)}
    </Select>
  );
}

/** Filterzeilen: Feld, Operator, Wert (auch relativ: „in den letzten n Monaten“) */
export function FilterListe({ felder, liste, onAendern }: { felder: (Feld & { ref: string; gruppe: string })[]; liste: Filter[]; onAendern: (l: Filter[]) => void }) {
  const setze = (i: number, p: Partial<Filter>) => onAendern(liste.map((f, j) => (j === i ? { ...f, ...p } : f)));
  return (
    <div className="portal-ew__filter">
      {liste.map((f, i) => {
        const typ = felder.find((x) => x.ref === f.feld)?.typ;
        const ohneWert = f.op === 'LEER' || f.op === 'NICHT_LEER';
        return (
          <div key={i} className="portal-ew__zeile">
            <FeldWahl felder={felder} wert={f.feld} leer="Feld wählen" onWahl={(ref) => setze(i, { feld: ref ?? '' })} breite="12rem" />
            <Select style={{ width: '9rem' }} onChange={(e) => setze(i, { op: (e.detail.selectedOption as HTMLElement).dataset.op as Operator })}>
              {(Object.keys(OPERATOR_TEXT) as Operator[]).filter((o) => (o !== 'RELATIV' || typ === 'DATUM') && o !== 'HAT' && o !== 'HAT_NICHT')
                .map((o) => <Option key={o} data-op={o} selected={o === f.op}>{OPERATOR_TEXT[o]}</Option>)}
            </Select>
            {!ohneWert && <Input style={{ width: f.op === 'RELATIV' ? '4rem' : '9rem' }} value={f.wert} placeholder={typ === 'DATUM' ? 'TT.MM.JJJJ' : typ === 'JANEIN' ? 'ja / nein' : 'Wert'}
                                 onInput={(e) => setze(i, { wert: e.target.value })} />}
            {f.op === 'RELATIV' && (
              <Select style={{ width: '7rem' }} onChange={(e) => setze(i, { einheit: (e.detail.selectedOption as HTMLElement).dataset.e as Filter['einheit'] })}>
                {(['TAG', 'MONAT', 'JAHR'] as const).map((x) => <Option key={x} data-e={x} selected={(f.einheit ?? 'MONAT') === x}>{x === 'TAG' ? 'Tagen' : x === 'MONAT' ? 'Monaten' : 'Jahren'}</Option>)}
              </Select>
            )}
            <Button design="Transparent" icon="decline" tooltip="Filter entfernen" onClick={() => onAendern(liste.filter((_x, j) => j !== i))} />
          </div>
        );
      })}
      <Button design="Transparent" icon="add" onClick={() => onAendern([...liste, { feld: felder[0]?.ref ?? '', op: '=', wert: '' }])}>Filter</Button>
    </div>
  );
}

