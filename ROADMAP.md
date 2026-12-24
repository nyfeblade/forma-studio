# Forma roadmap

## 1.20 · Require agreement across both presentation orders

[Concept ballots](schema.md#anonymous-concept-votes) hide identities through voting, flag disagreement and keep weak or unresolved sets out of refinement. Operators can enable fresh Codex sessions or a separate vision endpoint. The next check is whether independent people agree with those choices on varied briefs.

## 1.19 · Review concepts before refinement

[Concept review](schema.md#choose-or-reject-concepts) brings scoped screenshots into the comparison, detects translated groups and renamed templates, and requires the designer to challenge each complex option before choosing one or rejecting all. A private selection leaves the board untouched. [Regression tests](test/exploration.test.cjs) cover missing actions, conflicting evidence and isolated choices.

Open work includes blinded human evaluations across different briefs and checking false alarms on intentional repetition, sparse screens and expressive data displays.

## 1.18 · Comparing alternatives

[Private exploration](schema.md#compare-the-alternatives) connects content to layout experiments, checks structure separately at each width, and lets an agent replace a weak draft or branch a third one. Anonymous local ballots compare two private drafts in both orders. [Tests](test/exploration.test.cjs) cover similar designs, preserved alternatives, missing controls, revision conflicts and inconsistent votes.

Open work includes calibrating the comparisons on sparse screens, large repeated component sets and writing systems with different reading orders. Test whether people can choose more accurately and which alternatives they prefer without labels. A change in structure is evidence of exploration. It leaves those questions open.

## 1.17 · Editable art direction

`visual start` connects a real subject, controls, references and pins to two different ways of organizing a screen. Agents can [compose and inspect a private study](schema.md#private-art-studies) using the supplied identity, test the result on the actual board in private directions, and reuse the approved components. Artwork placement, distortion and the strongest contrast regions are reported by width. [Native study tests](test/creative.test.cjs) and the two-client MCP suite cover validation, scoping, proportional placement and commit.

Open questions include whether people prefer the result in blind comparisons, whether distinct briefs retain different identities, and whether a small illustration communicates enough without duplicating essential text. Additional media and non-product interactions need separate calibration.

## 1.16 · Private visual improvement

Agents can [specify intended hierarchy, inspect contrasting regions and test repairs](schema.md#private-improvements). The local reviewer studies spacing, competing focal points, repeated baselines and quiet bands in a reference. It suggests relationships to preserve and a design experiment. Deliberate exceptions are scoped to a review. Native edits are tested privately, with named findings tracked against the starting design at each width. A configured visual reviewer still checks both orders.

[Local fixtures](test/visual-intelligence.test.cjs) cover abstention, false alarms, locked and bound layers, reflow, overlapping text and regressions. The [MCP integration test](test/studio.test.cjs) exercises two clients and a saved reference through explicit commit. Human calibration remains open. Test a wider mix of real briefs with blind reviewers, including intentionally equal choices, quiet interfaces and illustration-led designs. Measure false positives and missed defects alongside task success.

## 1.15 · Visual critique and production comparison

**Released scope** — An agent or designer can put an implemented screen, an editable Forma frame and a chosen reference at the same width. The [comparison guide](schema.md#compare-and-pin) covers saved captures, private drafts, a live Play state and a [local preview adapter](examples/app-capture.cjs). Compare screens includes overlay, change map and linked evidence. The reviewer checks near-alignment, type hierarchy and repeated panels, and traces prominent reference colors into frame fills. Agents see evidence and possible repairs alongside the renders. Blind review still checks both orders.

**How to verify** — Introduce a heading offset, a changed action fill and a different amount style. Capture at 390 and 1440 px. Check the identified regions, correct the implementation and repeat with the same content, fonts, scroll and state. Preserve the unedited frame. The [measurement tests](test/comparison-review.test.cjs) and [MCP and browser tests](test/studio.test.cjs) cover these mechanisms, including changes that should stay unclassified.

**Limits** — Similar pixels cannot establish good art direction. The review uses heuristics and bounded samples. A screenshot cannot establish computed CSS, behavior or accessibility. Captures can differ across operating systems, browsers, fonts and device scales. Authenticated and dynamic flows need an operator-owned test fixture or an authorized screenshot. The reviewer does not silently repair code, write preferences or change the board.

## Next work in release order

These are proposals. Each milestone should ship independently, with a migration and rollback test for any stored data. Preserve local operation, self-hosting, team permissions, per-author history and concurrent edits. Make measurement and fixture formats public. Keep private captures, preferences and credentials out of public examples and design exports.

| Priority | What to build | Release check |
| --- | --- | --- |
| 1 · Visual calibration | Validate hierarchy estimates against human first impressions. Expand targeted experiments for nested components and responsive roles. Keep both-order checks and allow abstention. | Run unrelated briefs with known regressions and intentional exceptions. Report missed issues, false positives and order reversals. Blind human reviewers should find suggested revisions improve the intended task. |
| 2 · Production fidelity | Load licensed project fonts with resolved weight and fallback diagnostics. Compare computed styles and wrapping with browser output, including blur, masks and blending. Capture breakpoint edges, dynamic regions and state manifests. | Run the same fixture with a missing font, incorrect spacing, a changed effect and a narrow wrapping bug. Identify the responsible property or disclose uncertainty. Verify across engines, zoom levels and platforms. |
| 3 · Design memory | Build on board pins and decision history with opt-in personal and team preferences. Preserve the decision, provenance, exception, scope and retirement. Surface conflicts and allow review, export and deletion. | A second agent reopens two authorized projects and explains which choice applies. Rejected, retired and inaccessible sources stay absent. A human can override a preference without erasing its history. |
| 4 · Design-to-code synchronization | Import component definitions, properties, variants and states through adapters. Map tokens and instances to code, compare versions, and list every affected screen. Propose a patch in either direction with an explicit approval step. | Change one shared control in a test repository. List each affected state and screen, preserve local overrides, preview a correction, reject a stale patch and demonstrate targeted rollback. |
| 5 · Autonomous QA | Extend saved Play decisions into multi-step product journeys. Discover missing loading, empty, error and recovery states. Exercise content extremes and relevant breakpoints. Repair authorized defects in isolated drafts and rerun the failing step and adjacent flows. | Break a checkout midway through a retry. Show before and after, retain input, avoid duplicate submission and detect a second regression on a short phone. Never merge over concurrent work or use a real transaction. |
| 6 · Motion design | Expand matching-layer transitions with a scrubbable timeline, custom easing, springs, shared elements across overlays and interruption previews. Support reduced motion throughout. | Scrub, reverse and interrupt a detail transition, including during resize. Confirm focus, scroll and final state in Play and the implementation. Have motion-sensitive participants evaluate the alternative. |
| 7 · Human editor | Improve pan, zoom, selection and typing on large boards. Add precise vector and typography controls, clearer collaboration and version differences, and comments pinned to the exact interactive state. | Benchmark frame times and input latency on a large multi-agent board. Have designers edit a curve and type, annotate a live state, find a teammate’s change and restore only their own edit. Reopen after a simulated interruption with no lost work. |

Performance, accessibility checks and data integrity apply to every milestone. The final editor milestone covers deeper interaction and collaboration work. See the [human evaluation plan](docs/evaluation.md) and the [coverage matrix](PARITY.md).

## Earlier design-system milestones

See [the coverage matrix](PARITY.md) for remaining editor gaps, [the MCP checklist](AGENT-TOOLS.md) for all agent tools and [the evaluation plan](docs/evaluation.md) for manual testing.

Forma ships the following workflows in the MIT-licensed local application and self-hosted server. This tracker distinguishes implemented capabilities from evaluations that still require participants. See [the evaluation guide](docs/evaluation.md) for the remaining checks.

| Editor capability | Available now | Reproduction |
| --- | --- | --- |
| Library lifecycle | Inherited modes, local overrides, release previews, conflict detection and reversible updates | [System tests](test/system.test.cjs) |
| Design inspection | Dev tab, dimensions, CSS, notes, mappings and changed-since-review status | [Two-agent tests](test/studio.test.cjs) |
| Prototype logic | Trigger rules, calculations, gestures, matching-layer transitions and scripted tests | [Cart replay](examples/cart.play.json) |
| Responsive layout | Row, column and grid, wrapping, hug and fill, min/max, grow, alignment, absolute positioning, pins and breakpoints | [Travel board](responsive.json) and [live Play resize test](examples/responsive.play.json) |
| Interactive components | State-driven variants, nested swaps, shared text slots, reflowing masters and portable dependencies | [Variant and package tests](test/layout.test.cjs) |
| Paths and typography | Draggable Bézier anchors and handles, four Boolean operations, mixed ranges, signed tracking and real variable Inter weights | [Editor tests](test/studio.test.cjs) and [font tests](test/system.test.cjs) |
| Collaboration | Live cursors and selections, independent agent sessions, reservations, role checks, per-author history, alternative drafts and targeted revert | [Team workflow](.agents/skills/forma-team/SKILL.md) |
| Handoff | Editable Forma JSON and library packages, a documented token subset, static SVG, HTML and PNG, keyboard order and axe checks | [Interchange guarantees and limits](docs/evaluation.md#interchange) |

## Design-system milestones

| Milestone | Implementation | Verification boundary |
| --- | --- | --- |
| Portable tokens | Aliases, light and dark, typography, motion, focus, border, gradient, shadow and CSS | [Token fixtures and round-trip tests](test/system.test.cjs) cover supported types |
| Components with behavior | Button, Text field, Select, Dialog and Status message in the Essentials library and [invitation flow](invite.html) | Automated checks cover keyboard, retries, long German copy, Arabic RTL, zoom, reduced motion and a [second brand](examples/forest.tokens.json). Screen reader checks remain open |
| Shared previews | Library preview and offline `npm run compare` | [42 state and theme comparisons](https://nyfeblade.github.io/forma-studio/component-comparison.html) and [measured differences](docs/component-comparison.json). Review visual intent separately |
| Reviewable proposals | Goal, owner, base, affected frames, criteria, rationale, references, impact, previews, accept and revert | [Two-client acceptance test](test/studio.test.cjs) verifies preservation of competing drafts and later work |
| Decision history | Searchable accepted evidence with context, exceptions, counterexamples and retirement | [Proposal tool](schema.md#proposals-and-decisions) keeps evidence on its board and out of design exports |

## Remaining evaluation

Run screen reader sessions on supported platforms. Have native speakers review translations and focus order. Compare real projects on each operating system for font fallback and visual fidelity. Run the blinded study below with multiple agent clients. No automated result establishes accessibility conformance, usability improvements or full feature equivalence with another editor.

## Start with a task someone can finish

Make the first reference implementation a **team invitation flow**. Someone enters several addresses, chooses roles, corrects one invalid address, sends invitations, and retries a failed delivery without sending twice. A successful first release lets two independent agents design and implement that flow for two brands without either inventing a new component or losing another contributor's work.

The task puts important design decisions in view. Which information survives on a phone? How does keyboard focus return to an invalid row? Can the user see who received an invitation? What happens to already-entered information when the service fails?

## Milestone acceptance criteria

1. **Portable design tokens.** Define a versioned JSON format compatible with the Design Tokens Community Group format. Preserve aliases from primitives to semantic roles and component values. Support color, typography, spacing, radius, focus rings and motion. Start with CSS custom properties and a framework-independent example. Test importing, editing and re-exporting both light and dark themes. An unresolved alias should point to the offending token.
2. **Components with behavior.** Start with Button, Text field, Select, Dialog and Status message. Each entry needs an editable canvas component, working HTML, keyboard behavior, supported states, content guidance and examples of misuse. Give agents a way to discover when to use each component and which alternatives exist. A component is ready when its examples work with long labels, narrow layouts, zoom, keyboard navigation, reduced motion and assistive technology.
3. **A shared preview and test suite.** Render a named component state in the canvas and in the browser with the same tokens and content. Show side-by-side results and highlight unintended differences. Exercise empty, loading, partial failure, retry and success. Verify behavior separately from pixels. Publish fixtures and results so a contributor can reproduce them locally without an API key.
4. **Reviewable agent proposals.** Give each task a goal, owner, base revision, affected frames and acceptance criteria. Let contributors propose alternative drafts. Show changed tokens, affected instances, desktop and mobile renders, reference IDs and the reason for each major decision. Merge only the accepted changes. Preserve other drafts and offer a targeted revert. Shared-component changes need a preview of every affected use.
5. **Learn from decisions.** Link each approved design choice to its evidence, context and exceptions. For example, “Keep the role visible on every row because a bulk action can grant access.” Surface the guidance on similar tasks, allow maintainers to retire it and check it against counterexamples. Store reference IDs separately from distributed assets. Never promote a captured site into a public template automatically.

## How to tell whether Forma helps

Run the same brief with and without the bundled skills. Use multiple agent clients and blinded human review. Publish the brief, starting project, instructions, screenshots and failures with rights-cleared assets. Track whether people complete the task, recover from errors, understand permissions and navigate by keyboard. Record unresolved issues, token reuse, conflicting edits and time to a verified revision. Inspect the weakest examples before expanding the library.

Acceptance for the invitation example includes all of the following.

- All valid recipients and role choices survive validation and network failures. Retry sends only failed invitations.
- A keyboard user can finish the flow. Focus remains visible, errors identify the affected field and status is announced. A human verifies these behaviors with assistive technology.
- Phone and desktop layouts use the same semantics. The brand can be changed by swapping token files. Examples include long translations and right-to-left text.
- A second agent can explain a design decision from saved evidence. A third can reproduce the implementation from public artifacts without access to private screenshots.
- An older project upgrades, reopens and restores with identical content, references and links. No private data enters a public export.

## Open development

Keep the document schema, tests, examples and migration fixtures in the repository. Publish versioned releases with compatibility notes, an upgrade path and a rollback exercise. Use a short public proposal for format or interaction changes. Invite small contributions such as a keyboard regression test, an alternative theme, a localization fixture or a clearer failure message. Each should improve a real task.

## Further evaluation ideas from 1.12

The 1.12 milestone adds targeted review guidance to the six existing skills, reference regions and supersession, private composition trials, matched Play comparisons, saved assertions with per-step baseline previews, responsive width scans and layer preflight. The following are evaluation candidates. Existing tools provide partial evidence for some of them.

- **Reference precision** — region-level type and grid estimates, licensed project font matching and fallback detection, hierarchy thumbnails, optical alignment overlays, volatile masks and semantic visual differences. Evaluate isolated density and motion alternatives against curated project crops.
- **Behavior** — state coverage and exceptions, repeatable content stress fixtures, focus and scroll timelines, interruption simulation, motion scrubbing, journeys traced from real steps, semantic comparisons against the implementation and customer comprehension checks.
- **Implementation** — bulk project variant comparisons, component-to-code mappings, token drift both ways, reproducible redacted capture manifests, cross-revision diagnostic deltas and deep links from comments into replay evidence.
- **Evaluation** — compare anonymous revisions on a matched task. Measure task completion and recovery separately from preference. Repeat the same task, references and viewport with and without targeted review. Count only confirmed useful corrections and track time and missed defects. An independent human must verify usability, keyboard and screen-reader behavior.
