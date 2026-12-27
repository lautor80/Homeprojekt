import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, Dialog, Label, MessageStrip, MultiComboBox, MultiComboBoxItem, MultiComboBoxItemGroup, Option, RadioButton, Select, Text,
} from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfDialog } from '@core/components/PdfDialog';
import { DIALOG_BREITE } from '@core/geraet';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
type Fassung = 'kompakt' | 'ausfuehrlich';
interface Auswahl { jahre: number[]; konten: { konto: string; name: string; gruppe: string; posten: number }[] }

/**
 * Kontoblätter als PDF: Geschäftsjahr, Monat, Konten und Fassung wählen. `basis` ist die Schnittstelle der App
 * (FI-Belege oder Kassenprüfung) – beide liefern dieselbe Ausgabe mit ihrem eigenen Leserecht.
 */
export function KontoblattDialog({ basis, start, onClose }: {
  basis: string; start: { jahr: number; monat?: number | null; konto?: string }; onClose: () => void;
}) {
  const [jahr, setJahr] = useState(start.jahr);
  const [monat, setMonat] = useState<number | null>(start.monat ?? null);
  const [konten, setKonten] = useState<string[]>(start.konto ? [start.konto] : []);
  const [fassung, setFassung] = useState<Fassung>('kompakt');
  const [wahl, setWahl] = useState<Auswahl | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [pdf, setPdf] = useState(false);
  useEffect(() => {
    let gilt = true;
    setFehler(null);
    api.get<Auswahl>(`${basis}/kontoblaetter${qs({ jahr, monat: monat ?? '' })}`).then((r) => { if (gilt) setWahl(r); }).catch((e) => { if (gilt) setFehler((e as Error).message); });
    return () => { gilt = false; };
  }, [basis, jahr, monat]);

  // gewählte Konten bleiben wählbar, auch wenn sie im neuen Zeitraum keine Buchung haben
  const gruppen = useMemo(() => {
    const da = wahl?.konten ?? [];
    const ohne = konten.filter((k) => !da.some((x) => x.konto === k)).map((k) => ({ konto: k, name: '', gruppe: 'Ohne Buchungen im Zeitraum', posten: 0 }));
    const m = new Map<string, Auswahl['konten']>();
    for (const k of [...da, ...ohne]) m.set(k.gruppe, [...(m.get(k.gruppe) ?? []), k]);
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [wahl, konten]);
  const jahre = [...new Set([jahr, ...(wahl?.jahre ?? [])])].sort((a, b) => b - a);
  const zeit = monat ? `${MONATE[monat - 1]} ${jahr}` : `Geschäftsjahr ${jahr}`;
  const url = `${basis}/kontoblaetter/pdf${qs({ jahr, monat: monat ?? '', konten: konten.join(','), fassung })}`;
  const leer = !!wahl && !wahl.konten.length;

  return createPortal(<>
    <Dialog open headerText="Kontoblätter als PDF" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="pdf-attachment" disabled={!wahl} onClick={() => setPdf(true)}>PDF anzeigen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="fi-kb">
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        <Text>Alle Einzelposten je Konto nach Buchungsdatum, mit Gegenkonto und laufendem Saldo.</Text>
        <div className="fi-kb__zeit">
          <div>
            <Label for="fi-kb-jahr">Geschäftsjahr</Label>
            <Select id="fi-kb-jahr" style={{ width: '100%' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.k))}>
              {jahre.map((j) => <Option key={j} data-k={j} selected={j === jahr}>{String(j)}</Option>)}
            </Select>
          </div>
          <div>
            <Label for="fi-kb-monat">Zeitraum</Label>
            <Select id="fi-kb-monat" style={{ width: '100%' }} onChange={(e) => setMonat(Number((e.detail.selectedOption as HTMLElement).dataset.k) || null)}>
              <Option data-k={0} selected={!monat}>Ganzes Jahr</Option>
              {MONATE.map((m, i) => <Option key={m} data-k={i + 1} selected={monat === i + 1}>{m}</Option>)}
            </Select>
          </div>
        </div>
        <div>
          <Label for="fi-kb-konten">Konten</Label>
          <MultiComboBox id="fi-kb-konten" data-kein-autofill style={{ width: '100%' }} placeholder="Alle Konten" filter="Contains" showClearIcon
                         onSelectionChange={(e) => setKonten(e.detail.items.map((i) => (i as HTMLElement).dataset.k ?? '').filter(Boolean))}>
            {gruppen.map(([g, ks]) => (
              <MultiComboBoxItemGroup key={g} headerText={g}>
                {ks.map((k) => <MultiComboBoxItem key={k.konto} data-k={k.konto} text={`${k.konto} ${k.name}`.trim()} additionalText={`${k.posten} Posten`} selected={konten.includes(k.konto)} />)}
              </MultiComboBoxItemGroup>
            ))}
          </MultiComboBox>
          <Text className="portal-muted portal-small">{konten.length ? `${konten.length} ${konten.length === 1 ? 'Konto' : 'Konten'} gewählt. Leer lassen für alle Konten.` : 'Ohne Auswahl kommen alle Konten mit Buchungen in das PDF.'}</Text>
        </div>
        <div role="radiogroup" aria-label="Fassung">
          <Label style={{ display: 'block' }}>Fassung</Label>
          <RadioButton name="fi-kb-fassung" text="Kompakt (Hochformat, Betrag mit Plus und Minus)" checked={fassung === 'kompakt'} onChange={() => setFassung('kompakt')} />
          <RadioButton name="fi-kb-fassung" text="Ausführlich (Querformat, Soll und Haben, Monatssummen, fehlende Belege)" wrappingType="Normal" checked={fassung === 'ausfuehrlich'} onChange={() => setFassung('ausfuehrlich')} />
        </div>
        {leer && <MessageStrip design="Information" hideCloseButton>{`Im Zeitraum ${zeit} gibt es keine Buchungen.`}</MessageStrip>}
      </div>
    </Dialog>
    {pdf && <PdfDialog url={url} title={`Kontoblätter ${zeit}`} filename={`Kontoblaetter_${monat ? `${jahr}-${String(monat).padStart(2, '0')}` : jahr}_${konten.length ? (konten.length <= 3 ? konten.join('-') : `${konten.length}-Konten`) : 'alle'}_${fassung}.pdf`} onClose={() => setPdf(false)} />}
  </>, document.body);
}
