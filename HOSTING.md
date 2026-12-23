# Run Forma for an internal team

A team server hosts one persistent board, its history, references, members and shared component catalog. Give each person and agent a separate access key. Use a private network or VPN, a dedicated hostname, an HTTPS certificate trusted by the clients and a data directory reserved for Forma. One process should own each project. Use separate origins and volumes for independent teams.

For an individual machine, keep using `node studio.cjs serve`. That mode has no authentication. Keep it on loopback. The `host` command starts a separate [Node HTTPS server](https://nodejs.org/api/https.html#httpscreateserveroptions-requestlistener) and requires the team settings below. It never copies a checkout's project.json into a team workspace.

## Docker Compose

Clone the repository on the server. Put the certificate chain in `fullchain.pem` and the private key in `privkey.pem` in a dedicated folder outside the checkout. Allow the container's node user (UID 1000) to read these two files. Keep the key private. Create an untracked `.env` in the repository with your own network settings.

```dotenv
FORMA_ORIGIN=https://forma.internal.example:8443
FORMA_LISTEN_IP=10.20.0.15
FORMA_TLS_DIR=/srv/forma/tls
```

Use a private interface address assigned to this host. The port defaults to loopback if FORMA_LISTEN_IP is omitted. The origin must match the URL users open, including any nonstandard port. Use a hostname without a path, query or credentials.

```sh
docker compose up -d --build
docker compose logs --tail 20 forma
docker compose exec -T forma node studio.cjs member-add alex editor
docker compose exec -T forma node studio.cjs member-add review-bot viewer
```

Each member command prints **one secret**. Run it in a private terminal, keep the key in a password or secrets manager and deliver it privately. Avoid logs, shared shell history and repository files. The server stores only its digest and account metadata. A member can paste the key into the browser sign-in form or put it in a private file on an agent machine.

The standard image includes the editor and the server API. Snapshot and contrast run on the MCP client machine. For website capture and page import on the server, install Chromium on a native host or build with `WITH_CHROMIUM=1`. The container option needs a host that supports the Chromium sandbox for an unprivileged user. Verify it with a permitted public URL. If the sandbox is unavailable, use a native host or record screenshots from an agent. The container uses a read-only root, a writable data volume and temporary browser storage. The editor blocks executable HTML frames on the shared origin. Use the desktop HTML Lab for live HTML prototypes.

## Native Node on Windows, macOS or Linux

Install Node.js 20 or newer, clone the repository and run `npm ci --ignore-scripts`. Set these environment variables for the service account. Use absolute paths appropriate to your system.

| Variable | Example | Purpose |
| --- | --- | --- |
| FORMA_TEAM_DIR | /srv/forma/data | Dedicated persistent directory outside the checkout |
| FORMA_ORIGIN | https://forma.internal.example:8443 | Canonical HTTPS origin |
| FORMA_BIND | 10.20.0.15 | Private listening address, default 127.0.0.1 |
| FORMA_PORT | 8443 | Listening port |
| FORMA_TLS_CERT | /srv/forma/tls/fullchain.pem | PEM certificate chain |
| FORMA_TLS_KEY | /srv/forma/tls/privkey.pem | PEM private key |
| FORMA_BROWSER | /usr/bin/google-chrome | Optional browser executable for website capture |

With FORMA_TEAM_DIR set, run `node studio.cjs member-add alex editor`. To avoid displaying the key, append a path to a **new** private output file. Then run `node studio.cjs host` as the service account with the settings above. Configure your service manager to restart this command after reboot. For a proxy, preserve the original Host and Origin, use HTTPS to Forma and allow 15-second change notifications. The server ignores forwarded identity headers. Local preview exceptions via FORMA_DEV_ORIGIN are unavailable in team mode.

## Connect a person or agent

Open the configured origin in a browser and enter your access key. Sign out with the account button. Cookies use the [OWASP host-only session pattern](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) with Secure, HttpOnly and SameSite=Strict. Browser sessions expire after eight hours or a restart. Personal keys remain valid until removed.

On an agent machine use the same version of the repository, run `npm ci --ignore-scripts` and keep the personal key on one line in a private file. Set the following environment variables for the local `node studio.cjs mcp` process. The client speaks stdio to its harness and HTTPS to the team server. No inbound port on the client or remote MCP endpoint is needed.

```json
{
  "mcpServers": {
    "forma": {
      "command": "node",
      "args": ["/opt/forma/studio.cjs", "mcp"],
      "env": {
        "FORMA_SERVER": "https://forma.internal.example:8443",
        "FORMA_TOKEN_FILE": "/secure/forma/agent.key",
        "NODE_EXTRA_CA_CERTS": "/secure/forma/company-ca.pem"
      }
    }
  }
}
```

Use [NODE_EXTRA_CA_CERTS](https://nodejs.org/api/cli.html#node_extra_ca_certsfile) only when the client needs your private CA. On Windows, use absolute paths such as `C:/Forma/studio.cjs`. With the environment configured, `node studio.cjs config` prints client settings with the key file path. It omits the key itself. `node studio.cjs team` verifies connectivity. A failed team connection never starts a local fallback. The reference inbox and browser renderer for snapshots remain on the agent machine.

## Membership and boundaries

- Editors can change the shared document, publish libraries, capture websites, comment, unlock pages and restore versions through the UI. Page locks prevent inadvertent edits. Every editor is trusted to manage the entire board.
- Viewers can inspect, download, render and export the **entire current project**, including reference material and comments. They cannot modify it, claim frames, publish, capture websites or list saved versions. Access to the team is access to its content. A design-only export excludes references and comments.
- Issue distinct keys to preserve individual undo and attribution. The server assigns authors from membership. Personal undo follows the account across reconnects. Frame reservations remain specific to a single MCP connection.
- Revoke with `docker compose exec -T forma node studio.cjs member-remove alex` or `node studio.cjs member-remove alex` on a native host. The next authenticated request uses the current membership file. A reissued account gets a new identity and a separate undo history. Existing downloads and edits remain.
- This is a trusted internal workspace. There is no SSO, public registration, per-page authorization, multi-tenant isolation or multi-server replication. Avoid public exposure. Apply your organization's network access, backup and key rotation policies.

## Update and recover

1. Save a checkpoint, finish writes and stop the process. For Compose use `docker compose stop forma`. Keep a private, restorable backup of **all** of FORMA_TEAM_DIR or the [named Docker volume](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes). Include project.json, .forma-history, members and libraries. Protect certificates separately. A downloaded project backup alone omits accounts, earlier versions and the local catalog.
2. Keep the Compose project name and data volume stable. Removing the volume deletes the stored workspace. Changing the Compose project name can create a different empty volume. For native installs, keep the same team directory. Update the checkout, rebuild with `docker compose up -d --build` or reinstall locked dependencies and restart the service.
3. Verify the expected revision, frames, references and library versions before resuming edits. Update agent clients to the matching version and reconnect. A restored membership backup may include previously revoked users. Reconcile membership before reopening access.
4. To recover a prior version use the editor's **Version history**. For offline recovery inspect a copy of the data on an isolated machine. Set FORMA_PROJECT to the copy's project.json and follow the [offline recovery procedure](README.md#recover-a-version). Keep the current project intact.
