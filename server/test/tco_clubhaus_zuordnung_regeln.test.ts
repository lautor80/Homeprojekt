/**
 * Clubhausabrechnung (#521): Zuordnung der Belegzeilen zu den Produkten der Preisliste – ohne Datenbank.
 * Reihenfolge Auswahl im Dialog → gemerkte Zuordnung → Zeilenart → Stichwortliste → Vorschlag der KI → offen,
 * Gebinde-Umrechnung und robustes Lesen der Auftragsnummer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auftragsnummerLesen, flaschenAusGebinde, musterPasst, zeileZuordnen, zuordnungFinden, type Zuordnung, abweichendAbgerechnet } from '../../modules/tco/server/clubhaus/zuordnung.js';

const flaschen = new Map<string, number>([
  ['FRANZISKANER HEFE-TRÜB', 20], ['KARLSBERG URPILS', 20], ['KARLSBERG GRÜNDELS GRAPEFRUIT', 24], ['PAULANER WEIZENBIER', 20],
  ['PFAND', 1], ['PFANDRÜCKGABE', 1], ['DIESELPAUSCHALE', 1], ['MALZBIER', 24],
]);
const start: Zuordnung[] = [
  { id: 1, muster: 'HELLES 0,5', produkt: 'FRANZISKANER HEFE-TRÜB', flaschen: null },
  { id: 2, muster: 'FLÖTZINGER 0,5', produkt: 'FRANZISKANER HEFE-TRÜB', flaschen: null },
];

test('Muster: jedes Wort muss im Belegtext vorkommen, Schreibweise egal', () => {
  assert.equal(musterPasst('HELLES 0,5', 'KB Helles 20x0,5 l'), true);
  assert.equal(musterPasst('helles 0,5', 'KB  Helles 0.5l'), true);          // Punkt statt Komma, doppelte Leerzeichen
  assert.equal(musterPasst('HELLES 0,5', 'KB Helles 24x0,33'), false);
  assert.equal(musterPasst('', 'irgendwas'), false);
  // bei mehreren Treffern gilt das genauere Muster
  const zs: Zuordnung[] = [...start, { muster: 'FLÖTZINGER HELLES 0,5', produkt: 'PAULANER WEIZENBIER', flaschen: null }];
  assert.equal(zuordnungFinden(zs, 'Flötzinger Helles 20x0,5')?.produkt, 'PAULANER WEIZENBIER');
  assert.equal(zuordnungFinden(zs, 'Bitburger Pils 20x0,5'), null);
});

test('Vereinsregel: Helles 0,5 l und Flötzinger 0,5 l werden als Weizenbier (Franziskaner) abgerechnet – vor der Stichwortregel „KB “', () => {
  // ohne gemerkte Zuordnung greift die alte Stichwortregel (das war der Fehler aus dem Testlauf, Paperless-Dokument 2978)
  assert.equal(zeileZuordnen({ text: 'KB Helles 0,5 l', menge: 2, preis: 19.49, gesamt: 38.98 }, { flaschen }).produkt, 'KARLSBERG GRÜNDELS GRAPEFRUIT');
  const z = zeileZuordnen({ text: 'KB Helles 0,5 l', menge: 2, preis: 19.49, gesamt: 38.98, produkt: 'KARLSBERG URPILS' }, { flaschen, zuordnungen: start });
  assert.deepEqual([z.produkt, z.art, z.anzahl, z.ekpreis, z.uebernommen], ['FRANZISKANER HEFE-TRÜB', 'gemerkt', 2, 19.49, true]);
  assert.equal(zeileZuordnen({ text: 'Flötzinger Hell 20x0,5', menge: 1, preis: 18 }, { flaschen, zuordnungen: start }).produkt, 'FRANZISKANER HEFE-TRÜB');
});

test('Reihenfolge: Auswahl im Dialog, gemerkt, Zeilenart, Stichwort, Vorschlag, offen', () => {
  const k = { flaschen, zuordnungen: start };
  // Auswahl im Dialog gewinnt auch gegen die gemerkte Zuordnung
  assert.deepEqual((({ produkt, art }) => [produkt, art])(zeileZuordnen({ text: 'KB Helles 0,5 l', menge: 1, preis: 19 }, { ...k, wahl: [{ text: 'kb helles 0,5 l', produkt: 'Karlsberg Urpils' }] })), ['KARLSBERG URPILS', 'hand']);
  // Zeilenart aus dem JSON
  assert.deepEqual((({ produkt, art }) => [produkt, art])(zeileZuordnen({ text: 'Logistikpauschale', menge: 1, preis: 4.5, typ: 'logistik' }, k)), ['DIESELPAUSCHALE', 'typ']);
  assert.deepEqual((({ produkt, art }) => [produkt, art])(zeileZuordnen({ text: 'Kisten zurück', menge: 1, preis: -12, typ: 'pfandrueckgabe' }, k)), ['PFANDRÜCKGABE', 'typ']);
  // Stichwortliste wie bisher
  assert.deepEqual((({ produkt, art }) => [produkt, art])(zeileZuordnen({ text: 'Karlsberg Ur-Pils 20x0,5', menge: 10, preis: 14 }, k)), ['KARLSBERG URPILS', 'regel']);
  // Vorschlag der KI: nur ein Vorschlag, nicht übernommen
  const ki = zeileZuordnen({ text: 'Flens Pilsener 20x0,33', menge: 1, preis: 17, produkt: 'Karlsberg Urpils', produkt_grund: 'anderes Pils' }, k);
  assert.deepEqual([ki.produkt, ki.art, ki.uebernommen], ['KARLSBERG URPILS', 'ki', false]);
  assert.match(ki.hinweis, /Vorschlag: anderes Pils/);
  // Vorschlag auf ein Produkt, das es nicht gibt → offen
  const offen = zeileZuordnen({ text: 'Flens Pilsener 20x0,33', menge: 1, preis: 17, produkt: 'FLENSBURGER' }, k);
  assert.deepEqual([offen.produkt, offen.art, offen.uebernommen], [null, 'offen', false]);
  // gemerkte Zuordnung auf ein gelöschtes Produkt fällt auf die nächsten Stufen zurück und weist darauf hin
  const weg = zeileZuordnen({ text: 'KB Helles 0,5 l', menge: 1, preis: 19 }, { flaschen, zuordnungen: [{ muster: 'HELLES 0,5', produkt: 'ALTBIER', flaschen: null }] });
  assert.equal(weg.art, 'regel');
  assert.match(weg.hinweis, /ALTBIER – Produkt fehlt in der Preisliste/);
  // Stichwort trifft ein Produkt, das nicht (mehr) in der Preisliste steht → nicht übernommen
  const m = new Map(flaschen); m.delete('PFAND');
  const pf = zeileZuordnen({ text: 'Pfand', menge: 1, preis: 36.95, typ: 'pfand' }, { flaschen: m });
  assert.deepEqual([pf.produkt, pf.art, pf.uebernommen], ['PFAND', 'regel', false]);
});

test('Preis und Gebinde: Preis aus der Zeilensumme, Umrechnung auf die Kiste des Abrechnungsprodukts', () => {
  // Menge × Preis passt nicht zur Zeilensumme → Preis aus der Summe
  const p = zeileZuordnen({ text: 'Karlsberg Urpils 20x0,5', menge: 10, preis: 1.4, gesamt: 140 }, { flaschen });
  assert.equal(p.ekpreis, 14);
  assert.match(p.hinweis, /Preis aus dem Gesamtbetrag korrigiert/);
  assert.equal(flaschenAusGebinde('24 x 0,33 l'), 24);
  assert.equal(flaschenAusGebinde('0,5 l'), null);
  // gemerkt mit abweichendem Gebinde: 5 Kisten zu 24 Flaschen = 6 Kisten zu 20, EK je Kiste entsprechend
  const zs: Zuordnung[] = [{ muster: 'FLÖTZINGER 0,33', produkt: 'FRANZISKANER HEFE-TRÜB', flaschen: 24 }];
  const u = zeileZuordnen({ text: 'Flötzinger Hell 24x0,33', menge: 5, preis: 18 }, { flaschen, zuordnungen: zs });
  assert.deepEqual([u.anzahl, u.ekpreis, u.uebernommen], [6, 15, true]);
  // geht die Umrechnung nicht auf, bleibt die Menge und es gibt einen Hinweis
  const n = zeileZuordnen({ text: 'Flötzinger Hell 24x0,33', menge: 2, preis: 18 }, { flaschen, zuordnungen: zs });
  assert.equal(n.anzahl, 2);
  assert.match(n.hinweis, /Gebinde weicht ab \(24 statt 20/);
  // ohne Angabe gilt die Kiste des Produkts – weicht das Gebinde laut Beleg ab, nur ein Hinweis
  const h = zeileZuordnen({ text: 'Karlsberg Urpils', menge: 3, preis: 14, gebinde: '24x0,33' }, { flaschen });
  assert.equal(h.anzahl, 3);
  assert.match(h.hinweis, /Gebinde laut Beleg 24 Flaschen/);
});

test('Auftragsnummer: als Text, als Zahl und aus beschädigtem JSON', () => {
  assert.equal(auftragsnummerLesen('{"auftragsnummer": "R-4711", "positionen": []}'), 'R-4711');
  assert.equal(auftragsnummerLesen('{"auftragsnummer": 29420, "positionen": []}'), '29420');
  assert.equal(auftragsnummerLesen('{"auftragsnummer": 29420, "positionen": [ abgeschnitten'), '29420');
  assert.equal(auftragsnummerLesen('{"auftragsnummer":"349","datum"'), '349');
  assert.equal(auftragsnummerLesen('{"datum": "2026-09-25"}'), '');
  assert.equal(auftragsnummerLesen(null), '');
});

test('Abrechnung nennt, was abweichend abgerechnet wurde: Originaltext des Belegs → Produkt der Preisliste', () => {
  const z = (text: string, produkt: string | null, art: 'hand' | 'gemerkt' | 'typ' | 'regel' | 'ki' | 'offen', uebernommen = true) =>
    ({ text, menge: 2, preis: 17.5, produkt, art, anzahl: 2, ekpreis: 17.5, hinweis: '', uebernommen });
  assert.deepEqual(abweichendAbgerechnet([
    z('Karlsberg UrPils 20x0,5', 'KARLSBERG URPILS', 'regel'),                  // steht in der Preisliste: nicht aufführen
    z(' KB Helles 0,5 l ', 'FRANZISKANER HEFE-TRÜB', 'gemerkt'),                // gemerkte Zuordnung (Stichwort „KB “ ergäbe Grapefruit)
    z('Flötzinger Hell 20x0,5', 'FRANZISKANER HEFE-TRÜB', 'hand'),              // im Dialog gewählt
    z('Franziskaner Weissbier', 'FRANZISKANER HEFE-TRÜB', 'hand'),              // von Hand bestätigt, Text nennt das Produkt ohnehin
    z('Craft IPA 0,33', 'MALZBIER', 'ki', false),                               // nur ein Vorschlag, nicht übernommen
    z('Unbekannt', null, 'offen', false),
    z('Leergut', 'PFANDRÜCKGABE', 'typ'),
  ]), [
    { text: 'KB Helles 0,5 l', produkt: 'FRANZISKANER HEFE-TRÜB', anzahl: 2 },
    { text: 'Flötzinger Hell 20x0,5', produkt: 'FRANZISKANER HEFE-TRÜB', anzahl: 2 },
  ]);
  assert.deepEqual(abweichendAbgerechnet([]), []);
});
