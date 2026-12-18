/** Compare the browser origin to the routed Host, not Next's internal bind URL. */
export function isDealerSameOrigin(request) {
 const raw = request.headers.get('origin'), host = request.headers.get('host');
 if (!raw || !host) return false;
 try {
  const origin = new URL(raw);
  const hostname = origin.hostname.toLowerCase();
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(hostname);
  if (!loopback && !['ops.holdmythrottle.com','dropship.holdmythrottle.com'].includes(hostname)) return false;
  if (origin.protocol !== 'https:' && !(loopback && origin.protocol === 'http:')) return false;
  return origin.host.toLowerCase() === host.toLowerCase() && origin.origin === raw;
 } catch { return false; }
}
