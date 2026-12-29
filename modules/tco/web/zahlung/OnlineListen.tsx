import { useEffect, useState } from 'react';
import { Button, MessageStrip, ObjectStatus, Option, Select } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Empty, Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { OZ } from './JetztBezahlen';
import '../haushalt/haushalt.css';

/**
 * Reiter „Vorkasse Halle“ und „Online-Zahlungen“ der bisherigen Ansicht von „Onlinezahlungen“ (bis 27.12.2026 unten im Kapitel Einstellungen → Online-Zahlung):
 * Vorkassen der Hallenbuchungen mit „Zahlungseingang bestätigen“ und alle Zahlversuche des Portals mit Stand, Ergebnis und
 * Klärungsfällen. Den Bestätigen-Dialog nutzt auch die Platzverwaltung im Dialog der Buchung.
 */
/** Vorkasse einer Hallenbuchung (Übersicht für den Kassenwart) */
interface Vorkasse {
  bid: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT'; status_text: string; bis: string; datum: string;
  freiwillig?: boolean;
  von: string | null; bis_uhr: string | null; platz: string | null; kunde: string; erledigt_von: string | null; rgnr: string | null; bemerkung: string | null; zahlung: string | null;
}
const VK_STATE: Record<Vorkasse['status'], 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  OFFEN: 'Critical', BEZAHLT: 'Positive', BESTAETIGT: 'Positive', VERFALLEN: 'None', STORNIERT: 'None',
};
interface Zahlung {
  id: number; referenz: string; anbieter_text: string; ziel_text: string; bezug: string | null; name: string | null; betrag: number; text: string;
  status: string; status_text: string; angelegt_am: string; bezahlt_am: string | null; internenr: string | null; ergebnis: string | null;
  klaerung: string | null; geklaert: boolean; fehler: string | null; transaktion: string | null; nachbuchung?: boolean;
}
const STATE: Record<string, 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  NEU: 'None', OFFEN: 'Information', BEZAHLT: 'Positive', FEHLGESCHLAGEN: 'Negative', ABGELAUFEN: 'None', ABGEBROCHEN: 'None',
};

type Lauf = <T extends { text?: string }>(fn: () => Promise<T>) => Promise<void>;
/** Aktion mit Meldung und anschließendem Neuladen; Fehler stehen über der Liste */
function useLauf(neu: () => Promise<unknown>): { busy: boolean; error: string | null; setError: (t: string | null) => void; lauf: Lauf } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lauf: Lauf = async (fn) => {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 7000); await neu(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, error, setError, lauf };
}

export const vorkasseBestaetigen = (bid: string, bemerkung: string) => api.post<{ text: string }>(`${OZ}/vorkasse/${bid}/bestaetigen`, { bemerkung });

/** Rückfrage „Zahlungseingang bestätigen“ mit Pflichtangabe, wie bezahlt wurde */
export function VorkasseBestaetigenDialog({ v, onCancel, onConfirm }: {
  v: { datum: string; von: string | null; kunde: string; betrag: number } | null; onCancel: () => void; onConfirm: (grund: string) => void;
}) {
  return (
    <ConfirmDialog open={!!v} title="Zahlungseingang bestätigen" askReason confirmText="Bestätigen"
                   text={v ? `Hallenbuchung ${dat(v.datum)} ${v.von ?? ''} Uhr von ${v.kunde} über ${eur(v.betrag)}: Die Buchung gilt damit und wird wie jede andere über die App „Rechnungen verwalten“ abgerechnet – eine Online-Zahlung ist dann nicht mehr möglich.\n\nBitte angeben, wie bezahlt wurde (z. B. „bar beim Hallenwart“).` : ''}
                   onCancel={onCancel} onConfirm={onConfirm} />
  );
}

export function VorkasseListe() {
  const admin = useCan()('tco.onlinezahlung:admin');
  const [liste, setListe] = useState<Vorkasse[] | null>(null);
  const [bestaetigen, setBestaetigen] = useState<Vorkasse | null>(null);
  const laden = () => api.get<{ liste: Vorkasse[] }>(`${OZ}/vorkasse`).then((x) => setListe(x.liste));
  const { busy, error, setError, lauf } = useLauf(laden);
  useEffect(() => { laden().catch((e) => setError((e as Error).message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const offen = (liste ?? []).filter((v) => v.status === 'OFFEN').length;
  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {liste && (
        <Section title="Vorkasse Hallenbuchungen" count={liste.length} flush
                 actions={offen > 0 ? <ObjectStatus state="Critical" showDefaultIcon>{offen} offen</ObjectStatus> : undefined}>
          {liste.length === 0 ? <Empty>Keine Hallenbuchung mit Vorkasse in den letzten 60 Tagen.</Empty> : (
            <div className="hh-roll">
              <table className="hh-tab">
                <thead><tr><th>Termin</th><th>Wer</th><th className="z">Betrag</th><th>Stand</th><th>Rechnung / Zahlung</th><th /></tr></thead>
                <tbody>
                  {liste.map((v) => (
                    <tr key={v.bid}>
                      <td className="name"><b>{dat(v.datum)} {v.von ?? ''}{v.bis_uhr ? `–${v.bis_uhr}` : ''}</b><small>{v.platz ?? ''} · Buchung {v.bid}</small></td>
                      <td className="name">{v.kunde}{v.freiwillig && <small>freiwillig online</small>}</td>
                      <td className="z">{eur(v.betrag)}</td>
                      <td><ObjectStatus state={VK_STATE[v.status]}>{v.status === 'OFFEN' ? `${v.status_text} bis ${v.bis} Uhr` : v.status_text}</ObjectStatus>
                        {v.erledigt_von && v.status === 'BESTAETIGT' && <small style={{ display: 'block' }} className="portal-muted">von {v.erledigt_von}{v.bemerkung ? ` – ${v.bemerkung}` : ''}</small>}</td>
                      <td className="name">{v.rgnr ? `Rechnung ${v.rgnr}` : ''}{v.zahlung && <small>{v.zahlung}</small>}</td>
                      <td>
                        {admin && v.status === 'OFFEN' && (
                          <Button design="Transparent" icon="accept" disabled={busy}
                                  onClick={() => setBestaetigen(v)}>
                            Zahlungseingang bestätigen
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}
      <VorkasseBestaetigenDialog v={bestaetigen} onCancel={() => setBestaetigen(null)}
                                 onConfirm={(grund) => { const v = bestaetigen!; setBestaetigen(null); lauf(() => vorkasseBestaetigen(v.bid, grund)); }} />
    </>
  );
}

export function OnlineZahlungenListe({ filter, onFilter }: { filter: string; onFilter: (f: string) => void }) {
  const admin = useCan()('tco.onlinezahlung:admin');
  const [liste, setListe] = useState<{ zahlungen: Zahlung[] } | null>(null);
  const laden = () => api.get<{ zahlungen: Zahlung[] }>(`${OZ}/liste${filter ? `?status=${filter}` : ''}`).then(setListe);
  const { busy, error, setError, lauf } = useLauf(laden);
  useEffect(() => { laden().catch((e) => setError((e as Error).message)); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const klaeren = (liste?.zahlungen ?? []).filter((z) => z.klaerung && !z.geklaert);
  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Section title="Online-Zahlungen" count={liste ? liste.zahlungen.length : undefined} flush>
        <div className="hh-leiste" style={{ alignItems: 'flex-end', padding: '0 1rem' }}>
          <label className="hh-feld"><span>Stand</span>
            <Select onChange={(e) => { const f = (e.detail.selectedOption as HTMLElement).dataset.f ?? ''; onFilter(f); }}>
              <Option data-f="" selected={!filter}>alle (letzte 90 Tage)</Option>
              <Option data-f="KLAEREN" selected={filter === 'KLAEREN'}>zu klären</Option>
              <Option data-f="BEZAHLT" selected={filter === 'BEZAHLT'}>bezahlt</Option>
              <Option data-f="OFFEN" selected={filter === 'OFFEN'}>wartet auf Zahlung</Option>
              <Option data-f="FEHLGESCHLAGEN" selected={filter === 'FEHLGESCHLAGEN'}>fehlgeschlagen</Option>
              <Option data-f="ABGELAUFEN" selected={filter === 'ABGELAUFEN'}>abgelaufen</Option>
            </Select></label>
          {klaeren.length > 0 && <ObjectStatus state="Critical" showDefaultIcon>{klaeren.length} zu klären</ObjectStatus>}
        </div>
        {!liste ? null : liste.zahlungen.length === 0 ? <Empty>Keine Online-Zahlung in diesem Zeitraum.</Empty> : (
          <div className="hh-roll">
            <table className="hh-tab">
              <thead><tr><th>Referenz</th><th>Wofür</th><th>Wer</th><th className="z">Betrag</th><th>Stand</th><th>Ergebnis</th><th /></tr></thead>
              <tbody>
                {liste.zahlungen.map((z) => (
                  <tr key={z.id}>
                    <td className="name"><b>{z.referenz}</b><small>{z.anbieter_text} · {dat(z.angelegt_am.slice(0, 10))}</small></td>
                    <td className="name">{z.ziel_text}{z.bezug ? ` ${z.bezug}` : ''}<small>{z.text}</small></td>
                    <td>{z.name ?? '–'}</td>
                    <td className="z">{eur(z.betrag)}</td>
                    <td className="name"><ObjectStatus state={z.klaerung && !z.geklaert ? 'Critical' : STATE[z.status] ?? 'None'}>{z.klaerung && !z.geklaert ? 'bezahlt – zu klären' : z.status_text}</ObjectStatus>
                      {z.fehler && <small>{z.fehler}</small>}</td>
                    <td className="name">{z.klaerung ? <>{z.klaerung}{z.geklaert && <small>geklärt</small>}{z.nachbuchung && <small>Das Geld ist da, nur die Buchung fehlt. Das Portal bucht selbst nach, sobald die Einstellung stimmt (alle 10 Minuten und nach „Sichern“).</small>}</> : z.ergebnis ?? ''}{z.internenr && <small>FI-Beleg {Number(z.internenr)}{z.transaktion ? ` · ${z.transaktion}` : ''}</small>}</td>
                    <td>
                      {z.status !== 'BEZAHLT' && <Button design="Transparent" icon="refresh" disabled={busy} tooltip="Stand jetzt beim Anbieter abfragen – auch bei einer fehlgeschlagenen oder abgelaufenen Zahlung" onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/pruefen`, {}))}>Prüfen</Button>}
                      {admin && z.klaerung && !z.geklaert && z.status === 'BEZAHLT' && !z.internenr && <Button design="Transparent" icon="journey-arrive" disabled={busy} tooltip="Verbuchung jetzt erneut versuchen: Rechnung, FI-Buchung bzw. Vormerkung wie beim Zahlungseingang" onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/verbuchen`, {}))}>Erneut verbuchen</Button>}
                      {admin && z.klaerung && !z.geklaert && <Button design="Transparent" icon="accept" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/geklaert`, {}))}>Geklärt</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
