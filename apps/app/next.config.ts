import { loadRootEnv } from "@crm/env";
import type { NextConfig } from "next";

loadRootEnv();

const apiUrl =
	process.env.API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3001";

const allowedDevOrigins = (process.env.APP_URL ?? "")
	.split(",")
	.flatMap((origin) => {
		try {
			return [new URL(origin.trim()).hostname];
		} catch {
			return [];
		}
	});

const instance = process.env.CRM_DEV_INSTANCE;
if (instance && !/^[a-z][a-z0-9_]{0,63}$/.test(instance)) {
	throw new Error("CRM_DEV_INSTANCE must be a local instance identifier");
}

const nextConfig: NextConfig = {
	allowedDevOrigins,

	env: {
		NEXT_PUBLIC_API_URL: apiUrl,
	},

	transpilePackages: [
		"@crm/auth",
		"@crm/db",
		"@crm/env",
		"@crm/telemetry",
		"@crm/ui",
	],

	serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg"],

	images: {
		remotePatterns: [
			{ protocol: "https", hostname: "**.blob.vercel-storage.com" },
		],
	},

	cacheComponents: true,
	partialPrefetching: true,
};

if (process.env.NODE_ENV === "development" && instance) {
	nextConfig.devIndicators = false;
	nextConfig.distDir = `.next/instances/${instance}`;
}

export default nextConfig;
