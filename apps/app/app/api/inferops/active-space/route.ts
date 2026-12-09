import { fromAppOrigin } from "@crm/auth/app-origin";
import { env } from "@crm/auth/env";
import { inferopsSwitchActiveSpace } from "@crm/auth/inferops";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";

const bodySchema = z.object({ spaceId: z.string().uuid() });

export async function POST(request: Request): Promise<Response> {
	if (!fromAppOrigin(request.headers, env.appOrigins))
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
	return NextResponse.json({
		plan: result.plan,
		activeSpaceId: result.activeSpaceId,
		activeSpaceVersion: result.activeSpaceVersion,
	});
}
