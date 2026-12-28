import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Table,
	TableBody,
	TableCaption,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { DashboardCard } from "@/components/dashboard-card";
import { StatusPill } from "@/components/status-pill";
import { formatCurrency } from "@/lib/crm/data";

export function RecentOrders({ orders }) {
	return (
		<DashboardCard className="col-span-2 gap-0">
			<CardHeader className="border-b">
				<CardTitle>Recent orders</CardTitle>
				<CardDescription>The latest orders across every store.</CardDescription>
			</CardHeader>
			<CardContent className="px-0">
				<Table className="min-w-0">
					<TableCaption className="sr-only">Recent orders with customer, status and total.</TableCaption>
					<TableHeader>
						<TableRow>
							<TableHead className="ps-6">Order</TableHead>
							<TableHead>Customer</TableHead>
							<TableHead>Status</TableHead>
							<TableHead className="pe-6 text-right">Total</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{orders.map((order) => (
							<TableRow className="h-12" key={order.id}>
								<TableCell className="ps-6 font-medium">
									<Link className="hover:underline" href={`/orders/${order.id}`} prefetch={false}>
										{order.order_number || order.external_order_id}
									</Link>
								</TableCell>
								<TableCell className="max-w-44 truncate">{order.customer_name || "No name"}</TableCell>
								<TableCell>
									<StatusPill value={order.internal_status} />
								</TableCell>
								<TableCell className="pe-6 text-right tabular-nums">
									{formatCurrency(order.order_value, order.currency)}
								</TableCell>
							</TableRow>
						))}
						{orders.length ? null : (
							<TableRow>
								<TableCell className="h-24 text-center text-muted-foreground" colSpan={4}>
									No orders yet.
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</CardContent>
			<div className="mt-auto flex justify-center border-t py-2">
				<Button asChild variant="ghost">
					<Link href="/orders" prefetch={false}>
						View all orders
						<ArrowRightIcon data-icon="inline-end" />
					</Link>
				</Button>
			</div>
		</DashboardCard>
	);
}
