import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpLink } from "@trpc/client";
import {
	createTRPCContext,
	createTRPCOptionsProxy,
} from "@trpc/tanstack-react-query";
import type { AppRouter } from "api/app-router";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { renderToStaticMarkup } from "react-dom/server";

const REFUSED = "Your company access does not permit this CRM operation.";

const anchor = { dealId: "deal-1" };

async function renderTimeline(state: (key: readonly unknown[]) => void) {
	const { TRPCProvider, useTRPC } = createTRPCContext<AppRouter>();
	mock.module("@/lib/trpc/client", () => ({ useTRPC }));
	const { Timeline } = await import("@/components/crm/timeline/timeline");
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false, retryOnMount: false } },
	});
	const trpcClient = createTRPCClient<AppRouter>({
		links: [httpLink({ url: "http://127.0.0.1:1/api/trpc" })],
	});
	const trpc = createTRPCOptionsProxy<AppRouter>({
		client: trpcClient,
		queryClient,
	});
	const { queryKey } = trpc.activities.timeline.infiniteQueryOptions(
		{ ...anchor, filter: "history" },
		{ getNextPageParam: () => undefined },
	);
	const query = queryClient.getQueryCache().build(queryClient, { queryKey });
	state(queryKey);
	return {
		query,
		html: () =>
			renderToStaticMarkup(
				<NuqsTestingAdapter>
					<QueryClientProvider client={queryClient}>
						<TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
							<Timeline anchor={anchor} />
						</TRPCProvider>
					</QueryClientProvider>
				</NuqsTestingAdapter>,
			),
	};
}

const note = {
	id: "activity-1",
	type: "NOTE",
	subject: null,
	body: "Called about the panel upgrade",
	occurredAt: "2026-12-01T10:00:00.000Z",
	dueAt: null,
	completedAt: null,
	meta: null,
	createdAt: "2026-12-01T10:00:00.000Z",
	createdBy: { id: "u1", name: "Pat", email: "pat@example.test", image: null },
	company: null,
	contact: null,
	deal: null,
	emailThread: null,
	calendarEvent: null,
};

test("a refused Activity tab says so instead of showing an empty timeline", async () => {
	const rendered = await renderTimeline(() => undefined);
	rendered.query.setState({
		status: "error",
		error: new Error(REFUSED),
		fetchStatus: "idle",
	});
	const html = rendered.html();
	expect(html).toContain("Activity could not be loaded.");
	expect(html).toContain(REFUSED);
});

test("a failed refresh keeps the cached entries and notes the failure", async () => {
	const rendered = await renderTimeline(() => undefined);
	rendered.query.setState({
		status: "error",
		error: new Error(REFUSED),
		fetchStatus: "idle",
		data: {
			pages: [{ entries: [note], nextCursor: null }],
			pageParams: [null],
		},
		dataUpdatedAt: Date.now(),
	});
	const html = rendered.html();
	expect(html).toContain("Called about the panel upgrade");
	expect(html).toContain("Couldn&#x27;t refresh activity");
	expect(html).not.toContain("Activity could not be loaded.");
});
