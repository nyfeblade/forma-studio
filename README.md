# Forma Studio

[![Cross-platform tests](https://github.com/nyfeblade/forma-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/nyfeblade/forma-studio/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A local design canvas and [Model Context Protocol](https://modelcontextprotocol.io/) server. You and your coding agent edit the same layers, play linked screens, inspect rendered frames and check visual decisions against a shared brief.

![Forma's canvas with two editable hiking app frames, a layer list and color tokens](docs/preview.png)

## Start locally

Use Node.js 20 or newer on Windows, macOS or Linux. There are no required npm packages at runtime.

```sh
git clone https://github.com/nyfeblade/forma-studio.git
cd forma-studio
node studio.cjs config
```

**For agents**, merge the printed JSON into a client that uses an `mcpServers` configuration. For clients with a settings form, use the printed command and arguments and select **stdio**. The client launches `node /absolute/path/to/studio.cjs mcp` directly. Forma starts a local editor automatically if needed. The server writes only protocol messages to stdout. You can work without opening a browser.

**For the canvas**, visit [127.0.0.1:4397](http://127.0.0.1:4397) while the client is connected. To keep the editor running independently, start `node studio.cjs serve` first. Agents will join that session. Use `node studio.cjs serve open` to launch the default browser as well.

| MCP tool | Purpose |
| --- | --- |
| `guide` | Read the design review process and layer schema |
| `inspect` | Retrieve the current revision, brief, tokens and layers |
| `apply` | Commit a batch of edits against a known revision |
| `review` | Locate likely layout, interaction and readability issues |
| `snapshot` | Render a frame to PNG for visual critique |
| `contrast` | Estimate contrast behind text from a rendered frame |
| `undo` | Reverse the most recent shared change |

The two rendering tools use a local Chromium browser. Forma looks for Chrome, Chromium or Edge. Set `FORMA_BROWSER` to an absolute executable path for other installations. The editor, design operations and SVG export work without headless browser software.

## Local storage and access

The service listens on loopback only. The HTTP address serves the canvas. Agents use stdio. Local programs and connected clients can access the shared design without authentication. Use trusted clients and content. The process that starts the editor owns the session. When that process exits, undo history is cleared. Saved designs stay on disk.

Set `FORMA_PROJECT` to an absolute JSON file path outside the checkout to choose a different project. Use distinct `FORMA_PORT` values for simultaneous projects. Keep each project's port and path consistent across clients. Run `node studio.cjs config` again after changing these settings. Keep generated configuration private because it contains machine-specific paths.

## Work on the canvas

- Use **Forma → New document** for a clean file. Use **Export → Whole document** before switching projects. The running studio has one shared document. The first edit creates project.json next to the app. The server keeps up to 80 undo steps in memory. Restarting clears history. Leave project.json alone while running.
- Drag on empty canvas to select top-level objects. Shift-click layers for multiple selection. Group, align or create a component. Pick the component in the right panel with no selection to place an instance. Change Parent to move a layer into a frame. Rows and columns calculate child positions from padding, gap and order. Use the arrows in the inspector to reorder.
- Draw a frame with F, text with T, rectangle with R, ellipse with O and freehand path with P. Select with V, pan with Space and drag, zoom with pinch or Ctrl-wheel. Shift+1 fits the page. Tab hides both panels. Double-click text to edit. Select a layer and use Prototype to assign its destination. Play starts from the selected top-level object.
- **Coach** stores the brief, lists findings and measures contrast on a selected frame. Inspect the rendered result, revise it, and run the checks again. The sample illustrates a two-screen editorial flow. Travel data and generated landscapes are illustrative.
- **HTML Lab** runs self-contained pages with a source editor, responsive viewport controls and axe-core checks. Lab projects are browser-local. Export a page, then use the code icon on the canvas to embed it. Play to interact with the embedded page. Treat HTML as executable code. Only use trusted inputs. The iframe isolates scripts from the parent but is not a secure container for hostile code. Standalone HTML exports run outside that sandbox.
- Export uses the selected layer or first top-level frame. SVG and PNG preserve the drawn design. Use JSON for editable projects and interactive links. Embedded HTML requires live playback. For multiple HTML harnesses, run `node forma.mjs review.html one.html two.html` to bundle them with the Lab.

## Agent workflow

Give the agent this task instruction.

> Read Forma's guide and inspect the current design before editing. State the primary user action. Explore a second layout if the design direction is open. Use apply for atomic revisions, review the findings, render the affected frames, inspect the images and run contrast. Repair the most consequential issue and verify with a fresh render. Explain what changed, what remains uncertain and which states you checked.

| Command | Result |
| --- | --- |
| `node studio.cjs guide` | Design coaching and document schema |
| `node studio.cjs inspect` | Current nodes, brief, tokens and revision |
| `node studio.cjs apply edits.json` | Apply an operation batch with a matching revision |
| `node studio.cjs review` | Layout findings, links and critique questions |
| `node studio.cjs snapshot discover cover.png` | Render the example cover |
| `node studio.cjs contrast discover` | Estimate contrast under text on the cover |
| `node studio.cjs svg detail detail.svg` | Standalone vector export |
| `node studio.cjs undo 2` | Undo the most recent edit if revision is still 2 |

For example, save this as edits.json with the current revision from inspect.

```json
{"revision":1,"ops":[{"op":"set","id":"intro","props":{"text":"A ridge walk above the valleys of South Tyrol."}}]}
```

If another editor writes first, inspect again and reconcile the change. Undo is shared. The snapshot and contrast tools require Chrome, Chromium or Edge. Set FORMA_BROWSER to a Chromium executable if detection fails. Set FORMA_PORT consistently across processes to use another port.

## Scope and verification

This is a local design editor with a custom JSON format. It does not read .fig files, provide cloud multiplayer cursors, support arbitrary vector Boolean operations or produce production app code from drawings. Layout supports single-axis stacks. Rotation, text wrapping, clipping, grouping and constraints are simpler than a mature design suite. Text wrapping uses estimated widths. Check the rendered image before delivery.

Review is heuristic. Contrast compares text fill against sampled backgrounds underneath glyphs. It skips component instances, rotated text and unsupported colors. Overlaps, transparency, merged masks and gradients require manual review. It does not certify accessibility. Run keyboard, assistive technology and task-based testing on the working implementation.

The canvas uses Inter and Lucide. License files are included. The HTML Lab embeds these plus axe-core with notices in Lab.html.

## Development and licenses

Run `npm test` for the dependency-free tests. Set `FORMA_RENDER_TESTS=1` to include browser rendering. The CI workflow runs both on Windows, macOS and Linux. Tests use temporary projects and local ports.

The editor source is in `app.js`, `engine.js` and `pixel.js`. The CLI, loopback HTTP service and stdio adapter are in `studio.cjs`. The [design playbook](coach.md) and [document schema](schema.md) are available to agents through the guide tool. To rebuild the standalone Lab from [its sources](lab/), run `npm ci --ignore-scripts` and `npm run build:lab`.

Original code is available under the [MIT license](LICENSE). Bundled [Inter](Inter-LICENSE) and [Lucide](Lucide-LICENSE) assets retain their respective licenses. Lab.html includes the unmodified [axe-core 4.14.1](https://github.com/dequelabs/axe-core/tree/v4.14.1) library under MPL 2.0. The two alpine photographs are AI-generated illustrations. The mountain poster was generated procedurally.
