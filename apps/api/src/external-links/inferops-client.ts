import { inferopsRequestAs, isInferopsServiceCaller } from "@crm/auth/inferops";
import { Inject } from "@nestjs/common";

export type InferopsCaller = { sessionId: string; userId: string };

export type InferopsClient = {
	isServiceCaller: (caller: InferopsCaller) => Promise<boolean>;
	requestAs: (
		person: InferopsCaller,
		path: string,
		init?: RequestInit,
	) => Promise<Response | null>;
};

export const INFEROPS_CLIENT = Symbol("INFEROPS_CLIENT");

export const InjectInferopsClient = () => Inject(INFEROPS_CLIENT);

export const inferopsClient: InferopsClient = {
	isServiceCaller: (caller) =>
		isInferopsServiceCaller(caller.sessionId, caller.userId),
	requestAs: (person, path, init) =>
		inferopsRequestAs(person.sessionId, person.userId, path, init),
};
