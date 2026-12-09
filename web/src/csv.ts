/**
 * Tabelle als CSV für Excel herunterladen – eine Stelle für alle Apps (Cockpits, Auswertungen, Tabellenansicht, Benutzer):
 * Semikolon, jedes Feld in Anführungszeichen, UTF-8 mit BOM (Umlaute in Excel), Zeilenende CRLF.
 * Zahlen kommen so, wie die App sie zeigt (deutsches Format) – Excel erkennt sie in der deutschen Einstellung als Zahl.
 */
export function csvText(zeilen: (string | number | null | undefined)[][]): string {
  return zeilen.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
}

/** Dateiname ohne Zeichen, die Windows nicht mag */
export const csvName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Export'}.csv`;

export function csvHerunterladen(dateiname: string, zeilen: (string | number | null | undefined)[][]): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csvText(zeilen)], { type: 'text/csv;charset=utf-8' }));
  a.download = dateiname.endsWith('.csv') ? dateiname : csvName(dateiname);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
