import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Card, CardHeader, Dialog, FlexBox, Input, Label, Link, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { schnittstelleLink } from '@core/schnittstellen';
import { useCan } from '@core/session';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { DIALOG_BREITE } from '@core/geraet';
import { F } from './typen';
import { useBankVorgang } from './BankVorgang';

/** Bankzugang per FinTS (Server fi/bankabruf.ts): Stand je Zugang, TAN-Verfahren und -Gerät, Einrichten, Abruf */
export interface BankKontoInfo { iban: string; inhaber: string; produkt: string; fiKonto: string | null; umsaetze: boolean; auszuege: boolean; senden: string[] }
export interface ZugangInfo {
  id: string; text: string; eingerichtet: boolean; pinGespeichert: boolean; senden: boolean; bank: string | null;
  verfahren: { code: string; name: string; decoupled: boolean; mediumNoetig: boolean }[]; tanVerfahren: string | null; tanMedium: string | null;
  konten: BankKontoInfo[]; eingerichtetAm: string | null; scaAm: string | null; letzterAbruf: string | null; letzterFehler: string | null;
}

const zeit = (s: string | null) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}` : '–');

export function BankZugangDialog({ open, onClose, onAbgerufen }: { open: boolean; onClose: () => void; onAbgerufen?: () => void }) {
  const [zugaenge, setZugaenge] = useState<ZugangInfo[]>([]);
  const [wahl, setWahl] = useState<Record<string, { tanVerfahren: string | null; tanMedium: string }>>({});
  const [ok, setOk] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bank = useBankVorgang();
  const admin = useCan()('core.settings:edit');

  const laden = () => api.get<{ zugaenge: ZugangInfo[] }>(`${F}/bank/zugaenge`).then((r) => {
    setZugaenge(r.zugaenge);
    setWahl(Object.fromEntries(r.zugaenge.map((z) => [z.id, { tanVerfahren: z.tanVerfahren, tanMedium: z.tanMedium ?? '' }])));
  }).catch((e) => setFehler((e as Error).message));
  useEffect(() => { if (open) { setOk(null); setFehler(null); void laden(); } }, [open]);

  async function vorgang(art: 'einrichten' | 'abrufen', id: string) {
    setOk(null); setFehler(null); setBusy(true);
    try {
      const r = await bank.starten({ art, verbindung: id });
      setOk([r.text, ...r.hinweise].join('\n'));
      if (art === 'abrufen') onAbgerufen?.();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); void laden(); }
  }

  async function speichern(id: string) {
    setOk(null); setFehler(null);
    try { await api.put(`${F}/bank/zugaenge/${id}`, wahl[id]); setOk('TAN-Verfahren gespeichert.'); void laden(); } catch (e) { setFehler((e as Error).message); }
  }

  return createPortal(<>
    <Dialog open={open} headerText="Bankzugang (FinTS)" resizable style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {ok && <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{ok}</MessageStrip>}
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{fehler}</MessageStrip>}
      <FlexBox direction="Column" style={{ gap: '1rem' }}>
        {zugaenge.map((z) => (
          <Card key={z.id} header={<CardHeader titleText={`${z.text}${z.bank ? ` – ${z.bank}` : ''}`}
                                               subtitleText={!z.eingerichtet ? 'nicht eingerichtet' : z.eingerichtetAm ? `eingerichtet am ${zeit(z.eingerichtetAm)}` : 'Zugangsdaten eingetragen – noch nicht eingerichtet'} />}>
            <div style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {!z.eingerichtet && <Text>Adresse der Bank, Bankleitzahl, Anmeldename und Produkt-ID unter {admin ? <Link href={schnittstelleLink('Bank (FinTS)')}>Administration → Schnittstellen → Bank (FinTS)</Link> : 'Administration → Schnittstellen → Bank (FinTS)'} eintragen (Administrator), danach hier „Einrichten“.</Text>}
              {z.eingerichtet && (
                <>
                  <FlexBox wrap="Wrap" style={{ gap: '1.5rem' }}>
                    <div><Label>PIN</Label><br /><Text>{z.pinGespeichert ? 'gespeichert (automatischer Abruf möglich)' : 'nicht gespeichert – das Portal fragt jedes Mal'}</Text></div>
                    <div><Label>Letzter Abruf</Label><br /><Text>{zeit(z.letzterAbruf)}</Text></div>
                    <div><Label>Letzte Freigabe (TAN)</Label><br /><Text>{zeit(z.scaAm)}</Text></div>
                    <div><Label>Aufträge senden</Label><br /><ObjectStatus state={z.senden ? 'Positive' : 'None'}>{z.senden ? 'eingeschaltet' : 'aus'}</ObjectStatus></div>
                  </FlexBox>
                  {z.letzterFehler && <MessageStrip design="Critical" hideCloseButton>{z.letzterFehler}</MessageStrip>}
                  {z.verfahren.length > 0 && (
                    <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '1rem' }}>
                      <div><Label>TAN-Verfahren</Label><br />
                        <Select style={{ width: '16rem' }} onChange={(e) => setWahl({ ...wahl, [z.id]: { ...wahl[z.id], tanVerfahren: (e.detail.selectedOption as HTMLElement).dataset.c ?? null } })}>
                          {z.verfahren.map((v) => <Option key={v.code} data-c={v.code} selected={wahl[z.id]?.tanVerfahren === v.code}>{v.name}{v.decoupled ? ' (Freigabe in der App)' : ''}</Option>)}
                        </Select>
                      </div>
                      <div><Label>TAN-Medium (Gerät)</Label><br />
                        <Input style={{ width: '12rem' }} value={wahl[z.id]?.tanMedium ?? ''} placeholder="nur wenn die Bank es verlangt"
                               onInput={(e) => setWahl({ ...wahl, [z.id]: { ...wahl[z.id], tanMedium: e.target.value } })} />
                      </div>
                      <Button onClick={() => speichern(z.id)}>Speichern</Button>
                    </FlexBox>
                  )}
                  {z.konten.length > 0 && (
                    <div>
                      <Label>Konten</Label>
                      {z.konten.map((k) => (
                        <FlexBox key={k.iban} wrap="Wrap" justifyContent="SpaceBetween" style={{ gap: '1rem', padding: '0.25rem 0', borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                          <Text>{k.iban} · {k.produkt || k.inhaber}</Text>
                          <Text>{k.fiKonto ? `FI-Konto ${k.fiKonto}` : 'noch keinem FI-Konto zugeordnet'}</Text>
                          <Label>{[k.umsaetze ? 'Umsätze' : '', k.auszuege ? 'PDF-Auszüge' : '', k.senden.includes('UEBERWEISUNG') ? 'Sammelüberweisung' : '', k.senden.includes('LASTSCHRIFT') ? 'Sammellastschrift' : ''].filter(Boolean).join(' · ')}</Label>
                        </FlexBox>
                      ))}
                    </div>
                  )}
                  <FlexBox style={{ gap: '0.5rem' }}>
                    <Button icon="connected" disabled={busy} onClick={() => vorgang('einrichten', z.id)}>{z.eingerichtetAm ? 'Neu einrichten' : 'Einrichten'}</Button>
                    {z.eingerichtetAm && <Button icon="download" design="Emphasized" disabled={busy} onClick={() => vorgang('abrufen', z.id)}>Jetzt abrufen</Button>}
                  </FlexBox>
                </>
              )}
            </div>
          </Card>
        ))}
      </FlexBox>
    </Dialog>
    {bank.dialog}
  </>, document.body);
}
