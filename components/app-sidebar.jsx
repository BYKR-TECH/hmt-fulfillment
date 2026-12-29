"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@/components/ui/sidebar";
import { footerNavLinks, isActivePath, navGroups } from "@/components/app-shared";
import { NavGroup } from "@/components/nav-group";

// The menu last shown in this browser tab. Only written in an effect, so the server
// never shares one operator's menu with another.
let lastAllowedPaths = null;

/** Loading menu: the real links once they are known, so navigation never goes dead. */
export function AppSidebarLoading({ children }) {
	return lastAllowedPaths ? <AppSidebar allowedPaths={lastAllowedPaths} /> : children;
}

/** `allowedPaths` comes from the server so operators only see pages they can open. */
export function AppSidebar({ allowedPaths }) {
	const pathname = usePathname();
	useEffect(() => {
		lastAllowedPaths = allowedPaths;
	}, [allowedPaths]);
	const allowed = new Set(allowedPaths);
	const groups = navGroups
		.map((group) => ({ ...group, items: group.items.filter((item) => allowed.has(item.path)) }))
		.filter((group) => group.items.length);
	const footerLinks = footerNavLinks.filter((item) => allowed.has(item.path));

	return (
		<Sidebar
			className={cn(
				"*:data-[slot=sidebar-inner]:bg-background",
				"**:data-[slot=sidebar-menu-button]:[&>span]:text-foreground/75"
			)}
			collapsible="icon"
			variant="sidebar"
		>
			<SidebarHeader className="h-14 justify-center border-b px-2">
				<SidebarMenuButton asChild className="h-10">
					<Link href="/" prefetch={false}>
						<div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary font-semibold text-[10px] text-primary-foreground tracking-tight">
							HMT
						</div>
						<span className="flex min-w-0 flex-col leading-tight">
							<span className="truncate font-medium text-foreground!">Hold My Throttle</span>
							<span className="truncate text-muted-foreground text-xs">Operations</span>
						</span>
					</Link>
				</SidebarMenuButton>
			</SidebarHeader>
			<SidebarContent>
				{groups.map((group, index) => (
					<NavGroup key={group.label || `group-${index}`} {...group} />
				))}
			</SidebarContent>
			{footerLinks.length ? (
				<SidebarFooter className="gap-0 p-0">
					<SidebarMenu className="border-t p-2">
						{footerLinks.map(({ title, path, icon: Icon }) => (
							<SidebarMenuItem key={path}>
								<SidebarMenuButton
									asChild
									className="text-muted-foreground"
									isActive={isActivePath(pathname, path)}
									size="sm"
									tooltip={title}
								>
									<Link href={path} prefetch={false}>
										<Icon />
										<span>{title}</span>
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</SidebarFooter>
			) : null}
		</Sidebar>
	);
}
