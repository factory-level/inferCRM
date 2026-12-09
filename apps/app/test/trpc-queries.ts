import { dirname, join, relative } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dir, "..");
const FETCHES = new Set(["queryOptions", "infiniteQueryOptions", "query"]);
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
		const where = relative(ROOT, file.fileName);
		const visit = (node: ts.Node): void => {
			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				FETCHES.has(node.expression.name.text)
			) {
				const receiver = node.expression.expression;
				const path = pathOf(receiver, new Set());
				const line =
					file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
				if (path && path.length >= 2) found.set(path.join("."), where);
				else if (callsTrpc(receiver)) unresolved.push(`${where}:${line}`);
			}
			ts.forEachChild(node, visit);
		};
		visit(file);
	}

	function callsTrpc(receiver: ts.Expression) {
		const type = checker.getTypeAtLocation(receiver);
		const text = checker.typeToString(type);
		return (
			text.includes("DecorateQueryProcedure") ||
			text.includes("DecorateInfiniteQueryProcedure") ||
			text.includes("Resolver<") ||
			type.getProperty("~types") !== undefined ||
			type.getProperty("pathKey") !== undefined
		);
	}

	return { found, unresolved };
}
