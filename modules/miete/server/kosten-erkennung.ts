import { zahlOder0 } from '../../../server/src/zahlen.js';
import { plusTage, tage } from './logik.js';

/**
 * Rechnung oder Bescheid für die laufenden Kosten auslesen (25.12.2026): reine Mustererkennung im lokal gelesenen Text, ohne KI.
 * Gelernt wird aus dem Bestand: frühere Belege desselben Lieferanten, wiederkehrende Kosten und Versorgungsverträge. Was nicht
 * eindeutig ist, steht als Hinweis dabei; nur ein Beleg ohne Hinweis lässt sich mit einem Klick buchen.
 */
export interface Bestand {
  haeuser: { id: number; nutzung: string; strasse: string | null }[];
  kostenarten: { id: number; objekt_id: number; bezeichnung: string }[];
  dauer: { id: number; objekt_id: number; kostenart_id: number; einheit_id: number | null; bezeichnung: string; anbieter: string | null; vertragsnummer: string | null; beginn: string; ende: string | null }[];
  versorgung: { objekt_id: number; kostenart_id: number | null; anbieter: string; nummern: (string | null)[] }[];
  /** frühere Belege, neueste zuerst */
  belege: { objekt_id: number; kostenart_id: number; einheit_id: number | null; lieferant: string }[];
}
export interface ERechnungKurz { lieferant: string; nummer: string; datum: string | null; brutto: number | null; gutschrift: boolean }
export interface KostenErkannt {
  objekt_id: number; haus_sicher: boolean;
  kostenart_id: number | null; dauerkosten_id: number | null; einheit_id: number | null;
  lieferant: string | null; belegnr: string | null; datum: string | null; von: string | null; bis: string | null; betrag: number | null;
  /** was vor dem Buchen zu prüfen ist; leer = alles eindeutig */
  hinweise: string[];
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const nurZeichen = (s: string | null | undefined) => norm(s).replace(/[^a-z0-9]/g, '');
const worte = (s: string) => ` ${norm(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** Name als ganze Wörter im Text, ohne Rechtsform („Muster GmbH“ findet „Muster“) */
export function nameImText(text: string, name: string | null): boolean {
  const n = worte(name ?? '').replace(/ (gmbh|ag|kg|co|ohg|ug|se|mbh|e v|ev|kdoer|aoer|vvag) (?=.*$)/g, ' ').replace(/ (gmbh|ag|kg|co|ohg|ug|se|mbh) /g, ' ').trim();
  return n.length >= 3 && worte(text).includes(` ${n} `);
}
const nummerImText = (text: string, nr: string | null | undefined) => nurZeichen(nr).length >= 5 && nurZeichen(text).includes(nurZeichen(nr));
/** „Musterstraße 1“ = „Musterstr. 1“; Hausnummer 1 ist nicht 12 und nicht 1a */
const strasseNorm = (s: string) => worte(norm(s).replace(/str(?:asse|\.)?(?=[\s\d,]|$)/g, 'str ')).replace(/ str /g, 'str ');
export const strasseImText = (text: string, strasse: string | null) => {
  const s = strasseNorm(strasse ?? '');
  return s.length >= 7 && /\d/.test(s) && strasseNorm(text).includes(s);
};

const MONATE = ['januar', 'februar', 'maerz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const TAG = String.raw`\d{1,2}\.\s?(?:\d{1,2}\.\s?|(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+)(?:20)?\d{2}(?!\d)`;
/** 1.2.26, 01.02.2026, 1. Februar 2026 → JJJJ-MM-TT; ungültige Tage → null */
export function tagLesen(s: string): string | null {
  const m = /^(\d{1,2})\.\s?(?:(\d{1,2})\.\s?|([A-Za-zä]+)\s+)((?:20)?\d{2})$/.exec(s.trim());
  if (!m) return null;
  const monat = m[2] ? Number(m[2]) : MONATE.indexOf(norm(m[3])) + 1;
  const jahr = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
  const iso = `${jahr}-${String(monat).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

function zeitraum(text: string): { von: string; bis: string } | null {
  const spanne = new RegExp(String.raw`(${TAG})\s*(?:bis(?:\s+(?:zum|einschließlich))?|-|–|—)\s*(${TAG})`, 'gi');
  const treffer = [...text.matchAll(spanne)].flatMap((m) => {
    const von = tagLesen(m[1]); let bis = tagLesen(m[2]);
    if (!von || !bis || bis <= von) return [];
    // Versicherungsjahr „01.02.2026 – 01.02.2027“ (mittags bis mittags): der letzte Tag gehört schon zum nächsten Jahr
    if (von.slice(5) === bis.slice(5)) bis = plusTage(bis, -1);
    if (tage(von, bis) > 400) return [];
    const davor = text.slice(Math.max(0, m.index - 80), m.index);
    return [{ von, bis, gewicht: /zeitraum|periode|abrechnung|leistung|versicherungs|beitrag/i.test(davor) ? 1 : 0 }];
  });
  if (treffer.length) { const b = treffer.sort((a, c) => c.gewicht - a.gewicht || tage(c.von, c.bis) - tage(a.von, a.bis))[0]; return { von: b.von, bis: b.bis }; }
  const j = /(?:Kalenderjahr|Veranlagungsjahr|Abrechnungsjahr|Haushaltsjahr|Beitragsjahr|Erhebungszeitraum|für das Jahr)\s*:?\s*(20\d{2})(?!\d)/i.exec(text)
    ?? /(?:Grundsteuer|Abfall|Müll|Gebühren|Abgaben|Straßenreinigung|Jahresbeitrag|Jahresrechnung)[^\n]{0,60}?(?<![\d.])(20\d{2})(?![\d.]\d)/i.exec(text);
  return j ? { von: `${j[1]}-01-01`, bis: `${j[1]}-12-31` } : null;
}

const BETRAG = /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+,\d{2}|\d{1,7},\d{2})(?!\s*%|[\d,])/g;
/** Bezeichnungen eines Gesamtbetrags, die beste zuerst. Der Zahlbetrag kommt zuletzt: Er ist nach Abschlägen nur der Rest. */
const ZAHLBETRAG = /zu\s+zahlen|Zahlbetrag|zahlbar|Gesamt\b|Summe\b/i;
const SUMMEN = [
  /Gesamtbetrag|Rechnungsbetrag|Rechnungssumme|Gesamtsumme|Endbetrag|Bruttobetrag|Gesamtkosten|Summe\s+brutto|Betrag\s+brutto/i,
  /Jahresbeitrag|Gesamtbeitrag|Jahresbetrag|Jahresgebühr|Jahresprämie|Jahressteuer|festgesetzt/i,
  ZAHLBETRAG,
];
/** Zeilen, deren Betrag nicht die Kosten dieses Belegs sind: Netto, Abschläge, Lohnanteil nach § 35a, künftige Beträge */
const KEINE_SUMME = /Zwischensumme|Abschlag|Abschläge|monatlich|Lohn|Arbeitskosten|§\s*35\s*a|\b(?:neue[rns]?|künftige[rns]?)\b|\bab\s+(?:dem\s+)?\d/i;
function betragLesen(text: string): { betrag: number; eindeutig: boolean } | null {
  const zeilen = text.split('\n');
  const lesen = (muster: RegExp) => {
    const werte: number[] = [];
    let klar = true;
    zeilen.forEach((z, i) => {
      const m = muster.exec(z);
      if (!m || (/netto/i.test(z) && !/brutto/i.test(z)) || KEINE_SUMME.test(z)) return;
      // Beträge hinter der Bezeichnung, sonst ein einzelner in der nächsten Zeile
      const hier = [...z.slice(m.index).matchAll(BETRAG)], naechste = [...(zeilen[i + 1] ?? '').matchAll(BETRAG)];
      const roh = (hier.length ? hier : naechste.length === 1 ? naechste : []).map((x) => x[1]);
      if (!roh.length) return;
      const w = roh.map((x) => zahlOder0(x.replace(/ /g, '')));
      const max = Math.max(...w);
      // „1.190,00 EUR (inkl. 19 % MwSt. 190,00)“ ist klar; „19 190,00“ oder zwei Beträge ohne Erklärung nicht
      if (roh.some((x) => x.includes(' ')) || (new Set(w).size > 1 && !(w[0] === max && /inkl|enth[aä]lt|darin/i.test(z)))) klar = false;
      if (max > 0) werte.push(max);
    });
    return { werte: [...new Set(werte)], klar };
  };
  for (const muster of SUMMEN) {
    const { werte, klar } = lesen(muster);
    if (!werte.length) continue;
    const betrag = Math.max(...werte);
    // nennt der Beleg daneben einen anderen Zahlbetrag, ist etwas verrechnet
    return { betrag, eindeutig: klar && werte.length === 1 && lesen(ZAHLBETRAG).werte.every((w) => w === betrag) };
  }
  return null;
}

/** Belegdatum: die eindeutigste Bezeichnung zuerst; Fälligkeit, Lieferung und alte Vertragsdaten zählen nicht */
function datumLesen(text: string, heute: string): string | null {
  const passt = (t: string | null): t is string => !!t && t <= heute && t > plusTage(heute, -800);
  for (const wort of ['(?:Rechnungsdatum|Belegdatum|Bescheiddatum|Ausstellungsdatum|Rechnung\\s+vom|[Bb]escheid\\s+vom)', '(?<![A-Za-zäöüß])Datum', '(?:\\bvom|,\\s*den)']) {
    const l = [...text.matchAll(new RegExp(String.raw`${wort}\s*:?\s*(${TAG})`, 'g'))].map((m) => tagLesen(m[1]));
    if (l.length) { const t = l.find(passt); if (t) return t; }
  }
  return [...text.matchAll(new RegExp(TAG, 'g'))].map((x) => tagLesen(x[0])).find(passt) ?? null;
}

/** Stichworte je Kostenart; gesucht wird die Kostenart des Hauses, deren Name eines der Zielwörter enthält */
const STICHWORTE: [RegExp, string[]][] = [
  [/grundsteuer/i, ['grundsteuer']],
  [/abfall|müllabfuhr|müllgebühr|restmüll|biotonne/i, ['muell', 'abfall']],
  [/wohngebäude|gebäudeversicherung/i, ['gebaeudeversicherung', 'versicherung']],
  [/haftpflicht/i, ['haftpflicht', 'versicherung']],
  [/schornsteinfeger|kaminkehrer|kehr- und überprüfung|feuerstättenschau/i, ['schornstein', 'kamin']],
  [/abwasser|trinkwasser|wassergebühr|niederschlagswasser|kanalgebühr/i, ['wasser']],
  [/straßenreinigung|winterdienst/i, ['strassenreinigung', 'winterdienst']],
  [/internet|telefon|glasfaser|\bDSL\b/i, ['internet', 'telefon']],
  [/heizungswartung|wartung\s+(?:der|ihrer)\s+heizung/i, ['wartung']],
  [/gartenpflege|heckenschnitt|rasenpflege/i, ['garten']],
];

const FIRMA = /^(.{2,60}?\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|AG|KG|OHG|e\.\s?K\.|SE)|(?:Stadtwerke|Stadt|Gemeinde|Verbandsgemeinde|Landkreis|Zweckverband)\s+[A-ZÄÖÜ][\wäöüß-]+(?:\s[A-ZÄÖÜ][\wäöüß-]+)?)(?=\s{2,}|\s*[·•|,]|\s*$)/;

export function kostenErkennen(roh: string, e: ERechnungKurz | null, b: Bestand, vorgabe: { haus: number; gewaehlt: boolean }, heute: string): KostenErkannt {
  const text = roh.replace(/\r/g, '').replace(/\u00a0/g, ' ');
  const hinweise: string[] = [];
  const kennt = (name: string | null) => !!name && (nameImText(text, name) || (!!e && nameImText(e.lieferant, name)));

  // Haus: Vertragsnummer, dann die Anschrift, dann ein Lieferant, den es nur in einem Haus gibt. Die Anschrift des Empfängers steht auf
  // jedem Brief – die eines selbst bewohnten Hauses zählt deshalb nur als „Objekt …“ oder wenn sie mehrmals vorkommt.
  const genannt = b.haeuser.filter((h) => {
    const l = text.split('\n').filter((z) => strasseImText(z, h.strasse));
    return h.nutzung === 'vermietet' ? l.length > 0 : l.length > 1 || l.some((z) => /Objekt|Liegenschaft|Lage\b|Grundstück|Verbrauchsstelle|Versicherungsort|Leistungsort|Einsatzort|Abnahmestelle/i.test(z));
  });
  const einzig = (ids: number[]) => { const s = [...new Set(ids)]; return s.length === 1 ? s[0] : null; };
  const nachNummer = einzig([...b.dauer.filter((d) => nummerImText(text, d.vertragsnummer)), ...b.versorgung.filter((v) => v.nummern.some((n) => nummerImText(text, n)))].map((x) => x.objekt_id));
  const nachName = einzig([...b.dauer.filter((d) => kennt(d.anbieter)), ...b.versorgung.filter((v) => kennt(v.anbieter)), ...b.belege.filter((x) => kennt(x.lieferant))].map((x) => x.objekt_id));
  const nachStrasse = einzig(genannt.map((h) => h.id));
  const gefunden = b.haeuser.length === 1 ? b.haeuser[0].id : nachNummer ?? nachStrasse ?? nachName;
  const objekt_id = vorgabe.gewaehlt ? vorgabe.haus : gefunden ?? vorgabe.haus;
  const eigenes = b.haeuser.some((h) => h.nutzung === 'eigen' && strasseImText(text, h.strasse));
  // Anschrift und Lieferant widersprechen sich, oder nur der Lieferant spricht für ein Haus und der Brief nennt ein anderes: nachfragen
  const haus_sicher = vorgabe.gewaehlt || b.haeuser.length === 1 || nachNummer !== null || (nachStrasse !== null && (!nachName || nachStrasse === nachName)) || (!nachStrasse && nachName !== null && !eigenes);
  if (genannt.length > 1) hinweise.push('Der Beleg nennt mehrere Häuser: Betrag aufteilen');
  if (!haus_sicher) hinweise.push('Haus prüfen');

  const dauer = b.dauer.filter((d) => d.objekt_id === objekt_id), versorgung = b.versorgung.filter((v) => v.objekt_id === objekt_id);
  const belege = b.belege.filter((x) => x.objekt_id === objekt_id), arten = b.kostenarten.filter((k) => k.objekt_id === objekt_id);

  // Kostenart: Vertrag (Nummer, dann Name), Versorgungsvertrag, früherer Beleg des Lieferanten, Stichwort
  const stichArt = STICHWORTE.filter(([m]) => m.test(text)).flatMap(([, ziele]) => { const a = ziele.map((z) => arten.find((k) => norm(k.bezeichnung).includes(z))).find(Boolean); return a ? [a.id] : []; });
  const dNummer = dauer.filter((d) => nummerImText(text, d.vertragsnummer));
  const dName = dauer.filter((d) => kennt(d.anbieter));
  const dTreffer = dNummer.length ? dNummer : dName.length > 1 ? dName.filter((d) => stichArt.includes(d.kostenart_id)) : dName;
  const v = versorgung.find((x) => x.kostenart_id && (x.nummern.some((n) => nummerImText(text, n)) || kennt(x.anbieter)));
  const frueher = belege.filter((x) => kennt(x.lieferant));
  const fruehereArten = [...new Set(frueher.map((x) => x.kostenart_id))];
  let kostenart_id = dTreffer.length === 1 ? dTreffer[0].kostenart_id : !dTreffer.length && v ? v.kostenart_id
    : fruehereArten.length === 1 ? fruehereArten[0] : fruehereArten.find((k) => stichArt.includes(k)) ?? stichArt[0] ?? null;
  if (kostenart_id && !arten.some((k) => k.id === kostenart_id)) kostenart_id = null;
  if (!kostenart_id) hinweise.push('Kostenart wählen');
  else if (new Set(stichArt).size > 1) hinweise.push('Mehrere Kostenarten im Beleg: Betrag aufteilen');
  else if (stichArt.length && !stichArt.includes(kostenart_id)) hinweise.push('Kostenart prüfen');

  const datum = e?.datum ?? datumLesen(text, heute);
  if (!datum) hinweise.push('Belegdatum ergänzen');

  const z = zeitraum(text);
  const dZeit = (d: Bestand['dauer'][number]) => { const t = z?.von ?? datum; return !t || (d.beginn <= (z?.bis ?? t) && (!d.ende || d.ende >= t)); };
  const dKandidaten = (dTreffer.length ? dTreffer : dauer).filter((d) => d.kostenart_id === kostenart_id && dZeit(d));
  const dk = dKandidaten.length === 1 ? dKandidaten[0] : null;
  if (dKandidaten.length > 1) hinweise.push('Zu welchem Vertrag gehört der Beleg?');
  if (dk && !z) hinweise.push('Leistungszeitraum ergänzen');
  if (v && kostenart_id === v.kostenart_id && !dk) hinweise.push(`Diese Kosten berechnet das Portal schon aus dem Versorgungsvertrag ${v.anbieter}`);

  const summe = e?.brutto != null ? { betrag: Math.abs(e.brutto), eindeutig: true } : betragLesen(text);
  if (!summe) hinweise.push('Betrag eintragen');
  else if (!summe.eindeutig) hinweise.push('Betrag prüfen');
  if (e?.gutschrift || /Gutschrift|Guthaben|Erstattung(?:sbetrag)?\s*:?\s*\d/i.test(text)) hinweise.push('Enthält eine Gutschrift: Betrag prüfen');
  else if (/Nachzahlung|abz(?:ü|ue)?gl|Vorauszahlung|Abschl[aä]g|(?:gezahlt|geleistet)(?:e[rn]?)?\b|Restbetrag|Verrechnung|(?<![\d.,])[-–]\s?\d[\d.]*,\d{2}(?!\d)/i.test(text)) hinweise.push('Enthält Abschläge oder eine Nachzahlung: Gesamtbetrag prüfen');
  else if (/\bNachtrag\b|Vertragsänderung|Beitragsanpassung/i.test(text)) hinweise.push('Vertragsänderung: Betrag prüfen');
  else if (/Zahlungserinnerung|Mahnung|Angebot\s*(?:Nr|nummer|vom)|Kostenvoranschlag|Auftragsbestätigung/i.test(text)) hinweise.push('Ist das wirklich eine Rechnung?');

  const bekannt = [dk?.anbieter, ...dTreffer.map((d) => d.anbieter), v?.anbieter, frueher[0]?.lieferant].find((n) => n && kennt(n)) ?? null;
  const lieferant = bekannt ?? e?.lieferant ?? text.split('\n').slice(0, 40).map((l) => FIRMA.exec(l.trim())?.[1]).find(Boolean) ?? null;
  if (!lieferant) hinweise.push('Lieferant ergänzen');
  const nr = /(?:Rechnungs(?:nummer|-?Nr\.?)|Rechnung\s+Nr\.?|Beleg(?:nummer|-?Nr\.?)|Bescheid(?:nummer|-?Nr\.?)|Kassenzeichen)\s*:?\s*([A-Z0-9][A-Z0-9./-]*\d[A-Z0-9./-]*)/i.exec(text)?.[1];
  return {
    objekt_id, haus_sicher, kostenart_id, dauerkosten_id: dk?.id ?? null, einheit_id: dk ? dk.einheit_id : frueher.find((x) => x.kostenart_id === kostenart_id)?.einheit_id ?? null,
    lieferant: lieferant?.trim() ?? null, belegnr: (e?.nummer || nr)?.slice(0, 100) ?? null, datum, von: z?.von ?? null, bis: z?.bis ?? null, betrag: summe?.betrag ?? null, hinweise,
  };
}
