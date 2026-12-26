#!/bin/sh
# Fragt den API-Schlüssel verdeckt ab, prüft ihn beim Spielserver und speichert ihn in .env.
# Der Schlüssel erscheint weder auf dem Bildschirm noch im Befehlsverlauf oder in der Prozessliste.
cd "$(dirname "$0")" || exit 1
umask 077
trap 'stty echo 2>/dev/null' EXIT
trap 'exit 1' INT TERM
printf 'Paste your API key and press Enter (input stays hidden): '
stty -echo 2>/dev/null; IFS= read -r key; stty echo 2>/dev/null; echo
key=$(printf '%s' "$key" | tr -d '[:space:]')
case $key in
  '') echo 'Nothing entered, .env is unchanged.'; exit 1;;
  *[!A-Za-z0-9_-]*) echo 'That does not look like an API key, .env is unchanged.'; exit 1;;
esac
code=$(printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -s -o /dev/null -w '%{http_code}' -K - https://api.replicant.space/v1/accounts/me)
if [ "$code" != 200 ]; then echo "The server did not confirm the key (response $code), .env is unchanged."; exit 1; fi
tmp=$(mktemp .env.XXXXXX) || exit 1
[ -f .env ] && grep -v '^REPLICANT_API_KEY=' .env > "$tmp"
printf 'REPLICANT_API_KEY=%s\n' "$key" >> "$tmp"
chmod 600 "$tmp" && mv "$tmp" .env && echo 'Key checked and saved in .env.'
