// The dealer portal is customer-facing, so it must not show the Ops loading skeleton.
export default function DealerLoading() {
  return <main className="content" aria-busy="true"><p className="muted">Loading…</p></main>;
}
