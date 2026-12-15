#!/usr/bin/env node
/** Producer-only publication. No deployment, IAM mutation or destructive registry operations. */
import { execFile } from 'node:child_process';
import { appendFile, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { authorizedPublicTransparency, signerKind, signingIdentity } from './producer-policy.cjs';
import {
  artifactRequest,
  assertOciImage,
  assertProducerPaths,
  commissionedPublisher,
  commissioning,
  PUBLISHER_SELF_CHECK,
  producerReadMetrics,
  producerStatement,
  readBounded,
  requireProducer,
  verifyProtectedSource,
  verifyProvenanceBytes,
  verifyPublishedProducer,
} from './producer-verification.mjs';
import {
  canonical,
  descriptorDigest,
  hashBytes,
  publishers,
  validateProducer,
} from './release-contract.mjs';

const execute = promisify(execFile);
const token = () => process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
const uploads = { requests: 0, submittedBodyBytes: 0, successfulBodyBytes: 0 };
export const producerUploadMetrics = () => ({ ...uploads });
// Owner authorizations of PUBLIC Rekor disclosure live in reviewed InferOps policy code
// (producer-policy.cjs), so admission enforces the same scope the publisher does.
export { authorizedPublicTransparency };

/** Source-documented broad deploy federation is not cured by adding a narrower pool. */
export function assertPublicationSafety(entry, repository) {
  requireProducer(
    entry.mode === 'active',
    'Publisher is verify-only; historical verification remains available'
  );
  requireProducer(
    entry.repository !== 'factory-level/inferops',
    'InferOps publication blocked: narrow legacy deploy federation and prove effective-IAM deployment denial before commissioning'
  );
  requireProducer(
    repository.visibility === 'public' && repository.private === false,
    'Private publication blocked: public Rekor disclosure is not authorized; GitHub private attestations require Enterprise Cloud or a reviewed private Sigstore trust implementation'
  );
  const disclosure = Object.hasOwn(authorizedPublicTransparency, entry.repository)
    ? authorizedPublicTransparency[entry.repository]
    : undefined;
  requireProducer(
    disclosure,
    'Public Rekor publication blocked pending explicit owner disclosure choice; no signing backend is commissioned'
  );
  requireProducer(
    Array.isArray(entry.environments) &&
      entry.environments.length > 0 &&
      entry.environments.every((env) => disclosure.environments.includes(env)),
    'Public Rekor disclosure is not authorized for every commissioned environment'
  );
}

/** Content-addressed writes are create-only, including racing retries (HTTP 412). */
export function gcsCreateRequest(uri) {
  const match = /^https:\/\/storage\.googleapis\.com\/([a-z0-9._-]+)\/(.+)$/.exec(uri);
  requireProducer(match && !/[\\%?#]/.test(uri), 'Invalid producer object destination');
  return `https://storage.googleapis.com/upload/storage/v1/b/${match[1]}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(match[2])}`;
}

export async function createObject(uri, bytes) {
  uploads.requests++;
  uploads.submittedBodyBytes += bytes.length;
  const response = await fetch(gcsCreateRequest(uri), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
  requireProducer(
    response.ok || response.status === 412,
    `Create-only upload failed: HTTP ${response.status}`
  );
  await response.body?.cancel();
  if (response.status === 412) {
    const existing = await readBounded(uri, { token: token(), maxBytes: 268435456 });
    requireProducer(hashBytes(existing) === hashBytes(bytes), 'Immutable upload collision');
    return false;
  }
  uploads.successfulBodyBytes += bytes.length;
  return true;
}

export function publicationKey(component, source, template, toolingCommit) {
  requireProducer(/^[a-f0-9]{40}$/.test(toolingCommit), 'Publication key requires tooling commit');
  return descriptorDigest({ component, source, template, toolingCommit });
}

export function publicationContext(
  component,
  template,
  env = process.env,
  policy = publishers,
  configured
) {
  const entry = commissionedPublisher(component, policy, configured);
  const source = { repository: env.GITHUB_REPOSITORY, commit: env.GITHUB_SHA, ref: env.GITHUB_REF };
  requireProducer(
    source.repository === entry.repository &&
      source.ref === entry.ref &&
      /^[a-f0-9]{40}$/.test(source.commit),
    'Publishing source not commissioned'
  );
  requireProducer(
    env.GITHUB_REPOSITORY_ID === entry.repositoryId &&
      env.GITHUB_EVENT_NAME === 'push' &&
      env.GITHUB_REF_PROTECTED === 'true',
    'Only protected repository pushes may publish'
  );
  requireProducer(
    env.GITHUB_WORKFLOW_REF === `${entry.repository}/${entry.workflow}@${entry.ref}`,
    'Calling workflow not commissioned'
  );
  const producerSigned = signerKind(entry) === 'producer-workflow';
  // producer-workflow: the workflow computes its own git object ids (`git rev-parse
  // HEAD:<path>`); they must name an ACCEPTED identity here, and admission re-reads them from
  // GitHub at the signed commit, so a mislabelled run can never be admitted.
  const signer = producerSigned
    ? { workflowBlob: env.PRODUCER_WORKFLOW_BLOB, toolingTree: env.PRODUCER_TOOLING_TREE }
    : entry.toolingCommit;
  if (producerSigned) signingIdentity(entry, signer);
  else
    requireProducer(
      env.PRODUCER_TOOLING_COMMIT === entry.toolingCommit,
      'Reusable workflow revision not commissioned'
    );
  requireProducer(template.component === component, 'Template component mismatch');
  requireProducer(entry.mode === 'active', 'Publisher is verify-only');
  requireProducer(
    /^[a-f0-9]{40}$/.test(env.PRODUCER_POLICY_COMMIT),
    'Exact policy commit required'
  );
  return {
    entry,
    source,
    key: publicationKey(
      component,
      source,
      template,
      producerSigned ? signer.toolingTree : entry.toolingCommit
    ),
    publication: {
      ...(producerSigned ? signer : { toolingCommit: entry.toolingCommit }),
      policyCommit: env.PRODUCER_POLICY_COMMIT,
      policyDigest: descriptorDigest({
        publishers: policy,
        commissioning: configured ?? commissioning,
      }),
    },
  };
}

/** Pointer is create-only and its value is always re-authenticated before reuse. */
export async function findPublication(context, template, options = {}) {
  const uri = `${context.entry.descriptorPrefix}requests/${context.key.slice(7)}`;
  const bytes = await readBounded(uri, { token: token(), allowMissing: true });
  if (bytes === null) return null;
  let value;
  try {
    value = JSON.parse(bytes);
    validateProducer(value, options.policy ?? publishers);
  } catch (error) {
    throw new Error(`Malformed publication pointer at ${uri}: ${error.message}`);
  }
  const expected = descriptorTemplate(
    template,
    context,
    value.artifact.digest,
    value.provenance.digest
  );
  requireProducer(
    canonical(value) === canonical(expected),
    'Retry descriptor differs from requested publication'
  );
  const receipt = await verifyPublishedProducer(value, {
    environment: PUBLISHER_SELF_CHECK,
    ...options,
  });
  return { value, receipt };
}

export function descriptorTemplate(template, context, artifactDigest, provenanceDigest) {
  const { entry, source } = context;
  const artifact = {
    format: publishers.components[template.component].format,
    digest: artifactDigest,
    uri:
      publishers.components[template.component].format === 'oci-image'
        ? `${entry.artifactPrefix}@${artifactDigest}`
        : `${entry.artifactPrefix}sha256/${artifactDigest.slice(7)}`,
  };
  return {
    ...template,
    source,
    artifact,
    provenance: {
      uri: `${entry.provenancePrefix}sha256/${provenanceDigest.slice(7)}`,
      digest: provenanceDigest,
      publisher: source.repository,
      workflow: entry.workflow,
      sourceCommit: source.commit,
      subjectDigest: artifactDigest,
    },
  };
}

export async function publishProducer(template, context, artifactFile) {
  const { entry } = context;
  assertPublicationSafety(
    entry,
    await verifyProtectedSource({ source: context.source }, entry, process.env.GH_TOKEN)
  );
  const previous = await findPublication(context, template);
  if (previous) return { ...previous, reused: true };
  let artifactBytes;
  let artifactDigest;
  if (publishers.components[template.component].format === 'oci-image') {
    const metadata = JSON.parse(await readFile(artifactFile, 'utf8'));
    artifactDigest = metadata['containerimage.digest'];
    requireProducer(/^sha256:[a-f0-9]{64}$/.test(artifactDigest), 'Buildx digest required');
    const request = artifactRequest(`${entry.artifactPrefix}@${artifactDigest}`);
    artifactBytes = await readBounded(request.url, {
      token: token(),
      accept: request.accept,
      maxBytes: 4194304,
    });
    requireProducer(hashBytes(artifactBytes) === artifactDigest, 'Pushed manifest digest mismatch');
    assertOciImage(JSON.parse(artifactBytes));
  } else {
    artifactBytes = await readFile(artifactFile);
    requireProducer(artifactBytes.length <= 268435456, 'Artifact exceeds byte budget');
    artifactDigest = hashBytes(artifactBytes);
    await createObject(`${entry.artifactPrefix}sha256/${artifactDigest.slice(7)}`, artifactBytes);
  }
  // No circular signature: the provenance locator/hash are the only unsigned fields.
  let value = descriptorTemplate(template, context, artifactDigest, `sha256:${'0'.repeat(64)}`);
  validateProducer(value);
  assertProducerPaths(value, entry);
  const directory = await mkdtemp(join(tmpdir(), 'producer-sign-'));
  try {
    const statement = producerStatement(value, context.publication);
    const statementFile = join(directory, 'statement.json');
    const bundleFile = join(directory, 'bundle.json');
    await writeFile(statementFile, canonical(statement));
    await execute('cosign', ['sign-blob', '--yes', '--bundle', bundleFile, statementFile], {
      timeout: 120000,
      maxBuffer: 1048576,
    });
    const provenance = Buffer.from(
      canonical({ statement, bundle: JSON.parse(await readFile(bundleFile, 'utf8')) })
    );
    value = descriptorTemplate(template, context, artifactDigest, hashBytes(provenance));
    await verifyProvenanceBytes(value, provenance, entry);
    await createObject(value.provenance.uri, provenance);
    const descriptorBytes = Buffer.from(canonical(value));
    requireProducer(descriptorBytes.length <= 65536, 'Descriptor exceeds 64 KiB');
    await createObject(
      `${entry.descriptorPrefix}sha256/${descriptorDigest(value).slice(7)}`,
      descriptorBytes
    );
    // Concurrent signers produce different bundles; adopt a verified winning descriptor,
    // never overwrite it. Orphan immutable objects are safe to retain.
    const pointer = `${entry.descriptorPrefix}requests/${context.key.slice(7)}`;
    try {
      await createObject(pointer, descriptorBytes);
    } catch (error) {
      if (error.message !== 'Immutable upload collision') throw error;
      const winner = await findPublication(context, template);
      requireProducer(
        winner && winner.value.artifact.digest === artifactDigest,
        'Concurrent publication produced different bytes'
      );
      return { ...winner, reused: true };
    }
    return {
      value,
      receipt: await verifyPublishedProducer(value, { environment: PUBLISHER_SELF_CHECK }),
      reused: false,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function readProducerTemplate(path) {
  const root = `${resolve('source')}/`;
  const absolute = resolve(path);
  requireProducer(
    absolute.startsWith(root) && (await realpath(absolute)) === absolute,
    'Template must be a regular producer source file, without symlinks or traversal'
  );
  const info = await lstat(absolute);
  requireProducer(
    info.isFile() && info.size <= 65536,
    'Descriptor template must be a regular file at most 64 KiB'
  );
  return JSON.parse(await readFile(absolute, 'utf8'));
}

async function main() {
  const [command, component, templatePath, artifactFile] = process.argv.slice(2);
  requireProducer(
    ['preflight', 'lookup', 'publish', 'verify'].includes(command),
    'Usage: producer-publish.mjs preflight|lookup|publish <component> <template.json> [artifact-file]; verify <descriptor.json>'
  );
  if (command === 'verify') {
    console.log(
      JSON.stringify(
        await verifyPublishedProducer(JSON.parse(await readFile(component, 'utf8')), {
          environment: PUBLISHER_SELF_CHECK,
        })
      )
    );
    return;
  }
  const template = await readProducerTemplate(templatePath);
  const context = publicationContext(component, template);
  const repository = await verifyProtectedSource(
    { source: context.source },
    context.entry,
    process.env.GH_TOKEN
  );
  assertPublicationSafety(context.entry, repository);
  if (signerKind(context.entry) !== 'producer-workflow') {
    // Reusable-workflow tooling must come from InferOps' protected history. A producer's own
    // workflow instead pins its vendored tooling by git tree id in the accepted identity.
    const tooling = context.entry.toolingSource;
    requireProducer(
      tooling?.repository === 'factory-level/inferops' &&
        ['refs/heads/develop', 'refs/heads/main'].includes(tooling.ref),
      'Protected tooling source required'
    );
    await verifyProtectedSource(
      { source: { commit: context.entry.toolingCommit, ref: tooling.ref } },
      tooling,
      process.env.PRODUCER_TOOLING_READ_TOKEN ?? process.env.GH_TOKEN
    );
  }
  const output = async (key, value) => {
    requireProducer(!String(value).includes('\n'), 'Multiline workflow output forbidden');
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  };
  if (command === 'preflight') {
    for (const key of [
      'serviceAccount',
      'workloadIdentityProvider',
      'buildCommand',
      'artifactFile',
      'dockerfile',
    ]) {
      requireProducer(typeof context.entry[key] === 'string', `Commissioned ${key} required`);
      await output(key, context.entry[key]);
    }
    await output('format', publishers.components[component].format);
    await output('image', context.entry.artifactPrefix.replace(/^oci:\/\//, ''));
    await output('request', context.key.slice(7));
    await writeFile(
      'producer-metadata-preflight.json',
      `${JSON.stringify({ reads: producerReadMetrics() })}\n`
    );
    return;
  }
  const result =
    command === 'lookup'
      ? await findPublication(context, template)
      : await publishProducer(template, context, artifactFile);
  await output('reused', String(result !== null));
  if (result) {
    await writeFile('producer-descriptor.json', `${canonical(result.value)}\n`);
    await writeFile(
      `producer-metadata-${command}.json`,
      `${JSON.stringify({ ...result.receipt, reads: producerReadMetrics(), uploads: producerUploadMetrics(), excludes: ['cosign trust-root and transparency traffic', 'build dependencies and GitHub artifact handoff', 'OCI archive push traffic', 'HTTP headers and upload response bodies'], uploadAccounting: 'payload bytes submitted to fetch, including retries; not wire egress' })}\n`
    );
    await output('descriptor_digest', result.receipt.descriptorDigest);
    console.log(JSON.stringify(result.receipt));
  }
  if (!result)
    await writeFile(
      `producer-metadata-${command}.json`,
      `${JSON.stringify({ reads: producerReadMetrics() })}\n`
    );
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
