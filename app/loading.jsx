import { cookies } from 'next/headers';
import { cn } from '@/lib/utils';
import { AppHeader } from '@/components/app-header';
import { AppSidebarLoading } from '@/components/app-sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarProvider
} from '@/components/ui/sidebar';

// Fixed widths keep server and client markup identical (no random skeleton widths).
const navWidths = [[70], [62, 78, 55, 66], [58, 72], [64, 50, 70]];
const rowWidths = [72, 58, 84, 64, 76, 52];

/**
 * Route-level skeleton. Mirrors AppShell (sidebar, header, page header, stat strip, list)
 * so navigation feels instant instead of flashing an unstyled "Loading" page. Nav items are
 * placeholders on the first load only; after that the real menu stays usable.
 */
export default async function Loading() {
  const jar = await cookies();
  return (
    <SidebarProvider defaultOpen={jar.get('sidebar_state')?.value !== 'false'}>
      <AppSidebarLoading>
        <Sidebar className="*:data-[slot=sidebar-inner]:bg-background" collapsible="icon" variant="sidebar">
          <SidebarHeader className="h-14 justify-center border-b px-2">
            <div className="flex h-10 items-center gap-2 px-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary font-semibold text-[10px] text-primary-foreground tracking-tight">
                HMT
              </div>
              <div className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate font-medium text-sm">Hold My Throttle</span>
                <span className="truncate text-muted-foreground text-xs">Operations</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            {navWidths.map((group, groupIndex) => (
              <SidebarGroup key={groupIndex}>
                {groupIndex ? <Skeleton className="mx-2 mb-2 h-3 w-16 group-data-[collapsible=icon]:hidden" /> : null}
                <SidebarMenu>
                  {group.map((width, index) => (
                    <SidebarMenuItem key={index} className="flex h-8 items-center gap-2 px-2">
                      <Skeleton className="size-4 shrink-0" />
                      <Skeleton className="h-3.5 group-data-[collapsible=icon]:hidden" style={{ width: `${width}%` }} />
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </SidebarContent>
        </Sidebar>
      </AppSidebarLoading>
      <SidebarInset className="min-w-0">
        <AppHeader user={null} />
        <div className="flex min-w-0 flex-1 flex-col gap-6 p-4 md:p-6" aria-busy="true" aria-live="polite">
          <span className="sr-only">Loading…</span>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid gap-2">
              <Skeleton className="h-7 w-56" />
              <Skeleton className="h-4 w-80 max-w-full" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-56 max-sm:hidden" />
              <Skeleton className="h-9 w-28" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px border bg-border lg:grid-cols-4">
            {[0, 1, 2, 3].map(index => (
              <div key={index} className="grid gap-3 bg-background p-5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-8 w-14" />
                <Skeleton className="h-3 w-32 max-w-full" />
              </div>
            ))}
          </div>

          <div className="border">
            <div className="flex items-center gap-4 border-b bg-muted/40 px-4 py-3">
              {[16, 22, 26, 12, 14].map((width, index) => (
                <Skeleton key={index} className={cn('h-3', index > 2 && 'max-md:hidden')} style={{ width: `${width}%` }} />
              ))}
            </div>
            {rowWidths.map((width, index) => (
              <div key={index} className="flex items-center gap-4 border-b px-4 py-3.5 last:border-b-0">
                <div className="grid w-[16%] gap-1.5">
                  <Skeleton className="h-3.5 w-16" />
                  <Skeleton className="h-3 w-20 max-w-full" />
                </div>
                <div className="grid w-[22%] gap-1.5">
                  <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-3.5 w-[26%]" />
                <Skeleton className="h-5 w-[12%] rounded-full max-md:hidden" />
                <Skeleton className="ml-auto h-3.5 w-16 max-md:hidden" />
              </div>
            ))}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
