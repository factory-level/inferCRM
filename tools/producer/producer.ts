import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
	checkParity,
	expectedTemplate,
	imageInventoryProblems,
	migrationInventory,
	Repository,
	templateProblems,
} from "./parity";
import { PRODUCER } from "./producer-config";
import { parseApprovedManifest, parseProducerTemplate } from "./schemas";

const root = join(import.meta.dir, "../..");
const repository = new Repository(root);

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		commit: { type: "string", default: "HEAD" },
		manifest: { type: "string", default: PRODUCER.fixtures.manifest.path },
		dockerfile: { type: "string", default: PRODUCER.fixtures.dockerfile.path },
		inventory: { type: "string" },
		write: { type: "boolean", default: false },
	},
});

const readText = (path: string) => readFileSync(resolve(root, path), "utf8");
const readTemplate = () =>
	parseProducerTemplate(readText(PRODUCER.paths.template));

type Report = Record<string, string | number>;

function finish(problems: string[], result: Report) {
	console.log(JSON.stringify(result, null, 2));
	for (const problem of problems) console.error(`::error::${problem}`);
	process.exitCode = problems.length > 0 ? 1 : 0;
}

const commit = repository.commit(values.commit);

switch (positionals[0]) {
	case "template": {
		if (values.write) {
			const template = expectedTemplate(migrationInventory(repository, commit));
			writeFileSync(
				join(root, PRODUCER.paths.template),
				`${JSON.stringify(template, null, "\t")}\n`,
			);
			finish([], { written: PRODUCER.paths.template, commit });
			break;
		}
		const template = readTemplate();
		finish(templateProblems(repository, commit, template), {
			commit,
			setDigest: template.migrations.setDigest,
			migrations: template.migrations.order.length,
		});
		break;
	}
	case "parity": {
		const { problems, receipt } = checkParity({
			repository,
			manifest: parseApprovedManifest(readText(values.manifest)),
			legacyDockerfile: readText(values.dockerfile),
			buildCommit: commit,
			template: readTemplate(),
		});
		finish(problems, receipt);
		break;
	}
	case "image": {
		if (!values.inventory) throw new Error("image needs --inventory <file>");
		const template = readTemplate();
		finish(
			imageInventoryProblems(readFileSync(values.inventory, "utf8"), template),
			{ setDigest: template.migrations.setDigest },
		);
		break;
	}
	default:
		throw new Error(
			"Usage: bun run producer template [--write] | parity [--manifest <path>] [--dockerfile <path>] | image --inventory <file> [--commit <revision>]",
		);
}
