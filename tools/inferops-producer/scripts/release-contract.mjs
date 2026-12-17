#!/usr/bin/env node
/** FAC-463. Pure release admission and target selection; never provisions or deploys. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { schemas } from '../config/releases/schemas/v1.mjs';
import { approvedEntries, manifestProblems } from './release.mjs';

export const publishers = JSON.parse(
  readFileSync(new URL('../config/releases/publishers.json', import.meta.url))
);
const own = (value, key) => Object.hasOwn(value, key);
const requireThat = (condition, message) => {
  if (!condition) throw new Error(message);
};
export const hashBytes = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/** Canonical JSON: recursively sorted object keys, array order retained, UTF-8, no newline. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  requireThat(
    value === null ||
      ['string', 'boolean'].includes(typeof value) ||
      (typeof value === 'number' && Number.isSafeInteger(value)),
    'Not canonical JSON'
  );
  return JSON.stringify(value);
}
export const descriptorDigest = (value) => hashBytes(canonical(value));
export function releaseSetDigest(set) {
  const { digest: _digest, ...payload } = set;
  return descriptorDigest(payload);
}

/** Small evaluator for exactly the JSON Schema vocabulary used by the wire schemas. */
export function schemaProblems(value, schema, path = '$') {
  const p = [];
  if (schema.anyOf)
    return schema.anyOf.some((s) => schemaProblems(value, s, path).length === 0)
      ? []
      : [`${path}: no allowed shape matches`];
  if (own(schema, 'const') && value !== schema.const) p.push(`${path}: unexpected constant`);
  if (schema.enum && !schema.enum.includes(value)) p.push(`${path}: unknown value`);
  if (schema.type) {
    const valid =
      schema.type === 'null'
        ? value === null
        : schema.type === 'array'
          ? Array.isArray(value)
          : schema.type === 'object'
            ? value !== null && typeof value === 'object' && !Array.isArray(value)
            : schema.type === 'integer'
              ? Number.isSafeInteger(value)
              : typeof value === schema.type;
    if (!valid) return [...p, `${path}: expected ${schema.type}`];
  }
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) p.push(`${path}: invalid format`);
  if (schema.minimum !== undefined && value < schema.minimum) p.push(`${path}: below minimum`);
  if (schema.type === 'object') {
    for (const key of schema.required) if (!own(value, key)) p.push(`${path}.${key}: required`);
    for (const [key, child] of Object.entries(value)) {
      if (!own(schema.properties, key))
        p.push(`${path}.${key}: unknown field (credentials are forbidden)`);
      else p.push(...schemaProblems(child, schema.properties[key], `${path}.${key}`));
    }
  }
  if (schema.type === 'array') {
    if (schema.uniqueItems && new Set(value.map(canonical)).size !== value.length)
      p.push(`${path}: duplicate items`);
    value.forEach((child, i) => {
      p.push(...schemaProblems(child, schema.items, `${path}[${i}]`));
    });
  }
  return p;
}

export function assertSchema(value, kind) {
  requireThat(own(schemas, kind), 'Unknown manifest kind');
  const problems = schemaProblems(value, schemas[kind]);
  requireThat(problems.length === 0, problems.join('; '));
}

/** URI carries its digest; queries, userinfo and fragments cannot smuggle credentials. */
function immutable(ref, origins) {
  // Check the wire representation before URL parsing can normalize dot segments.
  // Percent escapes and backslashes are unnecessary in content-addressed storage paths
  // and introduce alternate decoding/normalization at storage adapters.
  requireThat(
    !/[%\\]/.test(ref.uri) && !ref.uri.split('/').some((part) => part === '.' || part === '..'),
    'Artifact URI path traversal or escaping forbidden'
  );
  const url = new URL(ref.uri);
  requireThat(url.hostname.length > 0, 'Artifact URI requires a host');
  const origin = `${url.protocol}//${url.host}`;
  requireThat(
    Array.isArray(origins) && origins.includes(origin),
    'Unapproved artifact or provenance origin'
  );
  requireThat(
    !url.username && !url.password && !url.search && !url.hash,
    'Credentials/query/fragment forbidden in artifact URI'
  );
  const suffix = url.protocol === 'oci:' ? `@${ref.digest}` : `/sha256/${ref.digest.slice(7)}`;
  requireThat(ref.uri.endsWith(suffix), 'Mutable-only reference or URI hash mismatch');
}

export function validateProducer(value, policy = publishers) {
  assertSchema(value, 'producer-artifact');
  const owner = policy.components[value.component];
  requireThat(
    owner &&
      value.source.repository === owner.repository &&
      value.provenance.publisher === owner.repository,
    'Unknown publisher or noncanonical source repository'
  );
  requireThat(
    owner.workflows.includes(value.provenance.workflow),
    'Unknown or uncommissioned publisher workflow'
  );
  requireThat(owner.refs.includes(value.source.ref), 'Unapproved producer source ref');
  requireThat(
    value.scope === owner.scope && value.artifact.format === owner.format,
    'Incorrect rollout scope or artifact format'
  );
  immutable(value.artifact, owner.artifactOrigins);
  immutable(value.provenance, owner.provenanceOrigins);
  requireThat(
    value.provenance.subjectDigest === value.artifact.digest,
    'Provenance subject hash mismatch'
  );
  requireThat(
    value.provenance.sourceCommit === value.source.commit,
    'Provenance source commit mismatch'
  );
  for (const range of Object.values(value.compatibility.requires))
    requireThat(range.min <= range.max, 'Invalid compatibility range');
  requireThat(
    !own(value.compatibility.requires, value.component),
    'Self compatibility requirement'
  );
  if (value.component === 'agentic') {
    requireThat(
      own(value.compatibility.requires, 'inferlab'),
      'Agentic requires explicit inferlab compatibility'
    );
    requireThat(
      value.migrations.mode === 'none' &&
        value.migrations.order.length === 0 &&
        canonical(value.migrations.after) === canonical(['inferlab']),
      'Agentic is a shared-schema reader after inferlab, never a migration executor'
    );
  }
  requireThat(!value.migrations.after.includes(value.component), 'Migration depends on itself');
  requireThat(
    (value.migrations.mode === 'none') === (value.migrations.order.length === 0),
    'Migration mode/order mismatch'
  );
  requireThat(
    new Set(value.migrations.order.map((m) => m.id)).size === value.migrations.order.length,
    'Duplicate migration id'
  );
  requireThat(
    descriptorDigest(value.migrations.order) === value.migrations.setDigest,
    'Migration set hash mismatch'
  );
  return value;
}

/**
 * Admission seam for FAC-466: caller retrieves bytes at immutable URIs and supplies a
 * cryptographic verifier (e.g. Sigstore). A descriptor's own claims are never a receipt.
 * The verifier must return authenticated repository/workflow/commit/subject claims.
 */
export async function verifyProducer(
  value,
  { artifactBytes, provenanceBytes, verifySignature },
  policy = publishers
) {
  validateProducer(value, policy);
  requireThat(hashBytes(artifactBytes) === value.artifact.digest, 'Artifact bytes hash mismatch');
  requireThat(
    hashBytes(provenanceBytes) === value.provenance.digest,
    'Provenance bytes hash mismatch'
  );
  requireThat(typeof verifySignature === 'function', 'Cryptographic provenance verifier required');
  const claims = await verifySignature(provenanceBytes);
  requireThat(
    claims?.repository === value.source.repository &&
      claims?.workflow === value.provenance.workflow &&
      claims?.commit === value.source.commit &&
      claims?.ref === value.source.ref &&
      claims?.subjectDigest === value.artifact.digest,
    'Authenticated provenance does not match descriptor'
  );
  return descriptorDigest(value);
}

export function validateReleaseSet(set, descriptors, policy = publishers) {
  assertSchema(set, 'release-set');
  requireThat(releaseSetDigest(set) === set.digest, 'Canonical release-set hash mismatch');
  const selected = {};
  for (const [name, digest] of Object.entries(set.components)) {
    const descriptor = descriptors[digest];
    requireThat(
      descriptor && descriptorDigest(descriptor) === digest,
      `Missing descriptor or hash mismatch: ${name}`
    );
    validateProducer(descriptor, policy);
    requireThat(descriptor.component === name, 'Component/descriptor mismatch');
    selected[name] = descriptor;
  }
  for (const descriptor of Object.values(selected)) {
    for (const [name, range] of Object.entries(descriptor.compatibility.requires)) {
      const major = selected[name]?.compatibility.apiMajor;
      requireThat(
        major >= range.min && major <= range.max,
        `Incompatible combination: ${descriptor.component} requires ${name}`
      );
    }
  }
  const migrating = Object.keys(selected).filter(
    (name) => selected[name].migrations.mode !== 'none'
  );
  requireThat(
    set.migrationOrder.length === migrating.length &&
      migrating.every((name) => set.migrationOrder.includes(name)),
    'Migration order must name each migrating component exactly once'
  );
  for (const [name, descriptor] of Object.entries(selected)) {
    for (const dependency of descriptor.migrations.after) {
      requireThat(selected[dependency], `Missing migration dependency: ${dependency}`);
      if (descriptor.migrations.mode !== 'none' && selected[dependency].migrations.mode !== 'none')
        requireThat(
          set.migrationOrder.indexOf(dependency) < set.migrationOrder.indexOf(name),
          'Invalid migration ordering'
        );
    }
  }
  return selected;
}

/** Validate all target references before returning anything a planner can consume. */
export function resolveCustomerLock(lock, set, descriptors, snapshot, policy = publishers) {
  assertSchema(lock, 'customer-lock');
  assertSchema(snapshot, 'binding-snapshot');
  const selected = validateReleaseSet(set, descriptors, policy);
  requireThat(
    lock.releaseSetDigest === set.digest && lock.environment === set.environment,
    'Wrong release set/environment'
  );
  for (const key of ['tenantId', 'spaceId', 'environment'])
    requireThat(lock[key] === snapshot[key], `Unknown target ${key}`);
  const seen = new Set();
  const byId = new Map();
  for (const binding of snapshot.bindings) {
    for (const key of ['tenantId', 'spaceId', 'environment'])
      requireThat(binding[key] === snapshot[key], `Foreign snapshot binding ${key}`);
    requireThat(!byId.has(binding.bindingId), 'Ambiguous binding id');
    byId.set(binding.bindingId, binding);
  }
  const targets = lock.bindings.map((ref) => {
    requireThat(!seen.has(ref.workload), 'Duplicate workload binding');
    seen.add(ref.workload);
    const binding = byId.get(ref.bindingId);
    requireThat(
      binding && binding.generation === ref.generation && binding.workload === ref.workload,
      'Unknown or stale workload binding'
    );
    for (const key of ['tenantId', 'spaceId', 'environment'])
      requireThat(binding[key] === lock[key], `Cross-target binding ${key}`);
    requireThat(selected[ref.workload], 'Workload absent from release set');
    const required = selected[ref.workload].compatibility.requires;
    for (const dependency of Object.keys(required))
      requireThat(
        ['inferlab', 'agentic'].includes(dependency) ||
          lock.bindings.some((r) => r.workload === dependency),
        'Required workload binding absent'
      );
    return {
      ...binding,
      descriptorDigest: set.components[ref.workload],
      scope: selected[ref.workload].scope,
    };
  });
  requireThat(
    snapshot.bindings.every((binding) =>
      lock.bindings.some((ref) => ref.bindingId === binding.bindingId)
    ),
    'Active binding omitted from customer lock'
  );
  // No implicit optional workload, resource, seed or secret actions; shared changes belong
  // to a separate environment plan and must enumerate all affected tenants (FAC-467).
  return { releaseSetDigest: set.digest, tenantId: lock.tenantId, spaceId: lock.spaceId, targets };
}

export function validateLegacy(value) {
  const problems = manifestProblems(value);
  const repos = { infercrm: 'factory-level/crm', inferos: 'factory-level/inferos' };
  requireThat(problems.length === 0, problems.join('; '));
  requireThat(value.source.repo === repos[value.product], 'Unknown legacy publisher');
  requireThat(
    value.artifact.format === 'git-archive-tar' &&
      value.provenance?.method === 'rebuild-from-commit',
    'Unknown legacy provenance'
  );
  // Legacy manifests have no permissive extension bag: transition support must not
  // turn approved/ into a credential store or silently admit new-format fields.
  const keys = (record, allowed) => {
    requireThat(
      record && typeof record === 'object' && !Array.isArray(record),
      'Invalid legacy object'
    );
    requireThat(
      Object.keys(record).every((key) => allowed.includes(key)),
      'Unknown legacy field (credentials forbidden)'
    );
  };
  keys(value, [
    'v',
    'product',
    'version',
    'source',
    'artifact',
    'schema',
    'compatibility',
    'requiredConfig',
    'provenance',
  ]);
  keys(value.source, ['repo', 'commit', 'tree']);
  keys(value.artifact, ['format', 'digest', 'bytes']);
  keys(value.schema, [
    'migrations',
    'migrationDigests',
    'head',
    'appCompatibleFrom',
    'irreversible',
  ]);
  keys(value.compatibility, [
    'contractsMajor',
    'apiMajor',
    'callbackMajor',
    'addressMajor',
    'opsApi',
  ]);
  keys(value.compatibility.opsApi, ['min', 'max']);
  keys(value.provenance, ['method', 'note']);
  keys(value.schema.migrationDigests, value.schema.migrations);
  requireThat(
    Number.isSafeInteger(value.artifact.bytes) && value.artifact.bytes > 0,
    'Invalid legacy artifact size'
  );
  requireThat(
    value.provenance.note === 'digest = sha256(git archive --format=tar <commit>)',
    'Unknown legacy provenance note'
  );
  requireThat(
    value.schema.migrations.every((id) => /^[A-Za-z0-9_-]+$/.test(id)),
    'Invalid legacy migration name'
  );
  return value;
}

/** Root approved/*.json remains the FAC-271 legacy format; v1 lives in approved/v1/. */
export function checkApproved(directory, policy = publishers) {
  const descriptors = {};
  const sets = {};
  let legacy = 0;
  const entries = approvedEntries(directory);
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    validateLegacy(JSON.parse(readFileSync(resolve(directory, entry.name))));
    legacy++;
  }
  const v1 = resolve(directory, 'v1');
  const files = entries.some((entry) => entry.name === 'v1') ? approvedEntries(v1, true) : [];
  for (const { name: file } of files) {
    const value = JSON.parse(readFileSync(resolve(v1, file)));
    if (value.kind === 'producer-artifact') {
      validateProducer(value, policy);
      const digest = descriptorDigest(value);
      requireThat(!own(descriptors, digest), 'Duplicate descriptor');
      descriptors[digest] = value;
    } else {
      assertSchema(value, 'release-set');
      requireThat(!own(sets, value.digest), 'Duplicate release set');
      sets[value.digest] = value;
    }
  }
  for (const descriptor of Object.values(descriptors))
    if (descriptor.previousRelease !== null) {
      const previous = descriptors[descriptor.previousRelease];
      requireThat(
        previous?.component === descriptor.component,
        'Missing previous producer release'
      );
      for (const [index, migration] of previous.migrations.order.entries()) {
        const current = descriptor.migrations.order[index];
        requireThat(
          current?.id === migration.id && current?.digest === migration.digest,
          'Previously released migration changed, disappeared or moved'
        );
      }
    }
  for (const set of Object.values(sets)) {
    validateReleaseSet(set, descriptors, policy);
    if (set.previousReleaseSet !== null)
      requireThat(
        sets[set.previousReleaseSet]?.environment === set.environment &&
          set.previousReleaseSet !== set.digest,
        'Missing previous environment release set'
      );
  }
  return {
    legacy,
    descriptors: Object.keys(descriptors).length,
    releaseSets: Object.keys(sets).length,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    requireThat(
      process.argv.length === 2 || (process.argv.length === 4 && process.argv[2] === '--approved'),
      'Usage: node scripts/release-contract.mjs [--approved <directory>] (read-only)'
    );
    console.log(
      JSON.stringify(
        checkApproved(
          process.argv[3] ?? fileURLToPath(new URL('../config/releases/approved', import.meta.url))
        )
      )
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
