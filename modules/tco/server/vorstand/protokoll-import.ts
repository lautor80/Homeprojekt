/** Import alter Protokolle (Markdown, auch im ZIP mit Anlagen) als Vorstandssitzungen */
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { dat } from '../format.js';
import type { Db } from '../verein.js';
import { mdZaehlen, type MdProtokoll } from './markdown.js';
import { ART_TEXT, personZuordnen, reiheVon, sitzungNr, type Teilnahme } from './regeln.js';
import { cfgLesen, eventFuerSitzung, naechsteBeschlussNr, naechsteLfd, nummernOrdnen, vorstandLesen } from './logik.js';

export interface ImportDatei { name: string; inhalt: Buffer }
export interface ImportZeile {
  datei: string; datum: string | null; titel: string; tops: number; beschluesse: number; aufgaben: number;
  anlagen_gefunden: number; anlagen_fehlen: string[]; teilnehmer: number; zugeordnet: number; unklar: string[];
  veranstaltung: { id: number; titel: string } | null; status: 'BEREIT' | 'PRUEFEN' | 'DUPLIKAT' | 'FEHLER'; hinweise: string[];
  /** nach dem Übernehmen */
  sitzung_id?: number;
}

const istMd = (n: string) => /\.(md|markdown|txt)$/i.test(n);
const basisname = (n: string) => n.split(/[\\/]/).pop() ?? n;

/**
 * Markdown-Protokolle prüfen bzw. übernehmen. Übernommen werden nur Dateien mit Datum und ohne Duplikat (gleiches Datum
 * wie eine vorhandene Sitzung oder eine andere Datei dieses Imports). Anlagen werden in den übrigen Dateien (auch aus dem
 * ZIP) am Dateinamen gesucht; die Markdown-Datei selbst wird immer als Anlage abgelegt.
 */
export async function importAusfuehren(tx: Db, dateien: ImportDatei[], o: { schreiben: boolean; veranstaltung: boolean; freigeben: boolean }, wer: string, lesen: (inhalt: string, name: string) => MdProtokoll) {
  const md = dateien.filter((d) => istMd(d.name)).sort((a, b) => a.name.localeCompare(b.name));
  const andere = new Map(dateien.filter((d) => !istMd(d.name)).map((d) => [basisname(d.name).toLowerCase(), d]));
  if (!md.length) throw new BusinessError('Keine Markdown-Datei (.md) gefunden.');
  const cfg = await cfgLesen(tx);
  const vs = await vorstandLesen(tx, cfg.gruppe_id);
  const gelesen = md.map((d) => ({ d, p: lesen(d.inhalt.toString('utf8'), basisname(d.name)) }))
    .sort((a, b) => (a.p.datum ?? '9999').localeCompare(b.p.datum ?? '9999') || a.d.name.localeCompare(b.d.name));
  const zeilen: ImportZeile[] = [];
  const gesehen = new Set<string>();
  for (const { d, p } of gelesen) {
    const z = mdZaehlen(p);
    const namen = [...p.anwesend, ...p.entschuldigt];
    const zu = namen.map((n) => personZuordnen(n, vs));
    const unklar = namen.filter((_, i) => !zu[i]);
    const hinweise = [...p.hinweise];
    let status: ImportZeile['status'] = 'BEREIT';
    let veranstaltung: ImportZeile['veranstaltung'] = null;
    if (!p.datum) status = 'FEHLER';
    else {
      const [dup] = await tx`select s.id, s.jahr, s.lfd, s.reihe from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
                              where s.art = ${p.art} and coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) = ${p.datum}::date limit 1`;
      if (dup) { status = 'DUPLIKAT'; hinweise.push(`Sitzung ${sitzungNr(Number(dup.jahr), Number(dup.lfd), dup.reihe as string)} am selben Tag ist schon vorhanden`); }
      else if (gesehen.has(`${p.datum}|${p.art}`)) { status = 'DUPLIKAT'; hinweise.push('Eine andere Datei dieses Imports hat dasselbe Datum'); }
      const [ev] = await tx`select e.id, e.titel from tco.kal_events e
                             where (e.beginn at time zone 'Europe/Berlin')::date = ${p.datum ?? null}::date
                               and (e.kategorie = 'SITZUNG' or e.titel ilike '%vorstand%')
                               and not exists (select 1 from tco.vs_sitzungen s where s.event_id = e.id)
                             order by (e.kategorie = 'SITZUNG') desc, e.id limit 1`;
      if (ev) veranstaltung = { id: Number(ev.id), titel: ev.titel as string };
    }
    const fehlen = z.anlagen.filter((n) => !andere.has(n.toLowerCase()));
    if (status === 'BEREIT' && (fehlen.length || unklar.length)) status = 'PRUEFEN';
    if (fehlen.length) hinweise.push(`${fehlen.length} Anlage${fehlen.length === 1 ? '' : 'n'} nicht gefunden`);
    if (unklar.length) hinweise.push(`${unklar.length} Name${unklar.length === 1 ? '' : 'n'} keinem Vorstandsmitglied zugeordnet – als Gast übernommen`);
    const titel = p.titel ?? `${ART_TEXT[p.art]}${p.datum ? ` ${dat(p.datum)}` : ''}`;
    const zeile: ImportZeile = {
      datei: d.name, datum: p.datum, titel, tops: z.tops, beschluesse: z.beschluesse, aufgaben: z.aufgaben,
      anlagen_gefunden: z.anlagen.length - fehlen.length, anlagen_fehlen: fehlen, teilnehmer: namen.length + p.gaeste.length,
      zugeordnet: zu.filter(Boolean).length, unklar, veranstaltung, status, hinweise,
    };
    zeilen.push(zeile);
    if (p.datum) gesehen.add(`${p.datum}|${p.art}`);
    if (!o.schreiben || status === 'FEHLER' || status === 'DUPLIKAT') continue;

    // ---- übernehmen
    const datum = p.datum!;
    const jahr = Number(datum.slice(0, 4));
    const lfd = await naechsteLfd(tx, jahr, reiheVon(p.art));
    const eventId = veranstaltung?.id ?? (o.veranstaltung ? await eventFuerSitzung(tx, { titel, datum, beginn: p.beginn, ende: p.ende, ort: p.ort, art: p.art }, wer, true) : null);
    const [s] = await tx`
      insert into tco.vs_sitzungen (jahr, lfd, titel, art, datum, beginn, ende, ort, event_id, status, leitung, protokoll_von, bemerkung, importiert,
                                    freigegeben_am, freigegeben_von, erstellt_von, geaendert_von)
      values (${jahr}, ${lfd}, ${titel}, ${p.art}, ${datum}, ${p.beginn}, ${p.ende}, ${p.ort}, ${eventId}, ${o.freigeben ? 'FREIGEGEBEN' : 'ENTWURF'},
              ${p.leitung}, ${p.protokoll}, ${p.bemerkung || null}, true, ${o.freigeben ? new Date() : null}, ${o.freigeben ? wer : null}, ${wer}, ${wer})
      returning id`;
    const sid = Number(s.id);
    zeile.sitzung_id = sid;
    const zugeordnet = new Set<string>();
    const teilnehmer = [
      ...p.anwesend.map((n) => ({ n, status: 'ANWESEND' as Teilnahme })), ...p.entschuldigt.map((n) => ({ n, status: 'ENTSCHULDIGT' as Teilnahme })),
    ];
    for (const t of teilnehmer) {
      const m = personZuordnen(t.n, vs);
      if (m && !zugeordnet.has(m.adrnr)) {
        zugeordnet.add(m.adrnr);
        const v = vs.find((x) => x.adrnr === m.adrnr)!;
        await tx`insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, rolle, art, status) values (${sid}, ${v.adrnr}, ${v.name}, ${v.rolle}, 'VORSTAND', ${t.status})`;
      } else if (!m) {
        await tx`insert into tco.vs_teilnehmer (sitzung_id, name, art, status) values (${sid}, ${t.n.replace(/\s*\(.*?\)\s*/g, ' ').trim()}, 'GAST', ${t.status})`;
      }
    }
    for (const g of p.gaeste) await tx`insert into tco.vs_teilnehmer (sitzung_id, name, art, status) values (${sid}, ${g}, 'GAST', 'ANWESEND')`;
    const anlage = async (name: string, topId: number | null) => {
      const f = andere.get(name.toLowerCase());
      if (!f) return;
      await tx`insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, inhalt, erstellt_von)
               values (${sid}, ${topId}, ${basisname(f.name)}, ${dateityp(f.name, null, f.inhalt)}, ${f.inhalt.length}, ${f.inhalt}, ${wer})`;
    };
    for (const a of p.anlagen) await anlage(a, null);
    let pos = 0;
    for (const t of p.tops) {
      const [tr] = await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich, text, status)
                            values (${sid}, ${pos++}, ${t.titel}, ${t.verantwortlich}, ${t.text || null}, 'ERLEDIGT') returning id`;
      const topId = Number(tr.id);
      let ep = 0;
      for (const e of t.eintraege) {
        const nr = e.art === 'BESCHLUSS' ? await naechsteBeschlussNr(tx, jahr) : null;
        const erl = e.art === 'AUFGABE' && e.erledigt;
        await tx`insert into tco.vs_eintraege (top_id, pos, art, text, nr_jahr, nr_lfd, ja, nein, enthaltung, ergebnis, verantwortlich, faellig, erledigt_am, erledigt_von, erstellt_von)
                 values (${topId}, ${ep++}, ${e.art}, ${e.text}, ${nr ? jahr : null}, ${nr}, ${e.ja ?? null}, ${e.nein ?? null}, ${e.enthaltung ?? null},
                         ${e.ergebnis ?? null}, ${e.verantwortlich ?? null}, ${e.faellig ?? null}, ${erl ? new Date() : null}, ${erl ? 'Import' : null}, ${`${wer} (Import)`})`;
      }
      for (const a of t.anlagen) await anlage(a, topId);
    }
    await tx`insert into tco.vs_anlagen (sitzung_id, dateiname, mime, groesse, inhalt, erstellt_von)
             values (${sid}, ${basisname(d.name)}, 'text/markdown', ${d.inhalt.length}, ${d.inhalt}, ${wer})`;
  }
  // Nummern nach dem Datum ordnen (importierte Altprotokolle liegen meist vor bestehenden Sitzungen)
  if (o.schreiben && zeilen.some((z) => z.sitzung_id)) await nummernOrdnen(tx);
  return zeilen;
}
