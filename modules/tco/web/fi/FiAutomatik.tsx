import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckBox, Dialog, FlexBox, Label, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { dat, eur } from '../util';
import { F } from './typen';
import './fi.css';

/**
 * Automatik des Bankimports (22.12.2026): Einstellung Aus / Probelauf / An und die Kontrollliste – was das Portal ohne
 * Klick gebucht hat bzw. im Probelauf gebucht hätte. Was sicher ist, entscheidet der Server (fi/sicher.ts).
 */
type Modus = 'AUS' | 'PROBE' | 'AN';
interface Eintrag {
  id: number; konto: string; datum: string; betrag: number; name: string; rechnungen: string[]; grund: string; status: 'PROBE' | 'GEBUCHT' | 'FEHLER';
  internenr: string | null; meldung: string | null; geprueft_am: string | null; geprueft_von: string | null; so_gebucht: boolean; storniert: boolean;
}
const MODI: { key: Modus; text: string; hilfe: string }[] = [
  { key: 'AUS', text: 'Aus', hilfe: 'Es wird nichts automatisch gebucht oder festgehalten.' },
  { key: 'PROBE', text: 'Probelauf', hilfe: 'Es wird nichts automatisch gebucht. Hier siehst du, was das Portal gebucht hätte.' },
  { key: 'AN', text: 'An', hilfe: 'Sichere Treffer werden beim Einlesen des Kontoauszugs und nach dem täglichen Bankabruf sofort gebucht.' },
];

function stand(e: Eintrag): { state: 'Positive' | 'Critical' | 'Negative' | 'Information'; text: string } {
  if (e.status === 'FEHLER') return { state: 'Negative', text: 'nicht gebucht' };
  if (e.status === 'GEBUCHT') return e.storniert ? { state: 'Critical', text: 'gebucht, inzwischen storniert' } : { state: 'Positive', text: `gebucht (intern ${Number(e.internenr)})` };
  return e.so_gebucht ? { state: 'Positive', text: 'Probe: inzwischen genauso gebucht' } : { state: 'Information', text: 'Probe: wäre gebucht worden' };
}

export function AutomatikDialog({ open, edit, onClose }: { open: boolean; edit: boolean; onClose: () => void }) {
  const [d, setD] = useState<{ modus: Modus; eintraege: Eintrag[] } | null>(null);
  const [alle, setAlle] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const laden = () => api.get<{ modus: Modus; eintraege: Eintrag[] }>(`${F}/automatik${qs({ alle: alle ? 1 : 0 })}`).then(setD).catch((e) => setFehler(e.message));
  useEffect(() => { if (open) { setFehler(null); void laden(); } }, [open, alle]); // eslint-disable-line react-hooks/exhaustive-deps

  async function tun(f: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { toast((await f()).text); } catch (e) { setFehler((e as Error).message); }
    await laden();
    setBusy(false);
  }
  const offen = (d?.eintraege ?? []).filter((e) => !e.geprueft_am);
  const pruefen = (ids: number[]) => tun(() => api.post<{ text: string }>(`${F}/automatik/geprueft`, { ids }));

  return createPortal(
    <Dialog open={open} headerText="Automatik: sichere Zahlungseingänge" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              {edit && offen.length > 0 && <Button design="Emphasized" disabled={busy} onClick={() => pruefen(offen.map((e) => e.id))}>Alle {offen.length} als geprüft abhaken</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Sicher ist ein Zahlungseingang nur, wenn die Rechnungsnummer im Verwendungszweck steht oder die IBAN des Zahlers bekannt ist und
        der Betrag genau passt. Alles andere bleibt im Bankimport und wartet auf dich.
      </MessageStrip>
      {d && (
        <FlexBox alignItems="End" wrap="Wrap" style={{ gap: '0.5rem 1rem', marginBottom: '1rem' }}>
          <div>
            <Label for="fi-automatik-modus" showColon>Automatisch buchen</Label><br />
            <Select id="fi-automatik-modus" disabled={!edit || busy} style={{ width: '12rem' }}
                    onChange={(e) => { const modus = (e.detail.selectedOption as HTMLElement).dataset.key as Modus; void tun(() => api.put<{ text: string }>(`${F}/automatik/cfg`, { modus })); }}>
              {MODI.map((m) => <Option key={m.key} data-key={m.key} selected={m.key === d.modus}>{m.text}</Option>)}
            </Select>
          </div>
          <Text style={{ flex: '1 1 16rem' }}>{MODI.find((m) => m.key === d.modus)?.hilfe}</Text>
          <CheckBox text="Geprüfte einblenden" checked={alle} onChange={(e) => setAlle(e.target.checked)} />
        </FlexBox>
      )}
      {!d ? <Text>Lädt …</Text> : d.eintraege.length === 0 ? <Text>Nichts zu prüfen.</Text> : (
        <div role="list">
          {d.eintraege.map((e) => {
            const s = stand(e);
            return (
              <div key={e.id} role="listitem" className="fi-auto">
                <div className="fi-auto-text">
                  <Text style={{ fontWeight: 'bold' }}>{dat(e.datum)} · {e.name || 'ohne Namen'} · {eur(e.betrag)}</Text>
                  <Text>Rechnung {e.rechnungen.join(', ')}</Text>
                  <Label wrappingType="Normal">{e.grund}</Label>
                  {e.meldung && <Text>{e.meldung}</Text>}
                </div>
                <ObjectStatus state={s.state} showDefaultIcon>{s.text}</ObjectStatus>
                {e.geprueft_am
                  ? <Label wrappingType="Normal">geprüft von {e.geprueft_von}</Label>
                  : edit && <Button icon="accept" disabled={busy} accessibleName={`${e.name} ${eur(e.betrag)} als geprüft abhaken`} onClick={() => pruefen([e.id])}>Geprüft</Button>}
              </div>
            );
          })}
        </div>
      )}
      {d?.modus === 'AN' && <Label wrappingType="Normal" style={{ display: 'block', marginTop: '0.75rem' }}>
        Falsch gebucht? Die Buchung in den FI-Belegen stornieren. Das Portal bucht diesen Umsatz danach nicht noch einmal automatisch.</Label>}
    </Dialog>, document.body);
}
