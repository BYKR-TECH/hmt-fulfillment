"use client";

import Link from "next/link";
import { LogOutIcon, SettingsIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/sign-out";

function initials(name = "") {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	return (parts.length > 1 ? parts[0][0] + parts.at(-1)[0] : name.slice(0, 2)).toUpperCase() || "?";
}

export function NavUser({ user }) {
	if (!user) return null;
	const name = user.name || user.email;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger aria-label="Account menu" className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
				<Avatar className="size-8">
					<AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
				</Avatar>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-60">
				<DropdownMenuGroup>
					<DropdownMenuLabel className="pointer-events-none flex items-center gap-2">
						<Avatar className="isolate size-8">
							<AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
						</Avatar>
						<div className="min-w-0">
							<p className="truncate font-medium text-foreground">{name}</p>
							<p className="truncate text-muted-foreground text-xs">
								{[user.role.replaceAll("_", " "), user.name ? user.email : ""].filter(Boolean).join(" · ")}
							</p>
						</div>
					</DropdownMenuLabel>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				{user.canOpenSettings ? (
					<>
						<DropdownMenuGroup>
							<DropdownMenuItem asChild>
								<Link href="/settings" prefetch={false}>
									<SettingsIcon />
									Settings
								</Link>
							</DropdownMenuItem>
						</DropdownMenuGroup>
						<DropdownMenuSeparator />
					</>
				) : null}
				<DropdownMenuGroup>
					<DropdownMenuItem onSelect={signOut} variant="destructive">
						<LogOutIcon />
						Sign out
					</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
