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
| codebase-design | automatisch | Begriffe für gute Modulschnitte (tiefe Module, Seams) |
| improve-codebase-architecture | `/improve-codebase-architecture` | sucht Umbau-Kandidaten im Code und zeigt sie als HTML-Bericht |
| prototype | automatisch | Wegwerf-Prototyp für eine Logik- oder Oberflächenfrage |

## superpowers (ganzes Plugin, seit 22.12.2026)

Torsten hat am 22.12.2026 das ganze Plugin `superpowers@claude-plugins-official` (obra/superpowers) für alle Threads gewählt, in Kenntnis der Nachteile (Freigabe-Sperre bei brainstorming, mehr Verbrauch durch Hilfs-Agenten).

- Aktiviert in `.claude/settings.json`. Claude Code auf einem PC bietet es beim Öffnen des Repos an. In Cloud-Threads lädt dieser Eintrag allein das Plugin nicht (getestet 22.12.2026). Dafür müsste im Setup-Skript der Cloud-Umgebung stehen: `claude plugin marketplace add anthropics/claude-plugins-official || true` und `claude plugin install superpowers@claude-plugins-official --scope user || true`. Torsten hat das Eintragen durch Claude am 22.12. abgelehnt.
- Es bringt einen Start-Hook (`using-superpowers`), der vor jeder Antwort nach passenden Skills suchen lässt, und 14 weitere Skills: brainstorming, writing-plans, executing-plans, subagent-driven-development, dispatching-parallel-agents, test-driven-development, systematic-debugging, verification-before-completion, requesting-code-review, receiving-code-review, using-git-worktrees, finishing-a-development-branch, writing-skills, diagnosing-superpowers.
- Dopplungen (`diagnosing-bugs` = systematic-debugging, `tdd` = test-driven-development, `writing-for-agents` = writing-skills, `verification-before-completion`, `receiving-code-review`) bleiben vorerst im Repo, solange superpowers in Cloud-Threads nicht lädt. Sobald es lädt, diese fünf Ordner löschen.
- Wie die Freigabe-Sperre von brainstorming mit den Threads zusammenspielt, regelt `CLAUDE.md`.

## Zusätzlich aus example-skills (anthropics/skills)

Aus dem Plugin `example-skills@anthropic-agent-skills` (Commit `c82f95bc9d46711013adb11f692bcd915f559ce0`) nur zwei Skills, unverändert:

| Skill | Aufruf | Wofür |
|---|---|---|
| webapp-testing | automatisch | Portal lokal starten und mit Playwright durchklicken, Screenshots, Browser-Konsole lesen |
| mcp-builder | automatisch | Anleitung für MCP-Server, z. B. den Portal-Zugang für Claude (Transport nur lesend) |

Achtung: `mcp-builder/scripts/evaluation.py` ruft die Claude-API mit eigenem API-Schlüssel auf und kostet extra. Nicht ohne Torstens Zustimmung ausführen.

Nicht übernommen: `skill-creator`, `brand-guidelines` (über Torstens Konto ohnehin da; brand-guidelines ist Anthropic-Design und passt nicht zum TCO), `frontend-design` (drängt zu eigenwilligem Design, widerspricht dem einheitlichen Portal-Look), `algorithmic-art`, `canvas-design`, `theme-factory`, `slack-gif-creator`, `internal-comms`, `doc-coauthoring`, `web-artifacts-builder` (kein Bezug zum Portal).

## Zusätzlich aus ui-ux-pro-max-skill (nextlevelbuilder)

Aus [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (MIT, Commit `1752d28c14474ef8e2240e8732898e0fe8de7c71`) nur `ui-ux-pro-max`, unverändert. Lokale Datenbank mit UX-Regeln (Barrierefreiheit, Touch, Formulare, Responsive, Diagramme) und einem Python-Suchskript ohne Netzaufrufe.

**Begrenzt** durch `CLAUDE.md`: nur Bedienbarkeit und Barrierefreiheit, keine eigenen Farben, Schriften oder Stile (der Skill würde sonst für neue Seiten ein komplettes Designsystem erzeugen).

Nicht übernommen: `design`, `design-system`, `ui-styling`, `brand`, `banner-design`, `slides` aus demselben Repo (Branding, Tailwind/shadcn-Styling, Banner, Folien; passt nicht zu UI5 und dem Vereinslayout).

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
