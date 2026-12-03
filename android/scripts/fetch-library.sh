#!/usr/bin/env bash
# Fetches the shared login/billing library's Android part (private repo kitepon/login-billing, no NuGet feed)
# into android/.nuget-local, which android/nuget.config reads. Needs gh access to that repo. The package is never committed.
set -euo pipefail
VERSION=0.29.5
SHA256=c31f7b47b8b656a6be5d0b915504750c16e52bc424e9aac5a230264b430efd70
DIR="$(cd "$(dirname "$0")/.." && pwd)/.nuget-local"
FILE="Kitepon.LoginBilling.Android.$VERSION.nupkg"
mkdir -p "$DIR"
if [ ! -f "$DIR/$FILE" ]; then
  gh release download "v$VERSION" -R kitepon/login-billing -p "$FILE" -D "$DIR"
fi
echo "$SHA256  $DIR/$FILE" | sha256sum -c -
