/**
 * Kündigung und Mitgliedergruppen: Die Mitgliedschaft läuft bis zum Austrittsdatum – wer kündigt (Freigabe der Kündigung
 * aus „Meine Mitgliedschaft“, Vorgang „Kündigung“, Austritt im Mitgliedsstamm), bleibt bis dahin in seinen Gruppen und
 * lässt sich weiter zuordnen. Erst NACH Ablauf der Mitgliedschaft (Austritt liegt vor heute) trägt der regelmäßige Lauf aus
 * allen Gruppen aus – mit Änderungsbeleg –, und Ausgetretene lassen sich keiner Gruppe mehr zuordnen, bis der Austritt
 * entfernt oder verlegt ist. Ein bereits vergangener Austritt trägt sofort aus.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql, withChange } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const G = '/api/m/tco/gruppen';
const M = '/api/m/tco/mitglieder';
// eigene Adressnummern (kollisionsfrei zu den übrigen tco-Tests)
const KAI = '0000000951', LIA = '0000000952', MIA = '0000000953', NILS = '0000000954', OLE = '0000000955';

const gruppenVon = async (adrnr: string) => (await sql`select gruppe_id::int as g from tco.kal_gruppe_mitglieder where adrnr = ${adrnr} order by gruppe_id`).map((r) => r.g as number);
/** Änderungsbelege „Zuordnung gelöscht“ zu einem Mitglied (Schlüssel gruppe_id/adrnr) */
const belege = (adrnr: string) => sql`select action from core.change_header
                                        where table_name = 'tco.kal_gruppe_mitglieder' and change_ind = 'D' and object_key like ${`%/${adrnr}`}`;
const neueGruppe = async (name: string, parent_id: number | null = null) => {
  const r = await admin('POST', G, { name, parent_id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
};

let herren = 0, h40 = 0, training = 0;
/** regelmäßiger Lauf „tco.mitglieder.austritt“ (Benutzer sperren, Ausgetretene aus den Gruppen austragen) */
const lauf = async () => {
  const { ausgetreteneSperrenMelden } = await import('../../modules/tco/server/mitglieder/selbst.js');
  return withChange({ userId: null, username: 'system', action: 'AUSTRITT_SPERRE' }, (tx) => ausgetreteneSperrenMelden(tx as never));
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, geburtsdatum, email, zahlungsart) values
              (${KAI}, 'Kai', 'Kündiger', '951', '2020-01-01', '1980-01-01', 'kai@example.org', 'U'),
              (${LIA}, 'Lia', 'Lob', '952', '2020-01-01', '1981-01-01', null, 'U'),
              (${MIA}, 'Mia', 'Matchball', '953', '2020-01-01', '1982-01-01', null, 'U'),
              (${NILS}, 'Nils', 'Netzroller', '954', '2020-01-01', '1983-01-01', null, 'U'),
              (${OLE}, 'Ole', 'Out', '955', '2020-01-01', '1984-01-01', null, 'U')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${KAI}), (${LIA}), (${MIA}), (${NILS}), (${OLE})`;
  await sql`insert into tco.vertraege (adrnr, vertragnr, art, artname, sollstellung, vertragbegin, betrag) values
              (${KAI}, '1', '10', 'Erwachsene', 'jährlich', '2020-01-01', 120), (${MIA}, '1', '10', 'Erwachsene', 'jährlich', '2020-01-01', 120)`;
  // Kai hat einen Portalbenutzer („Meine Mitgliedschaft“)
  assert.equal((await admin('POST', '/api/admin/users', { username: 'kai', displayName: 'Kai', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${KAI} from core.users where username = 'kai' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  herren = await neueGruppe('KG Herren');
  h40 = await neueGruppe('KG Herren 40', herren);
  training = await neueGruppe('KG Training');
});
after(async () => { await app?.close(); await sql.end(); });

test('Kündigung über „Meine Mitgliedschaft“: bis zum Austritt bleiben die Gruppen, erst nach Ablauf der Mitgliedschaft wird ausgetragen', async () => {
  for (const g of [h40, training]) assert.equal((await admin('POST', `${G}/${g}/mitglieder`, { adrnrs: [KAI] })).status, 200);
  assert.deepEqual(await gruppenVon(KAI), [h40, training].sort((a, b) => a - b));

  const kai = client();
  assert.equal((await kai('POST', '/api/auth/login', { username: 'kai', password: 'start-passwort' })).status, 200);
  assert.equal((await kai('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  let r = await kai('POST', `${M}/meine/kuendigung`, { art: 'MITGLIEDSCHAFT', bestaetigung: true, grund: 'Umzug' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  assert.equal((await gruppenVon(KAI)).length, 2, 'Einreichen ändert an den Gruppen nichts');

  // freigegeben: Der Austritt steht fest, liegt aber in der Zukunft – Kai ist bis dahin Mitglied und bleibt in seinen Gruppen
  r = await admin('POST', `${M}/kuendigungen/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.text, /ausgetragen/);
  const [{ austritt, kuenftig }] = await sql`select austritt::text as austritt, austritt >= current_date as kuenftig from tco.mitglieder where adrnr = ${KAI}`;
  assert.ok(austritt && kuenftig, `Austritt gesetzt und noch nicht vorbei: ${austritt}`);
  assert.equal((await gruppenVon(KAI)).length, 2, 'nach der Freigabe weiter in beiden Gruppen');
  assert.equal((await belege(KAI)).length, 0);
  // der Lauf lässt Gekündigte vor dem Austritt in Ruhe, und sie lassen sich weiter zuordnen
  assert.deepEqual((await lauf()).gruppen, []);
  assert.equal((await admin('POST', `${G}/${training}/mitglieder`, { adrnrs: [KAI], entfernen: true })).status, 200);
  assert.equal((await admin('POST', `${G}/${training}/mitglieder`, { adrnrs: [KAI] })).status, 200, 'gekündigt, aber noch Mitglied: zuordenbar');
  assert.equal((await gruppenVon(KAI)).length, 2);
  const vorher = (await belege(KAI)).length;

  // Mitgliedschaft abgelaufen (Austritt liegt vor heute): Der Lauf trägt aus allen Gruppen aus – mit Änderungsbeleg
  await sql`update tco.mitglieder set austritt = current_date - 1 where adrnr = ${KAI}`;
  const l = await lauf();
  assert.deepEqual(l.gruppen.filter((x) => x.adrnr === KAI), [{ adrnr: KAI, anzahl: 2 }]);
  assert.deepEqual(await gruppenVon(KAI), [], 'nach Ablauf der Mitgliedschaft in keiner Gruppe mehr');
  const b = await belege(KAI);
  assert.equal(b.length - vorher, 2, 'je entfernter Zuordnung ein Änderungsbeleg');
  assert.equal(b.filter((x) => x.action === 'AUSTRITT_SPERRE').length, 2, JSON.stringify(b));

  // ausgetreten: keine neue Zuordnung – weder in der Gruppenpflege noch im Mitgliedsstamm
  r = await admin('POST', `${G}/${training}/mitglieder`, { adrnrs: [KAI] });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /Kai Kündiger \(Austritt \d\d\.\d\d\.\d{4}\) ist ausgetreten und kann keiner Gruppe mehr zugeordnet werden/);
  r = await admin('POST', `${G}/${training}/mitglieder`, { adrnrs: [OLE, KAI] });
  assert.equal(r.status, 400, 'mehrere: nichts wird aufgenommen');
  assert.deepEqual(await gruppenVon(OLE), []);
  assert.equal((await admin('POST', `${M}/m/${KAI}/gruppen`, { gruppe: h40 })).status, 400);
  assert.deepEqual(await gruppenVon(KAI), []);
});

test('Austritt im Mitgliedsstamm: künftig bleibt die Gruppe, ein vergangener Austritt trägt sofort aus; Rücknahme erlaubt die Zuordnung wieder', async () => {
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [LIA] })).status, 200);
  const tagIso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  // künftiger Austritt: Lia bleibt Mitglied und in ihrer Gruppe, weitere Zuordnungen sind möglich
  let r = await admin('POST', `${M}/m/${LIA}/austritt`, { austritt: tagIso(60) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.text, /ausgetragen/);
  assert.deepEqual(await gruppenVon(LIA), [h40]);
  assert.equal((await belege(LIA)).length, 0);
  assert.equal((await admin('POST', `${G}/${training}/mitglieder`, { adrnrs: [LIA] })).status, 200);
  assert.equal((await gruppenVon(LIA)).length, 2);
  // Austritt in der Vergangenheit erfasst: Die Mitgliedschaft ist abgelaufen – sofort aus allen Gruppen
  r = await admin('POST', `${M}/m/${LIA}/austritt`, { austritt: tagIso(-3) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Aus 2 Gruppen ausgetragen\./);
  assert.deepEqual(await gruppenVon(LIA), []);
  assert.equal((await belege(LIA)).length, 2);
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [LIA] })).status, 400);
  // Austritt entfernt: wieder zuordenbar, die alten Zuordnungen kehren nicht von selbst zurück
  r = await admin('POST', `${M}/m/${LIA}/austritt`, { austritt: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.text, /ausgetragen/);
  assert.deepEqual(await gruppenVon(LIA), []);
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [LIA] })).status, 200);
  assert.deepEqual(await gruppenVon(LIA), [h40]);
});

test('Vorgang „Kündigung“ mit künftigem Austritt: Prüfen und Ausführen lassen die Gruppen bis zum Austritt bestehen', async () => {
  for (const g of [h40, training]) assert.equal((await admin('POST', `${G}/${g}/mitglieder`, { adrnrs: [MIA] })).status, 200);
  const eingang = new Date().toISOString().slice(0, 10);
  const ende = `${Number(eingang.slice(0, 4)) + 1}-12-31`;
  const g = { typ: 'KUENDIGUNG', adrnr: MIA, umfang: 'MITGLIEDSCHAFT', eingang, ende };
  const schritt = `Bleibt bis zum Austritt am 31.12.${ende.slice(0, 4)} in 2 Gruppen – danach automatisch ausgetragen`;
  let r = await admin('POST', `${M}/vorgang/pruefen`, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.schritte.includes(schritt), JSON.stringify(r.body.schritte));
  assert.equal((await gruppenVon(MIA)).length, 2, 'Prüfen ändert nichts');
  r = await admin('POST', `${M}/vorgang`, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.schritte.includes(schritt), JSON.stringify(r.body.schritte));
  assert.equal((await gruppenVon(MIA)).length, 2, 'gekündigt zum Jahresende des Folgejahres: weiter in beiden Gruppen');
  assert.equal((await belege(MIA)).length, 0);
});

test('Regelmäßiger Lauf: trägt erst nach dem Austrittsdatum aus (auch Altfälle und Importe) – idempotent, mit Beleg', async () => {
  // Austritt direkt gesetzt (z. B. Import), Zuordnungen bestehen; Ole bleibt aktiv
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${h40}, ${NILS}), (${training}, ${NILS}), (${training}, ${OLE})`;
  await sql`update tco.mitglieder set austritt = current_date + 10 where adrnr = ${NILS}`;
  let r = await lauf();
  assert.deepEqual(r.gruppen, [], 'Austritt noch nicht erreicht: nichts wird ausgetragen');
  assert.equal((await gruppenVon(NILS)).length, 2);
  // am Austrittstag selbst ist Nils noch Mitglied
  await sql`update tco.mitglieder set austritt = current_date where adrnr = ${NILS}`;
  assert.deepEqual((await lauf()).gruppen, []);
  // Austritt vorbei
  await sql`update tco.mitglieder set austritt = current_date - 1 where adrnr = ${NILS}`;
  r = await lauf();
  assert.deepEqual(r.gruppen.filter((x) => x.adrnr === NILS), [{ adrnr: NILS, anzahl: 2 }]);
  assert.deepEqual(await gruppenVon(NILS), []);
  assert.deepEqual(await gruppenVon(OLE), [training], 'aktive Mitglieder bleiben');
  assert.equal((await gruppenVon(MIA)).length, 2, 'gekündigte vor dem Austritt bleiben');
  const b = await belege(NILS);
  assert.equal(b.length, 2);
  assert.ok(b.every((x) => x.action === 'AUSTRITT_SPERRE'));
  r = await lauf();
  assert.deepEqual(r.gruppen, [], 'zweiter Lauf ändert nichts');
});

test('Regelwerk nimmt Ausgetretene nicht auf – Gekündigte bis zum Austritt schon', async () => {
  // Lia kündigt zum Datum in 30 Tagen und steht noch nicht im Training
  await sql`update tco.mitglieder set austritt = current_date + 30 where adrnr = ${LIA}`;
  assert.deepEqual(await gruppenVon(LIA), [h40]);
  // Regel „ab 18 Jahre“ für Training: Nils und Kai (ausgetreten) bleiben draußen, Lia (gekündigt, noch Mitglied) kommt hinein
  let r = await admin('PUT', `${G}/regeln`, { gruppe_id: training, regeln: [{ gruppe_id: training, alter_von: 18, alter_bis: null }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${G}/regeln/anwenden`, { gruppe_id: training });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const neu = r.body.gruppen.flatMap((g: { aufgenommen: { adrnr: string }[] }) => g.aufgenommen.map((p) => p.adrnr));
  assert.ok(!neu.includes(NILS) && !neu.includes(KAI), JSON.stringify(neu));
  assert.ok(neu.includes(LIA), JSON.stringify(neu));
  assert.deepEqual(await gruppenVon(NILS), []);
});
