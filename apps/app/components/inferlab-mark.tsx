import Image from "next/image";

export function InferLabMark({ className }: { className?: string }) {
	return (
		<Image
			src="/favicon.svg"
			alt="InferLab"
			width={24}
			height={24}
			className={className}
		/>
	);
}
