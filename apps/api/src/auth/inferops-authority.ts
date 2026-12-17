import { AsyncLocalStorage } from "node:async_hooks";

const centralRequest = new AsyncLocalStorage<boolean>();
export const hasInferopsAuthority = () => centralRequest.getStore() === true;
export const withInferopsAuthority = <T>(run: () => T): T =>
	centralRequest.run(true, run);
