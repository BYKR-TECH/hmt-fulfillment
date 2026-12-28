"use client";

import { useId } from "react";
import { CartesianGrid, Line, LineChart, XAxis } from "recharts";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Delta, DeltaIcon, DeltaValue } from "@/components/delta";
import { DashboardCard } from "@/components/dashboard-card";
import { formatChartTooltipDate, formatDate } from "@/components/formater";
import { weekOverWeek } from "./trend";

const chartConfig = {
	orders: { label: "Orders", color: "var(--chart-1)" },
};

export function OrdersChart({ data }) {
	const glowId = `orders-line-glow-${useId().replace(/:/g, "")}`;
	const change = weekOverWeek(data, "orders");
	const total = data.slice(-7).reduce((sum, row) => sum + row.orders, 0);

	return (
		<DashboardCard className="col-span-2 gap-0">
			<CardHeader>
				<div className="flex min-w-0 flex-col gap-2">
					<div className="flex flex-wrap items-center gap-2">
						<CardTitle>Paid orders</CardTitle>
						{change === null ? null : (
							<Delta value={change} variant="badge">
								<DeltaIcon variant="trend" />
								<DeltaValue />
							</Delta>
						)}
					</div>
					<CardDescription>
						{total} {total === 1 ? "order" : "orders"} in the last 7 days. Daily count over 14 days.
					</CardDescription>
				</div>
			</CardHeader>
			<CardContent>
				<ChartContainer className="aspect-auto h-60 w-full p-0 md:h-72" config={chartConfig}>
					<LineChart accessibilityLayer data={data} margin={{ left: 12, right: 12, top: 8 }}>
						<CartesianGrid className="stroke-border" vertical={false} />
						<XAxis
							axisLine={false}
							dataKey="date"
							minTickGap={16}
							tickFormatter={(value) => formatDate(value, "day-month")}
							tickLine={false}
							tickMargin={8}
						/>
						<ChartTooltip
							content={<ChartTooltipContent labelFormatter={(_, payload) => formatChartTooltipDate(payload?.[0]?.payload?.date)} />}
							cursor={false}
						/>
						<defs>
							<filter height="140%" id={glowId} width="140%" x="-20%" y="-20%">
								<feGaussianBlur result="blur" stdDeviation="10" />
								<feComposite in="SourceGraphic" in2="blur" operator="over" />
							</filter>
						</defs>
						<Line
							dataKey="orders"
							dot={false}
							isAnimationActive={false}
							filter={`url(#${glowId})`}
							stroke="var(--color-orders)"
							strokeWidth={2}
							type="step"
						/>
					</LineChart>
				</ChartContainer>
			</CardContent>
		</DashboardCard>
	);
}
