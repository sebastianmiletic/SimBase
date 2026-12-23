#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
git submodule update --init --recursive
if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required: https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi
uv sync --directory "$root/vendor/topology-agent"
echo "Topology Agent 3D backend ready. Start SimBase with: simbase (or npm run simbase)"
