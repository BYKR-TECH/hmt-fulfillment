"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { breadcrumbFor } from "@/components/app-shared";

export function AppBreadcrumbs() {
	const trail = breadcrumbFor(usePathname());
	if (!trail.length) return null;

	return (
		<Breadcrumb>
			<BreadcrumbList>
				{trail.map((page, index) => {
					const Icon = index === 0 ? page.icon : null;
					const label = (
						<>
							{Icon ? <Icon /> : null}
							{page.title}
						</>
					);
					return (
						<Fragment key={page.path}>
							{index ? <BreadcrumbSeparator /> : null}
							<BreadcrumbItem>
								{index === trail.length - 1 ? (
									<BreadcrumbPage className="flex items-center gap-2 [&>svg]:size-3.5">{label}</BreadcrumbPage>
								) : (
									<BreadcrumbLink asChild className="flex items-center gap-2 [&>svg]:size-3.5">
										<Link href={page.path} prefetch={false}>{label}</Link>
									</BreadcrumbLink>
								)}
							</BreadcrumbItem>
						</Fragment>
					);
				})}
			</BreadcrumbList>
		</Breadcrumb>
	);
}
