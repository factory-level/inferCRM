import { useQuery } from "@tanstack/react-query";
import type { TRPCOptionsProxy } from "@trpc/tanstack-react-query";
import type { AppRouter } from "api/app-router";
import { useTRPC } from "@/lib/trpc/client";
import { getServerTrpcClient } from "@/lib/trpc/server";

function settingsOf(proxy: TRPCOptionsProxy<AppRouter>) {
	return proxy.tracking.settings.queryOptions();
}

export function AliasedClient() {
	const client = useTRPC();
	const { tracking } = useTRPC();
	const { myTasks: tasks } = client.activities;
	useQuery(client.tracking.sources.queryOptions());
	useQuery(tracking.settings.queryOptions());
	useQuery(tasks.queryOptions({}));
	useQuery(settingsOf(client));
	return null;
}

export function SubProxyWrapper({
	router,
}: {
	router: TRPCOptionsProxy<AppRouter>["google"];
}) {
	useQuery(router.status.queryOptions());
	return null;
}

export async function ServerQuery() {
	await getServerTrpcClient().users.me.query();
	return null;
}

export function MethodAlias() {
	const client = useTRPC();
	const options = client.tracking.sources.queryOptions;
	const { queryOptions } = client.tracking.settings;
	useQuery(options());
	useQuery(queryOptions());
	return null;
}

export function EscapingValues() {
	const client = useTRPC();
	const procedures = [client.tracking.sources];
	const routers = [client.tracking];
	return procedures.length + routers.length;
}
