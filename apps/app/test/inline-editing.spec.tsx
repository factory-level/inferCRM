import { afterEach, expect, test } from "bun:test";

if (process.env.CRM_INLINE_FIELD_CHILD !== "1") {
	test("inline record editors pass in an isolated DOM", () => {
		const result = Bun.spawnSync(["bun", "test", import.meta.path], {
			env: { ...process.env, CRM_INLINE_FIELD_CHILD: "1" },
			stdout: "pipe",
			stderr: "pipe",
		});
		const output = new TextDecoder().decode(result.stderr);
		expect(output).not.toContain("(fail)");
		expect(output).toMatch(/\b[1-9]\d* pass/);
		expect(result.exitCode).toBe(0);
	});
} else {
	const { Window } = await import("happy-dom");
	const browser = new Window({ url: "http://localhost:3441/crm" });
	Object.assign(globalThis, {
		window: browser,
		document: browser.document,
		navigator: browser.navigator,
		HTMLElement: browser.HTMLElement,
		HTMLInputElement: browser.HTMLInputElement,
		HTMLTextAreaElement: browser.HTMLTextAreaElement,
		Node: browser.Node,
		Element: browser.Element,
		Event: browser.Event,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	const { act } = await import("react");
	const { createRoot } = await import("react-dom/client");
	const { InlineField, InlineTextCell, InlineTextArea } = await import(
		"../components/crm/inline-field"
	);
	const container = document.createElement("div");
	document.body.append(container);
	let root: ReturnType<typeof createRoot>;
	afterEach(async () => {
		await act(async () => {
			root.unmount();
		});
	});
	for (const Component of [InlineField, InlineTextCell, InlineTextArea]) {
		const multiline = Component === InlineTextArea;
		const field = () =>
			container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
				"[data-inline-editor]",
			);
		const open = async (value: string | null = "Original") => {
			root = createRoot(container);
			const saves: string[] = [];
			await act(async () => {
				root.render(
					<Component
						label="Value"
						value={value}
						onSave={(next) => saves.push(next)}
					/>,
				);
			});
			await act(async () => {
				container.querySelector("button")?.click();
			});
			expect(field()?.value).toBe(value ?? "");
			return saves;
		};
		const type = async (value: string) => {
			const input = field();
			if (!input) throw new Error("Expected an active inline editor");
			const prototype = multiline
				? HTMLTextAreaElement.prototype
				: HTMLInputElement.prototype;
			await act(async () => {
				Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
					input,
					value,
				);
				input.dispatchEvent(new Event("input", { bubbles: true }));
			});
			expect(input.value).toBe(value);
		};
		const key = async (name: string, ctrlKey = false) => {
			await act(async () => {
				field()?.dispatchEvent(
					new browser.KeyboardEvent("keydown", {
						key: name,
						ctrlKey,
						bubbles: true,
						cancelable: true,
					}) as unknown as KeyboardEvent,
				);
			});
		};
		test(`${Component.name} saves a trimmed draft once by keyboard`, async () => {
			const saves = await open();
			await type("  Revised  ");
			if (multiline) {
				await key("Enter");
				expect(field()?.value).toBe("  Revised  ");
				expect(saves).toEqual([]);
			}
			await key("Enter", multiline);
			expect(saves).toEqual(["Revised"]);
			expect(field()).toBeNull();
		});
		test(`${Component.name} saves a new value on blur`, async () => {
			const saves = await open(null);
			await type("New value");
			await act(async () => {
				field()?.blur();
			});
			expect(saves).toEqual(["New value"]);
			expect(field()).toBeNull();
		});
		test(`${Component.name} ignores a whitespace-only difference`, async () => {
			const saves = await open();
			await type(" Original ");
			await key("Enter", multiline);
			expect(saves).toEqual([]);
			expect(field()).toBeNull();
		});
		test(`${Component.name} cancels, refocuses, and allows a later save`, async () => {
			const saves = await open();
			await type("Discarded");
			await key("Escape");
			expect(field()).toBeNull();
			expect(saves).toEqual([]);
			const trigger = container.querySelector("button");
			expect(document.activeElement).toBe(trigger);
			await act(async () => {
				trigger?.click();
			});
			expect(field()?.value).toBe("Original");
			await type("Accepted");
			await key("Enter", multiline);
			expect(saves).toEqual(["Accepted"]);
		});
	}
}
