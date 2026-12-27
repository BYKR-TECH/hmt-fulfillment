export const ROLE_TEMPLATES = {
  admin: ['*'],
  operations_manager: ['dashboard.view','orders.view','orders.edit','shipments.view','shipments.edit','printing.view','printing.edit','abandoned_carts.view','abandoned_carts.edit','automation.view','automation.run','integrations.view','integrations.manage','settings.view','settings.manage'],
  packing_operator: ['dashboard.view','orders.view','shipments.view','shipments.edit','printing.view','printing.edit'],
  support_operator: ['dashboard.view','orders.view','orders.edit','abandoned_carts.view','abandoned_carts.edit','printing.view'],
  viewer: ['dashboard.view','orders.view','shipments.view','printing.view','abandoned_carts.view','automation.view','integrations.view','settings.view']
};
export const PERMISSION_GROUPS = [
  ['dashboard','Dashboard',['view']], ['orders','Orders',['view','edit']], ['shipments','Shipments',['view','edit']], ['printing','Printing',['view','edit']], ['abandoned_carts','Abandoned carts',['view','edit']], ['automation','Automation',['view','run']], ['integrations','Integrations',['view','manage']], ['settings','Settings',['view','manage']]
];
export function hasPermission(profile, permission) {
  if (!profile?.active) return false;
  if (profile.role === 'admin') return true;
  const overrides = profile.custom_permissions || {};
  if (typeof overrides[permission] === 'boolean') return overrides[permission];
  const permissions = ROLE_TEMPLATES[profile.role] || [];
  return permissions.includes('*') || permissions.includes(permission);
}
export function permissionForPath(pathname, method = 'GET') {
  if (pathname.startsWith('/dropshipping') || pathname.startsWith('/api/dropshipping')) return 'admin';
  if (pathname.startsWith('/admin/users') || pathname.startsWith('/api/admin/users')) return 'admin';
  if (pathname.startsWith('/abandoned-carts')) return `abandoned_carts.${method === 'GET' ? 'view' : 'edit'}`;
  if (pathname.startsWith('/shipments') || pathname.includes('/shipments/')) return `shipments.${method === 'GET' ? 'view' : 'edit'}`;
  if (pathname.startsWith('/orders') || pathname.includes('/api/crm/orders')) return `orders.${method === 'GET' ? 'view' : 'edit'}`;
  if (pathname.startsWith('/print') || pathname.includes('/api/crm/print')) return `printing.${method === 'GET' ? 'view' : 'edit'}`;
  if (pathname.startsWith('/automation') || pathname.startsWith('/api/automation')) return `automation.${method === 'GET' ? 'view' : 'run'}`;
  if ((pathname.startsWith('/settings') || pathname.startsWith('/api/crm/settings'))) return `settings.${method === 'GET' ? 'view' : 'manage'}`;
  return 'dashboard.view';
}
