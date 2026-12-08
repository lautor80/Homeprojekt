import { useState } from 'react';
import { Button, Dialog, List, ListItemStandard, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import './hilfe.css';
import { useHilfe } from '../hilfeKontext';
import type { HilfeVideo } from '../hilfe';
import { DIALOG_BREITE } from '../geraet';

export const videoUrl = (id: number) => `/api/hilfe/videos/${id}/datei`;

/** Erklärvideo abspielen; bei mehreren Videos steht darunter die Auswahl */
export function VideoDialog({ videos, start, titel, onClose }: { videos: HilfeVideo[]; start?: number; titel?: string; onClose: () => void }) {
  const [id, setId] = useState(start ?? videos[0]?.id);
  const v = videos.find((x) => x.id === id) ?? videos[0];
  return (
    <Dialog open headerText={titel ?? v?.titel ?? 'Hilfe'} onClose={onClose} style={{ width: DIALOG_BREITE.XL }} className="portal-hilfe-dialog"
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {v && (
        <>
          {/* key: neues Video → Player von vorn */}
          <video key={v.id} className="portal-hilfe-video" src={videoUrl(v.id)} controls autoPlay playsInline preload="metadata" />
          {titel && <Text style={{ display: 'block', fontWeight: 'bold', marginTop: '0.5rem' }}>{v.titel}</Text>}
          {v.beschreibung && <Text style={{ display: 'block', marginTop: '0.25rem', whiteSpace: 'pre-line' }}>{v.beschreibung}</Text>}
        </>
      )}
      {videos.length > 1 && (
        <List headerText="Weitere Videos" style={{ marginTop: '0.75rem' }} selectionMode="Single"
              onItemClick={(e) => setId(Number((e.detail.item as HTMLElement).dataset.id))}>
          {videos.map((x) => <ListItemStandard key={x.id} data-id={x.id} icon="video" selected={x.id === v?.id} description={x.beschreibung.split('\n')[0]}>{x.titel}</ListItemStandard>)}
        </List>
      )}
    </Dialog>
  );
}

/**
 * Knopf „Hilfe“ im Kopf jeder App (AppPage): erscheint nur, wenn es zur App der Seite Erklärvideos gibt.
 * null, solange keine da sind – die App braucht dafür nichts zu tun.
 */
export function useHilfeKnopf() {
  const hilfe = useHilfe();
  const videos = hilfe?.videosZurSeite(window.location.pathname) ?? [];
  return videos.length ? <HilfeKnopf videos={videos} /> : null;
}

/** ein Element (kein Fragment): die Werkzeugleiste der Seite macht aus jedem Teil eines Fragments einen eigenen Eintrag */
function HilfeKnopf({ videos }: { videos: HilfeVideo[] }) {
  const [offen, setOffen] = useState(false);
  return (
    <span>
      <Button icon="sys-help" design="Transparent" tooltip={`Hilfe: ${videos.length === 1 ? 'Erklärvideo' : `${videos.length} Erklärvideos`} zu dieser App`}
              accessibleName="Hilfe und Erklärvideos" onClick={() => setOffen(true)}>Hilfe</Button>
      {offen && <VideoDialog videos={videos} titel={videos.length > 1 ? 'Hilfe zu dieser App' : undefined} onClose={() => setOffen(false)} />}
    </span>
  );
}
