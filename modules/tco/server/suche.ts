/**
 * Suche auf der Startseite (#646): Fachobjekte des TC Oberthal – jede Quelle nur mit dem Leserecht ihrer App.
 * Gesucht wird „enthält“ (Groß-/Kleinschreibung egal) in Namen, Nummern und Titeln, nicht in Volltexten oder Paperless.
 */
import type { FastifyRequest } from 'fastify';
import { can } from '../../../server/src/auth.js';
import { enthaelt, TREFFER_JE_QUELLE as N, type Treffer } from '../../../server/src/lib/suche.js';
import type { Db } from './verein.js';
import { dat } from './format.js';
import { P_IH } from './instandhaltung/logik.js';
import { P_INV } from './inventar/logik.js';
import { P_SPO, SPO_SEITE } from './sponsoren/logik.js';
import { beschluesseLesen, P_VS, sitzungenLesen } from './vorstand/logik.js';

export const P_MITGLIEDER = 'tco.mitglieder:display';

export async function suche(db: Db, req: FastifyRequest, begriff: string): Promise<Treffer[]> {
  const q = enthaelt(begriff);
  const quellen: Promise<Treffer[]>[] = [];

  // Mitglieder: Name, Adress- oder Mitgliedsnummer, Ort – aktive zuerst
  if (can(req, P_MITGLIEDER)) quellen.push(db`
      select adrnr, vorname, nachname, ort, austritt::text as austritt from tco.mitglieder
       where concat_ws(' ', vorname, nachname) ilike ${q} or concat_ws(' ', nachname, vorname) ilike ${q}
          or adrnr ilike ${q} or mitglnrn ilike ${q} or ort ilike ${q}
       order by (austritt is not null and austritt < current_date), nachname, vorname limit ${N}`
    .then((r) => r.map((m) => ({
      key: `MITGLIED:${m.adrnr}`, art: 'Mitglieder', icon: 'employee', pfad: `/tco/mitglieder?adrnr=${encodeURIComponent(m.adrnr)}`,
      titel: [m.vorname, m.nachname].filter(Boolean).join(' ') || `Mitglied ${m.adrnr}`,
      text: [`Nr. ${m.adrnr}`, m.ort, m.austritt ? `ausgetreten ${dat(m.austritt)}` : null].filter(Boolean).join(' · '),
    }))));

  if (can(req, P_VS.display)) {
    quellen.push(sitzungenLesen(db, { suche: begriff }).then((l) => l.slice(0, N).map((s) => ({
      key: `VS_SITZUNG:${s.id}`, art: 'Vorstandssitzungen', icon: 'meeting-room', pfad: `/tco/vorstand/${s.id}`,
      titel: `${s.nr} ${s.titel}`, text: [dat(s.datum), s.status_text].filter(Boolean).join(' · '),
    }))));
    quellen.push(beschluesseLesen(db, { suche: begriff }).then((l) => l.slice(0, N).map((b) => ({
      key: `VS_BESCHLUSS:${b.id}`, art: 'Beschlüsse', icon: 'accept', pfad: `/tco/vorstand/${b.sitzung_id}`,
      titel: `${b.nr ? `${b.nr} ` : ''}${b.text.length > 90 ? `${b.text.slice(0, 89)}…` : b.text}`, text: `Sitzung ${b.sitzung_nr} · ${b.top}`,
    }))));
    quellen.push(db`
        select id, titel, einreicher, abgeschlossen_am from tco.vs_themen
         where titel ilike ${q} or beschreibung ilike ${q}
         order by abgeschlossen_am is not null, geaendert_am desc limit ${N}`
      .then((r) => r.map((t) => ({
        key: `VS_THEMA:${t.id}`, art: 'Vorstandsthemen', icon: 'lightbulb', pfad: '/tco/vorstand?tab=themen',
        titel: t.titel as string, text: [t.einreicher, t.abgeschlossen_am ? 'abgeschlossen' : 'offen'].filter(Boolean).join(' · '),
      }))));
  }

  if (can(req, P_IH.display)) quellen.push(db`
      select m.id, m.nummer, m.beschreibung, m.status, a.bezeichnung as anlage, k.bezeichnung as kategorie
        from tco.ih_meldung m join tco.ih_anlage a on a.id = m.anlage_id join tco.ih_kategorie k on k.id = m.kategorie_id
       where m.nummer ilike ${q} or m.beschreibung ilike ${q} or a.bezeichnung ilike ${q} or k.bezeichnung ilike ${q}
       order by m.status in ('ERLEDIGT', 'ABGELEHNT', 'DUPLIKAT'), m.eingang desc limit ${N}`
    .then((r) => r.map((m) => ({
      key: `SCHADEN:${m.id}`, art: 'Schadensmeldungen', icon: 'wrench', pfad: `/tco/instandhaltung?id=${m.id}`,
      titel: `${m.nummer} ${m.anlage} – ${m.kategorie}`, text: (m.beschreibung as string).slice(0, 120),
    }))));

  if (can(req, P_INV.display)) quellen.push(db`
      select id, nummer, bezeichnung, kategorie, ausgesondert_am from tco.inv_gegenstand
       where nummer ilike ${q} or bezeichnung ilike ${q} or kategorie ilike ${q} or seriennummer ilike ${q}
       order by ausgesondert_am is not null, nummer limit ${N}`
    .then((r) => r.map((g) => ({
      key: `INVENTAR:${g.id}`, art: 'Inventar', icon: 'inventory', pfad: `/tco/inventar?id=${g.id}`,
      titel: `${g.nummer} ${g.bezeichnung}`, text: [g.kategorie, g.ausgesondert_am ? 'ausgesondert' : null].filter(Boolean).join(' · '),
    }))));

  if (can(req, P_SPO.display)) quellen.push(db`
      select id, name, ansprechpartner, ort, aktiv from tco.spo_sponsoren
       where name ilike ${q} or ansprechpartner ilike ${q}
       order by not aktiv, name limit ${N}`
    .then((r) => r.map((s) => ({
      key: `SPONSOR:${s.id}`, art: 'Sponsoren', icon: 'customer-financial-fact-sheet', pfad: `${SPO_SEITE}?id=${s.id}`,
      titel: s.name as string, text: [s.ansprechpartner, s.ort, s.aktiv ? null : 'inaktiv'].filter(Boolean).join(' · '),
    }))));

  return (await Promise.all(quellen)).flat();
}
