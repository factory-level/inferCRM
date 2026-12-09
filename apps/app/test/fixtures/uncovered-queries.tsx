import { useQuery } from "@tanstack/react-query";
import type { TRPCOptionsProxy } from "@trpc/tanstack-react-query";
import type { AppRouter } from "api/app-router";
import { useTRPC } from "@/lib/trpc/client";
import { getServerTrpcClient } from "@/lib/trpc/server";

export function PlainChains() {
	const client = useTRPC();
	useQuery(client.tracking.sources.queryOptions());
	useQuery(useTRPC().activities.myTasks.queryOptions({}));
	return null;
}

export async function ServerQuery() {
	await getServerTrpcClient().users.me.query();
	return null;
}

function settingsOf(proxy: TRPCOptionsProxy<AppRouter>) {
	return proxy.tracking.settings.queryOptions();
}

export function Untraceable() {
	const client = useTRPC();
	useQuery(settingsOf(client));
	const { tracking } = useTRPC();
	const {
		tracking: {
			sources: { queryOptions },
		},
	} = useTRPC();
	const router = client.tracking;
	const options = client.tracking.sources.queryOptions;
	const procedures = [client.tracking.sources];
	const key = "settings";
	useQuery(client.tracking[key].queryOptions());
	return [tracking, queryOptions, router, options, procedures].length;
}
