"use client";

import { authClient } from "@crm/auth/client";
import { AuthButton } from "@crm/ui/components/auth-button";
import { LogoSpinner } from "@crm/ui/components/logo-spinner";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthHeading } from "@/components/auth-shell";

type State =
	| { status: "initial" | "pending" | "failed" | "ready" }
	| { status: "waiting"; wait: number };

function signInMessage(state: State) {
	switch (state.status) {
		case "initial":
			return "Continue with your company account.";
		case "pending":
			return "Signing in with your company account…";
		case "failed":
			return "Sign-in could not be completed. Try again.";
		case "ready":
			return "You can continue now.";
		case "waiting":
			return `Too many sign-in attempts. Wait ${state.wait} ${state.wait === 1 ? "second" : "seconds"} before continuing.`;
	}
}

export function CompanySignIn() {
	const [state, setState] = useState<State>({ status: "initial" });
	const attempted = useRef(false);
	const start = useCallback(async () => {
		setState({ status: "pending" });
		let retryAfter = 0;
		try {
			const result = await authClient.signIn.social({
				provider: "inferops",
				callbackURL: `${window.location.origin}/`,
				errorCallbackURL: `${window.location.origin}/sign-in?companyError=1`,
				fetchOptions: {
					onError({ response }) {
						if (response.status === 429) {
							retryAfter = Number(
								response.headers.get("X-Retry-After") ??
									response.headers.get("Retry-After"),
							);
						}
					},
				},
			});
			if (!result.error) return;
		} catch {
			setState({ status: "failed" });
			return;
		}
		setState(
			Number.isSafeInteger(retryAfter) &&
				retryAfter > 0 &&
				retryAfter * 1000 <= 2_147_483_647
				? { status: "waiting", wait: retryAfter }
				: { status: "failed" },
		);
	}, []);
	useEffect(() => {
		if (attempted.current) return;
		attempted.current = true;
		if (new URLSearchParams(location.search).has("companyError")) {
			setState({ status: "failed" });
			return;
		}
		void start();
	}, [start]);
	useEffect(() => {
		if (state.status !== "waiting") return;
		const timer = setTimeout(
			() => setState({ status: "ready" }),
			state.wait * 1000,
		);
		return () => clearTimeout(timer);
	}, [state]);
	const pending = state.status === "pending";
	return (
		<>
			<AuthHeading
				title="Company sign-in"
				description={<span role="status">{signInMessage(state)}</span>}
			/>
			<AuthButton
				type="button"
				disabled={pending || state.status === "waiting"}
				aria-busy={pending}
				className="min-h-11 w-full"
				onClick={() => void start()}
			>
				{pending && <LogoSpinner data-icon="inline-start" aria-hidden="true" />}
				Continue
			</AuthButton>
		</>
	);
}
