import {
	AlertTriangle,
	Archive,
	ClipboardList,
	Clock,
	Cog,
	History,
	LayoutGrid,
	PackageCheck,
	Settings,
	ShoppingCart,
	Ticket,
	Truck,
	Users,
} from "lucide-react";

/** Sidebar sections, in the order an order moves through the business. */
export const navGroups = [
	{
		items: [{ title: "Dashboard", path: "/", icon: LayoutGrid }],
	},
	{
		label: "Fulfilment",
		items: [
			{ title: "Orders", path: "/orders", icon: ClipboardList },
			{ title: "Need it sooner", path: "/urgent-delivery", icon: Clock },
			{ title: "Book shipments", path: "/shipments", icon: Truck },
			{ title: "Awaiting pickup", path: "/pickup", icon: PackageCheck },
		],
	},
	{
		label: "Customers",
		items: [
			{ title: "Tickets", path: "/tickets", icon: Ticket },
			{ title: "Abandoned carts", path: "/abandoned-carts", icon: ShoppingCart },
			{ title: "Wix orders", path: "/wix-orders", icon: Archive },
		],
	},
	{
		label: "System",
		items: [
			{ title: "Automation", path: "/automation", icon: Cog },
			{ title: "Integration errors", path: "/integration-errors", icon: AlertTriangle },
			{ title: "Users", path: "/admin/users", icon: Users },
			{ title: "Settings", path: "/settings", icon: Settings },
		],
	},
];

export const footerNavLinks = [{ title: "Changelog", path: "/changelog", icon: History }];

const allLinks = [...navGroups.flatMap((group) => group.items), ...footerNavLinks];

/** Pages reachable from a section but not listed in the sidebar. */
const extraPages = [
	{ title: "GST invoices", path: "/gst-invoices", parent: "/orders" },
	{ title: "Dropshipping", path: "/dropshipping", parent: "/orders" },
];

/** Breadcrumb trail for a pathname: the owning section, then the sub-page if any. */
export function breadcrumbFor(pathname = "/") {
	const extra = extraPages.find((page) => pathname.startsWith(page.path));
	if (extra) {
		const parent = allLinks.find((item) => item.path === extra.parent);
		return [parent, { title: extra.title, path: extra.path }];
	}
	const section = allLinks
		.filter((item) => item.path === "/" ? pathname === "/" : pathname === item.path || pathname.startsWith(`${item.path}/`))
		.sort((a, b) => b.path.length - a.path.length)[0];
	if (!section) return [];
	if (pathname === section.path) return [section];
	const detail = section.path === "/orders" || section.path === "/wix-orders" ? "Order detail" : section.path === "/abandoned-carts" ? "Lead" : section.path === "/tickets" ? (pathname === "/tickets/new" ? "New ticket" : "Ticket") : "Detail";
	return [section, { title: detail, path: pathname }];
}

export function isActivePath(pathname, path) {
	return path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
}
