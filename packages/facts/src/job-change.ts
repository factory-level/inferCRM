import type { Prisma } from "@crm/db";

export type EmployerChange = {
	from: string;
	to: string;
	sourceUrl: string | null;
};

export type JobChangeNote = {
	subject: string;
	body: string;
	meta: Prisma.InputJsonObject;
};

export function jobChangeNote(
	name: string,
	change: EmployerChange,
): JobChangeNote {
	return {
		subject: `${name} has moved to ${change.to}`,
		body: [
			`${name} appears to have left ${change.from} for ${change.to}.`,
			change.sourceUrl ?? "",
			"",
			"Worth a conversation either way: a champion in a new seat is the",
			"warmest introduction there is, and their replacement at the old",
			"account is a relationship nobody owns yet.",
		]
			.filter(Boolean)
			.join("\n"),
		meta: { source: "job-change", from: change.from, to: change.to },
	};
}
