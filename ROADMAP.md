# From design canvas to open design system

## Release status for 1.9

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

## Evidence-led review

The 1.12 milestone adds targeted review guidance to the six existing skills, reference regions and supersession, private composition trials, matched Play comparisons, saved assertions with per-step baseline previews, responsive width scans and layer preflight. The following are evaluation candidates. Existing tools provide partial evidence for some of them.

- **Reference precision** — region-level type and grid estimates, licensed project font matching and fallback detection, hierarchy thumbnails, optical alignment overlays, volatile masks and semantic visual differences. Evaluate isolated density and motion alternatives against curated project crops.
- **Behavior** — state coverage and exceptions, repeatable content stress fixtures, focus and scroll timelines, interruption simulation, motion scrubbing, journeys traced from real steps, semantic comparisons against the implementation and customer comprehension checks.
- **Implementation** — bulk project variant comparisons, component-to-code mappings, token drift both ways, reproducible redacted capture manifests, cross-revision diagnostic deltas and deep links from comments into replay evidence.
- **Evaluation** — compare anonymous revisions on a matched task. Measure task completion and recovery separately from preference. Repeat the same task, references and viewport with and without targeted review. Count only confirmed useful corrections and track time and missed defects. An independent human must verify usability, keyboard and screen-reader behavior.
