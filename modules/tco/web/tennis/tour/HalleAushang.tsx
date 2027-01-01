import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { druckFenster } from '@core/dateiAnsicht';
import { fehlerMelden } from '@core/fehler';
import { toast } from '@core/toast';
import { datum, fehlerText, tourApi, type HalleAushang } from './api';
import { Karte } from './teile';

/**
 * Club-Tour – Aushang für die Halle (Reiter „Pflege“): A4-Blatt mit dem gültigen QR-Code drucken, neuen Code vergeben.
 * Das Blatt ist ein fertiges Bild (gezeichnet mit scripts/club-tour-aushang/), nur der QR-Code liegt darüber.
 */
const BLATT = '/tennis/aushang/club-tour-halle.webp';
/** Platz des QR-Codes auf dem Blatt in mm (gleich in scripts/club-tour-aushang/aushang.cjs) */
const QR = { links: 20, oben: 98, breite: 68 };
const prozent = (x: number, von: number) => `${(x / von) * 100}%`;
const lage = { position: 'absolute', left: prozent(QR.links, 210), top: prozent(QR.oben, 297), width: prozent(QR.breite, 210) } as const;

function drucken(qr: string) {
  const w = druckFenster('width=820,height=1000');
  if (!w) { toast('Bitte Pop-ups für das Portal erlauben, um den Aushang zu drucken.'); return; }
  w.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Aushang Club-Tour</title>
    <style>@page{size:A4 portrait;margin:0}*{margin:0;padding:0}html,body{width:210mm;height:296.5mm;overflow:hidden}.b{position:relative;width:210mm;height:296.5mm;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .b img{position:absolute;left:0;top:0;width:210mm}.b img.q{left:${QR.links}mm;top:${QR.oben}mm;width:${QR.breite}mm}</style></head>
    <body><div class="b"><img src="${window.location.origin}${BLATT}" alt="Aushang Club-Tour"><img class="q" src="${qr}" alt="QR-Code"></div></body></html>`);
  w.document.close();
  // Drucken, sobald beide Bilder da sind – von hier aus angestoßen (ein Skript im Dokument ließe die Content-Security-Policy nicht zu)
  void Promise.all(Array.from(w.document.images).map((b) => b.decode().catch(fehlerMelden('Bild des Aushangs')))).then(() => window.setTimeout(() => w.print(), 200));
}

export function PflegeHalle() {
  const [d, setD] = useState<HalleAushang | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState(false);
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
          <Button design="Emphasized" icon="print" onClick={() => drucken(d.qr!)}>Aushang drucken</Button>
          <Button disabled={laeuft} onClick={() => setFrage(true)}>Neuer Code</Button>
        </div>
      </>}
      <ConfirmDialog open={frage} title="Neuen QR-Code vergeben" confirmText="Neuer Code" danger
                     text="Der Aushang, der jetzt in der Halle hängt, gilt danach nicht mehr. Drucke ihn neu und tausche ihn aus." onConfirm={neu} onCancel={() => setFrage(false)} />
    </Karte>
  );
}
