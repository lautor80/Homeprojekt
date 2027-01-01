import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { toast } from '@core/toast';
import { NAME_MAX, nameFehler } from './Anlegen';
import { datum, fehlerText, termin, tourApi, type ForderungStatus, type PflegeForderung, type PflegeSpieler } from './api';
import { PflegeHalle } from './HalleAushang';
import { Karte } from './teile';

/**
 * Club-Tour – Pflege für den Vorstand (Recht tco.tour:pflege): alle Tour-Spieler mit ihrem Mitglied, Spielernamen ändern
 * (zum Beispiel einen unpassenden Namen), dazu die Forderungen außer der Reihe: ansehen und absagen, solange das Spiel nicht
 * begonnen hat. Mehr kann die Pflege bewusst nicht: Werte, Punkte und Ergebnisse bleiben unberührt.
 */
const FORDERUNG_STATUS: Record<ForderungStatus, string> = {
  offen: 'wartet auf Antwort', angenommen: 'angenommen', gespielt: 'gespielt', abgelehnt: 'abgelehnt', zurueckgezogen: 'zurückgezogen', verfallen: 'verfallen', abgesagt: 'abgesagt',
};
/** Forderungen außer der Reihe: alle laufenden und die der letzten vier Wochen – nur Spielernamen */
function PflegeForderungen() {
  const [zeilen, setZeilen] = useState<PflegeForderung[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState<PflegeForderung | null>(null);
  const laden = useCallback(() => {
    tourApi.pflegeForderungen().then((r) => { setZeilen(r); setFehler(null); }).catch((e) => setFehler(`Die Forderungen konnten nicht geladen werden: ${fehlerText(e)}`));
  }, []);
  useEffect(laden, [laden]);
  const absagen = (z: PflegeForderung) => {
    setFrage(null);
    tourApi.pflegeAbsagen(z.id).then(() => { toast('Forderung abgesagt'); laden(); }).catch((e) => setFehler(`Die Forderung wurde nicht abgesagt: ${fehlerText(e)}`));
  };
  return (
    <Karte titel="Forderungen" zusatz="Spiele außer der Reihe">
      <span className="tco-tour-leise">Laufende Forderungen und die der letzten vier Wochen. Eine Forderung kannst du absagen, solange das Spiel nicht begonnen hat. Das kostet niemanden etwas.</span>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler} <Button design="Transparent" onClick={laden}>Noch einmal versuchen</Button></MessageStrip>}
      {!zeilen && !fehler && <BusyIndicator active delay={300} />}
      {zeilen && !zeilen.length && <span className="tco-tour-leise">Es gibt keine Forderungen.</span>}
      {zeilen && zeilen.length > 0 && (
        <div className="tco-tour-tabelle" tabIndex={0} role="group" aria-label="Forderungen">
          <div className="portal-tabrahmen"><table>
            <thead><tr><th scope="col">Fordert</th><th scope="col">Gefordert</th><th scope="col">Stand</th><th scope="col" className="tco-tour-ab-tablet">Spiel</th><th scope="col"><span className="tco-tour-nurlesen">Aktion</span></th></tr></thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.id}>
                  <th scope="row">{z.von}</th><td>{z.an}</td>
                  <td>{FORDERUNG_STATUS[z.status]}<span className="tco-tour-leise tco-tour-klein tco-tour-nur-handy">{z.termin ? termin(z.termin) : `gefordert am ${datum(z.angelegt)}`}</span></td>
                  <td className="tco-tour-leise tco-tour-ab-tablet">{z.termin ? termin(z.termin) : `gefordert am ${datum(z.angelegt)}`}</td>
                  <td className="tco-tour-zahl">{z.absagbar && <Button className="tco-tour-fordern" accessibleName={`Forderung von ${z.von} an ${z.an} absagen`} onClick={() => setFrage(z)}>Absagen</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
      <ConfirmDialog open={!!frage} title="Forderung absagen" confirmText="Absagen" danger
                     text={frage ? `Die Forderung von ${frage.von} an ${frage.an} absagen? Ein schon angesetztes Spiel entfällt. Das lässt sich nicht zurücknehmen.` : ''}
                     onConfirm={() => { if (frage) absagen(frage); }} onCancel={() => setFrage(null)} />
    </Karte>
  );
}

export function Pflege({ onGeaendert }: { onGeaendert: () => void }) {
  const [zeilen, setZeilen] = useState<PflegeSpieler[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [offen, setOffen] = useState<PflegeSpieler | null>(null);
  const [name, setName] = useState('');
  const [dialogFehler, setDialogFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const laden = useCallback(() => {
    tourApi.pflegeSpieler().then((r) => { setZeilen(r); setFehler(null); }).catch((e) => setFehler(`Die Tour-Spieler konnten nicht geladen werden: ${fehlerText(e)}`));
  }, []);
  useEffect(laden, [laden]);
  const oeffnen = (z: PflegeSpieler) => { setOffen(z); setName(z.name); setDialogFehler(null); };
  const nf = nameFehler(name), gleich = !!offen && name.trim() === offen.name;
  const sichern = () => {
    if (!offen || nf || gleich) return;
    setLaeuft(true); setDialogFehler(null);
    tourApi.pflegeName(offen.mitglied_id, name.trim()).then((r) => { toast(`Der Spieler heißt jetzt ${r.name}`); setOffen(null); laden(); onGeaendert(); })
      .catch((e) => setDialogFehler(`Der Name wurde nicht geändert: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };

  return (
    <div className="tco-tour-spalte">
    <Karte titel="Pflege" zusatz="Spielernamen ändern">
      <span className="tco-tour-leise">Hier siehst du alle Tour-Spieler mit ihrem Mitglied. Einen unpassenden Spielernamen kannst du ändern. Das Mitglied sieht den neuen Namen sofort.</span>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler} <Button design="Transparent" onClick={laden}>Noch einmal versuchen</Button></MessageStrip>}
      {!zeilen && !fehler && <BusyIndicator active delay={300} />}
      {zeilen && !zeilen.length && <span className="tco-tour-leise">Noch hat niemand einen Tour-Spieler angelegt.</span>}
      {zeilen && zeilen.length > 0 && (
        <div className="tco-tour-tabelle" tabIndex={0} role="group" aria-label="Tour-Spieler">
          <div className="portal-tabrahmen"><table>
            <thead><tr><th scope="col">Spieler</th><th scope="col" className="tco-tour-ab-tablet">Mitglied</th><th scope="col" className="tco-tour-ab-tablet">Angelegt</th><th scope="col"><span className="tco-tour-nurlesen">Aktion</span></th></tr></thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.mitglied_id}>
                  <th scope="row">{z.name}<span className="tco-tour-leise tco-tour-klein tco-tour-nur-handy">{z.mitglied ?? 'Mitglied nicht gefunden'} · Nr. {z.mitglied_id}</span></th>
                  <td className="tco-tour-ab-tablet">{z.mitglied ?? 'Mitglied nicht gefunden'} <span className="tco-tour-leise tco-tour-klein">Nr. {z.mitglied_id}</span></td>
                  <td className="tco-tour-leise tco-tour-ab-tablet">{datum(z.angelegt_am)}</td>
                  <td className="tco-tour-zahl"><Button icon="edit" accessibleName={`Namen von ${z.name} ändern`} tooltip="Name ändern" onClick={() => oeffnen(z)}>Name ändern</Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
      <Dialog open={!!offen} headerText="Spielernamen ändern" style={{ width: DIALOG_BREITE.S }} onClose={() => setOffen(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={laeuft || !!nf || gleich} onClick={sichern}>Speichern</Button>
                <Button disabled={laeuft} onClick={() => setOffen(null)}>Abbrechen</Button>
              </>} />}>
        {offen && (
          <div className="tco-tour-felder tco-tour-dialog">
            {dialogFehler && <MessageStrip design="Negative" onClose={() => setDialogFehler(null)}>{dialogFehler}</MessageStrip>}
            <span>Mitglied: <b>{offen.mitglied ?? `Nr. ${offen.mitglied_id}`}</b></span>
            <div className="tco-tour-feld">
              <Label for="tt-pflege-name" required>Spielername</Label>
              <Input id="tt-pflege-name" value={name} maxlength={NAME_MAX} valueState={nf ? 'Negative' : 'None'} valueStateMessage={<span>{nf}</span>}
                     onInput={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') sichern(); }} />
              <span className="tco-tour-klein">Jeder Name kommt auf der Tour nur einmal vor. Der neue Name steht sofort im Tableau und in der Rangliste.</span>
            </div>
          </div>
        )}
      </Dialog>
    </Karte>
    <PflegeForderungen />
    <PflegeHalle />
    </div>
  );
}
