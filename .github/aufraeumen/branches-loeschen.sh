#!/usr/bin/env bash
# Löscht die Branches aus einer oder mehreren Listen (.tsv: Branch, Commit) auf GitHub.
# Ein Branch wird nur gelöscht, wenn er noch auf dem geprüften Commit steht.
# Aufruf: bash branches-loeschen.sh erledigte-branches.tsv [ueberholte-branches.tsv]
set -u
ZIEL="${ZIEL:-https://github.com/lautor80/Homeprojekt.git}"
TMP=$(mktemp -d); mkdir "$TMP/leer"; (cd "$TMP/leer" && git init -q)
export MSYS_NO_PATHCONV=1   # Git Bash unter Windows: Branchnamen nicht als Pfade umschreiben
tail -q -n +2 "$@" | tr -d '\r' | cut -f1,2 | sort > "$TMP/soll"
git ls-remote --heads "$ZIEL" | sed 's#\trefs/heads/#\t#' | awk '{print $2"\t"$1}' | sort > "$TMP/live" 
[ -s "$TMP/live" ] || { echo "GitHub nicht erreichbar"; exit 1; }
comm -12 "$TMP/soll" "$TMP/live" | grep -v '^main	' > "$TMP/los"
echo "Zu löschen: $(wc -l < "$TMP/los")"
while :; do
  args=(); refs=()
  while IFS=$'\t' read -r b s && [ -n "$b" ]; do args+=("--force-with-lease=refs/heads/$b:$s"); refs+=(":refs/heads/$b"); [ ${#refs[@]} -ge 50 ] && break; done
  [ ${#refs[@]} -eq 0 ] && break
  (cd "$TMP/leer" && git push -q "${args[@]}" "$ZIEL" "${refs[@]}") || echo "Ein Teil dieses Pakets wurde nicht gelöscht (siehe oben)"
done < "$TMP/los"
echo "Noch auf GitHub: $(git ls-remote --heads "$ZIEL" | wc -l) Branches"
rm -rf "$TMP"
