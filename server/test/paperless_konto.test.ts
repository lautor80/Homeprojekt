import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { kontoText, Paperless } from '../src/lib/paperless.js';

/**
 * Portal-Benutzer in Paperless ohne Löschrecht: Der Verbindungstest zeigt, wer hinter dem Token steckt und ob er löschen darf;
 * eine Zuordnungsregel mit anderem Eigentümer sperrt den Portal-Benutzer nicht aus.
 */
function attrappe(ui: unknown) {
  const patches: Record<string, unknown>[] = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (s: number, d: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
      const u = req.url ?? '';
      if (u === '/api/ui_settings/') return ui ? send(200, ui) : send(404, {});
      if (u.startsWith('/api/users/')) return send(200, { results: [{ id: 5, username: 'portal' }, { id: 2, username: 'vorstand' }], next: null });
      if (u.startsWith('/api/groups/')) return send(200, { results: [{ id: 30, name: 'Vorstand' }, { id: 31, name: 'Portal' }], next: null });
      if (u === '/api/documents/1/' && req.method === 'PATCH') { patches.push(JSON.parse(body)); return send(200, {}); }
      send(404, {});
    });
  });
  return { srv, patches };
}

async function mit(ui: unknown, f: (pl: Paperless, patches: Record<string, unknown>[]) => Promise<void>) {
  const { srv, patches } = attrappe(ui);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    await f(new Paperless({ url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, token: 't' }), patches);
  } finally { srv.close(); }
}

const portal = (permissions: string[], extra: Record<string, unknown> = {}) =>
  ({ user: { id: 5, username: 'portal', is_superuser: false, groups: [31], ...extra }, permissions });

test('Konto hinter dem Token: Superuser, Löschrecht, ohne Löschrecht, unbekannt', async () => {
  await mit(portal(['view_document', 'change_document'], { is_superuser: true }), async (pl) => {
    const k = await pl.konto();
    assert.deepEqual(k, { id: 5, benutzer: 'portal', superuser: true, gruppen: [31], darfLoeschen: true });
    assert.match(kontoText(k), /Achtung: Benutzer „portal“ ist Superuser/);
  });
  await mit(portal(['view_document', 'delete_document']), async (pl) => {
    assert.match(kontoText(await pl.konto()), /Achtung: Benutzer „portal“ darf Dokumente löschen/);
  });
  await mit(portal(['view_document', 'add_document', 'change_document']), async (pl) => {
    const k = await pl.konto();
    assert.equal(k?.darfLoeschen, false);
    assert.equal(kontoText(k), ' Benutzer „portal“ (darf keine Dokumente löschen).');
  });
  await mit(null, async (pl) => {
    assert.equal(await pl.konto(), null);
    assert.match(kontoText(null), /unbekannt/);
  });
});

test('Rechte setzen: anderer Eigentümer sperrt den Portal-Benutzer nicht aus', async () => {
  const regel = { eigentuemer: 'vorstand', anzeigen: { benutzer: [], gruppen: [] }, bearbeiten: { benutzer: [], gruppen: ['Vorstand'] } };
  // eingeschränkter Portal-Benutzer: bleibt mit „Bearbeiten“ eingetragen, Warnung
  await mit(portal(['view_document', 'change_document']), async (pl, patches) => {
    const warn = await pl.rechteSetzen(1, regel);
    assert.match(warn.join(' '), /Portal-Benutzer „portal“ wäre durch den Eigentümer „vorstand“ ausgesperrt worden/);
    assert.deepEqual(patches[0], { owner: 2, set_permissions: { view: { users: [], groups: [] }, change: { users: [5], groups: [30] } } });
  });
  // Portal-Gruppe hat schon „Bearbeiten“: nichts ergänzen
  await mit(portal(['view_document', 'change_document']), async (pl, patches) => {
    const warn = await pl.rechteSetzen(1, { ...regel, bearbeiten: { benutzer: [], gruppen: ['Vorstand', 'Portal'] } });
    assert.deepEqual(warn, []);
    assert.deepEqual((patches[0].set_permissions as { change: unknown }).change, { users: [], groups: [30, 31] });
  });
  // Superuser kommt ohnehin an jedes Dokument
  await mit(portal([], { is_superuser: true }), async (pl, patches) => {
    assert.deepEqual(await pl.rechteSetzen(1, regel), []);
    assert.deepEqual((patches[0].set_permissions as { change: unknown }).change, { users: [], groups: [30] });
  });
});
