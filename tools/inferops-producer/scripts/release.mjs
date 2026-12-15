#!/usr/bin/env bun
/**
 * FAC-271: pinned InferOS and InferCRM release channels per tenant, as a LOCAL proof. A small
 * checked-in manifest set (`config/releases/`) and this CLI, not a fleet service.
 *
 * - **A release** is an immutable artifact: `git archive` of one reviewed commit of the clean InferOS
 *   line or the CRM fork, named by the sha256 of its bytes. Its manifest records the source commit and
 *   tree, the digest, the schema (migrations, the oldest application that runs on it, whether it is
 *   irreversible), the compatibility (contract, API, callback and address majors, the shared Ops/Mind
 *   API range) and the configuration it needs, by NAME only.
 * - **Provenance** here is rebuilding the archive from the commit and comparing digests, plus the
 *   commit's tree hash. Signing needs a key-management decision this proof doesn't make.
 * - **Reviewed** means the manifest is checked in under `config/releases/approved/`, tracked by git
 *   and unmodified. `build` only ever writes a candidate under `.dev/releases/candidates/`.
 * - **A channel** (`stable`, `preview`) points at an approved release by digest. A branch, a commit or
 *   anything unapproved is refused, so an upstream release never reaches a customer by itself.
 *   Stable takes only a digest already healthy on a preview environment.
 * - **Per tenant and environment** (`config/releases/tenants.json`): the desired channel, `pinned`
 *   or `follow-channel`, and `held`. What is installed, attempted and observed lives in the gitignored
 *   `.dev/releases/state.json`, never in the checked-in files.
 * - **Change classes** are told apart: a package or configuration change, an application change and
 *   a database migration. A migration takes a backup first and checks compatibility; an irreversible
 *   one needs `--accept-irreversible`. An application rollback never touches the database, and a data
 *   rollback is always refused: restoring a backup is a manual operation, named, never automatic.
 *
 * Runtime data (the CRM database, InferOS state), connection secret references (`config/local.json`)
 * and customer state live outside an install, so an update never packages or replaces them.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export const PRODUCTS = ['inferos', 'infercrm'];
export const CHANNELS = ['stable', 'preview'];
export const ENVIRONMENTS = ['stable', 'preview'];

/** One approved-directory policy shared by legacy consumption and the CI contract gate. */
export function approvedEntries(directory, versioned = false) {
  if (!lstatSync(directory).isDirectory())
    throw new Error('Approved directory must be a real directory');
  const entries = readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    const allowed =
      entry.isFile() &&
      (entry.name.endsWith('.json') || (!versioned && entry.name === 'README.md'));
    if (!allowed && !(!versioned && entry.isDirectory() && entry.name === 'v1'))
      throw new Error(`Unsupported approved entry: ${entry.name} (symlinks are forbidden)`);
  }
  return entries;
}
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const CONFIG_NAME = /^[A-Z][A-Z0-9_]*$/;

/** Paths a release may never contain: environment files, local identity, keys, local state. */
export const FORBIDDEN_PATHS = [
  /(^|\/)\.env(\.(?!example$)[^/]*)?$/,
  /(^|\/)\.dev\.vars/,
  /(^|\/)config\/local\.json$/,
  /(^|\/)gcp-credentials\.json$/,
  /\.(pem|p12|pfx)$/,
  /(^|\/)id_(rsa|ed25519)$/,
  /(^|\/)\.wrangler\//,
  /\.sqlite3?$/,
  /(^|\/)node_modules\//,
];
/** Content a release may never contain: a live key, a secret reference, a private key. */
export const FORBIDDEN_CONTENT = [
  [/\bcrm_[A-Za-z0-9_-]{24,}/, 'a CRM API key'],
  [/\biex_[a-z]+_[0-9a-f]{20,}/, 'an InferOps API key'],
  [/secret:\/\/[a-z0-9-]+\/[a-z0-9-]+\//, 'a secret reference'],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'a private key'],
];

export class ReleaseError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fail = (code, message) => {
  throw new ReleaseError(code, message);
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const semverCompare = (a, b) => {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) fail('invalid', `not a version: ${!pa ? a : b}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  return 0;
};
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

/** A release manifest's own check; returns the problems, empty when it holds. */
export function manifestProblems(m) {
  const p = [];
  if (m?.v !== 1) p.push('v must be 1');
  if (!PRODUCTS.includes(m?.product)) p.push(`product must be one of ${PRODUCTS.join(', ')}`);
  if (!SEMVER.test(m?.version ?? '')) p.push('version must be semver');
  if (!COMMIT.test(m?.source?.commit ?? '')) p.push('source.commit must be a full commit');
  if (!COMMIT.test(m?.source?.tree ?? '')) p.push('source.tree must be a full tree hash');
  if (!DIGEST.test(m?.artifact?.digest ?? '')) p.push('artifact.digest must be sha256:<64 hex>');
  if (!Array.isArray(m?.schema?.migrations)) p.push('schema.migrations must be a list');
  else if (
    typeof m.schema.migrationDigests !== 'object' ||
    m.schema.migrations.some((x) => !/^[0-9a-f]{64}$/.test(m.schema.migrationDigests?.[x] ?? ''))
  )
    p.push('schema.migrationDigests must give every migration its content sha256');
  if (m?.schema?.appCompatibleFrom != null && !SEMVER.test(m.schema.appCompatibleFrom))
    p.push('schema.appCompatibleFrom must be a version or null');
  if (typeof m?.schema?.irreversible !== 'boolean') p.push('schema.irreversible must be a boolean');
  const c = m?.compatibility ?? {};
  for (const k of ['contractsMajor', 'apiMajor', 'callbackMajor', 'addressMajor'])
    if (!Number.isInteger(c[k]) || c[k] < 1) p.push(`compatibility.${k} must be a major (>= 1)`);
  if (
    !Number.isInteger(c.opsApi?.min) ||
    !Number.isInteger(c.opsApi?.max) ||
    c.opsApi.min > c.opsApi.max
  )
    p.push('compatibility.opsApi must be { min, max } with min <= max');
  if (!Array.isArray(m?.requiredConfig) || !m.requiredConfig.every((n) => CONFIG_NAME.test(n)))
    p.push('requiredConfig must be configuration NAMES only (A_Z0_9), never values');
  return p;
}

/**
 * The release model over one root: `config` (the checked-in `config/releases`), `state` (the
 * gitignored `.dev/releases`) and the effects it needs, injected so tests can run it without git,
 * Postgres or the products' repositories.
 *
 * @param {{
 *   config: string, state: string,
 *   sources?: Record<string, string>,
 *   git: (repo: string, args: string[]) => { code: number, stdout: Buffer, stderr: string },
 *   isReviewed: (file: string) => boolean,
 *   extract: (tar: Buffer, dir: string) => void,
 *   db?: { dump(url: string, file: string): void, migrate(m: object, dir: string, url: string): void, applied(url: string): string[] },
 *   databaseUrl?: (tenant: string, env: string) => string,
 *   now?: () => string,
 * }} fx
 */
export function releases(fx) {
  const now = fx.now ?? (() => new Date().toISOString());
  const products = () => readJson(join(fx.config, 'products.json'));
  const platform = () => readJson(join(fx.config, 'platform.json'));
  const statePath = join(fx.state, 'state.json');
  const loadState = () => (existsSync(statePath) ? readJson(statePath) : { v: 1, installs: {} });
  const saveState = (s) => writeJson(statePath, s);
  const storeFile = (digest) => join(fx.state, 'store', `${digest.slice(7)}.tar`);

  function sourceOf(product) {
    const repo = fx.sources?.[product];
    if (!repo) fail('no_source', `no source checkout for ${product} (--source ${product}=<path>)`);
    return repo;
  }

  /** `git archive` of `commit` in `repo`: the artifact bytes. */
  function archive(repo, commit) {
    const r = fx.git(repo, ['archive', '--format=tar', commit]);
    if (r.code !== 0) fail('no_commit', `git archive ${commit} failed in ${repo}: ${r.stderr}`);
    return r.stdout;
  }

  /**
   * Every tar member: regular files with their bytes, and symlinks with their target. A minimal
   * reader of what `git archive` writes: ustar headers, GNU long names ('L') and pax extended
   * headers ('x', whose `path=` and `linkpath=` override the next member's).
   */
  function tarEntries(tar) {
    const out = [];
    let off = 0;
    let next = {};
    while (off + 512 <= tar.length) {
      const header = tar.subarray(off, off + 512);
      if (header.every((b) => b === 0)) break;
      const str = (a, b) => header.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
      const size = Number.parseInt(str(124, 136).trim() || '0', 8);
      const type = str(156, 157);
      const body = tar.subarray(off + 512, off + 512 + size);
      off += 512 + Math.ceil(size / 512) * 512;
      if (type === 'L') {
        next.path = body.toString('utf8').replace(/\0.*$/s, '');
        continue;
      }
      if (type === 'x') {
        for (const record of body.toString('utf8').split('\n')) {
          const m = /^\d+ (path|linkpath)=(.*)$/s.exec(record);
          if (m) next[m[1] === 'path' ? 'path' : 'linkpath'] = m[2];
        }
        continue;
      }
      if (type === 'g') continue;
      const name = next.path ?? (str(345, 500) ? `${str(345, 500)}/${str(0, 100)}` : str(0, 100));
      const link = next.linkpath ?? str(157, 257);
      next = {};
      if (type === '0' || type === '') out.push({ name, body, kind: 'file' });
      else if (type === '2') out.push({ name, body: Buffer.alloc(0), kind: 'symlink', link });
    }
    return out;
  }

  /** What a release must never carry: environment files, local identity, keys, customer state. */
  function packagingProblems(tar) {
    const p = [];
    for (const { name, body, kind, link } of tarEntries(tar)) {
      if (FORBIDDEN_PATHS.some((r) => r.test(name)))
        p.push(`${name}: a path a release may not carry`);
      if (kind === 'symlink') {
        if (FORBIDDEN_PATHS.some((r) => r.test(link)))
          p.push(`${name}: a link to ${link}, a path a release may not carry`);
        continue;
      }
      if (body.length > 2_000_000) continue;
      const text = body.toString('utf8');
      for (const [r, what] of FORBIDDEN_CONTENT) if (r.test(text)) p.push(`${name}: holds ${what}`);
    }
    return p;
  }

  /** Build a candidate from reviewed inputs. Never approves it and never touches a channel. */
  function build(inputsFile) {
    const input = readJson(inputsFile);
    const prod = products()[input.product];
    if (!prod) fail('invalid', `unknown product ${input.product}`);
    const repo = sourceOf(input.product);
    if (!COMMIT.test(input.commit ?? ''))
      fail('unpinned', 'a release is built from a full commit, never a branch');
    const tree = fx.git(repo, ['rev-parse', `${input.commit}^{tree}`]);
    if (tree.code !== 0) fail('no_commit', `${input.commit} isn't in ${repo}`);
    const tar = archive(repo, input.commit);
    const problems = packagingProblems(tar);
    if (problems.length)
      fail(
        'packaging',
        `the artifact would carry what a release may not:\n  ${problems.join('\n  ')}`
      );
    // Every required configuration name is one the source reads, so the list can't drift into fiction.
    const text = tarEntries(tar)
      .filter((e) => e.body.length < 2_000_000)
      .map((e) => e.body.toString('utf8'))
      .join('\n');
    const unread = (input.requiredConfig ?? []).filter((n) => !new RegExp(`\\b${n}\\b`).test(text));
    if (unread.length)
      fail('invalid', `required configuration the source never reads: ${unread.join(', ')}`);
    const under = tarEntries(tar).filter(
      (e) => e.name.startsWith(prod.migrations.dir) && new RegExp(prod.migrations.file).test(e.name)
    );
    // `list`: an ordered set of named migrations (the CRM's Prisma folders). `digest`: one schema
    // version over the schema files (InferOS's Durable Object storage, migrated at runtime).
    const migrations =
      prod.migrations.kind === 'list'
        ? under
            .map((e) => e.name.slice(prod.migrations.dir.length).split('/')[0])
            .filter((v, i, a) => a.indexOf(v) === i)
            .sort()
        : [];
    // Each named migration's content, as Prisma records it (`_prisma_migrations.checksum`: the sha256
    // of its migration.sql), so an edit to an already-released migration is visible.
    const migrationDigests = {};
    if (prod.migrations.kind === 'list')
      for (const e of under)
        migrationDigests[e.name.slice(prod.migrations.dir.length).split('/')[0]] = sha256(e.body);
    const schemaHead =
      prod.migrations.kind === 'list'
        ? (migrations.at(-1) ?? null)
        : `sha256:${sha256(Buffer.concat(under.sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => [Buffer.from(`${e.name}\0`), e.body])))}`;
    const manifest = {
      v: 1,
      product: input.product,
      version: input.version,
      source: { repo: prod.repo, commit: input.commit, tree: tree.stdout.toString().trim() },
      artifact: { format: 'git-archive-tar', digest: `sha256:${sha256(tar)}`, bytes: tar.length },
      schema: {
        migrations,
        migrationDigests,
        head: schemaHead,
        appCompatibleFrom: input.schema?.appCompatibleFrom ?? null,
        irreversible: input.schema?.irreversible === true,
      },
      compatibility: input.compatibility,
      requiredConfig: input.requiredConfig ?? [],
      provenance: {
        method: 'rebuild-from-commit',
        note: 'digest = sha256(git archive --format=tar <commit>)',
      },
    };
    const p = manifestProblems(manifest);
    if (p.length) fail('invalid', p.join('; '));
    mkdirSync(join(fx.state, 'store'), { recursive: true });
    writeFileSync(storeFile(manifest.artifact.digest), tar);
    const out = join(fx.state, 'candidates', `${input.product}-${input.version}.json`);
    writeJson(out, manifest);
    return { manifest, file: out };
  }

  /** Every reviewed release: checked in under approved/, tracked and unmodified. */
  function approved() {
    const dir = join(fx.config, 'approved');
    if (!existsSync(dir)) return [];
    return approvedEntries(dir)
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .map((f) => join(dir, f))
      .filter((f) => fx.isReviewed(f))
      .map((f) => readJson(f))
      .filter((m) => manifestProblems(m).length === 0);
  }

  /** The approved release with `digest`, or a refusal naming why. */
  function reviewedRelease(product, digest) {
    if (!DIGEST.test(digest ?? ''))
      fail(
        'unpinned',
        `${product}: "${digest}" isn't a pinned artifact digest (sha256:<64 hex>); a branch, tag or commit never is`
      );
    const found = approved().filter((r) => r.product === product && r.artifact.digest === digest);
    if (found.length > 1)
      fail(
        'ambiguous',
        `${product} ${digest} has ${found.length} reviewed manifests (${found.map((r) => r.version).join(', ')}); one artifact has one manifest`
      );
    const m = found[0];
    if (!m)
      fail(
        'unreviewed',
        `${product} ${digest} isn't a reviewed release (no tracked manifest under config/releases/approved)`
      );
    return m;
  }

  /** Each channel, resolved to its reviewed release. A bad entry is a refusal, not a fallback. */
  function channels() {
    const ch = readJson(join(fx.config, 'channels.json'));
    const out = {};
    for (const product of PRODUCTS) {
      out[product] = {};
      for (const channel of CHANNELS) {
        const digest = ch[product]?.[channel];
        out[product][channel] = digest == null ? null : reviewedRelease(product, digest);
      }
    }
    return out;
  }

  /** The bytes of a reviewed release, rebuilt from its commit when not stored, and digest-checked. */
  function artifact(m) {
    const file = storeFile(m.artifact.digest);
    let tar = existsSync(file) ? readFileSync(file) : archive(sourceOf(m.product), m.source.commit);
    if (`sha256:${sha256(tar)}` !== m.artifact.digest) {
      // A stored copy that doesn't match is never used; rebuild once from the commit.
      tar = archive(sourceOf(m.product), m.source.commit);
      if (`sha256:${sha256(tar)}` !== m.artifact.digest)
        fail(
          'provenance',
          `${m.product} ${m.version}: rebuilding ${m.source.commit} doesn't give ${m.artifact.digest}`
        );
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, tar);
    return tar;
  }

  /** Provenance: rebuild from the commit, compare the digest and tree, rescan what it carries. */
  function verify(m) {
    const problems = manifestProblems(m);
    const repo = sourceOf(m.product);
    const tree = fx.git(repo, ['rev-parse', `${m.source.commit}^{tree}`]);
    if (tree.code !== 0) problems.push(`${m.source.commit} isn't in ${repo}`);
    else if (tree.stdout.toString().trim() !== m.source.tree)
      problems.push("the commit's tree differs from the manifest's");
    else {
      const tar = archive(repo, m.source.commit);
      if (`sha256:${sha256(tar)}` !== m.artifact.digest)
        problems.push('rebuilding the commit gives another digest');
      problems.push(...packagingProblems(tar));
    }
    return problems;
  }

  /** Move a channel to a reviewed release. Stable only after it is healthy on a preview environment. */
  function promote(product, channel, digest) {
    if (!CHANNELS.includes(channel))
      fail('invalid', `channel must be one of ${CHANNELS.join(', ')}`);
    const m = reviewedRelease(product, digest);
    // Append-only: a release that changes the content of a migration another reviewed release
    // already carries never reaches a channel.
    for (const other of approved().filter((r) => r.product === product && r !== m)) {
      const edited = editedMigrations(other, m);
      if (edited.length)
        fail(
          'migration_edited',
          `${product} ${m.version} changes migration ${edited[0]}, which ${other.version} already released; migrations are append-only, so add a new one instead`
        );
    }
    if (channel === 'stable') {
      // Validation is observed NOW, with the same check `check` runs (installed files, platform
      // compatibility, and the database's applied set when there are database effects). A stored
      // verdict is information only: a preview tampered with after its last check never validates.
      const s = loadState();
      const previews = Object.entries(s.installs).filter(
        ([key, rec]) =>
          key.split('/')[1] === 'preview' &&
          key.endsWith(`/${product}`) &&
          rec.installed?.digest === digest
      );
      const verdicts = previews.map(([key, rec]) => {
        const [tenant, env] = key.split('/');
        rec.health = checkHealth(tenant, env, product, rec);
        return [key, rec.health];
      });
      saveState(s);
      if (!verdicts.some(([, h]) => h.status === 'healthy' && h.digest === digest))
        fail(
          'not_validated',
          verdicts.length
            ? `${product} ${m.version} isn't healthy on a preview environment now: ${verdicts
                .map(
                  ([key, h]) =>
                    `${key} ${h.status}${h.detail.length ? ` (${h.detail.join('; ')})` : ''}`
                )
                .join(', ')}; it can't be promoted to stable`
            : `${product} ${m.version} hasn't been installed on a preview environment, so it can't be promoted to stable`
        );
    }
    const file = join(fx.config, 'channels.json');
    const ch = readJson(file);
    ch[product] = { ...ch[product], [channel]: digest };
    writeJson(file, ch);
    return m;
  }

  function tenantsFile() {
    return readJson(join(fx.config, 'tenants.json'));
  }

  /** What this tenant and environment wants for `product`: a reviewed release, or held, or nothing. */
  function desired(tenant, env, product) {
    const t = tenantsFile().tenants.find((x) => x.slug === tenant);
    if (!t) fail('unknown', `no tenant ${tenant} in config/releases/tenants.json`);
    const d = t.environments?.[env]?.[product];
    if (!d) fail('unknown', `${tenant} has no ${product} in ${env}`);
    if (d.policy === 'pinned') return { ...d, release: reviewedRelease(product, d.pinned) };
    if (d.policy !== 'follow-channel')
      fail('invalid', `${tenant}/${env}/${product}: policy must be pinned or follow-channel`);
    const m = channels()[product][d.channel];
    if (!m) fail('unknown', `channel ${d.channel} has no ${product} release`);
    return { ...d, release: m };
  }

  /**
   * Every tenant, environment and product name is checked before it names a path, a database or a
   * key: a slug, one of the environments, one of the products. Nothing from a file or the command
   * line reaches a path unchecked.
   */
  const keyOf = (tenant, env, product) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tenant ?? '') || tenant.length > 40)
      fail('invalid', `tenant must be a lowercase slug, not "${tenant}"`);
    if (!ENVIRONMENTS.includes(env))
      fail('invalid', `environment must be one of ${ENVIRONMENTS.join(', ')}, not "${env}"`);
    if (!PRODUCTS.includes(product))
      fail('invalid', `product must be one of ${PRODUCTS.join(', ')}, not "${product}"`);
    return `${tenant}/${env}/${product}`;
  };
  const installDir = (tenant, env, product, digest) =>
    join(fx.state, 'installs', tenant, env, product, digest.slice(7, 19));
  const dataDir = (tenant, env, product) => join(fx.state, 'data', tenant, env, product);

  function fileHashes(dir) {
    const out = {};
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) out[relative(dir, p)] = sha256(readFileSync(p));
        // A symlink is part of the release too: its target, so a swapped link is a difference.
        else if (e.isSymbolicLink()) out[relative(dir, p)] = `link:${readlinkSync(p)}`;
      }
    };
    walk(dir);
    return out;
  }

  /** The change from one release to another: package/config, application, or database migration. */
  function changeClass(from, to) {
    if (!from) return to.schema.migrations.length ? 'migration' : 'application';
    const removed = from.schema.migrations.filter((x) => !to.schema.migrations.includes(x));
    if (removed.length) return 'schema-regression';
    if (editedMigrations(from, to).length) return 'migration-edited';
    if (to.schema.migrations.some((x) => !from.schema.migrations.includes(x))) return 'migration';
    if (to.schema.head !== from.schema.head) return 'migration';
    const prod = products()[to.product];
    const r = fx.git(sourceOf(to.product), [
      'diff',
      '--name-only',
      from.source.commit,
      to.source.commit,
    ]);
    if (r.code !== 0)
      fail('no_commit', `can't compare ${from.source.commit} and ${to.source.commit}`);
    const changed = r.stdout.toString().split('\n').filter(Boolean);
    const config = prod.configPaths.map((p) => new RegExp(p));
    return changed.length && changed.every((f) => config.some((c) => c.test(f)))
      ? 'package-config'
      : 'application';
  }

  /** Platform compatibility: the contract major and the shared Ops/Mind API this host serves. */
  function compatibilityProblems(m) {
    const pf = platform();
    const p = [];
    if (m.compatibility.contractsMajor !== pf.contractsMajor)
      p.push(
        `needs contracts v${m.compatibility.contractsMajor}; this platform serves v${pf.contractsMajor}`
      );
    if (pf.opsApi < m.compatibility.opsApi.min || pf.opsApi > m.compatibility.opsApi.max)
      p.push(
        `supports Ops/Mind API ${m.compatibility.opsApi.min}-${m.compatibility.opsApi.max}; this platform serves ${pf.opsApi}`
      );
    if (m.compatibility.addressMajor !== pf.addressMajor)
      p.push(
        `needs inferops:// addresses v${m.compatibility.addressMajor}; this platform serves v${pf.addressMajor}`
      );
    if (m.compatibility.callbackMajor !== pf.callbackMajor)
      p.push(
        `needs callbacks v${m.compatibility.callbackMajor}; this platform serves v${pf.callbackMajor}`
      );
    return p;
  }

  /** Whether `app`'s application runs on the schema `schemaOf` left behind. */
  const appRunsOn = (app, schemaOf) =>
    schemaOf.schema.appCompatibleFrom === null ||
    semverCompare(app.version, schemaOf.schema.appCompatibleFrom) >= 0;

  /** The schema release the database is at: the reviewed release whose migrations are exactly those applied. */
  /**
   * Migrations both releases name whose content differs. Migrations are append-only: an edit to one
   * already released is refused, never applied, because the database already ran its first content
   * under that name (Prisma refuses a changed checksum rather than re-running it).
   */
  function editedMigrations(from, to) {
    return from.schema.migrations.filter(
      (x) =>
        to.schema.migrations.includes(x) &&
        from.schema.migrationDigests?.[x] !== to.schema.migrationDigests?.[x]
    );
  }

  /** The database's applied migrations, as `{ name, checksum }`. */
  const appliedOf = (tenant, env) => fx.db.applied(fx.databaseUrl(tenant, env));

  /**
   * The reviewed release whose schema the database is at: its migrations are exactly the applied
   * set, by name AND content (Prisma's checksum). The database decides, never the installed release.
   */
  function schemaRelease(product, appliedList) {
    const key = (pairs) =>
      pairs
        .map(([name, digest]) => `${name}=${digest}`)
        .sort()
        .join('\n');
    const applied = key(appliedList.map((a) => [a.name, a.checksum]));
    return (
      approved().find(
        (m) =>
          m.product === product &&
          key(m.schema.migrations.map((x) => [x, m.schema.migrationDigests[x]])) === applied
      ) ?? null
    );
  }

  /** Observed health of what's installed: files, schema and compatibility. Never assumed. */
  function checkHealth(tenant, env, product, rec) {
    const detail = [];
    const m = rec.installed && reviewedRelease(product, rec.installed.digest);
    if (!m)
      return { status: 'unhealthy', digest: null, checkedAt: now(), detail: ['nothing installed'] };
    const dir = rec.installed.dir;
    const want = rec.installed.files;
    const have = existsSync(dir) ? fileHashes(dir) : {};
    const changed = Object.keys({ ...want, ...have }).filter((f) => want[f] !== have[f]);
    if (changed.length)
      detail.push(
        `${changed.length} installed file(s) differ from the release, e.g. ${changed[0]}`
      );
    detail.push(...compatibilityProblems(m));
    if (product === 'infercrm' && !fx.db) {
      // No database check, no verdict: never "healthy" for a CRM whose schema wasn't read.
      return {
        status: 'unverified',
        digest: m.artifact.digest,
        checkedAt: now(),
        detail: [...detail, 'the database was not checked (no --crm-toolchain)'],
      };
    }
    if (product === 'infercrm') {
      const appliedList = appliedOf(tenant, env);
      const applied = appliedList.map((a) => a.name);
      const differs = appliedList.filter(
        (a) => m.schema.migrationDigests[a.name] && a.checksum !== m.schema.migrationDigests[a.name]
      );
      if (differs.length)
        detail.push(
          `migration ${differs[0].name} in the database differs from this release's content`
        );
      const missing = m.schema.migrations.filter((x) => !applied.includes(x));
      if (missing.length)
        detail.push(
          `database is missing ${missing.length} migration(s) this release needs, e.g. ${missing[0]}`
        );
      const extra = applied.filter((x) => !m.schema.migrations.includes(x));
      if (extra.length) {
        const at = schemaRelease(product, appliedList);
        if (!at || !appRunsOn(m, at))
          detail.push(
            `database is ahead of this application (${extra.length} newer migration(s)) and no reviewed release says ${m.version} runs on it`
          );
      }
    }
    return {
      status: detail.length ? 'unhealthy' : 'healthy',
      digest: m.artifact.digest,
      checkedAt: now(),
      detail,
    };
  }

  function record(s, key) {
    s.installs[key] ??= { installed: null, previous: [], health: null, attempts: [] };
    return s.installs[key];
  }

  /**
   * Bring one tenant's environment to what it wants for `product`. Refusals and failures are
   * recorded and leave the installed release, and its health, as they were.
   */
  function apply(tenant, env, product, opts = {}) {
    const s = loadState();
    const key = keyOf(tenant, env, product);
    const rec = record(s, key);
    const attempt = {
      at: now(),
      from: rec.installed?.digest ?? null,
      to: null,
      class: null,
      result: null,
      reason: null,
    };
    rec.attempts.push(attempt);
    const finish = (result, reason, extra = {}) => {
      Object.assign(attempt, { result, reason }, extra);
      saveState(s);
      return { key, ...attempt, installed: rec.installed?.digest ?? null, health: rec.health };
    };
    let want;
    try {
      want = desired(tenant, env, product);
    } catch (e) {
      if (e instanceof ReleaseError) return finish('refused', e.message);
      throw e;
    }
    attempt.to = want.release.artifact.digest;
    if (want.held) return finish('held', `${key} is held; nothing changes until it's released`);
    if (rec.hold)
      return finish(
        'held',
        `${key} is held since its rollback (${rec.hold.reason}); \`release ${tenant} ${env} ${product}\` releases it`
      );
    if (rec.installed?.digest === attempt.to) return finish('current', 'already installed');
    const incompatible = compatibilityProblems(want.release);
    if (incompatible.length)
      return finish('refused', `incompatible with this platform: ${incompatible.join('; ')}`);
    let from;
    let cls;
    try {
      from = rec.installed ? reviewedRelease(product, rec.installed.digest) : null;
      cls = changeClass(from, want.release);
    } catch (e) {
      if (e instanceof ReleaseError) return finish('refused', e.message);
      throw e;
    }
    attempt.class = cls;
    if (cls === 'migration-edited')
      return finish(
        'refused',
        `${want.release.version} changes migration ${editedMigrations(from, want.release)[0]}, which ${from.version} already applied; migrations are append-only (add a new migration), so this release is refused, not applied`
      );
    if (cls === 'schema-regression')
      return finish(
        'refused',
        `${want.release.version} removes migrations ${from.version} applied; a release never moves a schema backwards`
      );
    if (cls === 'migration' && want.release.schema.irreversible && !opts.acceptIrreversible)
      return finish(
        'refused',
        `${want.release.version}'s migration is marked irreversible; apply it only with --accept-irreversible, after reading its backup plan`
      );
    let tar;
    try {
      tar = artifact(want.release);
    } catch (e) {
      if (e instanceof ReleaseError) return finish('refused', e.message);
      throw e;
    }
    // A migration takes a backup first: the database for the CRM, the state directory for InferOS.
    let backup = null;
    if (cls === 'migration') {
      const file = join(
        fx.state,
        'backups',
        `${tenant}-${env}-${product}-${attempt.at.replace(/[:.]/g, '-')}.${product === 'infercrm' ? 'sql' : 'tar'}`
      );
      mkdirSync(dirname(file), { recursive: true });
      try {
        if (product === 'infercrm') {
          if (!fx.db) fail('no_db', 'a CRM migration needs the database effects');
          fx.db.dump(fx.databaseUrl(tenant, env), file);
        } else {
          const data = dataDir(tenant, env, product);
          mkdirSync(data, { recursive: true });
          const r = spawnSync('tar', ['-cf', file, '-C', data, '.']);
          if (r.status !== 0) fail('backup', 'tar of the InferOS state failed');
        }
        if (!existsSync(file) || statSync(file).size === 0) fail('backup', 'the backup is empty');
      } catch (e) {
        return finish('refused', `no migration without a backup: ${e.message}`);
      }
      backup = {
        file,
        digest: `sha256:${sha256(readFileSync(file))}`,
        restore:
          product === 'infercrm'
            ? 'psql <database> < file (manual)'
            : 'tar -xf file -C <state dir> (manual)',
      };
      attempt.backup = backup;
    }
    const dir = installDir(tenant, env, product, attempt.to);
    if (!existsSync(dir)) {
      const tmp = `${dir}.partial`;
      rmSync(tmp, { recursive: true, force: true });
      mkdirSync(tmp, { recursive: true });
      fx.extract(tar, tmp);
      renameSync(tmp, dir);
    }
    if (cls === 'migration' && product === 'infercrm') {
      try {
        fx.db.migrate(want.release, dir, fx.databaseUrl(tenant, env));
      } catch (e) {
        rec.health = {
          status: 'unhealthy',
          digest: rec.installed?.digest ?? null,
          checkedAt: now(),
          detail: [
            `migration to ${want.release.version} failed; the database may be partly migrated: restore ${backup.file} by hand`,
          ],
        };
        return finish('failed', `migration failed: ${e.message}`);
      }
    }
    const previous = rec.installed;
    rec.installed = {
      digest: attempt.to,
      version: want.release.version,
      dir,
      files: fileHashes(dir),
      at: attempt.at,
    };
    if (previous) rec.previous.push(previous);
    rec.health = checkHealth(tenant, env, product, rec);
    if (rec.health.status === 'healthy')
      return finish(
        'installed',
        `${from?.version ?? 'nothing'} -> ${want.release.version} (${cls})`
      );
    // Unhealthy: go back to the previous application when the schema allows it; never report healthy.
    const reason = rec.health.detail.join('; ');
    if (previous && appRunsOn(from, want.release)) {
      rec.previous.pop();
      rec.installed = previous;
      rec.health = checkHealth(tenant, env, product, rec);
      // Held, so a scheduled apply doesn't retry the same failing release (and take a backup) again.
      rec.hold = { at: now(), reason: `${want.release.version} was unhealthy and rolled back` };
      return finish(
        'rolled-back',
        `${want.release.version} was unhealthy (${reason}); the application went back to ${from.version}${cls === 'migration' ? ' on the migrated schema, which it supports' : ''}`
      );
    }
    return finish(
      'failed',
      `${want.release.version} is unhealthy (${reason}) and ${from ? `${from.version} can't run on its schema` : 'there is nothing to go back to'}; it stays reported unhealthy`
    );
  }

  /**
   * Put the application back to an earlier installed release. Allowed only when the database's schema
   * supports that application; the database itself is never rolled back.
   */
  function rollback(tenant, env, product, toDigest, opts = {}) {
    const s = loadState();
    const key = keyOf(tenant, env, product);
    const rec = record(s, key);
    if (opts.data) {
      const last = [...rec.attempts].reverse().find((a) => a.backup);
      fail(
        'data_rollback',
        `a database rollback is never automatic. ${last ? `Restore ${last.backup.file} (${last.backup.digest}) by hand: ${last.backup.restore}, with the application stopped.` : 'There is no backup recorded for it.'}`
      );
    }
    if (!rec.installed) fail('unknown', `${key} has nothing installed`);
    const current = reviewedRelease(product, rec.installed.digest);
    const target = reviewedRelease(product, toDigest);
    const previous = rec.previous.findLast((p) => p.digest === toDigest);
    if (!previous)
      fail(
        'unknown',
        `${target.version} was never installed on ${key}; roll back only to an earlier install`
      );
    let schemaOf = current;
    if (product === 'infercrm') {
      // The database decides, never an assumption: no check, or a schema no release names, refuses.
      if (!fx.db) fail('unverified', 'a CRM rollback needs the database checked (--crm-toolchain)');
      schemaOf = schemaRelease(product, appliedOf(tenant, env));
      if (!schemaOf)
        fail(
          'unknown_schema',
          `${key}'s database has a set of migrations no reviewed release names, so no application can be said to run on it; restore from a backup by hand`
        );
    }
    if (!appRunsOn(target, schemaOf))
      fail(
        'unsupported_rollback',
        `${target.version}'s application can't run on the schema ${schemaOf.version} left (it needs ${schemaOf.schema.appCompatibleFrom} or later). Going back means restoring the database from a backup, which is a manual data rollback, never automatic`
      );
    rec.previous = rec.previous.filter((p) => p !== previous);
    // A rollback holds this environment, so the next apply doesn't put the same release straight back.
    rec.hold = { at: now(), reason: `rolled back from ${current.version} to ${target.version}` };
    rec.previous.push(rec.installed);
    rec.installed = previous;
    rec.health = checkHealth(tenant, env, product, rec);
    rec.attempts.push({
      at: now(),
      from: current.artifact.digest,
      to: toDigest,
      class: 'rollback',
      result: rec.health.status === 'healthy' ? 'rolled-back' : 'failed',
      reason: `application ${current.version} -> ${target.version}; the database stays at ${schemaOf.version}'s schema`,
    });
    saveState(s);
    return { key, installed: rec.installed.digest, version: target.version, health: rec.health };
  }

  /** Release a rollback's hold, so apply follows the tenant's desired release again. */
  function unhold(tenant, env, product) {
    const s = loadState();
    const rec = record(s, keyOf(tenant, env, product));
    const was = rec.hold ?? null;
    delete rec.hold;
    saveState(s);
    return { key: keyOf(tenant, env, product), released: was };
  }

  /** Observe health again now (files, schema, compatibility) and record it. */
  function check(tenant, env, product) {
    const s = loadState();
    const rec = record(s, keyOf(tenant, env, product));
    rec.health = checkHealth(tenant, env, product, rec);
    saveState(s);
    return {
      key: keyOf(tenant, env, product),
      installed: rec.installed?.version ?? null,
      health: rec.health,
    };
  }

  /** Desired against observed, per tenant, environment and product. */
  function status() {
    const s = loadState();
    const out = [];
    for (const t of tenantsFile().tenants) {
      for (const [env, prods] of Object.entries(t.environments)) {
        for (const product of Object.keys(prods)) {
          const rec = s.installs[keyOf(t.slug, env, product)];
          let want = null;
          let wantError = null;
          try {
            want = desired(t.slug, env, product);
          } catch (e) {
            wantError = e.message;
          }
          const installed = rec?.installed ?? null;
          const health =
            rec?.health && rec.health.digest === installed?.digest ? rec.health.status : 'unknown';
          out.push({
            tenant: t.slug,
            env,
            product,
            desired: want
              ? {
                  channel: want.channel ?? null,
                  policy: want.policy,
                  held: Boolean(want.held),
                  version: want.release.version,
                  digest: want.release.artifact.digest,
                }
              : { error: wantError },
            installed: installed ? { version: installed.version, digest: installed.digest } : null,
            updateAvailable: Boolean(
              want && !want.held && installed?.digest !== want.release.artifact.digest
            ),
            hold: rec?.hold ?? null,
            health,
            lastAttempt: rec?.attempts.at(-1) ?? null,
          });
        }
      }
    }
    return out;
  }

  return {
    build,
    verify,
    approved,
    channels,
    promote,
    desired,
    apply,
    rollback,
    status,
    check,
    unhold,
    changeClass,
    packagingProblems,
    tarEntries,
    compatibilityProblems,
    checkHealth: (t, e, p) => checkHealth(t, e, p, loadState().installs[keyOf(t, e, p)] ?? {}),
    dataDir,
  };
}

// --- The real effects, for the CLI. ---------------------------------------------------------

const REPO = resolve(import.meta.dirname, '..');
/**
 * The ONE database target for a CRM release proof: the inferops compose Postgres, container
 * `inferops-postgres-1`, published on host port 5432. Backup, schema read and migration all go to it:
 * pg_dump and psql through the container, Prisma through `127.0.0.1:5432`, and the container is
 * checked to be what serves 5432 before any of them runs. Nothing overrides it, so the owner's
 * `crm-postgres` (5433) or any other server can never be one side of a split.
 */
export const CRM_PG = Object.freeze({
  container: 'inferops-postgres-1',
  composeProject: 'inferops',
  port: 5432,
});

/** The throwaway database for one tenant and environment, on the pinned server. */
export const crmDatabase = (tenant, env) => `crm_release_${tenant.replaceAll('-', '_')}_${env}`;

/** Whether `docker port <container> 5432/tcp` says the container serves host port 5432, and only it. */
export function servesPinnedPort(output) {
  const lines = String(output)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((l) => l.endsWith(`:${CRM_PG.port}`));
}

/** Database overrides are refused by name: the target is pinned (CRM_PG). */
export function refuseDatabaseOverrides(flags) {
  for (const flag of ['db-template', 'pg-container', 'db-port', 'database-url']) {
    if (flags[flag] !== undefined)
      throw new ReleaseError(
        'not_local',
        `--${flag} is refused: a CRM release proof only touches ${CRM_PG.container} on port ${CRM_PG.port}${/5433|crm-postgres/.test(String(flags[flag])) ? ", never the owner's crm-postgres on 5433" : ''}`
      );
  }
}

export function realEffects(opts) {
  const git = (repo, args) => {
    const r = spawnSync('git', ['-C', repo, ...args], { maxBuffer: 2 ** 31 });
    return {
      code: r.status ?? 1,
      stdout: r.stdout ?? Buffer.alloc(0),
      stderr: (r.stderr ?? '').toString(),
    };
  };
  const isReviewed = (file) => {
    const rel = relative(REPO, file);
    const tracked = spawnSync('git', ['-C', REPO, 'ls-files', '--error-unmatch', rel]).status === 0;
    const clean = spawnSync('git', ['-C', REPO, 'diff', '--quiet', 'HEAD', '--', rel]).status === 0;
    return tracked && clean;
  };
  const extract = (tar, dir) => {
    const r = spawnSync('tar', ['-xf', '-', '-C', dir], { input: tar, maxBuffer: 2 ** 31 });
    if (r.status !== 0) throw new Error(`tar failed: ${r.stderr}`);
  };
  let db;
  if (opts.crmToolchain) {
    const prisma = join(opts.crmToolchain, 'packages/db/node_modules/.bin/prisma');
    const dbName = (url) => {
      const u = new URL(url);
      if (u.hostname !== '127.0.0.1' || Number(u.port) !== CRM_PG.port)
        throw new ReleaseError('not_local', `${u.host} isn't the pinned CRM database server`);
      return u.pathname.slice(1);
    };
    let pinned = false;
    const pinnedServer = () => {
      if (pinned) return;
      const r = spawnSync('docker', ['port', CRM_PG.container, `${CRM_PG.port}/tcp`], {
        encoding: 'utf8',
      });
      if (r.status !== 0 || !servesPinnedPort(r.stdout))
        throw new ReleaseError(
          'not_local',
          `${CRM_PG.container} isn't what serves port ${CRM_PG.port}, so a backup and a migration could reach different databases`
        );
      // And it is the inferops compose project's Postgres, not a container that took the name.
      const label = spawnSync(
        'docker',
        [
          'inspect',
          '-f',
          '{{index .Config.Labels "com.docker.compose.project"}}',
          CRM_PG.container,
        ],
        { encoding: 'utf8' }
      );
      if (label.status !== 0 || label.stdout.trim() !== CRM_PG.composeProject)
        throw new ReleaseError(
          'not_local',
          `${CRM_PG.container} isn't the ${CRM_PG.composeProject} compose project's Postgres (label ${label.stdout.trim() || 'missing'})`
        );
      pinned = true;
    };
    db = {
      dump(url, file) {
        pinnedServer();
        // pg_dump inside the shared Postgres container, so no client is needed on the host.
        const r = spawnSync(
          'docker',
          ['exec', CRM_PG.container, 'pg_dump', '-U', 'postgres', '--no-owner', dbName(url)],
          { maxBuffer: 2 ** 31 }
        );
        if (r.status !== 0) throw new Error(`pg_dump failed: ${r.stderr}`);
        writeFileSync(file, r.stdout);
      },
      migrate(m, dir, url) {
        pinnedServer();
        dbName(url);
        const cfg = join(opts.tmp, `prisma-${m.version}.config.ts`);
        mkdirSync(opts.tmp, { recursive: true });
        writeFileSync(
          cfg,
          // Paths go in as JSON string literals, so no path can close a string and add code.
          `import { defineConfig } from ${JSON.stringify(join(opts.crmToolchain, 'packages/db/node_modules/prisma/config'))};\nexport default defineConfig({\n  schema: ${JSON.stringify(join(dir, 'packages/db/prisma/schema.prisma'))},\n  migrations: { path: ${JSON.stringify(join(dir, 'packages/db/prisma/migrations'))} },\n  datasource: { url: process.env.DATABASE_URL as string },\n});\n`
        );
        const r = spawnSync(prisma, ['migrate', 'deploy', '--config', cfg], {
          cwd: join(opts.crmToolchain, 'packages/db'),
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            DATABASE_URL: url,
            CRM_TELEMETRY_DISABLED: '1',
            DO_NOT_TRACK: '1',
          },
          encoding: 'utf8',
        });
        rmSync(cfg, { force: true });
        if (r.status !== 0)
          throw new Error(`prisma migrate deploy failed: ${(r.stderr || r.stdout).slice(-500)}`);
      },
      applied(url) {
        pinnedServer();
        const r = spawnSync(
          'docker',
          [
            'exec',
            CRM_PG.container,
            'psql',
            '-U',
            'postgres',
            '-d',
            dbName(url),
            '-tAc',
            'SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1',
          ],
          { encoding: 'utf8' }
        );
        // A database with no migration table yet has none applied; any other failure is an error.
        if (r.status !== 0) {
          if (/relation "_prisma_migrations" does not exist/.test(r.stderr)) return [];
          throw new ReleaseError(
            'db',
            `reading ${dbName(url)}'s migrations failed: ${r.stderr.slice(-300)}`
          );
        }
        return r.stdout
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [name, checksum] = line.split('|');
            return { name, checksum };
          });
      },
    };
  }
  const databaseUrl = (tenant, env) =>
    `postgres://postgres:postgres@127.0.0.1:${CRM_PG.port}/${crmDatabase(tenant, env)}`;
  return { git, isReviewed, extract, db, databaseUrl };
}

function main(argv) {
  const flags = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.includes('=')
        ? a.slice(2).split(/=(.*)/s)
        : [
            a.slice(2),
            argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? 'true' : argv[++i],
          ];
      flags[k] = [...(flags[k] ?? []), v];
    } else args.push(a);
  }
  const sources = Object.fromEntries((flags.source ?? []).map((s) => s.split(/=(.*)/s)));
  refuseDatabaseOverrides(flags);
  const fx = realEffects({
    crmToolchain: flags['crm-toolchain']?.[0],
    tmp: join(REPO, '.dev/releases/tmp'),
  });
  const r = releases({
    config: join(REPO, 'config/releases'),
    state: join(REPO, '.dev/releases'),
    sources,
    ...fx,
  });
  const [cmd, ...rest] = args;
  const show = (v) => console.log(JSON.stringify(v, null, 2));
  switch (cmd) {
    case 'build':
      return show(r.build(resolve(rest[0])));
    case 'verify': {
      const p = r.verify(readJson(resolve(rest[0])));
      show({ manifest: rest[0], problems: p });
      return p.length ? 1 : 0;
    }
    case 'channels':
      return show(
        Object.fromEntries(
          Object.entries(r.channels()).map(([p, c]) => [
            p,
            Object.fromEntries(
              Object.entries(c).map(([k, m]) => [
                k,
                m && { version: m.version, digest: m.artifact.digest, commit: m.source.commit },
              ])
            ),
          ])
        )
      );
    case 'promote':
      return show(r.promote(rest[0], rest[1], rest[2]).version);
    case 'apply':
      return show(
        r.apply(rest[0], rest[1], rest[2], {
          acceptIrreversible: Boolean(flags['accept-irreversible']),
        })
      );
    case 'rollback':
      return show(
        r.rollback(rest[0], rest[1], rest[2], flags.to?.[0], { data: Boolean(flags.data) })
      );
    case 'status':
      return show(r.status());
    case 'check':
      return show(r.check(rest[0], rest[1], rest[2]));
    case 'release':
      return show(r.unhold(rest[0], rest[1], rest[2]));
    default:
      console.error(
        'usage: bun scripts/release.mjs build <inputs> | verify <manifest> | channels | promote <product> <channel> <digest> | apply <tenant> <env> <product> [--accept-irreversible] | rollback <tenant> <env> <product> (--to <digest> | --data) | release <tenant> <env> <product> | check <tenant> <env> <product> | status   [--source <product>=<path>] [--crm-toolchain <path>]  (the CRM database is pinned: inferops-postgres-1 on 5432)'
      );
      return 2;
  }
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2)) ?? 0;
  } catch (e) {
    if (e instanceof ReleaseError) {
      console.error(JSON.stringify({ refused: e.code, reason: e.message }, null, 2));
      process.exitCode = 3;
    } else throw e;
  }
}
