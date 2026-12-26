import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, MultiComboBox, MultiComboBoxItem, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { csvHerunterladen } from '@core/csv';
import { DIALOG_BREITE } from '@core/geraet';
import { PdfDialog } from '@core/components/PdfDialog';
import { H, eur } from './util';
import type { KontrollEinsatz as Einsatz, Winterkontrolle } from '../server/halle/winterkontrolle';
import {
  anText, datText as dat, einsatzText, filterText as filterTextBilden, spieltagStand, standKlasse, standText, winterSicht,
} from '../server/halle/winterkontrolle-sicht';

/**
 * Kontrolle Winterhallenrunde (docs/tco/winterhallenrunde-kontrolle.md): erst alle Einsätze je Spieler, darunter jeder
 * Spieltag mit Status – alle eingesetzten Spieler der eigenen Mannschaften, auch Nichtmitglieder; ohne Gegner und Jugend.
 * Drucken zeigt das PDF im TCO-Layout (DIN A4, vom Server mit denselben Filtern), Excel lädt beide Teile als CSV.
 * Filter und Summen: server/halle/winterkontrolle-sicht.ts (gemeinsam mit dem Ausdruck).
 */
type Daten = Pick<Winterkontrolle, 'saison' | 'saisons' | 'spieltage' | 'spieler' | 'ohneBericht'>;

/** Preis ohne Rechnung (kursiv, grau): was der Spieler nach den Hallenpreisen zu tragen hätte – auch für Mannschaften, die nicht über den Verein abgerechnet werden */
/** noch offener Betrag je Spieler */
const OFFEN_HINWEIS = 'Noch offen: unbezahlte Rechnungen (Betrag − bezahlt) plus Preis laut Hallenpreis für Einsätze, die noch nicht abgerechnet sind. Ausgelassene Einsätze und „keine Rechnung gefunden“ zählen nicht.';
const RICHT_HINWEIS = 'Ohne Rechnung: Preis des Spieltags laut Hallenpreis (Produkt für Spieltage der Winterhallenrunde), nach Einsätzen auf die Spieler verteilt. Zählt nicht zu „abgerechnet“.';

/** `alsSeite`: derselbe Inhalt als Reiter der neuen Ansicht von „Rechnungen verwalten“ statt als Dialog (26.12.2026) */
export function WinterKontrolleDialog({ open, onClose, onAbrechnen, alsSeite }: { open: boolean; onClose: () => void; onAbrechnen?: () => void; alsSeite?: boolean }) {
  const navigate = useNavigate();
  const [saison, setSaison] = useState('');
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Mehrfachauswahl (leer = alle Mannschaften), je Mannschaft mit Nummer („Herren 30 I“, „Herren 30 II“) */
  const [mannschaften, setMannschaften] = useState<string[]>([]);
  const [nurOffen, setNurOffen] = useState(false);
  const [nurGaeste, setNurGaeste] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setD(null); setError(null);
    api.get<Daten>(`${H}/winterkontrolle${qs({ saison: saison || undefined })}`).then((r) => { setD(r); if (!saison && r.saison) setSaison(r.saison); }).catch((e) => setError(e.message));
  }, [open, saison]);

  const sicht = useMemo(() => (d ? winterSicht(d, { mannschaften, nurOffen, nurGaeste }) : null), [d, mannschaften, nurOffen, nurGaeste]);

  if (!open) return null;
  const auswahl = [...new Set([...(d?.spieltage ?? []), ...(d?.ohneBericht ?? [])].map((s) => s.mannschaft))].sort((a, b) => a.localeCompare(b, 'de'));
  const titel = `Kontrolle Winterhallenrunde${d?.saison ? ` ${d.saison}` : ''}`;
  const rechnung = (e: Einsatz) => {
    if (!e.rgnr) return;
    if (!alsSeite) onClose();
    navigate(`/tco/halle${qs({ kunde: e.kunde ?? undefined, rgnr: e.rgnr })}`);
  };

  /** Ausdruck im TCO-Layout (DIN A4): PDF vom Server mit Saison und Filtern der Anzeige */
  function drucken() {
    setPdf(`${H}/winterkontrolle/pdf${qs({ saison: d?.saison ?? (saison || undefined), mannschaften: mannschaften.length ? mannschaften.join('|') : undefined, nurOffen: nurOffen ? '1' : undefined, nurGaeste: nurGaeste ? '1' : undefined })}`);
  }

  function excel() {
    if (!sicht) return;
    const z: (string | number | null)[][] = [[titel], [], ['Alle Einsätze je Spieler'],
      ['Spieler', 'Mitglied', 'Mannschaft', 'Spieltage', 'Einzel', 'Doppel', 'abgerechnet', 'offen', 'ausgelassen', 'keine Rechnung gefunden', 'Betrag', 'bezahlt', 'noch offen', 'alles bezahlt', 'ohne Rechnung (Preis)', 'Rechnungen'],
      ...sicht.spieler.map((p) => [p.name, p.mitglied ? 'ja' : 'nein', p.mannschaften.join(', '), p.spieltage, p.einzel, p.doppel, p.abgerechnet, p.offen, p.ausgelassen, p.unklar,
        eur(p.betrag), eur(p.bezahlt), p.offenBetrag ? eur(p.offenBetrag) : '', p.allesBezahlt ? 'ja' : '', p.richt ? eur(p.richt) : '', p.rg.join(', ') + (p.zahler.length ? ` (an ${p.zahler.join(', ')})` : '')]),
      [], ['Je Spieltag'],
      ['Datum', 'Mannschaft', 'Begegnung', 'Spieler', 'Mitglied', 'Einzel', 'Doppel', 'Betrag', 'ohne Rechnung (Preis)', 'Rechnung', 'Rechnung an', 'Status', 'Grund', 'bezahlt am', 'zugeordnet über'],
      ...sicht.spieltage.flatMap((t) => t.einsaetze.map((e) => [dat(t.datum), t.mannschaft, `${t.heim} – ${t.gast}`, e.name, sicht.mitglied.get(e.key) ? 'ja' : 'nein', e.einzel, e.doppel,
        e.betrag !== null ? eur(e.betrag) : '', e.betrag === null && e.richtpreis ? eur(e.richtpreis) : '', e.rgnr ?? '', anText(e), standText(e), e.grund ?? '', dat(e.bezahlt), e.quelle === 'LINK' ? 'gespeichert' : e.quelle === 'TEXT' ? 'Positionstext' : e.quelle === 'KONTO' ? 'Konto 8009' : e.quelle === 'RECHNUNG' ? 'Rechnungsposition (ohne Spielbericht)' : ''])),
    ];
    csvHerunterladen(titel, z);
  }

  const s = sicht?.summe;
  const inhalt = (
      <div className="portal-wk">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <div className="portal-wk__leiste">
          <Select accessibleName="Saison" style={{ width: '11rem' }} disabled={!d?.saisons.length} onChange={(e) => setSaison((e.detail.selectedOption as HTMLElement).dataset.k!)}>
            {(d?.saisons.length ? d.saisons : [saison || '–']).map((x) => <Option key={x} data-k={x} selected={x === (d?.saison ?? saison)}>Saison {x}</Option>)}
          </Select>
          <MultiComboBox accessibleName="Mannschaften" style={{ width: '18rem' }} placeholder="alle Mannschaften"
                         onSelectionChange={(e) => setMannschaften(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
            {auswahl.map((m) => <MultiComboBoxItem key={m} data-key={m} text={m} selected={mannschaften.includes(m)} />)}
          </MultiComboBox>
          <CheckBox text="nur offene" checked={nurOffen} onChange={(e) => setNurOffen(e.target.checked)} />
          <CheckBox text="nur Nichtmitglieder" checked={nurGaeste} onChange={(e) => setNurGaeste(e.target.checked)} />
        </div>
        {!d && !error && <BusyIndicator active size="M" style={{ display: 'block', margin: '2rem auto' }} />}
        {sicht && sicht.ohneBericht.length > 0 && (
          <MessageStrip design="Critical" hideCloseButton>
            <b>{sicht.ohneBericht.length} gespielte{sicht.ohneBericht.length === 1 ? 'r' : ''} Spieltag{sicht.ohneBericht.length === 1 ? '' : 'e'} ohne Spielbericht</b> – ohne Bericht sind die eingesetzten Spieler nicht bekannt, sie fehlen unten:
            {sicht.ohneBericht.map((o) => (
              <div key={o.id}>{dat(o.datum)} · {o.mannschaft} · {o.heim} – {o.gast} ({o.auswaerts ? 'auswärts, kommt aus nuLiga' : 'Heimspiel'}) · <a className="portal-wk__link" onClick={() => { onClose(); navigate(`/tco/spielberichte/${o.id}`); }}>Spielbericht öffnen</a></div>
            ))}
          </MessageStrip>
        )}
        {sicht && sicht.summe.unklar > 0 && (
          <MessageStrip design="Information" hideCloseButton>
            <b>{sicht.summe.unklar}× „keine Rechnung gefunden“:</b> Der Spieltag ist abgerechnet, für diese Spieler gibt es aber weder eine gespeicherte Zuordnung noch eine Position mit dem
            Text des Spielberichts noch eine Position auf Konto 8009 unter ihrem Namen (auch nicht als „für …“ bei einem Hauptzahler). „Ausgelassen“ steht nur, wenn beim Abrechnen bewusst keine Rechnung erstellt wurde.
          </MessageStrip>
        )}
        {d && !d.spieltage.length && <MessageStrip design="Information" hideCloseButton>Keine Spieltage der Winterhallenrunde mit Spielbericht (1.10. bis 30.4.) gefunden.</MessageStrip>}
        {sicht && s && d?.spieltage.length ? (<>
          <div className="portal-wk__kpis">
            {[[s.spieler, 'eingesetzte Spieler'], [s.einsaetze, 'Einsätze (Einzel und Doppel)'], [s.abgerechnet, 'abgerechnet'], [s.offen, 'offen'],
              [s.ausgelassen, 'ausgelassen'], ...(s.unklar ? [[s.unklar, 'keine Rechnung gefunden']] : []), [eur(s.betrag), 'abgerechnet'], [eur(s.bezahlt), 'davon bezahlt'], [eur(s.offenBetrag), 'noch offen'], ...(s.richt ? [[eur(s.richt), 'ohne Rechnung (Preis)']] : [])].map(([w, t]) => (
              <div key={String(t)} className="portal-wk__kpi"><b>{w}</b><span>{t}</span></div>
            ))}
          </div>

          <h3 className="portal-wk__titel">1 · Alle Einsätze je Spieler</h3>
          <div className="portal-tabrahmen">
            <table className="portal-wk__tab">
              <thead><tr><th>Spieler</th><th>Mannschaft</th><th className="c">Spieltage</th><th className="c">Einzel</th><th className="c">Doppel</th><th className="c">abgerechnet</th><th className="c">offen</th><th className="c">ausgelassen</th><th className="r">Betrag</th><th className="r">bezahlt</th><th className="r" title={OFFEN_HINWEIS}>noch offen</th><th className="r" title={RICHT_HINWEIS}>ohne Rechnung</th><th>Rechnungen</th></tr></thead>
              <tbody>
                {sicht.spieler.map((p) => (
                  <tr key={p.key}>
                    <td>{p.allesBezahlt && <span className="portal-wk__haken" title="alle Rechnungen bezahlt" aria-label="alle Rechnungen bezahlt">✓</span>}{p.name}{!p.mitglied && <span className="portal-wk__gast">kein Mitglied</span>}</td>
                    <td>{p.mannschaften.join(', ')}</td>
                    <td className="c">{p.spieltage}</td><td className="c">{p.einzel}</td><td className="c">{p.doppel}</td>
                    <td className="c">{p.abgerechnet || '–'}</td>
                    <td className="c">{p.offen ? <span className="portal-wk__st portal-wk__st--of">{p.offen}</span> : '–'}</td>
                    <td className="c">{p.ausgelassen ? <span className="portal-wk__st portal-wk__st--au">{p.ausgelassen}</span> : '–'}{p.unklar ? <span className="portal-wk__st portal-wk__st--un" title="keine Rechnung gefunden: Spieltag abgerechnet, aber für den Spieler keine Rechnung (auch nicht auf Konto 8009)"> {p.unklar} ?</span> : null}</td>
                    <td className="r">{eur(p.betrag)}</td><td className="r">{eur(p.bezahlt)}</td>
                    <td className="r" title={OFFEN_HINWEIS}>{p.offenBetrag ? <b className="portal-wk__offen">{eur(p.offenBetrag)}</b> : '–'}</td>
                    <td className="r portal-wk__richt" title={p.richt ? RICHT_HINWEIS : undefined}>{p.richt ? eur(p.richt) : '–'}</td>
                    <td className="portal-wk__rg">{p.rechnungen.map((e, i) => <span key={e.rgnr}>{i > 0 && ', '}<a className="portal-wk__link" onClick={() => rechnung(e)}>{e.rgnr}</a></span>)}
                      {p.zahler.length > 0 && ` (an ${p.zahler.join(', ')})`}</td>
                  </tr>
                ))}
                <tr className="portal-wk__summe"><td colSpan={2}>Gesamt · {s.spieler} Spieler</td><td className="c">{s.spieltage}</td><td className="c">{s.einzel}</td><td className="c">{s.doppel}</td>
                  <td className="c">{s.abgerechnet}</td><td className="c">{s.offen}</td><td className="c">{s.ausgelassen}{s.unklar ? ` + ${s.unklar} ?` : ''}</td><td className="r">{eur(s.betrag)}</td><td className="r">{eur(s.bezahlt)}</td><td className="r">{s.offenBetrag ? eur(s.offenBetrag) : '–'}</td><td className="r portal-wk__richt">{s.richt ? eur(s.richt) : '–'}</td><td /></tr>
              </tbody>
            </table>
          </div>

          <h3 className="portal-wk__titel">2 · Je Spieltag mit Status</h3>
          <div className="portal-tabrahmen">
            <table className="portal-wk__tab">
              <thead><tr><th>Spieler</th><th>Einsätze</th><th className="r">Betrag</th><th>Rechnung</th><th>Rechnung an</th><th>Status</th><th>bezahlt am</th></tr></thead>
              <tbody>
                {sicht.spieltage.map((t) => {
                  const st = spieltagStand(t);
                  return [
                    <tr key={`k${t.id}`} className="portal-wk__grp">
                      <td colSpan={4}>{dat(t.datum)} · {t.mannschaft} · {t.heim} – {t.gast}</td>
                      <td colSpan={3}>
                        <span className={`portal-wk__st portal-wk__st--${st.k}`}>{st.text}</span>{st.summe ? ` ${eur(st.summe)}` : ''}
                        {t.ausRechnung
                          ? <span className="portal-muted portal-small" title="Für diesen Tag gibt es keinen Spieltag unter Spielberichte – die Einsätze stammen aus den Rechnungspositionen „Winterhallenrunde <Datum>“, Einzel/Doppel sind nicht bekannt"> · ohne Spielbericht</span>
                          : <>{' · '}<a className="portal-wk__link" onClick={() => { onClose(); navigate(`/tco/spielberichte/${t.id}`); }}>Spielbericht</a></>}
                        {!t.verrechnet && onAbrechnen && <>{' · '}<a className="portal-wk__link" onClick={onAbrechnen}>jetzt abrechnen</a></>}
                      </td>
                    </tr>,
                    ...t.einsaetze.map((e) => (
                      <tr key={`${t.id}|${e.key}`}>
                        <td>{e.name}{!sicht.mitglied.get(e.key) && <span className="portal-wk__gast">kein Mitglied</span>}</td>
                        <td>{einsatzText(e) || '–'}</td>
                        <td className="r">{e.betrag !== null ? eur(e.betrag) : e.richtpreis ? <span className="portal-wk__richt" title={RICHT_HINWEIS}>{eur(e.richtpreis)}</span> : ''}</td>
                        <td>{e.rgnr && <a className="portal-wk__link" onClick={() => rechnung(e)}>{e.rgnr}</a>}</td>
                        <td>{anText(e)}</td>
                        <td><span className={`portal-wk__st portal-wk__st--${standKlasse(e)}`}>{standText(e)}</span>
                          {e.grund && <span className="portal-muted portal-small"> {e.grund}</span>}
                          {e.quelle === 'TEXT' && <span className="portal-muted portal-small" title="Über den Positionstext zugeordnet: „Spielbericht <Datum> …“ oder „Winterhallenrunde <Datum>“ (auch auf Konto 8003) mit dem Namen der Person"> (über Text zugeordnet)</span>}
                          {e.quelle === 'RECHNUNG' && <span className="portal-muted portal-small" title="Spieltag ohne Spielbericht: aus der Rechnungsposition „Winterhallenrunde <Datum>“ (Konto egal)"> (aus Rechnungsposition)</span>}
                          {e.quelle === 'KONTO' && <span className="portal-muted portal-small" title="Rechnungsposition der Person auf dem Erlöskonto 8009 im Zeitraum der Runde – der Spieltag selbst ist nicht gespeichert"> (über Konto 8009 zugeordnet)</span>}</td>
                        <td>{dat(e.bezahlt)}</td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
          </div>
        </>) : null}
      </div>
  );
  const pdfDialog = (
      <PdfDialog url={pdf} title={`${titel} (${filterTextBilden({ mannschaften, nurOffen, nurGaeste })})`} filename={`${titel.replace(/\//g, '-')}.pdf`} onClose={() => setPdf(null)} />
  );
  const hinweis = 'Gezählt werden die Spieler der eigenen Seite (auch SG, auch Nichtmitglieder), ohne Gegner und ohne Jugend.';
  if (alsSeite) {
    return (
      <div className="portal-wk-seite">
        <FussLeiste startContent={<Text className="portal-muted portal-small">{hinweis}</Text>}
                    endContent={<>
                      <Button icon="excel-attachment" disabled={!sicht?.spieltage.length} onClick={excel}>Excel</Button>
                      <Button icon="print" design="Emphasized" disabled={!sicht?.spieltage.length} onClick={drucken}>Drucken</Button>
                    </>} />
        {inhalt}
        {pdfDialog}
      </div>
    );
  }
  return createPortal(
    <Dialog open headerText={titel} onClose={onClose} style={{ width: DIALOG_BREITE.XL }} resizable
            footer={<FussLeiste startContent={<Text className="portal-muted portal-small">{hinweis}</Text>}
                                endContent={<>
                                  <Button icon="excel-attachment" disabled={!sicht?.spieltage.length} onClick={excel}>Excel</Button>
                                  <Button icon="print" design="Emphasized" disabled={!sicht?.spieltage.length} onClick={drucken}>Drucken</Button>
                                  <Button onClick={onClose}>Schließen</Button>
                                </>} />}>
      {inhalt}
      {pdfDialog}
    </Dialog>,
    document.body,
  );
}
