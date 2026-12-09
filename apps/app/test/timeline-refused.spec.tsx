import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpLink } from "@trpc/client";
import { createTRPCContext } from "@trpc/tanstack-react-query";
import type { AppRouter } from "api/app-router";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { renderToStaticMarkup } from "react-dom/server";

const REFUSED = "Your company access does not permit this CRM operation.";

test("a refused Activity tab says so instead of showing an empty timeline", async () => {
	const { TRPCProvider, useTRPC } = createTRPCContext<AppRouter>();
	mock.module("@/lib/trpc/client", () => ({ useTRPC }));
	const { Timeline } = await import("@/components/crm/timeline/timeline");

	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false, retryOnMount: false } },
	});
	const trpcClient = createTRPCClient<AppRouter>({
		links: [httpLink({ url: "http://127.0.0.1:1/api/trpc" })],
	});
	const anchor = { dealId: "deal-1" };
	const { createTRPCOptionsProxy } = await import("@trpc/tanstack-react-query");
	const trpc = createTRPCOptionsProxy<AppRouter>({
		client: trpcClient,
		queryClient,
	});
	const { queryKey } = trpc.activities.timeline.infiniteQueryOptions(
		{ ...anchor, filter: "history" },
		{ getNextPageParam: () => undefined },
	);
	queryClient
		.getQueryCache()
		.build(queryClient, { queryKey })
		.setState({
			status: "error",
			error: new Error(REFUSED),
			fetchStatus: "idle",
		});

	const html = renderToStaticMarkup(
		<NuqsTestingAdapter>
			<QueryClientProvider client={queryClient}>
				<TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
					<Timeline anchor={anchor} />
				</TRPCProvider>
			</QueryClientProvider>
		</NuqsTestingAdapter>,
	);
	expect(html).toContain("Activity could not be loaded.");
	expect(html).toContain(REFUSED);
});
