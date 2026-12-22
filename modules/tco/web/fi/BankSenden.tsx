import { useEffect, useState } from 'react';
import { Button } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { api, qs } from '@core/api';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { fehlerMelden } from '@core/fehler';
import { F } from './typen';
import { useBankVorgang } from './BankVorgang';

/**
 * „An Bank senden“: gespeicherte SEPA-Datei eines Laufs per FinTS als Sammelauftrag an die Bank (Server fi/bankabruf.ts).
 * Für Zahlungslauf (Sammelüberweisung), Sollstellung und Hallen-Lastschrift (Sammellastschrift). Nur mit Recht
 * „Aufträge an die Bank senden“, eingeschalteter Funktion und am Bankzugang eingeschaltetem Senden (prüft der Server).
 * Wurde der Lauf schon gesendet, zeigt der Knopf das Datum und ist gesperrt – ein zweites Senden lehnt auch der Server ab.
 */
interface Auftrag { teil: number; status: 'GESENDET' | 'ABGELEHNT' | 'ABGEBROCHEN'; gesendet_am: string; gesendet_von: string; meldung: string }

export function BankSendenKnopf({ quelle, laufRef, onGesendet, onFehler, design }: {
  /** „Emphasized“: Hauptaktion – bleibt dann auch in der Kopfleiste sichtbar (AppPage) */
  design?: 'Emphasized';
  quelle: 'ZAHLUNGSLAUF' | 'SOLL'; laufRef: string; onGesendet?: (text: string) => void; onFehler: (text: string) => void;
}) {
  const can = useCan();
  const an = useFunktion();
  const darf = can('tco.fi:bank_senden') && an('tco.fi.banksenden');
  const [auftraege, setAuftraege] = useState<Auftrag[]>([]);
  const [busy, setBusy] = useState(false);
  const [frage, setFrage] = useState(false);
  const bank = useBankVorgang();
  const laden = () => api.get<{ auftraege: Auftrag[] }>(`${F}/bank/auftraege${qs({ quelle, ref: laufRef })}`).then((r) => setAuftraege(r.auftraege)).catch(fehlerMelden('Sendeprotokoll laden'));
  useEffect(() => { if (darf) void laden(); }, [darf, quelle, laufRef]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!darf) return null;

  const gesendet = auftraege.find((a) => a.status === 'GESENDET');
  async function senden() {
    setFrage(false);
    setBusy(true);
    try {
      const r = await bank.starten({ art: 'senden', quelle, ref: laufRef });
      toast(r.text, 10000);
      onGesendet?.(r.text);
    } catch (e) { onFehler((e as Error).message); } finally { setBusy(false); void laden(); }
  }
  const am = gesendet ? `${gesendet.gesendet_am.slice(8, 10)}.${gesendet.gesendet_am.slice(5, 7)}.${gesendet.gesendet_am.slice(0, 4)} ${gesendet.gesendet_am.slice(11, 16)}` : '';
  return <>
    <Button icon="paper-plane" design={gesendet ? 'Transparent' : design ?? 'Default'} disabled={busy || !!gesendet} loading={busy}
            tooltip={gesendet ? `Von ${gesendet.gesendet_von} per FinTS an die Bank gesendet: ${gesendet.meldung}` : 'Per FinTS direkt an die Bank senden – mit TAN bzw. Freigabe in der App der Bank'}
            onClick={() => setFrage(true)}>{gesendet ? `An Bank gesendet ${am}` : 'An Bank senden'}</Button>
    <ConfirmDialog open={frage} title="An die Bank senden" confirmText="Jetzt senden" onCancel={() => setFrage(false)} onConfirm={senden}
                   text={`Der Lauf geht als ${quelle === 'ZAHLUNGSLAUF' ? 'Sammelüberweisung' : 'Sammellastschrift'} direkt an die Bank; du gibst ihn dort mit TAN bzw. in der App frei. `
                     + 'Wurde die Datei schon im Online-Banking hochgeladen, bitte NICHT senden – sonst wird doppelt ' + (quelle === 'ZAHLUNGSLAUF' ? 'überwiesen.' : 'abgebucht.')} />
    {bank.dialog}
  </>;
}
