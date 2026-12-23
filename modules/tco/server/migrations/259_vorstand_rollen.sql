-- Portalrollen je Vorstandsamt (23.12.2026): Wer in der Gruppe „Vorstand“ ein Amt hat, bekommt die hier hinterlegten Rollen; ohne das Amt
-- entfallen sie. Leer = nichts ändert sich.
create table if not exists tco.vorstand_rollen (
  amt     text not null references tco.gruppen_rollen(name) on update cascade on delete cascade,
  role_id text not null references core.roles(id) on delete cascade,
  primary key (amt, role_id)
);
select core.enable_audit('tco.vorstand_rollen', 'VORSTAND_ROLLEN', 'amt,role_id');

-- Checkliste für den Wechsel im Vorstand
do $$
declare c int; g int;
begin
  if exists (select 1 from tco.cl_checklisten where lower(titel) = 'vorstandswechsel') then return; end if;
  insert into tco.cl_checklisten (titel, beschreibung, erstellt_von, geaendert_von)
  values ('Vorstandswechsel', 'Was nach einer Wahl oder einem Rücktritt zu übergeben und umzustellen ist. Vorlage – bitte prüfen und anpassen, '
          || 'dann den Tag der Wahl als Termin zuordnen.', 'Vorlage', 'Vorlage')
  returning id into c;
  insert into tco.cl_schritte (checkliste_id, pos, titel) values (c, 1, 'Portal') returning id into g;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor, parent_id) values
    (c, 1, 'Ämter in der Gruppe „Vorstand“ umstellen', 'Mitglieder → Mitgliedergruppen, oder aus der Wahl der Generalversammlung übernehmen. Die Portalrollen folgen dem Amt, soweit sie unter Benutzer → Rollen prüfen → Vorstandsämter hinterlegt sind.', -1, g),
    (c, 2, 'Rollen der bisherigen und neuen Amtsträger prüfen', 'Benutzer → Rollen prüfen. Administratorrechte und Rollen ohne Zuordnung zu einem Amt von Hand entziehen und vergeben.', -1, g),
    (c, 3, 'Ressorts und Vertretungen neu zuordnen', 'Vorstandssitzungen → Ressorts.', -7, g),
    (c, 4, 'Offene Aufgaben übergeben', 'Vorstandssitzungen → Aufgaben: Aufgaben der Ausgeschiedenen neu zuweisen.', -7, g);
  insert into tco.cl_schritte (checkliste_id, pos, titel) values (c, 2, 'Bank und Behörden') returning id into g;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor, parent_id) values
    (c, 1, 'Änderung zum Vereinsregister anmelden', 'Protokoll der Wahl; die Anmeldung muss in der Regel öffentlich beglaubigt sein.', -14, g),
    (c, 2, 'Bankvollmachten ändern', 'Alte Vollmachten löschen, neue Unterschriften und Zugänge zum Onlinebanking beantragen.', -14, g),
    (c, 3, 'Finanzamt, Landessportverband und Tennisverband informieren', null, -30, g),
    (c, 4, 'Versicherungen und Vertragspartner informieren', null, -30, g);
  insert into tco.cl_schritte (checkliste_id, pos, titel) values (c, 3, 'Zugänge und Technik') returning id into g;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor, parent_id) values
    (c, 1, 'Zugänge zu Paperless und Immich umstellen', null, -3, g),
    (c, 2, 'Domain, Homepage und Vereinspostfächer übergeben', 'Weiterleitungen und Kennwörter der Funktionsadressen ändern.', -7, g),
    (c, 3, 'Facebook- und Instagram-Zugänge umstellen', null, -7, g),
    (c, 4, 'Gemeinsam genutzte Kennwörter ändern', 'Auch das Notfallkennwort und den verschlossenen Umschlag prüfen.', -7, g);
  insert into tco.cl_schritte (checkliste_id, pos, titel) values (c, 4, 'Übergabe') returning id into g;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor, parent_id) values
    (c, 1, 'Schlüssel zurücknehmen und ausgeben', 'Hallenschlüssel und Clubhausschlüssel, im Portal festhalten.', -7, g),
    (c, 2, 'Unterlagen, Kasse und Inventar übergeben', 'Mit kurzem Übergabeprotokoll, Kassensturz am selben Tag.', -14, g),
    (c, 3, 'Homepage: Vorstand und Impressum aktualisieren', null, -3, g),
    (c, 4, 'Vereinshandbuch: Notfallplan und Ansprechpartner aktualisieren', null, -14, g);
end $$;
