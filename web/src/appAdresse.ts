import type { WebModule } from './platform';

let module: WebModule[] = [];
/** meldet modules.ts beim Start – Bausteine, die modules.ts selbst einbinden, holten sonst alle Seiten mit ins Startpaket (e2e/tests/startpaket.spec.ts) */
export const appAdressenAus = (alle: WebModule[]) => { module = alle; };

/** App, zu der eine Adresse gehört (WebModule.appPfad), sonst die Adresse selbst */
export const appAdresse = (pfad: string): string => { for (const m of module) { const a = m.appPfad?.(pfad); if (a) return a; } return pfad; };
