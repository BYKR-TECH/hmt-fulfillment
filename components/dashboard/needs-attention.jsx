import Link from "next/link";
import { ChevronRightIcon, CircleCheckIcon } from "lucide-react";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import { DashboardCard } from "@/components/dashboard-card";

/** Exceptions that need a person. Shows an all-clear state when every count is zero. */
export function NeedsAttention({ items }) {
	const open = items.filter((item) => item.count > 0);

	return (
		<DashboardCard className="col-span-2 gap-0 md:col-span-1">
			<CardHeader className="border-b">
				<CardTitle>Needs attention</CardTitle>
				<CardDescription>
					{open.length ? "Problems that won't fix themselves." : "Nothing is stuck right now."}
				</CardDescription>
			</CardHeader>
			<CardContent className="flex h-full px-0">
				{open.length ? (
					<ul className="flex w-full flex-col divide-y divide-border">
						{open.map(({ label, hint, count, href, icon: Icon }) => (
							<li key={label}>
								<Link className="flex h-16 items-center gap-3 px-6 hover:bg-muted/50" href={href} prefetch={false}>
									<span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive [&_svg]:size-4">
										<Icon />
									</span>
									<span className="min-w-0 flex-1">
										<span className="block truncate text-foreground text-sm">{label}</span>
										<span className="block truncate text-muted-foreground text-xs">{hint}</span>
									</span>
									<span className="font-semibold tabular-nums">{count}</span>
									<ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
								</Link>
							</li>
						))}
					</ul>
				) : (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<CircleCheckIcon aria-hidden="true" />
							</EmptyMedia>
							<EmptyTitle className="font-heading">You're caught up.</EmptyTitle>
							<EmptyDescription className="text-xs">
								No open issues, failed deliveries or returns in recent orders.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)}
			</CardContent>
		</DashboardCard>
	);
}
