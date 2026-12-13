import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { dat, wtag } from '../util';
import { BERICHT_STATUS, SB, zeitpunkt, type Mannschaften, type SpieltagZeile } from './spielbericht-api';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Spielberichte → Prüfung (Sportwart): Sammelansicht der eingereichten, geprüften und übertragenen Berichte mit den
 * offenen Prüfungen, „Prüfen“ der Reihe nach und der nuLiga-Sammellauf (Browser-Skript, hält vor jedem Speichern an).
 * Spielberichte → Mannschaften: eigene Mannschaften (aus den Spieltagen) einer Mitgliedergruppe zuordnen – deren
 * Mitglieder mit der Rolle „Mannschaftsführer“ erfassen die Berichte der Mannschaft.
 */
export function PruefungReiter({ zeilen, onAktualisieren }: { zeilen: SpieltagZeile[]; onAktualisieren: () => void }) {
  const navigate = useNavigate();
  const [hilfe, setHilfe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reihe = (s: string) => zeilen.filter((z) => z.status === s).sort((a, b) => a.datum.localeCompare(b.datum));
  const eingereicht = reihe('eingereicht'), geprueft = reihe('geprueft');
  // Auswärtsspiele aus nuLiga gehören nicht zur Prüfung
  const uebertragen = reihe('uebertragen').filter((z) => z.quelle !== 'nuliga').slice(-10).reverse();
  const zurueck = zeilen.filter((z) => z.status === 'entwurf' && z.rueckgabe);

  async function kopieren() {
    setBusy(true); setError(null);
    try {
      const d = await api.post<{ berichte: unknown[]; gueltig_bis: string }>(`${SB}/nuliga/lauf`, {});
      await navigator.clipboard.writeText(JSON.stringify(d));
      toast(`${d.berichte.length} geprüfte Spielberichte kopiert – jetzt in nuLiga den Sammellauf starten.`, 8000);
    } catch (e) { setError((e as Error).message || 'Die Zwischenablage ist nicht erreichbar.'); } finally { setBusy(false); }
  }

  const tabelle = (l: SpieltagZeile[], art: 'eingereicht' | 'geprueft' | 'uebertragen' | 'zurueck') => (
    <div className="portal-sd__rahmen portal-tabrahmen" style={{ marginBottom: '1rem' }}>
      <table className="portal-sd__tabelle portal-spb__liste">
        <thead><tr><th>Datum</th><th>Begegnung</th><th>Ergebnis</th><th>Status</th><th>{art === 'zurueck' ? 'Kommentar' : 'Hinweise'}</th><th /></tr></thead>
        <tbody>
          {l.map((z) => {
            const st = BERICHT_STATUS[z.status];
            return (
              <tr key={z.id} className="portal-spb__klick" onClick={() => navigate(`/tco/spielberichte/${z.id}`)}>
                <td style={{ whiteSpace: 'nowrap' }}><b>{wtag(z.datum)} {dat(z.datum)}</b>{z.nr && <div className="portal-muted portal-small">Spiel-Nr. {z.nr}</div>}</td>
                <td>{z.heim} – {z.gast}<div className="portal-muted portal-small">{z.liga}</div></td>
                <td><b>{z.punkte ? `${z.punkte[0]}:${z.punkte[1]}` : '–'}</b></td>
                <td><ObjectStatus state={st.state}>{st.text}</ObjectStatus>
                  {z.eingereicht && art === 'eingereicht' && <div className="portal-muted portal-small">{z.eingereicht.von}, {zeitpunkt(z.eingereicht.am)}</div>}</td>
                <td className="portal-small">
                  {art === 'zurueck' ? z.rueckgabe
                    : z.nuliga_hinweis ? <span style={{ color: 'var(--sapCriticalTextColor)' }}>nuLiga: {z.nuliga_hinweis}</span>
                    : z.offen.length ? <span style={{ color: 'var(--sapCriticalTextColor)' }}>{z.offen.join(' · ')}</span>
                    : <span className="portal-muted">alle Prüfungen erfüllt</span>}
                </td>
                <td><Button design="Transparent" icon="navigation-right-arrow" tooltip="Spielbericht öffnen" /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!l.length && <Text className="portal-muted" style={{ display: 'block', padding: '0.6rem 1rem' }}>Keine.</Text>}
    </div>
  );

  return (
    <div style={{ paddingTop: '0.5rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div className="portal-sd__filter" style={{ alignItems: 'center' }}>
        <Button design="Emphasized" icon="survey" disabled={!eingereicht.length} onClick={() => navigate(`/tco/spielberichte/${eingereicht[0].id}`)}>
          Prüfung starten ({eingereicht.length})
        </Button>
        <Button icon="copy" design="Transparent" disabled={busy || !geprueft.length} onClick={kopieren}
                tooltip="Nur nötig ohne aktuelles Browser-Skript: Liste in die Zwischenablage, in nuLiga dann „Aus Zwischenablage“">Geprüfte für nuLiga kopieren ({geprueft.length})</Button>
        <Button design="Transparent" icon="sys-help" onClick={() => setHilfe(true)}>nuLiga-Sammellauf einrichten</Button>
        <Button design="Transparent" icon="refresh" tooltip="Aktualisieren" onClick={onAktualisieren} />
        {busy && <BusyIndicator active size="S" />}
      </div>
      <h4 className="portal-spb__zwischen">Eingereicht – zu prüfen ({eingereicht.length})</h4>
      {tabelle(eingereicht, 'eingereicht')}
      <h4 className="portal-spb__zwischen">Geprüft – nach nuLiga ({geprueft.length})</h4>
      {tabelle(geprueft, 'geprueft')}
      {zurueck.length > 0 && <><h4 className="portal-spb__zwischen">Zurückgegeben – beim Mannschaftsführer ({zurueck.length})</h4>{tabelle(zurueck, 'zurueck')}</>}
      <h4 className="portal-spb__zwischen">Zuletzt in nuLiga übertragen</h4>
      {tabelle(uebertragen, 'uebertragen')}
      {hilfe && <SammellaufHilfe onClose={() => setHilfe(false)} />}
    </div>
  );
}

function SammellaufHilfe({ onClose }: { onClose: () => void }) {
  return createPortal(
    <Dialog open headerText="nuLiga-Sammellauf einrichten" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      <ol style={{ lineHeight: 1.55, paddingLeft: '1.2rem' }}>
        <li><b>Einmalig:</b> In Chrome die Erweiterung <b>Tampermonkey</b> installieren (Chrome Web Store); in den Erweiterungs-Einstellungen
          „Nutzerskripts zulassen“ bzw. den Entwicklermodus einschalten, falls Chrome danach fragt.</li>
        <li><b>Einmalig:</b> <Button design="Transparent" icon="download" onClick={() => window.open(`${SB}/nuliga/sammellauf.user.js`, '_blank')}>Browser-Skript installieren</Button>
          – Tampermonkey zeigt das Skript an, dort „Installieren“. Beim ersten Start fragt Tampermonkey, ob das Skript die Portal-Adresse erreichen darf: „Immer erlauben“.
          Ist schon eine ältere Fassung installiert, genauso aktualisieren.</li>
        <li>Im selben Browser im Portal angemeldet sein (wie jetzt).</li>
        <li>In nuLiga (stb.liga.nu) anmelden und <b>Ergebniserfassung</b> öffnen. Unten rechts erscheint das Feld „TC-Vereinsportal → nuLiga“: <b>Sammellauf starten</b> –
          das Skript holt alle geprüften Spielberichte (höchstens 40) selbst aus dem Portal. Kopieren ist nicht mehr nötig.</li>
        <li>Das Skript sucht jede Begegnung, trägt sie ein und klickt „Weiter“. <b>Auf jeder Kontrollseite hält es an:</b> nuLiga-Hinweise prüfen und selbst
          <b> Speichern</b> klicken – oder „Überspringen“. Danach geht es mit der nächsten Begegnung weiter.</li>
        <li>Gespeicherte Berichte stehen im Portal automatisch auf „in nuLiga“; nicht gefundene oder übersprungene behalten ihren Hinweis und bleiben „geprüft“.</li>
      </ol>
      <Text className="portal-muted portal-small">
        Das Skript läuft nur in deinem Browser auf stb.liga.nu. Das Portal kennt kein nuLiga-Kennwort; speichern kann nur, wer in nuLiga angemeldet ist und selbst klickt.
        Ausweichweg (z. B. Portal aus nuLiga nicht erreichbar): <b>Geprüfte für nuLiga kopieren</b>, dann im Feld in nuLiga „Aus Zwischenablage“.
        Für einzelne Berichte gibt es weiter das Lesezeichen im Spielbericht.
      </Text>
    </Dialog>,
    document.body,
  );
}

export function MannschaftenReiter({ darf }: { darf: boolean }) {
  const [m, setM] = useState<Mannschaften | null>(null);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Mannschaften>(`${SB}/mannschaften`).then(setM).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, []);
  async function setzen(konkurrenz: string, nr: number, gruppe: string) {
    try {
      const r = await api.put<{ text: string }>(`${SB}/mannschaften`, { konkurrenz, nr, gruppe_id: gruppe ? Number(gruppe) : null });
      toast(r.text); await laden();
    } catch (e) { setError((e as Error).message); }
  }
  if (!m) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  return (
    <div style={{ paddingTop: '0.5rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Text className="portal-muted portal-small" style={{ display: 'block', paddingBottom: '0.5rem' }}>
        Mannschaften von {m.verein ?? '–'} aus den Spieltagen (Konkurrenz aus der eigenen Meldeliste, sonst die Liga). Wer in der zugeordneten
        Mitgliedergruppe die Rolle „Mannschaftsführer“ hat und die Benutzerrolle <i>Mannschaftsführer</i> besitzt, erfasst die Spielberichte dieser Mannschaft.
        Die Rolle in der Gruppe vergibt man unter Mitglieder → Gruppen. Der nächtliche nuLiga-Abgleich ordnet Mannschaften ohne Handzuordnung selbst zu
        („automatisch“) und trägt den Mannschaftsführer aus nuLiga ein, wenn die Gruppe noch keinen hat. Eine Auswahl hier gilt als Handzuordnung und bleibt.
      </Text>
      <div className="portal-sd__rahmen portal-tabrahmen">
        <table className="portal-sd__tabelle">
          <thead><tr><th>Konkurrenz</th><th>Mannschaft</th><th>Spieltage</th><th>Mitgliedergruppe</th><th>Mannschaftsführer</th></tr></thead>
          <tbody>
            {m.mannschaften.map((x) => (
              <tr key={`${x.konkurrenz}|${x.nr}`}>
                <td><b>{x.konkurrenz}</b></td>
                <td>{x.team}<div className="portal-muted portal-small">{x.saisons.join(', ')}</div></td>
                <td>{x.spieltage}</td>
                <td>
                  <select className="portal-spb__feld" disabled={!darf} aria-label={`Mitgliedergruppe ${x.konkurrenz} ${x.nr}`} value={x.gruppe_id ?? ''}
                          onChange={(e) => setzen(x.konkurrenz, x.nr, e.target.value)}>
                    <option value="">– keine –</option>
                    {m.gruppen.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  {x.auto && x.gruppe_id != null && <div className="portal-muted portal-small">automatisch aus nuLiga</div>}
                </td>
                <td>{x.mannschaftsfuehrer.length ? x.mannschaftsfuehrer.join(', ')
                  : <span style={{ color: x.gruppe_id ? 'var(--sapCriticalTextColor)' : undefined }} className="portal-muted">{x.gruppe_id ? 'niemand mit Rolle „Mannschaftsführer“ in der Gruppe' : '–'}</span>}
                  {x.nuliga_mf && <div className="portal-muted portal-small">nuLiga: {x.nuliga_mf}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!m.mannschaften.length && <Text className="portal-muted" style={{ display: 'block', padding: '0.6rem 1rem' }}>Noch keine Spieltage importiert.</Text>}
      </div>
    </div>
  );
}
