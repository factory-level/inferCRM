import { expect, test } from "bun:test";
import { fromAppOrigin } from "../src/app-origin";

const trusted = ["https://crm.example.test", "http://localhost:3441"];
const from = (origin: string | null, site: string | null = "same-origin") => {
	const headers = new Headers();
	if (origin !== null) headers.set("origin", origin);
	if (site !== null) headers.set("sec-fetch-site", site);
	return fromAppOrigin(headers, trusted);
};

test("the CRM's own configured origin is accepted", () => {
	expect(from("https://crm.example.test")).toBe(true);
	expect(from("http://localhost:3441", null)).toBe(true);
});

test("a wrong scheme for the same host is refused", () => {
	expect(from("http://crm.example.test")).toBe(false);
	expect(from("https://localhost:3441")).toBe(false);
});

test("a wrong host or port is refused, whatever Host a proxy forwards", () => {
	expect(from("https://evil.example.test")).toBe(false);
	expect(from("https://crm.example.test.evil.test")).toBe(false);
	expect(from("http://localhost:3442")).toBe(false);
});

test("an absent or opaque origin is refused", () => {
	expect(from(null)).toBe(false);
	expect(from("null")).toBe(false);
});

test("a cross-site fetch is refused even from a listed origin", () => {
	expect(from("https://crm.example.test", "cross-site")).toBe(false);
});
