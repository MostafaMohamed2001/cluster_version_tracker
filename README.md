# EGX OP Version Tracker

NestJS, PostgreSQL, and a built-in browser UI for read-only version discovery across any number of Kubernetes environments.

## Run the full app with Docker Compose

Start Docker Desktop, then run:

```bash
docker compose up --build -d
```

The first start builds the app image, waits for PostgreSQL, applies Prisma migrations, creates the initial administrator, and starts the web app. Open <http://localhost:3000/> and sign in with `admin@localhost` / `ChangeMeNow2026!`. These built-in values are for local development only; set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, and `CREDENTIAL_ENCRYPTION_KEY` in a local `.env` file before using real data. Generate the encryption key with `openssl rand -base64 32`.

Useful commands:

```bash
docker compose logs -f app     # follow app startup and errors
docker compose down            # stop containers; keep database data
docker compose down -v         # stop and delete the database volume and all stored data
```

The host `~/.kube` directory is mounted read-only into the app container at `/home/node/.kube`. A kubeconfig context must have an API endpoint reachable from Docker. For a local kind cluster, `localhost` in the kubeconfig may need to be changed to a Docker-reachable host address; SSH connection mode is another option. Kubeconfig exec authentication plugins also need their provider CLI inside the app container, so use a remote SSH host that already has the CLI when that applies.

## Run locally for development

```bash
cp .env.example .env
# Set JWT_SECRET and CREDENTIAL_ENCRYPTION_KEY (openssl rand -base64 32)
docker compose up -d postgres
npm install
npx prisma generate
npx prisma migrate dev
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='a-long-admin-password' npm run prisma:seed
npm run start:dev
```

Open `http://localhost:3000/`. Use Settings to add any number of environments. For a kind cluster on this machine, choose **Local kubeconfig**, set context to a name from `kubectl config get-contexts` (for example `kind-k8s-lab`), and keep the default kubeconfig path `~/.kube/config`. For a remote cluster, choose SSH password and enter its host, port, username, password, remote kubeconfig path, and verified SHA256 SSH host fingerprint.

## Namespace discovery and grouping

The collector discovers and stores every namespace in every configured environment. It automatically groups Kubernetes system namespaces as Core, names commonly associated with monitoring/logging/tracing as Observability, and remaining namespaces as Applications. Namespace rules can override those categories; rules can also hide workloads while keeping the namespace visible. The dashboard has separate Workloads and Namespaces views.

Namespace rows show distinct workload and container counts and open the workloads inside that namespace when selected. The cluster summary shows the namespace total, Kubernetes server version, kubectl client version, collector host OS, EKS-A CLI version when installed on the collector host, and node count. Collection also stores each node's OS image, architecture, kernel, kubelet, and container runtime versions.

The **Export Excel** button opens a short menu with all-environment, current-cluster, and namespace inventory exports. The advanced options support choosing multiple environments or specific namespaces and workloads/Pods. Before download, the app previews the environment collection status and matching row counts. Reusable export selections are stored in the current browser.

The users and roles settings page includes a recent activity log for environment changes, collection runs, exports, and access changes. The audit log keeps the actor's name if their account is later removed and never stores connection credentials.

The Overview page has a **Display view** for large monitors. It combines workload/container rows from active environments, supports environment/namespace/search filters, and shows inventory totals. It reloads stored collection data each minute; it does not collect from clusters automatically. Use Refresh now on Overview when you want a new cluster collection.

Snapshot profiles use a cascading selection: environments, then namespaces available in those environments, then their workloads or Pods. A profile can run manually or on an interval from 1 to 10,080 minutes, and can also be used as a saved export selection. Comparison checks require matching node architecture, workload/container identities, and current pod replica counts; mismatched production shapes can still be snapshotted and exported but are blocked from comparison. Successful collections append a per-container image snapshot to workload history. Configure SMTP in Settings to email snapshot results and the captured image versions; SMTP credentials are encrypted in the database.

## Security and collection

Environment passwords and the admin credential are separate. SSH passwords are encrypted with AES-256-GCM using the key in `.env`; API responses never include the encrypted credential. Remote SSH host keys are pinned to the saved SHA256 fingerprint. Local kubeconfig mode runs `kubectl` under the API process's local user and context. Use read-only Kubernetes RBAC and serve the app over HTTPS when deployed. The collector only runs fixed, read-only `kubectl` commands.

## Users, roles, and permissions

The earliest user in the database is marked **Super Admin** by the RBAC migration. If seeding an empty database, the first user created by `prisma:seed` becomes Super Admin. Super Admin bypasses permissions and is protected from deactivation or role removal. Existing users are mapped to the built-in Infrastructure or Viewer role during migration.

Settings is split into Environments, Users & Roles, Snapshots, and Email pages. Use **Users & Roles** to create users, define custom roles, select permissions, assign roles, or disable accounts. New passwords must be at least 12 characters. Built-in Operations, Infrastructure, and Viewer roles can have their permissions adjusted; custom roles can also be renamed or deleted when no users are assigned. Grant `users:manage` only to trusted administrators because it allows managing role permissions. Permission updates and account disables take effect on the next API request, even if the user already has a JWT.

Permissions are `overview:read`, `reports:export`, `collection:run`, `snapshots:manage`, `environment:manage`, `namespace-rules:manage`, and `users:manage`. Any non-user-management permission automatically includes `overview:read`, since the UI needs environment inventory to use those capabilities.

## API

API base: `http://localhost:3000/api`. Login with `POST /auth/login`; all other routes need `Authorization: Bearer <accessToken>`.

- `GET /environments` — list configured environments and latest collection run
- `POST /environments` — Admin creates an environment with any supported `connectionMode`: `LOCAL_KUBECONFIG`, `KUBECONFIG_CONTENT`, `SSH_PASSWORD`, `SSH_PRIVATE_KEY`, `SSH_AGENT`, `DIRECT_API_TOKEN`, `DIRECT_API_CERT`, or `IN_CLUSTER`.
- `PATCH /environments/:id` — update an environment
- `DELETE /environments/:id` — archive an environment without deleting its collected data or history
- `GET /environments/archived`, `POST /environments/:id/restore`, `DELETE /environments/:id/permanent` — inspect, restore, or permanently delete an archived environment
- `POST /environments/:id/test-connection` — Admin checks the configured connection method and Kubernetes API access
- `GET /environments/:id/namespaces?category=CORE&search=kube` — get all discovered namespaces for an environment, optionally filtered
- `GET /environments/namespaces?category=CORE&search=kube` — global namespace list across environments
- `GET /environments/export.xlsx` — export all environments
- `GET /environments/:environmentId/export.xlsx?namespace=default` — export workloads for one environment or namespace
- `GET /environments/:environmentId/namespaces/export.xlsx` — export namespace inventory for one environment
- `POST /environments/refresh-all` — collect every configured environment sequentially
- `GET|POST /environments/:id/namespace-rules`; `DELETE /environments/:id/namespace-rules/:ruleId` — view and manage category overrides
- `GET /environments/:environmentId/components?category=APPLICATIONS&search=api` — filtered workload and image details
- `POST /environments/:environmentId/refresh` — collect the environment now
- `GET /environments/:environmentId/export.xlsx?category=APPLICATIONS&search=api` — export the matching workload view
- `GET /environments/:environmentId/components/history?namespace=default&workloadKind=Pod&workload=nginx-1` — inspect workload image snapshots
- `GET /environments/:environmentId/components/history/export.xlsx?namespace=default&workloadKind=Pod&workload=nginx-1` — export one workload timeline
- `GET|POST /snapshots/profiles`; `PATCH|DELETE /snapshots/profiles/:id` — list and manage snapshot/export profiles
- `POST /snapshots/capture` or `POST /snapshots/profiles/:id/capture` — take a snapshot immediately
- `GET|PUT /snapshots/mail`; `POST /snapshots/mail/test` — view/configure SMTP and send a test message
- `GET /auth/access-control`, `POST /auth/users`, `PATCH /auth/users/:id` — manage users, role assignments, and account status (requires `users:manage`)
- `POST /auth/roles`, `PATCH /auth/roles/:id`, `DELETE /auth/roles/:id` — manage role definitions and permissions (requires `users:manage`)
# version_tracker
# version_tracker
# version_tracker
# cluster_version_tracker
