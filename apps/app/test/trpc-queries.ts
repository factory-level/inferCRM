import { dirname, join, relative } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dir, "..");
const FETCHES = new Set(["queryOptions", "infiniteQueryOptions", "query"]);
const KEYS = new Set([
	"queryKey",
	"queryFilter",
	"pathKey",
	"pathFilter",
	"infiniteQueryKey",
	"infiniteQueryFilter",
	"mutationOptions",
	"mutationKey",
	"mutate",
	"subscriptionOptions",
	"subscribe",
]);
const isMethod = (name: string) => FETCHES.has(name) || KEYS.has(name);
const PROXIES = new Set(["TRPCOptionsProxy", "TRPCClient"]);

export type QueryCalls = {
	found: Map<string, string>;
	unresolved: string[];
};

const aliasName = (type: ts.Type) =>
	type.aliasSymbol?.getName() ?? type.getSymbol()?.getName();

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

	const isProxy = (node: ts.Node) => {
		const type = checker.getTypeAtLocation(node);
		const name = aliasName(type);
		return (
			(name !== undefined && PROXIES.has(name)) ||
			[...PROXIES].some((proxy) =>
				checker.typeToString(type).startsWith(`${proxy}<`),
			)
		);
	};

	const pathOf = (node: ts.Node, seen: Set<ts.Node>): string[] | null => {
		if (seen.has(node)) return null;
		seen.add(node);
		if (isProxy(node)) return [];
		if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node))
			return pathOf(node.expression, seen);
		if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
			return pathOf(node.expression, seen);
		if (ts.isPropertyAccessExpression(node)) {
			const base = pathOf(node.expression, seen);
			return base && [...base, node.name.text];
		}
		if (
			ts.isElementAccessExpression(node) &&
			ts.isStringLiteralLike(node.argumentExpression)
		) {
			const base = pathOf(node.expression, seen);
			return base && [...base, node.argumentExpression.text];
		}
		if (ts.isIdentifier(node)) {
			const symbol = checker.getSymbolAtLocation(node);
			const target =
				symbol && symbol.flags & ts.SymbolFlags.Alias
					? checker.getAliasedSymbol(symbol)
					: symbol;
			const declaration = target?.declarations?.[0];
			if (!declaration) return null;
			if (ts.isVariableDeclaration(declaration) && declaration.initializer)
				return pathOf(declaration.initializer, seen);
			if (ts.isBindingElement(declaration)) {
				const pattern = declaration.parent;
				const key = declaration.propertyName ?? declaration.name;
				if (!ts.isObjectBindingPattern(pattern) || !ts.isIdentifier(key))
					return null;
				const holder = pattern.parent;
				if (!ts.isVariableDeclaration(holder) || !holder.initializer)
					return null;
				const base = pathOf(holder.initializer, seen);
				return base && [...base, key.text];
			}
			return null;
		}
		return null;
	};

	for (const file of built.getSourceFiles()) {
		if (file.isDeclarationFile) continue;
		if (file.fileName.includes("/node_modules/")) continue;
		if (relative(ROOT, file.fileName).startsWith("..")) continue;
		const where = relative(ROOT, file.fileName);
		const flag = (node: ts.Node) =>
			unresolved.push(
				`${where}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`,
			);
		const visit = (node: ts.Node): void => {
			if (
				(ts.isPropertyAccessExpression(node) ||
					ts.isElementAccessExpression(node)) &&
				isTrpc(node.expression)
			)
				checkMember(node, flag);
			if (
				ts.isVariableDeclaration(node) &&
				ts.isObjectBindingPattern(node.name) &&
				node.initializer &&
				isTrpc(node.initializer)
			)
				for (const element of node.name.elements) {
					const key = element.propertyName ?? element.name;
					if (!ts.isIdentifier(key) || isMethod(key.text)) flag(element);
				}
			ts.forEachChild(node, visit);
		};
		visit(file);
	}

	function isTrpc(node: ts.Expression) {
		return pathOf(node, new Set()) !== null || callsTrpc(node);
	}

	function checkMember(
		node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
		flag: (node: ts.Node) => void,
	) {
		let parent = node.parent;
		while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
		if (
			(ts.isPropertyAccessExpression(parent) ||
				ts.isElementAccessExpression(parent)) &&
			parent.expression === node
		)
			return;
		const name = ts.isPropertyAccessExpression(node)
			? node.name.text
			: ts.isStringLiteralLike(node.argumentExpression)
				? node.argumentExpression.text
				: null;
		if (name === null) return flag(node);
		if (ts.isCallExpression(parent) && parent.expression === node) {
			if (!isMethod(name)) return flag(node);
			if (!FETCHES.has(name)) return;
			const path = pathOf(node.expression, new Set());
			if (path && path.length >= 2)
				found.set(
					path.join("."),
					relative(ROOT, node.getSourceFile().fileName),
				);
			else flag(node);
			return;
		}
		if (isMethod(name)) return flag(node);
		if (ts.isVariableDeclaration(parent) && parent.initializer === node) return;
		const path = pathOf(node, new Set());
		if (path && isProcedure(node))
			found.set(path.join("."), relative(ROOT, node.getSourceFile().fileName));
		else flag(node);
	}

	function fromTrpc(type: ts.Type, names: readonly string[]) {
		return names.some((name) =>
			type
				.getProperty(name)
				?.declarations?.some((declaration) =>
					declaration.getSourceFile().fileName.includes("/@trpc/"),
				),
		);
	}

	function isProcedure(node: ts.Expression) {
		return fromTrpc(checker.getTypeAtLocation(node), [
			"queryOptions",
			"mutationOptions",
			"subscriptionOptions",
			"query",
			"mutate",
			"subscribe",
		]);
	}

	function callsTrpc(node: ts.Expression) {
		return (
			isProcedure(node) ||
			fromTrpc(checker.getTypeAtLocation(node), ["pathKey", "pathFilter"])
		);
	}

	return { found, unresolved };
}
