// Typen für scripts/versionen.mjs (für die Tests unter server/test)
export interface VersionEintrag { datum: string; nr: number | null; titel: string; art: string; modul: string }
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
