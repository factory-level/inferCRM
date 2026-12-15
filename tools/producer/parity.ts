import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as z from "zod";
import { PRODUCER } from "./producer-config";
import {
	type ApprovedManifest,
	type Migration,
	migration,
	type ProducerTemplate,
} from "./schemas";

function sha256(bytes: Uint8Array | string): string {
	return createHash("sha256").update(bytes).digest("hex");
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function canonical(value: Json): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (value instanceof Object) {
		const entries = Object.entries(value).sort(([a], [b]) =>
			a < b ? -1 : a > b ? 1 : 0,
		);
		return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
	}
	if (Number.isFinite(value) && !Number.isSafeInteger(value)) {
		throw new Error(`Not canonical JSON: ${String(value)}`);
	}
	return JSON.stringify(value);
}

export const digestOf = (value: Json) => `sha256:${sha256(canonical(value))}`;

type TreeEntry = { mode: string; type: string; object: string; path: string };

export class Repository {
	constructor(readonly root: string) {}

	private run(args: string[]): Buffer {
		return execFileSync("git", args, {
			cwd: this.root,
			maxBuffer: PRODUCER.limits.archiveBytes,
			stdio: ["ignore", "pipe", "pipe"],
		});
	}

	commit(revision: string): string {
		return this.run(["rev-parse", "--verify", `${revision}^{commit}`])
			.toString("utf8")
			.trim();
	}

	tree(commit: string): string {
		return this.run(["rev-parse", "--verify", `${commit}^{tree}`])
			.toString("utf8")
			.trim();
	}

	archive(commit: string): Buffer {
		return this.run(["archive", "--format=tar", commit]);
	}

	entries(commit: string): TreeEntry[] {
		return this.run(["ls-tree", "-r", "-z", "--full-tree", commit])
			.toString("utf8")
			.split("\0")
			.filter(Boolean)
			.map((line) => {
				const tab = line.indexOf("\t");
				const [mode = "", type = "", object = ""] = line
					.slice(0, tab)
					.split(" ");
				return { mode, type, object, path: line.slice(tab + 1) };
			});
	}

	blob(object: string): Buffer {
		return this.run(["cat-file", "blob", object]);
	}

	file(commit: string, path: string): Buffer | null {
		const entry = this.entries(commit).find((item) => item.path === path);
		return entry ? this.blob(entry.object) : null;
	}

	isAncestor(ancestor: string, descendant: string): boolean {
		try {
			this.run(["merge-base", "--is-ancestor", ancestor, descendant]);
			return true;
		} catch (error) {
			if ((error as { status?: number }).status === 1) return false;
			throw error;
		}
	}
}

export function migrationInventory(
	repository: Repository,
	commit: string,
): Migration[] {
	const prefix = `${PRODUCER.paths.migrations}/`;
	const nested = repository
		.entries(commit)
		.filter((entry) => entry.path.startsWith(prefix))
		.map((entry) => ({
			entry,
			parts: entry.path.slice(prefix.length).split("/"),
		}))
		.filter(({ parts }) => parts.length > 1);
	const folders = [...new Set(nested.map(({ parts }) => parts[0] ?? ""))];
	const order = folders.map((id) => {
		const sql = nested.find(
			({ parts }) =>
				parts.length === 2 &&
				parts[0] === id &&
				parts[1] === PRODUCER.paths.migrationFile,
		);
		if (!sql) {
			throw new Error(
				`Migration ${id} at ${commit} has no ${PRODUCER.paths.migrationFile}`,
			);
		}
		return {
			id,
			digest: `sha256:${sha256(repository.blob(sql.entry.object))}`,
		};
	});
	return order.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function expectedTemplate(order: Migration[]): ProducerTemplate {
	return {
		schemaVersion: 1,
		kind: "producer-artifact",
		component: PRODUCER.component,
		scope: PRODUCER.scope,
		compatibility: {
			apiMajor: PRODUCER.compatibility.apiMajor,
			requires: {
				inferlab: { ...PRODUCER.compatibility.requires.inferlab },
			},
		},
		migrations: {
			setDigest: digestOf(order),
			mode: PRODUCER.migrations.mode,
			previousReadersCompatible: true,
			order,
			after: [...PRODUCER.migrations.after],
		},
		previousRelease: null,
	};
}

export function approvedOrder(manifest: ApprovedManifest): Migration[] {
	return manifest.schema.migrations.map((id) => ({
		id,
		digest: `sha256:${manifest.schema.migrationDigests[id] ?? ""}`,
	}));
}

export function dockerInstructions(text: string): string[] {
	const instructions: string[] = [];
	let pending = "";
	let header = true;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (header && /^#\s*[a-z]+\s*=/i.test(line)) {
			instructions.push(line.replace(/\s+/g, "").toLowerCase());
			continue;
		}
		if (line === "" || line.startsWith("#")) continue;
		header = false;
		if (line.endsWith("\\")) {
			pending += `${line.slice(0, -1)} `;
			continue;
		}
		instructions.push(`${pending}${line}`.replace(/\s+/g, " ").trim());
		pending = "";
	}
	if (pending.trim() !== "")
		instructions.push(pending.replace(/\s+/g, " ").trim());
	return instructions;
}

function sameOrder(left: Migration[], right: Migration[]): boolean {
	return canonical(left) === canonical(right);
}

function isPrefix(prefix: Migration[], order: Migration[]): boolean {
	return sameOrder(prefix, order.slice(0, prefix.length));
}

export function templateProblems(
	repository: Repository,
	commit: string,
	template: ProducerTemplate,
): string[] {
	const expected = expectedTemplate(migrationInventory(repository, commit));
	if (canonical(template) === canonical(expected)) return [];
	return [
		`${PRODUCER.paths.template} does not match the migrations at ${commit}. Run: bun run producer template --write`,
	];
}

export type ParityInput = {
	repository: Repository;
	manifest: ApprovedManifest;
	legacyDockerfile: string;
	buildCommit: string;
	template: ProducerTemplate;
};

export type ParityReceipt = {
	version: string;
	approvedCommit: string;
	approvedTree: string;
	archiveDigest: string;
	archiveBytes: number;
	approvedMigrations: number;
	approvedSetDigest: string;
	buildCommit: string;
	buildMigrations: number;
	buildSetDigest: string;
	dockerfileDigest: string;
};

export type ParityResult = { problems: string[]; receipt: ParityReceipt };

export function checkParity(input: ParityInput): ParityResult {
	const { repository, manifest, buildCommit, template } = input;
	const problems: string[] = [];
	const approved = manifest.source.commit;

	const tree = repository.tree(approved);
	if (tree !== manifest.source.tree) {
		problems.push(
			`The approved commit's tree is ${tree}, not ${manifest.source.tree}`,
		);
	}

	const archive = repository.archive(approved);
	const archiveDigest = `sha256:${sha256(archive)}`;
	if (archiveDigest !== manifest.artifact.digest) {
		problems.push(
			`git archive of ${approved} is ${archiveDigest}, not the approved ${manifest.artifact.digest}`,
		);
	}
	if (archive.length !== manifest.artifact.bytes) {
		problems.push(
			`git archive of ${approved} is ${archive.length} bytes, not ${manifest.artifact.bytes}`,
		);
	}

	const declared = approvedOrder(manifest);
	const missingDigests = manifest.schema.migrations.filter(
		(id) => manifest.schema.migrationDigests[id] === undefined,
	);
	if (
		missingDigests.length > 0 ||
		Object.keys(manifest.schema.migrationDigests).length !==
			manifest.schema.migrations.length
	) {
		problems.push("The manifest's migration list and digests disagree");
	}
	if (manifest.schema.head !== (manifest.schema.migrations.at(-1) ?? null)) {
		problems.push("The manifest's schema head is not its last migration");
	}
	const atApproved = migrationInventory(repository, approved);
	if (!sameOrder(atApproved, declared)) {
		problems.push(
			`The migrations at ${approved} differ from the approved migration set`,
		);
	}

	if (!repository.isAncestor(approved, buildCommit)) {
		problems.push(
			`The build commit ${buildCommit} does not contain the approved commit ${approved}`,
		);
	}
	const atBuild = migrationInventory(repository, buildCommit);
	if (!isPrefix(declared, atBuild)) {
		problems.push(
			"An approved migration changed, moved or disappeared at the build commit",
		);
	}
	problems.push(...templateProblems(repository, buildCommit, template));

	if (template.compatibility.apiMajor !== manifest.compatibility.apiMajor) {
		problems.push("The template's apiMajor differs from the approved release");
	}
	if (
		canonical(template.compatibility.requires.inferlab) !==
		canonical(manifest.compatibility.opsApi)
	) {
		problems.push(
			"The template's InferOps range differs from the approved opsApi range",
		);
	}

	const dockerfile = repository.file(buildCommit, PRODUCER.paths.dockerfile);
	const ours = dockerInstructions(dockerfile?.toString("utf8") ?? "");
	const legacy = dockerInstructions(input.legacyDockerfile);
	if (canonical(ours) !== canonical(legacy)) {
		problems.push(
			`${PRODUCER.paths.dockerfile} does not have the legacy Dockerfile's instructions`,
		);
	}

	const ignore = repository.file(buildCommit, PRODUCER.paths.dockerignore);
	const ignored = (ignore?.toString("utf8") ?? "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	if (canonical(ignored) !== canonical([...PRODUCER.context.dockerignore])) {
		problems.push(
			`${PRODUCER.paths.dockerignore} must exclude only ${PRODUCER.context.dockerignore.join(", ")}`,
		);
	}
	for (const commit of [approved, buildCommit]) {
		const attributes = repository
			.entries(commit)
			.filter(
				(entry) =>
					entry.path === PRODUCER.context.attributesFile ||
					entry.path.endsWith(`/${PRODUCER.context.attributesFile}`),
			);
		const links = repository
			.entries(commit)
			.filter((entry) => entry.type === "commit");
		if (attributes.length > 0 || links.length > 0) {
			problems.push(
				`${commit} has git attributes or submodules, so its archive is not its checkout`,
			);
		}
	}

	return {
		problems,
		receipt: {
			version: manifest.version,
			approvedCommit: approved,
			approvedTree: tree,
			archiveDigest,
			archiveBytes: archive.length,
			approvedMigrations: atApproved.length,
			approvedSetDigest: digestOf(declared),
			buildCommit,
			buildMigrations: atBuild.length,
			buildSetDigest: digestOf(atBuild),
			dockerfileDigest: digestOf(ours),
		},
	};
}

export function imageInventoryProblems(
	output: string,
	template: ProducerTemplate,
): string[] {
	const marker = "LOCKED_MIGRATION_INVENTORY=";
	const lines = output.split("\n").filter((line) => line.startsWith(marker));
	if (lines.length !== 1)
		return ["The image printed no single migration inventory"];
	const parsed = z
		.array(migration)
		.safeParse(JSON.parse((lines[0] ?? "").slice(marker.length)));
	if (!parsed.success) return ["The image's migration inventory is malformed"];
	const order = parsed.data;
	if (digestOf(order) !== template.migrations.setDigest) {
		return [
			`The image's migration set is ${digestOf(order)}, not the template's ${template.migrations.setDigest}`,
		];
	}
	return [];
}
