#!/bin/sh
# Fetch the parts of the GCS master library this site uses into .cache/
# (sparse, shallow clone), then rebuild data/*.json from it.
set -e
cd "$(dirname "$0")/.."
if [ ! -d .cache/gcs_master_library ]; then
  mkdir -p .cache
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/richardwilkes/gcs_master_library .cache/gcs_master_library
fi
git -C .cache/gcs_master_library sparse-checkout set --no-cone \
  "/Library/Basic Set/" "/Library/Magic/" "/Library/Dungeon Fantasy/Dungeon Fantasy 1/" \
  "/Library/Power Ups/" "/Library/Thaumatology/" "/LICENSE*" "/README*"
git -C .cache/gcs_master_library pull -q --depth 1 || true
python3 -I tools/build_data.py .cache/gcs_master_library data
