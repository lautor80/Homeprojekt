import { useState, type ReactNode } from 'react';
import { Label, Link, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { terminText } from './termin';
import { T, dat, type ListRow } from './util';
import { rueckmeldungHinweis, type FahrtRueckmeldung, type RueckmeldungArt, type RueckmeldungSicht, type RueckmeldungStatus } from './rueckmeldung';

const STATUS: { key: RueckmeldungStatus; text: string; state: 'Critical' | 'Positive' | 'Negative' }[] = [
  { key: 'offen', text: 'fehlt noch', state: 'Critical' },
  { key: 'ok', text: '✓ in Ordnung', state: 'Positive' },
  { key: 'problem', text: '! Problem', state: 'Negative' },
];
export type RueckmeldungSetzen = (nr: string, pos: number, art: RueckmeldungArt, status: RueckmeldungStatus, notiz?: string) => void;

/** Rückmeldung einer Fahrt zum Laden bzw. Entladen: Auswahl (sofort gespeichert) und darunter wer, wann, warum nicht */
export function RueckmeldungFeld({ s, mail, nr, pos, name, art, onSetzen }: {
  s: RueckmeldungSicht; mail: boolean; nr: string; pos: number; name: string; art: RueckmeldungArt; onSetzen?: RueckmeldungSetzen;
}) {
  const wert = STATUS.find((x) => x.key === (s.status ?? 'offen'))!;
  const h = rueckmeldungHinweis(s, mail);
  return (
    <div className="ef-rueck" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {onSetzen ? (
        <Select value={s.status ?? 'leer'} valueState={s.status ? wert.state : 'None'} accessibleName={`Rückmeldung ${art === 'L' ? 'Laden' : 'Entladen'} ${name}`}
                onChange={(e) => {
                  const k = e.detail.selectedOption.dataset.key as RueckmeldungStatus | 'leer';
                  // zeigt weiter den gespeicherten Stand: „Problem“ gilt erst mit der Notiz, und nach einem Fehler steht nichts Falsches da
                  const feld = e.target; queueMicrotask(() => { feld.value = s.status ?? 'leer'; });
                  if (k !== 'leer') onSetzen(nr, pos, art, k);
                }}>
          {!s.status && <Option value="leer" data-key="leer">–</Option>}
          {STATUS.map((x) => <Option key={x.key} value={x.key} data-key={x.key}>{x.text}</Option>)}
        </Select>
      ) : s.status ? <ObjectStatus state={wert.state}>{wert.text}</ObjectStatus> : <span className="portal-muted">–</span>}
      {h.text && (
        <div className="ef-rueck__hinweis">
          <span className={h.warnung ? 'ef-rueck__warnung' : 'portal-muted'} title={s.antwort ?? s.fehler ?? h.text}>{h.text}</span>
          {/* Antwort gelesen: Status bleibt, der Hinweis verschwindet */}
          {s.antwort && onSetzen && <Link accessibleName={`Antwort zu ${name} geprüft`} onClick={() => onSetzen(nr, pos, art, s.status ?? 'offen', s.notiz ?? '')}>Geprüft</Link>}
        </div>
      )}
    </div>
  );
}

/** Handy: statt der breiten Tabelle je Auftrag eine Karte mit den Fahrten, zu denen etwas zu melden ist */
export function RueckmeldungKarten({ rows, onSetzen, onOeffnen }: { rows: ListRow[]; onSetzen?: RueckmeldungSetzen; onOeffnen: (nr: string) => void }) {
  if (!rows.length) return <Text className="portal-muted" style={{ display: 'block', padding: '1rem' }}>Keine Aufträge für die Auswahl</Text>;
  return (
    <div className="ef-rueckkarten">
      {rows.map((r) => (
        <section key={r.auftragsnr} className="ef-rueckkarte" aria-label={r.auftragsnr}>
          <Link onClick={() => onOeffnen(r.auftragsnr)}><b>{r.auftragsnr}</b></Link>
          <Text className="portal-muted">{[r.kunde, r.route].filter(Boolean).join(' · ')}</Text>
          {(r.rueckmeldungen ?? []).filter((f) => f.laden.status || f.entladen.status).map((f) => {
            const fahrt = r.fahrtenListe?.find((x) => x.pos === f.pos);
            return (
              <div key={f.pos} className="ef-rueckkarte__fahrt">
                <Text><b>{fahrt ? `-${f.pos} ` : ''}{(fahrt ? fahrt.unternehmer : r.unternehmer) || 'kein Unternehmer'}</b> {fahrt ? fahrt.kennzeichen : r.kennzeichen}</Text>
                <div>
                  {([['L', 'Laden', f.laden, r.laden], ['E', 'Entladen', f.entladen, r.entladen]] as const).map(([art, text, s, termin]) => (s.status ? (
                    <div key={art}>
                      <Label>{text} {termin && termin.datum === s.datum ? terminText(termin) : dat(s.datum)}</Label>
                      <RueckmeldungFeld s={s} mail={f.mail} nr={r.auftragsnr} pos={f.pos} name={fahrt ? `${r.auftragsnr}-${f.pos}` : r.auftragsnr} art={art} onSetzen={onSetzen} />
                    </div>
                  ) : null))}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** Setzen mit Rückfrage „Was ist los?“ bei „Problem“; `dialog` gehört einmal in die Seite */
export function useRueckmeldung(fertig: (r: FahrtRueckmeldung[], nr: string) => void | Promise<void>, fehler: (text: string) => void): { setzen: RueckmeldungSetzen; dialog: ReactNode } {
  const [problem, setProblem] = useState<{ nr: string; pos: number; art: RueckmeldungArt } | null>(null);
  async function senden(nr: string, pos: number, art: RueckmeldungArt, status: RueckmeldungStatus, notiz = '') {
    try {
      const r = await api.put<{ rueckmeldungen: FahrtRueckmeldung[] }>(`${T}/auftraege/${nr}/fahrten/${pos}/rueckmeldung/${art}`, { status, notiz });
      await fertig(r.rueckmeldungen, nr);
    } catch (e) { fehler((e as Error).message); }
  }
  return {
    setzen: (nr, pos, art, status, notiz) => { if (status === 'problem' && notiz === undefined) setProblem({ nr, pos, art }); else void senden(nr, pos, art, status, notiz); },
    dialog: (
      <ConfirmDialog open={!!problem} title={`Problem beim ${problem?.art === 'E' ? 'Entladen' : 'Laden'}`} confirmText="Speichern" askReason reasonLabel="Was ist los?"
                     text={problem ? `Auftrag ${problem.nr}: Die Notiz steht in der Auftragsliste und im Auftrag, z. B. „LKW steht, lädt erst um 14 Uhr“.` : ''}
                     onConfirm={(notiz) => { if (problem) void senden(problem.nr, problem.pos, problem.art, 'problem', notiz); setProblem(null); }}
                     onCancel={() => setProblem(null)} />
    ),
  };
}
