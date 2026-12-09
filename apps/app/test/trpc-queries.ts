import { dirname, join, relative } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dir, "..");
const FETCHES = new Set(["queryOptions", "infiniteQueryOptions", "query"]);
const TERMINALS = new Set([
	...FETCHES,
	"queryKey",
	"queryFilter",
	"pathKey",
	"pathFilter",
	"infiniteQueryKey",
	"infiniteQueryFilter",
	"mutationOptions",
	"mutationKey",
	"mutate",
]);
const HOOKS_WITH_DEPENDENCIES = new Set([
	"useEffect",
	"useLayoutEffect",
	"useMemo",
	"useCallback",
]);
const PROXIES = new Set(["TRPCOptionsProxy", "TRPCClient"]);
const BUILDERS = new Set(["lib/trpc/client.tsx", "lib/trpc/server.ts"]);
const TRPC_MEMBERS = [
	"queryOptions",
	"mutationOptions",
	"subscriptionOptions",
	"query",
	"mutate",
	"subscribe",
	"pathKey",
	"pathFilter",
];

export type QueryCalls = {
	found: Map<string, string>;
	unresolved: string[];
};

function program(entries: string[]) {
	const configPath = join(ROOT, "tsconfig.json");
	const config = ts.readConfigFile(configPath, ts.sys.readFile);
	const parsed = ts.parseJsonConfigFileContent(
		config.config,
		ts.sys,
		dirname(configPath),
	);
	return ts.createProgram(
		entries.map((entry) => join(ROOT, entry)),
		parsed.options,
	);
}

export function queriesReachedFrom(entries: string[]): QueryCalls {
	const built = program(entries);
	const checker = built.getTypeChecker();
	const found = new Map<string, string>();
	const unresolved: string[] = [];

	const isRoot = (node: ts.Node) => {
		const type = checker.getTypeAtLocation(node);
		const name = type.aliasSymbol?.getName() ?? type.getSymbol()?.getName();
		return (
			(name !== undefined && PROXIES.has(name)) ||
			[...PROXIES].some((proxy) =>
				checker.typeToString(type).startsWith(`${proxy}<`),
			)
		);
	};

	const isTrpc = (node: ts.Node): boolean => {
		if (isRoot(node)) return true;
		if (
			ts.isPropertyAccessExpression(node) &&
			!TERMINALS.has(node.name.text) &&
			pathOf(node.expression) !== null
		)
			return true;
		const type = checker.getTypeAtLocation(node);
		return TRPC_MEMBERS.some((name) =>
			type
				.getProperty(name)
				?.declarations?.some((declaration) =>
					declaration.getSourceFile().fileName.includes("/@trpc/"),
				),
		);
	};

	function pathOf(node: ts.Expression): string[] | null {
		if (isRoot(node)) return [];
		if (ts.isPropertyAccessExpression(node)) {
			const base = pathOf(node.expression);
			return base && [...base, node.name.text];
		}
		return null;
	}

	const isDeclarationName = (node: ts.Identifier) => {
		const parent = node.parent;
		return (
			(ts.isPropertyAccessExpression(parent) && parent.name === node) ||
			(ts.isVariableDeclaration(parent) && parent.name === node) ||
			(ts.isParameter(parent) && parent.name === node) ||
			(ts.isBindingElement(parent) &&
				(parent.name === node || parent.propertyName === node)) ||
			(ts.isPropertyAssignment(parent) && parent.name === node) ||
			(ts.isFunctionDeclaration(parent) && parent.name === node) ||
			ts.isImportSpecifier(parent) ||
			ts.isImportClause(parent) ||
			ts.isTypeQueryNode(parent) ||
			ts.isTypeReferenceNode(parent) ||
			ts.isQualifiedName(parent)
		);
	};

	const isHookDependency = (node: ts.Node) => {
		const list = node.parent;
		const call = list.parent;
		return (
			ts.isArrayLiteralExpression(list) &&
			ts.isCallExpression(call) &&
			call.arguments[1] === list &&
			ts.isIdentifier(call.expression) &&
			HOOKS_WITH_DEPENDENCIES.has(call.expression.text)
		);
	};

	for (const file of built.getSourceFiles()) {
		if (file.isDeclarationFile) continue;
		if (file.fileName.includes("/node_modules/")) continue;
		const where = relative(ROOT, file.fileName);
		if (where.startsWith("..") || BUILDERS.has(where)) continue;
		const flag = (node: ts.Node) =>
			unresolved.push(
				`${where}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`,
			);

		const checkUse = (node: ts.Expression) => {
			const parent = node.parent;
			if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
				const name = parent.name.text;
				if (!TERMINALS.has(name)) {
					if (!isTrpc(parent)) flag(parent);
					return;
				}
				const call = parent.parent;
				if (!ts.isCallExpression(call) || call.expression !== parent)
					return flag(parent);
				if (!FETCHES.has(name)) return;
				const path = pathOf(node);
				if (path && path.length >= 2) found.set(path.join("."), where);
				else flag(parent);
				return;
			}
			if (ts.isElementAccessExpression(parent) && parent.expression === node) {
				let top: ts.Expression = parent;
				while (
					(ts.isPropertyAccessExpression(top.parent) ||
						ts.isElementAccessExpression(top.parent)) &&
					top.parent.expression === top &&
					!(
						ts.isPropertyAccessExpression(top.parent) &&
						TERMINALS.has(top.parent.name.text)
					)
				)
					top = top.parent;
				const end = top.parent;
				const call = end.parent;
				if (
					ts.isPropertyAccessExpression(end) &&
					end.expression === top &&
					TERMINALS.has(end.name.text) &&
					!FETCHES.has(end.name.text) &&
					ts.isCallExpression(call) &&
					call.expression === end
				)
					return;
				return flag(parent);
			}
			if (isHookDependency(node)) return;
			if (
				isRoot(node) &&
				ts.isVariableDeclaration(parent) &&
				parent.initializer === node &&
				ts.isIdentifier(parent.name)
			)
				return;
			flag(node);
		};

		const visit = (node: ts.Node): void => {
			if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
				const holder = node.parent;
				const source =
					(ts.isVariableDeclaration(holder) ||
						ts.isParameter(holder) ||
						ts.isBindingElement(holder)) &&
					holder.initializer;
				if (source && isTrpc(source)) flag(node);
				for (const element of node.elements)
					if (ts.isBindingElement(element) && isTrpc(element.name))
						flag(element);
			}
			if (
				(ts.isPropertyAccessExpression(node) ||
					ts.isElementAccessExpression(node) ||
					ts.isCallExpression(node) ||
					(ts.isIdentifier(node) && !isDeclarationName(node))) &&
				isTrpc(node)
			)
				checkUse(node);
			ts.forEachChild(node, visit);
		};
		visit(file);
	}

	return { found, unresolved };
}
