import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const express = createRequire(require.resolve("@thallesp/nestjs-better-auth"))(
	"express",
);

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.post("/body", (req, res) => res.json(req.body));
app.get("/health", (_req, res) => res.sendStatus(200));
app.use((error, _req, res, _next) => res.sendStatus(error.status ?? 500));
const server = createServer(app).listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address();

function send(type, payload, split = false) {
	return new Promise((resolve, reject) => {
		const req = request(
			{
				hostname: "127.0.0.1",
				port,
				path: "/body",
				method: "POST",
				headers: {
					"content-type": type,
					"content-encoding": "gzip",
					"content-length": payload.length,
				},
			},
			(res) => {
				res.resume();
				res.on("end", () => resolve(res.statusCode));
			},
		);
		req.on("error", reject);
		if (split) {
			req.write(payload.subarray(0, -8));
			setTimeout(() => req.end(payload.subarray(-8)), 20);
		} else {
			req.end(payload);
		}
	});
}

try {
	for (const [type, body] of [
		["application/json", '{"value":"test"}'],
		["application/x-www-form-urlencoded", "value=test"],
	]) {
		const frame = gzipSync(body);
		assert.equal(await send(type, frame), 200);
		const status = await send(
			type,
			Buffer.concat([frame, Buffer.from("trailing")]),
			true,
		);
		assert([200, 400].includes(status));
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
	}
	process.stdout.write("compressed requests preserve server availability\n");
} finally {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
}
