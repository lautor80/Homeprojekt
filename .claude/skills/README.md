# Projekt-Skills für Claude

Diese Skills gelten in jeder Claude-Sitzung, die dieses Repo öffnet (auch in den Threads des Projekts "TCO portal").

## Herkunft

Übernommen am 22.12.2026 aus [mattpocock/skills](https://github.com/mattpocock/skills) (MIT-Lizenz),
Stand Commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb`, mit `npx skills@latest add mattpocock/skills -a claude-code --copy`.
`skills-lock.json` im Repo-Wurzelverzeichnis hält Quelle und Commit je Skill fest. Die Dateien sind unverändert.

## Übernommen

| Skill | Aufruf | Wofür |
|---|---|---|
| grill-me / grilling | `/grill-me`, oder "grill mich" | Claude fragt eine Anforderung in Runden ab, mit Empfehlung je Frage, bevor gebaut wird |
| grill-with-docs | `/grill-with-docs` | wie grill-me, schreibt dabei Fachbegriffe in `GLOSSARY.md` und Grundsatzentscheidungen als ADR nach `docs/adr/` |
| domain-modeling | automatisch | pflegt `GLOSSARY.md` (Vereinssprache: Beleg, Hallenabo, Ressort …) und ADRs |
| diagnosing-bugs | automatisch bei "Fehler", "geht nicht", "langsam" | feste Fehlersuche: erst reproduzierbarer Test, dann Hypothesen, dann Fix mit Regressionstest |
| tdd | automatisch bei "test-first" | Test zuerst, eine Scheibe nach der anderen |
| codebase-design | automatisch | Begriffe für gute Modulschnitte (tiefe Module, Seams) |
| improve-codebase-architecture | `/improve-codebase-architecture` | sucht Umbau-Kandidaten im Code und zeigt sie als HTML-Bericht |
| prototype | automatisch | Wegwerf-Prototyp für eine Logik- oder Oberflächenfrage |
| writing-for-agents | automatisch beim Bearbeiten von Skills/CLAUDE.md | Regeln, wie man Anweisungen für Claude schreibt |

## Bewusst weggelassen

- `code-review`: gleichnamiger eingebauter Skill `/code-review` existiert schon.
- `to-spec`, `to-tickets`, `triage`, `wayfinder`, `implement`, `implement-spec`, `setup-matt-pocock-skills`: Ticket-Ablauf über GitHub-Issues mit eigenen Labels und vielen parallelen Unteragenten (teuer); bräuchte vorher eine Einrichtung.
- `research`: startet Hintergrund-Agenten (Verbrauch).
- `pr`: eigene PR-Vorlage auf Englisch, würde die bisherigen PR-Texte ändern.
- `handoff`, `teach`, `to-questionnaire`, `wait-what`, `retro`, `ask-matt`, `wizard`: kaum Nutzen in den Projekt-Threads.
- `git-guardrails-claude-code` (misc): blockiert `git push` per Hook und würde den Ablauf PR → Merge stoppen.

## Hinweise für Threads

- Antworten bleiben auf Deutsch, auch wenn die Skills englisch sind.
- `grilling` sagt "erst handeln, wenn der Nutzer bestätigt". In Threads gilt weiter: bei umkehrbaren Schritten mit der empfohlenen Antwort weiterarbeiten und das sagen.
- `improve-codebase-architecture` schreibt den Bericht nach `/tmp`; in Threads stattdessen nach `/mnt/project-files/` legen und anhängen.

## Aktualisieren

`npx skills@latest update` im Repo, danach die Änderungen im Diff lesen, bevor sie gemergt werden (fremde Anweisungen).
