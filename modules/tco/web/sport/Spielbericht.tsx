import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BusyIndicator, Button, ComboBox, ComboBoxItem, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { createPortal } from 'react-dom';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfDialog } from '@core/components/PdfDialog';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat, wtag } from '../util';
import {
  berichtWerten, doppelSumme, FORMATE, spielerKey, spielerPasst, spielerZuText, vergebeneSpieler, MATCHPUNKTE, formatAnpassen, type MatchErgebnis, type SbDaten, type SbFormat, type SbMatch, type SbSpieler, type SbWertung,
} from '../../server/sport/spielbericht-logik';
import { SB, lkText, statusAnzeige, zeitpunkt, type BerichtAntwort, type Seite, type Spieltage } from './spielbericht-api';
import { FotoUebernehmen, NuligaUebertragung } from './SpielberichtWerkzeuge';
import './spielerdaten.css';
import './spielbericht.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Spielbericht eines Mannschaftsspieltags (/tco/spielberichte/:id) – digitale Fassung des DTB-Spielberichts:
 * Kopf (Wettbewerb, Heim/Gast, Datum, OSR), Einzel und Doppel mit Spielern aus den Meldelisten (Melde-Pos. und ID-Nr.
 * werden übernommen), Sätze mit Match-Tiebreak, Aufgabe und kampflos, Summen und Sieger werden beim Tippen gerechnet
 * und geprüft (gleiche Logik wie im Server: server/sport/spielbericht-logik.ts). Statt Unterschriften geben die
 * Mannschaftsführer (und ggf. der OSR) den gesicherten Bericht frei; jede Änderung setzt die Freigaben zurück.
 * Eingereicht ist der Bericht gesperrt; das PDF hat den Aufbau des Papierformulars.
 */
const SEITE = { a: 'Heim', b: 'Gast' } as const;
const WERTUNG: Record<SbWertung, string> = { gespielt: 'gespielt', aufgabe: 'Aufgabe', wo: 'kampflos' };
const zahlOderNull = (v: string): number | null => { const t = v.replace(/\D/g, '').slice(0, 2); return t === '' ? null : Number(t); };
const PILL: Record<string, string> = { fertig: '', laeuft: 'portal-spb__pill--laeuft', offen: 'portal-spb__pill--offen', fehler: 'portal-spb__pill--fehler' };

function Pill({ e, gewicht }: { e: MatchErgebnis; gewicht: number }) {
  if (e.status === 'fertig') {
    return <span className={`portal-spb__pill ${e.sieger === 'a' ? 'portal-spb__pill--heim' : 'portal-spb__pill--gast'}`}>{SEITE[e.sieger!]} {e.sieger === 'a' ? `${gewicht}:0` : `0:${gewicht}`}</span>;
  }
  return <span className={`portal-spb__pill ${PILL[e.status]}`}>{e.status === 'fehler' ? 'Prüfen' : e.status === 'laeuft' ? 'läuft' : 'offen'}</span>;
}

/**
 * Spielerauswahl aus der Meldeliste: Namen tippen (Suche im Namen) oder aus der Liste wählen. Spieler, die im selben
 * Abschnitt schon an anderer Position stehen, werden nicht mehr angeboten. Ohne Liste freie Eingabe des Namens.
 */
function SpielerWahl({ seite, wert, ohne, gesperrt, label, vergeben, onChange }: {
  seite: Seite; wert: SbSpieler | null; ohne?: boolean; gesperrt: boolean; label: string; vergeben: Set<string>; onChange: (p: SbSpieler | null) => void;
}) {
  const [neu, setNeu] = useState(0);
  const [suche, setSuche] = useState('');
  if (!seite.spieler.length) {
    return (
      <input className="portal-spb__feld" disabled={gesperrt} aria-label={label} placeholder="Name (keine Meldeliste)" value={wert?.name ?? ''}
             onChange={(e) => onChange(e.target.value.trim() ? { rang: null, name: e.target.value, id_nr: null, mannschaft: null } : null)} />
    );
  }
  const frei = seite.spieler.filter((p) => !vergeben.has(spielerKey(p)));
  // Live-Filter beim Tippen: jedes Wort im Namen (Vor-/Nachname, beliebige Reihenfolge) oder die Melde-Pos.
  const treffer = suche && (!wert || suche !== `${wert.rang ?? '–'} · ${wert.name}`) ? frei.filter((p) => spielerPasst(suche, p)) : frei;
  const fremd = wert && !seite.spieler.some((p) => p.rang === wert.rang && p.name === wert.name);
  const text = (p: { rang: number | null; name: string }) => `${p.rang ?? '–'} · ${p.name}`;
  const setzen = (p: (typeof seite.spieler)[number] | null) => onChange(p ? { rang: p.rang, name: p.name, id_nr: p.id_nr, mannschaft: p.mannschaft ?? null } : null);
  return (
    <ComboBox key={neu} className="portal-spb__wahl" disabled={gesperrt} accessibleName={label} filter="None"
              placeholder={ohne ? 'Name suchen …' : 'Name oder Pos. suchen …'} value={wert ? text(wert) : ''}
              onInput={(e) => setSuche((e.target as unknown as { value: string }).value ?? '')}
              onSelectionChange={(e) => {
                setSuche('');
                const t = (e.detail.item as HTMLElement & { text?: string } | null)?.text ?? '';
                setzen(frei.find((p) => text(p) === t) ?? null);
              }}
              onChange={(e) => {
                setSuche('');
                const t = (e.target as unknown as { value: string }).value;
                if (!t.trim()) { onChange(null); return; }
                if (wert && t === text(wert)) return;
                const p = spielerZuText(t, frei);
                if (p) setzen(p);
                else setNeu((n) => n + 1);   // nicht eindeutig: Eingabe verwerfen, bisherige Auswahl bleibt
              }}>
      {fremd && <ComboBoxItem text={text(wert!)} additionalText="nicht mehr in der Liste" />}
      {treffer.map((p) => (
        <ComboBoxItem key={p.rang} text={text(p)}
                      additionalText={[p.mannschaft && p.mannschaft !== seite.nr ? `M${p.mannschaft}` : '', p.lk != null ? lkText(p.lk) : ''].filter(Boolean).join(' · ')} />
      ))}
    </ComboBox>
  );
}
const meta = (p: SbSpieler | null, seite: Seite) => {
  if (!p) return 'Melde-Pos. – · ID-Nr. –';
  const lk = seite.spieler.find((x) => x.rang === p.rang)?.lk;
  return `Melde-Pos. ${p.rang ?? '–'} · ID-Nr. ${p.id_nr ?? '–'}${lk != null ? ` · ${lkText(lk)}` : ''}`;
};

export function Spielbericht() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [r, setR] = useState<BerichtAntwort | null>(null);
  const [d, setD] = useState<SbDaten | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [namen, setNamen] = useState({ heim: '', gast: '', osr: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frage, setFrage] = useState<'einreichen' | 'zuruecknehmen' | null>(null);
  const [rueckgabe, setRueckgabe] = useState<string | null>(null);

  const laden = () => api.get<BerichtAntwort>(`${SB}/${id}`).then((x) => { setR(x); setD(x.daten); setDirty(false); }).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, [id]);

  if (!r || !d) {
    return (
      <AppPage title="Spielbericht">
        {error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      </AppPage>
    );
  }
  const st = r.spieltag;
  const w = berichtWerten(d, { a: r.heim.nr, b: r.gast.nr });
  // Auswärtsspiel: der Bericht kommt aus nuLiga (Gastgeber) und wird hier nur angezeigt
  // Heimspiel, das schon aus nuLiga übernommen wurde: ebenfalls nur Anzeige
  const auswaerts = !!r.auswaerts || r.quelle === 'nuliga';
  const edit = r.darf && !auswaerts;
  const eingereicht = r.status !== 'entwurf';
  const gesperrt = !edit || eingereicht || busy;
  const aendern = (fn: (x: SbDaten) => void) => { const n = structuredClone(d); fn(n); setD(n); setDirty(true); };
  const fehlt = w.pruefungen.filter((p) => !p.ok && !p.hinweis);
  // Pflicht ist nur die Freigabe der eigenen Mannschaft (vom Server); die des Gegners ist freiwillig
  const pflicht = r.freigabePflicht ?? ['heim'];
  const freigabeFehlt = pflicht.some((p) => !r.freigaben[p]) || (!!d.osr.trim() && !r.freigaben.osr);
  const pflichtText = pflicht.map((p) => (p === 'heim' ? st.heim : st.gast)).join(' und ');
  const bereit = w.vollstaendig && !freigabeFehlt && !dirty && r.gespeichert;

  async function aktion(fn: () => Promise<{ text: string }>, naechster = false) {
    setBusy(true); setError(null);
    try {
      const x = await fn(); toast(x.text, 6000);
      if (naechster) {
        // Sammelprüfung: weiter zum nächsten eingereichten Bericht (älteste zuerst)
        const l = await api.get<Spieltage>(`${SB}/spieltage`);
        const n = l.zeilen.filter((z) => z.status === 'eingereicht' && z.id !== Number(id)).sort((a, b) => a.datum.localeCompare(b.datum))[0];
        if (n) { navigate(`/tco/spielberichte/${n.id}`); return; }
        toast('Alle eingereichten Spielberichte sind geprüft.', 6000);
      }
      await laden();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const sichern = () => aktion(() => api.put<{ text: string }>(`${SB}/${id}`, { daten: d }));
  const freigeben = (rolle: 'heim' | 'gast' | 'osr', name: string | null) => aktion(async () => {
    const x = await api.post<{ text: string }>(`${SB}/${id}/freigabe`, { rolle, name });
    setNamen((n) => ({ ...n, [rolle]: '' }));
    return x;
  });

  const saetze = (m: SbMatch, e: MatchErgebnis, art: 'einzel' | 'doppel', i: number, titel: string) => [0, 1, 2].map((j) => {
    const aus = gesperrt || m.wertung === 'wo' || (j === 2 && !e.mtbNoetig && m.saetze[2][0] == null && m.saetze[2][1] == null);
    const cls = `portal-spb__satz${e.satzFehler[j] ? ' portal-spb__satz--fehler' : ''}`;
    const satz = (k: 0 | 1) => (
      <input className={cls} inputMode="numeric" disabled={aus} placeholder={aus && !gesperrt ? '–' : ''} value={m.saetze[j][k] ?? ''}
             aria-label={`${titel}, ${j === 2 ? 'Match-Tiebreak' : `Satz ${j + 1}`}, ${k ? 'Gast' : 'Heim'}`}
             onChange={(ev) => aendern((x) => { x[art][i].saetze[j][k] = zahlOderNull(ev.target.value); })} />
    );
    return <td key={j}><div className="portal-spb__saetze">{satz(0)}<span>:</span>{satz(1)}</div></td>;
  });
  const wertung = (m: SbMatch, art: 'einzel' | 'doppel', i: number, titel: string) => (
    <td>
      <select className="portal-spb__feld portal-spb__feld--klein" disabled={gesperrt} aria-label={`${titel}, Wertung`} value={m.wertung}
              onChange={(e) => aendern((x) => { x[art][i].wertung = e.target.value as SbWertung; if (e.target.value === 'gespielt') x[art][i].sieger = null; })}>
        {Object.entries(WERTUNG).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      {m.wertung !== 'gespielt' && (
        <select className="portal-spb__feld portal-spb__feld--klein" disabled={gesperrt} aria-label={`${titel}, wer gewinnt`} value={m.sieger ?? ''}
                onChange={(e) => aendern((x) => { x[art][i].sieger = (e.target.value || null) as 'a' | 'b' | null; })}>
          <option value="">– gewinnt –</option><option value="a">Heim gewinnt</option><option value="b">Gast gewinnt</option>
        </select>
      )}
    </td>
  );
  const ergebnisZellen = (e: MatchErgebnis, gewicht: number) => (
    <>
      <td className="portal-spb__num">{e.status === 'offen' ? '–' : `${e.spiele[0]}:${e.spiele[1]}`}</td>
      <td className="portal-spb__num">{e.status === 'offen' ? '–' : `${e.saetze[0]}:${e.saetze[1]}`}</td>
      <td><Pill e={e} gewicht={gewicht} /></td>
    </>
  );
  const kopf = (titel: ReactNode) => (
    <thead><tr>
      <th>Nr.</th><th className="portal-spb__heim">{titel} Heim</th><th className="portal-spb__gast">{titel} Gast</th>
      <th>Satz 1</th><th>Satz 2</th><th>Match-Tiebreak</th><th>Wertung</th><th>Spiele</th><th>Sätze</th><th>Punkte</th>
    </tr></thead>
  );
  const summe = (text: string, s: typeof w.summe) => (
    <tr className="portal-spb__summe"><td /><td colSpan={6}>{text}</td>
      <td className="portal-spb__num">{s.spiele[0]}:{s.spiele[1]}</td><td className="portal-spb__num">{s.saetze[0]}:{s.saetze[1]}</td><td className="portal-spb__num">{s.punkte[0]}:{s.punkte[1]}</td></tr>
  );
  const hinweise = (liste: string[]) => liste.map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.4rem' }}>{h}</MessageStrip>);
  const listeHinweis = (s: Seite, wer: string) => (s.liste
    ? <span>{wer}: Meldeliste {s.liste.konkurrenz} ({s.spieler.length} Spieler)</span>
    : <span style={{ color: 'var(--sapCriticalTextColor)' }}>{wer}: keine Meldeliste – Namen frei eintragen oder unter Spielberichte → Meldelisten importieren</span>);

  const sieger = w.sieger === 'a' ? st.heim : w.sieger === 'b' ? st.gast : w.sieger === 'x' ? 'Unentschieden' : 'noch offen';
  const status = statusAnzeige(r.gespeichert ? r.status : 'kein', r.gespeichert ? r.quelle : null);
  const nuligaLaden = () => aktion(() => api.post<{ text: string }>(`${SB}/${id}/nuliga-laden`));

  return (
    <AppPage title="Spielbericht" subtitle={`${st.heim} – ${st.gast} · ${st.liga} · ${wtag(st.datum)} ${dat(st.datum)}${st.uhrzeit ? `, ${st.uhrzeit} Uhr` : ''}`}
             actions={<>
               <ObjectStatus state={status.state} inverted>{status.text}</ObjectStatus>
               <Button icon="nav-back" design="Transparent" onClick={() => navigate('/tco/spielberichte')}>Übersicht</Button>
               <Button icon="pdf-attachment" disabled={!r.gespeichert} tooltip={r.gespeichert ? 'Spielbericht als PDF' : 'Erst sichern'} onClick={() => setPdf(true)}>PDF</Button>
               {r.gespeichert && <ChangeHistoryButton objectType="SPIELBERICHT" objectKey={String(st.id)} />}
             </>}
             footer={edit && !eingereicht ? <>
               {dirty && <Text className="portal-muted portal-small" style={{ marginRight: '0.75rem' }}>Ungesicherte Änderungen{r.freigaben.heim || r.freigaben.gast ? ' – beim Sichern werden die Freigaben zurückgesetzt' : ''}</Text>}
               <Button design="Emphasized" icon="save" disabled={busy || (!dirty && r.gespeichert)} onClick={sichern}>Sichern</Button>
               <Button design="Transparent" disabled={busy || !dirty} onClick={() => { setD(r.daten); setDirty(false); }}>Verwerfen</Button>
             </> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {auswaerts && (
        <MessageStrip design={r.quelle === 'nuliga' ? (r.nuliga?.hinweis ? 'Critical' : 'Information') : 'Critical'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
          <div>
            {r.auswaerts
              ? <><b>Auswärtsspiel:</b> Den Spielbericht trägt der Gastgeber in nuLiga ein – hier wird er nur angezeigt und für die App „Rechnungen verwalten“ genutzt.{' '}</>
              : <><b>Aus nuLiga:</b> Dieser Spielbericht wurde direkt in nuLiga erfasst – hier wird er nur angezeigt und für die App „Rechnungen verwalten“ genutzt.{' '}</>}
            {r.quelle === 'nuliga' && r.nuliga?.am
              ? <>Aus nuLiga übernommen am {zeitpunkt(r.nuliga.am)}{r.nuliga.von ? ` (${r.nuliga.von})` : ''}; Korrekturen holt der nächtliche Abgleich zwei Wochen lang nach.</>
              : <>Noch nicht aus nuLiga übernommen – der nächtliche Abgleich holt ihn, sobald der Gastgeber das Ergebnis eingetragen hat.</>}
          </div>
          {r.quelle === 'nuliga' && r.nuliga?.hinweis && <div style={{ marginTop: '0.25rem' }}><b>Hinweise:</b> {r.nuliga.hinweis}</div>}
          {(r.darf || r.pruefen) && (r.quelle === 'nuliga' || (!r.abgerechnet && (!r.gespeichert || r.status === 'entwurf'))) && (
            <Button icon="download-from-cloud" disabled={busy} onClick={nuligaLaden} style={{ marginTop: '0.4rem' }}
                    tooltip="Spielbericht sofort aus nuLiga holen (öffentliche Seite, ohne Anmeldung)">Jetzt aus nuLiga laden</Button>
          )}
        </MessageStrip>
      )}
      {r.abgerechnet && (
        <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          <b>Abgerechnet:</b> In der App „Rechnungen verwalten“ in Rechnungen übernommen am {zeitpunkt(r.abgerechnet.am)}{r.abgerechnet.von ? ` (${r.abgerechnet.von})` : ''}
          {r.abgerechnet.rechnungen.length ? <> · Rechnung{r.abgerechnet.rechnungen.length > 1 ? 'en' : ''} {r.abgerechnet.rechnungen.join(', ')}</> : null}.
          {' '}Der Spieltag wird unter „Rechnung ohne Buchung“ nicht mehr angeboten.
          {r.quelle === 'nuliga' && <>{' '}Ergebnis-Korrekturen aus nuLiga gehen noch, solange die Aufstellung unserer Mannschaft gleich bleibt.</>}
        </MessageStrip>
      )}
      {r.rueckgabe && r.status === 'entwurf' && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          <b>Vom Sportwart zurückgegeben</b> ({r.rueckgabe.von}, {zeitpunkt(r.rueckgabe.am)}): {r.rueckgabe.text} – bitte korrigieren, sichern, freigeben lassen und erneut einreichen.
        </MessageStrip>
      )}
      {r.status === 'entwurf' && r.nuliga?.hinweis && !r.nuliga.am && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          <b>nuLiga:</b> {r.nuliga.hinweis}
        </MessageStrip>
      )}
      {r.status === 'eingereicht' && r.eingereicht && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Eingereicht am {zeitpunkt(r.eingereicht.am)} von {r.eingereicht.von} – wartet auf die Prüfung durch den Sportwart. Der Bericht ist schreibgeschützt.
        </MessageStrip>
      )}
      {r.status === 'geprueft' && r.geprueft && (
        <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Geprüft am {zeitpunkt(r.geprueft.am)} von {r.geprueft.von} – vorgemerkt für die Übertragung nach nuLiga.
          {r.nuliga?.hinweis && <> <b>Letzter Sammellauf:</b> {r.nuliga.hinweis}</>}
        </MessageStrip>
      )}
      {r.status === 'uebertragen' && r.nuliga && r.quelle !== 'nuliga' && (
        <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          In nuLiga übertragen am {zeitpunkt(r.nuliga.am)} von {r.nuliga.von}.
        </MessageStrip>
      )}

      {/* Spielstand */}
      <div className="portal-spb__stand">
        <div><div className="portal-spb__label">Heim · Gastgeber</div><div className="portal-spb__team portal-spb__heim">{st.heim}</div></div>
        <div className="portal-spb__mitte">
          <div className="portal-spb__gross">{w.summe.punkte[0]} : {w.summe.punkte[1]}</div>
          <div className="portal-muted portal-small">Match-Punkte (Einzel 2, Doppel 3) · Sätze {w.summe.saetze[0]}:{w.summe.saetze[1]} · Spiele {w.summe.spiele[0]}:{w.summe.spiele[1]}</div>
          <div className="portal-muted portal-small">Einzel {w.summeEinzel.punkte[0]}:{w.summeEinzel.punkte[1]} · Doppel {w.summeDoppel.punkte[0]}:{w.summeDoppel.punkte[1]} · {w.fertig}/{w.anzahl} Spiele</div>
        </div>
        <div style={{ textAlign: 'right' }}><div className="portal-spb__label">Gast</div><div className="portal-spb__team portal-spb__gast">{st.gast}</div></div>
      </div>

      <Section title="Begegnung">
        <div className="portal-spb__felder">
          <div><Label showColon>Wettbewerb</Label><Text>{st.liga}</Text></div>
          <div><Label showColon>Saison</Label><Text>{st.saison}</Text></div>
          <div><Label showColon>Spielort</Label><Text>{[st.halle, st.platz].filter(Boolean).join(', ') || '–'}{st.nr ? ` · Spiel-Nr. ${st.nr}` : ''}</Text></div>
          <div>
            <Label showColon>Mannschaftsstärke</Label>
            <Select disabled={gesperrt} accessibleName="Mannschaftsstärke" onChange={(e) => {
              const f = (e.detail.selectedOption as HTMLElement).dataset.f as SbFormat;
              aendern((x) => Object.assign(x, formatAnpassen(x, f)));
            }}>
              {(Object.keys(FORMATE) as SbFormat[]).map((f) => <Option key={f} data-f={f} selected={d.format === f}>{f === '6er' ? '6er' : '4er'}-Mannschaft ({FORMATE[f].text})</Option>)}
            </Select>
          </div>
          <div>
            <Label for="sb-osr" showColon>Oberschiedsrichter</Label>
            <Input id="sb-osr" disabled={gesperrt} value={d.osr} placeholder="nur falls angesetzt" onInput={(e) => aendern((x) => { x.osr = e.target.value; })} />
          </div>
        </div>
        <div className="portal-muted portal-small" style={{ marginTop: '0.5rem', display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
          {listeHinweis(r.heim, 'Heim')}{listeHinweis(r.gast, 'Gast')}
        </div>
      </Section>

      {!auswaerts && (
      <Section title="Foto und nuLiga">
        <div className="portal-spb__drei portal-spb__werkzeuge">
          <div>
            <div className="portal-spb__label">Aus Foto oder PDF übernehmen</div>
            <FotoUebernehmen id={String(id)} daten={d} ki={!!r.ki} gesperrt={gesperrt}
                             onUebernehmen={(n) => { setD(n); setDirty(true); }} />
          </div>
          {edit && r.status === 'entwurf' && !w.fertig && (
            <div>
              <div className="portal-spb__label">Schon in nuLiga erfasst?</div>
              <Button icon="download-from-cloud" disabled={busy || dirty} onClick={nuligaLaden}
                      tooltip="Steht der Spielbericht schon in nuLiga (z. B. vom SG-Partner eingetragen), wird er von dort schreibgeschützt übernommen">Aus nuLiga laden</Button>
            </div>
          )}
          <div>
            <div className="portal-spb__label">Nach nuLiga übertragen</div>
            <NuligaUebertragung id={String(id)} bereit={r.gespeichert && !dirty}
                                grund={!r.gespeichert || dirty ? 'Erst sichern, dann kopieren.' : !w.vollstaendig ? 'Hinweis: Noch nicht alle Prüfungen erfüllt – nuLiga zeigt die Lücken auf der Kontrollseite.' : null} />
          </div>
        </div>
      </Section>
      )}

      <Section title={`Einzel (${w.summeEinzel.punkte[0]}:${w.summeEinzel.punkte[1]})`}>
        {hinweise(w.hinweiseEinzel)}
        <div className="portal-sd__rahmen portal-tabrahmen">
          <table className="portal-sd__tabelle portal-spb__tabelle">
            {kopf('Einzel')}
            <tbody>
              {d.einzel.map((m, i) => {
                const t = `Einzel ${i + 1}`;
                return (
                  <tr key={i}>
                    <td className="portal-spb__nr">{i + 1}</td>
                    {(['a', 'b'] as const).map((s) => {
                      const seite = s === 'a' ? r.heim : r.gast;
                      return (
                        <td key={s} className="portal-spb__spieler">
                          <SpielerWahl seite={seite} wert={m[s][0]} gesperrt={gesperrt} label={`${t}, Spieler ${SEITE[s]}`} vergeben={vergebeneSpieler(d, 'einzel', s, i)}
                                       onChange={(p) => aendern((x) => { x.einzel[i][s] = [p]; })} />
                          <div className="portal-muted portal-small">{meta(m[s][0], seite)}</div>
                        </td>
                      );
                    })}
                    {saetze(m, w.einzel[i], 'einzel', i, t)}
                    {wertung(m, 'einzel', i, t)}
                    {ergebnisZellen(w.einzel[i], MATCHPUNKTE.einzel)}
                  </tr>
                );
              })}
              {summe('Summe Einzel', w.summeEinzel)}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={`Doppel (${w.summeDoppel.punkte[0]}:${w.summeDoppel.punkte[1]})`}>
        {hinweise(w.hinweiseDoppel)}
        <div className="portal-sd__rahmen portal-tabrahmen">
          <table className="portal-sd__tabelle portal-spb__tabelle">
            {kopf('Melde-Pos.')}
            <tbody>
              {d.doppel.map((m, i) => {
                const t = `Doppel ${i + 1}`;
                return (
                  <tr key={i}>
                    <td className="portal-spb__nr">{i + 1}</td>
                    {(['a', 'b'] as const).map((s) => {
                      const seite = s === 'a' ? r.heim : r.gast;
                      const [x, y] = m[s];
                      return (
                        <td key={s} className="portal-spb__spieler">
                          <div className="portal-spb__paar">
                            {[0, 1].map((k) => (
                              <SpielerWahl key={k} seite={seite} wert={m[s][k]} ohne gesperrt={gesperrt} label={`${t}, ${SEITE[s]} Spieler ${k + 1}`} vergeben={vergebeneSpieler(d, 'doppel', s, i, k)}
                                           onChange={(p) => aendern((z) => { z.doppel[i][s][k] = p; })} />
                            ))}
                            <span className="portal-spb__summe-pos" title="Summe der Einzelpositionen (wie nuLiga)">= {doppelSumme(d, s, m).summe ?? '–'}</span>
                          </div>
                          <div className="portal-muted portal-small">{x && y ? `Einzel-Pos. ${doppelSumme(d, s, m).pos.map((v) => v ?? '–').join(' + ')}` : 'Paarung unvollständig'}</div>
                        </td>
                      );
                    })}
                    {saetze(m, w.doppel[i], 'doppel', i, t)}
                    {wertung(m, 'doppel', i, t)}
                    {ergebnisZellen(w.doppel[i], MATCHPUNKTE.doppel)}
                  </tr>
                );
              })}
              {summe('Summe Doppel', w.summeDoppel)}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="portal-spb__drei">
        <Section title="Spielinfos">
          <div className="portal-spb__felder portal-spb__felder--eng">
            <div><Label for="sb-zu" showColon>Zuschauer</Label>
              <input id="sb-zu" className="portal-spb__feld" inputMode="numeric" disabled={gesperrt} value={d.zuschauer ?? ''}
                     onChange={(e) => aendern((x) => { const t = e.target.value.replace(/\D/g, '').slice(0, 5); x.zuschauer = t ? Number(t) : null; })} /></div>
            <div><Label for="sb-beginn" showColon>Beginn</Label>
              <input id="sb-beginn" className="portal-spb__feld" type="time" disabled={gesperrt} value={d.beginn} onChange={(e) => aendern((x) => { x.beginn = e.target.value; })} /></div>
            <div><Label for="sb-ende" showColon>Ende</Label>
              <input id="sb-ende" className="portal-spb__feld" type="time" disabled={gesperrt} value={d.ende} onChange={(e) => aendern((x) => { x.ende = e.target.value; })} /></div>
          </div>
        </Section>
        <Section title="Bemerkungen">
          <TextArea rows={4} disabled={gesperrt} value={d.bemerkungen} maxlength={2000} placeholder="Vorkommnisse, Verlegungen, Proteste"
                    onInput={(e) => aendern((x) => { x.bemerkungen = e.target.value; })} style={{ width: '100%' }} />
        </Section>
        <Section title="Sieger">
          <div className="portal-spb__sieger">{sieger}</div>
          <Text className="portal-muted portal-small">
            {w.sieger && w.entschieden && w.fertig < w.anzahl ? 'Steht bereits fest – offene Spiele trotzdem eintragen.' : w.sieger ? 'Aus Match-Punkten, dann Sätzen, dann Spielen.' : `Zwischenstand nach ${w.fertig} von ${w.anzahl} Spielen.`}
          </Text>
        </Section>
      </div>

      {!auswaerts && (<>
      <Section title="Freigabe statt Unterschrift">
        <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Den gesicherten Bericht bestätigt der Mannschaftsführer der eigenen Mannschaft mit seinem Namen. Die Freigabe des Gegners ist freiwillig
          (z. B. hier am Gerät). Wird danach etwas geändert, werden die Freigaben zurückgesetzt. Der Oberschiedsrichter gibt nur frei, wenn einer eingetragen ist.
        </Text>
        <div className="portal-spb__drei">
          {([['heim', 'Mannschaftsführer Heim', st.heim], ['gast', 'Mannschaftsführer Gast', st.gast], ['osr', 'Oberschiedsrichter', d.osr || 'nicht angesetzt']] as const).map(([rolle, titel, unter]) => {
            const f = r.freigaben[rolle];
            const unnoetig = rolle === 'osr' && !d.osr.trim() && !f;
            const freiwillig = rolle !== 'osr' && !pflicht.includes(rolle);
            return (
              <div key={rolle} className={`portal-spb__karte${f ? ' portal-spb__karte--ok' : ''}`}>
                <div className="portal-spb__label">{titel}{freiwillig ? ' · freiwillig' : rolle !== 'osr' ? ' · Pflicht' : ''}</div>
                <div className="portal-muted portal-small">{unter}</div>
                {f ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}><Icon name="accept" />{f.name}</div>
                    <div className="portal-muted portal-small">freigegeben {zeitpunkt(f.am)}{f.von && f.von !== f.name ? ` · erfasst von ${f.von}` : ''}</div>
                    {edit && !eingereicht && <Button design="Transparent" disabled={busy} onClick={() => freigeben(rolle, null)}>Zurücknehmen</Button>}
                  </>
                ) : unnoetig ? <Text className="portal-muted portal-small">Nicht erforderlich.</Text> : (
                  <>
                    <Input disabled={gesperrt || dirty || !r.gespeichert} value={namen[rolle]} placeholder="Vor- und Nachname" accessibleName={`${titel}: Name`}
                           onInput={(e) => setNamen({ ...namen, [rolle]: e.target.value })} />
                    <Button disabled={gesperrt || dirty || !r.gespeichert || namen[rolle].trim().length < 2} onClick={() => freigeben(rolle, namen[rolle])}>Bericht freigeben</Button>
                    {(dirty || !r.gespeichert) && edit && !eingereicht && <Text className="portal-muted portal-small">Erst sichern, dann freigeben.</Text>}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      {r.gegner && r.gegnerMail && (
        <GegnerMail id={String(id)} r={r} team={r.gegner === 'heim' ? st.heim : st.gast} gast={r.gegner === 'gast'}
                    darf={(edit || r.pruefen) && r.gespeichert} busy={busy} aktion={aktion} />
      )}

      <Section title="Einreichen" actions={edit ? (r.status === 'eingereicht'
        ? <Button icon="undo" disabled={busy} onClick={() => setFrage('zuruecknehmen')}>Einreichung zurücknehmen</Button>
        : r.status === 'entwurf' ? <Button design="Emphasized" icon="paper-plane" disabled={busy || !bereit} onClick={() => setFrage('einreichen')}>Beim Sportwart einreichen</Button> : undefined) : undefined}>
        <ul className="portal-spb__pruefung">
          {w.pruefungen.map((p) => <li key={p.id} className={p.ok ? 'ok' : p.hinweis ? 'hinweis' : ''}><Icon name={p.ok ? 'accept' : p.hinweis ? 'alert' : 'circle-task'} />{p.text}{!p.ok && p.hinweis ? ' – nur Hinweis, Einreichen trotzdem möglich; der Sportwart prüft die Aufstellung' : ''}</li>)}
          <li className={!freigabeFehlt ? 'ok' : ''}><Icon name={!freigabeFehlt ? 'accept' : 'circle-task'} />Freigabe durch den Mannschaftsführer von {pflichtText}{d.osr.trim() ? ' und den OSR' : ''}</li>
          {dirty && <li><Icon name="circle-task" />Änderungen sichern</li>}
        </ul>
        {!eingereicht && fehlt.length === 0 && !freigabeFehlt && !dirty && (
          <Text className="portal-muted portal-small">{w.pruefungen.some((p) => !p.ok && p.hinweis) ? 'Einreichen möglich – die Hinweise zur Aufstellung sieht der Sportwart bei der Prüfung.' : 'Alles erfüllt.'} Nach dem Einreichen prüft der Sportwart den Bericht und überträgt ihn nach nuLiga; bis dahin ist er gesperrt.</Text>
        )}
      </Section>

      {r.pruefen && r.status !== 'entwurf' && (
        <Section title="Prüfung (Sportwart)" actions={<>
          {r.status === 'eingereicht' && <Button design="Emphasized" icon="accept" disabled={busy} onClick={() => aktion(() => api.post<{ text: string }>(`${SB}/${id}/pruefen`), true)}
                                                 tooltip="Als geprüft markieren und zum nächsten eingereichten Bericht">Geprüft &amp; nächster</Button>}
          {(r.status === 'eingereicht' || r.status === 'geprueft') && <Button icon="response" disabled={busy} onClick={() => setRueckgabe('')}>Zurückgeben …</Button>}
          {r.status === 'geprueft' && <Button design="Transparent" icon="complete" disabled={busy} onClick={() => aktion(() => api.post<{ text: string }>(`${SB}/${id}/uebertragen`, { uebertragen: true }))}
                                              tooltip="Selbst in nuLiga eingetragen">Als in nuLiga übertragen markieren</Button>}
          {r.status === 'uebertragen' && <Button design="Transparent" icon="undo" disabled={busy} onClick={() => aktion(() => api.post<{ text: string }>(`${SB}/${id}/uebertragen`, { uebertragen: false }))}>Markierung zurücknehmen</Button>}
        </>}>
          <Text className="portal-muted portal-small">
            {r.status === 'eingereicht' ? 'Bericht mit dem Bogen vergleichen. „Geprüft“ merkt ihn für den nuLiga-Sammellauf vor (Spielberichte → Prüfung); „Zurückgeben“ schickt ihn mit Kommentar an den Mannschaftsführer.'
              : r.status === 'geprueft' ? 'Wartet auf den nuLiga-Sammellauf (in nuLiga im Feld „TC-Vereinsportal → nuLiga“ auf „Sammellauf starten“) – oder einzeln über „Für nuLiga kopieren“ oben.'
              : 'Der Bericht steht in nuLiga.'}
          </Text>
        </Section>
      )}
      </>)}
      {rueckgabe !== null && createPortal(
        <Dialog open headerText="An den Mannschaftsführer zurückgeben" onClose={() => setRueckgabe(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || rueckgabe.trim().length < 3}
                          onClick={() => { const t = rueckgabe; setRueckgabe(null); aktion(() => api.post<{ text: string }>(`${SB}/${id}/zurueckgeben`, { text: t }), true); }}>Zurückgeben</Button>
                  <Button design="Transparent" onClick={() => setRueckgabe(null)}>Abbrechen</Button>
                </>} />}>
          <Label for="sb-rueck" showColon>Was ist zu korrigieren?</Label>
          <TextArea id="sb-rueck" rows={4} maxlength={1000} value={rueckgabe} placeholder="z. B. Doppel 2: Sätze vertauscht" onInput={(e) => setRueckgabe(e.target.value)} style={{ width: '100%' }} />
          <Text className="portal-muted portal-small">Der Bericht wird wieder ein Entwurf; der Mannschaftsführer sieht den Kommentar oben im Bericht.</Text>
        </Dialog>,
        document.body,
      )}

      <ConfirmDialog open={frage === 'einreichen'} title="Spielbericht einreichen" confirmText="Einreichen"
                     text={`${st.heim} – ${st.gast}: ${w.summe.punkte[0]}:${w.summe.punkte[1]} Match-Punkte, Sieger ${sieger}. Der Bericht geht zur Prüfung an den Sportwart und ist bis dahin gesperrt.`}
                     onConfirm={() => { setFrage(null); aktion(() => api.post<{ text: string }>(`${SB}/${id}/einreichen`)); }} onCancel={() => setFrage(null)} />
      <ConfirmDialog open={frage === 'zuruecknehmen'} title="Einreichung zurücknehmen" confirmText="Zurücknehmen" danger
                     text="Der Bericht wird wieder ein Entwurf und kann geändert werden. Ein bereits weitergegebenes PDF bitte ersetzen."
                     onConfirm={() => { setFrage(null); aktion(() => api.post<{ text: string }>(`${SB}/${id}/zuruecknehmen`)); }} onCancel={() => setFrage(null)} />
      {pdf && <PdfDialog url={`${SB}/${id}/pdf`} title="Spielbericht" filename={`Spielbericht ${st.heim} - ${st.gast}.pdf`} onClose={() => setPdf(false)} />}
    </AppPage>
  );
}

/** Spielbericht an den Gegner: E-Mail-Adresse nach Spielende eintragen, beim Einreichen geht das PDF dorthin */
function GegnerMail({ id, r, team, gast, darf, busy, aktion }: {
  id: string; r: BerichtAntwort; team: string; gast: boolean; darf: boolean; busy: boolean;
  aktion: (fn: () => Promise<{ text: string }>) => Promise<void>;
}) {
  const g = r.gegnerMail!;
  const [email, setEmail] = useState(g.email ?? g.vorschlag ?? '');
  useEffect(() => { setEmail(g.email ?? g.vorschlag ?? ''); }, [g.email, g.vorschlag]);
  const geaendert = (email.trim().toLowerCase() || null) !== (g.email ?? null);
  const speichern = () => aktion(() => api.post<{ text: string }>(`${SB}/${id}/gegner-email`, { email: email.trim() || null }));
  return (
    <Section title={gast ? 'Spielbericht an den Gast' : 'Spielbericht an den Gegner'}>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Nach Spielende die E-Mail-Adresse von {team} eintragen (z. B. des Mannschaftsführers). Beim Einreichen geht der Spielbericht
        als PDF dorthin – eine Freigabe durch {gast ? 'die Gäste' : 'den Gegner'} ist dafür nicht nötig.
      </Text>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <Input type="Email" value={email} disabled={!darf || busy} placeholder="name@beispiel.de" accessibleName={`E-Mail-Adresse ${team}`}
               onInput={(e) => setEmail(e.target.value)} style={{ width: 'min(24rem, 100%)' }} />
        <Button disabled={!darf || busy || !geaendert} onClick={speichern}>{email.trim() ? 'Adresse sichern' : 'Adresse entfernen'}</Button>
        {g.email && r.status !== 'entwurf' && (
          <Button icon="email" design={g.gesendet ? 'Transparent' : 'Emphasized'} disabled={!darf || busy || geaendert}
                  onClick={() => aktion(() => api.post<{ text: string }>(`${SB}/${id}/gegner-senden`))}>{g.gesendet ? 'Erneut senden' : 'Jetzt senden'}</Button>
        )}
      </div>
      {!g.email && g.vorschlag && <Text className="portal-muted portal-small">Vorschlag aus dem letzten Spiel gegen {team} – mit „Adresse sichern“ übernehmen.</Text>}
      {g.gesendet && <MessageStrip design="Positive" hideCloseButton style={{ marginTop: '0.5rem' }}>Gesendet am {zeitpunkt(g.gesendet.am)} an {g.gesendet.an}{g.gesendet.von ? ` (von ${g.gesendet.von})` : ''}.</MessageStrip>}
      {g.fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginTop: '0.5rem' }}>Nicht gesendet: {g.fehler}</MessageStrip>}
      {g.email && r.status === 'entwurf' && !g.fehler && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.35rem' }}>Wird beim Einreichen an {g.email} gesendet.</Text>}
    </Section>
  );
}
