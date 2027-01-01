import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { PdfDialog } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import { AUSHANG_PDF, datum, fehlerText, tourApi, type HalleAushang } from './api';
import { Karte } from './teile';

/**
 * Club-Tour – Aushang für die Halle (Reiter „Pflege“): A4-Blatt mit dem gültigen QR-Code als PDF öffnen, neuen Code vergeben.
 * Drucken, Teilen und Herunterladen übernimmt der PdfDialog – auch in der installierten App. Hier steht nur die Vorschau:
 * ein fertiges Bild (gezeichnet mit scripts/club-tour-aushang/), darüber der QR-Code.
 */
const BLATT = '/tennis/aushang/club-tour-halle.webp';
/** Platz des QR-Codes auf dem Blatt in mm (gleich in scripts/club-tour-aushang/aushang.cjs und aushangPdf in server/tour/halle.ts) */
const QR = { links: 20, oben: 98, breite: 68 };
const prozent = (x: number, von: number) => `${(x / von) * 100}%`;
const lage = { position: 'absolute', left: prozent(QR.links, 210), top: prozent(QR.oben, 297), width: prozent(QR.breite, 210) } as const;

export function PflegeHalle() {
  const [d, setD] = useState<HalleAushang | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState(false);
  const [offen, setOffen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const laden = useCallback(() => { tourApi.pflegeHalle().then((r) => { setD(r); setFehler(null); }).catch((e) => setFehler(`Der Aushang konnte nicht geladen werden: ${fehlerText(e)}`)); }, []);
  useEffect(laden, [laden]);
  const neu = () => {
    setFrage(false); setLaeuft(true);
    tourApi.pflegeHalleCode().then((r) => { setD(r); setFehler(null); toast('Neuer QR-Code vergeben'); }).catch((e) => setFehler(`Es wurde kein neuer Code vergeben: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <Karte titel="QR-Code für die Halle" zusatz="Aushang A4">
      <span className="tco-tour-leise">Wer den Code in der Halle scannt und bestätigt, bekommt 1 Trainingspunkt. Das geht nur, während die Halle gebucht ist oder Training läuft.</span>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {!d && !fehler && <BusyIndicator active delay={300} />}
      {d?.portal_fehlt && <MessageStrip design="Critical" hideCloseButton>Die Adresse des Portals ist in den Einstellungen nicht hinterlegt. Ohne sie gibt es keinen QR-Code.</MessageStrip>}
      {d && !d.portal_fehlt && !d.qr && <div><Button design="Emphasized" icon="qr-code" disabled={laeuft} onClick={neu}>QR-Code erzeugen</Button></div>}
      {d?.qr && <>
        <div style={{ position: 'relative', width: 'min(18rem, 100%)', aspectRatio: '210 / 297' }}>
          <img src={BLATT} alt="Vorschau des Aushangs: Gerade gespielt? Hol dir deinen Punkt!" style={{ width: '100%', display: 'block' }} />
          <img src={d.qr} alt="QR-Code" style={lage} />
        </div>
        <span className="tco-tour-leise tco-tour-klein">Code gültig seit {datum(d.seit!)}{d.von ? `, vergeben von ${d.von}` : ''}</span>
        <div className="tco-tour-zeile">
          <Button design="Emphasized" icon="pdf-attachment" onClick={() => setOffen(true)}>Drucken oder verschicken</Button>
          <Button disabled={laeuft} onClick={() => setFrage(true)}>Neuer Code</Button>
        </div>
      </>}
      <PdfDialog url={offen ? AUSHANG_PDF : null} title="Aushang Club-Tour" filename="Aushang_Club-Tour.pdf" onClose={() => setOffen(false)} />
      <ConfirmDialog open={frage} title="Neuen QR-Code vergeben" confirmText="Neuer Code" danger
                     text="Der Aushang, der jetzt in der Halle hängt, gilt danach nicht mehr. Drucke ihn neu und tausche ihn aus." onConfirm={neu} onCancel={() => setFrage(false)} />
    </Karte>
  );
}
