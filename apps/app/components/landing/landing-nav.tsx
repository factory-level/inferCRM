import Link from "next/link";
import { Wordmark } from "./wordmark";

export function LandingNav() {
	return (
		<header className="relative flex h-16 w-full shrink-0 items-center justify-center border-border border-b">
			<nav
				aria-label="Main"
				className="flex w-full max-w-6xl items-center justify-between gap-8 px-6"
			>
				<Link href="/" aria-label="InferCRM home">
					<Wordmark />
				</Link>
				<Link
					href="/sign-in"
					className="py-2 text-sm font-medium hover:underline underline-offset-4"
				>
					Sign in
				</Link>
			</nav>
		</header>
	);
}
