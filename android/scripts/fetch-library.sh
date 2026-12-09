#!/usr/bin/env bash
# Fetches the shared login/billing library's Android part (private repo kitepon/login-billing, no NuGet feed)
# into android/.nuget-local, which android/nuget.config reads. Needs gh access to that repo. The package is never committed.
set -euo pipefail
VERSION=0.31.1
SHA256=1ea4f49503fe3e82654259209599c23ef4b8c0eceea610aadc4498b231f367b2
DIR="$(cd "$(dirname "$0")/.." && pwd)/.nuget-local"
FILE="Kitepon.LoginBilling.Android.$VERSION.nupkg"
mkdir -p "$DIR"
if [ ! -f "$DIR/$FILE" ]; then
  gh release download "v$VERSION" -R kitepon/login-billing -p "$FILE" -D "$DIR"
fi
echo "$SHA256  $DIR/$FILE" | sha256sum -c -
