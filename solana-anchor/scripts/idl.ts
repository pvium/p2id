// The committed Anchor IDLs of the deployed Solana programs: idl/<cluster>/<crate>.json.
//
//   yarn idl:update   # regenerate from source, write idl/mainnet and idl/devnet
//   yarn idl:check    # regenerate and fail if the committed IDLs differ
//
// The programs are immutable (upgrade authority burned) and their IDLs cannot be uploaded on
// chain, so the committed copy is the source the SDK ships (sdks/node/p2id-core/scripts/
// sync-solana.sh) and the fallback for scripts that would otherwise need `anchor build`.
//
// An IDL is generated with `anchor idl build` (no full build, so no target/deploy keypairs) into
// target/idl, then each cluster's copy maps the program ids declared in source to that cluster's
// deployed ids, read from its deployment record in deployments/. The ids also appear inside the
// IDLs (account address constraints), so every occurrence is mapped, not just `address`.
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const ROOT = join(__dirname, '..');
/** Deployment-record role -> program crate. */
const PROGRAMS = {
  router: 'p2id_router',
  policy: 'p2id_policy',
  implementation: 'p2id_vault',
  verifier: 'p2id_solana_verifier',
} as const;
const CLUSTERS = { mainnet: 'production', devnet: 'sandbox' } as const;

function generate(): Record<string, string> {
  const out = join(ROOT, 'target', 'idl');
  mkdirSync(out, { recursive: true });
  const cargoTarget = process.env.CARGO_TARGET_DIR ?? mkdtempSync(join(tmpdir(), 'p2id-idl-'));
  const idls: Record<string, string> = {};
  for (const crate of Object.values(PROGRAMS)) {
    const file = join(out, `${crate}.json`);
    execFileSync('anchor', ['idl', 'build', '-p', crate, '-o', file], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, CARGO_TARGET_DIR: cargoTarget },
    });
    idls[crate] = readFileSync(file, 'utf8');
  }
  return idls;
}

function deployedIds(cluster: keyof typeof CLUSTERS): Record<string, string> {
  const dir = join(ROOT, 'deployments');
  const suffix = `.${CLUSTERS[cluster]}.${cluster}.json`;
  const files = readdirSync(dir).filter((f) => f.endsWith(suffix));
  if (files.length !== 1) throw new Error(`expected one deployments/*${suffix}, found ${files.length}`);
  const record = JSON.parse(readFileSync(join(dir, files[0]), 'utf8'));
  const ids: Record<string, string> = {};
  for (const [role, crate] of Object.entries(PROGRAMS)) {
    const id = record.programs?.[role];
    if (typeof id !== 'string') throw new Error(`deployments/${files[0]}: programs.${role} missing`);
    ids[crate] = id;
  }
  return ids;
}

/** The IDLs as deployed on `cluster`: every source-declared program id replaced by the cluster's. */
function forCluster(idls: Record<string, string>, cluster: keyof typeof CLUSTERS): Record<string, string> {
  const ids = deployedIds(cluster);
  const declared = Object.fromEntries(
    Object.entries(idls).map(([crate, json]) => [crate, JSON.parse(json).address as string]),
  );
  const out: Record<string, string> = {};
  for (const [crate, json] of Object.entries(idls)) {
    let text = json;
    for (const [other, from] of Object.entries(declared)) text = text.split(from).join(ids[other]);
    const parsed = JSON.parse(text);
    if (parsed.address !== ids[crate]) throw new Error(`${cluster} ${crate}: address ${parsed.address}, expected ${ids[crate]}`);
    out[crate] = JSON.stringify(parsed, null, 2) + '\n';
  }
  return out;
}

function main() {
  const mode = process.argv[2];
  if (mode !== 'update' && mode !== 'check') throw new Error('usage: idl.ts update|check');
  const idls = generate();
  let stale = 0;
  for (const cluster of Object.keys(CLUSTERS) as (keyof typeof CLUSTERS)[]) {
    const dir = join(ROOT, 'idl', cluster);
    mkdirSync(dir, { recursive: true });
    for (const [crate, text] of Object.entries(forCluster(idls, cluster))) {
      const file = join(dir, `${crate}.json`);
      const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
      if (current === text) continue;
      if (mode === 'update') {
        writeFileSync(file, text);
        console.log(`wrote idl/${cluster}/${crate}.json`);
      } else {
        stale++;
        console.error(`idl/${cluster}/${crate}.json ${current === null ? 'is missing' : 'differs from the source'}`);
      }
    }
  }
  if (stale) {
    throw new Error(
      `${stale} committed IDL(s) do not match the program source. The deployed programs are immutable: ` +
        'if the source changed on purpose it is a new program, otherwise restore the source.',
    );
  }
  console.log(mode === 'update' ? 'committed IDLs up to date' : 'committed IDLs match the source');
}

main();
