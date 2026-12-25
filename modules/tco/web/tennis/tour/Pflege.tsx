import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { NAME_MAX, nameFehler } from './Anlegen';
import { datum, fehlerText, tourApi, type PflegeSpieler } from './api';
import { Karte } from './teile';

/**
 * Club-Tour – Pflege für den Vorstand (Recht tco.tour:pflege): alle Tour-Spieler mit ihrem Mitglied, Spielernamen ändern
 * (zum Beispiel einen unpassenden Namen). Mehr kann die Pflege bewusst nicht: Werte, Punkte und Ergebnisse bleiben unberührt.
 */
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
  );
}
