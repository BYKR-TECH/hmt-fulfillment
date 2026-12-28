import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DashboardCard } from "@/components/dashboard-card";

/** Parcels between the warehouse and the customer. */
export function DeliveryProgress({ items }) {
	return (
		<DashboardCard className="col-span-2 gap-0 md:col-span-1">
			<CardHeader className="border-b">
				<CardTitle>On the way</CardTitle>
				<CardDescription>Across the latest 500 orders.</CardDescription>
			</CardHeader>
			<CardContent className="px-0">
				<ul className="flex flex-col divide-y divide-border">
					{items.map(({ label, hint, value, icon: Icon }) => (
						<li className="flex h-16 items-center gap-3 px-6" key={label}>
							<span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">
								<Icon />
							</span>
							<div className="min-w-0 flex-1">
								<p className="truncate text-foreground text-sm">{label}</p>
								<p className="truncate text-muted-foreground text-xs">{hint}</p>
							</div>
							<span className="font-semibold tabular-nums">{value}</span>
						</li>
					))}
				</ul>
			</CardContent>
		</DashboardCard>
	);
}
