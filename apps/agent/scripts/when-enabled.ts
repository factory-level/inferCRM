import { spawn } from "node:child_process";
import { constants } from "node:os";
import { AGENT_SWITCH, agentEnabled } from "@crm/env/agent";

const [command, ...args] = process.argv.slice(2);

if (!command) {
	console.error("[agent] when-enabled needs a command to run.");
	process.exit(1);
}

if (!agentEnabled()) {
	console.log(`[agent] ${AGENT_SWITCH.offMessage}`);
	process.exit(0);
}

const child = spawn(command, args, { stdio: "inherit", env: process.env });

let settled = false;

const finish = (code: number) => {
	if (settled) return;
	settled = true;
	process.exitCode = code;
};

const forward = (signal: NodeJS.Signals) => {
	if (!child.killed) child.kill(signal);
};

process.once("SIGINT", forward);
process.once("SIGTERM", forward);

child.once("exit", (code, signal) => {
	const signalNumber = signal ? constants.signals[signal] : null;
	finish(code ?? (signalNumber ? 128 + signalNumber : 1));
});

child.once("error", (error) => {
	console.error(`[agent] could not start ${command}: ${error.message}`);
	finish(1);
});
