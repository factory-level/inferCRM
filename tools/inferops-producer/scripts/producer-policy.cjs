/** Shared by Node admission and the CommonJS Pulumi preview. No cloud mutations. */
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const sha = /^[a-f0-9]{40}$/;
const overlaps = (a, b) => a.startsWith(b) || b.startsWith(a);

const gitObject = /^[a-f0-9]{40}$/;

// Owner authorizations of PUBLIC Rekor disclosure (reviewed policy code, never a commissioning
// boolean or CLI override). Each record names who decided, when, and the environments the
// publisher may be commissioned for. Publishing and admission both enforce it.
const authorizedPublicTransparency = Object.freeze({
  'factory-level/inferCRM': Object.freeze({
    authorizedBy: 'Calvin Edwards (owner), relayed by the Orca coordinator',
    date: '2026-12-15',
    environments: Object.freeze(['dev']),
  }),
});
const PRODUCER_WORKFLOW = 'producer-workflow';

/** The signer kind: InferOps' pinned reusable workflow (default) or the producer's own workflow. */
function signerKind(entry) {
  const kind = entry.signer ?? 'inferops-reusable';
  check(['inferops-reusable', PRODUCER_WORKFLOW].includes(kind), 'Unknown producer signer kind');
  return kind;
}

/** Stable key of one historical signing identity, for rotation/revocation history. */
function identityKey(entry, item) {
  return signerKind(entry) === PRODUCER_WORKFLOW
    ? `${item.workflowBlob}:${item.toolingTree}`
    : item.toolingCommit;
}

/** The exact Fulcio SAN / Build Signer URI the producer's signature must carry. */
function producerWorkflowIdentity(entry) {
  return `https://github.com/${entry.repository}/${entry.workflow}@${entry.ref}`;
}

function validIdentities(entry) {
  check(Array.isArray(entry.signingIdentities), 'Explicit historical signing identities required');
  const producer = signerKind(entry) === PRODUCER_WORKFLOW;
  const ids = new Set();
  for (const item of entry.signingIdentities) {
    const key = identityKey(entry, item);
    check(
      (producer
        ? gitObject.test(item.workflowBlob) && gitObject.test(item.toolingTree)
        : sha.test(item.toolingCommit)) &&
        ['accepted', 'revoked'].includes(item.status) &&
        !ids.has(key),
      'Invalid or duplicate signing identity'
    );
    ids.add(key);
  }
}

/**
 * Returns the exact certificate identity for an accepted signer, or throws.
 * inferops-reusable: `signer` is the reusable workflow's tooling commit.
 * producer-workflow: `signer` is {workflowBlob, toolingTree}, the git object ids of the
 * producer's workflow file and vendored tooling tree at the signed source commit.
 */
function signingIdentity(entry, signer) {
  validIdentities(entry);
  if (signerKind(entry) === PRODUCER_WORKFLOW) {
    const identity = entry.signingIdentities.find(
      (item) =>
        item.workflowBlob === signer?.workflowBlob && item.toolingTree === signer?.toolingTree
    );
    check(identity?.status === 'accepted', 'Unknown or revoked signing identity');
    return producerWorkflowIdentity(entry);
  }
  const identity = entry.signingIdentities.find((item) => item.toolingCommit === signer);
  check(identity?.status === 'accepted', 'Unknown or revoked signing identity');
  return `https://github.com/factory-level/inferops/.github/workflows/_publish-producer.yml@${signer}`;
}

function validateProducerNamespaces(configured) {
  const entries = Object.entries(configured.publishers ?? {});
  const grants = [];
  for (const [component, entry] of entries) {
    const iam = entry.iam;
    check(
      iam &&
        /^[a-z0-9-]+$/.test(iam.project) &&
        /^[a-z0-9-]+$/.test(iam.location) &&
        /^[a-z0-9-]+$/.test(iam.registryRepository),
      `${component}: valid dedicated registry grant required`
    );
    check(
      iam &&
        /^[a-z0-9._-]+$/.test(iam.bucket) &&
        /^[a-z0-9][a-z0-9/_-]*\/$/.test(iam.objectPrefix) &&
        !iam.objectPrefix.includes('//'),
      `${component}: reviewed IAM bucket/path required`
    );
    check(/^\d+$/.test(entry.repositoryOwnerId), `${component}: repository owner ID required`);
    for (const key of [
      'repository',
      'repositoryId',
      'repositoryOwnerId',
      'workflow',
      'ref',
      'toolingCommit',
      'protectionEvidence',
    ])
      check(iam[key] === entry[key], `${component}: IAM and verification ${key} differ`);
    check(
      ['active', 'verify-only'].includes(entry.mode),
      `${component}: explicit publisher mode required`
    );
    check(
      Array.isArray(entry.environments) &&
        entry.environments.length > 0 &&
        new Set(entry.environments).size === entry.environments.length &&
        entry.environments.every((env) => ['dev', 'prod'].includes(env)),
      `${component}: explicit commissioned environments required`
    );
    if (signerKind(entry) === PRODUCER_WORKFLOW) {
      // The producer's own protected workflow signs; its exact content is pinned by
      // accepted {workflowBlob, toolingTree} identities (possibly none yet: then nothing
      // publishes or admits until a reviewed policy change accepts one).
      validIdentities(entry);
      check(
        entry.certificateIdentity === producerWorkflowIdentity(entry) &&
          typeof entry.toolingPath === 'string' &&
          /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(
            entry.toolingPath
          ) &&
          entry.toolingCommit === undefined,
        `${component}: producer-workflow signer requires its exact identity and tooling path`
      );
    } else if (entry.mode === 'active') signingIdentity(entry, entry.toolingCommit);
    const prefix = `https://storage.googleapis.com/${iam.bucket}/${iam.objectPrefix}`;
    const objectPaths = [
      entry.artifactPrefix,
      entry.provenancePrefix,
      entry.descriptorPrefix,
    ].filter((p) => !p?.startsWith('oci://'));
    for (const path of objectPaths)
      check(
        typeof path === 'string' && path.startsWith(prefix) && path !== prefix,
        `${component}: storage path outside IAM grant or equal to its root`
      );
    for (let i = 0; i < objectPaths.length; i++)
      for (let j = i + 1; j < objectPaths.length; j++)
        check(
          !overlaps(objectPaths[i], objectPaths[j]),
          `${component}: overlapping artifact/provenance/descriptor paths`
        );
    const registry = `oci://${iam.location}-docker.pkg.dev/${iam.project}/${iam.registryRepository}/`;
    if (entry.artifactPrefix?.startsWith('oci://'))
      check(entry.artifactPrefix.startsWith(registry), `${component}: registry outside IAM grant`);
    for (const other of grants) {
      check(
        !overlaps(prefix, other.prefix),
        `${component}: overlapping producer IAM object grants`
      );
      check(registry !== other.registry, `${component}: shared producer registry IAM grant`);
      for (const path of objectPaths)
        for (const prior of other.paths)
          check(!overlaps(path, prior), `${component}: shared producer storage path`);
    }
    grants.push({ prefix, registry, paths: objectPaths });
  }
}

/** Revocations are permanent; decommission via verify-only, never erase signing history. */
function validateCommissioningTransition(previous, next) {
  for (const [component, entry] of Object.entries(previous.publishers ?? {})) {
    const updated = next.publishers?.[component];
    check(updated, `${component}: preserve publisher as verify-only instead of deleting history`);
    for (const key of [
      'repository',
      'repositoryId',
      'repositoryOwnerId',
      'workflow',
      'ref',
      'artifactPrefix',
      'provenancePrefix',
      'descriptorPrefix',
      // Accepted {workflowBlob, toolingTree} identities only mean something at this path.
      'toolingPath',
    ]) {
      check(updated[key] === entry[key], `${component}: preserve historical ${key}`);
    }
    check(
      signerKind(updated) === signerKind(entry),
      `${component}: signer kind change needs a versioned extension`
    );
    for (const old of entry.signingIdentities ?? []) {
      const current = updated.signingIdentities?.find(
        (item) => identityKey(updated, item) === identityKey(entry, old)
      );
      check(current, `${component}: historical signing identity removed`);
      check(
        old.status !== 'revoked' || current.status === 'revoked',
        `${component}: revoked identity cannot be restored`
      );
    }
  }
}
exports.authorizedPublicTransparency = authorizedPublicTransparency;
exports.signingIdentity = signingIdentity;
exports.signerKind = signerKind;
exports.producerWorkflowIdentity = producerWorkflowIdentity;
exports.validateProducerNamespaces = validateProducerNamespaces;
exports.validateCommissioningTransition = validateCommissioningTransition;
