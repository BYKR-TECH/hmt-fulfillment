import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { DashboardCard } from "@/components/dashboard-card";
import { cn } from "@/lib/utils";

/** One KPI tile per work queue; the footer link opens that queue. */
export function QueueStats({ stats }) {
	return stats.map((stat) => (
		<DashboardCard className="gap-3" key={stat.label}>
			<CardHeader>
				<CardTitle className="font-normal text-muted-foreground text-xs tracking-wide">{stat.label}</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-1">
				<p className={cn("font-semibold text-2xl tabular-nums", stat.urgent && stat.value > 0 && "text-destructive")}>
					{stat.value}
				</p>
				<p className="text-muted-foreground text-xs">{stat.hint}</p>
			</CardContent>
			<CardFooter className="mt-auto rounded-none bg-background text-xs">
				<Link className="inline-flex items-center gap-1 font-medium hover:underline" href={stat.href} prefetch={false}>
					{stat.linkLabel}
					<ArrowRightIcon className="size-3" />
				</Link>
			</CardFooter>
		</DashboardCard>
	));
}
