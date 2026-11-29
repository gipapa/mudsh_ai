#!/bin/sh
set -eu

apk add --no-cache autoconf automake gcc libtool make musl-dev pkgconf zstd-dev
tar -xzf /build/erofs-utils-1.9.4.tar.gz -C /tmp
cd /tmp/erofs-utils-1.9.4
if ! (autoreconf -fi && ./configure --without-uuid && make -j4) >/tmp/erofs-build.log 2>&1; then
  tail -n 80 /tmp/erofs-build.log >&2
  exit 1
fi

mkdir /guest
tar xzf /build/alpine-minirootfs-3.23.8-aarch64.tar.gz -C /guest
apk --root /guest add --no-cache bash binutils coreutils exiftool file findutils grep tar
chroot /guest adduser -D user
chroot /guest install -d -m 0700 -o user -g user /expedition
mkdir -p /guest/data /guest/opt/mudsh
cp /build/inittab /guest/etc/inittab
cp /build/bridge.bash /guest/opt/mudsh/
for command in base64 mktemp; do
  ln -sf "../../bin/$command" "/guest/usr/bin/$command"
done
printf 'mudsh\n' > /guest/usr/lib/kw-distro

awk '
  /^P:/ { name = substr($0, 3) }
  /^V:/ { version = substr($0, 3) }
  /^L:/ { license = substr($0, 3) }
  /^o:/ { origin = substr($0, 3) }
  /^c:/ { commit = substr($0, 3) }
  /^$/ && name {
    print name, version, license, origin,
      (commit ? "https://gitlab.alpinelinux.org/alpine/aports/-/commit/" commit : "")
    name = version = license = origin = commit = ""
  }
' /guest/lib/apk/db/installed | sort > /build/packages.txt

mkfs/mkfs.erofs --quiet -zzstd,level=12 -C131072 -Efragments -L kwroot /build/mudsh.erofs /guest
