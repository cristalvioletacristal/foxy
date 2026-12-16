#!/usr/bin/env bash
# Build the editor (webdron with Foxy) as a static site, for GitHub Pages.
#
# Foxy is a plugin *inside* webdron — the changes webdron needs live in
# patches/webdron/ — so the deployable is a static build of the patched
# webdron website, not a Foxy application. The site is published from
# packages/website/.output/public.
#
# Usage:
#   tools/build-editor-pages.sh
#
# Environment:
#   WEBDRON_DIR         the webdron checkout to build (default: ./webdron)
#   OUT_DIR             where the static site is written (default: ./dist/pages)
#   NUXT_APP_BASE_URL   the path the site is served from (default: /foxy/)
#
# The build needs network access: the setup script clones webdron from
# codeberg.org, and pnpm install pulls the workspace from the npm registry.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEBDRON_DIR="${WEBDRON_DIR:-${REPO_ROOT}/webdron}"
OUT_DIR="${OUT_DIR:-${REPO_ROOT}/dist/pages}"
BASE_URL="${NUXT_APP_BASE_URL:-/foxy/}"

if [[ ! -d "${WEBDRON_DIR}" ]]; then
    echo "==> no webdron checkout at ${WEBDRON_DIR}; building one"
    "${REPO_ROOT}/tools/setup-webdron.sh" "${WEBDRON_DIR}"
fi

PLUGIN="${WEBDRON_DIR}/packages/website/plugins/foxy.client.js"
if [[ ! -f "${PLUGIN}" ]]; then
    echo "error: ${WEBDRON_DIR} is not a patched webdron checkout (it has no Foxy plugin)." >&2
    echo "       Move it aside and build it again:" >&2
    echo "         mv ${WEBDRON_DIR} ${WEBDRON_DIR}.bak && tools/setup-webdron.sh" >&2
    exit 1
fi

echo "==> installing the webdron workspace"
cd "${WEBDRON_DIR}"
pnpm install --frozen-lockfile

echo "==> building the static site (served from ${BASE_URL})"
# FOXY_SRC points the @foxy alias at this repository's source, so the two
# checkouts do not have to be nested. It can be set to build from a checkout
# somewhere else.
FOXY_SRC="${FOXY_SRC:-${REPO_ROOT}/src}" NUXT_APP_BASE_URL="${BASE_URL}" pnpm build:website

SITE="${WEBDRON_DIR}/packages/website/.output/public"
if [[ ! -f "${SITE}/index.html" ]]; then
    echo "error: the build produced no ${SITE}/index.html" >&2
    exit 1
fi

echo "==> copying the site to ${OUT_DIR}"
# Start from an empty directory: a build that renames an asset would otherwise
# leave the old one behind, and the published tree would carry files no page
# asks for.
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"
cp -r "${SITE}/." "${OUT_DIR}/"

# GitHub Pages runs Jekyll over a branch deployment, and Jekyll ignores every
# directory whose name starts with an underscore — which is where the built
# assets live (_nuxt). Without this marker the page is served and every
# script and stylesheet under it 404s.
touch "${OUT_DIR}/.nojekyll"

echo
echo "The site is in ${OUT_DIR}."
echo "Preview it with:"
echo "  python3 -m http.server --directory ${OUT_DIR} 8080"
echo "and open http://localhost:8080/foxy/"
