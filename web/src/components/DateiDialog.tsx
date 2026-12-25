import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, MessageStrip, Text } from '@ui5/webcomponents-react';
import { dateinameAus } from '../dateiAnsicht';
import { DIALOG_BREITE } from '../geraet';
import { FussLeiste } from './DialogFuss';
import { alsPdf, dateiTeilen, download, kannTeilen, PdfDialog } from './PdfDialog';

interface Geladen { blobUrl: string; name: string; art: 'bild' | 'pdf' | 'seite' | 'andere' }

/** Foto, PDF oder andere Datei des Portals mit „Schließen“ – geöffnet über `dateiAnsehen` (web/src/dateiAnsicht.ts) */
export function DateiDialog({ url, titel, onClose }: { url: string; titel?: string; onClose: () => void }) {
  const [datei, setDatei] = useState<Geladen | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    let ende = false;
    let adresse: string | null = null;
    (async () => {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `Fehler ${r.status}`);
      const roh = await r.blob();
      const pdf = await alsPdf(roh);
      if (ende) return;
      adresse = URL.createObjectURL(pdf ?? roh);
      setDatei({
        blobUrl: adresse,
        name: dateinameAus(r.headers.get('content-disposition')) ?? (pdf ? 'Dokument.pdf' : roh.type === 'image/png' ? 'Bild.png' : roh.type.startsWith('image/') ? 'Bild.jpg' : 'Datei'),
        art: pdf ? 'pdf' : roh.type.startsWith('image/') ? 'bild' : /^text\/(html|plain)/.test(roh.type) ? 'seite' : 'andere',
      });
    })().catch((e) => { if (!ende) setFehler((e as Error).message); });
    return () => { ende = true; if (adresse) URL.revokeObjectURL(adresse); };
  }, [url]);

  const name = titel || datei?.name || 'Datei';
  if (datei?.art === 'pdf') return <PdfDialog url={datei.blobUrl} title={name} filename={datei.name} onClose={onClose} />;
  const lauf = (p: Promise<unknown>) => p.catch((e) => setFehler((e as Error).message));
  return createPortal(
    <Dialog open headerText={name} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              {kannTeilen() && <Button icon="share-2" disabled={!datei} onClick={() => datei && lauf(dateiTeilen(datei.blobUrl, datei.name, name))}>Teilen</Button>}
              <Button icon="download" disabled={!datei} onClick={() => datei && lauf(download(datei.blobUrl, datei.name))}>Herunterladen</Button>
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!datei && !fehler && <div style={{ textAlign: 'center', padding: '2rem' }}><BusyIndicator active delay={300} /></div>}
      {datei?.art === 'bild' && <img src={datei.blobUrl} alt={name} style={{ display: 'block', maxWidth: '100%', maxHeight: '75vh', margin: '0 auto' }} />}
      {/* sandbox: Skripte in gespeicherten Mails laufen nicht */}
      {datei?.art === 'seite' && <iframe title={name} src={datei.blobUrl} sandbox="" style={{ width: '100%', height: '75vh', border: 'none', background: '#fff' }} />}
      {datei?.art === 'andere' && <Text>Diese Datei lässt sich hier nicht anzeigen. Du kannst sie herunterladen{kannTeilen() ? ' oder teilen' : ''}.</Text>}
    </Dialog>,
    document.body,
  );
}
