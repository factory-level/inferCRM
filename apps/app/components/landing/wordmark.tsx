import { cn } from "@crm/ui/lib/utils";
import { InferLabMark } from "@/components/inferlab-mark";

export function Wordmark({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"flex shrink-0 select-none items-center gap-[9px]",
				className,
			)}
		>
			<InferLabMark className="size-8 shrink-0 text-foreground" />
			<span className="font-semibold text-xl tracking-[-0.01em]">InferCRM</span>
		</span>
	);
}
