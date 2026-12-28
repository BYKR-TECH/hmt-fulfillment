"use client";

import { Bar, BarChart, XAxis } from "recharts";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Delta, DeltaIcon, DeltaValue } from "@/components/delta";
import { DashboardCard } from "@/components/dashboard-card";
import { formatChartTooltipDate, formatCompactCurrency, formatCurrency, formatDate } from "@/components/formater";
import { weekOverWeek } from "./trend";

const chartConfig = {
	revenue: { label: "Revenue", color: "var(--chart-1)" },
};

function GradientBar({ fill, x = 0, y = 0, width = 0, height = 0, index = 0 }) {
	const id = `revenue-bar-${index}`;
	return (
		<>
			<rect fill={`url(#${id})`} height={height} width={width} x={x} y={y} />
			<rect fill={fill} height={Math.min(2, height)} width={width} x={x} y={y} />
			<defs>
				<linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0%" stopColor={fill} stopOpacity={0.5} />
					<stop offset="100%" stopColor={fill} stopOpacity={0} />
				</linearGradient>
			</defs>
		</>
	);
}

export function RevenueChart({ data }) {
	const change = weekOverWeek(data, "revenue");
	const total = data.slice(-7).reduce((sum, row) => sum + row.revenue, 0);

	return (
		<DashboardCard className="col-span-2 gap-0">
			<CardHeader className="gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<CardTitle>Paid revenue</CardTitle>
					{change === null ? null : (
						<Delta value={change} variant="badge">
							<DeltaIcon variant="trend" />
							<DeltaValue />
						</Delta>
					)}
				</div>
				<CardDescription>
					{formatCurrency(total)} in the last 7 days{change === null ? "" : ", compared with the 7 before"}. Rupee orders only.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ChartContainer className="aspect-auto h-60 w-full md:h-72" config={chartConfig}>
					<BarChart accessibilityLayer data={data}>
						<XAxis
							axisLine={false}
							dataKey="date"
							minTickGap={16}
							tickFormatter={(value) => formatDate(value, "day-month")}
							tickLine={false}
							tickMargin={10}
						/>
						<ChartTooltip
							content={
								<ChartTooltipContent
									formatter={(value) => formatCompactCurrency(value, { maximumFractionDigits: 1 })}
									labelFormatter={(_, payload) => formatChartTooltipDate(payload?.[0]?.payload?.date)}
								/>
							}
							cursor={false}
						/>
						<Bar dataKey="revenue" isAnimationActive={false} fill="var(--color-revenue)" shape={<GradientBar />} />
					</BarChart>
				</ChartContainer>
			</CardContent>
		</DashboardCard>
	);
}
