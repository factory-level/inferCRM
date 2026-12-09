import { expect, test } from "bun:test";
import {
	type ActiveSpaceView,
	acceptSwitch,
	compareVersions,
	takeRead,
	takeWrite,
} from "../src/active-space-view";

const drone = { id: "drone", name: "Drone" };
const events = { id: "events", name: "Events" };
const electronics = { id: "electronics", name: "Electronics" };
const spaces = [drone, events, electronics];
const shown: ActiveSpaceView = {
	active: drone,
	version: "5",
	plan: { kind: "here" },
	notice: null,
};

test("versions compare as integers; a missing version is the oldest", () => {
	expect(compareVersions("10", "9")).toBe(1);
	expect(compareVersions("9", "10")).toBe(-1);
	expect(compareVersions(null, "1")).toBe(-1);
	expect(compareVersions("3", "3")).toBe(0);
});

test("a delayed focus read older than a switch made here is dropped", () => {
	const switched = takeWrite(shown, {
		spaceId: "events",
		version: "6",
		plan: { kind: "here" },
		spaces,
	});
	expect(switched.active).toEqual(events);
	const late = takeRead(switched, {
		active: drone,
		version: "5",
		plan: { kind: "here" },
	});
	expect(late).toBe(switched);
});

test("a write answer older than a read already shown is dropped", () => {
	const read = takeRead(shown, {
		active: electronics,
		version: "9",
		plan: null,
	});
	const write = takeWrite(read, {
		spaceId: "events",
		version: "8",
		plan: { kind: "here" },
		spaces,
	});
	expect(write.active).toEqual(electronics);
});

test("a switch made elsewhere after an unavailable destination clears the notice", () => {
	const unavailable = takeWrite(shown, {
		spaceId: "electronics",
		version: "6",
		plan: { kind: "unavailable", spaceName: "Electronics", inferlab: null },
		spaces,
	});
	expect(unavailable.notice?.spaceId).toBe("electronics");
	expect(
		takeRead(unavailable, { active: electronics, version: "6", plan: null })
			.notice,
	).not.toBeNull();
	const elsewhere = takeRead(unavailable, {
		active: events,
		version: "7",
		plan: null,
	});
	expect(elsewhere.active).toEqual(events);
	expect(elsewhere.notice).toBeNull();
});

test("a switch navigates to the accepted Space's CRM", () => {
	const result = acceptSwitch(shown, {
		spaceId: "events",
		version: "6",
		plan: { kind: "crm", url: "http://localhost:3442" },
		spaces,
	});
	expect(result.navigate).toBe("http://localhost:3442");
	expect(result.view.active).toEqual(events);
});

test("a switch answer older than the state shown neither applies nor navigates", () => {
	const newer = takeRead(shown, {
		active: electronics,
		version: "9",
		plan: null,
	});
	const result = acceptSwitch(newer, {
		spaceId: "events",
		version: "8",
		plan: { kind: "crm", url: "http://localhost:3442" },
		spaces,
	});
	expect(result.navigate).toBeNull();
	expect(result.view).toBe(newer);
});

test("an accepted switch to a Space without a CRM stays and keeps the notice", () => {
	const result = acceptSwitch(shown, {
		spaceId: "electronics",
		version: "6",
		plan: { kind: "unavailable", spaceName: "Electronics", inferlab: null },
		spaces,
	});
	expect(result.navigate).toBeNull();
	expect(result.view.notice?.spaceId).toBe("electronics");
});
