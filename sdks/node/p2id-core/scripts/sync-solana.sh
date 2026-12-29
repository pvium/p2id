#!/bin/sh
# Copy the committed Anchor IDLs of the deployed Solana programs from
# ../../../solana-anchor/idl into ./solana/idl so they ship in the npm package:
#   solana/idl/<crate>.json         mainnet (production) program ids
#   solana/idl/devnet/<crate>.json  devnet (sandbox) program ids
# The source of truth is solana-anchor/idl (committed; `yarn idl:update` there regenerates it).
# This copy is generated (gitignored) at build time.
set -e
cd "$(dirname "$0")/.."
SRC=../../../solana-anchor/idl
rm -rf solana/idl && mkdir -p solana/idl/devnet
n=0
# A missing IDL must fail the build: package.json exports ./solana/idl/*, so
# publishing without these files ships a package whose advertised entry points
# do not exist (this is how 1.2.0 and 1.2.1 went out broken).
for p in p2id_router p2id_policy p2id_vault p2id_solana_verifier; do
  for pair in "mainnet:solana/idl" "devnet:solana/idl/devnet"; do
    cluster=${pair%%:*}; dest=${pair#*:}
    if [ -f "$SRC/$cluster/$p.json" ]; then cp "$SRC/$cluster/$p.json" "$dest/" && n=$((n + 1)); else echo "ERROR: missing $SRC/$cluster/$p.json (run yarn idl:update in solana-anchor)" >&2; exit 1; fi
  done
done
echo "synced $n Anchor IDLs (mainnet and devnet)"
