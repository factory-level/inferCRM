"use client";

import { Button } from "@crm/ui/components/button";
import { useState } from "react";

const samples = [
	{
		name: "Maya Chen",
		company: "Northline Studio",
		date: "Mar 12",
		subject: "Pilot proposal",
		body: "We’re ready to review the pilot. Could you send the proposal on March 18?",
		next: "Send the pilot proposal",
		due: "Mar 18",
	},
	{
		name: "Ellis Reed",
		company: "Oakwell Design",
		date: "Apr 8",
		subject: "Team rollout",
		body: "Our team is growing. Can we talk about adding ten more seats on April 15?",
		next: "Discuss ten additional seats",
		due: "Apr 15",
	},
] as const;

export function RecordExample() {
	const [index, setIndex] = useState(0);
	const item = samples[index] ?? samples[0];
	return (
		<section
			aria-label="Example customer record"
			className="min-w-0 rounded-lg border border-border bg-card shadow-md"
		>
			<div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-7">
				<h2 className="text-sm font-semibold">Example workflow</h2>
				<Button
					variant="outline"
					size="lg"
					onClick={() => setIndex((index + 1) % samples.length)}
				>
					Next example
				</Button>
			</div>
			<div aria-live="polite" aria-atomic="true" className="px-5 py-6 sm:p-8">
				<div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
					<span>From {item.name}</span>
					<span className="shrink-0 tabular-nums">{item.date}</span>
				</div>
				<p className="mt-3 text-xl font-semibold tracking-tight">
					{item.subject}
				</p>
				<p className="mt-2 text-base leading-6 text-pretty">{item.body}</p>
				<div
					aria-hidden="true"
					className="my-5 h-12 bg-[url('/inferlab-lines.svg')] bg-size-[100%_100%] bg-no-repeat"
				/>
				<dl className="divide-y divide-border">
					<div className="pb-4">
						<dt className="text-sm text-muted-foreground">Contact created</dt>
						<dd className="mt-1 font-medium">
							{item.name}{" "}
							<span className="text-muted-foreground">· {item.company}</span>
						</dd>
					</div>
					<div className="pt-4">
						<dt className="text-sm text-muted-foreground">
							Follow-up scheduled
						</dt>
						<dd className="mt-1 flex flex-wrap justify-between gap-2 font-medium">
							{item.next}
							<span className="text-accent-foreground tabular-nums">
								{item.due}
							</span>
						</dd>
					</div>
				</dl>
			</div>
		</section>
	);
}
