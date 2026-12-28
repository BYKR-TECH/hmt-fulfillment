"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@/components/ui/sidebar";
import { isActivePath } from "@/components/app-shared";

export function NavGroup({ label, items }) {
	const pathname = usePathname();
	return (
		<SidebarGroup>
			{label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
			<SidebarMenu>
				{items.map(({ title, path, icon: Icon }) => (
					<SidebarMenuItem key={path}>
						<SidebarMenuButton asChild isActive={isActivePath(pathname, path)} tooltip={title}>
							<Link href={path} prefetch={false}>
								<Icon />
								<span>{title}</span>
							</Link>
						</SidebarMenuButton>
					</SidebarMenuItem>
				))}
			</SidebarMenu>
		</SidebarGroup>
	);
}
