import Link from "next/link";
import type { ReactNode } from "react";

import { Wordmark } from "@/components/landing/wordmark";

export function AuthShell({ children }: { children: ReactNode }) {
	return (
		<main className="dark flex min-h-svh flex-col items-center justify-center bg-background px-6 py-12 text-foreground">
			<div className="flex w-full max-w-sm flex-col gap-7">
				<Link href="/" aria-label="InferCRM home" className="w-fit">
					<Wordmark />
				</Link>
				<div
					aria-hidden="true"
					className="h-12 bg-[url('/inferlab-lines.svg')] bg-size-[100%_100%] bg-no-repeat"
				/>
				{children}
				<p className="text-sm text-muted-foreground">
					Made with love by{" "}
					<a
						href="https://trycomp.ai"
						target="_blank"
						rel="noreferrer"
						className="underline underline-offset-4 hover:text-foreground"
					>
						Comp AI
					</a>
				</p>
			</div>
		</main>
	);
}

export function AuthHeading({
	title,
	description,
}: {
	title: string;
	description: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1">
			<h1 className="text-2xl/8 font-semibold tracking-tight text-balance">
				{title}
			</h1>
			<p className="max-w-[32ch] text-sm/5 text-muted-foreground text-pretty">
				{description}
			</p>
		</div>
	);
}
