/**
 * FinTS 3.0 (PIN/TAN) – eigener schlanker Client des Portals für Umsatzabruf, PDF-Kontoauszüge und SEPA-Sammelaufträge.
 * Aufbau: wire.ts (Syntax) → nachricht.ts (Rahmen, Sicherung) → dialog.ts (Dialog, TAN) → auftraege.ts (Geschäftsvorfälle);
 * parameter.ts liest BPD/UPD. Beschreibung: docs/portal/fints.md.
 */
export * from './wire.js';
export * from './nachricht.js';
export * from './parameter.js';
export * from './dialog.js';
export * from './auftraege.js';
