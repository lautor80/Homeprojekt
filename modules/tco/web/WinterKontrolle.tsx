import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { csvHerunterladen } from '@core/csv';
import { DIALOG_BREITE } from '@core/geraet';
import { H, RG_STATUS, eur } from './util';

/**
 * Kontrolle Winterhallenrunde (docs/tco/winterhallenrunde-kontrolle.md): erst alle Einsätze je Spieler, darunter jeder
 * Spieltag mit Status – alle eingesetzten Spieler der eigenen Mannschaften, auch Nichtmitglieder; ohne Gegner und Jugend.
 * Drucken öffnet eine schlichte Druckansicht (A4 quer) in derselben Reihenfolge, Excel lädt beide Teile als CSV.
 */
type Stand = 'ABGERECHNET' | 'OFFEN' | 'AUSGELASSEN';
interface Einsatz {
  key: string; name: string; einzel: number; doppel: number; stand: Stand; betrag: number | null; rgnr: string | null; rgStatus: string | null;
  bezahlt: string | null; an: string | null; hauptzahler: boolean; kunde: string | null; grund: string | null; quelle: 'LINK' | 'TEXT' | null;
}
interface Spieltag { id: number; datum: string; liga: string; mannschaft: string; heim: string; gast: string; verrechnet: boolean; einsaetze: Einsatz[] }
interface Spieler {
  key: string; name: string; mitglied: boolean; mannschaften: string[]; einzel: number; doppel: number; spieltage: number;
  abgerechnet: number; offen: number; ausgelassen: number; betrag: number; bezahlt: number;
}
interface Daten { saison: string | null; saisons: string[]; spieltage: Spieltag[]; spieler: Spieler[] }

const dat = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const einsatzText = (e: { einzel: number; doppel: number }, kurz = false) =>
  [e.einzel && `${e.einzel}${kurz ? ' E' : ' Einzel'}`, e.doppel && `${e.doppel}${kurz ? ' D' : ' Doppel'}`].filter(Boolean).join(', ');
/** Status eines Einsatzes in Worten: Rechnungsstatus, offen oder ausgelassen */
const standText = (e: Einsatz) => (e.stand === 'OFFEN' ? 'offen' : e.stand === 'AUSGELASSEN' ? 'ausgelassen' : RG_STATUS[e.rgStatus ?? ''] ?? 'abgerechnet');
const standKlasse = (e: Einsatz) => (e.stand === 'OFFEN' ? 'of' : e.stand === 'AUSGELASSEN' ? 'au' : e.rgStatus === '4' ? 'ok' : 'be');
const anText = (e: Einsatz) => (e.an ? `${e.an}${e.hauptzahler ? ' (Hauptzahler)' : ''}` : '');
/** Kopf je Spieltag: Stand über alle Einsätze */
function spieltagStand(s: Spieltag): { text: string; k: string; summe: number } {
  const summe = Math.round(s.einsaetze.reduce((x, e) => x + (e.betrag ?? 0), 0) * 100) / 100;
  const abg = s.einsaetze.filter((e) => e.stand === 'ABGERECHNET');
  if (!abg.length && s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'noch nicht abgerechnet', k: 'of', summe };
  if (s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'teilweise abgerechnet', k: 'of', summe };
  if (abg.length && abg.every((e) => e.rgStatus === '4')) return { text: 'abgerechnet und bezahlt', k: 'ok', summe };
  return { text: abg.length ? 'abgerechnet, nicht alles bezahlt' : 'nicht abgerechnet', k: abg.length ? 'be' : 'au', summe };
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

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
        abgerechnet: abg.length, offen: es.filter((e) => e.stand === 'OFFEN').length, ausgelassen: es.filter((e) => e.stand === 'AUSGELASSEN').length,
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
      ausgelassen: alle.filter((e) => e.stand === 'AUSGELASSEN').length,
      betrag: Math.round(spieler.reduce((x, s) => x + s.betrag, 0) * 100) / 100, bezahlt: Math.round(spieler.reduce((x, s) => x + s.bezahlt, 0) * 100) / 100,
    };
    return { spieltage, spieler, summe, mitglied };
  }, [d, mannschaft, nurOffen, nurGaeste]);

  if (!open) return null;
  const mannschaften = [...new Set((d?.spieltage ?? []).map((s) => s.mannschaft))].sort();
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
    const z1 = sicht.spieler.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.mitglied ? 'ja' : 'nein'}</td><td>${esc(p.mannschaften.join(', '))}</td><td class="c">${p.spieltage}</td><td class="c">${p.einzel}</td><td class="c">${p.doppel}</td><td class="c">${p.abgerechnet || '–'}</td><td class="c">${p.offen ? `<b>${p.offen}</b>` : '–'}</td><td class="c">${p.ausgelassen || '–'}</td><td class="r">${eur(p.betrag)}</td><td class="r">${eur(p.bezahlt)}</td><td>${esc(p.rg.join(', '))}${p.zahler.length ? ` (an ${esc(p.zahler.join(', '))})` : ''}</td></tr>`).join('');
    const z2 = sicht.spieltage.map((t) => {
      const st = spieltagStand(t);
      return `<tr class="grp"><td colspan="8">${dat(t.datum)} · ${esc(t.mannschaft)} · ${esc(t.heim)} – ${esc(t.gast)} · ${esc(st.text)}${st.summe ? ` ${eur(st.summe)}` : ''}</td></tr>`
        + t.einsaetze.map((e) => `<tr><td>${esc(e.name)}</td><td>${sicht.mitglied.get(e.key) ? 'ja' : 'nein'}</td><td>${einsatzText(e, true)}</td><td class="r">${e.betrag !== null ? eur(e.betrag) : ''}</td><td>${esc(e.rgnr ?? '')}</td><td>${esc(anText(e))}</td><td>${e.stand === 'OFFEN' ? '<b>offen</b>' : esc(standText(e))}${e.grund ? ` – ${esc(e.grund)}` : ''}${e.quelle === 'TEXT' ? ' *' : ''}</td><td>${dat(e.bezahlt)}</td></tr>`).join('');
    }).join('');
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(titel)}</title><style>
@page{size:A4 landscape;margin:12mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#000}
h1{font-size:15px;margin:0}.sub{margin:2px 0 8px;color:#333}h2{font-size:12px;margin:14px 0 4px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #bbb;padding:3px 5px;text-align:left;vertical-align:top}
th{border-bottom:2px solid #000}.r{text-align:right}.c{text-align:center}.grp td{background:#eee;font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sum td{font-weight:bold;border-top:2px solid #000;border-bottom:0}tr{page-break-inside:avoid}thead{display:table-header-group}.fuss{margin-top:8px;color:#444}
</style></head><body>
<h1>${esc(titel)}</h1><div class="sub">Stand ${dat(new Date().toLocaleDateString('sv-SE'))} · ${esc(filterText)} · alle eingesetzten Spieler, auch Nichtmitglieder</div>
<h2>1 · Alle Einsätze je Spieler</h2>
<table><thead><tr><th>Spieler</th><th>Mitglied</th><th>Mannschaft</th><th class="c">Spieltage</th><th class="c">Einzel</th><th class="c">Doppel</th><th class="c">abger.</th><th class="c">offen</th><th class="c">ausgel.</th><th class="r">Betrag</th><th class="r">bezahlt</th><th>Rechnungen</th></tr></thead>
<tbody>${z1}<tr class="sum"><td colspan="3">Gesamt · ${s.spieler} Spieler</td><td class="c">${s.spieltage}</td><td class="c">${s.einzel}</td><td class="c">${s.doppel}</td><td class="c">${s.abgerechnet}</td><td class="c">${s.offen}</td><td class="c">${s.ausgelassen}</td><td class="r">${eur(s.betrag)}</td><td class="r">${eur(s.bezahlt)}</td><td></td></tr></tbody></table>
<h2>2 · Je Spieltag</h2>
<table><thead><tr><th>Spieler</th><th>Mitglied</th><th>Einsätze</th><th class="r">Betrag</th><th>Rechnung</th><th>Rechnung an</th><th>Status</th><th>bezahlt am</th></tr></thead><tbody>${z2}</tbody></table>
<div class="fuss">E = Einzel, D = Doppel.${sicht.spieltage.some((t) => t.einsaetze.some((e) => e.quelle === 'TEXT')) ? ' * über den Positionstext zugeordnet (Abrechnung vor dieser Auswertung).' : ''} Portal ${esc(document.title.split('·').pop()?.trim() || '')}</div>
<script>window.onload=function(){window.print()}</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { setError('Das Druckfenster wurde vom Browser blockiert – bitte Pop-ups für das Portal erlauben.'); return; }
    w.document.write(html);
    w.document.close();
  }

  function excel() {
    if (!sicht) return;
    const z: (string | number | null)[][] = [[titel], [], ['Alle Einsätze je Spieler'],
      ['Spieler', 'Mitglied', 'Mannschaft', 'Spieltage', 'Einzel', 'Doppel', 'abgerechnet', 'offen', 'ausgelassen', 'Betrag', 'bezahlt', 'Rechnungen'],
      ...sicht.spieler.map((p) => [p.name, p.mitglied ? 'ja' : 'nein', p.mannschaften.join(', '), p.spieltage, p.einzel, p.doppel, p.abgerechnet, p.offen, p.ausgelassen,
        eur(p.betrag), eur(p.bezahlt), p.rg.join(', ') + (p.zahler.length ? ` (an ${p.zahler.join(', ')})` : '')]),
      [], ['Je Spieltag'],
      ['Datum', 'Mannschaft', 'Begegnung', 'Spieler', 'Mitglied', 'Einzel', 'Doppel', 'Betrag', 'Rechnung', 'Rechnung an', 'Status', 'Grund', 'bezahlt am'],
      ...sicht.spieltage.flatMap((t) => t.einsaetze.map((e) => [dat(t.datum), t.mannschaft, `${t.heim} – ${t.gast}`, e.name, sicht.mitglied.get(e.key) ? 'ja' : 'nein', e.einzel, e.doppel,
        e.betrag !== null ? eur(e.betrag) : '', e.rgnr ?? '', anText(e), standText(e), e.grund ?? '', dat(e.bezahlt)])),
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
        {d && !d.spieltage.length && <MessageStrip design="Information" hideCloseButton>Keine Spieltage der Winterhallenrunde mit Spielbericht (1.10. bis 30.4.) gefunden.</MessageStrip>}
        {sicht && s && d?.spieltage.length ? (<>
          <div className="portal-wk__kpis">
            {[[s.spieler, 'eingesetzte Spieler'], [s.einsaetze, 'Einsätze (Einzel und Doppel)'], [s.abgerechnet, 'abgerechnet'], [s.offen, 'offen'],
              [s.ausgelassen, 'ausgelassen'], [eur(s.betrag), 'abgerechnet'], [eur(s.bezahlt), 'davon bezahlt']].map(([w, t]) => (
              <div key={String(t)} className="portal-wk__kpi"><b>{w}</b><span>{t}</span></div>
            ))}
          </div>

          <h3 className="portal-wk__titel">1 · Alle Einsätze je Spieler</h3>
          <div className="portal-wk__scroll">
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
                    <td className="c">{p.ausgelassen ? <span className="portal-wk__st portal-wk__st--au">{p.ausgelassen}</span> : '–'}</td>
                    <td className="r">{eur(p.betrag)}</td><td className="r">{eur(p.bezahlt)}</td>
                    <td className="portal-wk__rg">{p.rechnungen.map((e, i) => <span key={e.rgnr}>{i > 0 && ', '}<a className="portal-wk__link" onClick={() => rechnung(e)}>{e.rgnr}</a></span>)}
                      {p.zahler.length > 0 && ` (an ${p.zahler.join(', ')})`}</td>
                  </tr>
                ))}
                <tr className="portal-wk__summe"><td colSpan={2}>Gesamt · {s.spieler} Spieler</td><td className="c">{s.spieltage}</td><td className="c">{s.einzel}</td><td className="c">{s.doppel}</td>
                  <td className="c">{s.abgerechnet}</td><td className="c">{s.offen}</td><td className="c">{s.ausgelassen}</td><td className="r">{eur(s.betrag)}</td><td className="r">{eur(s.bezahlt)}</td><td /></tr>
              </tbody>
            </table>
          </div>

          <h3 className="portal-wk__titel">2 · Je Spieltag mit Status</h3>
          <div className="portal-wk__scroll">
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
                        {' · '}<a className="portal-wk__link" onClick={() => { onClose(); navigate(`/tco/spielberichte/${t.id}`); }}>Spielbericht</a>
                        {!t.verrechnet && onAbrechnen && <>{' · '}<a className="portal-wk__link" onClick={onAbrechnen}>jetzt abrechnen</a></>}
                      </td>
                    </tr>,
                    ...t.einsaetze.map((e) => (
                      <tr key={`${t.id}|${e.key}`}>
                        <td>{e.name}{!sicht.mitglied.get(e.key) && <span className="portal-wk__gast">kein Mitglied</span>}</td>
                        <td>{einsatzText(e)}</td>
                        <td className="r">{e.betrag !== null ? eur(e.betrag) : ''}</td>
                        <td>{e.rgnr && <a className="portal-wk__link" onClick={() => rechnung(e)}>{e.rgnr}</a>}</td>
                        <td>{anText(e)}</td>
                        <td><span className={`portal-wk__st portal-wk__st--${standKlasse(e)}`}>{standText(e)}</span>
                          {e.grund && <span className="portal-muted"> {e.grund}</span>}
                          {e.quelle === 'TEXT' && <span className="portal-muted portal-small" title="Abrechnung vor dieser Auswertung: über den Positionstext des Spielberichts zugeordnet"> (über Text zugeordnet)</span>}</td>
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
