#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd "$(dirname "$0")/.." && pwd)
cd "$repo_dir"
build_dir=$(mktemp -d /tmp/mudsh-web-guest.XXXXXX)
trap 'rm -rf "$build_dir"' EXIT

alpine=alpine-minirootfs-3.23.8-aarch64.tar.gz
erofs=erofs-utils-1.9.4.tar.gz
curl -fsSL --retry 2 "https://dl-cdn.alpinelinux.org/alpine/v3.23/releases/aarch64/$alpine" -o "$build_dir/$alpine"
curl -fsSL --retry 2 https://codeload.github.com/erofs/erofs-utils/tar.gz/refs/tags/v1.9.4 -o "$build_dir/$erofs"
(
  cd "$build_dir"
  printf '%s  %s\n' \
    3f1bd6811370264cc363bb991ff15ac67621b239ea6e25ff2eb22af3d0641473 "$alpine" \
    7d135aa2550326a5acf20f53c518aea5a8900015ce50700044e40f818c31dd80 "$erofs" |
    shasum -a 256 -c -
)

base=mudsh-unkernel-base:3.23.8
if ! docker image inspect "$base" >/dev/null 2>&1; then
  docker import --platform linux/arm64 "$build_dir/$alpine" "$base"
fi
cp web-guest/{build.sh,inittab} native/bridge.bash "$build_dir/"
docker run --rm --platform linux/arm64 -v "$build_dir:/build" "$base" /bin/sh /build/build.sh
mkdir -p dist/unkernel
cp "$build_dir/"{mudsh.erofs,packages.txt} dist/unkernel/
ls -lh dist/unkernel/mudsh.erofs
