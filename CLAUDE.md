# Hinweise für Claude

## Projekt-Skills

Unter `.claude/skills/` liegen ausgewählte fremde Skills. Herkunft, Auswahl und Gründe: `.claude/skills/README.md`.
Diese Regeln gehen den Skills vor:

- **Portal-Look hat Vorrang.** Das Portal nutzt UI5 Web Components und das bestehende Vereinslayout (siehe `docs/portal/oberflaeche.md`, `docs/portal/dialoge.md`). Keine neuen Farbpaletten, Schriften, Stilrichtungen oder Animationsbibliotheken einführen.
- **ui-ux-pro-max nur für Bedienbarkeit und Barrierefreiheit:** Kontrast, Tastaturbedienung, Beschriftungen, Touch-Ziele, Formulare und Fehlermeldungen, Responsive-Verhalten, Diagramm-Lesbarkeit. Nicht `--design-system`, `--persist` oder `--tokens` verwenden und keinen Ordner `design-system/` anlegen.
- **Vorhandene Bausteine wiederverwenden** (z. B. Anlagen-Rahmen mit Drag & Drop), statt Neues zu bauen.
- **grilling:** Bei umkehrbaren Schritten mit der empfohlenen Antwort weiterarbeiten und das offen sagen, statt auf jede Runde zu warten.
- **Hilfs-Agenten sparsam:** Skills dürfen Unteragenten nutzen, aber nur so viele wie die Aufgabe braucht. Nur Abo-Kontingent, nie Zusatzguthaben.
- **Berichte und HTML-Dateien** aus Skills (z. B. improve-codebase-architecture) in Projekt-Threads nach `/mnt/project-files/` legen, nicht nach `/tmp`.
- **Keine Zusatzkosten:** Skripte, die die Claude-API mit eigenem Schlüssel aufrufen (z. B. `mcp-builder/scripts/evaluation.py`), nicht ausführen.
- Antworten an Torsten auf Deutsch, Portaltexte in der Du-Form.
