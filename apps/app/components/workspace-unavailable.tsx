"use client";

import { Button } from "@crm/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@crm/ui/components/empty";
import { PageShell, PageShellTitle } from "@crm/ui/components/page-shell";
import Link from "next/link";
import { useWorkspaceUrl } from "@/lib/use-workspace-url";

export function WorkspaceUnavailable({ title }: { title: string }) {
	const workspaceUrl = useWorkspaceUrl();
	return (
		<PageShell>
			<PageShellTitle>{title}</PageShellTitle>
			<Empty>
				<EmptyHeader>
					<EmptyTitle>This section is unavailable</EmptyTitle>
					<EmptyDescription>
						This CRM uses InferLab permissions. They do not include access to
						this section.
					</EmptyDescription>
				</EmptyHeader>
				<Button asChild>
					<Link href={workspaceUrl()}>Back to overview</Link>
				</Button>
			</Empty>
		</PageShell>
	);
}
