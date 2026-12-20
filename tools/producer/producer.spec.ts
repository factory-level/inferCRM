import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { YAML } from "bun";
import * as z from "zod";
import {
	approvedOrder,
	checkParity,
	digestOf,
	dockerInstructions,
	expectedTemplate,
	imageInventoryProblems,
	migrationInventory,
	Repository,
} from "./parity";
import { PRODUCER } from "./producer-config";
import {
	type ApprovedManifest,
	type Migration,
	parseApprovedManifest,
	parseProducerTemplate,
} from "./schemas";

const root = join(import.meta.dir, "../..");
const repository = new Repository(root);
const head = repository.commit("HEAD");
const read = (path: string) => readFileSync(join(root, path));
const manifest = parseApprovedManifest(
	read(PRODUCER.fixtures.manifest.path).toString("utf8"),
);
const legacyDockerfile = read(PRODUCER.fixtures.dockerfile.path).toString(
	"utf8",
);
const template = parseProducerTemplate(
	read(PRODUCER.paths.template).toString("utf8"),
);

const parity = (overrides: {
	manifest?: ApprovedManifest;
	legacyDockerfile?: string;
	template?: typeof template;
}) =>
	checkParity({
		repository,
		manifest,
		legacyDockerfile,
		buildCommit: head,
		template,
		...overrides,
	}).problems;

const gitBlob = (bytes: Buffer) =>
	createHash("sha1")
		.update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
		.digest("hex");

describe("the pinned legacy inputs", () => {
	it("are byte for byte the InferOps files the old build reads", () => {
		for (const fixture of Object.values(PRODUCER.fixtures)) {
			expect(gitBlob(read(fixture.path))).toBe(fixture.blob);
		}
	});
});

describe("parity with the old InferOps build", () => {
	it("passes for the approved release and this commit", () => {
		expect(parity({})).toEqual([]);
	});

	it("rebuilds the approved archive digest from the same commit", () => {
		const { receipt } = checkParity({
			repository,
			manifest,
			legacyDockerfile,
			buildCommit: head,
			template,
		});
		expect(receipt.archiveDigest).toBe(manifest.artifact.digest);
		expect(receipt.archiveBytes).toBe(manifest.artifact.bytes);
		expect(receipt.approvedSetDigest).toBe(
			digestOf(migrationInventory(repository, manifest.source.commit)),
		);
	});

	it("fails when the approved archive digest differs", () => {
		const tampered = {
			...manifest,
			artifact: { ...manifest.artifact, digest: `sha256:${"0".repeat(64)}` },
		};
		expect(parity({ manifest: tampered }).join("\n")).toContain(
			"not the approved",
		);
	});

	it("fails when an approved migration's content differs", () => {
		const [first = ""] = manifest.schema.migrations;
		const tampered = {
			...manifest,
			schema: {
				...manifest.schema,
				migrationDigests: {
					...manifest.schema.migrationDigests,
					[first]: "f".repeat(64),
				},
			},
		};
		const problems = parity({ manifest: tampered }).join("\n");
		expect(problems).toContain("differ from the approved migration set");
		expect(problems).toContain("An approved migration changed");
	});

	it("fails when the approved set drops a migration", () => {
		const migrations = manifest.schema.migrations.slice(1);
		const tampered = {
			...manifest,
			schema: {
				...manifest.schema,
				migrations,
				migrationDigests: Object.fromEntries(
					migrations.map((id) => [
						id,
						manifest.schema.migrationDigests[id] ?? "",
					]),
				),
			},
		};
		expect(parity({ manifest: tampered }).join("\n")).toContain(
			"differ from the approved migration set",
		);
	});

	it("fails when the approved commit is not the source tree", () => {
		const tampered = {
			...manifest,
			source: { ...manifest.source, tree: "0".repeat(40) },
		};
		expect(parity({ manifest: tampered }).join("\n")).toContain(
			"The approved commit's tree",
		);
	});

	it("fails when the Dockerfile instructions drift", () => {
		const drifted = legacyDockerfile.replace(
			"bun install --frozen-lockfile",
			"bun install",
		);
		expect(parity({ legacyDockerfile: drifted }).join("\n")).toContain(
			"legacy Dockerfile's instructions",
		);
	});

	it("fails when the template's migration set is not this commit's", () => {
		const stale = expectedTemplate(approvedOrder(manifest).slice(1));
		expect(parity({ template: stale }).join("\n")).toContain(
			"does not match the migrations",
		);
	});

	it("fails when the InferOps range differs from the approved opsApi", () => {
		const widened = {
			...template,
			compatibility: {
				...template.compatibility,
				requires: { inferlab: { min: 1, max: 2 } },
			},
		};
		expect(parity({ template: widened }).join("\n")).toContain(
			"InferOps range differs",
		);
	});
});

class AlteredRepository extends Repository {
	constructor(
		private readonly change: {
			ancestor?: boolean;
			dockerignore?: string;
			attributes?: boolean;
		},
	) {
		super(root);
	}

	override isAncestor(ancestor: string, descendant: string): boolean {
		return this.change.ancestor ?? super.isAncestor(ancestor, descendant);
	}

	override file(commit: string, path: string): Buffer | null {
		if (
			path === PRODUCER.paths.dockerignore &&
			this.change.dockerignore !== undefined
		) {
			return Buffer.from(this.change.dockerignore);
		}
		return super.file(commit, path);
	}

	override entries(commit: string) {
		const entries = super.entries(commit);
		if (!this.change.attributes) return entries;
		return [
			...entries,
			{
				mode: "100644",
				type: "blob",
				object: "0".repeat(40),
				path: `apps/${PRODUCER.context.attributesFile}`,
			},
		];
	}
}

describe("parity with an altered repository", () => {
	const altered = (
		change: ConstructorParameters<typeof AlteredRepository>[0],
	) =>
		checkParity({
			repository: new AlteredRepository(change),
			manifest,
			legacyDockerfile,
			buildCommit: head,
			template,
		}).problems.join("\n");

	it("fails when the build commit does not contain the approved commit", () => {
		expect(altered({ ancestor: false })).toContain(
			"does not contain the approved commit",
		);
	});

	it("fails when the build context ignores more than .git", () => {
		expect(altered({ dockerignore: ".git\napps\n" })).toContain(
			"must exclude only",
		);
	});

	it("fails when git attributes can make the archive differ from the checkout", () => {
		expect(altered({ attributes: true })).toContain(
			"has git attributes or submodules",
		);
	});

	it("fails when the approved archive size differs", () => {
		const tampered = {
			...manifest,
			artifact: { ...manifest.artifact, bytes: manifest.artifact.bytes + 1 },
		};
		expect(parity({ manifest: tampered }).join("\n")).toContain(
			`not ${manifest.artifact.bytes + 1}`,
		);
	});
});

describe("Dockerfile instructions", () => {
	it("ignore comments, blank lines and line continuations", () => {
		expect(
			dockerInstructions("# note\nFROM a\n\nRUN one \\\n  && two\n"),
		).toEqual(["FROM a", "RUN one && two"]);
	});

	it("keep parser directives, so a new frontend fails parity", () => {
		expect(
			dockerInstructions("# syntax = docker/dockerfile:1\nFROM a\n"),
		).toEqual(["#syntax=docker/dockerfile:1", "FROM a"]);
	});
});

describe("the image's migration inventory", () => {
	const line = (order: Migration[]) =>
		`noise\nLOCKED_MIGRATION_INVENTORY=${JSON.stringify(order)}\n`;

	it("matches the template", () => {
		expect(
			imageInventoryProblems(line(template.migrations.order), template),
		).toEqual([]);
	});

	it("fails when a migration is missing from the image", () => {
		expect(
			imageInventoryProblems(
				line(template.migrations.order.slice(1)),
				template,
			),
		).toEqual([expect.stringContaining("not the template's")]);
	});

	it("fails without exactly one inventory line", () => {
		expect(imageInventoryProblems("", template)).toEqual([
			"The image printed no single migration inventory",
		]);
	});

	it("fails on a malformed inventory", () => {
		expect(
			imageInventoryProblems(line([]).replace("[]", "[1]"), template),
		).toEqual(["The image's migration inventory is malformed"]);
	});
});

const step = z
	.object({ run: z.string().optional(), uses: z.string().optional() })
	.loose();
const job = z
	.object({
		permissions: z.record(z.string(), z.string()).optional(),
		if: z.string().optional(),
		uses: z.string().optional(),
		needs: z.union([z.string(), z.array(z.string())]).optional(),
		environment: z.string().optional(),
		steps: z.array(step).optional(),
	})
	.loose();
const workflow = z
	.object({
		on: z.record(z.string(), z.unknown()),
		permissions: z.record(z.string(), z.string()),
		jobs: z.record(z.string(), job),
	})
	.loose();

const parseWorkflow = (path: string) =>
	workflow.parse(YAML.parse(read(path).toString("utf8")));

const toolingFiles = (directory: string): string[] =>
	readdirSync(join(root, directory), { withFileTypes: true }).flatMap(
		(entry) => {
			const path = `${directory}/${entry.name}`;
			if (entry.isDirectory()) return toolingFiles(path);
			expect(entry.isFile()).toBe(true);
			return [path];
		},
	);

describe("the vendored InferOps producer tooling", () => {
	const { path, files } = PRODUCER.tooling;

	it("holds exactly the pinned files, byte for byte", () => {
		const found = toolingFiles(path).sort();
		expect(found).toEqual(
			Object.keys(files)
				.map((file) => `${path}/${file}`)
				.sort(),
		);
		for (const [file, blob] of Object.entries(files)) {
			expect(gitBlob(read(`${path}/${file}`))).toBe(blob);
		}
	});

	it("holds only regular tracked files", () => {
		const modes = repository
			.entries("HEAD")
			.filter((entry) => entry.path.startsWith(`${path}/`))
			.map((entry) => entry.mode);
		expect(modes).toEqual(Object.keys(files).map(() => "100644"));
		expect(existsSync(join(root, ".gitmodules"))).toBe(false);
	});
});

describe("the producer workflows", () => {
	const verify = parseWorkflow(PRODUCER.paths.workflows.verify);
	const publish = parseWorkflow(PRODUCER.paths.workflows.publish);
	const names = PRODUCER.publish.jobs;
	const publishJob = publish.jobs[names.publish];
	const jobs = [
		...Object.entries(verify.jobs),
		...Object.entries(publish.jobs),
	];
	const runs = (steps: z.infer<typeof step>[] = []) =>
		steps.map((item) => item.run ?? "");

	it("read by default and grant an identity token only to publish", () => {
		expect(verify.permissions).toEqual({ contents: "read" });
		expect(publish.permissions).toEqual({ contents: "read" });
		const tokens = jobs
			.filter(([, value]) => value.permissions?.["id-token"] === "write")
			.map(([name]) => name);
		expect(tokens).toEqual([names.publish]);
		expect(publish.jobs[names.build]?.permissions).toEqual({
			contents: "read",
			packages: "read",
		});
	});

	it("run every job inline, with no reusable workflow", () => {
		expect(jobs.filter(([, value]) => value.uses)).toEqual([]);
		expect(Object.keys(verify.on)).not.toContain("workflow_call");
	});

	it("pin every action to a full commit", () => {
		const actions = jobs.flatMap(([, value]) =>
			(value.steps ?? []).flatMap((item) => (item.uses ? [item.uses] : [])),
		);
		expect(actions.length).toBeGreaterThan(0);
		for (const action of actions) {
			expect(action).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
		}
	});

	it("publish only from a release push once the variable is set", () => {
		expect(Object.keys(publish.on)).toEqual(["push"]);
		const condition = publish.jobs[names.prepare]?.if ?? "";
		expect(condition).toContain("github.event_name == 'push'");
		expect(condition).toContain("github.ref == 'refs/heads/release'");
		expect(condition).toContain(PRODUCER.publish.gate);
		expect(publish.jobs[names.build]?.needs).toBe(names.prepare);
		expect(publishJob?.needs).toEqual([names.prepare, names.build]);
	});

	it("read the InferOps deploy key only in the release environment", () => {
		const text = [verify, publish]
			.map((value) => JSON.stringify(value))
			.join("\n");
		const readers = jobs
			.filter(([, value]) =>
				JSON.stringify(value).includes("INFEROPS_POLICY_DEPLOY_KEY"),
			)
			.map(([name, value]) => [name, value.environment]);
		expect(readers).toEqual([
			[names.prepare, PRODUCER.publish.environment],
			[names.publish, PRODUCER.publish.environment],
		]);
		expect(text).not.toContain("inherit");
	});

	it("sign only with the vendored tooling, pinned by object id", () => {
		const commands = runs(publishJob?.steps);
		const scripts = commands
			.join("\n")
			.match(/node "source\/\$TOOLING\/[^"]+"/g);
		expect(scripts).toEqual([
			'node "source/$TOOLING/scripts/producer-policy-snapshot.mjs"',
			'node "source/$TOOLING/scripts/producer-publish.mjs"',
			`node "source/$TOOLING/${PRODUCER.tooling.entry}"`,
		]);
		const pin = commands.join("\n");
		expect(pin).toContain(
			`PRODUCER_WORKFLOW_BLOB=$(git -C source rev-parse HEAD:${PRODUCER.paths.workflows.publish})`,
		);
		expect(pin).toContain(
			'PRODUCER_TOOLING_TREE=$(git -C source rev-parse "HEAD:$TOOLING")',
		);
		expect(publish.env).toMatchObject({
			COMPONENT: PRODUCER.component,
			TEMPLATE: PRODUCER.paths.template,
			TOOLING: PRODUCER.tooling.path,
		});
		for (const command of commands) {
			expect(command).not.toMatch(/\b(bun|npm|npx|pnpm|yarn)\b/);
		}
		const inline = pin.match(/\bnode -e\b|docker run [^\n]*/g);
		expect(inline).toEqual([
			'docker run --rm --user "$(id -u):$(id -g)" \\',
			"node -e",
		]);
		expect(pin).toMatch(/quay\.io\/skopeo\/stable@sha256:[0-9a-f]{64}/);
	});

	it("run no deploy tool, and sign only in publish", () => {
		const deploy = new RegExp(
			`\\b(${PRODUCER.publish.deployTools.join("|")})\\b`,
		);
		const signing = new RegExp(
			`\\b(${PRODUCER.publish.signingTools.join("|")})\\b`,
		);
		for (const [name, value] of jobs) {
			for (const command of runs(value.steps)) {
				expect(command).not.toMatch(deploy);
				if (name !== names.publish) expect(command).not.toMatch(signing);
			}
		}
	});

	it("build the image the producer publishes, without an identity token", () => {
		expect(
			runs(verify.jobs.verify?.steps).some((command) =>
				command.includes(`--file ${PRODUCER.paths.dockerfile}`),
			),
		).toBe(true);
		const build = runs(publish.jobs[names.build]?.steps).join("\n");
		expect(build).toContain("ACTIONS_ID_TOKEN_REQUEST_TOKEN:-");
		expect(build).toContain("bun run producer parity");
		expect(build).toContain("bun run producer image");
		expect(build).toContain(
			'tools/producer/load-oci-archive.sh "$RUNNER_TEMP/producer-handoff/payload" infercrm:verify',
		);
		expect(build).not.toContain("docker load");
		expect(build).toContain(
			`test "$DOCKERFILE" = ${PRODUCER.paths.dockerfile}`,
		);
		const steps = publish.jobs[names.build]?.steps ?? [];
		const upload = steps.findIndex((item) =>
			item.uses?.startsWith("actions/upload-artifact@"),
		);
		const install = steps.findIndex((item) =>
			(item.run ?? "").includes("bun install"),
		);
		expect(upload).toBeGreaterThan(0);
		expect(upload).toBeLessThan(install);
	});
});
