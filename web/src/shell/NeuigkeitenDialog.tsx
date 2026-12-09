import { useEffect, useState } from 'react';
import { Button, Dialog, Icon, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { HilfeZeile } from '../components/HilfeListe';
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
        <div className="portal-hl__liste">
          {liste.map((n) => <NeuigkeitZeile key={n.schluessel} n={n} neu={neu.has(n.schluessel)}
                                             hatVideo={hilfe.videosZurSeite(n.pfad).length > 0}
                                             onApp={onApp} onVideo={() => setVideo(n.pfad)} />)}
        </div>
      </Dialog>
      {video && videos.length > 0 && <VideoDialog videos={videos} onClose={() => setVideo(null)} />}
    </>
  );
}

/** eine Neuigkeit – auch in der App „Hilfe und Videos“; Format wie die Liste des Vereinskalenders (components/HilfeListe.tsx) */
export function NeuigkeitZeile({ n, neu, hatVideo, onApp, onVideo }: {
  n: Neuigkeit; neu: boolean; hatVideo: boolean; onApp: (pfad: string) => void; onVideo: () => void;
}) {
  const [pdf, setPdf] = useState(false);
  return (
    <>
      <HilfeZeile datum={n.datum} datumTitel={datumLang(n.datum)} neu={neu}
                  titel={n.titel}
                  status={<>
                    {neu && <ObjectStatus state="Information" inverted>neu</ObjectStatus>}
                    {n.art === 'persoenlich' && <ObjectStatus state="None">für dich</ObjectStatus>}
                  </>}
                  info={<>
                    {n.modul && <span><Icon name="product" className="portal-hl__ico" />{n.modul}</span>}
                    {n.art === 'app' && <span>neue App</span>}
                    {n.pdf && <span><Icon name="pdf-attachment" className="portal-hl__ico" />mit PDF</span>}
                  </>}
                  text={n.text || undefined}
                  aktionen={(n.pfad || hatVideo || (n.pdf && n.id)) ? <>
                    {n.pfad && <Button icon="action" design="Transparent" onClick={() => onApp(n.pfad)}>{n.art === 'persoenlich' ? 'Öffnen' : 'App öffnen'}</Button>}
                    {hatVideo && <Button icon="play" design="Transparent" onClick={onVideo}>Video ansehen</Button>}
                    {n.pdf && n.id && <Button icon="pdf-attachment" design="Transparent" onClick={() => setPdf(true)}>PDF öffnen</Button>}
                  </> : undefined} />
      {/* eigener Dialog mit Schließen statt neuem Tab: aus der installierten App gab es dort keinen Rückweg */}
      {pdf && n.id && <PdfDialog url={neuigkeitPdfUrl(n.id)} title={n.titel} filename={`${n.titel}.pdf`} onClose={() => setPdf(false)} />}
    </>
  );
}
