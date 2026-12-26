import "@crm/ui/globals.css";
import { TooltipProvider } from "@crm/ui/components/tooltip";
import { cn } from "@crm/ui/lib/utils";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Suspense } from "react";
import { AppToaster } from "@/components/app-toaster";
import { LocalDateTimeHydrator } from "@/components/local-date-time";
import { ThemeProvider } from "@/components/theme-provider";
import { TRPCReactProvider } from "@/lib/trpc/client";

const fontSans = localFont({
	src: "./fonts/geist-latin-wght-normal.woff2",
	weight: "100 900",
	variable: "--font-geist-sans",
});

const fontMono = localFont({
	src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
	weight: "100 800",
	variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
	applicationName: "InferCRM",
	title: {
		default: "InferCRM",
		template: "%s · InferCRM",
	},
	description:
		"Manage contacts, companies, deals and customer conversations in InferCRM.",
	icons: {
		icon: [
			{ url: "/favicon.svg", type: "image/svg+xml" },
			{ url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
		],
		apple: "/apple-touch-icon.png",
	},
	manifest: "/site.webmanifest",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html
			lang="en"
			suppressHydrationWarning
			className={cn(fontSans.variable, fontMono.variable, "h-full antialiased")}
		>
			<body className="flex min-h-full flex-col font-sans">
				<NuqsAdapter>
					<TRPCReactProvider showDevtools={!process.env.CRM_DEV_INSTANCE}>
						<ThemeProvider>
							<TooltipProvider>{children}</TooltipProvider>
							<Suspense>
								<AppToaster />
							</Suspense>
						</ThemeProvider>
					</TRPCReactProvider>
				</NuqsAdapter>
				<LocalDateTimeHydrator />
			</body>
		</html>
	);
}
