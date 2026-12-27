import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckBox, Dialog, FlexBox, Label, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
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

type Teil = 'zahlungen' | 'belege';
/** Umschalter im Dialog „Automatik“: Zahlungseingänge buchen | Belege zuordnen */
function TeilWahl({ teil, setTeil }: { teil: Teil; setTeil: (t: Teil) => void }) {
  return (
    <SegmentedButton style={{ marginBottom: '0.75rem' }} onSelectionChange={(e) => setTeil((e.detail.selectedItems[0] as HTMLElement).dataset.t as Teil)}>
      <SegmentedButtonItem data-t="zahlungen" selected={teil === 'zahlungen'}>Zahlungseingänge</SegmentedButtonItem>
      <SegmentedButtonItem data-t="belege" selected={teil === 'belege'}>Belege</SegmentedButtonItem>
    </SegmentedButton>
  );
}

export function AutomatikDialog({ open, start, edit, onClose }: { open: boolean; start: Teil; edit: boolean; onClose: () => void }) {
  const [teil, setTeil] = useState<Teil>(start);
  useEffect(() => { if (open) setTeil(start); }, [open, start]);
  return teil === 'belege'
    ? <BelegeDialog open={open} edit={edit} onClose={onClose} wahl={<TeilWahl teil={teil} setTeil={setTeil} />} />
    : <ZahlungenDialog open={open} edit={edit} onClose={onClose} wahl={<TeilWahl teil={teil} setTeil={setTeil} />} />;
}

function ZahlungenDialog({ open, edit, onClose, wahl }: { open: boolean; edit: boolean; onClose: () => void; wahl: ReactNode }) {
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
      {wahl}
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
      {d && d.eintraege.length > 0 && <Label wrappingType="Normal" style={{ display: 'block', marginTop: '0.75rem' }}>
        „Passt nicht“ lehnt nur diesen Vorschlag ab – der Beleg bleibt offen und lässt sich in den FI-Belegen an der richtigen Buchung zuordnen.
        Abgelehnte Vorschläge stehen unter „Geprüfte einblenden“ und lassen sich dort zurücknehmen.</Label>}
      {d?.modus === 'AN' && <Label wrappingType="Normal" style={{ display: 'block', marginTop: '0.75rem' }}>
        Falsch gebucht? Die Buchung in den FI-Belegen stornieren. Das Portal bucht diesen Umsatz danach nicht noch einmal automatisch.</Label>}
    </Dialog>, document.body);
}

interface BelegEintrag {
  dok: number; internenr: string; datum: string; betrag: number; buchungstext: string; titel: string; korrespondent: string; belegdatum: string | null;
  status: 'PROBE' | 'VORSCHLAG' | 'ZUGEORDNET' | 'FEHLER'; grund: string; meldung: string | null; geprueft_am: string | null; geprueft_von: string | null; zugeordnet: boolean;
}
const BELEG_MODI: { key: Modus; text: string; hilfe: string }[] = [
  { key: 'AUS', text: 'Aus', hilfe: 'Neue Belege werden nicht mit gebuchten Zahlungen verglichen.' },
  { key: 'PROBE', text: 'Probelauf', hilfe: 'Es wird nichts automatisch zugeordnet. Hier siehst du, welcher Beleg zu welcher Zahlung gehört, und kannst ihn mit einem Klick zuordnen.' },
  { key: 'AN', text: 'An', hilfe: 'Sichere Belege werden stündlich der gebuchten Zahlung zugeordnet. Passt nur der Betrag, wartet der Vorschlag hier auf dich.' },
];
/** mit „Passt nicht“ abgelehnt: abgehakt, ohne dass der Beleg zugeordnet wurde */
const abgelehnt = (e: BelegEintrag) => !!e.geprueft_am && !e.zugeordnet && (e.status === 'PROBE' || e.status === 'VORSCHLAG');
function belegStand(e: BelegEintrag): { state: 'Positive' | 'Critical' | 'Negative' | 'Information' | 'None'; text: string } {
  if (e.status === 'FEHLER') return { state: 'Negative', text: 'nicht zugeordnet' };
  if (abgelehnt(e)) return { state: 'None', text: 'abgelehnt – passt nicht' };
  if (e.status === 'ZUGEORDNET') return e.zugeordnet ? { state: 'Positive', text: 'zugeordnet' } : { state: 'Critical', text: 'zugeordnet, inzwischen gelöst' };
  if (e.zugeordnet) return { state: 'Positive', text: 'inzwischen zugeordnet' };
  return e.status === 'PROBE' ? { state: 'Information', text: 'Probe: wäre zugeordnet worden' } : { state: 'Critical', text: 'bitte bestätigen' };
}

/** Neue Belege zu schon gebuchten Zahlungen (server/fi/belegauto.ts) */
function BelegeDialog({ open, edit, onClose, wahl }: { open: boolean; edit: boolean; onClose: () => void; wahl: ReactNode }) {
  const [d, setD] = useState<{ modus: Modus; eintraege: BelegEintrag[] } | null>(null);
  const [alle, setAlle] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<{ modus: Modus; eintraege: BelegEintrag[] }>(`${F}/automatik/belege${qs({ alle: alle ? 1 : 0 })}`).then(setD).catch((e) => setFehler(e.message));
  useEffect(() => { if (open) { setFehler(null); void laden(); } }, [open, alle]); // eslint-disable-line react-hooks/exhaustive-deps
  async function tun(f: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { toast((await f()).text); } catch (e) { setFehler((e as Error).message); }
    await laden();
    setBusy(false);
  }
  const pruefen = (doks: number[]) => tun(() => api.post<{ text: string }>(`${F}/automatik/belege/geprueft`, { doks }));
  // gesammelt abhaken nur, was schon zugeordnet ist – ein Vorschlag soll nicht versehentlich verschwinden
  const fertig = (d?.eintraege ?? []).filter((e) => !e.geprueft_am && e.status === 'ZUGEORDNET');

  return createPortal(
    <Dialog open={open} headerText="Automatik: Belege zu gebuchten Zahlungen" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              {edit && fertig.length > 0 && <Button design="Emphasized" disabled={busy} onClick={() => pruefen(fertig.map((e) => e.dok))}>{fertig.length} zugeordnete abhaken</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {wahl}
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Kommt eine Rechnung erst nach der Zahlung an, sucht das Portal die passende Buchung ohne Beleg. Sicher ist der Treffer nur, wenn der
        Betrag genau gleich ist und der Buchungstext den Absender nennt. Gebucht wird dabei nichts.
      </MessageStrip>
      {d && (
        <FlexBox alignItems="End" wrap="Wrap" style={{ gap: '0.5rem 1rem', marginBottom: '1rem' }}>
          <div>
            <Label for="fi-belegautomatik-modus" showColon>Automatisch zuordnen</Label><br />
            <Select id="fi-belegautomatik-modus" disabled={!edit || busy} style={{ width: '12rem' }}
                    onChange={(e) => { const modus = (e.detail.selectedOption as HTMLElement).dataset.key as Modus; void tun(() => api.put<{ text: string }>(`${F}/automatik/belege/cfg`, { modus })); }}>
              {BELEG_MODI.map((m) => <Option key={m.key} data-key={m.key} selected={m.key === d.modus}>{m.text}</Option>)}
            </Select>
          </div>
          <Text style={{ flex: '1 1 16rem' }}>{BELEG_MODI.find((m) => m.key === d.modus)?.hilfe}</Text>
          <CheckBox text="Geprüfte einblenden" checked={alle} onChange={(e) => setAlle(e.target.checked)} />
        </FlexBox>
      )}
      {!d ? <Text>Lädt …</Text> : d.eintraege.length === 0 ? <Text>Nichts zu prüfen.</Text> : (
        <div role="list">
          {d.eintraege.map((e) => {
            const s = belegStand(e);
            const name = e.korrespondent || e.titel || `Beleg ${e.dok}`;
            return (
              <div key={e.dok} role="listitem" className="fi-auto">
                <div className="fi-auto-text">
                  <Text style={{ fontWeight: 'bold' }}>{name} · {eur(Math.abs(e.betrag))}</Text>
                  <Link href={`/api/m/tco/fi/belege/${e.dok}/pdf`} target="_blank" wrappingType="Normal">Beleg {e.dok}: {e.titel || 'ohne Titel'}{e.belegdatum ? ` vom ${dat(e.belegdatum)}` : ''}</Link>
                  <Text>Zahlung vom {dat(e.datum)}: {e.buchungstext} (intern {Number(e.internenr)})</Text>
                  <Label wrappingType="Normal">{e.grund}</Label>
                  {e.meldung && <Text>{e.meldung}</Text>}
                </div>
                <ObjectStatus state={s.state} showDefaultIcon>{s.text}</ObjectStatus>
                {e.geprueft_am ? <>
                  <Label wrappingType="Normal">{abgelehnt(e) ? 'abgelehnt' : 'geprüft'} von {e.geprueft_von}</Label>
                  {edit && abgelehnt(e) && <Button icon="undo" disabled={busy} accessibleName={`${name}: Ablehnung zurücknehmen`}
                    onClick={() => tun(() => api.post<{ text: string }>(`${F}/automatik/belege/${e.dok}/offen`, {}))}>Zurücknehmen</Button>}
                </> : edit && <>
                  {e.status !== 'ZUGEORDNET' && !e.zugeordnet && <Button design="Emphasized" icon="attachment" disabled={busy} accessibleName={`${name}: Beleg zuordnen`}
                    onClick={() => tun(() => api.post<{ text: string }>(`${F}/automatik/belege/${e.dok}/zuordnen`, {}))}>Zuordnen</Button>}
                  <Button icon="accept" disabled={busy} accessibleName={`${name} als geprüft abhaken`} onClick={() => pruefen([e.dok])}>{e.status === 'ZUGEORDNET' ? 'Geprüft' : 'Passt nicht'}</Button>
                </>}
              </div>
            );
          })}
        </div>
      )}
      {d?.modus === 'AN' && <Label wrappingType="Normal" style={{ display: 'block', marginTop: '0.75rem' }}>
        Falsch zugeordnet? Den Beleg an der Buchung lösen. Das Portal ordnet ihn danach nicht noch einmal automatisch zu.</Label>}
    </Dialog>, document.body);
}
