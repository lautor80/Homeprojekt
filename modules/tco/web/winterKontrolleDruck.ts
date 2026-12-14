import { eur } from './util';

/**
 * Druckansicht der Kontrolle Winterhallenrunde (A4 quer): eigenständige HTML-Seite für ein Druckfenster – erst je Spieler,
 * dann je Spieltag. Die Zeilen (z1, z2) baut WinterKontrolle.tsx aus derselben gefilterten Sicht wie die Anzeige.
 */
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface DruckSumme { spieler: number; spieltage: number; einzel: number; doppel: number; abgerechnet: number; offen: number; ausgelassen: number; unklar: number; betrag: number; bezahlt: number }

export function druckSeite(d: { titel: string; stand: string; filterText: string; z1: string; z2: string; summe: DruckSumme; textHinweis: boolean; kontoHinweis: boolean; rechnungHinweis?: boolean; ohneBericht: string[] }): string {
  const s = d.summe;
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(d.titel)}</title><style>
@page{size:A4 landscape;margin:12mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#000}
h1{font-size:15px;margin:0}.sub{margin:2px 0 8px;color:#333}h2{font-size:12px;margin:14px 0 4px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #bbb;padding:3px 5px;text-align:left;vertical-align:top}
th{border-bottom:2px solid #000}.r{text-align:right}.c{text-align:center}.grp td{background:#eee;font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sum td{font-weight:bold;border-top:2px solid #000;border-bottom:0}tr{page-break-inside:avoid}thead{display:table-header-group}.fuss{margin-top:8px;color:#444}
</style></head><body>
<h1>${esc(d.titel)}</h1><div class="sub">Stand ${esc(d.stand)} · ${esc(d.filterText)} · alle eingesetzten Spieler, auch Nichtmitglieder</div>
<h2>1 · Alle Einsätze je Spieler</h2>
<table><thead><tr><th>Spieler</th><th>Mitglied</th><th>Mannschaft</th><th class="c">Spieltage</th><th class="c">Einzel</th><th class="c">Doppel</th><th class="c">abger.</th><th class="c">offen</th><th class="c">ausgel.</th><th class="r">Betrag</th><th class="r">bezahlt</th><th>Rechnungen</th></tr></thead>
<tbody>${d.z1}<tr class="sum"><td colspan="3">Gesamt · ${s.spieler} Spieler</td><td class="c">${s.spieltage}</td><td class="c">${s.einzel}</td><td class="c">${s.doppel}</td><td class="c">${s.abgerechnet}</td><td class="c">${s.offen}</td><td class="c">${s.ausgelassen}${s.unklar ? ` + ${s.unklar} ?` : ''}</td><td class="r">${eur(s.betrag)}</td><td class="r">${eur(s.bezahlt)}</td><td></td></tr></tbody></table>
<h2>2 · Je Spieltag</h2>
<table><thead><tr><th>Spieler</th><th>Mitglied</th><th>Einsätze</th><th class="r">Betrag</th><th>Rechnung</th><th>Rechnung an</th><th>Status</th><th>bezahlt am</th></tr></thead><tbody>${d.z2}</tbody></table>
${d.ohneBericht.length ? `<h2>3 · Gespielte Spieltage ohne Spielbericht (Einsätze nicht bekannt)</h2><div>${d.ohneBericht.map(esc).join('<br>')}</div>` : ''}
<div class="fuss">E = Einzel, D = Doppel.${s.unklar ? ' „?“ = keine Rechnung gefunden (Spieltag abgerechnet, für den Spieler keine Rechnung, auch nicht auf Konto 8009).' : ''}${d.kontoHinweis ? ' ** über Konto 8009 und den Namen zugeordnet.' : ''}${d.textHinweis ? ' * über den Positionstext zugeordnet (Abrechnung vor dieser Auswertung).' : ''}${d.rechnungHinweis ? ' *** Spieltag ohne Spielbericht, aus den Rechnungspositionen „Winterhallenrunde <Datum>“ (Einzel/Doppel nicht bekannt).' : ''} Portal ${esc(document.title.split('·').pop()?.trim() || '')}</div>
<script>window.onload=function(){window.print()}</script></body></html>`;
}
