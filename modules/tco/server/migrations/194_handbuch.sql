-- Issue 715: Vereinshandbuch mit Notfallplan (docs/tco/vereinshandbuch.md). Kapitel in drei Teilen (Organisation, Abläufe,
-- Notfallplan), Text im Format der Vorstandssitzungen (vorstand/format.ts) mit Platzhaltern {{Ressort …}}, die beim Lesen aus
-- den Zuständigkeiten und dem Mitgliederstamm gefüllt werden. Sichtbarkeit je Kapitel: öffentlich (Notfallseite ohne
-- Anmeldung, QR-Code als Aushang), Mitglieder oder nur Vorstand.
create table if not exists tco.hb_kapitel (
  id            serial primary key,
  teil          smallint not null check (teil in (1, 2, 3)),
  titel         text not null check (btrim(titel) <> ''),
  inhalt        text not null default '',
  sicht         text not null default 'MITGLIEDER' check (sicht in ('OEFFENTLICH', 'MITGLIEDER', 'VORSTAND')),
  entwurf       boolean not null default true,
  ressort_id    int references tco.vs_ressorts (id) on delete set null,      -- verantwortlich für die Pflege
  checkliste_id int references tco.cl_checklisten (id) on delete set null,   -- „Dazu im Portal“: Ablauf als Checkliste
  position      int not null default 0,
  pruef_monate  int not null default 12 check (pruef_monate between 1 and 60),
  geprueft_am   date,
  geprueft_von  text,
  erstellt_am   timestamptz not null default now(),
  erstellt_von  text,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
create index if not exists hb_kapitel_teil on tco.hb_kapitel (teil, position, id);
select core.enable_audit('tco.hb_kapitel', 'HB_KAPITEL', 'id', '', 'geaendert_am,geaendert_von');

-- Rechte: Mitglieder lesen (Kapitel „Vorstand“ zusätzlich nur mit Vorstandssitzungen ansehen), der Vorstand pflegt
insert into core.role_permissions (role_id, permission)
select 'MITGLIED', 'tco.handbuch:display' where exists (select 1 from core.roles where id = 'MITGLIED')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, p.recht
  from core.role_permissions, (values ('tco.handbuch:display'), ('tco.handbuch:edit')) p (recht)
 where permission = 'tco.vorstand:display'
on conflict do nothing;

-- Startinhalt (nur beim ersten Mal): Gliederung aus Issue 715 und der Notfallplan-Entwurf. [offen: …] = fehlt noch,
-- [prüfen: …] = Annahme bestätigen. Alles steht als Entwurf, bis der Vorstand es prüft.
insert into tco.hb_kapitel (teil, titel, sicht, position, ressort_id, checkliste_id, inhalt, erstellt_von, geaendert_von)
select v.teil, v.titel, v.sicht, v.position,
       (select id from tco.vs_ressorts where lower(name) = lower(v.ressort) limit 1),
       (select id from tco.cl_checklisten where titel = v.checkliste order by id limit 1),
       v.inhalt, 'System', 'System'
  from (values
  -- Teil 1: Organisation
  (1, 'Zuständigkeiten und Vertretung', 'MITGLIEDER', 10, null, null,
   'Wer im Vorstand wofür zuständig ist und wer vertritt. Die Liste kommt aus Vorstandssitzungen → Zuständigkeiten und ist deshalb immer aktuell – auch nach einer Wahl.

{{Zuständigkeiten}}

Bis zu welchem Betrag ein Ressort allein entscheidet, steht ebenfalls in den Zuständigkeiten.'),
  (1, 'Geschäftsordnung des Vorstands', 'VORSTAND', 20, null, null,
   'Die Geschäftsordnung liegt als Dokument in „Hilfe und Videos“ → Vereinsdokumente. Die Betragsgrenzen daraus pflegt das Portal in den Zuständigkeiten.

[offen: Datum des Beschlusses der Geschäftsordnung]'),
  (1, 'Ansprechpartner', 'MITGLIEDER', 30, null, null,
   '- **Vorstand:** siehe „Zuständigkeiten und Vertretung“
- **Hallenwart:** [offen: Name oder Funktion]
- **Platzwart:** [offen: Name oder Funktion]
- **Trainer:** [offen: Cheftrainer, Jugendtrainer]
- **Kassenprüfer:** [offen: Namen]
- **Verein allgemein:** {{Verein: E-Mail}}'),
  (1, 'Jährliche Pflichttermine', 'VORSTAND', 40, null, 'Jahrespflichten Vorstand',
   'Diese Termine kommen aus den jährlichen Checklisten. Das Portal legt vor der Fälligkeit automatisch Aufgaben an (Vorstand → Checklisten → „Wiederholung und Aufgaben“).

{{Pflichttermine}}'),
  -- Teil 2: Abläufe – kurz, die Schritte stehen in den Checklisten
  (2, 'Kasse', 'VORSTAND', 10, 'Finanzen', null,
   'Verantwortlich: {{Ressort Finanzen}}, Vertretung: {{Ressort Finanzen: Vertretung}}.

- Sollstellung der Mitgliedsbeiträge und Lastschrift: Mitglieder → Mitgliedsbeiträge
- Kontoauszüge einlesen und zuordnen: Finanzen
- Jahresabschluss und Kassenprüfung: Finanzen → Jahresabschluss, Kassenprüfung
- [offen: Fristen der Lastschrift im Jahr]'),
  (2, 'Platz- und Hallenbuchung', 'MITGLIEDER', 20, 'Anlage', null,
   'Mitglieder buchen Freiplätze und Halle unter Mein Bereich → Platz buchen. Hallenabos und Sperrzeiten pflegt {{Ressort Anlage}}.

- Fällt die Buchung aus: Papierliste am Clubhaus, Buchungen später nachtragen.
- [offen: Saisonbeginn und -ende der Freiplätze]'),
  (2, 'Mitgliederverwaltung', 'VORSTAND', 30, null, null,
   '- **Eintritt:** Antrag online unter /beitritt, Prüfung unter Mitglieder → Mitgliedsanträge
- **Austritt:** [offen: Frist laut Satzung], Eintrag unter Mitglieder
- **Beitragsänderung:** Mitglieder → Mitgliedsbeiträge
- Datenauskunft und Löschfristen: Mitglieder → Datenauskunft'),
  (2, 'Generalversammlung', 'MITGLIEDER', 40, null, 'Generalversammlung vorbereiten',
   'Einladung, Fristen und Protokoll laufen über die Checkliste „Generalversammlung vorbereiten“ und die Vorstandssitzungen (Art „Generalversammlung“).

- Einladungsfrist: [prüfen: Frist laut Satzung]
- Anträge der Mitglieder: [prüfen: Frist laut Satzung]'),
  -- Teil 3: Notfallplan
  (3, 'Notfallkarte', 'OEFFENTLICH', 5, null, null,
   '**Notruf Rettungsdienst und Feuerwehr: 112**
**Polizei: 110**
Ärztlicher Bereitschaftsdienst (nicht lebensbedrohlich): 116 117

- **Adresse der Anlage für den Notruf:** [offen: Straße, Hausnummer, Ort, Zufahrt für den Rettungswagen]
- **Verbandskasten:** [offen: Standort Clubhaus, Standort Halle]
- **Defibrillator:** [offen: vorhanden? Standort, sonst nächster öffentlicher Standort]
- **Feuerlöscher:** [offen: Standorte]
- **Sammelplatz bei Brand:** [offen]
- **Verein benachrichtigen:** {{Ressort Vorsitz}}, ersatzweise {{Ressort Vorsitz: Vertretung}}
- **Schaden an der Anlage:** {{Ressort Anlage}}

**Beim Notruf sagen:** Wo ist es passiert, was ist passiert, wie viele Verletzte, welche Verletzungen. Dann auf Rückfragen warten und nicht auflegen.'),
  (3, 'Unfall oder medizinischer Notfall', 'MITGLIEDER', 10, null, null,
   'Zuerst wird dem Menschen geholfen, der Verein wird erst danach informiert.

**Sofort**
1. Ruhe bewahren, Unfallstelle sichern, Spielbetrieb auf dem Platz stoppen.
2. Bei Bewusstlosigkeit, Atemnot, Brustschmerz, starker Blutung oder Verdacht auf Kopf- oder Wirbelsäulenverletzung sofort **112** rufen.
3. Erste Hilfe leisten. Bei fehlender Atmung Herzdruckmassage beginnen und den Defibrillator holen lassen: [offen: Standort].
4. Eine Person an die Zufahrt schicken, die den Rettungsdienst einweist: [offen: Zufahrt, Schlüssel für Tor oder Schranke].
5. Bei Kindern und Jugendlichen die Eltern anrufen. [prüfen: Feld für den Notfallkontakt im Mitgliederstamm vorhanden und gepflegt?]
6. Die verletzte Person nicht allein lassen, bis Rettungsdienst oder Angehörige übernehmen.

**Am selben Tag**
1. {{Ressort Vorsitz}} informieren (Telefon {{Ressort Vorsitz: Telefon}}), bei Training zusätzlich {{Ressort Sport}} bzw. {{Ressort Jugend}}.
2. Unfall kurz festhalten: Datum, Uhrzeit, Ort, Beteiligte, Zeugen, Hergang, geleistete Hilfe – im Portal über „Schaden melden“ oder als Aufgabe an den Vorstand.
3. Material aus dem Verbandskasten nachfüllen lassen: {{Ressort Anlage}}.

**Danach**
1. Unfall der Sportversicherung melden: [prüfen: Sportversicherung über den Landessportverband, Vertragsnummer, Meldeweg, Frist].
2. War die Person als Helfer, Trainer oder Beschäftigter für den Verein tätig, zusätzlich die Meldung an die gesetzliche Unfallversicherung prüfen: [prüfen: VBG, Mitgliedsnummer].
3. Ursache klären und beseitigen (Platzschaden, Stolperstelle, defektes Gerät) – als Aufgabe an {{Ressort Anlage}}.
4. Im Vorstand besprechen, ob eine Sperrung oder eine Information an die Mitglieder nötig ist.'),
  (3, 'Schaden an Anlage oder Gebäude', 'MITGLIEDER', 20, 'Anlage', null,
   'Gilt für Wasserrohrbruch, Brand, Sturm- und Schneeschaden, Stromausfall und Einbruch. Menschen gehen vor Sachen: bei Gefahr den Bereich räumen und **112** rufen.

**Sofort**
- **Wasserrohrbruch:** Haupthahn schließen: [offen: Standort]. Strom im betroffenen Bereich abschalten: [offen: Sicherungskasten]. Wasser aufnehmen, Inventar hochstellen. Wer kommt: [offen: Installateur, Telefon]
- **Brand, Rauch, Gasgeruch:** 112 rufen, Gebäude räumen, Sammelplatz aufsuchen. Nur Entstehungsbrände selbst löschen. Bei Gasgeruch kein Licht, keine Schalter. Danach {{Ressort Vorsitz}} informieren.
- **Sturm, Schnee auf dem Hallendach:** Halle und Plätze sperren, Gefahrenstelle absperren, im Portal die Plätze sperren. Wer kommt: {{Ressort Anlage}}, [offen: Dachdecker, Hallenbauer]
- **Stromausfall, Heizung, Hallenlicht:** Sicherungen prüfen. Bei Frost Heizungsausfall sofort melden, Leitungen können einfrieren. Wer kommt: [offen: Elektriker, Heizungsbauer, Telefon]
- **Einbruch, Vandalismus:** Nichts anfassen, **110** rufen, Fotos machen. Danach {{Ressort Vorsitz}} informieren.

**Am selben Tag**
1. {{Ressort Anlage}} und {{Ressort Vorsitz}} informieren.
2. Schaden mit Fotos und Uhrzeit festhalten, im Portal über „Schaden melden“.
3. Betroffene Plätze oder die Halle im Portal sperren und gebuchte Mitglieder benachrichtigen.
4. Notmaßnahmen beauftragen, die weiteren Schaden verhindern. Bis zu welchem Betrag ein Ressort allein entscheidet, steht in den Zuständigkeiten.

**Danach**
1. Schaden der Versicherung melden, bevor repariert wird: [offen: Gebäude-, Inhalts-, Haftpflichtversicherung mit Vertragsnummer und Schadenhotline]. Beschädigte Teile aufbewahren.
2. Bei Einbruch die polizeiliche Anzeige mit Aktenzeichen an die Versicherung geben. Fehlende Schlüssel und Transponder sperren.
3. Bei gemieteten oder gemeindeeigenen Teilen den Eigentümer informieren: [offen: Ansprechpartner Gemeinde].
4. Reparatur als Aufgabe oder Projekt im Vorstand führen, Kosten an {{Ressort Finanzen}}.'),
  (3, 'Ausfall Portal, Server oder Administrator', 'VORSTAND', 30, null, null,
   'Dieser Teil muss **ausgedruckt** vorliegen, weil er genau dann gebraucht wird, wenn das Portal nicht erreichbar ist (Knopf „Drucken“). Die technischen Befehle stehen im Notfallhandbuch für Administratoren (docs/portal/notfallhandbuch.md).

- **Portal nicht erreichbar:** Prüfen, ob nur das eigene Gerät betroffen ist. Dann den Administrator anrufen. Nach [offen: Stunden] ohne Lösung die Mitglieder per E-Mail oder Messenger informieren. Wer: [offen: Hauptadministrator], ersatzweise [offen: zweiter Administrator]
- **Platzbuchung fällt aus:** Papierliste am Clubhaus aushängen, Hallenabos gelten weiter, Buchungen später nachtragen. Wer: {{Ressort Anlage}}
- **Hallenzugang oder Schlüssel funktioniert nicht:** [offen: Notschlüssel, wer hat einen?]
- **Administrator hat Kennwort vergessen:** „Kennwort vergessen“ auf der Anmeldeseite. Ohne Mailversand: Kennwort auf dem Server neu setzen (Person mit Serverzugang).
- **Handy mit Authenticator verloren:** Zwei-Faktor auf dem Server löschen, danach neu einrichten (Person mit Serverzugang).
- **Daten beschädigt oder gelöscht:** Nichts weiter ändern. Rücksicherung aus dem täglichen Datenbank-Backup oder der Portal-Sicherung (Hauptadministrator).
- **Server oder Hoster fällt aus:** Hoster kontaktieren: [offen: Anbieter, Kundennummer, Support-Telefon].
- **Hauptadministrator fällt länger aus:** Zweiter Administrator hält den Betrieb. Übergabe der Rolle nur nach Vorstandsbeschluss. Wer: {{Ressort Vorsitz}}

**Voraussetzungen, die heute geklärt sein müssen**
- Zweiter Administrator ist benannt und angelegt: [offen: wer?]
- Zugangsdaten zu Server, Domain, E-Mail-Versand und Paperless liegen im Passwort-Tresor des Vorstands: [offen: wo, wer hat Zugriff?]
- Kennwort der verschlüsselten Sicherungen ist hinterlegt.
- Eine Rücksicherung wurde einmal testweise durchgeführt: [offen: Datum]
- Dieser Abschnitt liegt ausgedruckt bei {{Ressort Vorsitz}} und beim zweiten Administrator.'),
  (3, 'Datenpanne (DSGVO)', 'VORSTAND', 40, null, null,
   'Eine Datenpanne muss in der Regel **binnen 72 Stunden** nach Bekanntwerden der Aufsichtsbehörde gemeldet werden (Art. 33 DSGVO). Die Frist läuft auch am Wochenende.

**Was ist eine Datenpanne?** Zum Beispiel: E-Mail mit Mitgliederliste an falsche Empfänger oder mit offenem Verteiler, verlorenes Notebook oder Handy mit Vereinsdaten, fremder Zugriff auf ein Portalkonto, Schadsoftware, gestohlene Papierakten, versehentlich öffentlich sichtbare Daten.

**Sofort**
1. Leck schließen: Konto sperren, Kennwörter ändern, Freigabe zurückziehen, Gerät aus der Ferne sperren.
2. {{Ressort Vorsitz}} und die für Datenschutz zuständige Person informieren: [offen: Datenschutzbeauftragter oder zuständiges Vorstandsmitglied].
3. Nichts löschen, was zur Aufklärung dient. Protokolle und E-Mails sichern, Zeitpunkt des Bekanntwerdens notieren.

**Innerhalb von 72 Stunden**
1. Festhalten: Was ist passiert, welche Daten, wie viele Personen, seit wann, welche Folgen sind möglich, was wurde getan.
2. Risiko bewerten. Besteht voraussichtlich kein Risiko für die Betroffenen, reicht die interne Dokumentation. Besteht ein Risiko, an die Aufsichtsbehörde melden: [prüfen: zuständige Landesdatenschutzbehörde, Online-Meldeformular].
3. Bei hohem Risiko (Bankdaten, Gesundheitsdaten, Daten von Kindern) zusätzlich die Betroffenen direkt und verständlich informieren (Art. 34 DSGVO).
4. Bei einer Straftat Anzeige bei der Polizei erstatten. Bei Bankdaten die Mitglieder auf Kontrolle ihrer Abbuchungen hinweisen.

**Danach**
1. Jede Panne dokumentieren, auch die nicht gemeldeten (Art. 33 Abs. 5 DSGVO) – im Portal als Thema oder Beschluss des Vorstands.
2. Ursache abstellen, zum Beispiel Zwei-Faktor-Anmeldung für Vorstandskonten verpflichtend machen, Rechte prüfen, Versand über Rundschreiben statt über private Postfächer.
3. Im Vorstand nachbesprechen.'),
  (3, 'Ausfall eines Vorstandsmitglieds', 'VORSTAND', 50, null, null,
   'Fällt ein Vorstandsmitglied aus, übernimmt sofort die im Portal hinterlegte Vertretung des Ressorts (Zuständigkeiten, mit Abwesenheit von–bis). Der Vorstand entscheidet danach, wie es dauerhaft weitergeht.

**Kurzer Ausfall (Urlaub, Krankheit bis etwa vier Wochen)**
1. Die Vertretung laut Zuständigkeiten übernimmt – in den Zuständigkeiten die Abwesenheit eintragen, dann gehen neue Aufgaben automatisch an die Vertretung.
2. Offene Aufgaben und Fristen des Ressorts im Portal prüfen (Aufgaben, Pflichttermine) und übernehmen.
3. Laufende Freigaben, etwa Zahlungen oder Umlaufbeschlüsse, gehen an die Vertretung.

**Längerer oder dauerhafter Ausfall (Rücktritt, schwere Krankheit, Tod)**
1. {{Ressort Vorsitz}}, bei dessen Ausfall {{Ressort Vorsitz: Vertretung}}, beruft kurzfristig eine Vorstandssitzung ein.
2. Handlungsfähigkeit prüfen: Wer vertritt den Verein nach außen laut Satzung, sind noch genug Vertretungsberechtigte im Amt? [prüfen: Regelung der Satzung zu Vertretung und Nachbesetzung]
3. Zugänge sichern und übergeben: Portalrechte anpassen, Bankvollmacht, Schlüssel und Transponder, Postfach, Unterlagen, Vereinsgeräte.
4. Änderung im Vorstand beim Vereinsregister anmelden, wenn ein vertretungsberechtigtes Mitglied ausscheidet: [prüfen: Notar, Amtsgericht].
5. Mitglieder informieren.

**Besonders kritisch**
- **Kasse:** Zahlungen, Lastschriften und Fristen laufen weiter. Vorsorge: zweite Bankvollmacht [offen: wer?], Abläufe als Checklisten.
- **Vorsitz:** Vertretung nach außen, Einberufung von Sitzungen. Vorsorge: Vertretung laut Satzung [offen].
- **Administrator:** Portalbetrieb. Vorsorge: zweiter Administrator, siehe „Ausfall Portal, Server oder Administrator“.
- **Sport und Jugend:** Mannschaftsmeldung und Verbandsfristen. Vorsorge: Fristen als Pflichttermine, Zugang zum Verbandsportal [offen: wer hat ihn außerdem?].')
  ) as v (teil, titel, sicht, position, ressort, checkliste, inhalt)
 where not exists (select 1 from tco.hb_kapitel);
