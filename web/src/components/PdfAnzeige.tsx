import { useEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from 'react';
import { Button, Text } from '@ui5/webcomponents-react';
import { nachgeladen } from '../nachladen';
import { alsAppGeoeffnet } from '../push';

/**
 * PDF-Anzeige für alle Vorschauen im Portal (12.12.2026): Am Rechner zeigt der Browser das PDF selbst im Rahmen (Suchen,
 * Drucken, Zoom wie gewohnt). Handys und Tablets können eingebettete PDFs nicht oder nur mit der ersten Seite zeigen –
 * Chrome auf Android blendet nur Dateiname und „Öffnen“ ein. Dort zeichnet pdf.js die Seiten selbst untereinander,
 * in der Breite des Bereichs, mit Zoom und „Öffnen“ für den Gerätebetrachter.
 *
 * pdf.js wird erst geladen, wenn es gebraucht wird (eigenes Paket, nicht im Startpaket).
 */

/** Kann der Browser PDFs eingebettet anzeigen? Nein bei pdfViewerEnabled=false (Android) und bei Touch-Geräten (iOS: nur Seite 1) */
export function kannPdfEinbetten(): boolean {
  if (typeof window === 'undefined') return true;
  const n = navigator as Navigator & { pdfViewerEnabled?: boolean };
  if (n.pdfViewerEnabled === false) return false;
  return !(window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(any-pointer: fine)').matches);
}

/**
 * Start der Browser-Anzeige (01.01.2027): ohne Miniaturansicht, Seite in voller Breite des Rahmens. Sonst merkt sich der Browser die
 * zuletzt offene Seitenleiste und vom Beleg bleibt im schmalen Rahmen kaum etwas lesbar. Chrome/Edge und Firefox kennen verschiedene Angaben.
 */
export function pdfAdresse(src: string, browser = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  if (src.includes('#')) return src;
  return `${src}#${/firefox/i.test(browser) ? 'pagemode=none&zoom=page-width' : 'navpanes=0&view=FitH'}`;
}

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
function pdfjsLaden(): Promise<PdfJs> {
  // über nachgeladen(): fehlt das Paket nach einem Update, lädt die Seite einmal neu (nachladen.ts)
  pdfjs ??= nachgeladen(() => Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  // fehlgeschlagenes Laden nicht merken – beim nächsten Öffnen erneut versuchen
  pdfjs.catch(() => { pdfjs = null; });
  return pdfjs;
}

export function PdfAnzeige({ src, title, style, rahmenRef, nativ }: {
  /** Blob-Adresse (oder Portal-Adresse) des PDFs */
  src: string;
  title: string;
  /** Größe wie bisher beim Rahmen (width/height/flex/minHeight/border) */
  style?: CSSProperties;
  /** Rahmen fürs Drucken am Rechner (pdfDrucken); bei gezeichneten Seiten null */
  rahmenRef?: Ref<HTMLIFrameElement>;
  /** Tests/Sonderfälle: Darstellung erzwingen */
  nativ?: boolean;
}) {
  const [einbetten] = useState(() => nativ ?? kannPdfEinbetten());
  if (einbetten) return <iframe ref={rahmenRef} title={title} src={pdfAdresse(src)} style={style} />;
  return <PdfSeiten src={src} title={title} style={style} />;
}

const MAX_ZOOM = 3, MIN_ZOOM = 0.5;

/** Seiten mit pdf.js zeichnen: Platzhalter in Seitengröße, gezeichnet wird, was in Sicht kommt */
function PdfSeiten({ src, title, style }: { src: string; title: string; style?: CSSProperties }) {
  const bereich = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<import('pdfjs-dist').PDFDocumentProxy | null>(null);
  const [seiten, setSeiten] = useState<{ b: number; h: number }[]>([]);
  const [breite, setBreite] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    let ende = false;
    const halter: { aufgabe: import('pdfjs-dist').PDFDocumentLoadingTask | null } = { aufgabe: null };
    setDoc(null); setSeiten([]); setFehler(null);
    (async () => {
      const lib = await pdfjsLaden();
      const daten = new Uint8Array(await (await fetch(src)).arrayBuffer());
      if (ende) return;
      halter.aufgabe = lib.getDocument({ data: daten, useWasm: false });
      const geladen = await halter.aufgabe.promise;
      const masse = [];
      for (let i = 1; i <= geladen.numPages; i++) {
        const v = (await geladen.getPage(i)).getViewport({ scale: 1 });
        masse.push({ b: v.width, h: v.height });
      }
      if (ende) return;
      setSeiten(masse); setDoc(geladen);
    })().catch((e) => { if (!ende) setFehler((e as Error).message || 'PDF kann nicht angezeigt werden'); });
    return () => { ende = true; void halter.aufgabe?.destroy(); };
  }, [src]);

  useEffect(() => {
    const el = bereich.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBreite(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rahmen: CSSProperties = { overflow: 'auto', background: 'var(--sapBackgroundColor)', WebkitOverflowScrolling: 'touch', ...style, display: 'flex', flexDirection: 'column' };
  return (
    <div style={rahmen} role="document" aria-label={title} className="portal-pdf">
      <div className="portal-pdf__leiste">
        <Text className="portal-small">{doc ? `${doc.numPages} Seite${doc.numPages === 1 ? '' : 'n'}` : fehler ? '' : 'PDF wird aufbereitet …'}</Text>
        <span style={{ flex: 1 }} />
        <Button design="Transparent" icon="zoom-out" tooltip="Verkleinern" accessibleName="Verkleinern" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z / 1.25))} />
        <Button design="Transparent" icon="zoom-in" tooltip="Vergrößern" accessibleName="Vergrößern" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.25))} />
        {/* nicht in der installierten App: Das neue Fenster hätte dort kein Zurück (web/src/dateiAnsicht.ts) */}
        {!alsAppGeoeffnet() && <Button design="Transparent" icon="action" tooltip="Im Gerät öffnen" accessibleName="Im Gerät öffnen" onClick={() => window.open(src, '_blank')} />}
      </div>
      <div ref={bereich} className="portal-pdf__seiten">
        {fehler && <Text>PDF kann hier nicht gezeichnet werden ({fehler}) – bitte {alsAppGeoeffnet() ? 'herunterladen' : '„Im Gerät öffnen“ verwenden'}.</Text>}
        {doc && breite > 0 && seiten.map((s, i) => (
          <PdfSeite key={`${i}-${zoom}`} doc={doc} nr={i + 1} breite={Math.max(120, (breite - 16) * zoom)} hoehe={((breite - 16) * zoom * s.h) / s.b} wurzel={bereich} />
        ))}
      </div>
    </div>
  );
}

function PdfSeite({ doc, nr, breite, hoehe, wurzel }: {
  doc: import('pdfjs-dist').PDFDocumentProxy; nr: number; breite: number; hoehe: number; wurzel: RefObject<HTMLDivElement | null>;
}) {
  const leinwand = useRef<HTMLCanvasElement>(null);
  const [sichtbar, setSichtbar] = useState(nr <= 2);

  useEffect(() => {
    if (sichtbar || !leinwand.current) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSichtbar(true); }, { root: wurzel.current, rootMargin: '600px 0px' });
    io.observe(leinwand.current);
    return () => io.disconnect();
  }, [sichtbar, wurzel]);

  useEffect(() => {
    if (!sichtbar) return;
    let aufgabe: { cancel: () => void } | null = null;
    let ende = false;
    void doc.getPage(nr).then((seite) => {
      const c = leinwand.current;
      if (ende || !c) return;
      const basis = seite.getViewport({ scale: 1 });
      // scharf auf hochauflösenden Displays, aber begrenzt (Speicher auf dem Handy)
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const scale = Math.min((breite / basis.width) * dpr, 4096 / basis.width);
      const v = seite.getViewport({ scale });
      c.width = Math.floor(v.width); c.height = Math.floor(v.height);
      const r = seite.render({ canvas: c, viewport: v });
      aufgabe = r;
      r.promise.catch(() => { /* abgebrochen */ });
    }).catch(() => { /* Dokument geschlossen */ });
    return () => { ende = true; aufgabe?.cancel(); };
  }, [sichtbar, doc, nr, breite]);

  return <canvas ref={leinwand} aria-label={`Seite ${nr}`} className="portal-pdf__seite" style={{ width: breite, height: hoehe }} />;
}
