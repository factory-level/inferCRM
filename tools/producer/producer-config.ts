export const PRODUCER = {
	component: "infercrm",
	scope: "crm-instance",
	repository: "factory-level/inferCRM",
	legacyRepositories: ["factory-level/crm", "factory-level/inferCRM"],
	paths: {
		template: ".github/producer/infercrm.json",
		dockerfile: "docker/infercrm.Dockerfile",
		dockerignore: ".dockerignore",
		workflows: {
			verify: ".github/workflows/producer.yml",
			publish: ".github/workflows/producer-publish.yml",
		},
		migrations: "packages/db/prisma/migrations",
		migrationFile: "migration.sql",
	},
	context: {
		dockerignore: [".git"],
		attributesFile: ".gitattributes",
	},
	migrations: {
		mode: "expand",
		after: [],
	},
	compatibility: {
		apiMajor: 1,
		requires: { inferlab: { min: 1, max: 1 } },
	},
	tooling: {
		path: "tools/inferops-producer",
		entry: "scripts/producer-publish.mjs",
		files: {
			"config/releases/schemas/v1.mjs":
				"edbdcfd431c25c7ba3c274000ff2ee66cc1e8d35",
			"scripts/producer-certificate.mjs":
				"1fe89f7624b8e4538d636424b12d466e3f51297c",
			"scripts/producer-policy-snapshot.mjs":
				"69cf916994020b155b1835271fefc7444163d6d4",
			"scripts/producer-policy.cjs": "e72beb6b84160252501879b286fdce7f3f173f23",
			"scripts/producer-publish.mjs":
				"66098f246eb9301d7a79b117f7462e9bc7220acd",
			"scripts/producer-verification.mjs":
				"1f110c5fad754723352f9085be9c897911d9d5c4",
			"scripts/release-contract.mjs":
				"1ce7e42760c00cbae3f0b49062c216dcd8699fec",
			"scripts/release.mjs": "f0b368636f519d116ff77c095f88cbdc631b79f0",
		},
	},
	publish: {
		gate: "vars.INFERCRM_PRODUCER_PUBLISH == 'true'",
		environment: "producer-release",
		jobs: { prepare: "prepare", build: "build", publish: "publish" },
		deployTools: ["gcloud", "pulumi", "wrangler", "kubectl", "terraform"],
		signingTools: ["skopeo", "cosign"],
	},
	fixtures: {
		manifest: {
			path: "tools/producer/fixtures/infercrm-1.17.1.json",
			upstream: "config/releases/approved/infercrm-1.17.1.json",
			blob: "0255e0a2d74cb9ecacf9d1fd9d16b2d1deca56d1",
		},
		dockerfile: {
			path: "tools/producer/fixtures/legacy-infercrm.Dockerfile",
			upstream: "docker/infercrm.Dockerfile",
			blob: "e42f8c6ce40c308733df937c25c553bb64a77642",
		},
	},
	limits: {
		archiveBytes: 256 * 1024 * 1024,
	},
} as const;
