import { useMemo, useState } from 'react';
import { Button, Dialog, Input, MessageStrip, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { FolienDiagramm } from '../folien/FolienDiagramm';
import { ZurFolie } from '../folien/ZurFolie';
import type { FolieDiagrammArt, VorschauDiagramm } from '../folien/folien';
import { excelLesen } from '../../server/baukasten/excel';
import { PALETTE } from './typen';

/** Art der Darstellung (Auswahl im Dialog) */
const ART_TEXT: Record<string, string> = { LINIE: 'Linie', SAEULEN: 'Säulen', KOMBI: 'Kombi' };

/**
 * „Aus Excel einfügen“ (App „Auswertungen“, früher Diagramm-Baukasten): kopierte Tabelle → Diagramm mit festen Werten direkt auf eine Folie.
 */
export function ExcelDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [titel, setTitel] = useState('');
  const [art, setArt] = useState<FolieDiagrammArt | ''>('');
  const r = useMemo(() => (text.trim() ? excelLesen(text, { titel, art: art || undefined }) : null), [text, titel, art]);
  // Kombi: erste Reihe Säulen (links), weitere Linien (rechts)
  const daten = useMemo(() => (r?.daten ? {
    ...r.daten, serien: r.daten.serien.map((s, i) => ({ ...s, ...(r.daten!.art === 'KOMBI' ? { typ: i === 0 ? 'saeulen' as const : 'linie' as const } : {}) })),
  } : null), [r]);
  const vorschau: VorschauDiagramm | null = daten ? {
    titel: daten.titel, art: daten.art, kategorien: daten.kategorien,
    serien: daten.serien.map((s, i) => ({ name: s.name, werte: s.werte, farbe: s.farbe ?? PALETTE[i % PALETTE.length], gestrichelt: false, typ: s.typ })),
  } : null;
  return (
    <Dialog open headerText="Aus Excel einfügen" onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {daten && <ZurFolie daten={daten} titel={daten.titel || 'Diagramm'} quelle="Diagramm-Baukasten (aus Excel)" text="Auf Folie" />}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <Text className="portal-muted portal-small">
        In Excel den Bereich markieren und kopieren (erste Zeile: Kopf mit den Namen der Reihen, erste Spalte: Kategorien, z. B. Monate),
        hier einfügen. Zahlen in deutscher Schreibweise (1.234,5). Das Diagramm kommt mit festen Werten (Stand heute) auf die Folie.
      </Text>
      <div className="portal-ew__zeile">
        <Input style={{ flex: '1 1 14rem' }} value={titel} maxlength={200} placeholder="Titel (sonst die erste Zelle)" onInput={(e) => setTitel(e.target.value)} />
        <Select style={{ width: '10rem' }} accessibleName="Darstellung" onChange={(e) => setArt(((e.detail.selectedOption as HTMLElement).dataset.a ?? '') as FolieDiagrammArt | '')}>
          <Option data-a="" selected={!art}>automatisch</Option>
          {(['SAEULEN', 'LINIE', 'KOMBI'] as const).map((a) => <Option key={a} data-a={a} selected={art === a}>{ART_TEXT[a]}</Option>)}
        </Select>
      </div>
      <TextArea rows={8} value={text} placeholder={'Monat\tUmsatz\tKosten\nJan\t1.200,50\t800\nFeb\t1.300\t750'} onInput={(e) => setText(e.target.value)} />
      {r?.fehler.map((f) => <MessageStrip key={f} design="Critical" hideCloseButton className="portal-ew__hinweis">{f}</MessageStrip>)}
      {r?.hinweise.map((f) => <MessageStrip key={f} design="Information" hideCloseButton className="portal-ew__hinweis">{f}</MessageStrip>)}
      {vorschau && <FolienDiagramm d={vorschau} breite={760} hoehe={360} />}
    </Dialog>
  );
}

