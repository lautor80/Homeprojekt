import { useState } from 'react';
import { Button, Dialog, List, ListItemStandard, MessageStrip, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import { PdfDialog } from './PdfDialog';
import './hilfe.css';
import { useHilfe } from '../hilfeKontext';
import { appAdresse } from '../appAdresse';
import { hinweisSchluessel, type HilfeVideo } from '../hilfe';
import type { KapitelKopf } from '../handbuch';
import { HandbuchDialog } from './Handbuch';
import { DIALOG_BREITE } from '../geraet';

export const videoUrl = (id: number) => `/api/hilfe/videos/${id}/datei`;
export const anleitungUrl = (id: number) => `/api/hilfe/videos/${id}/anleitung`;

/**
 * Anleitung (PDF) in einem eigenen Dialog (PdfDialog) mit Drucken, Teilen, Herunterladen und Schließen – nicht im neuen Tab:
 * aus der installierten App landete man dort im Vollbild ohne Rückweg. Liegt über dem Video; Schließen führt dorthin zurück.
 */
export function AnleitungDialog({ v, onClose }: { v: HilfeVideo; onClose: () => void }) {
  // Vereinsdokument (Satzung …): Titel ohne „Anleitung:“
  return <PdfDialog url={anleitungUrl(v.id)} title={v.art === 'dokument' ? v.titel : `Anleitung: ${v.titel}`} filename={v.anleitung_name || `${v.titel}.pdf`} onClose={onClose} />;
}

/** Knopf „Anleitung (PDF)“: öffnet die Anleitung getrennt vom Video in ihrem eigenen Dialog */
export function AnleitungKnopf({ v, design = 'Default', text = 'Anleitung (PDF)' }: { v: HilfeVideo; design?: 'Default' | 'Transparent' | 'Emphasized'; text?: string }) {
  const [offen, setOffen] = useState(false);
  if (!v.pdf) return null;
  return (
    <>
      <Button icon="pdf-attachment" design={design} onClick={(e) => { e.stopPropagation(); setOffen(true); }}>{text}</Button>
      {offen && <AnleitungDialog v={v} onClose={() => setOffen(false)} />}
    </>
  );
}

/** Was ein Eintrag enthält, für Listen: „Video“, „PDF“ oder „Video und PDF“ */
export const inhaltText = (v: HilfeVideo) => (v.datei && v.pdf ? 'Video und Anleitung (PDF)' : v.datei ? 'Video' : 'Anleitung (PDF)');

/**
 * Erklärvideo abspielen; bei mehreren Videos steht darunter die Auswahl. Die Anleitung (PDF) ist davon getrennt: Knopf im Fuß,
 * sie öffnet sich in ihrem eigenen Dialog.
 */
export function VideoDialog({ videos, start, titel, onClose }: { videos: HilfeVideo[]; start?: number; titel?: string; onClose: () => void }) {
  const [id, setId] = useState(start ?? videos[0]?.id);
  const v = videos.find((x) => x.id === id) ?? videos[0];
  return (
    <Dialog open headerText={titel ?? v?.titel ?? 'Hilfe'} onClose={onClose} style={{ width: DIALOG_BREITE.XL }} className="portal-hilfe-dialog"
            footer={<FussLeiste endContent={<>{v && <AnleitungKnopf key={v.id} v={v} />}<Button design="Emphasized" onClick={onClose}>Schließen</Button></>} />}>
      {v && (
        <>
          {/* key: neues Video → Player von vorn */}
          {v.datei && <video key={v.id} className="portal-hilfe-video" src={videoUrl(v.id)} controls autoPlay playsInline preload="metadata" />}
          {(titel || !v.datei) && <Text style={{ display: 'block', fontWeight: 'bold', marginTop: '0.5rem' }}>{v.titel}</Text>}
          {v.beschreibung && <Text style={{ display: 'block', marginTop: '0.25rem', whiteSpace: 'pre-line' }}>{v.beschreibung}</Text>}
          {v.pdf && !v.datei && <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>Zu diesem Eintrag gibt es nur eine Anleitung (PDF) – unten öffnen.</Text>}
        </>
      )}
      {videos.length > 1 && (
        <List headerText="Weitere Hilfe" style={{ marginTop: '0.75rem' }} selectionMode="Single"
              onItemClick={(e) => setId(Number((e.detail.item as HTMLElement).dataset.id))}>
          {videos.map((x) => <ListItemStandard key={x.id} data-id={x.id} icon={x.datei ? 'video' : 'pdf-attachment'} selected={x.id === v?.id}
                                                description={x.beschreibung.split('\n')[0] || inhaltText(x)}>{x.titel}</ListItemStandard>)}
        </List>
      )}
    </Dialog>
  );
}

/**
 * Hilfe zur App einer Seite: das Kapitel des Anwenderhandbuchs (mit „Erklärvideo ansehen“, wenn es eins gibt), sonst die
 * Erklärvideos. Gemeinsam für den Knopf „Hilfe“ der App und das Fragezeichen der Kopfzeile.
 */
export function HilfeZurSeite({ kapitel, videos, onClose }: { kapitel: KapitelKopf | null; videos: HilfeVideo[]; onClose: () => void }) {
  const [video, setVideo] = useState(!kapitel);
  if (kapitel && !video) return <HandbuchDialog kapitel={kapitel} videos={videos} onVideo={() => setVideo(true)} onClose={onClose} />;
  // aus dem Kapitel geöffnet: Schließen führt dorthin zurück
  return <VideoDialog videos={videos} titel={videos.length > 1 ? 'Hilfe zu dieser App' : undefined} onClose={kapitel ? () => setVideo(false) : onClose} />;
}

/**
 * Knopf „Hilfe“ im Kopf jeder App (AppPage): erscheint nur, wenn es zur App der Seite ein Kapitel im Anwenderhandbuch oder
 * Erklärvideos gibt. null, solange nichts da ist – die App braucht dafür nichts zu tun.
 */
export function useHilfeKnopf() {
  const hilfe = useHilfe();
  const seite = appAdresse(window.location.pathname);
  const videos = hilfe?.videosZurSeite(seite) ?? [];
  const kapitel = hilfe?.kapitelZurSeite(seite) ?? null;
  return videos.length || kapitel ? <HilfeKnopf videos={videos} kapitel={kapitel} data-hilfe /> : null;
}

/** ein Element (kein Fragment): die Werkzeugleiste der Seite macht aus jedem Teil eines Fragments einen eigenen Eintrag */
function HilfeKnopf({ videos, kapitel }: { videos: HilfeVideo[]; kapitel: KapitelKopf | null; 'data-hilfe'?: boolean }) {
  const [offen, setOffen] = useState(false);
  return (
    <span>
      <Button icon="sys-help" design="Transparent" tooltip={`Hilfe zu dieser App: ${[kapitel ? 'Handbuch' : null, ...videos.map(inhaltText)].filter(Boolean).join(', ')}`}
              accessibleName="Hilfe und Erklärvideos" onClick={() => setOffen(true)}>Hilfe</Button>
      {offen && <HilfeZurSeite kapitel={kapitel} videos={videos} onClose={() => setOffen(false)} />}
    </span>
  );
}

/**
 * Hinweis beim ersten Öffnen einer App, zu der es Hilfe gibt (AppPage): einmal je Benutzer und App, danach nur noch der Knopf
 * „Hilfe“. Ansehen oder Schließen merkt ihn (core.neuigkeiten_gelesen). In Browsertests (navigator.webdriver) nicht.
 */
export function HilfeHinweis() {
  const hilfe = useHilfe();
  const [offen, setOffen] = useState<HilfeVideo[] | null>(null);
  const [pdf, setPdf] = useState<HilfeVideo | null>(null);
  const h = hilfe && !navigator.webdriver ? hilfe.hinweis(appAdresse(window.location.pathname)) : null;
  if (!h && !offen && !pdf) return null;
  const erledigt = () => h && hilfe?.gelesen([hinweisSchluessel(h.app)]);
  const mitVideo = h?.videos.some((v) => v.datei);
  return (
    <>
      {h && (
        <MessageStrip design="Information" className="portal-hilfe-hinweis" onClose={erledigt}>
          <span className="portal-hilfe-hinweis__text">
            Neu hier? Zu „{hilfe!.appText(h.app)}“ gibt es {mitVideo ? 'ein kurzes Erklärvideo' : 'eine Anleitung'} – Schritt für Schritt erklärt.
          </span>
          <Button design="Emphasized" icon={mitVideo ? 'play' : 'pdf-attachment'} onClick={() => { if (mitVideo) setOffen(h.videos); else setPdf(h.videos.find((v) => v.pdf) ?? null); erledigt(); }}>
            {mitVideo ? 'Video ansehen' : 'Anleitung öffnen'}
          </Button>
        </MessageStrip>
      )}
      {offen && <VideoDialog videos={offen} titel={offen.length > 1 ? 'Hilfe zu dieser App' : undefined} onClose={() => setOffen(null)} />}
      {pdf && <AnleitungDialog v={pdf} onClose={() => setPdf(null)} />}
    </>
  );
}
