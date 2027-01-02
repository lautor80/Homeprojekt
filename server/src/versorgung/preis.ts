/**
 * Arbeitspreise werden überall in Cent je Verbrauchseinheit gespeichert. Angezeigt und eingegeben wird, was auf der Rechnung steht:
 * Strom und Gas in ct/kWh, alles andere (Wasser, Heizöl …) in €/m³, €/l. Ohne Importe – Server und Oberfläche nutzen dieselbe Datei.
 */
const inCent = (einheit: string) => /^(kwh)?$/i.test(einheit.trim());
/** Einheit des Arbeitspreises, z. B. „ct/kWh“ oder „€/m³“ */
export const preisEinheit = (einheit: string) => (inCent(einheit) ? 'ct/kWh' : `€/${einheit.trim()}`);
/** gespeicherte Cent → Wert in der Anzeigeeinheit */
export const preisAnzeige = (cent: number, einheit: string) => (inCent(einheit) ? cent : Math.round(cent * 100) / 10_000);
/** Eingabe in der Anzeigeeinheit → Cent */
export const preisCent = (wert: number, einheit: string) => (inCent(einheit) ? wert : Math.round(wert * 1_000_000) / 10_000);
/** Preis als Text, z. B. „26,08 ct/kWh“ oder „2,45 €/m³“ */
export const preisText = (cent: number, einheit: string, stellen = 2) =>
  `${preisAnzeige(cent, einheit).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: inCent(einheit) ? stellen : Math.max(stellen, 4) })} ${preisEinheit(einheit)}`;
