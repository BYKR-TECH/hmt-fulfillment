'use client';

import { useState } from 'react';

// Keeps the operator's open/closed choice when server data refreshes, so a
// booking result is not hidden the moment the order gains a shipment.
export function Disclosure({ id, title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details id={id} className="odDisclosure" open={open} onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
      <summary>{title}</summary>
      <div className="odDisclosureBody">{children}</div>
    </details>
  );
}
