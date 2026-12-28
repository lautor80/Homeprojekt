import { Fragment, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, FlexBox, Input, Label, MessageStrip, Text } from '@ui5/webcomponents-react';
import { ApiError, api } from '@core/api';
import { einstellungSetzen } from '@core/benutzerEinstellungen';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { sperreSetzen } from '@core/sperre';
import { toast } from '@core/toast';
import { dat, eur } from '../../util';
import { F, type Anteil, type Vorschlag, type Zeile } from '../typen';
import { gegenkontenVon, teilVorzeichen, UNTERZEILEN, vorzeichen } from './regeln';
import './neu.css';

/** Umschalter zwischen bisheriger und neuer Ansicht – je Benutzer gemerkt, gilt auf allen Geräten */
export function AnsichtKnopf({ nach }: { nach: 'neu' | 'bisher' }) {
  return (
    <Button icon="switch-views" tooltip={nach === 'neu' ? 'Zur neuen Ansicht mit Aufgabenleiste, Suche und Seitenbereich wechseln – zurück geht es jederzeit' : 'Zur bisherigen Ansicht der FI-Belege wechseln'}
            onClick={() => { einstellungSetzen('fi.ansicht', nach).catch((e) => toast(`Ansicht nicht gespeichert: ${(e as Error).message}`, 7000)); }}>
      {nach === 'neu' ? 'Neue Ansicht' : 'Bisherige Ansicht'}
    </Button>
  );
}

/** Betrag mit Vorzeichen und Farbe – der Eingang ist nicht nur an der Farbe zu erkennen */
export function Betrag({ konto, betrag, gross }: { konto: string; betrag: number; gross?: boolean }) {
  const v = vorzeichen(konto, betrag);
  return <span className={`fi-n__betrag${v === '+' ? ' fi-n__betrag--ein' : v === '−' ? ' fi-n__betrag--aus' : ''}${gross ? ' fi-n__betrag--gross' : ''}`}>{v}{eur(Math.abs(betrag))}</span>;
}

const teilbetrag = (z: Zeile, a: Anteil) => (a.betrag === null ? '' : `${teilVorzeichen(z, a.betrag)}${eur(Math.abs(a.betrag))}`);

/** Unterzeilen der Liste (Torsten, 24.12.2026): je Gegenkonto eine Zeile mit Teilbetrag, nur bei mehreren Gegenkonten */
export function Unterzeilen({ z }: { z: Zeile }) {
  const [alle, setAlle] = useState(false);
  const l = gegenkontenVon(z);
  if (l.length < 2) return null;
  return <>
    {(alle ? l : l.slice(0, UNTERZEILEN)).map((a) => <Fragment key={a.konto}>
      <span className="fi-n__teil fi-n__leise">{a.konto} {a.name}</span>
      <span className="fi-n__teilbetrag fi-n__leise">{teilbetrag(z, a)}</span>
    </Fragment>)}
    {l.length > UNTERZEILEN && <button type="button" className="fi-n__teil fi-n__teilmehr" aria-expanded={alle} onClick={(e) => { e.stopPropagation(); setAlle(!alle); }}>
      {alle ? 'weniger anzeigen' : `+ ${l.length - UNTERZEILEN} weitere`}</button>}
  </>;
}

/** Gegenkonten im Seitenbereich: alle, bei mehreren mit Teilbetrag */
export function GegenkontenAngabe({ z }: { z: Zeile }) {
  const l = gegenkontenVon(z);
  if (l.length < 2) return <>{l[0].konto} {l[0].name}</>;
  return <>{l.map((a) => <div key={a.konto} className="fi-n__angabe-teil"><span>{a.konto} {a.name}</span><span className="fi-n__zahlen">{teilbetrag(z, a)}</span></div>)}</>;
}

/** Vorschlag übernehmen: Die eigene Rechnung der Buchung legt der Server bei Bedarf erst in Paperless ab, alles andere liegt dort schon */
export const vorschlagZuordnen = (v: Vorschlag, internenr: string, ziele: string[]) => (v.rgnr
  ? api.post<{ text: string; warnungen: string[] }>(`${F}/belege/rechnung`, { internenr })
  : api.post<{ text: string; warnungen: string[] }>(`${F}/belege/zuordnen`, { internenr: ziele, doks: [v.id], dauer: !!v.dauer }));

/** kurze Aktion an einer Buchung: Sperre setzen, ausführen, freigeben (die Dialoge halten die Sperre, solange sie offen sind) */
export async function mitSperre<T>(internenr: string, fn: () => Promise<T>): Promise<T> {
  let frei: () => void = () => undefined;
  try {
    frei = await sperreSetzen('FIBELEG', internenr, { bezeichnung: `FI-Buchung ${internenr}` });
  } catch (e) {
    // ohne Sperrrecht nicht blockieren (wie useSperre), alles andere – vor allem „bearbeitet gerade …“ – melden
    if (!(e instanceof ApiError && e.status === 403)) throw e;
  }
  try { return await fn(); } finally { frei(); }
}

const GRUENDE = ['Umbuchung zwischen eigenen Konten', 'Kontoführung der Bank', 'Zinsen der Bank', 'Kein Beleg erhalten'];

export interface KeinBelegZiel { internenr: string[]; datum: string; text: string; konto: string; betrag: number; /** mehrere Buchungen gesammelt: je Buchung eine Zeile zur Kontrolle */ auswahl?: string[] }
export function KeinBelegDialog({ ziel, onClose, onDone }: { ziel: KeinBelegZiel | null; onClose: () => void; onDone: () => void }) {
  const [grund, setGrund] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setGrund(''); setFehler(null); }, [ziel]);
  async function sichern() {
    if (!ziel || !grund.trim() || busy) return;
    setBusy(true); setFehler(null);
    try {
      const r = await mitSperre(ziel.internenr[0], () => api.post<{ text: string }>(`${F}/kein-beleg`, { internenr: ziel.internenr, grund }));
      toast(r.text); onDone(); onClose();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open={!!ziel} headerText="Kein Beleg nötig" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!grund.trim()} loading={busy} onClick={sichern}>Übernehmen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {ziel?.auswahl && ziel.auswahl.length > 1 && <>
        <Text>{ziel.auswahl.length} Buchungen bekommen denselben Grund:</Text>
        <ul className="fi-n__auswahl" tabIndex={0} aria-label="Gewählte Buchungen">{ziel.auswahl.map((t, i) => <li key={i}>{t}</li>)}</ul>
      </>}
      {ziel && !(ziel.auswahl && ziel.auswahl.length > 1) && <Text>{dat(ziel.datum)} · {ziel.text} · {eur(Math.abs(ziel.betrag))}{ziel.internenr.length > 1 ? ` · ${ziel.internenr.length} Buchungen (Sammelbeleg)` : ''}</Text>}
      <FlexBox direction="Column" style={{ gap: '0.5rem', marginTop: '0.75rem' }}>
        <Label required for="fi-n-grund">Grund</Label>
        <Input id="fi-n-grund" value={grund} maxlength={200} placeholder="z. B. Umbuchung vom Darlehen auf das Bankkonto" style={{ width: '100%' }}
               onInput={(e) => setGrund(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void sichern(); }} />
        <FlexBox wrap="Wrap" style={{ gap: '0.25rem' }}>
          {GRUENDE.map((g) => <Button key={g} design="Transparent" onClick={() => setGrund(g)}>{g}</Button>)}
        </FlexBox>
        <Text className="portal-muted portal-small">{(ziel?.auswahl?.length ?? 0) > 1 ? 'Die Buchungen verschwinden' : 'Die Buchung verschwindet'} aus „Ohne Beleg“. Grund, Name und Datum bleiben sichtbar, auch für die Kassenprüfer. Ordnest du später doch einen Beleg zu, entfällt die Markierung.</Text>
      </FlexBox>
    </Dialog>, document.body);
}
