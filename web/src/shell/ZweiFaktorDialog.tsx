import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { api } from '../api';
import { fmtDateTime } from '../components/ChangeHistory';
import { useSession } from '../session';
import { toast } from '../toast';
import { DIALOG_BREITE } from '../geraet';

interface Stand { aktiv: boolean; seit: string | null; notfallcodes: number }
interface Einrichtung { geheimnis: string; link: string; qr: string }

/**
 * Zwei-Faktor-Anmeldung (Benutzermenü, freiwillig): einrichten mit QR-Code und Bestätigungscode, Notfallcodes anzeigen
 * und herunterladen, neue Notfallcodes erzeugen, abschalten. Der Server steht in server/src/routes/zweifaktor.ts.
 */
export function ZweiFaktorDialog({ onClose, pflicht }: { onClose: () => void; pflicht?: boolean }) {
  const { me } = useSession();
  const [stand, setStand] = useState<Stand | null>(null);
  const [einrichtung, setEinrichtung] = useState<Einrichtung | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  /** Kennwort-Abfrage für „Neue Notfallcodes“ bzw. „Abschalten“ */
  const [mitKennwort, setMitKennwort] = useState<'codes' | 'aus' | null>(null);
  const [eingabe, setEingabe] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const laden = () => api.get<Stand>('/api/auth/zwei-faktor').then(setStand).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);

  async function tun<T>(fn: () => Promise<T>, danach: (r: T) => void) {
    setBusy(true); setError(null);
    try { danach(await fn()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const einrichten = () => tun(() => api.post<Einrichtung>('/api/auth/zwei-faktor/einrichten'), (r) => { setEinrichtung(r); setEingabe(''); });
  const aktivieren = () => tun(() => api.post<{ text: string; notfallcodes: string[] }>('/api/auth/zwei-faktor/aktivieren', { code: eingabe }), (r) => {
    toast(r.text); setEinrichtung(null); setCodes(r.notfallcodes); setEingabe(''); laden();
  });
  const mitKennwortSenden = () => tun(
    () => api.post<{ text: string; notfallcodes?: string[] }>(`/api/auth/zwei-faktor/${mitKennwort === 'aus' ? 'abschalten' : 'notfallcodes'}`, { passwort: eingabe }),
    (r) => { toast(r.text); setMitKennwort(null); setEingabe(''); if (r.notfallcodes) setCodes(r.notfallcodes); laden(); },
  );

  function codesHerunterladen() {
    if (!codes) return;
    const text = `Notfallcodes für ${me.user.username} (je einmal verwendbar)\n\n${codes.join('\n')}\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = 'notfallcodes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  let inhalt;
  let knoepfe;
  if (!stand) {
    inhalt = <BusyIndicator active />;
  } else if (codes) {
    inhalt = (
      <>
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Bitte jetzt notieren oder herunterladen – die Notfallcodes werden nur dieses eine Mal angezeigt. Jeder Code gilt einmal,
          falls das Handy nicht zur Hand ist.
        </MessageStrip>
        <pre style={{ fontSize: '1.1rem', lineHeight: 1.6, columns: 2, margin: 0 }}>{codes.join('\n')}</pre>
      </>
    );
    knoepfe = <>
      <Button icon="download" onClick={codesHerunterladen}>Herunterladen</Button>
      <Button design="Emphasized" onClick={() => setCodes(null)}>Notiert</Button>
    </>;
  } else if (mitKennwort) {
    inhalt = (
      <>
        <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
          {mitKennwort === 'aus'
            ? 'Nach dem Abschalten genügt zur Anmeldung wieder das Kennwort allein.'
            : 'Es werden 10 neue Notfallcodes erstellt; die bisherigen gelten dann nicht mehr.'}
        </Text>
        <Label for="zf-kennwort" required>Zur Bestätigung dein Kennwort</Label>
        <Input id="zf-kennwort" type="Password" style={{ width: '100%' }} value={eingabe} onInput={(e) => setEingabe(e.target.value)}
               onKeyDown={(e) => e.key === 'Enter' && eingabe && mitKennwortSenden()} />
      </>
    );
    knoepfe = <>
      <Button design={mitKennwort === 'aus' ? 'Negative' : 'Emphasized'} disabled={!eingabe} loading={busy} onClick={mitKennwortSenden}>
        {mitKennwort === 'aus' ? 'Abschalten' : 'Neue Codes erstellen'}
      </Button>
      <Button onClick={() => { setMitKennwort(null); setEingabe(''); setError(null); }}>Zurück</Button>
    </>;
  } else if (einrichtung) {
    inhalt = (
      <>
        <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
          1. Den QR-Code mit einer Authenticator-App scannen (z. B. Google Authenticator, Microsoft Authenticator, 2FAS oder die
          Passwort-App des iPhones).
        </Text>
        <div style={{ textAlign: 'center' }}><img src={einrichtung.qr} alt="QR-Code für die Authenticator-App" width={220} height={220} /></div>
        <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 0.75rem', wordBreak: 'break-all' }}>
          Ohne Kamera: Schlüssel von Hand eingeben – {einrichtung.geheimnis.replace(/(.{4})/g, '$1 ').trim()}
        </Text>
        <Label for="zf-code" required>2. Den 6-stelligen Code aus der App eingeben</Label>
        <Input id="zf-code" style={{ width: '100%' }} value={eingabe} onInput={(e) => setEingabe(e.target.value)}
               onKeyDown={(e) => e.key === 'Enter' && eingabe.trim().length >= 6 && aktivieren()} />
      </>
    );
    knoepfe = <>
      <Button design="Emphasized" disabled={eingabe.trim().length < 6} loading={busy} onClick={aktivieren}>Bestätigen</Button>
      <Button onClick={() => { setEinrichtung(null); setEingabe(''); setError(null); }}>Abbrechen</Button>
    </>;
  } else if (stand.aktiv) {
    inhalt = (
      <>
        <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Eingerichtet{stand.seit ? ` seit ${fmtDateTime(stand.seit)}` : ''}. Bei der Anmeldung wird nach dem Kennwort ein Code aus der App abgefragt.
        </MessageStrip>
        <Text style={{ display: 'block' }}>
          Noch {stand.notfallcodes} von 10 Notfallcodes unbenutzt.{stand.notfallcodes <= 3 ? ' Bitte neue Notfallcodes erstellen.' : ''}
        </Text>
      </>
    );
    knoepfe = <>
      <Button onClick={() => { setError(null); setEingabe(''); setMitKennwort('codes'); }}>Neue Notfallcodes</Button>
      {!pflicht && <Button design="Negative" onClick={() => { setError(null); setEingabe(''); setMitKennwort('aus'); }}>Abschalten</Button>}
      <Button design="Emphasized" onClick={onClose}>Schließen</Button>
    </>;
  } else {
    inhalt = (
      <Text style={{ display: 'block' }}>
        Mit der Zwei-Faktor-Anmeldung braucht man zur Anmeldung neben dem Kennwort einen Code, den eine App auf deinem Handy alle
        30 Sekunden neu erzeugt. Wer dein Kennwort kennt, kommt so ohne dein Handy nicht in dein Konto.
        {pflicht ? ' Deine Rolle verlangt sie – ohne geht es nicht weiter.' : ' Die Einrichtung ist freiwillig.'} Sie dauert etwa eine Minute.
      </Text>
    );
    knoepfe = <>
      <Button design="Emphasized" icon="locked" loading={busy} onClick={einrichten}>Einrichten</Button>
      <Button onClick={onClose}>{pflicht ? 'Später' : 'Schließen'}</Button>
    </>;
  }

  return (
    <Dialog open headerText="Zwei-Faktor-Anmeldung" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={knoepfe ?? <Button onClick={onClose}>Schließen</Button>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {inhalt}
    </Dialog>
  );
}
