"use client";

import { authClient } from "@crm/auth/client";
import { Button } from "@crm/ui/components/button";
import { useCallback, useEffect, useRef, useState } from "react";

export function CompanySignIn() {
	const [failed, setFailed] = useState(false);
	const attempted = useRef(false);
	const start = useCallback(async () => {
		setFailed(false);
		const result = await authClient.signIn.oauth2({
			providerId: "inferops",
			callbackURL: `${window.location.origin}/`,
			errorCallbackURL: `${window.location.origin}/sign-in?companyError=1`,
		});
		if (result.error) setFailed(true);
	}, []);
	useEffect(() => {
		if (
			!attempted.current &&
			!new URLSearchParams(location.search).has("companyError")
		) {
			attempted.current = true;
			void start();
		}
	}, [start]);
	return (
		<div>
			<h1>Company sign-in</h1>
			<p>
				{failed
					? "Sign-in could not be completed. Try again."
					: "Continue with your company account."}
			</p>
			<Button onClick={() => void start()}>Continue</Button>
		</div>
	);
}
