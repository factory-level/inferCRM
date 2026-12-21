"use client";

import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc/client";

export function useAgentEnabled(): boolean {
	const trpc = useTRPC();
	const query = useQuery({
		...trpc.settings.agentStatus.queryOptions(),
		staleTime: Number.POSITIVE_INFINITY,
	});
	return query.data?.enabled ?? false;
}
