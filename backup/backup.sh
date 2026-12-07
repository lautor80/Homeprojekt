#!/bin/sh
# Datenbank-Backup mit pg_dump (Custom-Format, komprimiert) und Aufbewahrungsrotation.
#   backup.sh now   -> sofort ein Backup
#   backup.sh loop  -> täglich um BACKUP_TIME (Container-Modus)
set -eu
DIR=${BACKUP_ZIEL:-/backups}   # BACKUP_ZIEL nur für Tests
KEEP=${BACKUP_KEEP_DAYS:-30}

# Prüfung der fertigen Sicherung: pg_restore liest das Inhaltsverzeichnis – scheitert bei abgeschnittenen oder beschädigten Dateien
dump_lesbar() {
  [ -s "$1" ] && pg_restore --list "$1" >/dev/null 2>&1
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
  # Paperless-Datenbank mitsichern, wenn Paperless im selben Stack läuft (Dokumente selbst: Ordner PAPERLESS_PFAD/media)
  if [ -n "${PAPERLESS_DB_PASSWORD:-}" ] && pg_isready -q -h paperless-db -U paperless -d paperless 2>/dev/null; then
    pf="$DIR/paperless_${ts}.dump"
    if PGPASSWORD="$PAPERLESS_DB_PASSWORD" pg_dump -Fc -h paperless-db -U paperless -d paperless -f "$pf.tmp" && dump_lesbar "$pf.tmp" && mv "$pf.tmp" "$pf"; then
      echo "$(date '+%F %T') Backup erstellt: $(basename "$pf") ($(du -h "$pf" | cut -f1))"
    else
      rm -f "$pf.tmp"; echo "Paperless-Backup FEHLGESCHLAGEN"
    fi
  fi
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
