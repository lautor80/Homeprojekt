import { useState } from 'react';
import { Button, Dialog, Input, Label, MessageStrip, Option, Select, Text, Title } from '@ui5/webcomponents-react';
import { api } from '../api';
import { FussLeiste } from '../components/DialogFuss';
import { DIALOG_BREITE } from '../geraet';
import { abwarten, Fortschritt, type Job } from './BackupPage';

/**
 * Umzug eines Bereichs in ein eigenes Portal: holt aus dem täglichen Nextcloud-Export des bisherigen Portals nur diesen
 * Bereich samt Nummernkreisen, Anbindungen, Rollen und Benutzern (server/src/uebernahme.ts).
 * Der Zugang bleibt nur im Dialog und wird nicht gespeichert.
 */
interface Stand { name: string; zeitpunkt: string }
interface Vorschau {
  erstellt: string; name: string; fehler: string[]; hinweise: string[]; tabellen: number; datensaetze: number;
  nummernkreise: Nummer[]; anbindungen: { id: string; text: string; adresse: string; zugang: boolean }[];
  apiSchluessel: string[]; benutzer: string[]; rollen: string[]; aenderungsbelege: boolean;
}
interface Nummer { id: string; jahr: number; stand: number }
interface Ergebnis { text: string; hinweise: string[]; nummernkreise: Nummer[] }

const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const kreis = (n: Nummer) => `${n.id.split('_').slice(1).join(' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())} ${n.jahr}: zuletzt ${n.stand}`;
const liste = (l: string[]) => l.join(', ') || 'keine';

export function UebernahmeDialog({ modul, onClose }: { modul: { id: string; name: string }; onClose: () => void }) {
  const [zugang, setZugang] = useState({ url: '', benutzer: '', passwort: '', ordner: '' });
  const [staende, setStaende] = useState<Stand[] | null>(null);
  const [stand, setStand] = useState('');
  const [v, setV] = useState<Vorschau | null>(null);
  const [best, setBest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [ergebnis, setErgebnis] = useState<Ergebnis | null>(null);

  async function lauf(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const aendern = (x: Partial<typeof zugang>) => { setZugang({ ...zugang, ...x }); setStaende(null); setV(null); setBest(''); };
  const pruefen = async (name: string) => {
    setStand(name); setV(null); setBest('');
    setV(await api.post<Vorschau>('/api/backup/uebernahme/pruefen', { zugang, stand: name, modul: modul.id }));
  };
  const suchen = () => lauf(async () => {
    const r = await api.post<{ staende: Stand[] }>('/api/backup/uebernahme/staende', { zugang });
    setStaende(r.staende);
    await pruefen(r.staende[0].name);
  });
  const starten = () => lauf(async () => {
    const start = await api.post<Job>('/api/backup/uebernahme/starten', { zugang, stand, modul: modul.id, bestaetigung: best });
    setJob(start);
    const j = await abwarten(start.id, setJob);
    if (j.fehler) throw new Error(j.fehler);
    setErgebnis(j.ergebnis as unknown as Ergebnis);
  });
  const komplett = Object.values(zugang).every((x) => x.trim());

  return (
    <Dialog open headerText={`${modul.name} aus Nextcloud übernehmen`} style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            onBeforeClose={(e) => { if (busy && job) e.preventDefault(); }}
            footer={<FussLeiste endContent={ergebnis
              ? <Button design="Emphasized" onClick={() => window.location.reload()}>Schließen und neu laden</Button>
              : <>
                  {staende
                    ? <Button design="Emphasized" disabled={busy || !v || v.fehler.length > 0 || best.trim().toUpperCase() !== 'WIEDERHERSTELLEN'} onClick={starten}>Jetzt übernehmen</Button>
                    : <Button design="Emphasized" disabled={busy || !komplett} onClick={suchen}>Sicherungen suchen</Button>}
                  <Button disabled={busy && !!job} onClick={onClose}>Abbrechen</Button>
                </>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
        {ergebnis ? (
          <>
            <MessageStrip design="Positive" hideCloseButton>{ergebnis.text}</MessageStrip>
            {ergebnis.nummernkreise.map((n) => <Text key={`${n.id}${n.jahr}`}>{kreis(n)}</Text>)}
            {ergebnis.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
            <MessageStrip design="Critical" hideCloseButton>Lösche jetzt in der Nextcloud das App-Passwort, das du für die Übernahme angelegt hast. Das Portal hat es nicht gespeichert.</MessageStrip>
          </>
        ) : (
          <>
            <Text>
              Holt {modul.name} mit allen Daten, Einstellungen, Zugängen und Benutzern aus der täglichen Sicherung des bisherigen Portals.
              Daten anderer Bereiche werden nicht übernommen. Starte vorher dort „Jetzt exportieren“, damit der Stand aktuell ist.
            </Text>
            <div className="portal-bk">
              <div className="portal-bk__form">
                <Label for="ue-url" showColon required>Adresse der Nextcloud</Label>
                <Input id="ue-url" value={zugang.url} disabled={busy} placeholder="https://cloud.example.org" onInput={(e) => aendern({ url: e.target.value })} />
                <Label for="ue-ordner" showColon required>Ordner der Sicherungen</Label>
                <Input id="ue-ordner" value={zugang.ordner} disabled={busy} placeholder="/Vorstand/Portal-Sicherungen" onInput={(e) => aendern({ ordner: e.target.value })} />
              </div>
              <div className="portal-bk__form">
                <Label for="ue-benutzer" showColon required>Benutzer</Label>
                <Input id="ue-benutzer" data-kein-autofill value={zugang.benutzer} disabled={busy} onInput={(e) => aendern({ benutzer: e.target.value })} />
                <Label for="ue-passwort" showColon required>App-Passwort (wird nicht gespeichert)</Label>
                <Input id="ue-passwort" type="Password" data-kein-autofill value={zugang.passwort} disabled={busy} onInput={(e) => aendern({ passwort: e.target.value })} />
              </div>
            </div>
            {staende && (
              <>
                <Label for="ue-stand" showColon>Sicherung vom</Label>
                <Select id="ue-stand" disabled={busy} value={stand} onChange={(e) => { const n = e.detail.selectedOption.value!; lauf(() => pruefen(n)); }}>
                  {staende.map((s) => <Option key={s.name} value={s.name}>{zeit(s.zeitpunkt)}</Option>)}
                </Select>
              </>
            )}
            {busy && !job && <Text>{staende ? 'Sicherung wird geprüft …' : 'Sicherungen werden gesucht …'}</Text>}
            {v && !job && (
              <>
                {v.fehler.map((f) => <MessageStrip key={f} design="Negative" hideCloseButton>{f}</MessageStrip>)}
                {v.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
                <Title level="H6">Das wird übernommen</Title>
                <Text>{v.datensaetze.toLocaleString('de-DE')} Datensätze aus {v.tabellen} Tabellen von {v.name}</Text>
                <Text><b>Nummernkreise:</b> {liste(v.nummernkreise.map(kreis))}</Text>
                <Text><b>Anbindungen:</b> {liste(v.anbindungen.map((a) => `${a.text} (${a.adresse || 'ohne Adresse'}${a.zugang ? ', mit Zugangsdaten' : ''})`))}</Text>
                <Text><b>API-Schlüssel:</b> {liste(v.apiSchluessel)}</Text>
                <Text><b>Rollen:</b> {liste(v.rollen)}</Text>
                <Text><b>Benutzer:</b> {liste(v.benutzer)}</Text>
                <MessageStrip design="Critical" hideCloseButton>
                  Vorhandene Daten von {v.name} in diesem Portal werden ersetzt. Vorher legt das Portal eine Sicherheitskopie an.
                </MessageStrip>
                {!v.fehler.length && <>
                  <Label for="ue-best" showColon required>Zur Bestätigung WIEDERHERSTELLEN eingeben</Label>
                  <Input id="ue-best" value={best} disabled={busy} onInput={(e) => setBest(e.target.value)} placeholder="WIEDERHERSTELLEN" />
                </>}
              </>
            )}
            {job && <Fortschritt j={job} />}
          </>
        )}
      </div>
    </Dialog>
  );
}
