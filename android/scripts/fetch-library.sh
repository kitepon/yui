#!/usr/bin/env bash
# Fetches the shared login/billing library's Android part (private repo kitepon/login-billing, no NuGet feed)
# into android/.nuget-local, which android/nuget.config reads. Needs gh access to that repo. The package is never committed.
set -euo pipefail
VERSION=0.31.8
SHA256=cfbe27fef5abd4b65a3d9ccf1d7c642588d23025dadd99ab635d8f0a8735c22e
DIR="$(cd "$(dirname "$0")/.." && pwd)/.nuget-local"
FILE="Kitepon.LoginBilling.Android.$VERSION.nupkg"
mkdir -p "$DIR"
if [ ! -f "$DIR/$FILE" ]; then
  gh release download "v$VERSION" -R kitepon/login-billing -p "$FILE" -D "$DIR"
fi
echo "$SHA256  $DIR/$FILE" | sha256sum -c -
