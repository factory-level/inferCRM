import { inferopsSwitchActiveSpace } from "@crm/auth/inferops";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";

const bodySchema = z.object({ spaceId: z.string().uuid() });

function sameOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	if (!origin || !URL.canParse(origin)) return false;
	if (new URL(origin).host !== request.headers.get("host")) return false;
	const site = request.headers.get("sec-fetch-site");
	return site === null || site === "same-origin";
}

export async function POST(request: Request) {
	if (!sameOrigin(request))
		return NextResponse.json(
			{ message: "This request must come from this CRM." },
			{ status: 403 },
		);
	if (!request.headers.get("content-type")?.startsWith("application/json"))
		return NextResponse.json({ message: "Send JSON." }, { status: 415 });
	const session = await getSession();
	if (!session)
		return NextResponse.json({ message: "Sign in again." }, { status: 401 });
	const body = bodySchema.safeParse(await request.json().catch(() => null));
	if (!body.success)
		return NextResponse.json({ message: "Choose a Space." }, { status: 400 });
	const result = await inferopsSwitchActiveSpace(
		session.session.id,
		session.user.id,
		body.data.spaceId,
	);
	if (!result.ok)
		return NextResponse.json(
			{ message: result.message },
			{ status: result.status },
		);
	return NextResponse.json({ plan: result.plan });
}
