import { env } from "@crm/auth/env";
import { inferopsCompanyApps } from "@crm/auth/inferops";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AccountMenu, AccountMenuFallback } from "@/components/account-menu";
import { QuickSwitcher } from "@/components/crm/quick-switcher";
import { RecordSheetHost } from "@/components/crm/record-sheet/record-sheet-host";
import { RecordStackBoundary } from "@/components/crm/record-sheet/record-stack";
import { CustomerAppSwitcher } from "@/components/customer-app-switcher";
import { EnrichmentQueue } from "@/components/enrichment-queue";
import { MobileNavProvider } from "@/components/mobile-nav";
import { CrmSpaceSwitcher } from "@/components/space-switcher";
import { WorkspaceNav, WorkspaceNavFallback } from "@/components/workspace-nav";
import { WorkspaceShell } from "@/components/workspace-shell";
import { requireMailboxAccess } from "@/lib/session";
import { HydrateClient } from "@/lib/trpc/hydrate";
import { getServerQueryClient, getServerTrpc } from "@/lib/trpc/server";
import { IntegratedWorkspace } from "@/lib/workspace-mode";

export const instant = false;

export default function AppLayout({
	children,
	params,
}: LayoutProps<"/[slug]">) {
	return (
		<IntegratedWorkspace value={Boolean(env.inferops)}>
			<MobileNavProvider>
				<RecordStackBoundary>
					<WorkspaceShell
						sidebar={
							<Suspense fallback={<WorkspaceNavFallback />}>
								<WorkspaceSidebar />
							</Suspense>
						}
						end={
							<Suspense fallback={<AccountMenuFallback />}>
								<WorkspaceAccount params={params} />
							</Suspense>
						}
					>
						{children}
					</WorkspaceShell>

					<Suspense fallback={null}>
						<RecordSheetHost />
					</Suspense>

					<Suspense fallback={null}>
						<QuickSwitcher />
					</Suspense>
				</RecordStackBoundary>
			</MobileNavProvider>
		</IntegratedWorkspace>
	);
}

async function loadWorkspace() {
	try {
		return await getServerQueryClient().fetchQuery(
			getServerTrpc().workspace.get.queryOptions(),
		);
	} catch (error) {
		unstable_rethrow(error);
		return null;
	}
}

async function WorkspaceSidebar() {
	await connection();
	const workspace = await loadWorkspace();

	return <WorkspaceNav initialWorkspace={workspace ?? undefined} />;
}

async function WorkspaceAccount({
	params,
}: Pick<LayoutProps<"/[slug]">, "params">) {
	await connection();
	const [{ user, session }, { slug }, workspace] = await Promise.all([
		requireMailboxAccess(),
		params,
		loadWorkspace(),
	]);

	if (workspace && workspace.slug !== slug) notFound();
	const apps = await inferopsCompanyApps(session.id, user.id).catch(() => null);

	return (
		<HydrateClient>
			{apps ? (
				<CrmSpaceSwitcher
					spaces={apps.spaces}
					own={apps.own}
					active={apps.active}
					version={apps.version}
					activePlan={apps.activePlan}
				/>
			) : null}
			{apps ? <CustomerAppSwitcher apps={apps} /> : null}
			<EnrichmentQueue />
			<AccountMenu
				user={{
					name: user.name,
					email: user.email,
					image: user.image ?? null,
				}}
			/>
		</HydrateClient>
	);
}
