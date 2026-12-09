import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
	EMPTY_DETAIL,
	InlineField,
	InlineTextArea,
	InlineTextCell,
} from "@/components/crm/inline-field";

const noop = () => undefined;
const visible = (html: string) =>
	html
		.replace(/<span class="sr-only">[^<]*<\/span>/g, "")
		.replace(/<[^>]+>/g, " ");

test("an empty detail field says it is empty, never its input hint", () => {
	const html = renderToStaticMarkup(
		<InlineField
			label="Amount"
			value={null}
			placeholder="24000"
			onSave={noop}
		/>,
	);
	expect(visible(html)).toContain(EMPTY_DETAIL);
	expect(html).not.toContain("24000");
});

test("a filled detail field shows its value", () => {
	const html = renderToStaticMarkup(
		<InlineField
			label="Amount"
			value="24000"
			placeholder="24000"
			onSave={noop}
		/>,
	);
	expect(visible(html)).toContain("24000");
	expect(visible(html)).not.toContain(EMPTY_DETAIL);
});

test("an empty text area and an empty table cell never show their hint", () => {
	const area = renderToStaticMarkup(
		<InlineTextArea
			label="Notes"
			value={null}
			placeholder="Head of Security"
			onSave={noop}
		/>,
	);
	expect(visible(area)).toContain(EMPTY_DETAIL);
	expect(area).not.toContain("Head of Security");
	const cell = renderToStaticMarkup(
		<InlineTextCell
			label="Domain"
			value={null}
			placeholder="stripe.com"
			onSave={noop}
		/>,
	);
	expect(visible(cell).trim()).toBe("");
	expect(cell).not.toContain("stripe.com");
});
