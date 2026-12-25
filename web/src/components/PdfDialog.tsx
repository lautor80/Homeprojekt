import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BREITE, istKlein, DIALOG_BREITE } from '../geraet';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import { createPortal } from 'react-dom';
import { alsAppGeoeffnet } from '../push';
import { kannPdfEinbetten, PdfAnzeige } from './PdfAnzeige';

/** Blob mit PDF-Inhalt („%PDF-“ in den ersten 1024 Bytes) als application/pdf; sonst null */
export async function alsPdf(b: Blob): Promise<Blob | null> {
  const kopf = new TextDecoder('latin1').decode(await b.slice(0, 1024).arrayBuffer());
  return kopf.includes('%PDF-') ? new Blob([b], { type: 'application/pdf' }) : null;
}

/** PDF von einer API-Adresse laden und als Blob-URL liefern */
export function usePdf(url: string | null) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let u: string | null = null;
    setBlobUrl(null);
    setError(null);
    fetch(url, { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) throw new Error(JSON.parse((await r.text()) || '{}').message ?? `Fehler ${r.status}`);
        return r.blob();
      })
      .then(async (b) => {
        // Server lieferte keinen PDF-Typ (z. B. application/octet-stream): ist der Inhalt ein PDF, als PDF anzeigen – sonst
        // zeigt der Browser im Rahmen nichts an und lädt eine namenlose Datei herunter
        const pdf = b.type.startsWith('application/pdf') ? b : await alsPdf(b);
        if (!pdf) throw new Error('Die Datei ist kein PDF und kann hier nicht angezeigt werden – bitte „Herunterladen“ verwenden.');
        u = URL.createObjectURL(pdf); setBlobUrl(u);
      })
      .catch((e) => setError(e.message));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [url]);
  return { blobUrl, error };
}

/** Datei aus einer API-Antwort herunterladen */
export async function download(url: string, filename: string) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(JSON.parse(t || '{}').message ?? `Fehler ${res.status}`);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/**
 * Teilen mit dem Gerät (Handy/Tablet): Teilen-Menü des Systems mit der PDF-Datei – dort stehen Drucken, Sichern in Dateien,
 * Mail usw. Nur wenn der Browser Dateien teilen kann (navigator.canShare).
 */
export function kannTeilen(): boolean {
  try {
    const n = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    return typeof n.share === 'function' && typeof n.canShare === 'function'
      && n.canShare({ files: [new File(['%PDF-'], 'x.pdf', { type: 'application/pdf' })] });
  } catch { return false; }
}

/** Datei einer Blob-Adresse über das Teilen-Menü des Geräts weitergeben; Abbrechen ist kein Fehler */
export async function dateiTeilen(blobUrl: string, filename: string, title: string): Promise<void> {
  const inhalt = await (await fetch(blobUrl)).blob();
  const datei = new File([inhalt], filename, { type: inhalt.type });
  try {
    await navigator.share({ files: [datei], title });
  } catch (e) { if ((e as Error).name !== 'AbortError') throw e; }
}

/** PDF der Blob-Adresse drucken: über den Rahmen im Dialog; geht das nicht (Handy, Sperre), in einem neuen Fenster öffnen */
export function pdfDrucken(rahmen: HTMLIFrameElement | null, blobUrl: string): void {
  try {
    const w = rahmen?.contentWindow;
    if (w) { w.focus(); w.print(); return; }
  } catch { /* fremder Inhalt oder kein Druck im Rahmen */ }
  window.open(blobUrl, '_blank');
}

/**
 * PDF in einem Dialog anzeigen – mit Drucken, Teilen (Handy), Herunterladen und Schließen, damit man aus der installierten
 * App nie in einer PDF-Ansicht ohne Rückweg landet; weitere Knöpfe über "actions"
 */
export function PdfDialog({ url, title, filename, actions, onClose }: {
  url: string | null; title: string; filename: string; actions?: ReactNode; onClose: () => void;
}) {
  const { blobUrl, error } = usePdf(url);
  const [dlError, setDlError] = useState<string | null>(null);
  const rahmen = useRef<HTMLIFrameElement>(null);
  const teilen = () => { if (blobUrl) dateiTeilen(blobUrl, filename, title).catch((e) => setDlError((e as Error).message)); };
  // installierte App am Handy: Drucken ginge nur über ein Fenster ohne Rückweg – dort steht es im Teilen-Menü des Geräts
  const ohneDrucken = alsAppGeoeffnet() && !kannPdfEinbetten();
  return createPortal(
    <Dialog open={!!url} headerText={title} onClose={onClose} resizable stretch={istKlein(BREITE.handy)}
            style={istKlein(BREITE.handy) ? undefined : { width: DIALOG_BREITE.XL, height: '88vh' }}
            footer={<FussLeiste endContent={<>
              {actions}
              {!ohneDrucken && <Button icon="print" disabled={!blobUrl} onClick={() => blobUrl && pdfDrucken(rahmen.current, blobUrl)}>Drucken</Button>}
              {kannTeilen() && <Button icon="share-2" disabled={!blobUrl} onClick={teilen}>Teilen</Button>}
              <Button icon="download" disabled={!url} onClick={() => url && download(url, filename).catch((e) => setDlError(e.message))}>Herunterladen</Button>
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {(error || dlError) && <MessageStrip design="Negative" hideCloseButton>{error ?? dlError}</MessageStrip>}
      {blobUrl && <PdfAnzeige rahmenRef={rahmen} title="PDF" src={blobUrl} style={{ width: '100%', height: '100%', border: 'none' }} />}
    </Dialog>,
    document.body,
  );
}
