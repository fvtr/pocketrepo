#!/bin/sh
# Builds pocketrepo.exe on a mac or linux, with cargo-xwin. A plain build would hold the path of your home folder.
set -e
cd "$(dirname "$0")/.."
export RUSTFLAGS="-C target-feature=+crt-static --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$HOME=home --remap-path-prefix=$PWD=pocketrepo"
cargo xwin build --release --locked --target x86_64-pc-windows-msvc
exe=target/x86_64-pc-windows-msvc/release/pocketrepo.exe
if LC_ALL=C grep -aq "$HOME" "$exe"; then echo "your home folder is still in $exe" >&2; exit 1; fi
ls -l "$exe"
