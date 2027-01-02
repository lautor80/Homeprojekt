import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, MessageStrip, Text, Title } from '@ui5/webcomponents-react';
import { AppPage } from '@core/components/AppPage';
import { Section } from '@core/components/Section';
import { fotoVerkleinern } from '@core/foto';
import { fehlerText, tourApi, type HalleScanStand } from './api';

/**
 * Club-Tour – QR-Code in der Halle.
 *  - HalleScan (/tco/tour/halle?c=…): Seite nach dem Scannen, Teilnahme bestätigen, ein Trainingspunkt.
 *  - HalleScannen: Knopf auf „Mein Spieler“ für die installierte App – Foto vom Aushang, der Server liest den Code.
 */
const grossKnopf = { height: '3.25rem', width: '100%', fontSize: '1.125rem' } as const;
const tagText = (tag: string) => new Date(`${tag}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

export function HalleScan() {
  const c = useSearchParams()[0].get('c') ?? '', zu = useNavigate();
  const [d, setD] = useState<HalleScanStand | null>(null);
  const [fertig, setFertig] = useState<{ woche: number; hoechstens: number } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    setD(null); setFertig(null); setFehler(null);
    if (!c) { setFehler('Dieser Link ist unvollständig. Bitte scanne den QR-Code noch einmal.'); return; }
    tourApi.halle(c).then(setD).catch((e) => setFehler(fehlerText(e)));
  }, [c]);
  const bestaetigen = (zeit: string) => {
    setLaeuft(true); setFehler(null);
    tourApi.halleBestaetigen(c, zeit).then(setFertig).catch((e) => setFehler(fehlerText(e))).finally(() => setLaeuft(false));
  };
  const voll = !!d && d.woche >= d.hoechstens;
  const offen = !!d && !!d.spieler && !fertig && !d.bestaetigt && !voll;
  return (
    <AppPage title="In der Halle gespielt" subtitle="Teilnahme für die Club-Tour bestätigen">
      <div style={{ maxWidth: '32rem', margin: '0 auto', display: 'grid', gap: '1rem' }}>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!d && !fehler && <BusyIndicator active style={{ padding: '2rem 0' }} />}
        {d && !d.spieler && <>
          <MessageStrip design="Information" hideCloseButton>Lege zuerst deinen Tour-Spieler an. Scanne danach den QR-Code noch einmal.</MessageStrip>
          <Button design="Emphasized" style={grossKnopf} onClick={() => zu('/tco/tour')}>Tour-Spieler anlegen</Button>
        </>}
        {fertig && <MessageStrip design="Positive" hideCloseButton>Punkt gutgeschrieben! {d?.spieler} bekommt 1 Trainingspunkt.</MessageStrip>}
        {d?.spieler && !fertig && d.bestaetigt && <MessageStrip design="Positive" hideCloseButton>Du hast für diesen Tag schon bestätigt. Der QR-Code zählt einmal am Tag.</MessageStrip>}
        {d?.spieler && !fertig && !d.bestaetigt && voll && <MessageStrip design="Information" hideCloseButton>Du hast diese Woche schon alle {d.hoechstens} Punkte aus echtem Tennis. Ab Montag zählt es wieder.</MessageStrip>}
        {offen && !d.zeiten.length && <MessageStrip design="Critical" hideCloseButton>Gerade gibt es keine Hallenstunde zum Bestätigen. Das geht von 15 Minuten vor Beginn bis 2 Stunden nach dem Ende einer gebuchten Stunde oder eines Trainings.</MessageStrip>}
        {offen && d.zeiten.length > 1 && <Text>Wähle die Zeit, in der du gespielt hast:</Text>}
        {offen && d.zeiten.map((z) => (
          <Section key={z.id} title={`${z.platz} · ${z.art}`}>
            <div style={{ display: 'grid', gap: '0.75rem' }}>
              <Title level="H2">{z.von} – {z.bis} Uhr</Title>
              <Text>{tagText(z.tag)}</Text>
              <Button design="Emphasized" disabled={laeuft} style={grossKnopf} accessibleName={`Ich habe hier gespielt: ${z.von} bis ${z.bis} Uhr`} onClick={() => bestaetigen(z.id)}>Ich habe hier gespielt</Button>
            </div>
          </Section>
        ))}
        {d?.spieler && <Text>Punkte aus echtem Tennis diese Woche: <b>{fertig?.woche ?? d.woche} von {d.hoechstens}</b></Text>}
        {offen && d.zeiten.length > 0 && <Text className="portal-muted">{d.spieler} bekommt 1 Trainingspunkt. Der QR-Code zählt einmal am Tag. Dieselbe Stunde zählt nicht doppelt, auch wenn du sie selbst gebucht hast.</Text>}
        {d?.spieler && !offen && <Button design="Emphasized" style={grossKnopf} onClick={() => zu('/tco/tour')}>Zur Club-Tour</Button>}
      </div>
    </AppPage>
  );
}

export function HalleScannen() {
  const zu = useNavigate(), kamera = useRef<HTMLInputElement>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const lesen = (f: File | undefined) => {
    if (!f) return;
    setLaeuft(true); setFehler(null);
    fotoVerkleinern(f).then((x) => tourApi.halleFoto(x.data)).then((r) => zu(`/tco/tour/halle?c=${encodeURIComponent(r.c)}`))
      .catch((e) => { setFehler(fehlerText(e)); setLaeuft(false); });
  };
  return (
    <>
      <div><Button icon="qr-code" disabled={laeuft} onClick={() => kamera.current?.click()}>{laeuft ? 'QR-Code wird gelesen …' : 'QR-Code in der Halle scannen'}</Button></div>
      <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; lesen(f); }} />
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
    </>
  );
}
