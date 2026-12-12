#!/usr/bin/env bash
# Fetches the shared login/billing library's Android part (private repo kitepon/login-billing, no NuGet feed)
# into android/.nuget-local, which android/nuget.config reads. Needs gh access to that repo. The package is never committed.
set -euo pipefail
VERSION=0.31.2
SHA256=ba4645ccb403a842f5e8b6e6e14343e4fe51abc49e9c5c2903479467508b774f
DIR="$(cd "$(dirname "$0")/.." && pwd)/.nuget-local"
FILE="Kitepon.LoginBilling.Android.$VERSION.nupkg"
mkdir -p "$DIR"
if [ ! -f "$DIR/$FILE" ]; then
  gh release download "v$VERSION" -R kitepon/login-billing -p "$FILE" -D "$DIR"
fi
echo "$SHA256  $DIR/$FILE" | sha256sum -c -
