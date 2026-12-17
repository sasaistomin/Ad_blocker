#!/usr/bin/env sh
# Ad Blocker — установка через терминал (macOS, Linux).
#
#   curl -fsSL https://raw.githubusercontent.com/sasaistomin/Ad_blocker/main/install.sh | sh
#
# Параметры передаются после «sh -s --»:
#   curl -fsSL .../install.sh | sh -s -- --run
#
#   --dir ПУТЬ     куда ставить (по умолчанию ~/.ad-blocker или $AD_BLOCKER_DIR)
#   --ref ВЕТКА    ветка или тег на GitHub (по умолчанию последний релиз, иначе main)
#   --source       не брать подписанный .xpi из релиза, всегда собирать из исходников
#   --run          сразу запустить Firefox с расширением (нужен Node.js: npx web-ext run)
#   --uninstall    удалить скачанные файлы
#   -h, --help     эта справка
#
# Повторный запуск обновляет расширение до свежей версии.
set -eu

REPO="sasaistomin/Ad_blocker"
DIR="${AD_BLOCKER_DIR:-${BOLERFORAD_DIR:-$HOME/.ad-blocker}}"
REF=""
SOURCE_ONLY=0
RUN=0
UNINSTALL=0

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mОшибка:\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Ad Blocker — установка через терминал (macOS, Linux)

  curl -fsSL https://raw.githubusercontent.com/sasaistomin/Ad_blocker/main/install.sh | sh
  curl -fsSL .../install.sh | sh -s -- [параметры]

  --dir ПУТЬ     куда ставить (по умолчанию ~/.ad-blocker или $AD_BLOCKER_DIR)
  --ref ВЕТКА    ветка или тег на GitHub (по умолчанию последний релиз, иначе main)
  --source       не брать подписанный .xpi из релиза, всегда собирать из исходников
  --run          сразу запустить Firefox с расширением (нужен Node.js)
  --uninstall    удалить скачанные файлы
  -h, --help     эта справка
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir)       [ $# -ge 2 ] || die "--dir требует путь"; DIR="$2"; shift 2 ;;
    --ref)       [ $# -ge 2 ] || die "--ref требует ветку или тег"; REF="$2"; shift 2 ;;
    --source)    SOURCE_ONLY=1; shift ;;
    --run)       RUN=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help)   usage; exit 0 ;;
    *)           die "неизвестный параметр: $1 (см. --help)" ;;
  esac
done

case "$DIR" in
  ""|"/"|"$HOME") die "небезопасный каталог установки: '$DIR'" ;;
esac

if [ "$UNINSTALL" -eq 1 ]; then
  if [ -d "$DIR" ]; then
    rm -rf "$DIR"
    say "Удалено: $DIR"
  else
    say "Нечего удалять: $DIR не существует"
  fi
  say "Само расширение удалите в Firefox: about:addons → Ad Blocker → «Удалить»."
  exit 0
fi

# ---------------------------------------------------------------- загрузка
if command -v curl >/dev/null 2>&1; then
  fetch()      { curl -fsSL "$1" -o "$2"; }
  fetch_text() { curl -fsSL "$1"; }
elif command -v wget >/dev/null 2>&1; then
  fetch()      { wget -q "$1" -O "$2"; }
  fetch_text() { wget -q "$1" -O -; }
else
  die "нужен curl или wget"
fi
command -v tar >/dev/null 2>&1 || die "нужен tar"

TMP=$(mktemp -d 2>/dev/null || mktemp -d -t ad-blocker)
trap 'rm -rf "$TMP"' EXIT INT TERM

mkdir -p "$DIR"

# Подписанный .xpi из последнего релиза ставится в обычный Firefox навсегда.
SIGNED_XPI=""
if [ -z "$REF" ] && [ "$SOURCE_ONLY" -eq 0 ]; then
  RELEASE_JSON=$(fetch_text "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null || true)
  if [ -n "$RELEASE_JSON" ]; then
    XPI_URL=$(printf '%s\n' "$RELEASE_JSON" \
      | sed -n 's/.*"browser_download_url": *"\([^"]*\.xpi\)".*/\1/p' | head -n 1)
    TAG=$(printf '%s\n' "$RELEASE_JSON" \
      | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
    if [ -n "$XPI_URL" ]; then
      say "Скачиваю подписанный релиз ${TAG:-latest}…"
      SIGNED_XPI="$DIR/$(basename "$XPI_URL")"
      fetch "$XPI_URL" "$TMP/release.xpi" || die "не удалось скачать $XPI_URL"
      mv "$TMP/release.xpi" "$SIGNED_XPI"
    fi
    if [ -n "$TAG" ]; then REF="$TAG"; fi
  fi
fi
[ -n "$REF" ] || REF="main"

# Исходники нужны всегда: для about:debugging и для «--run».
say "Скачиваю исходники ($REF)…"
ARCHIVE="$TMP/src.tar.gz"
fetch "https://codeload.github.com/$REPO/tar.gz/$REF" "$ARCHIVE" \
  || die "не удалось скачать $REPO@$REF (проверьте интернет и имя ветки/тега)"

mkdir -p "$TMP/src"
tar -xzf "$ARCHIVE" -C "$TMP/src" --strip-components=1
[ -f "$TMP/src/manifest.json" ] || die "в архиве нет manifest.json"

rm -rf "$DIR/src"
mv "$TMP/src" "$DIR/src"
SRC="$DIR/src"

VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$SRC/manifest.json" | head -n 1)

# ---------------------------------------------------------------- сборка .xpi
XPI="$DIR/ad-blocker-${VERSION}-unsigned.xpi"
rm -f "$DIR"/ad-blocker-*-unsigned.xpi
PARTS="manifest.json background common content icons pages popup"
if command -v zip >/dev/null 2>&1; then
  (cd "$SRC" && zip -r -q -X "$XPI" $PARTS -x '*.DS_Store')
elif command -v python3 >/dev/null 2>&1; then
  (cd "$SRC" && python3 -I -m zipfile -c "$XPI" $PARTS)
else
  warn "нет zip и python3: .xpi не собран (для about:debugging он и не нужен)"
  XPI=""
fi

say "Ad Blocker $VERSION скачан в $DIR"

# ---------------------------------------------------------------- запуск
if [ "$RUN" -eq 1 ]; then
  command -v npx >/dev/null 2>&1 || die "для --run нужен Node.js (npx). Установите его или подключите расширение вручную, как описано ниже."
  say "Запускаю Firefox с расширением (закройте окно, чтобы выйти)…"
  exec npx --yes web-ext run --source-dir "$SRC"
fi

# Путь к manifest.json — в буфер обмена, чтобы вставить его в диалог выбора файла.
COPIED=""
for c in pbcopy wl-copy "xclip -selection clipboard" "xsel --clipboard --input"; do
  set -- $c
  if command -v "$1" >/dev/null 2>&1 && printf '%s' "$SRC/manifest.json" | $c 2>/dev/null; then
    COPIED=" (путь уже в буфере обмена)"
    break
  fi
done

cat <<EOF

Как подключить в Firefox:

  Временно, в любом Firefox (до перезапуска браузера):
    1. Откройте about:debugging#/runtime/this-firefox
    2. «Загрузить временное дополнение…» → выберите файл
       $SRC/manifest.json$COPIED
    На macOS в диалоге выбора файла нажмите Cmd+Shift+G и вставьте путь.

EOF

if [ -n "$SIGNED_XPI" ]; then
  cat <<EOF
  Навсегда, в обычном Firefox (подписанный релиз):
    перетащите в окно Firefox файл
    $SIGNED_XPI

EOF
fi

if [ -n "$XPI" ]; then
  cat <<EOF
  Навсегда, в Firefox Developer Edition / Nightly / ESR
  (about:config → xpinstall.signatures.required = false):
    about:addons → ⚙ → «Установить дополнение из файла…» →
    $XPI

EOF
fi

cat <<EOF
  Одной командой (нужен Node.js), Firefox откроется с расширением:
    curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | sh -s -- --run

Обновить: запустите эту же команду ещё раз.
Удалить файлы: curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | sh -s -- --uninstall
EOF
