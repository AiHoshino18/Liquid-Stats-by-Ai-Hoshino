#!/bin/bash
# Liquid Stats workflow helper: one hash of everything that goes into the APK (code, build files, version, app logo).
# Same hash as the published build = nothing to rebuild.
set -euo pipefail
{
  git ls-files -z -- app settings.gradle build.gradle gradle.properties version.txt | tr '\0' '\n' | LC_ALL=C sort | while IFS= read -r f; do [ -f "$f" ] && { printf '%s\n' "$f"; cat "$f"; }; done
  # the app logo: only WHICH picture it is (its name and content hash), not its "show again" stamp, so resending pictures never builds a new APK
  python3 -c "import json; d=json.load(open('app-logo-pic/latest.json')); print('logo', d.get('file'), d.get('sha'))" 2>/dev/null || true
} | sha256sum | cut -c1-16
