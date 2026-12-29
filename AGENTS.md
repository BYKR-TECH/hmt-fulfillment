# Repository workflow

- Start changes on a `codex/` branch based on current `main`.
- Open a pull request and pass the `Validate` check before merging to `main`.
- Give every PR a clear title and a description of what changed; the website Changelog displays merged PR titles and descriptions automatically.
- Production on `saipi` automatically deploys validated commits from `main`; never deploy uncommitted files or edit active release source.
- Keep secrets, customer exports, generated artifacts, and scratch files out of Git.
- Use Node 24. Run `npm test` and `npm run build` for release changes.
- The Wix store is closed: never add calls that write to Wix. Booking and manual AWB entry leave an order awaiting pickup. Fulfillment is recorded on operator Mark picked up or when carrier tracking reaches picked-up / later (Ops record for old Wix orders, Woo meta write-back when enabled).
- Follow `docs/DEPLOYMENT.md` for deployment checks, pauses, and rollback. Database migrations are not automatically applied during app deployment.
