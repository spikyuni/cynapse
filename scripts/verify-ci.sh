#!/bin/sh
# `pnpm verify` for CI, where the `dna` program that the tests run against is not installed yet.
# DNA's install script checks what it downloads, and leaves an installed `dna` alone.
set -eu

script=$(mktemp)
trap 'rm -f "$script"' EXIT
curl --fail --silent --show-error --location --retry 3 --output "$script" https://cyberuni.github.io/dna/install.sh
sh "$script"

PATH="$HOME/.local/bin:$PATH"
export PATH
dna --version
pnpm verify
