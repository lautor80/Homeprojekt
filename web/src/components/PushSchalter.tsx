import { useEffect, useState } from 'react';
import { Button, CheckBox, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '../api';
import { useSession } from '../session';
import { fehlerMelden } from '../fehler';
import { toast } from '../toast';
import { alsAppGeoeffnet, istIos, pushAbo, pushEinschalten, pushMoeglich, type PushStand } from '../push';

/**
 * Eine einzelne Art von Push-Nachricht direkt dort ein- und ausschalten, wo sie gebraucht wird. Es ist dieselbe Einstellung
 * wie im Benutzermenü → Benachrichtigungen (shell/PushDialog.tsx) und gilt für alle eigenen Geräte. Kommt auf diesem Gerät
 * noch kein Push an, steht darunter, was zu tun ist. Ohne diese Art (kein Recht) oder ohne Antwort erscheint nichts.
 */
export function PushSchalter({ art, text }: { /** Art aus dem Katalog, z. B. „tco:TOUR_GEGNER“ */ art: string; text: string }) {
  const { me } = useSession();
  const [stand, setStand] = useState<PushStand | null>(null);
  const [hier, setHier] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    let da = true;
    Promise.all([api.get<PushStand>('/api/push'), pushAbo().catch(() => null)])
      .then(([s, a]) => { if (da) { setHier(a?.endpoint ?? null); setStand(s); } }).catch(fehlerMelden('Die Push-Einstellungen'));
    return () => { da = false; };
  }, []);

  const eintrag = stand?.arten.find((a) => a.id === art);
  if (!stand || !eintrag) return null;
  const tun = async (fn: () => Promise<PushStand>, meldung: string) => {
    setBusy(true); setFehler(null);
    try { setStand(await fn()); setHier((await pushAbo().catch(() => null))?.endpoint ?? null); toast(meldung); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  };
  const schalten = (an: boolean) => tun(async () => {
    // frisch lesen: Die Auswahl der anderen Arten kann inzwischen im Benutzermenü geändert worden sein
    const s = await api.get<PushStand>('/api/push');
    return api.put<PushStand>('/api/push/arten', { aus: s.arten.filter((a) => (a.id === art ? !an : !a.an)).map((a) => a.id) });
  }, an ? 'Nachricht eingeschaltet' : 'Nachricht ausgeschaltet');
  const geraetAn = !!hier && stand.geraete.some((g) => g.endpoint === hier);

  return (
    <div>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      <CheckBox key={String(eintrag.an)} text={text} checked={eintrag.an} disabled={busy} wrappingType="Normal" onChange={(e) => void schalten(e.target.checked)} />
      {eintrag.an && !geraetAn && (
        <div className="portal-muted portal-small">
          {pushMoeglich()
            ? <>Auf diesem Gerät sind Push-Nachrichten noch aus. <Button design="Transparent" icon="bell" disabled={busy} onClick={() => void tun(() => pushEinschalten(stand.schluessel, me.user.id), 'Push-Nachrichten sind auf diesem Gerät eingeschaltet')}>Hier einschalten</Button></>
            : istIos() && !alsAppGeoeffnet()
              ? 'Auf dem iPhone und iPad kommt sie nur an, wenn das Portal als App auf dem Home-Bildschirm liegt (Benutzermenü → Benachrichtigungen).'
              : stand.geraete.length ? 'Kommt auf deinen anderen Geräten an.' : 'Dieser Browser unterstützt keine Push-Nachrichten. Schalte sie auf deinem Handy ein (Benutzermenü → Benachrichtigungen).'}
        </div>
      )}
    </div>
  );
}
