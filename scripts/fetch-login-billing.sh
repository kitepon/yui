#!/bin/sh
# Puts the pinned @kitepon/login-billing server part into node_modules for the hosted image.
# The package is private (no npm feed): the release asset is fetched with gh and checked against the pin.
# One version for the server and both apps (docs/hosted-apps.md); change both lines together.
set -eu
VERSION=0.31.8
SHA256=fa9b08285e087b8732295c487465252e60937706b5b541f8238c1aaccd7022ad

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
DEST="$ROOT/node_modules/@kitepon/login-billing"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

gh release download "v$VERSION" -R kitepon/login-billing -p "kitepon-login-billing-$VERSION.tgz" -D "$TMP"
echo "$SHA256  $TMP/kitepon-login-billing-$VERSION.tgz" | sha256sum -c -
tar -xzf "$TMP/kitepon-login-billing-$VERSION.tgz" -C "$TMP"
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$TMP/package" "$DEST"
echo "[login-billing] $VERSION -> $DEST"
