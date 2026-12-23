# Run Forma for an internal team

A team server hosts multiple projects. Each project can hold multiple boards. Every board has its own canvas, pages, revision history, undo, references, comments, assets, reservations and library catalog. Give each person and agent a separate access key. Use a private network or VPN, a dedicated hostname, an HTTPS certificate trusted by the clients and a data directory reserved for Forma. Run one server process per team directory. Use separate origins and volumes for independent teams.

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
docker compose exec -T forma node studio.cjs member-add alex admin
docker compose exec -T forma node studio.cjs member-add review-bot member --agent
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

With FORMA_TEAM_DIR set, run `node studio.cjs member-add alex admin`. To avoid displaying the key, append a path to a **new** private output file. Then run `node studio.cjs host` as the service account with the settings above. Configure your service manager to restart this command after reboot. For a proxy, preserve the original Host and Origin, use HTTPS to Forma and allow 15-second change notifications. The server ignores forwarded identity headers. Local preview exceptions via FORMA_DEV_ORIGIN are unavailable in team mode.

## Projects, boards and sharing

Sign in as an admin and open **All boards**. The initial project contains the original board. Use **New project** to create another. Select it in the sidebar and choose **New board** for a blank canvas with one page. A board opens in its own URL. Click **Boards** in the editor to return to the directory. Copy a link from a board card to send its address without changing permissions.

1. Open **People & agents → Add member** to issue a key for a person or an agent. The key is displayed once. New members start with no access. Use a separate account for every agent that needs independent grants, reservations and undo.
2. Select a project and open **Project access**. Choose **No access**, **Can view** or **Can edit** beside each member and save. This sets the default for current and future boards. Only admins can create projects, rename items, manage access and add accounts. Create an admin key from the server terminal.
3. Use the lock icon on a board card for **Board access**. A board override takes priority, including explicit denial. Choose **Default** to inherit again. A project editor can be restricted to viewing a particular board. A member with no project grant can be given access to just one board. They will see the containing project name and the shared board.
4. Recheck overrides when narrowing project access. An explicit board grant survives a change to the project default. To revoke an identity everywhere, remove the member using the server command below. Keep at least one administrator key available.

| Permission | See current board and export | Change artwork, references, comments and versions | Create boards | Manage grants |
| --- | --- | --- | --- | --- |
| No access | No | No | No | No |
| Can view | Yes | No | No | No |
| Can edit on a board | Yes | Yes | No | No |
| Can edit on a project | Yes, subject to board overrides | Yes, subject to board overrides | Yes | No |
| Team admin | Yes | Yes | Yes | Yes |

The server checks access to the selected board on each request, including previews, file exports and change notifications. Permissions are stored outside the artwork and are independent of restore and undo. See [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html). Revocation stops subsequent reads and writes. It cannot erase previously loaded content or copies.

### Upgrading a single-board team

Keep the same data directory. The first start creates a directory file named boards.json. **Default project → Main board** retains the existing project.json, version files and library folder in place. Existing editor or viewer keys retain their role on Main board only, subject to project and board overrides. No existing member becomes an administrator automatically. Use `node studio.cjs member-add owner admin` on the host or `docker compose exec -T forma node studio.cjs member-add owner admin` in Compose. For new accounts use the member role. The legacy editor and viewer role names remain available for original-board compatibility.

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

Use [NODE_EXTRA_CA_CERTS](https://nodejs.org/api/cli.html#node_extra_ca_certsfile) only when the client needs your private CA. On Windows, use absolute paths such as `C:/Forma/studio.cjs`. With the environment configured, `node studio.cjs config` prints client settings with the key file path. It omits the key itself. `node studio.cjs boards` lists permitted projects and boards. Set `FORMA_BOARD_ID` to an ID from that list to start on a particular board. If exactly one board is available, the client selects it automatically. With several boards, use the MCP `boards` tool with `{"action":"list"}`, then `{"action":"open","board":"BOARD_ID"}` and call `inspect`. Each connection has its own selection. Switching releases the previous board’s claims. The CLI needs an explicit board ID when several are available. A failed team connection never starts a local fallback. The reference inbox and browser renderer for snapshots remain on the agent machine.

## Membership and boundaries

- Editors can change the shared document, publish libraries, capture websites, comment, unlock pages and restore versions through the UI. Page locks prevent inadvertent edits. Every board editor is trusted to manage all its pages. To reuse a kit on another board, explicitly export the library JSON and import it on the destination board.
- Viewers can inspect, download, render and export the **entire current board**, including reference material and comments. They cannot modify it, claim frames, publish, capture websites or list saved versions. A design-only export excludes references and comments.
- Issue distinct keys to preserve individual undo and attribution. The server assigns authors from membership. Personal undo follows the account across reconnects. Frame reservations remain specific to a single MCP connection.
- Revoke with `docker compose exec -T forma node studio.cjs member-remove alex` or `node studio.cjs member-remove alex` on a native host. The next authenticated request uses the current membership file. A reissued account gets a new identity and a separate undo history. Existing downloads and edits remain.
- This is a trusted internal workspace. There is no SSO, public registration, per-page authorization, multi-tenant isolation or multi-server replication. Avoid public exposure. Apply your organization's network access, backup and key rotation policies.

## Update and recover

1. Save a checkpoint, finish writes and stop the process. For Compose use `docker compose stop forma`. Keep a private, restorable backup of **all** of FORMA_TEAM_DIR or the [named Docker volume](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes). Include boards.json, .board-history, boards/, project.json, .forma-history, members and libraries. Each additional board keeps its own files under boards/BOARD_ID/. Restore the directory and board folders together. Protect certificates separately. A downloaded project backup alone omits accounts, earlier versions and the local catalog.
2. Keep the Compose project name and data volume stable. Removing the volume deletes the stored workspace. Changing the Compose project name can create a different empty volume. For native installs, keep the same team directory. Update the checkout, rebuild with `docker compose up -d --build` or reinstall locked dependencies and restart the service.
3. Verify the expected revision, frames, references and library versions before resuming edits. Update agent clients to the matching version and reconnect. A restored membership backup may include previously revoked users. Reconcile membership before reopening access.
4. To recover a prior version use the editor's **Version history**. For offline recovery inspect a copy of the data on an isolated machine. Set FORMA_PROJECT to the desired board’s project.json in that copy and follow the [offline recovery procedure](README.md#recover-a-version). Keep the current project intact.
