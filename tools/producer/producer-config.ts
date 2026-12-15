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
		repository: "factory-level/inferops",
		workflow: ".github/workflows/_publish-producer.yml",
		commit: "37449e1678714dcbf30f5bd789dae3003f5148f8",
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
			blob: "5060efb794455d5a25ac8d55df4e8320a7789834",
		},
	},
	limits: {
		archiveBytes: 256 * 1024 * 1024,
	},
} as const;
