#!/usr/bin/env bash
# Set up the webdron editor checkout that Foxy runs in.
#
# webdron is not vendored in this repository. It lives upstream at
# codeberg.org/ndr0n/webdron, and Foxy's support for it is a small patch
# series kept in patches/webdron/. This script clones upstream at the pinned
# base commit and applies that series, so the editor is reproducible without
# a fork and without vendoring a modified webdron.
#
# Usage:
#   tools/setup-webdron.sh [target-directory]     (default: ./webdron)
#
# After it finishes:
#   cd webdron && pnpm install && pnpm build:core && pnpm dev
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-${REPO_ROOT}/webdron}"
shopt -s nullglob
PATCH_DIR="${REPO_ROOT}/patches/webdron"
WEBDRON_URL="https://codeberg.org/ndr0n/webdron.git"
BASE_COMMIT="090786d03f26bf6550c0f076dab6ce08713d5098" # upstream master, 2026-11-23

if [[ "${TARGET}" != /* ]]; then
    TARGET="${PWD}/${TARGET}"
fi
TARGET_DIR="$(cd "$(dirname "${TARGET}")" 2>/dev/null && pwd || echo "$(dirname "${TARGET}")")"
TARGET="${TARGET_DIR}/$(basename "${TARGET}")"

if [[ ! -d "${PATCH_DIR}" ]]; then
    echo "error: ${PATCH_DIR} is missing — the Foxy patch series lives there" >&2
    exit 1
fi

if [[ -e "${TARGET}" ]]; then
    if [[ -d "${TARGET}/.git" ]]; then
        echo "error: ${TARGET} already exists and is a git checkout." >&2
        echo "       Move it aside (or delete it) and run this script again:" >&2
        echo "         mv ${TARGET} ${TARGET}.bak && tools/setup-webdron.sh" >&2
        exit 1
    fi
    if [[ -n "$(ls -A "${TARGET}" 2>/dev/null)" ]]; then
        echo "error: ${TARGET} exists and is not empty." >&2
        exit 1
    fi
    rmdir "${TARGET}" 2>/dev/null || true
fi

echo "==> cloning ${WEBDRON_URL}"
git clone --quiet "${WEBDRON_URL}" "${TARGET}"
git -C "${TARGET}" checkout --quiet "${BASE_COMMIT}"
echo "    base commit ${BASE_COMMIT}"

echo "==> applying the Foxy patch series"
# `git am` needs a committer identity. A machine that has one (the owner's)
# keeps it; a fresh CI runner does not, so give the checkout one of its own.
if ! git -C "${TARGET}" config user.email >/dev/null 2>&1; then
    echo "    no git identity here; using a local one for the patch commits"
    git -C "${TARGET}" config user.name "Foxy"
    git -C "${TARGET}" config user.email "foxy@localhost"
fi
for patch in "${PATCH_DIR}"/*.patch; do
    echo "    $(basename "${patch}")"
    git -C "${TARGET}" am --quiet --3way "${patch}"
done

echo "==> fetching webdron's own submodules"
git -C "${TARGET}" submodule update --init --recursive

echo
echo "webdron is ready at ${TARGET}"
echo "Next:"
echo "  cd ${TARGET#"${REPO_ROOT}/"} && pnpm install && pnpm build:core && pnpm dev"
echo
echo "The Foxy source is found through the '@foxy' alias, which defaults to"
echo "<repo>/src. Set FOXY_SRC to point somewhere else."
