#!/bin/sh
# The DoodleOS SDK for Mac and Linux. Makes a small folder of its own and one command, doodle-sdk. No administrator
# password, nothing outside your home folder.
#
#   curl -fsSL %%DEV%%/sdk/install.sh | sh                      install, or update
#   curl -fsSL %%DEV%%/sdk/install.sh | sh -s -- --uninstall    remove it (your apps and your developer key stay)
#
# Needs Python 3.9 or newer. DOODLE_SDK_NO_PATH=1 leaves your shell's startup file alone.
# (website/publish-site.sh fills in the version and its checksum.)
set -eu

main() {
  URL="${DOODLE_SDK_URL:-%%DEV%%/sdk}"
  WHEEL="%%SDK_WHEEL%%"
  SHA="%%SDK_SHA%%"
  ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/doodle-sdk"
  BIN="$HOME/.local/bin"
  MARK="# added by the DoodleOS SDK"

  case "${1:-}" in
    '') ;;
    --uninstall) uninstall; return ;;
    *) die "unknown option: $1 (there's only --uninstall)" ;;
  esac
  [ "$(id -u)" != 0 ] || [ -n "${DOODLE_SDK_ROOT_OK:-}" ] || die "run this as yourself, without sudo."
  if command -v doodle-run >/dev/null 2>&1; then
    echo "This is DoodleOS: doodle-sdk is already here, and updates with the system. Try: doodle-sdk new hello"
    return
  fi
  case "$(uname -s)" in
    Darwin|Linux) ;;
    *) die "this script is for Mac and Linux. On Windows, in PowerShell:  irm %%DEV%%/sdk/install.ps1 | iex" ;;
  esac

  find_python
  if ! "$PY" -c 'import ensurepip, venv' >/dev/null 2>&1; then
    if command -v apt >/dev/null 2>&1; then
      die "Python is missing its venv part. Install it and run this again:  sudo apt install python3-venv"
    fi
    die "Python is missing its venv or ensurepip part. Install it with your system's package manager and run this again."
  fi
  mkdir -p "$ROOT" "$BIN"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' INT TERM
  echo "Downloading the DoodleOS SDK…"
  get "$URL/$WHEEL" "$tmp/$WHEEL" || die "couldn't download it. Check the internet connection and try again."
  got=$("$PY" -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$tmp/$WHEEL")
  [ "$got" = "$SHA" ] || die "the download doesn't match its checksum, so it wasn't installed. Try again in a few minutes."

  echo "Installing…"
  env="$ROOT/env-$$"
  if ! "$PY" -m venv "$env" >"$tmp/log" 2>&1; then
    rm -rf "$env"
    cat "$tmp/log" >&2; die "Python couldn't make a folder for the SDK (see above)."
  fi
  if ! "$env/bin/python" -m pip install --quiet --disable-pip-version-check --only-binary :all: "$tmp/$WHEEL" >"$tmp/log" 2>&1; then
    rm -rf "$env"
    cat "$tmp/log" >&2; die "couldn't install it (see above). What you had before, if anything, still works."
  fi
  "$env/bin/doodle-sdk" --version >/dev/null || { rm -rf "$env"; die "it doesn't start on this computer."; }
  ln -sf "$env/bin/doodle-sdk" "$BIN/doodle-sdk"
  for old in "$ROOT"/env-*; do [ "$old" = "$env" ] || rm -rf "$old"; done

  echo "Installed $("$BIN/doodle-sdk" --version)."
  add_path
  echo
  echo "  doodle-sdk new hello"
  echo "  doodle-sdk run hello"
  echo
  echo "Guide: %%DEV%%"
}

die() { echo "doodle-sdk install: $*" >&2; exit 1; }

get() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$1"
  else die "needs curl or wget"; fi
}

find_python() {
  PY=
  # Apple's /usr/bin/python3 only works once the Command Line Tools are there; before that it opens a dialog.
  skip=
  [ "$(uname -s)" = Darwin ] && ! xcode-select -p >/dev/null 2>&1 && skip=/usr/bin/python3
  for c in python3 python3.14 python3.13 python3.12 python3.11 python3.10 python3.9 \
           /opt/homebrew/bin/python3 /usr/local/bin/python3 /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
    p=$(command -v "$c" 2>/dev/null) || continue
    [ "$p" != "$skip" ] || continue
    if "$p" -c 'import sys; sys.exit(sys.version_info < (3, 9))' >/dev/null 2>&1; then PY=$p; return; fi
  done
  if [ "$(uname -s)" = Darwin ]; then
    die "needs Python 3.9 or newer. Get it from https://www.python.org/downloads/ (or run: xcode-select --install), then run this again."
  elif command -v apt >/dev/null 2>&1; then
    die "needs Python 3.9 or newer:  sudo apt install python3 python3-venv   then run this again."
  else
    die "needs Python 3.9 or newer. Install python3 with your system's package manager, then run this again."
  fi
}

startup_file() {
  case "${SHELL##*/}" in
    zsh) echo "${ZDOTDIR:-$HOME}/.zshrc" ;;
    bash) if [ "$(uname -s)" = Darwin ]; then echo "$HOME/.bash_profile"; else echo "$HOME/.bashrc"; fi ;;
    fish) echo "${XDG_CONFIG_HOME:-$HOME/.config}/fish/conf.d/doodle-sdk.fish" ;;
    *) echo "$HOME/.profile" ;;
  esac
}

add_path() {
  case ":$PATH:" in *":$BIN:"*) return ;; esac
  line="export PATH=\"\$HOME/.local/bin:\$PATH\""
  [ "${SHELL##*/}" = fish ] && line="fish_add_path \"\$HOME/.local/bin\""
  if [ -n "${DOODLE_SDK_NO_PATH:-}" ]; then
    echo "Add this to your shell's startup file:  $line"
    return
  fi
  f=$(startup_file)
  mkdir -p "$(dirname "$f")"
  grep -qsF "$MARK" "$f" || printf '\n%s  %s\n' "$line" "$MARK" >> "$f"
  echo "Added ~/.local/bin to your PATH in $f. Open a new terminal window, or run this in this one:"
  echo "  $line"
}

uninstall() {
  rm -rf "$ROOT"
  if [ -L "$BIN/doodle-sdk" ]; then rm -f "$BIN/doodle-sdk"; fi
  f=$(startup_file)
  if grep -qsF "$MARK" "$f"; then
    t=$(mktemp); grep -vF "$MARK" "$f" > "$t" || true
    cat "$t" > "$f"; rm -f "$t"       # keeps the file's own permissions, and a link stays a link
    [ -s "$f" ] || [ "${SHELL##*/}" != fish ] || rm -f "$f"
  fi
  echo "Removed the DoodleOS SDK. Your apps are untouched, and so is your developer key in ~/.config/doodle/developer."
}

main "$@"
