import { type Prisma, Prisma as PrismaNamespace } from "@crm/db";
import { PreconditionFailedException } from "@nestjs/common";
import { z } from "zod";

export const expectedRevision = z.iso.datetime().optional();

type RevisionedTable = "company" | "contact" | "deal";

export function revisionOf(updatedAt: Date): string {
	return updatedAt.toISOString();
}

export async function assertRevision(
	tx: Prisma.TransactionClient,
	table: RevisionedTable,
	id: string,
	expected: string | undefined,
): Promise<void> {
	if (expected === undefined) return;

	const [row] = await tx.$queryRaw<Array<{ updatedAt: Date }>>`
		SELECT "updatedAt"
		FROM ${PrismaNamespace.raw(`"${table}"`)}
		WHERE id = ${id}
		FOR UPDATE
	`;

	if (!row) return;

	assertSameRevision(table, row.updatedAt, expected);
}

export function assertSameRevision(
	table: RevisionedTable,
	updatedAt: Date,
	expected: string | undefined,
): void {
	if (expected === undefined) return;
	if (updatedAt.getTime() === new Date(expected).getTime()) return;

	throw new PreconditionFailedException(
		`This ${table} changed since you read it. Read it again.`,
	);
}
