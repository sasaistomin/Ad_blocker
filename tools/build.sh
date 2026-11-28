#!/usr/bin/env sh
# Собирает расширение в dist/bolerforad-<версия>.xpi (обычный zip с manifest.json в корне).
# Использование: sh tools/build.sh
set -eu

cd "$(dirname "$0")/.."

VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -n 1)
OUT="dist/bolerforad-${VERSION}.xpi"

node --test tests/unit.test.js tests/smoke.test.js tests/sanity.test.js tests/regression.test.js tests/security.test.js

mkdir -p dist
rm -f "$OUT"
zip -r -q -X "$OUT" \
  manifest.json \
  background common content icons pages popup \
  -x '*.DS_Store'

echo "Готово: $OUT"
