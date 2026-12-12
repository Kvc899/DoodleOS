#!/usr/bin/env bash
# Back up (or bring back) the DoodleOS release key: the key that signs every update. Without it no
# computer running DoodleOS will accept another update, so keep the backup somewhere safe and offline,
# such as a USB stick in a drawer, and keep the passphrase in your password manager.
#
#   packaging/backup-release-key.sh [OUT]       locks the key with a passphrase you choose and writes OUT
#                                               (default: ./doodleos-release-key-YYYY-MM-DD.backup),
#                                               then asks for the passphrase once more to prove it opens
#   packaging/backup-release-key.sh --check F   opens backup F and says whether it matches the key here
#   packaging/backup-release-key.sh --restore F puts the key from backup F back in ~/.config/doodleos-release
#
# Nothing is sent anywhere. The backup is a text file: AES-256 with a key stretched from the passphrase
# (PBKDF2, 600,000 rounds), so it opens with plain openssl on any computer, without this script:
#   sed '1,/^$/d' FILE | openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -a -A > secret-key.asc
set -euo pipefail

KEYDIR=${DOODLE_RELEASE_KEYS:-$HOME/.config/doodleos-release}
KEY=$KEYDIR/secret-key.asc
CIPHER=(-aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -a -A)
die() { echo "backup-release-key: $*" >&2; exit 1; }
command -v openssl >/dev/null || die "openssl is missing."

ask() {   # ask PROMPT -> passphrase on stdout, never echoed, never on a command line or on disk
  local p; IFS= read -rs -p "$1" p </dev/tty 2>/dev/tty || IFS= read -r p; echo >&2; printf '%s' "$p"
}
seal() { printf '%s\n' "$1" | openssl enc -e "${CIPHER[@]}" -salt -pass stdin -in "$2"; }
open_backup() {   # open_backup PASS FILE -> the key on stdout
  local body; body=$(sed '1,/^$/d' "$2")
  [ -n "$body" ] || die "$2 isn't a DoodleOS key backup."
  printf '%s\n' "$1" | openssl enc -d "${CIPHER[@]}" -pass stdin -in <(printf '%s\n' "$body") 2>/dev/null \
    || die "that passphrase doesn't open $2."
}
looks_like_key() { grep -q -- '-----BEGIN PGP PRIVATE KEY BLOCK-----' <<<"$1" && grep -q -- '-----END PGP PRIVATE KEY BLOCK-----' <<<"$1"; }

case "${1:-}" in
  --check|--restore)
    [ -s "${2:-}" ] || die "say which backup file: $0 $1 FILE"
    got=$(open_backup "$(ask 'Passphrase: ')" "$2")
    looks_like_key "$got" || die "$2 opened, but what's inside isn't a release key."
    if [ "$1" = --check ]; then
      if [ -s "$KEY" ] && [ "$got" = "$(cat "$KEY")" ]; then echo "The backup opens and matches the release key in $KEYDIR."
      elif [ -s "$KEY" ]; then die "the backup opens, but it holds a different key from the one in $KEYDIR."
      else echo "The backup opens and holds a release key. (There's no key in $KEYDIR to compare it with.)"; fi
      exit 0
    fi
    if [ -s "$KEY" ]; then
      [ "$got" = "$(cat "$KEY")" ] && { echo "That key is already in $KEYDIR."; exit 0; }
      die "$KEY already holds a different key; move it away first if you really mean to replace it."
    fi
    ( umask 077; mkdir -p "$KEYDIR"; printf '%s\n' "$got" > "$KEY" ); chmod 600 "$KEY"
    echo "Release key restored to $KEY. packaging/publish-updates.sh can sign updates again."
    exit 0 ;;
  -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  -*) die "unknown option $1 (try --help)" ;;
esac

[ -s "$KEY" ] || die "there's no release key in $KEYDIR to back up."
OUT=${1:-./doodleos-release-key-$(date +%F).backup}
[ ! -e "$OUT" ] || die "$OUT already exists; pick another name."

echo "Choose a passphrase for the backup (at least 12 characters). Store it in your password manager:"
p1=$(ask 'Passphrase: '); [ ${#p1} -ge 12 ] || die "that passphrase is too short; use at least 12 characters."
p2=$(ask 'Same again: '); [ "$p1" = "$p2" ] || die "the two passphrases don't match; nothing was written."

body=$(seal "$p1" "$KEY")
( umask 077
  { echo "DoodleOS release key backup, made $(date -u +'%Y-%m-%d %H:%M UTC'). Keep it offline and safe."
    echo "Open it with:  packaging/backup-release-key.sh --restore THIS-FILE"
    echo "or anywhere:   sed '1,/^\$/d' THIS-FILE | openssl enc -d ${CIPHER[*]} > secret-key.asc"
    echo
    printf '%s\n' "$body"; } > "$OUT" )
unset p1 p2

echo "Now type the passphrase once more, to prove you can open the backup:"
[ "$(open_backup "$(ask 'Passphrase: ')" "$OUT")" = "$(cat "$KEY")" ] || die "the backup didn't open to the same key; delete $OUT and try again."
echo "Backup written to $OUT and checked: it opens to the release key."
echo "Copy it to a USB stick or another offline place (not only this Mac), and keep the passphrase in your password manager."
