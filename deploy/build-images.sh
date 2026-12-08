#!/usr/bin/env bash
# Sumgrey Data — build every Docker image locally (tags: sumgrey/<service>:<version>).
#
# Usage:
#   bash deploy/build-images.sh                 # build all images from source
#   bash deploy/build-images.sh web meta        # build only some images
#   SG_VERSION=0.1.1 bash deploy/build-images.sh
#
# Images: postgres temporal meta auth exporter web backend (backend = control-api + data-api)
# The first build downloads dependencies and takes a while (the web image ~15-30 min).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${SG_VERSION:-0.1.0}"
ALL=(postgres temporal meta auth exporter web backend)
TARGETS=("$@")
[ ${#TARGETS[@]} -eq 0 ] && TARGETS=("${ALL[@]}")

build() {
  local name="$1"
  shift
  echo ""
  echo "==> sumgrey/${name}:${VERSION}"
  docker build -t "sumgrey/${name}:${VERSION}" "$@"
}

for target in "${TARGETS[@]}"; do
  case "${target}" in
    postgres) build postgres -f "${ROOT}/deploy/postgres/dockerfile" "${ROOT}/deploy/postgres" ;;
    temporal) build temporal -f "${ROOT}/deploy/temporal/dockerfile" "${ROOT}/deploy/temporal" ;;
    meta) build meta "${ROOT}/services/meta" ;;
    auth) build auth "${ROOT}/services/auth" ;;
    exporter) build exporter "${ROOT}/services/exporter" ;;
    web) build web "${ROOT}/apps/web" ;;
    backend)
      echo ""
      echo "==> sumgrey/control-api:${VERSION} + sumgrey/data-api:${VERSION}"
      bash "${ROOT}/services/backend/docker_build/run-project-bake" \
        --set "dl_control_api.tags=sumgrey/control-api:${VERSION}" \
        --set "dl_data_api.tags=sumgrey/data-api:${VERSION}" \
        --load dl_control_api dl_data_api
      ;;
    *)
      echo "Unknown image: ${target} (expected: ${ALL[*]})" >&2
      exit 1
      ;;
  esac
done

echo ""
echo "Done. Start with: docker compose -f deploy/compose/docker-compose.yml up -d"
