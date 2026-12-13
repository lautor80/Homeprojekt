import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { MenuButton } from '@core/components/MenuButton';
import { PdfDialog } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import type { SbDaten } from '../../server/sport/spielbericht-logik';
import { SB } from './spielbericht-api';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Werkzeuge im Spielbericht (/tco/spielberichte/:id):
 *  - Erfassungsbogen (PDF zum Ausdrucken, nur Zahlen, Meldelisten, QR-Code zurück zu diesem Bericht)
 *  - Vorlage Erfassungsbogen / Handschriftlicher Bericht einlesen: je Knopf Auswahl „Kamera“ oder „Galerie / Datei“.
 *    Foto oder PDF (erste Seite) des Bogens (Erfassungsbogen oder beliebiger Bogen mit Namen) lesen – Texterkennung ohne KI,
 *    optional mit KI (nur wenn auf dem Server eingerichtet). Das Ergebnis landet ungesichert in der Maske; Hinweise
 *    zeigen, was geprüft oder von Hand eingetragen werden muss. „Rückgängig“ stellt den Stand vor dem Foto wieder her.
 *  - Für nuLiga kopieren + Lesezeichen: füllt die nuLiga-Ergebniserfassung im eigenen Browser (Speichern in nuLiga
 *    macht der Mensch).
 */
interface Hinweis { bereich: string; text: string }
interface Vorschlag {
  daten: SbDaten; hinweise: Hinweis[]; quelle: 'texterkennung' | 'ki' | 'nuliga'; text: string;
  erkannt: { einzel: number; doppel: number; spieler: number; saetze: number };
}

/** Foto im Browser drehen (EXIF) und verkleinern: längste Kante 2400 px, JPEG – reicht für die Texterkennung */
/** PDF unverändert als Data-URL (der Server liest die erste Seite) */
function pdfLesen(f: File): Promise<string> {
  return new Promise((ok, err) => {
    if (f.size > 18 * 1024 * 1024) { err(new Error(`„${f.name}“ ist zu groß (höchstens 18 MB).`)); return; }
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^;]*;/, 'data:application/pdf;'));
    r.onerror = () => err(new Error(`„${f.name}“ konnte nicht gelesen werden.`));
    r.readAsDataURL(f);
  });
}
const istPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

function fotoVorbereiten(f: File): Promise<string> {
  return new Promise((ok, err) => {
    if (!f.type.startsWith('image/')) { err(new Error(`„${f.name}“ ist weder ein Foto noch ein PDF.`)); return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const faktor = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * faktor));
      c.height = Math.max(1, Math.round(img.naturalHeight * faktor));
      const ctx = c.getContext('2d');
      if (!ctx) { err(new Error('Das Foto konnte nicht verarbeitet werden.')); return; }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = () => { URL.revokeObjectURL(url); err(new Error(`„${f.name}“ konnte nicht gelesen werden (Format nicht unterstützt?).`)); };
    img.src = url;
  });
}

const QUELLE = { texterkennung: 'Texterkennung', ki: 'KI', nuliga: 'nuLiga' } as const;

/** Meldung nach dem Übernehmen (Foto oder KI): was übernommen wurde, Hinweise zum Prüfen, „Rückgängig“ */
function VorschlagMeldung({ v, onClose, onRueckgaengig }: { v: Vorschlag; onClose: () => void; onRueckgaengig: () => void }) {
  const e = v.erkannt;
  return (
    <MessageStrip design={v.hinweise.length ? 'Critical' : 'Positive'} onClose={onClose} style={{ marginTop: '0.5rem' }}>
      <div>
        <b>{QUELLE[v.quelle]}:</b> {e.einzel} Einzel, {e.doppel} Doppel, {e.spieler} Spieler und {e.saetze} Ergebnisse übernommen
        {' '}– noch nicht gesichert. Bitte jede Zeile mit dem Bogen vergleichen.
      </div>
      {v.hinweise.length > 0 && (
        <ul style={{ margin: '0.35rem 0 0.35rem 1.1rem', padding: 0 }}>
          {v.hinweise.map((h, i) => <li key={i}><b>{h.bereich}:</b> {h.text}</li>)}
        </ul>
      )}
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <Button design="Transparent" icon="undo" onClick={onRueckgaengig}>Rückgängig</Button>
        <details><summary className="portal-small">gelesener Text</summary>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem', maxHeight: '14rem', overflow: 'auto' }}>{v.text}</pre>
        </details>
      </div>
    </MessageStrip>
  );
}

export function FotoUebernehmen({ id, daten, ki, gesperrt, onUebernehmen }: {
  id: string; daten: SbDaten; ki: boolean; gesperrt: boolean; onUebernehmen: (d: SbDaten) => void;
}) {
  const datei = useRef<HTMLInputElement>(null);
  const kamera = useRef<HTMLInputElement>(null);
  const mitKi = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [bogen, setBogen] = useState(false);
  const [ergebnis, setErgebnis] = useState<{ v: Vorschlag; vorher: SbDaten } | null>(null);

  const waehlen = (k: boolean, quelle: 'kamera' | 'datei') => {
    mitKi.current = k;
    (quelle === 'kamera' ? kamera : datei).current?.click();
  };
  const quellen = (k: boolean) => [
    { text: 'Kamera', icon: 'camera', onClick: () => waehlen(k, 'kamera') },
    { text: 'Galerie / Datei', icon: 'attachment-photo', onClick: () => waehlen(k, 'datei') },
  ];
  async function lesen(f: File) {
    setFehler(null); setErgebnis(null);
    try {
      setBusy(istPdf(f) ? 'PDF wird hochgeladen …' : 'Foto wird vorbereitet …');
      const bild = istPdf(f) ? await pdfLesen(f) : await fotoVorbereiten(f);
      const ki2 = mitKi.current;
      setBusy(ki2 ? 'Die KI liest den Spielbericht (bis zu einer Minute) …' : 'Texterkennung läuft in mehreren Durchgängen (etwa 10–30 Sekunden) …');
      const v = await api.post<Vorschlag>(`${SB}/${id}/foto`, { bild, ki: ki2, daten });
      setErgebnis({ v, vorher: daten });
      onUebernehmen(v.daten);
      toast(`Aus ${istPdf(f) ? 'dem PDF' : 'dem Foto'} übernommen – bitte prüfen und sichern.`, 6000);
    } catch (e) {
      setFehler((e as Error).message);
    } finally {
      setBusy(null);
      if (datei.current) datei.current.value = '';
      if (kamera.current) kamera.current.value = '';
    }
  }

  return (
    <div>
      {/* Kamera: capture öffnet direkt die Kamera. Galerie / Datei: ohne capture – Fotomediathek, Dateien und PDF
          (Android bietet bei gemischtem accept sonst oft keine Kamera an, deshalb zwei getrennte Felder) */}
      <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={(ev) => { const f = ev.target.files?.[0]; if (f) lesen(f); }} />
      <input ref={datei} type="file" accept="image/*,application/pdf,.pdf" hidden onChange={(ev) => { const f = ev.target.files?.[0]; if (f) lesen(f); }} />
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <span title="Ausgefüllten Erfassungsbogen fotografieren oder Bild/PDF hochladen (Texterkennung im Portal, ohne KI)">
          <MenuButton text="Vorlage Erfassungsbogen" icon="camera" disabled={gesperrt || !!busy} items={quellen(false)} />
        </span>
        {ki && (
          <span title="Handschriftlichen Bericht fotografieren oder Bild/PDF hochladen – Foto und Meldelisten-Namen gehen an die KI (Anthropic)">
            <MenuButton text="Handschriftlicher Bericht einlesen" icon="lightbulb" design="Transparent" disabled={gesperrt || !!busy} items={quellen(true)} />
          </span>
        )}
        <Button icon="print" design="Transparent" onClick={() => setBogen(true)}
                tooltip="Bogen zum Ausdrucken – nur Zahlen, wird vom Foto am sichersten gelesen">Erfassungsbogen</Button>
      </div>
      {bogen && <PdfDialog url={`${SB}/${id}/bogen?format=${daten.format}`} title="Erfassungsbogen" filename={`Erfassungsbogen ${id}.pdf`} onClose={() => setBogen(false)} />}
      {busy && <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.5rem' }}><BusyIndicator active size="S" /><Text>{busy}</Text></div>}
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginTop: '0.5rem' }}>{fehler}</MessageStrip>}
      {ergebnis && <VorschlagMeldung v={ergebnis.v} onClose={() => setErgebnis(null)} onRueckgaengig={() => { onUebernehmen(ergebnis.vorher); setErgebnis(null); }} />}
    </div>
  );
}

/** „Für nuLiga kopieren“ und Einrichtung des Lesezeichens */
export function NuligaUebertragung({ id, bereit, grund }: { id: string; bereit: boolean; grund: string | null }) {
  const [offen, setOffen] = useState(false);
  const kopieren = async () => {
    try {
      const d = await api.get<unknown>(`${SB}/${id}/nuliga`);
      await navigator.clipboard.writeText(JSON.stringify(d));
      toast('Spielbericht kopiert – jetzt in nuLiga „erfassen“ öffnen und das Lesezeichen anklicken.', 8000);
    } catch (e) {
      toast((e as Error).message || 'Die Zwischenablage ist nicht erreichbar.', 8000);
    }
  };
  return (
    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
      <Button icon="copy" disabled={!bereit} onClick={kopieren} tooltip={grund ?? 'Spieler und Ergebnisse für das nuLiga-Lesezeichen kopieren'}>Für nuLiga kopieren</Button>
      <Button icon="bookmark" design="Transparent" onClick={() => setOffen(true)}>nuLiga-Lesezeichen einrichten</Button>
      {grund && <Text className="portal-muted portal-small">{grund}</Text>}
      {offen && <LesezeichenDialog onClose={() => setOffen(false)} />}
    </div>
  );
}

function LesezeichenDialog({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => { api.get<{ url: string }>(`${SB}/nuliga/lesezeichen`).then((x) => setUrl(x.url)).catch((e) => setFehler(e.message)); }, []);
  // React setzt keine javascript:-Adressen – deshalb direkt am Element
  useEffect(() => { if (url && link.current) link.current.setAttribute('href', url); }, [url]);
  const kopieren = () => url && navigator.clipboard.writeText(url).then(() => toast('Lesezeichen-Code kopiert.')).catch(() => setFehler('Die Zwischenablage ist nicht erreichbar.'));
  return createPortal(
    <Dialog open headerText="nuLiga-Lesezeichen einrichten" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      <ol style={{ lineHeight: 1.55, paddingLeft: '1.2rem' }}>
        <li>Lesezeichenleiste einblenden (Strg+Umschalt+B) und diesen Knopf hineinziehen:{' '}
          {url
            ? <a ref={link} className="portal-spb__lesezeichen" onClick={(e) => e.preventDefault()} draggable>Spielbericht in nuLiga einfügen</a>
            : <BusyIndicator active size="S" />}
          <br /><Text className="portal-muted portal-small">Geht das Ziehen nicht (z. B. am Handy): <Button design="Transparent" icon="copy" disabled={!url} onClick={kopieren}>Code kopieren</Button> und als Adresse eines neuen Lesezeichens einfügen.</Text>
        </li>
        <li>Im Spielbericht <b>sichern</b>, dann <b>Für nuLiga kopieren</b>.</li>
        <li>In nuLiga (stb.liga.nu) anmelden, <b>Ergebniserfassung</b> → Mannschaft und Zeitraum wählen → bei der Begegnung <b>erfassen</b>.</li>
        <li>Lesezeichen anklicken. Der Browser fragt beim ersten Mal, ob die Seite die Zwischenablage lesen darf – erlauben (sonst erscheint ein Feld zum Einfügen mit Strg+V).</li>
        <li>Die Meldung zeigt, was eingetragen wurde und was zu prüfen ist. In nuLiga <b>Weiter</b> → Kontrollseite prüfen → <b>Speichern</b>.</li>
      </ol>
      <Text className="portal-muted portal-small">
        Das Lesezeichen läuft nur im eigenen Browser; das Portal kennt kein nuLiga-Kennwort und speichert nichts in nuLiga.
        Spieler werden über die Meldeposition gewählt und am Namen gegengeprüft. Oberschiedsrichter und Bemerkungen bitte in nuLiga selbst eintragen.
      </Text>
    </Dialog>,
    document.body,
  );
}
