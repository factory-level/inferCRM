/** FAC-466: production Sigstore admission. No injectable signature/boolean verifier. */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { authenticatedCertificateClaims } from './producer-certificate.mjs';
import {
  authorizedPublicTransparency,
  producerWorkflowIdentity,
  signerKind,
  signingIdentity,
  validateProducerNamespaces,
} from './producer-policy.cjs';
import {
  canonical,
  descriptorDigest,
  hashBytes,
  publishers,
  validateProducer,
  verifyProducer,
} from './release-contract.mjs';

const execute = promisify(execFile);
export const commissioning = JSON.parse(
  readFileSync(new URL('../config/releases/producer-commissioning.json', import.meta.url))
);
export const requireProducer = (condition, message) => {
  if (!condition) throw new Error(message);
};
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const readMetrics = { requests: 0, responseBytes: 0 };
/** Counts application HTTP bytes; cosign trust traffic and build layers are separate. */
export const producerReadMetrics = () => ({ ...readMetrics });

/** Trusted, reviewed configuration, never descriptor-supplied trust roots or identities. */
export function commissionedPublisher(component, policy = publishers, configured = commissioning) {
  const entry = Object.hasOwn(configured.publishers ?? {}, component)
    ? configured.publishers[component]
    : undefined;
  const owner = Object.hasOwn(policy.components, component)
    ? policy.components[component]
    : undefined;
  requireProducer(owner && entry, `Publisher ${component} is not commissioned`);
  validateProducerNamespaces(configured);
  requireProducer(
    entry.repository === owner.repository && /^\d+$/.test(entry.repositoryId),
    'Commissioned repository identity mismatch'
  );
  requireProducer(
    owner.workflows.includes(entry.workflow) && owner.refs.includes(entry.ref),
    'Uncommissioned workflow/ref'
  );
  if (signerKind(entry) === 'producer-workflow') {
    // The producer's own protected workflow signs (a public producer cannot call InferOps'
    // private reusable workflow). Its content is pinned per signature by git object ids.
    requireProducer(
      entry.certificateIdentity === producerWorkflowIdentity(entry),
      'Unexpected producer workflow certificate identity'
    );
  } else {
    requireProducer(
      /^[a-f0-9]{40}$/.test(entry.toolingCommit),
      'Reusable workflow must be pinned to a full commit'
    );
    requireProducer(
      entry.certificateIdentity ===
        `https://github.com/factory-level/inferops/.github/workflows/_publish-producer.yml@${entry.toolingCommit}`,
      'Unexpected reusable workflow certificate identity'
    );
  }
  requireProducer(
    /^https:\/\/github.com\/.+/.test(entry.protectionEvidence),
    'Protected branch commissioning evidence required'
  );
  for (const key of ['artifactPrefix', 'provenancePrefix', 'descriptorPrefix']) {
    const uri = entry[key];
    requireProducer(
      typeof uri === 'string' &&
        !/[\\%?#\s]/.test(uri) &&
        !uri.split('/').some((p) => p === '..' || p === '.'),
      'Invalid commissioned storage prefix'
    );
    const url = new URL(uri);
    requireProducer(
      !url.username && !url.password && !url.port,
      'Invalid commissioned storage authority'
    );
    requireProducer(
      key === 'artifactPrefix' && owner.format === 'oci-image'
        ? /^oci:\/\/[a-z0-9-]+-docker\.pkg\.dev\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9/_-]+$/.test(uri)
        : /^https:\/\/storage\.googleapis\.com\/[a-z0-9._-]+\/[A-Za-z0-9/_-]+\/$/.test(uri),
      'Only exact GCP producer storage paths are supported'
    );
  }
  return entry;
}

/** Signed payload covers deployment-relevant metadata too; omits only circular locator/hash. */
export function producerStatement(value, publication) {
  const { uri: _uri, digest: _digest, ...claims } = value.provenance;
  return {
    _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name: value.artifact.uri, digest: { sha256: value.artifact.digest.slice(7) } }],
    predicateType: 'https://inferlab.com/producer-artifact/v1',
    predicate: { ...value, provenance: claims, publication },
  };
}

export function assertProducerPaths(value, entry) {
  requireProducer(
    value.source.repository === entry.repository &&
      value.source.ref === entry.ref &&
      value.provenance.workflow === entry.workflow,
    'Descriptor outside commissioned identity'
  );
  requireProducer(
    value.artifact.uri ===
      (value.artifact.format === 'oci-image'
        ? `${entry.artifactPrefix}@${value.artifact.digest}`
        : `${entry.artifactPrefix}sha256/${value.artifact.digest.slice(7)}`),
    'Cross-repository artifact path denied'
  );
  requireProducer(
    value.provenance.uri === `${entry.provenancePrefix}sha256/${value.provenance.digest.slice(7)}`,
    'Cross-repository provenance path denied'
  );
}

/** No registry client normalization/newlines; digest covers exact manifest/index HTTP bytes. */
export function artifactRequest(uri) {
  if (!uri.startsWith('oci://')) return { url: uri, accept: 'application/octet-stream' };
  const match = /^oci:\/\/([^/]+)\/(.+)@(sha256:[a-f0-9]{64})$/.exec(uri);
  requireProducer(match, 'Invalid immutable OCI reference');
  return {
    url: `https://${match[1]}/v2/${match[2]}/manifests/${match[3]}`,
    accept:
      'application/vnd.oci.image.manifest.v1+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json',
  };
}

export function assertOciImage(manifest) {
  const imageTypes = [
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
  ];
  const indexTypes = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
  ];
  requireProducer(
    manifest.schemaVersion === 2 &&
      !manifest.artifactType &&
      !manifest.subject &&
      ((imageTypes.includes(manifest.mediaType) &&
        Array.isArray(manifest.layers) &&
        [
          'application/vnd.oci.image.config.v1+json',
          'application/vnd.docker.container.image.v1+json',
        ].includes(manifest.config?.mediaType)) ||
        (indexTypes.includes(manifest.mediaType) &&
          Array.isArray(manifest.manifests) &&
          manifest.manifests.length > 0 &&
          manifest.manifests.every(
            (child) => imageTypes.includes(child.mediaType) || indexTypes.includes(child.mediaType)
          ))),
    'Not an OCI image manifest/index (artifact and signature manifests are not deployable images)'
  );
}

export async function readBounded(
  url,
  {
    token,
    accept = 'application/json',
    maxBytes = 1048576,
    allowMissing = false,
    body,
    purpose = 'Artifact',
  } = {}
) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    method: body ? 'POST' : 'GET',
    body,
    headers: {
      Accept: accept,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  readMetrics.requests++;
  if (allowMissing && response.status === 404) return null;
  requireProducer(response.ok, `${purpose} read failed: HTTP ${response.status}`);
  requireProducer(
    Number(response.headers.get('content-length') ?? 0) <= maxBytes,
    `${purpose} exceeds byte budget`
  );
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    readMetrics.responseBytes += chunk.length;
    requireProducer(length <= maxBytes, `${purpose} exceeds byte budget`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** GitHub authority read, not a descriptor's assertion that its branch was protected. */
export async function verifyProtectedSource(value, entry, githubToken) {
  const branch = encodeURIComponent(value.source.ref.replace(/^refs\/heads\//, ''));
  const root = `https://api.github.com/repos/${entry.repository}`;
  const repo = JSON.parse(await readBounded(root, { token: githubToken }));
  requireProducer(
    repo.full_name === entry.repository &&
      String(repo.id) === entry.repositoryId &&
      String(repo.owner?.id) === entry.repositoryOwnerId,
    'Repository renamed or recreated'
  );
  const result = JSON.parse(
    await readBounded(`${root}/branches/${branch}`, { token: githubToken })
  );
  requireProducer(result.protected === true, 'Producer ref is not protected');
  // Protected tip is the BASE; a historical source is BEHIND it, not AHEAD.
  // Select scalar status/OIDs only: response size is independent of commits and file patches.
  const [owner, name] = entry.repository.split('/');
  const response = JSON.parse(
    await readBounded('https://api.github.com/graphql', {
      token: githubToken,
      maxBytes: 16384,
      purpose: 'GitHub ancestry',
      body: JSON.stringify({
        query:
          'query($owner:String!,$name:String!,$ref:String!,$commit:String!){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){compare(headRef:$commit){status baseTarget{oid} headTarget{oid}}}}}',
        variables: { owner, name, ref: value.source.ref, commit: value.source.commit },
      }),
    })
  );
  const compare = response.data?.repository?.ref?.compare;
  requireProducer(
    !response.errors &&
      ['BEHIND', 'IDENTICAL'].includes(compare?.status) &&
      compare.baseTarget?.oid === result.commit.sha &&
      compare.headTarget?.oid === value.source.commit,
    'Source commit is not in protected branch history'
  );
  return repo;
}

export function signatureArguments(value, entry, bundle, statement, signer = entry.toolingCommit) {
  return [
    'verify-blob',
    '--bundle',
    bundle,
    '--certificate-identity',
    signingIdentity(entry, signer),
    '--certificate-oidc-issuer',
    'https://token.actions.githubusercontent.com',
    '--certificate-github-workflow-repository',
    value.source.repository,
    '--certificate-github-workflow-ref',
    value.source.ref,
    '--certificate-github-workflow-sha',
    value.source.commit,
    '--certificate-github-workflow-trigger',
    'push',
    statement,
  ];
}

/**
 * Git object ids of the producer's workflow file and vendored tooling tree AT the signed source
 * commit, read from GitHub (bounded scalar GraphQL), never from the producer's own claim.
 */
export async function producerSignerObjects(value, entry, githubToken) {
  requireProducer(/^[a-f0-9]{40}$/.test(value.source.commit), 'Signed source commit required');
  const [owner, name] = entry.repository.split('/');
  const response = JSON.parse(
    await readBounded('https://api.github.com/graphql', {
      token: githubToken,
      maxBytes: 16384,
      purpose: 'GitHub signer objects',
      body: JSON.stringify({
        query:
          'query($owner:String!,$name:String!,$workflow:String!,$tooling:String!){repository(owner:$owner,name:$name){workflow:object(expression:$workflow){__typename oid}tooling:object(expression:$tooling){__typename oid}}}',
        variables: {
          owner,
          name,
          workflow: `${value.source.commit}:${entry.workflow}`,
          tooling: `${value.source.commit}:${entry.toolingPath}`,
        },
      }),
    })
  );
  const repo = response.data?.repository;
  requireProducer(
    !response.errors &&
      repo?.workflow?.__typename === 'Blob' &&
      /^[a-f0-9]{40}$/.test(repo.workflow.oid) &&
      repo?.tooling?.__typename === 'Tree' &&
      /^[a-f0-9]{40}$/.test(repo.tooling.oid),
    'Producer workflow/tooling objects unavailable at the signed commit'
  );
  // The pinned tree must be self-contained: a symlink keeps the tree id stable while its target
  // outside the tree changes, and a submodule pins another repository's content.
  const [owner2, name2] = entry.repository.split('/');
  const tree = JSON.parse(
    await readBounded(
      `https://api.github.com/repos/${owner2}/${name2}/git/trees/${repo.tooling.oid}?recursive=1`,
      { token: githubToken, maxBytes: 1048576, purpose: 'GitHub tooling tree' }
    )
  );
  requireProducer(
    tree.sha === repo.tooling.oid &&
      tree.truncated === false &&
      Array.isArray(tree.tree) &&
      tree.tree.every((item) => ['100644', '100755', '040000'].includes(item.mode)),
    'Producer tooling tree must hold only regular files and directories'
  );
  return { workflowBlob: repo.workflow.oid, toolingTree: repo.tooling.oid };
}

/** Executes real cosign with Fulcio, Rekor and SCT verification enabled. Missing tools fail closed. */
export async function verifyProvenanceBytes(value, provenanceBytes, entry, options = {}) {
  requireProducer(
    hashBytes(provenanceBytes) === value.provenance.digest,
    'Provenance bytes hash mismatch'
  );
  const envelope = JSON.parse(provenanceBytes);
  const publication = envelope.statement?.predicate?.publication;
  const producerSigned = signerKind(entry) === 'producer-workflow';
  requireProducer(
    publication &&
      Object.keys(publication).sort().join(',') ===
        (producerSigned
          ? 'policyCommit,policyDigest,toolingTree,workflowBlob'
          : 'policyCommit,policyDigest,toolingCommit') &&
      /^[a-f0-9]{40}$/.test(publication.policyCommit) &&
      digestPattern.test(publication.policyDigest),
    'Signed policy provenance required'
  );
  const signer = producerSigned
    ? { workflowBlob: publication.workflowBlob, toolingTree: publication.toolingTree }
    : publication.toolingCommit;
  signingIdentity(entry, signer);
  if (producerSigned) {
    // The signed claim must equal what actually sits at the authenticated commit.
    const live = await producerSignerObjects(
      value,
      entry,
      options.githubToken ?? process.env.GH_TOKEN
    );
    requireProducer(
      live.workflowBlob === signer.workflowBlob && live.toolingTree === signer.toolingTree,
      'Signed workflow/tooling identity differs from the signed source commit'
    );
  }
  requireProducer(
    canonical(envelope.statement) === canonical(producerStatement(value, publication)),
    'Signed descriptor/subject mismatch'
  );
  requireProducer(
    envelope.bundle && typeof envelope.bundle === 'object',
    'Sigstore bundle required'
  );
  const directory = await mkdtemp(join(tmpdir(), 'producer-verify-'));
  try {
    const statement = join(directory, 'statement.json');
    const bundle = join(directory, 'bundle.json');
    await writeFile(statement, canonical(envelope.statement), { mode: 0o600 });
    await writeFile(bundle, canonical(envelope.bundle), { mode: 0o600 });
    const args = signatureArguments(value, entry, bundle, statement, signer);
    if (envelope.bundle.mediaType) args.splice(1, 0, '--new-bundle-format');
    await execute('cosign', args, {
      timeout: 120000,
      maxBuffer: 1048576,
    });
    return {
      ...authenticatedCertificateClaims(envelope.bundle, value, entry, signer),
      ...publication,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The publisher's own post-publication self-check; never an admission environment. */
export const PUBLISHER_SELF_CHECK = 'publisher-self-check';

/** Production entry point. Options are trusted caller config/credentials, not release input. */
export async function verifyPublishedProducer(value, options = {}) {
  const policy = options.policy ?? publishers;
  const entry = commissionedPublisher(
    value.component,
    policy,
    options.commissioning ?? commissioning
  );
  // Every caller names its environment; a publisher commissioned only for dev never admits into
  // prod. Only the publisher's own post-publication check uses PUBLISHER_SELF_CHECK, which
  // admits nothing (it never reaches promotion) and checks every commissioned environment.
  const environments =
    options.environment === PUBLISHER_SELF_CHECK ? entry.environments : [options.environment];
  requireProducer(
    ['dev', 'prod', PUBLISHER_SELF_CHECK].includes(options.environment) &&
      environments.every((environment) => entry.environments.includes(environment)),
    `Publisher ${value.component} is not commissioned for ${options.environment}`
  );
  if (signerKind(entry) === 'producer-workflow') {
    // A producer-signed entry discloses to public Rekor: admission re-checks the owner's
    // disclosure scope instead of trusting the producer-run (vendored) publishing guard.
    const disclosure = Object.hasOwn(authorizedPublicTransparency, entry.repository)
      ? authorizedPublicTransparency[entry.repository]
      : undefined;
    requireProducer(
      environments.every((environment) => disclosure?.environments.includes(environment)),
      `Public Rekor disclosure is not authorized for ${entry.repository} in ${options.environment}`
    );
  }
  validateProducer(value, policy);
  assertProducerPaths(value, entry);
  await verifyProtectedSource(value, entry, options.githubToken ?? process.env.GH_TOKEN);
  const request = artifactRequest(value.artifact.uri);
  const token = options.googleAccessToken ?? process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
  const artifactBytes = await readBounded(request.url, {
    token,
    accept: request.accept,
    maxBytes: value.artifact.format === 'oci-image' ? 4194304 : 268435456,
  });
  if (value.artifact.format === 'oci-image') {
    const manifest = JSON.parse(artifactBytes);
    assertOciImage(manifest);
  }
  const provenanceBytes = await readBounded(value.provenance.uri, { token });
  let authenticated;
  const digest = await verifyProducer(
    value,
    {
      artifactBytes,
      provenanceBytes,
      verifySignature: async (bytes) => {
        authenticated = await verifyProvenanceBytes(value, bytes, entry, {
          githubToken: options.githubToken,
        });
        return authenticated;
      },
    },
    policy
  );
  requireProducer(
    digestPattern.test(digest) && digest === descriptorDigest(value),
    'Descriptor digest mismatch'
  );
  return {
    ...authenticated,
    descriptorDigest: digest,
    metadataBytes:
      provenanceBytes.length +
      Buffer.byteLength(canonical(value)) +
      (value.artifact.format === 'oci-image' ? artifactBytes.length : 0),
    artifactBytesDownloaded: artifactBytes.length,
  };
}
