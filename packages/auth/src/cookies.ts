import { env } from "./env";
export const AUTH_COOKIE_PREFIX = env.cookiePrefix;
export const SESSION_COOKIE_NAME = `${AUTH_COOKIE_PREFIX}.session_token`;
