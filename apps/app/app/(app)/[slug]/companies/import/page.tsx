import { env } from "@crm/auth/env";
import {
	PageShell,
	PageShellContent,
	PageShellDescription,
	PageShellHeader,
	PageShellHeading,
	PageShellLoading,
	PageShellTitle,
} from "@crm/ui/components/page-shell";
import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceUnavailable } from "@/components/workspace-unavailable";
import { workspaceUrl } from "@/lib/workspace-url";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = {
	title: "Import Companies",
};

export default function ImportCompaniesPage({
	params,
}: PageProps<"/[slug]/companies/import">) {
	if (env.inferops) return <WorkspaceUnavailable title="Import customers" />;
	return (
		<PageShell>
			<PageShellHeader>
				<PageShellHeading>
					<PageShellTitle>Import companies</PageShellTitle>
					<PageShellDescription>
						Upload a CSV file and match its columns to company fields.
					</PageShellDescription>
				</PageShellHeading>
			</PageShellHeader>
			<PageShellContent>
				<Suspense fallback={<PageShellLoading />}>
					<ImportWizardForWorkspace params={params} />
				</Suspense>
			</PageShellContent>
		</PageShell>
	);
}

async function ImportWizardForWorkspace({
	params,
}: Pick<PageProps<"/[slug]/companies/import">, "params">) {
	const { slug } = await params;
	return <ImportWizard companiesUrl={workspaceUrl(slug, "/companies")} />;
}
