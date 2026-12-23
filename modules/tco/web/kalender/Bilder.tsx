import { useEffect, useState } from 'react';
import { api } from '@core/api';
import { AnlagenRahmen } from '@core/components/AnlagenRahmen';
import { fehlerMelden } from '@core/fehler';
import { dateienLesen } from '../vorstand/AnlageAblage';
import { TCO } from '../util';

/**
 * Vereinskalender – Bilder zur Veranstaltung (server/kalender/bilder.ts): liegen in Immich, je Veranstaltung ein Album.
 * Jedes Bild geht einzeln hoch, damit ein Fehler nicht alle trifft und die Aufrufe klein bleiben.
 */
interface Bild { id: number; dateiname: string; groesse: number | null; von: string; am: string; entfernen: boolean }

export function EventBilder({ id, titel, pflege }: { id: number; titel: string; pflege: boolean }) {
  const [d, setD] = useState<{ eingerichtet: boolean; bilder: Bild[] } | null>(null);
  const B = `${TCO}/kalender/${id}/bilder`;
  const laden = () => api.get<{ eingerichtet: boolean; bilder: Bild[] }>(B).then(setD);
  useEffect(() => { laden().catch(fehlerMelden('Bilder')); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function hochladen(files: File[]) {
    let neu = 0, schon = 0;
    const fehler: string[] = [];
    for (const f of files) {
      try {
        const [datei] = await dateienLesen([f]);
        const r = await api.post<{ neu: boolean }>(B, datei);
        if (r.neu) neu++; else schon++;
      } catch (e) { fehler.push(`${f.name}: ${(e as Error).message}`); }
    }
    await laden();
    const text = [
      neu ? `${neu} ${neu === 1 ? 'Bild' : 'Bilder'} hochgeladen.` : '',
      schon ? `${schon} schon vorhanden.` : '',
      fehler.length ? `${fehler.length} nicht hochgeladen – ${fehler.slice(0, 3).join(' · ')}${fehler.length > 3 ? ' …' : ''}` : '',
    ].filter(Boolean).join(' ');
    if (fehler.length) throw new Error(text);
    return text;
  }

  if (!d || (!d.eingerichtet && !d.bilder.length)) {
    return d && pflege ? <span className="portal-muted portal-small">Bilder zur Veranstaltung: erst möglich, wenn Immich eingerichtet ist (Administration → Schnittstellen → Immich).</span> : null;
  }
  return (
    <AnlagenRahmen titel="Bilder" ablageTitel={`Veranstaltung „${titel}“`} scannen={false} accept="image/*,.heic,.heif"
      ablageText="Bilder hierher ziehen, klicken oder Strg+V"
      hinweis="Die Bilder kommen in das Album der Veranstaltung in Immich, mit deinem Namen. Bitte nur Bilder, mit denen die Abgebildeten einverstanden sind."
      anlagen={d.bilder.map((b) => ({
        key: b.id, name: b.dateiname, bild: `${B}/${b.id}/miniatur`, href: `${B}/${b.id}/vorschau`, info: b.von,
        entfernen: b.entfernen ? async () => { const r = await api.del<{ text: string }>(`${B}/${b.id}`); await laden(); return r.text; } : null,
      }))}
      hochladen={d.eingerichtet ? hochladen : null} />
  );
}
