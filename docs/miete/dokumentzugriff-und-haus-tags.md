# Paperless-Dokumente je Haus: Zugriffsprüfung und Haus-Tags

Seit 22.12.2026. Hintergrund: Das Paperless der Vermietung hält die Belege **aller** Häuser (auch des selbst bewohnten). Bis dahin
prüfte der Abruf einer Datei (`GET /api/m/miete/paperless/:id/datei`) nur, ob das Dokument *irgendwo* in der Vermietung
verknüpft ist. Ein Benutzer, der unter *Haus und Mieter → Zugriff* auf ein Haus oder eine Wohnung beschränkt ist, konnte so über die
Dokumentnummer Belege anderer Häuser öffnen.

## Was das Portal jetzt prüft

| Schritt | Regel |
|---|---|
| Orte eines Dokuments | aus den Verknüpfungen im Portal: **laufende Kosten** (Haus), **Nebenkostenabrechnung** (Wohnung des Mietverhältnisses), **Versorgungsvertrag** (Zähler → Wohnung oder Haus) |
| Ansehen | unbeschränkte Benutzer: wie bisher. Beschränkte: nur, wenn **mindestens ein Ort** in ihrem Bereich liegt – Kosten nur mit dem ganzen Haus, Abrechnung nur der eigenen Wohnung, Verträge an Zählern der eigenen Wohnung oder des Hauses. **Kein Ort → gesperrt** (403). |
| Nicht verknüpfte Dokumente | wie bisher nur für Benutzer ohne Beschränkung (Suche im Paperless der Vermietung) |
| Paperless-Nummer an einer Kostenposition setzen | beschränkte Benutzer nur, wenn das Dokument **ausschließlich** in ihrem Bereich verknüpft ist – sonst könnten sie sich einen fremden Beleg über eine eigene Kostenposition holen |
| Protokoll | abgelehnte Versuche stehen als Warnung im Server-Log („Vermietung: Zugriff auf Paperless-Dokument eines anderen Hauses abgelehnt“) |

Auf eine Wohnung beschränkte Benutzer können damit ihre eigene Nebenkostenabrechnung und Verträge ihrer Zähler auch über die
Dokumentnummer öffnen (vorher war der Abruf für sie ganz gesperrt).

## Haus-Tags in Paperless

Zusätzlich („doppelt hält besser“) trägt jedes Dokument in Paperless den **Tag mit dem Namen des Hauses** (Bezeichnung unter
*Haus und Mieter → Haus*, wie der Platzhalter `{objekt}` der Ablageregeln).

- **Neue Ablagen** aus dem Portal setzen den Tag automatisch und legen ihn bei Bedarf an: Kostenbeleg (*Laufende Kosten*),
  Nebenkostenabrechnung (*→ Paperless*), Dateien an Versorgungsverträgen (auch wenn Paperless länger braucht). Klappt das nicht,
  erscheint eine Warnung – die Ablage selbst gilt trotzdem.
- **Bestand nachziehen:** *Haus und Mieter → Haus*, Abschnitt **Haus-Tags in Paperless** (Recht *Stammdaten ändern*, nur ohne
  Beschränkung auf Häuser):
  1. **Prüfen** zeigt je Haus den Tag (vorhanden oder neu), die Zahl der verknüpften Dokumente und wie vielen der Tag fehlt.
  2. **Tags setzen** legt fehlende Tags an und hängt sie an alle verknüpften Dokumente. Andere Tags bleiben unverändert.
  3. Darunter: Dokumente im Paperless der Vermietung **ohne** Haus-Tag (höchstens 100) – im Portal nicht verknüpft, von Hand zuordnen.
  Der Lauf ist wiederholbar und setzt nur, was fehlt.
- Wird ein Haus umbenannt, gilt der neue Name für neue Ablagen; danach einmal *Tags setzen*, den alten Tag in Paperless bei Bedarf löschen.

## Technik

| Teil | Ort |
|---|---|
| Orte, Regeln, Prüfungen, Haus-Tag | `modules/miete/server/dokumentzugriff.ts` |
| Abruf, Kosten, Ablagen, Lauf `POST /paperless/haus-tags` (`{ pruefen }`) | `modules/miete/server/index.ts`, `versorgung-routes.ts` |
| Route für Wohnungs-Beschränkte freigegeben (Prüfung je Dokument) | `NUR_WOHNUNG` in `modules/miete/server/zugriff.ts` |
| Oberfläche | `HausTagsAbgleich` in `modules/miete/web/HausUndMieter.tsx` |
| Tests | `server/test/miete_dokumentzugriff.test.ts` |
