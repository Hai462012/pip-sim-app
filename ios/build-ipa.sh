#!/bin/bash
# Builds an unsigned DEVHAI.ipa. Needs macOS with Xcode, Node.js 18+ and XcodeGen (brew install xcodegen)
set -euo pipefail
cd "$(dirname "$0")/.."
node tools/build.mjs
mkdir -p ios/web
cp -R dist/. ios/web/
cd ios
xcodegen generate
xcodebuild -project DEVHAI.xcodeproj -scheme DEVHAI -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
STAGE="$(mktemp -d)"
mkdir "$STAGE/Payload"
cp -R build/Build/Products/Release-iphoneos/DEVHAI.app "$STAGE/Payload/"
test -f "$STAGE/Payload/DEVHAI.app/web/index.html"
OUT="$PWD/DEVHAI-unsigned.ipa"
(cd "$STAGE" && zip -qry "$STAGE/app.zip" Payload)
mv "$STAGE/app.zip" "$OUT"
ls -lh "$OUT"
