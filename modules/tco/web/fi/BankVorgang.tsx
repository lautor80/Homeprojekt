import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, FlexBox, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { DIALOG_BREITE } from '@core/geraet';
import { F } from './typen';

/**
 * Ein Kontakt zur Bank per FinTS (Server: fi/bankabruf.ts) mit Rückfragen: PIN (wenn nicht gespeichert), TAN-Gerät,
 * TAN bzw. Freigabe in der App (SecureGo plus – dann fragt der Dialog selbst nach, bis freigegeben ist) und die
 * Bestätigung der Empfängerüberprüfung. Genutzt vom Bankimport, vom Bankzugang und von „An Bank senden“.
 *
 *   const bank = useBankVorgang();
 *   const r = await bank.starten({ art: 'abrufen', verbindung: 'tco.bank1' });   // wirft bei Fehler oder Abbruch
 *   … {bank.dialog}
 */
export interface BankErgebnis { text: string; hinweise: string[] }
interface VopPosten { name: string | null; iban: string | null; ergebnis: string; ergebnisText: string; hinweis: string | null }
type Frage =
  | { art: 'pin'; text: string }
  | { art: 'medium'; text: string; optionen: string[] }
  | { art: 'tan'; titel: string; text: string; decoupled: boolean; bild: string | null; hhd: string | null; verfahren: string; warten: number }
  | { art: 'vop'; titel: string; text: string; posten: VopPosten[]; hinweis: string | null };
type Stand = { id: string; fertig: false; frage: Frage } | { id: string; fertig: true; ergebnis: BankErgebnis };
export type BankStart =
  | { art: 'einrichten' | 'abrufen'; verbindung: string }
  | { art: 'senden'; quelle: 'ZAHLUNGSLAUF' | 'SOLL'; ref: string };

const VOP_FARBE: Record<string, 'Positive' | 'Critical' | 'Negative' | 'Information'> = { RCVC: 'Positive', RVMC: 'Critical', RVNM: 'Negative', RVNA: 'Information', PDNG: 'Information' };

export function useBankVorgang() {
  const [stand, setStand] = useState<Extract<Stand, { fertig: false }> | null>(null);
  const [eingabe, setEingabe] = useState('');
  const [busy, setBusy] = useState(false);
  const [titel, setTitel] = useState('Bank');
  const warte = useRef<{ ok: (e: BankErgebnis) => void; nein: (e: Error) => void } | null>(null);

  async function weiter(p: Promise<Stand>) {
    setBusy(true);
    try {
      const s = await p;
      if (s.fertig) { setStand(null); warte.current?.ok(s.ergebnis); warte.current = null; } else {
        setStand((alt) => { if (alt?.frage.art !== s.frage.art) setEingabe(''); return s; });
      }
    } catch (e) {
      setStand(null);
      warte.current?.nein(e as Error);
      warte.current = null;
    } finally {
      setBusy(false);
    }
  }

  function starten(body: BankStart): Promise<BankErgebnis> {
    setTitel(body.art === 'einrichten' ? 'Bankzugang einrichten' : body.art === 'abrufen' ? 'Umsätze von der Bank abrufen' : 'Auftrag an die Bank senden');
    setEingabe('');
    return new Promise((ok, nein) => {
      warte.current = { ok, nein };
      void weiter(api.post<Stand>(`${F}/bank/vorgang`, body));
    });
  }

  const antworten = (a: Record<string, unknown>) => { if (stand) void weiter(api.post<Stand>(`${F}/bank/vorgang/${stand.id}`, a)); };

  // Freigabe in der App: in den Abständen der Bank nachfragen, bis freigegeben (oder abgebrochen) ist
  const f = stand?.frage;
  useEffect(() => {
    if (!stand || busy || f?.art !== 'tan' || !f.decoupled) return;
    const t = setTimeout(() => antworten({}), Math.max(2, f.warten) * 1000);
    return () => clearTimeout(t);
  }, [stand, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const kopf = f && 'titel' in f ? f.titel : titel;
  const ok = (): Record<string, unknown> | null => {
    if (!f) return null;
    if (f.art === 'pin') return eingabe.trim() ? { pin: eingabe.trim() } : null;
    if (f.art === 'medium') return eingabe.trim() ? { medium: eingabe.trim() } : null;
    if (f.art === 'tan') return f.decoupled ? {} : eingabe.trim() ? { tan: eingabe.trim() } : null;
    return { bestaetigt: true };
  };
  const antwort = ok();

  const dialog = createPortal(
    <Dialog open={!!stand} headerText={kopf} style={{ width: DIALOG_BREITE.M }} onClose={() => { if (stand && !busy) antworten({ abbrechen: true }); }}
            footer={<FussLeiste endContent={<>
              {f?.art === 'vop'
                ? <Button design="Negative" disabled={busy} onClick={() => antworten({ bestaetigt: true })}>Trotzdem ausführen</Button>
                : f?.art === 'tan' && f.decoupled
                  ? <Button disabled={busy} onClick={() => antworten({})}>Ich habe freigegeben</Button>
                  : <Button design="Emphasized" disabled={busy || !antwort} onClick={() => antwort && antworten(antwort)}>Weiter</Button>}
              <Button disabled={busy} onClick={() => antworten({ abbrechen: true })}>Abbrechen</Button>
            </>} />}>
      {f && (
        <FlexBox direction="Column" style={{ gap: '0.75rem' }}>
          <Text style={{ whiteSpace: 'pre-line' }}>{f.text}</Text>
          {f.art === 'pin' && (
            <div><Label required>PIN</Label><br />
              <Input type="Password" value={eingabe} onInput={(e) => setEingabe(e.target.value)} style={{ width: '100%' }}
                     onKeyDown={(e) => { if (e.key === 'Enter' && antwort) antworten(antwort); }} />
            </div>
          )}
          {f.art === 'medium' && (
            <div><Label required>TAN-Medium (Gerät)</Label><br />
              {f.optionen.length
                ? <Select style={{ width: '100%' }} onChange={(e) => setEingabe((e.detail.selectedOption as HTMLElement).dataset.m ?? '')}>
                    <Option data-m="" selected={!eingabe}>– bitte wählen –</Option>
                    {f.optionen.map((m) => <Option key={m} data-m={m} selected={eingabe === m}>{m}</Option>)}
                  </Select>
                : <Input value={eingabe} placeholder="z. B. iPhone Max" onInput={(e) => setEingabe(e.target.value)} style={{ width: '100%' }} />}
            </div>
          )}
          {f.art === 'tan' && (
            <>
              {f.bild && <img src={f.bild} alt="Grafik für die TAN-App" style={{ maxWidth: '14rem', alignSelf: 'center' }} />}
              {f.hhd && <Text style={{ fontFamily: 'monospace' }}>{f.hhd}</Text>}
              {f.decoupled
                ? <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}><BusyIndicator active size="S" delay={0} /><Text>Warte auf die Freigabe in der App ({f.verfahren}) – der Dialog prüft selbst nach.</Text></FlexBox>
                : <div><Label required>TAN</Label><br />
                    <Input value={eingabe} onInput={(e) => setEingabe(e.target.value)} style={{ width: '12rem' }}
                           onKeyDown={(e) => { if (e.key === 'Enter' && antwort) antworten(antwort); }} />
                  </div>}
            </>
          )}
          {f.art === 'vop' && (
            <>
              {f.hinweis && <MessageStrip design="Critical" hideCloseButton>{f.hinweis}</MessageStrip>}
              {f.posten.map((p, i) => (
                <FlexBox key={i} justifyContent="SpaceBetween" style={{ gap: '1rem', borderBottom: '1px solid var(--sapList_BorderColor)', paddingBottom: '0.25rem' }}>
                  <div><Text>{p.name ?? '–'}</Text><br /><Label>{p.iban ?? ''}{p.hinweis ? ` · Bank: ${p.hinweis}` : ''}</Label></div>
                  <ObjectStatus state={VOP_FARBE[p.ergebnis] ?? 'None'} showDefaultIcon>{p.ergebnisText}</ObjectStatus>
                </FlexBox>
              ))}
            </>
          )}
          {busy && f.art !== 'tan' && <BusyIndicator active size="S" delay={0} />}
        </FlexBox>
      )}
    </Dialog>, document.body);

  return { starten, dialog, laeuft: !!stand || busy };
}
