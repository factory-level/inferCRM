import {
	type RecordFactInput,
	recordFact as recordFactFor,
	type WriteBriefInput,
	writeBrief as writeBriefFor,
} from "@crm/facts/facts";
import { currentFocus } from "./focus";

export function recordFact(input: RecordFactInput) {
	return recordFactFor({ ...input, sessionId: currentFocus().sessionId });
}

export function writeBrief(input: WriteBriefInput) {
	return writeBriefFor({ ...input, sessionId: currentFocus().sessionId });
}
