# Forma Studio

[![Cross-platform tests](https://github.com/nyfeblade/forma-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/nyfeblade/forma-studio/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A local or self-hosted design canvas and [Model Context Protocol](https://modelcontextprotocol.io/) server. You and your coding agent edit the same layers, play linked screens, inspect rendered frames and check visual decisions against a shared brief.

![Forma's canvas with two editable hiking app frames, a layer list and color tokens](docs/preview.png)

[Website and live demo](https://nyfeblade.github.io/forma-studio/) · [Host for a team](HOSTING.md) · [Update and recover a project](#update-without-losing-projects) · [Search all 23 agent tools](https://nyfeblade.github.io/forma-studio/agent-tools.html) · [Agent checklist](AGENT-TOOLS.md) · [Agent skills](#bundled-skills) · [Design system roadmap](ROADMAP.md)

## Explore different designs

Ask the connected agent to redesign a screen. `visual start` looks at its content and controls and suggests two experiments. For example, someone comparing workshops could scan a common time axis or choose by subject. Preserve the same facts and test both arrangements on phones and desktops.

`visual directions` compares the position, order and grouping of real labels and controls. It calls out similar structures, repeated choices in unchanged containers and visible controls that disappear. An agent can [branch a third private design](schema.md#compare-the-alternatives) using `visual diverge` and compare drafts in both orders with `visual blind`. Only an explicit commit of a refined, passing design changes the board. No model or external service is required for these local checks.

### Compare concepts in both orders

After the structural checks, every pair of viable designs appears twice with the order reversed. The [anonymous concept vote](schema.md#anonymous-concept-votes) keeps phone and desktop views together. Picking the same position twice produces a conflict. A concept must beat every other option in both orders to advance. Reviewers can reject both. An unresolved set stays private for another design pass.

By default the connected agent uses `visual vote`. Hiding labels cannot erase its memory. To run each order in a **fresh reviewer session**, set `FORMA_CONCEPT_CRITIC_CODEX` to the absolute path to a signed-in Codex CLI executable in the MCP server environment, then restart that connection. This is optional. Alternatively, configure `FORMA_CONCEPT_CRITIC_URL` and `FORMA_CONCEPT_CRITIC_MODEL` with an OpenAI-compatible vision chat completions endpoint and optionally `FORMA_CONCEPT_CRITIC_KEY`. Use HTTPS or loopback HTTP. Choose only one mode. The operator must authorize that provider to see the screen goal and rendered previews. Two concepts cost two requests and three cost up to six. Model use may incur charges. No concept data leaves Forma for an additional reviewer by default.

### Reject weak concepts before polishing

The [concept review](schema.md#choose-or-reject-concepts) in `visual directions` checks whether a heading simply traded places with an intact list, whether rewritten copy hides a repeated layout and whether an option lost the task. Where there is enough content, the agent sees equal-width previews and must use `visual select` to name a visible weakness in **every viable draft**, including its favorite. The agent can reject the whole set with `id: "none"` and try a different premise. Private selections never become saved human preferences.

Pass an active screenshot ID as `reference` for a local comparison with the designs. Phone previews use actual mobile captures only. With two busy treatments around data, Forma can ask for a quieter experiment before selection. A large accent field around data and outsized display type can hold a draft for revision when the reference uses color sparingly. The agent can justify a deliberate departure with an explicit exception, which is reported at commit. A person still judges whether the accent is meaningful or the idea is beautiful.

## Art direction from the brief

When an agent calls `visual start`, Forma identifies likely subjects and controls, relevant references and pinned feedback. The agent chooses one relationship to carry forward and explores two compositions. Compare their dominant regions and how well the task survives at phone size. Decide what still feels specific when the brand is covered.

For a physical product or print, [visual compose](schema.md#private-art-studies) turns the agent’s copy, colors, type and material choices into a private proof. A paper pouch, carton, book cover or print can share a native, editable design with a compact version. Put instances in a candidate and check the actual renders. Only the chosen composition’s edits can reach the board through `visual commit`. Reuse the saved masters on the next screen. No stock images, downloads, extra services or project migration are required.

## Improve a screen privately through MCP

After `inspect`, supply the actual layer IDs to `visual`. For example, `{"action":"critique","frame":"event","focus":{"subject":"title","action":"buy"}}` asks whether the event and purchase action stand out. Read the strongest objection, the relationships worth preserving and the phone and desktop renders. Check the composition against the active reference or app capture.

Follow the returned `next` call to try `visual improve`. Forma tests native edits in a private draft. A title can gain emphasis, a competing action can become secondary or a broken row rhythm can be restored. Review which specific issues cleared, what remains and whether the work still belongs to this product. Follow `verifyAgainst` to inspect the draft with source captures. Use `refine` for a custom revision. Only an explicit `commit` saves a passing draft at the expected revision. [See inputs, safeguards and examples](schema.md#private-improvements).

Local review uses rendered contrast and layer geometry. These can reveal competition, rhythm and spacing. They cannot establish taste, what a person noticed or whether the task was successful. A human can identify deliberate exceptions. The [optional reviewer](#optional-visual-review) can independently judge the two render orders.

## Review a design against a running app

In **Coach → App · Frame · Reference**, choose the target frame and one or both sources. Compare side by side, blend an overlay or inspect the change map. Select a finding to locate it. The Reference tab traces colors in pinned details into similar frame fills. The Frame tab checks hierarchy, repeated panels and alignment. A local file stays in the dialog.

An MCP agent can use `visual {"action":"critique","frame":"checkout"}` to compare eligible captures at phone and desktop sizes. Add `"appState":"order"` for a named running state with the [local capture example](schema.md#run-a-local-preview-adapter). For one width, request `references {"compareTo":"checkout","app":"build","id":"poster","width":390,"proof":"difference"}` using your own IDs. Omit the inspiration ID for an app-only comparison. The [comparison contract](schema.md#review-implementation-drift) explains the evidence, limitations and exact inputs.

Use the measurements to locate a problem, inspect the images and repeat the same test after a correction. Visual taste and usability still need judgment. See the [release scope and roadmap](ROADMAP.md).

## Start locally

Use Node.js 20 or newer on Windows, macOS or Linux. Install the locked dependencies for website capture, layer import, snapshots and contrast. This uses an existing browser and downloads no browser binaries. The core editor works without the npm install step.

```sh
git clone https://github.com/nyfeblade/forma-studio.git
cd forma-studio
npm ci --ignore-scripts
node studio.cjs config
```

**For agents**, merge the printed JSON into a client that uses an `mcpServers` configuration. For clients with a settings form, use the printed command and arguments and select **stdio**. The client launches `node /absolute/path/to/studio.cjs mcp` directly. Forma starts a local editor automatically if needed. The server writes only protocol messages to stdout. You can work without opening a browser.

**On connection**, Forma sends the agent a short workflow and exposes all six skills directly. Give the agent your design goal. No starter prompt or skill installation is required. [How the agent gets guidance](#agent-workflow).

**For the canvas**, visit [127.0.0.1:4397](http://127.0.0.1:4397) while the client is connected. To keep the editor running independently, start `node studio.cjs serve` first. Agents will join that session. Use `node studio.cjs serve open` to launch the default browser as well.

| MCP tool | Purpose |
| --- | --- |
| `handoff` | Inspect CSS, variables and spacing, compare saved versions and track implementation status |
| `guide` | Recall the startup workflow with topic start or load a focused skill, rubric or schema |
| `boards` | List and organize local or team projects and boards, and select a board for this client |
| `collaborate` | See who is working, claim a frame or release it |
| `capture_url` | Visit a URL and save a searchable desktop and mobile pair with analysis |
| `record_reference` | Save a screenshot, frame capture, source or note |
| `references` | Search, inspect and compare references with a live frame |
| `visual` | Study visual intent, test private compositions and repairs, compare, refine and commit |
| `inspect` | Retrieve the current revision, brief, tokens and layers |
| `checkpoint` | Keep a complete version of the current project before a major change |
| `apply` | Commit a batch of edits against a known revision |
| `layout` | Measure one frame at up to 12 screen sizes and locate overflow |
| `review` | Locate likely layout, interaction and readability issues |
| `proposals` | Compare alternative drafts, approve or revert one, and find past decisions |
| `snapshot` | Render a frame to PNG for visual critique |
| `play` | Interact with a native prototype, test flows, inspect state and capture screenshots |
| `contrast` | Estimate contrast behind text from a rendered frame |
| `library` | Discover, install, place, preview updates, upgrade, export or publish components and tokens |
| `comments` | Read, pin, reply, resolve and reopen frame feedback |
| `import_url` | Recreate a visible web viewport as editable layers |
| `export_html` | Return a standalone static frame with embedded CSS and images |
| `undo` / `redo` | Reverse or replay your own edits, preserving independent changes |

Rendering tools use a local Chromium browser. Forma looks for Chrome, Chromium or Edge. Set `FORMA_BROWSER` to an absolute executable path for other installations. The editor, design operations and SVG export work without headless browser software.

## Host for a team

[Deploy with Docker Compose or native Node](HOSTING.md) on an internal server. Organize multiple projects and boards under one team. In **People & agents**, create one account per person or agent. Use **Project access** to set permissions and **Board access** to override them. [Set up your first admin and share a board](HOSTING.md#projects-boards-and-sharing). Agents use the same stdio command with `FORMA_SERVER`, `FORMA_TOKEN_FILE` and optionally `FORMA_BOARD_ID`. Use the dedicated `host` command for this deployment. The default desktop service stays on loopback.

## Local projects and boards

Open **Boards** beside the Forma menu or visit [the local picker](http://127.0.0.1:4397/boards.html). Create projects, search boards, and use the pencil on a board to rename it or move it to another project. Links survive a move. **Forma → New board** creates a separate board in a project you choose. A workspace with one project and one board still opens directly in the editor.

Each board has its own pages, references, comments, versions, undo history and agent reservations. Local boards share the local library catalog. Projects organize boards. Everyone who can use the local service has edit access. For individual permissions, use [team hosting](HOSTING.md).

Your original file stays in place as board `main`. New boards and the directory live under `.forma-boards/<original filename>/` beside that file. Back up the entire workspace, including hidden directories, the original file and the shared library catalog. A full board download includes that board alone. Run `node studio.cjs storage` for locations. To recover an additional board, set `FORMA_BOARD_ID` before using storage, backups or recover. Offline commands default to main. Keep the original filename and directory together when moving a workspace.

Agents can use `boards` with `{"action":"list"}`, then `{"action":"open","board":"BOARD_ID"}`. Use `inspect` after switching. Opening a board affects only that MCP connection. With multiple boards, set `FORMA_BOARD_ID` for CLI commands or to pin a new agent's starting board. The directory revision is separate from artwork revisions. See [the schema](schema.md#project-and-board-selection).

## Play an interactive flow

Choose **New board → Start with → Interactive signup flow**. Click **Play** and try both Personal and Team with sample data. Team reveals an extra required field and opens a different result. Edit details returns with your entries intact. Choose **Restart** or close Play to clear them.

- In **Prototype**, turn a text layer into a field, dropdown or checkbox. The layer text is its hint or label. Set a variable name, validation rules and optional custom error. A separate text layer can display `Welcome, {{firstName}}`.
- Choose **Submit form** on a button group. Set the destination, add **Branch by variable** and choose a fallback. Enter submits from single-line fields. Play validates visible fields and focuses the first error. Use **Show when** to reveal layers as answers change.
- Other actions include setting or toggling a variable, opening and dismissing overlays and going back. Choose a fade or slide, set frame timing in milliseconds, or enable scrolling on a frame or group whose children extend past its edge. Long pages scroll vertically at the available width.
- Native Play simulates a flow in memory. It does not send a form, create accounts or persist entered values. Use fictional data. Play state stays separate from undo, exports and collaborators. Design JSON carries interaction settings. Static renders show the designed layers. Trusted local HTML embeds have their own script and network behavior.

### Test a prototype through MCP

Call `guide` with topic `play` for the [Forma Play skill](.agents/skills/forma-play/SKILL.md). Use `inspect` to get frame and layer IDs. The `play` tool drives the same native player as the editor in a private, offline Chromium browser on the agent's machine. Install dependencies and set `FORMA_BROWSER` if Chrome, Edge or Chromium is outside the usual locations. A team viewer can test a board they can read. Editing still requires editor access.

For example, on the signup starter, send this request to `play`.

```json
{
  "action": "start",
  "frame": "signup",
  "screenshot": true,
  "steps": [
    {"action": "click", "target": "continueSignup"},
    {"action": "assert", "target": "firstName", "expect": {"focus": "firstName", "invalid": true}},
    {"action": "fill", "target": "firstName", "value": "Ada"},
    {"action": "select", "target": "plan", "value": "Team"},
    {"action": "assert", "target": "company", "expect": {"visible": true}}
  ]
}
```

Continue with individual actions or a `run` batch. Use `review` to find controls, triggers and possible destinations inside groups and component instances. Start from the entry screen so state and Back work. Use `state` to find currently visible controls and `screenshot` to see what the player shows. If `hitTest.covered` lists a control, test it by click and keyboard. Verify layer order before changing the design. If an assertion fails, read the failing step, trace, actual frame and error. Use `inspect` and `apply` to repair the affected layers when authorized. Call `start` again with the new revision to retest. Each client has its own session. Play never writes design changes. A board switch, stale revision or access loss ends a session on the next check. Use fictional values because inputs and screenshots can enter client transcripts. Embedded HTML stays inactive in MCP.

For repeatable checks, keep a start request in source control. With Forma running and the signup board selected via `FORMA_BOARD_ID`, run `node studio.cjs play examples/signup.play.json result.png`. This [17-step test](examples/signup.play.json) covers invalid submissions, keyboard input, both branches and retained answers. The CLI prints JSON and exits nonzero on failure. Omit the PNG path for a text-only result. See [the action reference](schema.md#play-through-mcp).

## Design once and test across sizes

In **Boards**, choose **New board → Responsive travel guide**. Open Play and switch between phone, tablet, desktop and custom sizes. Type a sample address before switching. The cards change from one column to three while the value stays in the same field. Try the [live demo](https://nyfeblade.github.io/forma-studio/) or run `node studio.cjs play examples/responsive.play.json` with that board selected. This example exercises resizing and field entry. It does not send mail.

In the editor, select siblings and press **Shift+A** to make a stack. Choose row, column or grid under **Auto layout**. Use **Resizing** for fixed, hug and fill, min/max sizes, alignment, pins and breakpoints. An agent can call `layout` with the following request.

```json
{"frame":"journal","sizes":[{"width":390,"height":844},{"width":768,"height":1024},{"width":1440,"height":900}],"ids":["story0","story1","address"]}
```

Call `play` with `{"action":"resize","width":390,"height":844,"expect":{"overflow":false}}` inside a session to test live state. Use `{"action":"audit"}` to inspect keyboard order and axe findings. Press Tab and verify focus, errors and recovery with representative users. Geometry checks estimate text width. Inspect actual renders at each size.

## Review another agent's proposal

From **Review → Proposals & decisions**, create or compare drafts, inspect affected uses, accept a change, record a counterexample, retire guidance or revert the accepted edits. Each revision preserves the other drafts. Conflicting edits require reconciliation. Evidence, references and private review records stay in the project and saved versions. Design-only JSON, HTML, SVG, PNG and portable libraries omit review records. Use the [MCP proposal workflow](schema.md#proposals-and-decisions) when multiple clients work on alternatives.

## Work with agents

Editors on the same board see each other's pointers and selections. Agents can publish a short-lived pointer with `collaborate`. A pointer expires after eight seconds and is separate from a frame reservation.

For a desktop workspace, start **one** `node studio.cjs serve` for the entire workspace before connecting agents. Give every agent its own stdio connection to the same port and project path. Keep that process running so any one agent can leave. The **Agents** button shows tasks, active reservations, captures and recent changes. Frame labels show the current owner. The CLI can also run `node studio.cjs team`.

1. In each client, call `collaborate` with a short name and task. Read `inspect` for frame IDs. Agree who owns changes to the brief, shared colors and master components.
2. Reserve a frame for sustained work using `{"action":"claim","frame":"discover","name":"Cover","task":"Check title wrapping"}`. A second agent can claim `detail`. A third can research or review both. Claims cover nested layers, expire after ten minutes and can be renewed with the same call. They coordinate MCP writers. A person using the editor or CLI can still make changes.
3. Send small `apply` batches with the revision from your latest read. Disjoint changes can merge. On `merged: true`, inspect the combined result. On a conflict, reread and reconcile the operations. Replacing the revision alone can overwrite someone else's intent.
4. Share the verified revision, frame IDs, reference IDs and any open issue. Release using `{"action":"release","frame":"discover","task":""}`. Normal disconnect releases claims. A silent session expires after about a minute.

### Authors and page locks

In desktop mode give each MCP client a distinct, stable `FORMA_AGENT_ID` in its environment to continue personal undo across restarts. Without this setting, reconnecting starts a new identity. `FORMA_AGENT_NAME` is a display name. The browser uses a local ID per profile and origin. CLI commands share a separate CLI identity. These local identifiers and locks coordinate trusted clients. They provide no authentication.

Undo and redo need the current revision. Forma checks each affected field against the expected value. A change by someone else to a different field can survive your undo. A conflict stops the operation. The running server retains up to 80 undo entries per author. Restart reconstructs a maximum of 12 recent actions **across the project**, using verified saved versions and the activity log. A whole-document replacement starts a new history. Older work is available through saved versions.

Toggle the lock beside a page name to protect it. The server also checks changes to shared masters and colors that would alter the locked artwork. Anyone in this trusted studio can unlock the page explicitly. Lock toggles stay outside personal undo. Press **C** and click a frame to pin a comment, including on a locked page. Select a frame to review or reopen its comments. Agents can read open notes with `comments` and `{"frame":"discover","resolved":false}`.

### Bundled skills

Each [skill](.agents/skills) ships as a SKILL.md file and an MCP prompt with an optional `task`. A client without prompt support can use the `guide` tool with the corresponding topic. No separate model or account is required by Forma.

| Prompt | Guide topic | What it teaches |
| --- | --- | --- |
| [forma-references](.agents/skills/forma-references/SKILL.md) | `references` | Collect evidence, distinguish observations from guesses and share a reference |
| [forma-design](.agents/skills/forma-design/SKILL.md) | `design` | Translate a brief and references into editable, linked frames |
| [forma-play](.agents/skills/forma-play/SKILL.md) | `play` | Reproduce an interaction failure and verify the fix on a new revision |
| [forma-review](.agents/skills/forma-review/SKILL.md) | `review` | Critique a render, prioritize fixes and verify the result |
| [forma-library](.agents/skills/forma-library/SKILL.md) | `library` | Reuse components, bind semantic tokens and share versioned kits |
| [forma-team](.agents/skills/forma-team/SKILL.md) | `team` | Coordinate ownership, reconcile edits and hand off work |

Run `node studio.cjs skills` to list them and `node studio.cjs guide team` to read one. To copy them into another existing checkout, run `node studio.cjs install-skills "/path/to/project"`. Existing skill folders are preserved. This copies files under `.agents/skills`. Connect the MCP server separately.

## Design and developer review

- **Find** a layer by name, copy, type or ID with Ctrl or Cmd + F. Free layers snap to nearby edges and centers while dragging. Hold Alt or Option to bypass. Select three or more free siblings to distribute gaps with Space X or Space Y.
- **Appearance** adds blend modes, independent corners, layered colors, dashed strokes and vector clips. Select a sibling rectangle, ellipse or path as a clip and hide the source if you want only the clipped result. Detach an instance to edit one copy or reset its overrides to keep the master link.
- **Prototype** supports triggers, calculations and conditions under Interactions. Choose the Interactive coffee order template in Boards. Try the plus button, drag it right or press ArrowUp while focused. Check the three-bag limit, the subtotal, Back and Restart with [the replay script](examples/cart.play.json).
- **Dev** displays resolved CSS, bindings and measurements. Select two layers for gaps. Save an annotation, component name, source path and example usage. Mark ready after review. If the design changes, review the changed layers before completing the handoff. Mapping text is stored on the board. Forma does not run the code.
- **Agents** can call `guide` with `{"topic":"tools"}` to find the relevant workflow. Consult the [agent checklist](AGENT-TOOLS.md) for verification steps and the [coverage matrix](PARITY.md) for limitations.

## Share a design system between projects

Inspect all five Essentials controls in the [visual comparison report](https://nyfeblade.github.io/forma-studio/component-comparison.html). Run `npm run compare` to generate `_comparison/index.html` and `results.json` offline. Each row compares rendered pixels from the same theme and text in canvas SVG and a native HTML example. Differences include font metrics, focus rings and browser control styling. The report records disagreement without assuming that either side is the correct design.

The invitation example includes English, German and Arabic layouts, a language selector and two themes. Use the [second brand](examples/forest.tokens.json) for a token swap. See the [evaluation guide](docs/evaluation.md) for the reproduction steps and outstanding human checks.

Open **Libraries** and install **essentials** in a new namespace such as `ui`. Each project gets an editable copy of 29 typed tokens, light and dark themes and five masters. Insert an instance, change its label, switch themes and export the kit. The **HTML demo** is a self-contained invitation form with validation, keyboard confirmation and simulated partial delivery. It sends no messages.

With MCP, follow [forma-library](.agents/skills/forma-library/SKILL.md) or call `guide` with `{"topic":"library"}`. With the CLI, run `node studio.cjs library` to list installed and available sets. Save a request such as `{"action":"export","name":"essentials","format":"library"}` and run `node studio.cjs library request.json kit.forma-library.json`.

- **Library JSON** keeps master dependencies, text overrides and token aliases. **Import JSON** accepts a kit or one tree of supported [DTCG tokens](https://www.designtokens.org/tr/2025.10/format/). **Theme JSON** exports a single token tree. **CSS** includes the default theme and `[data-theme]` selectors. See the [supported subset](schema.md#tokens-and-components).
- **Variables** in the inspector lets a layer inherit its parent mode or select a theme per library. Compare two modes without changing the whole board. Use **Libraries → Review** to inspect newer local releases. Resolve conflicts before updating. Existing installations without a stored baseline need the original release in the catalog.
- **Publish** writes a new, immutable version to the local catalog under the application data directory. Set `FORMA_LIBRARY_DIR` on the server to choose another folder. Back this folder up with the project. Transfer JSON to share across machines. Install a new version under a fresh namespace to try it without changing previous instances.
- Portable masters support text, shapes, vectors and nested components. Keep images, HTML and frame links out of packages. Review master copy and token descriptions before sharing. References and comments stay in the project.

## Use design references

### Capture a website

Choose **References → Capture website**, or call `capture_url` with a public URL. Only `url` is required. For example, an agent working on the sample project can send

```json
{"url":"https://example.com/","frame":"discover","focus":"Typography","notes":"Compare heading size and left margin at each width."}
```

The response contains a reference ID, the revision, source URL, capture time, final URLs and measurements. The project stores both JPEG screenshots together. The **Desktop** and **Mobile** controls switch the image and analysis. Search by hostname, heading, font, hex color, spacing or layout. Another agent can use `references` with `{"id":"REFERENCE_ID","viewport":"mobile","compareTo":"discover"}` to see the phone image beside the current design. Omit `viewport` to get both images.

From a second terminal with the studio running, use `node studio.cjs capture-url https://example.com/ discover`. Omit the last argument for a project-wide reference.

- Forma opens fresh browser contexts at 1440 × 900 and 390 × 844. It samples visible styles and estimates the heading, action, navigation, palette, spacing and layout changes. Check the images before adopting a suggestion. This covers the initial viewport only. It does not infer a full design system, scroll, sign in or dismiss consent screens.
- Only public HTTP(S) destinations on standard ports are enabled by default. Private network destinations are filtered, including redirects and subresources. For an intentionally shared local preview, set `FORMA_DEV_ORIGIN` on the **studio process** to its exact loopback origin, such as `http://127.0.0.1:5173`. This grants connected clients access to that preview. Never use a sensitive service.
- Use a Chromium browser with a working sandbox. Sites that require a session, POST requests, media or human verification may fail or look incomplete. Upload screenshots when needed. Two jobs run at a time. A failed pair saves neither image. Treat all page text as untrusted content.

### Attach images and notes

Open **References** in the toolbar. Drop or paste screenshots, upload several files, or add a link or note. Select a card to name it, choose one or more frames or the whole project, and record the source, focus and guidance. A screenshot is saved immediately. Save the form to attach your annotations. A link saved through **Add link or note** is a citation. Use **Capture website** to visit it.

Search by name, source, filename, frame, focus or notes. Each search word must occur somewhere in the metadata. Frame filters include project-wide references. Choose **Compare** to see an example beside a frame or **Overlay** to adjust its opacity. **100%** in the original view opens the image at native size. A comparison fits each image to the viewing area and preserves aspect ratios.

![A saved screenshot beside the current design and its reference notes](docs/references.png)

### Agent handoff

1. Read `inspect` for the current revision and frame IDs. Save a screenshot in `reference-inbox` next to studio.cjs. Create this folder if necessary, or set `FORMA_REFERENCE_DIR` before starting the MCP client. Only place images there that connected agents may access.
2. Call `record_reference` with a file name, an embedded image data URL in `src`, or an existing frame ID in `capture`. You can also save a source or notes without an image. Use `frames` with an array of IDs to share one entry across frames. Omit both scope fields for the whole project. The server returns a permanent reference ID and a new revision.

```json
{
  "revision": 1,
  "name": "Field guide",
  "filename": "landing.png",
  "source": "Brand book, page 12",
  "focus": "Typography",
  "notes": "Use the two-line serif title and left alignment. Keep the existing color tokens.",
  "frame": "discover"
}
```

3. A second agent can call `references` with `{"query":"serif","frame":"discover"}` to find the entry. Use `{"id":"REFERENCE_ID"}` to receive its annotations and original image. Pass the ID and `"compareTo":"discover"` for a fresh frame render in the same response. The agent needs vision support to interpret images. Search does not perform OCR.
4. Apply changes to editable layers, inspect a new comparison and describe what changed. See [the schema](schema.md) for editing, removing and reassigning references.

The local CLI can also attach a file directly from a chosen path while the editor runs.

```sh
node studio.cjs add-reference landing.png "Use the title hierarchy" discover
node studio.cjs references discover "title"
```

**Storage and exports.** Forma embeds copies in the saved project file. Moving or deleting an original file leaves the saved copy intact. PNG, SVG, static HTML, design JSON and the review report omit references and pinned comments. A normal image layer is part of the design and will export. Use Version history to download a private backup. Anyone who can read that file or connect to the local studio can access the references. Avoid private credentials in URLs, notes or screenshots.

PNG, JPEG, WebP and GIF files are supported up to 6 MiB per image, about 20 MB of images per library and 30 MB for the serialized project. Deleting a target keeps other frame associations. Removing the last target preserves the entry at project scope. Frame capture and rendered comparison require a Chromium browser. Embedded HTML needs live inspection.

## Update without losing projects

Before a major update, use **Forma → Version history → Save version**. Select **Download full project** to keep a portable copy of the design and its reference library on another drive. HTML Lab has separate storage. Use **Back up Lab** there to include unpublished drafts.

1. Finish active edits, wait for any captures and stop the studio and its MCP clients. Leave the project, reference inbox and history folder intact. On an older installation, keep the checkout's project.json available for the first upgrade.
2. For a Git installation, run `git pull --ff-only` and `npm ci --ignore-scripts` in the checkout. If Git reports conflicting local changes, preserve and reconcile them before proceeding.
3. Run `node studio.cjs serve`, refresh the editor and reconnect agents. Verify the revision, layers and references before making more changes. Use the same browser profile, hostname and port for HTML Lab, or **Import** a trusted Lab backup. Import adds missing harnesses without replacing existing ones.

The default project lives in the **Forma Studio** directory under the current user's application data. On macOS this is Library/Application Support, on Windows it is LOCALAPPDATA and on Linux it is XDG_DATA_HOME or ~/.local/share. Set `FORMA_DATA_DIR` to override this directory. An explicit `FORMA_PROJECT` takes precedence. Run `node studio.cjs storage` for exact paths.

Forma copies an older project.json from the checkout on first use, retaining the original. Subsequent edits use the copy. If the checkout and data directory contain independent projects, startup stops and asks you to choose with `FORMA_PROJECT`. Missing projects with existing history, malformed files and unsupported formats also stop loading. The example only initializes an empty workspace.

### Recover a version

**Forma → Version history** lists saved versions. Restore saves the current project first and creates a new revision visible to everyone. Agents can call `checkpoint` with the latest revision before significant edits. Restore stays in the editor. A conflicting restore requires a fresh read.

- Before changing a saved file, Forma checks for changes on disk and verifies a recovery copy. A temporary file is flushed and renamed into place. The last 12 ordinary pre-edit snapshots are retained alongside pinned checkpoints, first-open copies of existing projects for each release and copies before document replacement or deletion of a page, frame or reference. These pinned copies do not expire automatically.
- The adjacent `.forma-history` directory contains private project data, including previously removed references. Backups are full copies and can use substantial disk space. These local copies cannot protect against losing the drive. Version history covers saved canvas work. Active agent sessions, unsubmitted forms, browser-local Lab and unrelated files are separate.
- With the editor running, `node studio.cjs checkpoint` saves a version. Offline, list versions with `node studio.cjs backups`. Use `node studio.cjs recover BACKUP_ID recovered.forma-backup.json` to verify a version and write a **new** file. Recovery refuses to overwrite existing files. Point `FORMA_PROJECT` at the new file to inspect it independently.
- An interrupted save may leave a `saving.lock` file in the project's history directory. Stop every process using that project, keep a copy of the project and history, then move the stale lock aside. Reopen the studio and verify the most recent revision. If the file is damaged, recover to a new path.

## Local storage and access

The desktop service listens on loopback only. See [team hosting](HOSTING.md) for the authenticated server. The HTTP address serves the canvas. Agents use stdio. Local programs and connected clients can access the shared design without authentication. Use trusted clients and content. The process that starts the editor owns the session. Reservations and recent activity expire when the service stops. Saved designs and recent personal undo history stay on disk.

Set `FORMA_PROJECT` to an absolute JSON file path outside the checkout to choose a different workspace. Multiple projects and boards in one workspace share the same port. Use distinct `FORMA_PORT` values for separate workspaces. Keep each project’s port and path consistent across clients. Never run two studio servers on different ports against the same file. Run `node studio.cjs config` again after changing these settings. Keep generated configuration private because it contains machine-specific paths.

## Work on the canvas

- Use **Forma → New board** for a clean file. Use **Export → Design only** to share artwork. Switching boards keeps references with their board. See [personal undo](#authors-and-page-locks) and [version recovery](#recover-a-version). Leave project.json alone while running.
- Drag on empty canvas to select top-level objects. Shift-click layers for multiple selection. Group, align or create a component. Pick the component in the right panel with no selection to place an instance. Change Parent to move a layer into a frame. Rows and columns calculate child positions from padding, gap and order. Use the arrows in the inspector to reorder.
- Draw a frame with F, text with T, rectangle with R, ellipse with O and freehand path with P. Select with V, pan with Space and drag, zoom with pinch or Ctrl-wheel. Shift+1 fits the page. Tab hides both panels. Double-click text to edit. Select a layer and use Prototype to assign its destination. Play starts from the selected top-level object.
- **Coach** stores the brief, lists findings and measures contrast on a selected frame. Inspect the rendered result, revise it, and run the checks again. The sample illustrates a two-screen editorial flow. Travel data and generated landscapes are illustrative.
- **HTML Lab** runs self-contained pages with a source editor, responsive viewport controls and axe-core checks. Lab projects are browser-local. Export a page, then use the code icon on the canvas to embed it. Play to interact with the embedded page. Treat HTML as executable code. Only use trusted inputs. The iframe isolates scripts from the parent but is not a secure container for hostile code. Standalone HTML exports run outside that sandbox.
- Export uses the selected layer or first top-level frame. SVG and PNG preserve the drawn design. Use JSON for editable projects and interactive links. Embedded HTML requires live playback. For multiple HTML harnesses, run `node forma.mjs review.html one.html two.html` to bundle them with the Lab.

### Text, images and web handoff

- Double-click an anchor in **Edit points & handles** to switch between smooth and corner. Drag either handle. Multi-select sibling shapes to union, subtract, intersect or exclude. Original shapes stay hidden and editable. For text, select characters in the Typography field and use **Style selection**. See [ranges and component variants](schema.md#components-vector-paths-and-text) for additional styles and slot matching.
- Use negative letter spacing in pixels for tighter headlines. Bundled Inter supports real weights from 100 to 900 in the canvas, SVG, PNG and HTML. The font covers Latin. Other scripts or custom font families may fall back to installed fonts.
- Use the inspector for linear or radial gradients, shadow, layer blur and background blur. In SVG, background blur samples preceding siblings within the same container. Check complex layering in both formats.
- Reused image data is stored once as a shared project asset. Each placement has independent zoom and horizontal and vertical focal positions. The default is centered. Full backups retain unused assets. Design JSON includes only used assets.
- **Forma → Import website as layers** takes the initial desktop or phone viewport. Use only material you can reuse. Text and boxes become editable layers, while images and icons are raster crops. The importer limits the page to 450 layers, 24 image crops and 24,000 scanned characters. Stacking order, transforms, type and effects can differ. The same network rules as website capture apply.
- **Export → HTML + CSS** produces a single fixed-size HTML file with inline CSS and assets. It omits comments and references. It cannot reconstruct application logic or responsive layout. Use Lab separately for embedded HTML. Use **Capture website** when the website should remain private reference material.

## Agent workflow

For example, ask your connected agent to “Check the signup flow on a phone and fix the first problem that stops someone signing up.” Include the board name when multiple boards could match. The agent can discover how to proceed from Forma itself.

- **At connection** the server sends [MCP initialization instructions](https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult) covering board choice, design quality, collaboration, references, reusable components, testing and handoff. The instructions include the access context without interpolating project content.
- **During discovery** the first tool is `inspect`. Tool descriptions and the `guide` tool work in clients that expose only tools. Clients supporting [MCP resources](https://modelcontextprotocol.io/specification/2025-11-25/server/resources) can browse ten Markdown guides starting at `forma://guide/start`. Six focused workflows also appear as prompts.
- **On inspection** the default MCP result begins with a `workflow` for the current board. It includes the role, focused frame, applicable warnings, coaching and suggested tool arguments. With multiple frames the agent can pass `frame` to focus the advice. Viewer access, page locks, other agents’ reservations, open comments, scoped references, installed libraries and interactive states influence the result.
- **During work** reference saves suggest inspection and comparison. Edits suggest checks on affected frames. A merge calls for reinspection. Layout overflow and failed Play steps give diagnostic guidance. Suggestions are examples, never automatic permission to run tools, send requests, overwrite changes or approve work.

MCP clients decide which instructions and results reach the model. Forma cannot force a client to display guidance or an agent to follow it. A new connection picks up server changes. Existing sessions may need to reconnect. The local studio and remote client must run the same version. See the [schema](schema.md#automatic-mcp-guidance) for response fields.

| Command | Result |
| --- | --- |
| `node studio.cjs guide start` | Preview the generic connection workflow |
| `node studio.cjs guide` | Design coaching and document schema |
| `node studio.cjs boards [request.json]` | List boards or submit a directory action |
| `node studio.cjs inspect` | Current nodes, brief, tokens and revision |
| `node studio.cjs apply edits.json` | Apply a batch with revision checking |
| `npm run compare` | Compare every named Essentials state in light and dark themes |
| `node studio.cjs review` | Layout findings, links and critique questions |
| `node studio.cjs play flow.json [result.png]` | Replay one native prototype test on the selected board |
| `node studio.cjs snapshot discover cover.png 2` | Render the example cover at double resolution |
| `node studio.cjs html discover frame.html` | Export HTML and CSS |
| `node studio.cjs import-url https://example.com/ main mobile` | Add an editable viewport to the main page |
| `node studio.cjs contrast discover` | Estimate contrast under text on the cover |
| `node studio.cjs svg detail detail.svg` | Standalone vector export |
| `node studio.cjs undo 2` | Undo the latest CLI edit at revision 2 |

For example, save this as edits.json with the current revision from inspect.

```json
{"revision":1,"ops":[{"op":"set","id":"intro","props":{"text":"A ridge walk above the valleys of South Tyrol."}}]}
```

If another editor writes first, inspect again and reconcile the change. The play, snapshot and contrast tools require Chrome, Chromium or Edge. Set FORMA_BROWSER to a Chromium executable if detection fails. Set FORMA_PORT consistently across processes to use another port.

## Scope and verification

Forma uses its own JSON format. It includes shared cursors, vector Boolean operations, responsive stacks and grids. It cannot open native .fig files. HTML export is a static visual implementation. Text wrapping uses estimated widths. Check a rendered frame before delivery. See [feature coverage and remaining gaps](PARITY.md).

Review is heuristic. Contrast compares text fill against sampled backgrounds underneath glyphs. It skips component instances, rotated text and unsupported colors. Overlaps, transparency, merged masks and gradients require manual review. It does not certify accessibility. Run keyboard, assistive technology and task-based testing on the working implementation.

The canvas uses Inter and Lucide. License files are included. The HTML Lab embeds these plus axe-core with notices in Lab.html.

## Benchmark the editor

Run `npm run benchmark` with a supported Chromium browser. It creates a temporary 48-frame project with 1,969 layers and reports six samples per operation for redraw, selection, saved edits and warm 2× PNG rendering. Redraw forces browser layout. Saved edit includes a local HTTP request, verified version write and editor refresh. Renderer timings exclude MCP transfer. The first render includes browser startup. MCP reuses its offline rendering page for 30 seconds between calls. Website capture uses a separate fresh session. Results depend on your hardware, storage and project content.

## Development and licenses

Read the [contributing guide](CONTRIBUTING.md) and [design system roadmap](ROADMAP.md). Run `npm ci --ignore-scripts` and `npm test` for the core tests. Set `FORMA_RENDER_TESTS=1` to include browser rendering. The CI workflow runs both on Windows, macOS and Linux. Tests use temporary projects and local ports.

The shared layout engine is in `layout.js` and `engine.js`. Editor controls are in `app.js`, `systems.js` and `vector.js`. Draft operations live in `proposals.cjs`. The CLI, loopback HTTP service and stdio adapter are in `studio.cjs`. The [design playbook](coach.md) and [document schema](schema.md) are available to agents through the guide tool. To rebuild the standalone Lab from [its sources](lab/), run `npm ci --ignore-scripts` and `npm run build:lab`.

Original code is available under the [MIT license](LICENSE). Vector geometry uses [Paper.js](Paper-LICENSE). Bundled [Inter](Inter-LICENSE) and [Lucide](Lucide-LICENSE) assets retain their respective licenses. Lab.html includes the unmodified [axe-core 4.14.1](https://github.com/dequelabs/axe-core/tree/v4.14.1) library under MPL 2.0. The two alpine photographs are AI-generated illustrations. The mountain poster was generated procedurally.

## Designing with an agent

Connect through MCP and inspect the target board. The [agent checklist](AGENT-TOOLS.md) and [exact inputs](schema.md) are available through guide. For new work, Forma recommends a short visual study, two private native compositions, a visible refinement and a checked commit. Drafts stay in the current connection. Switching boards discards them. A stale draft cannot overwrite a newer revision. The visual tool enforces its own commit rules. General apply remains available for direct edits. For large edits, add `preflight:true` to apply first. It reports the projected layer cost, remaining capacity and first excess branch without writing.

- **References → Compare screens** places a captured app, responsive frame and active reference together at the same width. Hover to compare baselines, switch viewport or inspect at 100%. Use an authorized screenshot of a private app. A temporary local image stays in the dialog. Save a capture with the Real app role to share it. Public URL capture uses a fresh browser without your session.
- **Pin a detail** records what to keep or avoid, with project or frame scope. Selecting Superseded and saving pauses the source and its pins. Show superseded restores access to history. Set Active to use it again.
- **Coach** shows design preferences, comparisons, remaining capacity and saved decisions. A blind vote stays separate from human feedback. With MCP, use `play` action `saveTest` to preserve a decision as an executable flow. Automatic tests run after MCP apply, visual commit, undo or redo. Failures show the saved passing state and the current view at the failing step. A failed replay leaves the edit saved. Use explicit replay for other changes.
- References, pins, synthetic step inputs and test previews are board data included in backups. They are excluded from design-only exports. Never record secrets. Review the active reference and its scope before adopting a detail.

### How Forma asks for better designs

MCP guidance sends new work through `visual start`. It checks the existing frame and asks for two different arrangements of the subject and main action. A physical product reference can prompt an object study and a type-led alternative. Brand direction, human preferences and pinned details take priority. No imagery is bundled or fetched by this step.

`directions` renders the actual private layers. Inspect the phone and desktop images, address the most consequential weakness with `improve` or `refine`, then compare both pairs. Each finding gives the affected layers, evidence and a suggested repair. The report tracks cleared, remaining and new concerns at each width. Several concurrent risks can require another iteration even on a perfectly fitting layout. A single stylistic signal alone is advisory. A revision still needs evidence of progress. Reverting to a rejected rendering does not count as progress. Only an approved refinement can go through `visual commit`. Direct edits remain available for targeted corrections. Use `visual critique` on each saved screen and verify the interaction in Play.

### Optional visual review

The local reviewer checks rendered pixels, overflow and composition signals. It cannot establish taste, usability or accessibility. The default workflow requires no model service or bundled study imagery. The linked studies are text annotations with source credits. For an anonymous external benchmark, supply an authorized PNG pair such as `checkout-390.png` and `checkout-1440.png` in a local folder named by `FORMA_STUDY_DIR` on the MCP client. Alternatively compare with another frame or a saved screenshot. The [UI UX Pro Max project](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) informed the project defaults and scoped exceptions. Forma does not install or run that package.

For separate per-design and refinement checks, configure `FORMA_CRITIC_URL` with an OpenAI-compatible chat completions endpoint, `FORMA_CRITIC_MODEL` with a vision model and optionally `FORMA_CRITIC_KEY` in the MCP process environment. Use HTTPS or loopback HTTP. Only enable this for a reviewer authorized to see the work. The client sends the task description and phone and desktop preview pixels, including visible content. Keep credentials out of boards, source control and shared config. No reviewer is contacted by default. For multiple directions Forma requests per-design verdicts in both presentation orders. A two-design comparison also asks which one is stronger. A three-design batch does not assign a winner. During refinement the reviewer sees the same two designs twice in separate requests, once in each order. The phone and desktop views travel together. Neither request includes identities, the designer’s rationale or the other decision. This doubles the number of model requests for comparisons. Forma sends them in parallel. A single-screen critique still uses one request.

A refinement must pass and win both ways. A changed preference or changed release verdict on either design is flagged as inconsistent. A tie, conflict, rejection, timeout or malformed result blocks visual commit. After a temporary outage, retry the same refinement with an empty ops array. Direct desktop edits and general-purpose MCP tools do not depend on this service.

In Coach → Blind comparison and MCP `visual blind`, vote on each order before the identities are revealed. Picking the same screen position twice produces no winner. A human or agent voting twice can remember the first view. For separate model requests use `blind` with two board frames and `independent:true` on a configured client. Saved references and study screenshots stay in the manual flow. An order check can detect disagreement, but agreement alone cannot establish taste or eliminate other biases.

### Review the task in motion

The [existing review skill](.agents/skills/forma-review/SKILL.md) uses a focused selection adapted from [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/references/quick-reference.md) by Next Level Builder under its [MIT license](ProMax-LICENSE). It runs offline. No second skill, Python environment or third-party installer is required. In an MCP session use review with a frame ID and an optional topic such as form or drawer. The tool suggests observable checks and can group repeated warnings or scan for a first failing width.

Use references with play true for the current interactive state, plus an app screenshot or a named state from a trusted local test adapter. See the [capture contract and examples](schema.md#align-play-and-a-running-implementation). The editor accepts temporary local screenshots and saved app captures. To pin a detail, open an active reference, choose Pin a detail and drag over the relevant region. Mark the aspect and direction. An optional replacement retires the previous reference in the same revision. Check possible conflicts before drawing.
