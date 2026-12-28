import { cookies } from 'next/headers';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { currentUserProfile } from '@/lib/current-user';
import { hasPermission, permissionForPath } from '@/lib/access-control';
import { footerNavLinks, navGroups } from './app-shared';
import { AppHeader } from './app-header';
import { AppSidebar } from './app-sidebar';
import { WixAutoSync } from './wix-auto-sync';

const navPaths = [...navGroups.flatMap(group => group.items), ...footerNavLinks].map(item => item.path);

export async function AppShell({ children }) {
  const [profile, jar] = await Promise.all([currentUserProfile(), cookies()]);
  const allowedPaths = navPaths.filter(href => {
    const needed = permissionForPath(href);
    return needed === 'admin' ? profile?.active && profile?.role === 'admin' : hasPermission(profile, needed);
  });
  // Signing out must stay possible even when the account has no Ops profile.
  const user = {
    name: profile ? profile.full_name || '' : 'Account',
    email: profile?.email || profile?.auth_user?.email || '',
    role: profile?.role || '',
    canOpenSettings: allowedPaths.includes('/settings')
  };
  return (
    <SidebarProvider defaultOpen={jar.get('sidebar_state')?.value !== 'false'}>
      <WixAutoSync />
      <AppSidebar allowedPaths={allowedPaths} />
      <SidebarInset className="min-w-0">
        <AppHeader user={user} />
        <div className="flex min-w-0 flex-1 flex-col p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
