import { useEffect, useState } from 'react';
import { Button, Dialog, Link, ObjectStatus, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { VideoDialog } from '../components/HilfeVideos';
import { PdfDialog } from '../components/PdfDialog';
import { useHilfe } from '../hilfeKontext';
import { datumLang } from '../versionen';
import { neuigkeitPdfUrl, type Neuigkeit } from '../hilfe';
import { DIALOG_BREITE } from '../geraet';

/**
 * „Was ist neu“ (Glocke in der Kopfzeile): die Neuigkeiten des Benutzers, die neuen oben und markiert. Öffnet sich nach der
 * Anmeldung von selbst, wenn es etwas Neues gibt; was der Dialog gezeigt hat, gilt als gelesen (wie der Arbeitsvorrat).
 */
export function NeuigkeitenDialog({ onClose, onApp }: { onClose: () => void; onApp: (pfad: string) => void }) {
  const hilfe = useHilfe();
  // beim Öffnen festhalten, was neu war – die Markierung bleibt stehen, solange der Dialog offen ist
  const [neu] = useState(() => new Set(hilfe?.neu.map((n) => n.schluessel) ?? []));
  const [video, setVideo] = useState<string | null>(null);
  useEffect(() => { if (neu.size) hilfe?.gelesen([...neu]); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!hilfe) return null;
  const liste = hilfe.neuigkeiten.slice(0, Math.max(neu.size, 10));
  const videos = video ? hilfe.videosZurSeite(video) : [];
  return (
    <>
      <Dialog open headerText="Was ist neu" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
              footer={<FussLeiste endContent={<>
                <Button design="Transparent" onClick={() => onApp('/hilfe')}>Alle Neuigkeiten und Videos</Button>
                <Button design="Emphasized" onClick={onClose}>Schließen</Button>
              </>} />}>
        {!liste.length && <Text>Zurzeit gibt es keine Neuigkeiten.</Text>}
        <ul className="portal-neuigkeiten">
          {liste.map((n) => <NeuigkeitZeile key={n.schluessel} n={n} neu={neu.has(n.schluessel)}
                                             hatVideo={hilfe.videosZurSeite(n.pfad).length > 0}
                                             onApp={onApp} onVideo={() => setVideo(n.pfad)} />)}
        </ul>
      </Dialog>
      {video && videos.length > 0 && <VideoDialog videos={videos} onClose={() => setVideo(null)} />}
    </>
  );
}

/** eine Neuigkeit – auch in der App „Hilfe und Videos“ */
export function NeuigkeitZeile({ n, neu, hatVideo, onApp, onVideo }: {
  n: Neuigkeit; neu: boolean; hatVideo: boolean; onApp: (pfad: string) => void; onVideo: () => void;
}) {
  const [pdf, setPdf] = useState(false);
  return (
    <li className={neu ? 'portal-neuigkeiten__neu' : undefined}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Title level="H6">{n.titel}</Title>
        {neu && <ObjectStatus state="Information" inverted>neu</ObjectStatus>}
        {n.art === 'persoenlich' && <ObjectStatus state="None">für dich</ObjectStatus>}
        <Text className="portal-muted">{datumLang(n.datum)}{n.modul ? ` · ${n.modul}` : ''}</Text>
      </div>
      {n.text && <Text style={{ display: 'block', whiteSpace: 'pre-line', marginTop: '0.15rem' }}>{n.text}</Text>}
      {(n.pfad || hatVideo || n.pdf) && (
        <div style={{ display: 'flex', gap: '1rem', marginTop: '0.25rem' }}>
          {n.pfad && <Link onClick={(e) => { e.preventDefault(); onApp(n.pfad); }}>{n.art === 'persoenlich' ? 'Öffnen' : 'App öffnen'}</Link>}
          {hatVideo && <Link onClick={(e) => { e.preventDefault(); onVideo(); }}>Video ansehen</Link>}
          {n.pdf && n.id && <Link onClick={(e) => { e.preventDefault(); setPdf(true); }}>PDF öffnen</Link>}
        </div>
      )}
      {/* eigener Dialog mit Schließen statt neuem Tab: aus der installierten App gab es dort keinen Rückweg */}
      {pdf && n.id && <PdfDialog url={neuigkeitPdfUrl(n.id)} title={n.titel} filename={`${n.titel}.pdf`} onClose={() => setPdf(false)} />}
    </li>
  );
}
