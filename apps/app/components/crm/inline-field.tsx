"use client";

import { Button } from "@crm/ui/components/button";
import { DatePicker } from "@crm/ui/components/date-picker";
import { EmptyCellValue } from "@crm/ui/components/empty-cell";
import { Input } from "@crm/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@crm/ui/components/select";
import { SOURCED_VALUE, SourcedValue } from "@crm/ui/components/sourced-value";
import { Spinner } from "@crm/ui/components/spinner";
import { Textarea } from "@crm/ui/components/textarea";
import { cn } from "@crm/ui/lib/utils";
import { useCallback, useId, useRef, useState } from "react";
import { PROPERTY_LABEL, PROPERTY_ROW } from "@/components/detail-sheet";

const ROW = cn(PROPERTY_ROW, "items-center");
const LABEL = PROPERTY_LABEL;
const CONTROL =
	"h-8 w-full justify-start px-2 font-normal hover:border-input hover:bg-muted/40 border border-transparent";
const BLOCK_CONTROL = "hover:border-input hover:bg-muted/40";
export const EMPTY_DETAIL = "Add value";

export function savingValue(update: {
	isPending: boolean;
	variables?: { data?: { fields?: Record<string, unknown> } } | undefined;
}): (key: string) => boolean {
	const fields = update.isPending ? (update.variables?.data?.fields ?? {}) : {};
	return (key) => key in fields;
}

function useInlineEditor(value: string | null, onSave: (next: string) => void) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(value ?? "");
	const cancelled = useRef(false);
	const trigger = useCallback((button: HTMLButtonElement | null) => {
		if (!button || !cancelled.current) return;
		cancelled.current = false;
		button.focus({ preventScroll: true });
	}, []);

	const commit = () => {
		if (cancelled.current) return;
		setEditing(false);
		if (draft.trim() !== (value ?? "")) onSave(draft.trim());
	};

	const cancel = () => {
		cancelled.current = true;
		setDraft(value ?? "");
		setEditing(false);
	};

	return { editing, setEditing, draft, setDraft, commit, cancel, trigger };
}

export function InlineField({
	label,
	value,
	onSave,
	saving = false,
	placeholder,
	type = "text",
	render,
	provenance,
	suggestion,
}: {
	label: string;
	value: string | null;
	onSave: (next: string) => void;
	saving?: boolean;
	placeholder?: string;
	type?: "text" | "url" | "email" | "tel";
	render?: (value: string) => React.ReactNode;
	provenance?: React.ReactNode;
	suggestion?: React.ReactNode;
}) {
	const id = useId();
	const labelId = `${id}-label`;
	const valueId = `${id}-value`;
	const { editing, setEditing, draft, setDraft, commit, cancel, trigger } =
		useInlineEditor(value, onSave);

	const shown = saving ? draft.trim() : (value ?? "");

	const sourced = Boolean(provenance) && !editing && shown !== "";

	const control = editing ? (
		<Input
			id={id}
			type={type}
			autoFocus
			data-inline-editor=""
			value={draft}
			placeholder={placeholder}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={commit}
			onKeyDown={(event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					commit();
				}
				if (event.key === "Escape") cancel();
			}}
		/>
	) : (
		<Button
			ref={trigger}
			variant="ghost"
			size="sm"
			className={cn(CONTROL, "h-auto min-h-8 py-1 text-left whitespace-normal")}
			disabled={saving}
			aria-labelledby={`${labelId} ${valueId}`}
			onClick={() => {
				setDraft(value ?? "");
				setEditing(true);
			}}
		>
			{saving ? <Spinner /> : null}
			{shown ? (
				<span
					id={valueId}
					className={cn("min-w-0 wrap-anywhere", sourced && SOURCED_VALUE)}
				>
					{render ? render(shown) : shown}
				</span>
			) : (
				<span id={valueId} className="truncate text-muted-foreground">
					{EMPTY_DETAIL}
				</span>
			)}
		</Button>
	);

	const body =
		sourced && provenance ? (
			<SourcedValue source={provenance}>{control}</SourcedValue>
		) : (
			control
		);

	if (!suggestion) {
		return (
			<div className={ROW}>
				<label id={labelId} htmlFor={id} className={LABEL}>
					{label}
				</label>
				{body}
			</div>
		);
	}

	return (
		<div className={cn(ROW, "items-start")}>
			<label id={labelId} htmlFor={id} className={cn(LABEL, "pt-2")}>
				{label}
			</label>
			<div className="min-w-0">
				{body}
				{suggestion}
			</div>
		</div>
	);
}

export function InlineTextCell({
	label,
	value,
	onSave,
	saving = false,
	placeholder,
}: {
	label: string;
	value: string | null;
	onSave: (next: string) => void;
	saving?: boolean;
	placeholder?: string;
}) {
	const { editing, setEditing, draft, setDraft, commit, cancel, trigger } =
		useInlineEditor(value, onSave);

	if (editing) {
		return (
			<Input
				aria-label={label}
				autoFocus
				data-inline-editor=""
				value={draft}
				placeholder={placeholder}
				onClick={(event) => event.stopPropagation()}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						commit();
					}
					if (event.key === "Escape") cancel();
				}}
			/>
		);
	}

	const shown = saving ? draft.trim() : (value ?? "");

	return (
		<Button
			ref={trigger}
			variant="ghost"
			size="sm"
			aria-label={label}
			className={CONTROL}
			disabled={saving}
			onClick={(event) => {
				event.stopPropagation();
				setDraft(value ?? "");
				setEditing(true);
			}}
		>
			{saving ? <Spinner /> : null}
			{shown ? (
				<span className="truncate">{shown}</span>
			) : (
				<span className="truncate text-muted-foreground">
					<EmptyCellValue />
				</span>
			)}
		</Button>
	);
}

export function InlineTextArea({
	label,
	value,
	onSave,
	saving = false,
	placeholder,
}: {
	label: string;
	value: string | null;
	onSave: (next: string) => void;
	saving?: boolean;
	placeholder?: string;
}) {
	const { editing, setEditing, draft, setDraft, commit, cancel, trigger } =
		useInlineEditor(value, onSave);

	if (editing) {
		return (
			<Textarea
				variant="flush"
				aria-label={label}
				autoFocus
				data-inline-editor=""
				value={draft}
				placeholder={placeholder}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						commit();
					}
					if (event.key === "Escape") cancel();
				}}
			/>
		);
	}

	const shown = saving ? draft.trim() : (value ?? "");

	return (
		<Button
			ref={trigger}
			variant="ghost"
			size="block-flush"
			aria-label={label}
			className={BLOCK_CONTROL}
			disabled={saving}
			onClick={() => {
				setDraft(value ?? "");
				setEditing(true);
			}}
		>
			{saving ? <Spinner /> : null}
			{shown ? (
				<span className="min-w-0">{shown}</span>
			) : (
				<span className="min-w-0 text-muted-foreground">{EMPTY_DETAIL}</span>
			)}
		</Button>
	);
}

export function InlineDateField({
	label,
	value,
	onSave,
	saving = false,
	placeholder = EMPTY_DETAIL,
}: {
	label: string;
	value: string | null;
	onSave: (next: string) => void;
	saving?: boolean;
	placeholder?: string;
}) {
	const id = useId();

	return (
		<div className={ROW}>
			<label htmlFor={id} className={LABEL}>
				{label}
			</label>
			<div className="flex min-w-0 items-center gap-1.5">
				<DatePicker
					id={id}
					variant="ghost"
					value={value?.slice(0, 10) ?? null}
					placeholder={placeholder}
					onChange={onSave}
				/>
				{saving ? <Spinner /> : null}
			</div>
		</div>
	);
}

export function InlineSelectField({
	label,
	value,
	options,
	onSave,
	saving = false,
	placeholder = "None",
}: {
	label: string;
	value: string;
	options: { value: string; label: string }[];
	onSave: (next: string) => void;
	saving?: boolean;
	placeholder?: string;
}) {
	const id = useId();

	return (
		<div className={ROW}>
			<label htmlFor={id} className={LABEL}>
				{label}
			</label>
			<div className="flex min-w-0 items-center gap-1.5">
				<Select value={value} onValueChange={onSave} disabled={saving}>
					<SelectTrigger id={id} variant="ghost" className="w-full">
						<SelectValue placeholder={placeholder} />
					</SelectTrigger>
					<SelectContent>
						{options.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{saving ? <Spinner /> : null}
			</div>
		</div>
	);
}
