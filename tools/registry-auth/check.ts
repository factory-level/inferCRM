import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { REGISTRY_AUTH } from "./config";

const authPrefix = `//${REGISTRY_AUTH.host}/:_authToken=`;
const tokenReference = `\${${REGISTRY_AUTH.tokenVariable}}`;
const authLine = `${authPrefix}${tokenReference}`;

function fail(lines: string[]): never {
	console.error(
		[
			`Installing needs read access to the private package ${REGISTRY_AUTH.packageName} on GitHub Packages.`,
			...lines,
			`See ${REGISTRY_AUTH.setupDoc}.`,
		].join("\n"),
	);
	process.exit(1);
}

function configuredToken(): string {
	const files = [
		join(homedir(), ".npmrc"),
		join(process.cwd(), ".npmrc"),
	].filter((path) => existsSync(path));
	const line = files
		.flatMap((path) => readFileSync(path, "utf8").split("\n"))
		.map((entry) => entry.trim())
		.find((entry) => entry.startsWith(authPrefix));
	if (!line) {
		fail([
			`No auth line for ${REGISTRY_AUTH.host}. Add this line to ~/.npmrc: ${authLine}`,
		]);
	}
	const value = line.slice(authPrefix.length);
	if (value !== tokenReference) {
		return value;
	}
	const token = process.env[REGISTRY_AUTH.tokenVariable]?.trim();
	if (!token) {
		fail([
			`${REGISTRY_AUTH.tokenVariable} is not set. Set it to a GitHub token with read:packages.`,
			`With the GitHub CLI: export ${REGISTRY_AUTH.tokenVariable}=$(gh auth token)`,
		]);
	}
	return token;
}

const token = configuredToken();
const response = await fetch(
	`https://${REGISTRY_AUTH.host}/${REGISTRY_AUTH.packageName.replace("/", "%2f")}`,
	{ headers: { authorization: `Bearer ${token}` } },
);

if (response.status === 401) {
	fail([
		"GitHub Packages rejects the token (401). The token is invalid or expired.",
	]);
}
if (response.status === 403 || response.status === 404) {
	fail([
		`GitHub Packages refuses the token (${response.status}).`,
		"The token needs the read:packages scope and access to the factory-level package.",
		"With the GitHub CLI: gh auth refresh -h github.com -s read:packages",
		"In GitHub Actions: the job needs permissions: packages: read, and the repository needs read access in the package settings.",
	]);
}
if (!response.ok) {
	fail([`GitHub Packages answers ${response.status}.`]);
}
