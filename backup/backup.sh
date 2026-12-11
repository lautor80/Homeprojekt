#!/bin/sh
# Datenbank-Backup mit pg_dump (Custom-Format, komprimiert) und Aufbewahrungsrotation.
#   backup.sh now   -> sofort ein Backup
#   backup.sh loop  -> täglich um BACKUP_TIME (Container-Modus)
set -eu
DIR=${BACKUP_ZIEL:-/backups}   # BACKUP_ZIEL nur für Tests
KEEP=${BACKUP_KEEP_DAYS:-30}
MEDIA=${PAPERLESS_MEDIA:-/paperless-media}   # Paperless-Ordner media (schreibgeschützt eingebunden), fehlt er: keine Dokumentensicherung

# Prüfung der fertigen Sicherung: pg_restore liest das Inhaltsverzeichnis – scheitert bei abgeschnittenen oder beschädigten Dateien
dump_lesbar() {
  [ -s "$1" ] && pg_restore --list "$1" >/dev/null 2>&1
}

# Paperless-Dokumente (media/documents: Originale, Archiv-PDFs, Vorschaubilder) als Tagesstand sichern.
# Jeder Tagesstand ist ein vollständiger Ordner, belegt aber nur für neue und geänderte Dateien Platz: unveränderte Dateien
# sind Hardlinks auf den Vortag. Kann das Ziel keine Hardlinks (z. B. manche Netzlaufwerke), wird ein einziger Stand fortgeschrieben.
sichere_dokumente() {
  [ -d "$MEDIA/documents" ] || return 0
  ziel="$DIR/paperless_dokumente"; neu="$ziel/$1"; tmp="$neu.tmp"
  mkdir -p "$ziel"; rm -rf "$ziel"/*.tmp
  vor=$(ls -1d "$ziel"/20* 2>/dev/null | tail -1); spiegel=""
  if [ -z "$vor" ]; then mkdir -p "$tmp"
  elif ! cp -al "$vor" "$tmp" 2>/dev/null; then
    rm -rf "$tmp"; echo "Hinweis: Sicherungsziel kann keine Hardlinks – Paperless-Dokumente werden als ein Stand fortgeschrieben"
    mv "$vor" "$tmp" && spiegel=$vor
  fi
  # Dateien, die es in Paperless nicht mehr gibt, entfallen auch im neuen Stand (der Vortag behält sie)
  (cd "$tmp" && find . -type f ! -name .stand) | while IFS= read -r f; do
    [ -e "$MEDIA/documents/$f" ] || rm -f "$tmp/$f"
  done
  # neue und geänderte Dateien (Größe oder Zeitstempel) kopieren; vorher den Hardlink lösen, damit der Vortag unverändert bleibt
  if (cd "$MEDIA/documents" && find . -type f) | while IFS= read -r f; do
       if [ ! -e "$tmp/$f" ] || [ "$(stat -c '%s %Y' "$MEDIA/documents/$f")" != "$(stat -c '%s %Y' "$tmp/$f")" ]; then
         mkdir -p "$(dirname "$tmp/$f")" && rm -f "$tmp/$f" && cp -p "$MEDIA/documents/$f" "$tmp/$f" || exit 1
       fi
     done
  then
    n=$( (cd "$tmp" && find . -type f ! -name .stand) | wc -l | tr -d ' ')
    rm -f "$tmp/.stand"   # Hardlink auf den Vortag lösen
    printf 'dateien=%s\ngroesse=%s\n' "$n" "$(du -sk "$tmp" | cut -f1)" > "$tmp/.stand"
    mv "$tmp" "$neu"
    echo "$(date '+%F %T') Paperless-Dokumente gesichert: paperless_dokumente/$1 ($n Dateien)"
    # Aufbewahrung wie bei den Datenbank-Sicherungen; der jüngste Stand bleibt immer
    grenze=$(date -d "@$(( $(date +%s) - KEEP * 86400 ))" +%Y%m%d)
    for d in "$ziel"/20*; do
      [ "$d" = "$neu" ] && continue
      [ "$(basename "$d" | cut -c1-10 | tr -d -)" -lt "$grenze" ] && rm -rf "$d" && echo "gelöscht: $d"
    done
    return 0
  fi
  # fortgeschriebener Stand: nicht verwerfen, sondern unter altem Namen zurücklegen (beim nächsten Lauf wird ergänzt)
  if [ -n "$spiegel" ]; then mv "$tmp" "$spiegel"; else rm -rf "$tmp"; fi
  echo "$(date '+%F %T') Sicherung der Paperless-Dokumente FEHLGESCHLAGEN"
  return 1
}

run_backup() {
  fehler=0
  ts=$(date +%Y-%m-%d_%H%M%S)
  file="$DIR/${PGDATABASE}_${ts}.dump"
  # erst prüfen, dann ablegen: eine Sicherung, deren Inhaltsverzeichnis sich nicht lesen lässt, ist keine (dump_lesbar)
  if pg_dump -Fc -f "$file.tmp" && dump_lesbar "$file.tmp" && mv "$file.tmp" "$file"; then
    echo "$(date '+%F %T') Backup erstellt und geprüft: $(basename "$file") ($(du -h "$file" | cut -f1))"
  else
    rm -f "$file.tmp"; fehler=1; echo "$(date '+%F %T') Backup FEHLGESCHLAGEN: Sicherung nicht geschrieben oder nicht lesbar"
  fi
  # Paperless-Datenbank mitsichern, wenn Paperless im selben Stack läuft (Dokumente: sichere_dokumente)
  if [ -n "${PAPERLESS_DB_PASSWORD:-}" ] && pg_isready -q -h paperless-db -U paperless -d paperless 2>/dev/null; then
    pf="$DIR/paperless_${ts}.dump"
    if PGPASSWORD="$PAPERLESS_DB_PASSWORD" pg_dump -Fc -h paperless-db -U paperless -d paperless -f "$pf.tmp" && dump_lesbar "$pf.tmp" && mv "$pf.tmp" "$pf"; then
      echo "$(date '+%F %T') Backup erstellt: $(basename "$pf") ($(du -h "$pf" | cut -f1))"
    else
      rm -f "$pf.tmp"; echo "Paperless-Backup FEHLGESCHLAGEN"
    fi
  fi
  sichere_dokumente "$ts" || fehler=1
  # alte Sicherungen nur aufräumen, wenn die neue gelungen ist – sonst bliebe nach einer Reihe von Fehlschlägen keine übrig
  if [ "$fehler" = 0 ]; then
    find "$DIR" -name "*.dump" -type f -mtime +"$KEEP" -print -delete | sed 's/^/gelöscht: /' || true
  fi
  return "$fehler"
}

mkdir -p "$DIR"
case "${1:-now}" in
  now) run_backup ;;
  loop)
    echo "Backup-Dienst aktiv: täglich um ${BACKUP_TIME:-02:30}, Aufbewahrung ${KEEP} Tage"
    last=""
    while true; do
      now=$(date +%H:%M)
      today=$(date +%F)
      if [ "$now" = "${BACKUP_TIME:-02:30}" ] && [ "$last" != "$today" ]; then
        run_backup || echo "Backup FEHLGESCHLAGEN"
        last=$today
      fi
      sleep 30
    done ;;
esac
