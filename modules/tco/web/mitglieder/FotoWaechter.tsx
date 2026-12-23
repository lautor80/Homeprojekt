import { useEffect, useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO } from '../util';
import { FotoAntwort, FotoText } from './FotoFrage';

/**
 * Wächter „Foto-Einwilligung“ (23.12.2026): fragt Mitglieder, die noch nie geantwortet haben, nach der Anmeldung – für sich und
 * für minderjährige Kinder, für die sie zahlen. Ja oder Nein, danach nie wieder; „Später“ blendet die Frage für diese Sitzung aus.
 */
interface Person { adrnr: string; name: string; ich: boolean }
const SPAETER = 'tco.foto.spaeter';
const gemerkt = () => { try { return sessionStorage.getItem(SPAETER) === '1'; } catch { return false; } };

export function FotoWaechter() {
  const [d, setD] = useState<{ verein: string; personen: Person[] } | null>(null);
  const [wahl, setWahl] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    // Browsertests (navigator.webdriver) sollen nicht an der Frage hängen bleiben – wie beim Hinweis zur Hilfe
    if (gemerkt() || navigator.webdriver) return;
    api.get<{ verein: string; personen: Person[] }>(`${TCO}/mitglieder/foto-einwilligung/ich`).then(setD).catch(() => setD(null));
  }, []);
  if (!d?.personen.length) return null;

  const spaeter = () => { try { sessionStorage.setItem(SPAETER, '1'); } catch { /* ohne Speicher kommt die Frage beim nächsten Laden wieder */ } setD(null); };
  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${TCO}/mitglieder/foto-einwilligung/ich`, { antworten: d!.personen.map((p) => ({ adrnr: p.adrnr, antwort: wahl[p.adrnr] })) });
      toast(r.text, 6000); setD(null);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="Dürfen wir Fotos zeigen?" style={{ width: DIALOG_BREITE.M }} onBeforeClose={(e) => { if (e.detail.escPressed) spaeter(); }}
            footer={<FussLeiste endContent={<>
              <Button design="Transparent" disabled={busy} onClick={spaeter}>Später</Button>
              <Button design="Emphasized" disabled={busy || d.personen.some((p) => wahl[p.adrnr] === undefined)} onClick={sichern}>Antwort speichern</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FotoText verein={d.verein} />
      {d.personen.map((p) => <FotoAntwort key={p.adrnr} gruppe={`foto-${p.adrnr}`} name={p.ich ? 'Fotos von mir' : `Fotos von ${p.name}`} wert={wahl[p.adrnr]}
                                          onChange={(w) => setWahl((x) => ({ ...x, [p.adrnr]: w }))} />)}
    </Dialog>
  );
}
