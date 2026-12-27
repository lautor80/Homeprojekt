/**
 * Platzhalter der Förderschreiben (Word-Vorlagen): Name, Bedeutung, Gruppe – für die Hilfe, die Prüfung hochgeladener
 * Vorlagen und die Prüfliste im Dialog. Die Werte liefert daten.ts (foerderWerte).
 */
export type PlatzhalterArt = 'text' | 'absaetze' | 'liste' | 'tabelle';
export interface Platzhalter { name: string; text: string; gruppe: string; art: PlatzhalterArt }

const t = (gruppe: string, art: PlatzhalterArt = 'text') => (name: string, text: string): Platzhalter => ({ name, text, gruppe, art });
const verein = t('Verein'), stelle = t('Förderstelle'), foe = t('Förderung'), projekt = t('Projekt'), kosten = t('Kosten und Finanzierung');
const zahlen = t('Mitglieder und Mannschaften'), unter = t('Unterzeichner'), nachweis = t('Gemeinnützigkeit und Beschluss');
const texte = t('Textbausteine des Projekts', 'absaetze'), tab = t('Tabellen', 'tabelle'), liste = t('Listen', 'liste'), schreiben = t('Schreiben');

export const PLATZHALTER: Platzhalter[] = [
  schreiben('datum', 'Datum des Schreibens'),
  schreiben('ort_datum', 'Ort und Datum, z. B. „Oberthal, 13.12.2026“'),
  schreiben('unterschrift', 'Platz für die Unterschrift (Textbausteine: allein in einer Zeile)'),

  verein('verein.name', 'Name des Vereins'),
  verein('verein.strasse', 'Straße'),
  verein('verein.plz_ort', 'PLZ und Ort'),
  verein('verein.anschrift', 'Anschrift in einer Zeile'),
  verein('verein.ort', 'Ort des Vereins'),
  verein('verein.telefon', 'Telefon'),
  verein('verein.email', 'E-Mail'),
  verein('verein.absenderzeile', 'Absenderzeile: Name • Straße • PLZ Ort • Tel.'),
  verein('verein.zweck', 'Vereinszweck'),
  verein('verein.gruendungsjahr', 'Gründungsjahr'),
  verein('verein.register', 'Vereinsregister'),
  verein('verein.sportanlage', 'Eigentums-/Besitzverhältnisse der Sportanlage'),
  verein('verein.bank', 'Bank'),
  verein('verein.iban', 'IBAN'),
  verein('verein.bic', 'BIC'),
  verein('verein.steuernr', 'Steuernummer'),

  stelle('foerderstelle.name', 'Name der Förderstelle'),
  stelle('foerderstelle.abteilung', 'Abteilung'),
  stelle('foerderstelle.zhd', '„z. Hd. Herrn …“'),
  stelle('foerderstelle.strasse', 'Straße'),
  stelle('foerderstelle.plz_ort', 'PLZ und Ort'),
  { ...stelle('foerderstelle.empfaenger', 'Empfänger ohne PLZ/Ort: Name, Abteilung, z. Hd., Straße (je eine Zeile)'), art: 'absaetze' },
  { ...stelle('foerderstelle.anschrift', 'vollständige Anschrift (je eine Zeile)'), art: 'absaetze' },

  foe('foerderung.anrede', 'Anrede, z. B. „Sehr geehrter Herr Sahner,“'),
  foe('foerderung.programm', 'Förderprogramm'),
  foe('foerderung.aktenzeichen', 'Aktenzeichen'),
  foe('foerderung.bezug', 'Bezugszeile mit Aktenzeichen und Bescheid (leer, solange keins da ist)'),
  foe('foerderung.beantragt', 'beantragter Zuschuss'),
  foe('foerderung.bewilligt', 'bewilligter Zuschuss'),
  foe('foerderung.ausgezahlt', 'ausgezahlter Zuschuss'),
  foe('foerderung.beantragt_am', 'Antrag gestellt am'),
  foe('foerderung.bescheid_am', 'Bescheid vom'),
  foe('foerderung.frist_nachweis', 'Frist Verwendungsnachweis'),
  foe('foerderung.vergabe_satz', 'Satz zur geplanten Auftragsvergabe'),
  foe('foerderung.vorzeitig_satz', 'Satz zum vorzeitigen Maßnahmenbeginn (Bitte oder Genehmigung)'),
  foe('foerderung.auszahlung_satz', 'Bitte um Auszahlung mit Bankverbindung'),

  projekt('projekt.bezeichnung', 'Bezeichnung der Maßnahme'),
  projekt('projekt.nummer', 'Projektnummer'),
  projekt('projekt.beschreibung', 'Beschreibung des Projekts'),
  projekt('projekt.verantwortlich', 'Projektverantwortlicher'),
  projekt('projekt.zeitraum', 'Zeitraum laut Projekt, z. B. „Mai 2025 – September 2025“'),
  projekt('projekt.termin_beginn', 'Beginn laut Terminplan'),
  projekt('projekt.termin_ende', 'Ende laut Terminplan'),
  projekt('projekt.fertigstellung', 'Tag der Fertigstellung'),

  kosten('kosten.handwerk', 'Handwerker- und Sachkosten (Kostenpositionen)'),
  kosten('kosten.material', 'Materialkosten'),
  kosten('kosten.gesamt', 'Gesamtkosten (Plan, mit Eigenleistung)'),
  kosten('kosten.ausgaben', 'Ausgaben (Plan, ohne Eigenleistung)'),
  kosten('kosten.ist', 'Ausgaben laut Buchhaltung'),
  kosten('kosten.ist_gesamt', 'Gesamtkosten Ist (mit Eigenleistung)'),
  kosten('eigenleistung.stunden', 'Eigenleistung in Stunden (Plan)'),
  kosten('eigenleistung.satz', 'Satz zur Eigenleistung im Anschreiben'),
  kosten('eigenleistung.stundensatz', 'Stundensatz der Eigenleistung'),
  kosten('eigenleistung.wert', 'Wert der Eigenleistung (Plan)'),
  kosten('eigenleistung.ist_stunden', 'bestätigte Stunden'),
  kosten('eigenleistung.ist_wert', 'Wert der bestätigten Stunden'),
  kosten('finanzierung.eigenmittel', 'Eigenmittel'),
  kosten('finanzierung.folge_satz', 'Satz zu Folgekosten und Einsparung'),
  kosten('finanzierung.amortisation', 'Amortisation in Jahren'),
  kosten('netto_brutto', '„netto“ oder „brutto“ laut Förderung'),

  zahlen('mitglieder.gesamt', 'Mitglieder gesamt'),
  zahlen('mitglieder.stichtag', 'Stichtag der Mitgliederzahl'),
  zahlen('mannschaften.gesamt', 'Mannschaften gesamt'),

  unter('unterzeichner.name', 'Name'),
  unter('unterzeichner.funktion', 'Funktion im Verein (Zuständigkeit im Vorstand)'),
  unter('unterzeichner.anschrift', 'Anschrift'),
  unter('unterzeichner.kontakt', 'Telefon, Mobil, E-Mail'),
  { ...unter('unterzeichner.rueckantwort', 'P.S. mit Privatanschrift für die Rückantwort (nur wenn an der Förderung gewählt)'), art: 'absaetze' },

  nachweis('gemeinnuetzigkeit.kurz', 'Bescheid kurz, z. B. „Freistellungsbescheid vom 25.11.2020“'),
  nachweis('gemeinnuetzigkeit.satz', 'Satz zur Gemeinnützigkeitsbescheinigung'),
  nachweis('gemeinnuetzigkeit.finanzamt', 'Finanzamt'),
  nachweis('gemeinnuetzigkeit.datum', 'Datum des Bescheids'),
  nachweis('beschluss.datum', 'Datum des Vorstandsbeschlusses'),
  nachweis('beschluss.satz', 'Satz zum Beschluss des Vorstands'),

  texte('text.anlass', 'Anlass und Ziel der Maßnahme'),
  texte('text.baubeschreibung', 'Baubeschreibung'),
  texte('text.finanzierung', 'Erläuterung der Finanzierung'),
  texte('text.kommentierung', 'Kommentierung der Abweichungen'),

  tab('tabelle.mitglieder', 'Mitglieder nach Alter und Geschlecht'),
  tab('tabelle.mannschaften', 'Mannschaften nach Altersklasse'),
  tab('tabelle.terminplan', 'Terminplan (Vorgänge mit Beginn und Ende)'),
  tab('tabelle.kosten', 'Qualifizierte Kostenaufstellung (Plan)'),
  tab('tabelle.finanzierung', 'Finanzierung'),
  tab('tabelle.kosten_ist', 'Kostenaufstellung Plan und Ist'),
  tab('tabelle.ist_buchungen', 'Ausgaben laut Buchhaltung'),
  tab('tabelle.helfer', 'Eigenleistung je Person (bestätigte Stunden)'),

  liste('liste.anlagen', 'Anlagen (im Dialog gewählt)'),
  liste('liste.abweichungen', 'Abweichungen Plan/Ist als Stichpunkte'),
];

export const PLATZHALTER_TEXT = new Map(PLATZHALTER.map((p) => [p.name, p.text]));

/** Lücke im Word: „[bitte ergänzen: Aktenzeichen]“ */
export const luecke = (name: string) => `[bitte ergänzen: ${PLATZHALTER_TEXT.get(name) ?? name}]`;
