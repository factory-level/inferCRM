import type { Session, SessionUser } from "@crm/auth/auth";
import type {
	InferopsDelegation,
	InferopsDelegationError,
} from "@crm/auth/inferops-delegation";
import type { Request } from "express";

export type BaseTrpcContext = {
	req?: Request;
	session: Session | null;
	delegation?: InferopsDelegation | InferopsDelegationError;
};

export type AuthedTrpcContext = BaseTrpcContext & {
	user: SessionUser;
};
