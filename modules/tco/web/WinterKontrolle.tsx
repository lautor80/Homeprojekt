import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { csvHerunterladen } from '@core/csv';
import { DIALOG_BREITE } from '@core/geraet';
import { H, RG_STATUS, eur } from './util';
import { druckSeite, esc } from './winterKontrolleDruck';

/**
 * Kontrolle Winterhallenrunde (docs/tco/winterhallenrunde-kontrolle.md): erst alle Einsätze je Spieler, darunter jeder
 * Spieltag mit Status – alle eingesetzten Spieler der eigenen Mannschaften, auch Nichtmitglieder; ohne Gegner und Jugend.
 * Drucken öffnet eine schlichte Druckansicht (A4 quer) in derselben Reihenfolge, Excel lädt beide Teile als CSV.
 */
type Stand = 'ABGERECHNET' | 'OFFEN' | 'AUSGELASSEN' | 'UNKLAR';
interface Einsatz {
  key: string; name: string; einzel: number; doppel: number; stand: Stand; betrag: number | null; rgnr: string | null; rgStatus: string | null;
  bezahlt: string | null; an: string | null; hauptzahler: boolean; kunde: string | null; grund: string | null; quelle: 'LINK' | 'TEXT' | 'KONTO' | 'RECHNUNG' | null;
}
interface Spieltag { id: number; datum: string; liga: string; mannschaft: string; heim: string; gast: string; verrechnet: boolean; ausRechnung?: boolean; einsaetze: Einsatz[] }
interface Spieler {
  key: string; name: string; mitglied: boolean; mannschaften: string[]; einzel: number; doppel: number; spieltage: number;
  abgerechnet: number; offen: number; ausgelassen: number; unklar: number; betrag: number; bezahlt: number;
}
interface OhneBericht { id: number; datum: string; mannschaft: string; heim: string; gast: string; auswaerts: boolean }
interface Daten { saison: string | null; saisons: string[]; spieltage: Spieltag[]; spieler: Spieler[]; ohneBericht: OhneBericht[] }

const dat = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const einsatzText = (e: { einzel: number; doppel: number }, kurz = false) =>
  [e.einzel && `${e.einzel}${kurz ? ' E' : ' Einzel'}`, e.doppel && `${e.doppel}${kurz ? ' D' : ' Doppel'}`].filter(Boolean).join(', ');
/**
 * Status eines Einsatzes in Worten: Rechnungsstatus, offen, ausgelassen (bewusst keine Rechnung) oder keine Rechnung gefunden
 * (Spieltag abgerechnet, aber weder gespeicherte Zuordnung noch Positionstext noch eine Position auf Konto 8009 für den Spieler)
 */
const standText = (e: Einsatz) => (e.stand === 'OFFEN' ? 'offen' : e.stand === 'AUSGELASSEN' ? 'ausgelassen' : e.stand === 'UNKLAR' ? 'keine Rechnung gefunden' : RG_STATUS[e.rgStatus ?? ''] ?? 'abgerechnet');
const standKlasse = (e: Einsatz) => (e.stand === 'OFFEN' ? 'of' : e.stand === 'AUSGELASSEN' ? 'au' : e.stand === 'UNKLAR' ? 'un' : e.rgStatus === '4' ? 'ok' : 'be');
const anText = (e: Einsatz) => (e.an ? `${e.an}${e.hauptzahler ? ' (Hauptzahler)' : ''}` : '');
/** Kopf je Spieltag: Stand über alle Einsätze */
function spieltagStand(s: Spieltag): { text: string; k: string; summe: number } {
  const summe = Math.round(s.einsaetze.reduce((x, e) => x + (e.betrag ?? 0), 0) * 100) / 100;
  const abg = s.einsaetze.filter((e) => e.stand === 'ABGERECHNET');
  const unklar = s.einsaetze.filter((e) => e.stand === 'UNKLAR').length;
  if (unklar) return { text: `abgerechnet, ${unklar}× keine Rechnung gefunden`, k: 'un', summe };
  if (!abg.length && s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'noch nicht abgerechnet', k: 'of', summe };
  if (s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'teilweise abgerechnet', k: 'of', summe };
  if (abg.length && abg.every((e) => e.rgStatus === '4')) return { text: 'abgerechnet und bezahlt', k: 'ok', summe };
  return { text: abg.length ? 'abgerechnet, nicht alles bezahlt' : 'nicht abgerechnet', k: abg.length ? 'be' : 'au', summe };
}

export function WinterKontrolleDialog({ open, onClose, onAbrechnen }: { open: boolean; onClose: () => void; onAbrechnen?: () => void }) {
  const navigate = useNavigate();
  const [saison, setSaison] = useState('');
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mannschaft, setMannschaft] = useState('');
  const [nurOffen, setNurOffen] = useState(false);
  const [nurGaeste, setNurGaeste] = useState(false);

  useEffect(() => {
    if (!open) return;
    setD(null); setError(null);
    api.get<Daten>(`${H}/winterkontrolle${qs({ saison: saison || undefined })}`).then((r) => { setD(r); if (!saison && r.saison) setSaison(r.saison); }).catch((e) => setError(e.message));
  }, [open, saison]);

  const sicht = useMemo(() => {
    if (!d) return null;
    const mitglied = new Map(d.spieler.map((s) => [s.key, s.mitglied]));
    const passt = (e: Einsatz) => (!nurOffen || e.stand === 'OFFEN') && (!nurGaeste || !mitglied.get(e.key));
    const spieltage = d.spieltage.filter((s) => !mannschaft || s.mannschaft === mannschaft)
      .map((s) => ({ ...s, einsaetze: s.einsaetze.filter(passt) })).filter((s) => s.einsaetze.length);
    const keys = new Set(spieltage.flatMap((s) => s.einsaetze.map((e) => e.key)));
    // Summen je Spieler aus den sichtbaren Spieltagen (Filter Mannschaft wirkt auch oben)
    const spieler = d.spieler.filter((s) => keys.has(s.key)).map((s) => {
      const es = spieltage.flatMap((t) => t.einsaetze.filter((e) => e.key === s.key));
      const abg = es.filter((e) => e.stand === 'ABGERECHNET');
      const rg = [...new Set(abg.map((e) => e.rgnr!))];
      const zahler = [...new Set(abg.filter((e) => e.hauptzahler).map((e) => e.an!))];
      return {
        ...s, spieltage: es.length, einzel: es.reduce((x, e) => x + e.einzel, 0), doppel: es.reduce((x, e) => x + e.doppel, 0),
        abgerechnet: abg.length, offen: es.filter((e) => e.stand === 'OFFEN').length, ausgelassen: es.filter((e) => e.stand === 'AUSGELASSEN').length, unklar: es.filter((e) => e.stand === 'UNKLAR').length,
        betrag: Math.round(abg.reduce((x, e) => x + (e.betrag ?? 0), 0) * 100) / 100,
        bezahlt: Math.round(abg.filter((e) => e.rgStatus === '4').reduce((x, e) => x + (e.betrag ?? 0), 0) * 100) / 100,
        rechnungen: abg.filter((e, i) => abg.findIndex((x) => x.rgnr === e.rgnr) === i), zahler, rg,
      };
    });
    const alle = spieltage.flatMap((s) => s.einsaetze);
    const summe = {
      spieler: spieler.length, einzel: spieler.reduce((x, s) => x + s.einzel, 0), doppel: spieler.reduce((x, s) => x + s.doppel, 0),
      einsaetze: alle.reduce((x, e) => x + e.einzel + e.doppel, 0), spieltage: alle.length,
      abgerechnet: alle.filter((e) => e.stand === 'ABGERECHNET').length, offen: alle.filter((e) => e.stand === 'OFFEN').length,
      ausgelassen: alle.filter((e) => e.stand === 'AUSGELASSEN').length, unklar: alle.filter((e) => e.stand === 'UNKLAR').length,
      betrag: Math.round(spieler.reduce((x, s) => x + s.betrag, 0) * 100) / 100, bezahlt: Math.round(spieler.reduce((x, s) => x + s.bezahlt, 0) * 100) / 100,
    };
    const ohneBericht = d.ohneBericht.filter((o) => !mannschaft || o.mannschaft === mannschaft);
    return { spieltage, spieler, summe, mitglied, ohneBericht };
  }, [d, mannschaft, nurOffen, nurGaeste]);

  if (!open) return null;
  const mannschaften = [...new Set([...(d?.spieltage ?? []), ...(d?.ohneBericht ?? [])].map((s) => s.mannschaft))].sort();
  const titel = `Kontrolle Winterhallenrunde${d?.saison ? ` ${d.saison}` : ''}`;
  const filterText = [mannschaft || 'alle Mannschaften ohne Jugend', nurOffen && 'nur offene', nurGaeste && 'nur Nichtmitglieder'].filter(Boolean).join(' · ');
  const rechnung = (e: Einsatz) => {
    if (!e.rgnr) return;
    onClose();
    navigate(`/tco/halle${qs({ kunde: e.kunde ?? undefined, rgnr: e.rgnr })}`);
  };

  function drucken() {
    if (!sicht) return;
    const s = sicht.summe;
    const z1 = sicht.spieler.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.mitglied ? 'ja' : 'nein'}</td><td>${esc(p.mannschaften.join(', '))}</td><td class="c">${p.spieltage}</td><td class="c">${p.einzel}</td><td class="c">${p.doppel}</td><td class="c">${p.abgerechnet || '–'}</td><td class="c">${p.offen ? `<b>${p.offen}</b>` : '–'}</td><td class="c">${p.ausgelassen || '–'}${p.unklar ? ` + ${p.unklar} ?` : ''}</td><td class="r">${eur(p.betrag)}</td><td class="r">${eur(p.bezahlt)}</td><td>${esc(p.rg.join(', '))}${p.zahler.length ? ` (an ${esc(p.zahler.join(', '))})` : ''}</td></tr>`).join('');
    const z2 = sicht.spieltage.map((t) => {
      const st = spieltagStand(t);
      return `<tr class="grp"><td colspan="8">${dat(t.datum)} · ${esc(t.mannschaft)} · ${esc(t.heim)} – ${esc(t.gast)} · ${esc(st.text)}${st.summe ? ` ${eur(st.summe)}` : ''}</td></tr>`
        + t.einsaetze.map((e) => `<tr><td>${esc(e.name)}</td><td>${sicht.mitglied.get(e.key) ? 'ja' : 'nein'}</td><td>${einsatzText(e, true)}</td><td class="r">${e.betrag !== null ? eur(e.betrag) : ''}</td><td>${esc(e.rgnr ?? '')}</td><td>${esc(anText(e))}</td><td>${e.stand === 'OFFEN' ? '<b>offen</b>' : e.stand === 'UNKLAR' ? '<b>keine Rechnung gefunden</b>' : esc(standText(e))}${e.grund && e.stand !== 'UNKLAR' ? ` – ${esc(e.grund)}` : ''}${e.quelle === 'TEXT' ? ' *' : e.quelle === 'KONTO' ? ' **' : e.quelle === 'RECHNUNG' ? ' ***' : ''}</td><td>${dat(e.bezahlt)}</td></tr>`).join('');
    }).join('');
    const html = druckSeite({ titel, stand: dat(new Date().toLocaleDateString('sv-SE')), filterText, z1, z2, summe: s, textHinweis: sicht.spieltage.some((t) => t.einsaetze.some((e) => e.quelle === 'TEXT')),
      kontoHinweis: sicht.spieltage.some((t) => t.einsaetze.some((e) => e.quelle === 'KONTO')),
      rechnungHinweis: sicht.spieltage.some((t) => t.ausRechnung),
      ohneBericht: sicht.ohneBericht.map((o) => `${dat(o.datum)} · ${o.mannschaft} · ${o.heim} – ${o.gast} (${o.auswaerts ? 'auswärts' : 'Heimspiel'})`) });
    const w = window.open('', '_blank');
    if (!w) { setError('Das Druckfenster wurde vom Browser blockiert – bitte Pop-ups für das Portal erlauben.'); return; }
    w.document.write(html);
    w.document.close();
  }

  function excel() {
    if (!sicht) return;
    const z: (string | number | null)[][] = [[titel], [], ['Alle Einsätze je Spieler'],
      ['Spieler', 'Mitglied', 'Mannschaft', 'Spieltage', 'Einzel', 'Doppel', 'abgerechnet', 'offen', 'ausgelassen', 'keine Rechnung gefunden', 'Betrag', 'bezahlt', 'Rechnungen'],
      ...sicht.spieler.map((p) => [p.name, p.mitglied ? 'ja' : 'nein', p.mannschaften.join(', '), p.spieltage, p.einzel, p.doppel, p.abgerechnet, p.offen, p.ausgelassen, p.unklar,
        eur(p.betrag), eur(p.bezahlt), p.rg.join(', ') + (p.zahler.length ? ` (an ${p.zahler.join(', ')})` : '')]),
      [], ['Je Spieltag'],
      ['Datum', 'Mannschaft', 'Begegnung', 'Spieler', 'Mitglied', 'Einzel', 'Doppel', 'Betrag', 'Rechnung', 'Rechnung an', 'Status', 'Grund', 'bezahlt am', 'zugeordnet über'],
      ...sicht.spieltage.flatMap((t) => t.einsaetze.map((e) => [dat(t.datum), t.mannschaft, `${t.heim} – ${t.gast}`, e.name, sicht.mitglied.get(e.key) ? 'ja' : 'nein', e.einzel, e.doppel,
        e.betrag !== null ? eur(e.betrag) : '', e.rgnr ?? '', anText(e), standText(e), e.grund ?? '', dat(e.bezahlt), e.quelle === 'LINK' ? 'gespeichert' : e.quelle === 'TEXT' ? 'Positionstext' : e.quelle === 'KONTO' ? 'Konto 8009' : e.quelle === 'RECHNUNG' ? 'Rechnungsposition (ohne Spielbericht)' : ''])),
    ];
    csvHerunterladen(titel, z);
  }

  const s = sicht?.summe;
  return createPortal(
    <Dialog open headerText={titel} onClose={onClose} style={{ width: DIALOG_BREITE.XL }} resizable
            footer={<FussLeiste startContent={<Text className="portal-muted portal-small">Gezählt werden die Spieler der eigenen Seite (auch SG, auch Nichtmitglieder), ohne Gegner und ohne Jugend.</Text>}
                                endContent={<>
                                  <Button icon="excel-attachment" disabled={!sicht?.spieltage.length} onClick={excel}>Excel</Button>
                                  <Button icon="print" design="Emphasized" disabled={!sicht?.spieltage.length} onClick={drucken}>Drucken</Button>
                                  <Button onClick={onClose}>Schließen</Button>
                                </>} />}>
      <div className="portal-wk">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <div className="portal-wk__leiste">
          <Select accessibleName="Saison" style={{ width: '11rem' }} disabled={!d?.saisons.length} onChange={(e) => setSaison((e.detail.selectedOption as HTMLElement).dataset.k!)}>
            {(d?.saisons.length ? d.saisons : [saison || '–']).map((x) => <Option key={x} data-k={x} selected={x === (d?.saison ?? saison)}>Saison {x}</Option>)}
          </Select>
          <Select accessibleName="Mannschaft" style={{ width: '14rem' }} onChange={(e) => setMannschaft((e.detail.selectedOption as HTMLElement).dataset.k!)}>
            <Option data-k="" selected={!mannschaft}>alle Mannschaften</Option>
            {mannschaften.map((m) => <Option key={m} data-k={m} selected={m === mannschaft}>{m}</Option>)}
          </Select>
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
              [s.ausgelassen, 'ausgelassen'], ...(s.unklar ? [[s.unklar, 'keine Rechnung gefunden']] : []), [eur(s.betrag), 'abgerechnet'], [eur(s.bezahlt), 'davon bezahlt']].map(([w, t]) => (
              <div key={String(t)} className="portal-wk__kpi"><b>{w}</b><span>{t}</span></div>
            ))}
          </div>

          <h3 className="portal-wk__titel">1 · Alle Einsätze je Spieler</h3>
          <div className="portal-tabrahmen">
            <table className="portal-wk__tab">
              <thead><tr><th>Spieler</th><th>Mannschaft</th><th className="c">Spieltage</th><th className="c">Einzel</th><th className="c">Doppel</th><th className="c">abgerechnet</th><th className="c">offen</th><th className="c">ausgelassen</th><th className="r">Betrag</th><th className="r">bezahlt</th><th>Rechnungen</th></tr></thead>
              <tbody>
                {sicht.spieler.map((p) => (
                  <tr key={p.key}>
                    <td>{p.name}{!p.mitglied && <span className="portal-wk__gast">kein Mitglied</span>}</td>
                    <td>{p.mannschaften.join(', ')}</td>
                    <td className="c">{p.spieltage}</td><td className="c">{p.einzel}</td><td className="c">{p.doppel}</td>
                    <td className="c">{p.abgerechnet || '–'}</td>
                    <td className="c">{p.offen ? <span className="portal-wk__st portal-wk__st--of">{p.offen}</span> : '–'}</td>
                    <td className="c">{p.ausgelassen ? <span className="portal-wk__st portal-wk__st--au">{p.ausgelassen}</span> : '–'}{p.unklar ? <span className="portal-wk__st portal-wk__st--un" title="keine Rechnung gefunden: Spieltag abgerechnet, aber für den Spieler keine Rechnung (auch nicht auf Konto 8009)"> {p.unklar} ?</span> : null}</td>
                    <td className="r">{eur(p.betrag)}</td><td className="r">{eur(p.bezahlt)}</td>
                    <td className="portal-wk__rg">{p.rechnungen.map((e, i) => <span key={e.rgnr}>{i > 0 && ', '}<a className="portal-wk__link" onClick={() => rechnung(e)}>{e.rgnr}</a></span>)}
                      {p.zahler.length > 0 && ` (an ${p.zahler.join(', ')})`}</td>
                  </tr>
                ))}
                <tr className="portal-wk__summe"><td colSpan={2}>Gesamt · {s.spieler} Spieler</td><td className="c">{s.spieltage}</td><td className="c">{s.einzel}</td><td className="c">{s.doppel}</td>
                  <td className="c">{s.abgerechnet}</td><td className="c">{s.offen}</td><td className="c">{s.ausgelassen}{s.unklar ? ` + ${s.unklar} ?` : ''}</td><td className="r">{eur(s.betrag)}</td><td className="r">{eur(s.bezahlt)}</td><td /></tr>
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
                        <td className="r">{e.betrag !== null ? eur(e.betrag) : ''}</td>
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
    </Dialog>,
    document.body,
  );
}
