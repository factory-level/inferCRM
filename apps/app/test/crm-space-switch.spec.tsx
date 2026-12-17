import { afterEach, expect, test } from "bun:test";

if (process.env.CRM_SPACE_SWITCH_TEST_CHILD !== "1") {
	test("Space switch navigation passes in an isolated DOM", () => {
		const result = Bun.spawnSync(["bun", "test", import.meta.path], {
			env: { ...process.env, CRM_SPACE_SWITCH_TEST_CHILD: "1" },
			stdout: "pipe",
			stderr: "pipe",
		});
		const out = new TextDecoder().decode(result.stderr);
		expect(out).not.toContain("(fail)");
		expect(out).toMatch(/\b[1-9]\d* pass/);
		expect(result.exitCode).toBe(0);
	});
} else {
	const { Window } = await import("happy-dom");
	const browser = new Window({ url: "http://localhost:3441/acme" });
	Object.assign(globalThis, {
		window: browser,
		document: browser.document,
		navigator: browser.navigator,
		HTMLElement: browser.HTMLElement,
		Node: browser.Node,
		Element: browser.Element,
		Event: browser.Event,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	const { act } = await import("react");
	const { createRoot } = await import("react-dom/client");
	const { useCrmSpaceSwitch } = await import("../lib/use-crm-space-switch");
	type Plan = import("@crm/auth/inferops-apps").CrmSwitchPlan;
	type Choice = import("@crm/auth/inferops-apps").SpaceChoice;

	const drone = { id: "drone", name: "Drone" };
	const events = { id: "events", name: "Events" };
	const spaces = [drone, events];
	const DRONE_CRM = "http://localhost:3441";
	const EVENTS_CRM = "http://localhost:3442";

	const assigned: string[] = [];
	let refreshed = 0;
	Object.defineProperty(browser.location, "assign", {
		configurable: true,
		value: (url: string) => assigned.push(url),
	});
	const assign = (url: string) => window.location.assign(url);
	const realFetch = globalThis.fetch;
	type ScriptedAnswer = { status: number; body: unknown };
	let answer: ScriptedAnswer = { status: 500, body: {} };
	globalThis.fetch = (async () =>
		new Response(JSON.stringify(answer.body), {
			status: answer.status,
		})) as unknown as typeof fetch;

	let api: ReturnType<typeof useCrmSpaceSwitch> | undefined;
	function Harness(props: {
		active: Choice | null;
		version: string | null;
		activePlan: Plan | null;
	}) {
		api = useCrmSpaceSwitch({
			spaces,
			...props,
			navigate: assign,
			refresh: () => {
				refreshed++;
			},
		});
		return null;
	}
	const host = document.createElement("div");
	document.body.appendChild(host);
	const root = createRoot(host);
	const render = (props: Parameters<typeof Harness>[0]) =>
		act(async () => root.render(<Harness {...props} />));

	afterEach(() => {
		assigned.length = 0;
		refreshed = 0;
	});

	test("Open goes to the accepted active Space, not to a stale read's plan", async () => {
		await render({
			active: events,
			version: "6",
			activePlan: { kind: "crm", url: EVENTS_CRM },
		});
		await render({
			active: drone,
			version: "5",
			activePlan: { kind: "crm", url: DRONE_CRM },
		});
		await act(async () => api?.open());
		expect(assigned).toEqual([EVENTS_CRM]);
	});

	test("an accepted switch navigates to that Space's CRM", async () => {
		answer = {
			status: 200,
			body: {
				plan: { kind: "crm", url: DRONE_CRM },
				activeSpaceId: "drone",
				activeSpaceVersion: "7",
			},
		};
		await act(async () => {
			await api?.choose("drone");
		});
		expect(assigned).toEqual([DRONE_CRM]);
		expect(api?.view.active).toEqual(drone);
	});

	test("an older switch answer neither applies nor navigates", async () => {
		answer = {
			status: 200,
			body: {
				plan: { kind: "crm", url: EVENTS_CRM },
				activeSpaceId: "events",
				activeSpaceVersion: "6",
			},
		};
		await act(async () => {
			await api?.choose("events");
		});
		expect(assigned).toEqual([]);
		expect(api?.view.active).toEqual(drone);
		expect(refreshed).toBe(1);
	});

	test("a refused switch navigates nowhere and reports it", async () => {
		answer = { status: 403, body: { message: "No access." } };
		let outcome:
			| Awaited<ReturnType<NonNullable<typeof api>["choose"]>>
			| undefined;
		await act(async () => {
			outcome = await api?.choose("events");
		});
		expect(outcome).toEqual({ ok: false, message: "No access." });
		expect(assigned).toEqual([]);
		globalThis.fetch = realFetch;
	});
}
