// Typen für scripts/versionen.mjs (für die Tests unter server/test)
export interface VersionApp { text: string; path: string }
export interface VersionEintrag { datum: string; nr: number | null; titel: string; art: string; modul: string; neueApps?: VersionApp[] }
export interface VersionGruppe {
  v: string; von: string; bis: string; kw: number; anzahl: number; fehlerbehebungen: number;
  neueApps: (VersionApp & { modul: string; nr: number | null })[]; eintraege: VersionEintrag[];
}
export const START: string;
export const BASIS: string;
export const MODULE: [string, string][];
export function wochenbeginn(datum: string): string;
export function versionZuDatum(datum: string, start?: string): string;
export function kalenderwoche(datum: string): number;
export function modulZuDateien(dateien: string[]): string;
export function prAusBetreff(betreff: string): { nr: number; branch: string } | null;
export function artZuBranch(branch: string): string;
export function versionenMarkdown(eintraege: VersionEintrag[], o?: { heute?: string; repo?: string; start?: string }): string;
export function eintraegeAusGit(cwd: string): VersionEintrag[];
export const NAV_DATEIEN: string[];
export function neueAppsAusDiff(diff: string): VersionApp[];
export function versionenGruppieren(eintraege: VersionEintrag[], start?: string): VersionGruppe[];
export function versionenJson(eintraege: VersionEintrag[], o?: { repo?: string; start?: string }): { start: string; repo: string; module: string[]; versionen: VersionGruppe[] };
export function versionStand(eintraege: VersionEintrag[], start?: string): { version: string; stand: string };
