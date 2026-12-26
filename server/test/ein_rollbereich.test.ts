/**
 * Nur ein Rollbereich je Seite (09.12.2026): Auf Seiten mit Reitern (z. B. Vereinskalender) rollten drei Bereiche übereinander –
 * Inhaltsbereich (Lichterkette + DynamicPage mit voller Höhe), DynamicPage (Reiter ragten unten heraus) und der Reiter selbst.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('AppPage: Inhalt trägt die Klasse portal-seite__inhalt statt Inline-Stil', () => {
  const tsx = lies('web/src/components/AppPage.tsx');
  assert.match(tsx, /className="portal-seite__inhalt"/);
  assert.doesNotMatch(tsx, /padding: '0 0 1rem'/);
});

test('Lichterkette erzeugt keinen Rollbalken im Inhaltsbereich', () => {
  const css = lies('web/src/styles.css');
  assert.match(css, /\.portal-content:has\(> ui5-dynamic-page\) \{ display: flex; flex-direction: column; \}/);
  assert.match(css, /\.portal-content:has\(> ui5-dynamic-page\) > ui5-dynamic-page \{ flex: 1 1 auto; min-height: 0; \}/);
});

test('Reiter füllen den sichtbaren Bereich und rollen innen', () => {
  const css = lies('web/src/styles.css');
  const block = /@media \(min-width: 901px\) and \(min-height: 34\.0625rem\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(block, 'Media-Block für Rechner');
  assert.match(block![1], /\.portal-seite__inhalt:has\(> ui5-tabcontainer\) \{[^}]*height: 100%/);
  assert.match(block![1], /> ui5-tabcontainer \{ flex: 0 1 auto; min-height: 0; \}/);
});

test('Master/Detail mit gleicher Höhe füllt den Rest der Seite, die Seite rollt nicht mit (Rechnungen verwalten)', () => {
  const css = lies('web/src/styles.css');
  const block = /@media \(min-width: 1025px\) and \(min-height: 34\.0625rem\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(block, 'Media-Block für Master/Detail');
  assert.match(block![1], /\.portal-seite__inhalt:has\(\.portal-md--gleich\) \{[^}]*height: 100%/);
  assert.match(block![1], /> :has\(\.portal-md--gleich\) \{ flex: 1 1 0; min-height: 0; height: 100%; \}/);
  assert.match(block![1], /\.portal-md--gleich \{ height: 100%; grid-template-rows: minmax\(0, 1fr\); \}/);
});

test('Tabellen in Reitern rollen nicht zusätzlich in einem eigenen Rahmen (Kontenstamm: doppelte Scrollbar)', () => {
  const css = lies('web/src/styles.css');
  const block = /@media \(min-width: 901px\) and \(min-height: 34\.0625rem\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(block, 'Media-Block für Rechner');
  assert.match(block![1], /> ui5-tabcontainer :is\(\.portal-tabrahmen, \.hh-roll\) \{ overflow: visible; max-height: none; \}/);
  assert.match(block![1], /\.portal-section:has\(> \.portal-section__body > :is\(\.portal-tabrahmen, \.hh-roll\)\) \{[^}]*width: max-content/);
});
