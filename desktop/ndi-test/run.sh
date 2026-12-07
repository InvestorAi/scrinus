#!/bin/sh
# Build the mock NDI runtime and run the loopback proof against the
# production FFI binding + service. Test-only; nothing here ships.
set -e
cd "$(dirname "$0")"
OUT="${TMPDIR:-/tmp}/scrinus-ndi-test"
mkdir -p "$OUT"
cc -O2 -shared -fPIC -o "$OUT/libmockndi.so" mock-ndi.c
MOCK_NDI_LIB="$OUT/libmockndi.so" node ndi-loopback.test.cjs
