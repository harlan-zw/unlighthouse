# Private GitHub App pilot

Use the installation link for a single selected public repository.
The App handles GitHub deployment status events. It does not need a workflow in the installed repository.

Choose one publisher for each project. If the App owns comments, remove the Action comment job.
The existing summary-only Action can still run.

## Hosting

Use a dedicated Vercel project. Build the reviewed Git revision with Node 24 from `packages/github-action`.
Use `cd runtime && npm ci --ignore-scripts --no-audit --no-fund` to install.
Use `node app/build.ts` to build. The build installs the queue SDK separately from the pinned Action runtime.
For SDK updates, keep the workspace catalog and the standalone npm lockfile on the same version.
Use a Vercel project with Queues and OIDC enabled. Both functions must have access to the same queue.
Keep Git integration off for automatic branch deployments. Publish only reviewed revisions.

Register a private GitHub App on the repository owner's account.
Subscribe only to `deployment_status` with read access to deployments and write access to pull requests.
Set the webhook to `https://YOUR-PROJECT.vercel.app/api/github` with JSON delivery and a webhook secret.

Set these production variables before installing.

| Variable | Value |
| --- | --- |
| PILOT_REPOSITORY | Full owner and repository name |
| PILOT_REPOSITORY_ID | Numeric GitHub repository ID |
| PILOT_PROJECT | Vercel project label |
| PILOT_TEAM | Team suffix in the deployment hostname |
| PILOT_BOT | App slug followed by `[bot]` |
| APP_ID | GitHub App ID |
| APP_KEY_BASE64 | Private key PEM encoded as base64, stored as a sensitive variable |
| APP_WEBHOOK_SECRET | GitHub webhook secret, stored as a sensitive variable |

## Limits

The App accepts signed Vercel events for one public repository and one project.
It only checks the home page. It reads the production deployment at the PR base commit.
A new finding creates a comment. Later deliveries update that comment after verifying both commits.
The App ignores production events, forks, stale heads and ambiguous PRs.
The webhook waits up to five seconds for Vercel Queues to store a delivery before returning 202.
The `unlighthouse-preview` topic uses the repository and deployment status IDs to deduplicate publishes.
The scan function runs separately. Failed scans can retry within the one-hour message lifetime.
Delivery is at least once. Simultaneous scans can still race.
If GitHub reports a failed delivery, resolve the cause and redeliver it.
