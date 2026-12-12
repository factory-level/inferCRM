import type { Metadata } from "next";
import { AgentSection } from "@/components/landing/agent-section";
import { LandingAnalytics } from "@/components/landing/analytics";
import { BuiltWith } from "@/components/landing/built-with";
import { CapabilitiesSection } from "@/components/landing/capabilities-section";
import { ClosingCta } from "@/components/landing/closing-cta";
import { Hero } from "@/components/landing/hero";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";

import { ProductShot } from "@/components/landing/product-shot/product-shot";

export const metadata: Metadata = {
	title: "A CRM that turns email into follow-ups",
	description:
		"Turn email threads into contact records, research companies and schedule follow-ups with InferCRM.",
};

export default function Home() {
	return (
		<div className="dark flex min-h-svh w-full flex-col items-center overflow-clip bg-background font-sans text-foreground">
			<LandingNav />
			<main className="w-full">
				<Hero />
				<div className="flex justify-center border-t border-border">
					<BuiltWith />
				</div>
				<details className="mx-auto mt-8 max-w-6xl">
					<summary className="mx-auto w-fit cursor-pointer px-4 py-3 text-sm font-medium text-accent-foreground hover:underline">
						Preview the company record
					</summary>
					<ProductShot />
				</details>
				<AgentSection />
				<CapabilitiesSection />
				<ClosingCta />
			</main>
			<LandingFooter />
			<LandingAnalytics />
		</div>
	);
}
