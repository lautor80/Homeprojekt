/**
 * Datei im Browser als Data-URL lesen (für Uploads an den Server) – eine Stelle statt eines eigenen FileReader je App
 * (Prüfung 08.12.2026). Fehler beim Lesen kommen als Error mit verständlichem Text.
 */
export function dateiLesen(f: Blob): Promise<string> {
  return new Promise((ok, fehler) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fehler(r.error ?? new Error('Die Datei konnte nicht gelesen werden.'));
    r.readAsDataURL(f);
  });
}
