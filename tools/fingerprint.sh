#!/bin/bash
# Liquid Stats workflow helper: one hash of everything that goes into the APK (code, build files, version, app logo).
# Same hash as the published build = nothing to rebuild.
set -euo pipefail
{
  git ls-files -z -- app settings.gradle build.gradle gradle.properties version.txt | tr '\0' '\n'
  ls app-logo-pic/latest.json 2>/dev/null || true
} | LC_ALL=C sort | while IFS= read -r f; do [ -f "$f" ] && { printf '%s\n' "$f"; cat "$f"; }; done | sha256sum | cut -c1-16
