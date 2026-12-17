import { defineInstrumentation } from "eve/instrumentation";
import { bootInfereval, flushInfereval } from "../lib/infereval";

export default defineInstrumentation({
	setup() {
		bootInfereval();
	},
	flush: flushInfereval,
	shutdown: flushInfereval,
});
