/** FAC-463 wire schemas. JSON Schema draft 2020-12; no customer data in release sets. */
const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const string = (pattern) => ({ type: 'string', ...(pattern ? { pattern } : {}) });
const list = (items) => ({ type: 'array', items, uniqueItems: true });
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const literal = (value) => ({ const: value });
const integer = { type: 'integer', minimum: 1 };
const digest = string('^sha256:[0-9a-f]{64}$');
const commit = string('^[0-9a-f]{40}$');
const id = string('^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$');
const component = { enum: ['inferlab', 'agentic', 'work', 'infercrm', 'inferagent', 'inferos'] };
const environment = { enum: ['dev', 'prod', 'preview'] };
const ref = object({ uri: string('^(oci|https)://[^\\s]+$'), digest });
const range = object({ min: integer, max: integer });
const header = (kind) => ({ schemaVersion: literal(1), kind: literal(kind) });
const scopedComponents = object(
  Object.fromEntries(
    ['inferlab', 'agentic', 'work', 'infercrm', 'inferagent', 'inferos'].map((key) => [key, digest])
  )
);
// Every release includes shared inferlab; optional workloads need not be in a release.
scopedComponents.required = ['inferlab'];
const requirements = { ...scopedComponents, required: [] };
for (const key of Object.keys(requirements.properties))
  requirements.properties = {
    ...requirements.properties,
    [key]: range,
  };

export const producerArtifact = object({
  ...header('producer-artifact'),
  component,
  source: object({
    repository: string('^factory-level/[A-Za-z0-9_-]+$'),
    commit,
    ref: string('^refs/heads/[A-Za-z0-9_/-]+$'),
  }),
  artifact: object({
    ...ref.properties,
    format: { enum: ['oci-image', 'static-bundle', 'package', 'stage-receipt'] },
  }),
  provenance: object({
    ...ref.properties,
    publisher: string('^factory-level/[A-Za-z0-9_-]+$'),
    workflow: string('^\\.github/workflows/[A-Za-z0-9_-]+\\.yml$'),
    sourceCommit: commit,
    subjectDigest: digest,
  }),
  scope: { enum: ['shared-environment', 'space-instance', 'crm-instance', 'shared-stage'] },
  compatibility: object({ apiMajor: integer, requires: requirements }),
  migrations: object({
    setDigest: digest,
    mode: { enum: ['none', 'expand', 'contract'] },
    previousReadersCompatible: literal(true),
    order: list(object({ id, digest })),
    after: list(component),
  }),
  previousRelease: nullable(digest),
});

export const releaseSet = object({
  ...header('release-set'),
  environment,
  components: scopedComponents,
  migrationOrder: list(component),
  previousReleaseSet: nullable(digest),
  digest,
});

const workload = { enum: ['work', 'infercrm', 'inferagent', 'inferos'] };
const bindingRef = object({ workload, bindingId: id, generation: integer });
export const customerLock = object({
  ...header('customer-lock'),
  environment,
  tenantId: id,
  spaceId: id,
  releaseSetDigest: digest,
  previousDeployment: nullable(digest),
  bindings: list(bindingRef),
});

/** Trusted runtime input from FAC-378, never a checked-in customer catalogue. */
export const bindingSnapshot = object({
  ...header('binding-snapshot'),
  environment,
  tenantId: id,
  spaceId: id,
  bindings: list(
    object({
      ...bindingRef.properties,
      tenantId: id,
      spaceId: id,
      environment,
      status: literal('active'),
    })
  ),
});

export const schemas = {
  'producer-artifact': producerArtifact,
  'release-set': releaseSet,
  'customer-lock': customerLock,
  'binding-snapshot': bindingSnapshot,
};

/** Export any schema for producer tooling: node config/releases/schemas/v1.mjs <kind>. */
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const schema = schemas[process.argv[2]];
  if (!schema)
    throw new Error('Expected producer-artifact, release-set, customer-lock or binding-snapshot');
  console.log(
    JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...schema }, null, 2)
  );
}
