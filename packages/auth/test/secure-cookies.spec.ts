import { expect, test } from "bun:test";
import { $ } from "bun";

test.each(["", "a"])("production with CRM_DEV_INSTANCE=%p", async (id) => {
	const read = `const { auth } = await import("${import.meta.dir}/../src/auth.ts"); console.log(auth.options.advanced?.useSecureCookies)`;
	const run = $`NODE_ENV=production DATABASE_URL=postgres://x BETTER_AUTH_SECRET=${"x".repeat(32)} CRM_DEV_INSTANCE=${id} ${process.execPath} -e ${read}`;
	expect(await run.text()).toBe(`${id === ""}\n`);
});
