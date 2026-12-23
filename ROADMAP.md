# From design canvas to open design system

## An open-source design editor

The goal is an editable, self-hostable workspace where people and agents can complete the same design tasks. Keep MIT licensing, local operation, portable projects and recoverable updates as release requirements.

**Available in 1.7.** Local and hosted boards, permissioned team workspaces and native forms are in the editor. Agents can now run [Play through MCP](README.md#test-a-prototype-through-mcp), inspect actual screen state and screenshots and replay a failing flow after an edit. The [signup test](examples/signup.play.json) is an executable example.

**Remaining editor work.** Track these capabilities separately from design library coverage.

- Responsive layout and constraints. Test nested stacks, wrap, min/max, hug and fill across widths with long labels.
- Interactive components and variants. Preserve instance overrides through state changes, nested swaps and master updates.
- Vector and text editing. Cover editable Bézier handles, Boolean paths, mixed text runs and font fidelity across platforms.
- Live collaboration. Add presence and multi-cursor editing alongside current revisions, locks, permissions and per-author undo.
- Interchange and handoff. Validate round trips for open formats and document which layer properties survive. Include keyboard and accessibility checks in the prototype handoff.

## Design system foundation in 1.3

Forma ships editable token libraries, a versioned local catalog, five Essentials components, light and dark themes, CSS export and a working invitation example. Two projects can install independent copies. Start with the [library guide](.agents/skills/forma-library/SKILL.md) and [supported token types](schema.md#tokens-and-components). The browser tests exercise keyboard confirmation, error recovery and retry at phone and desktop widths.

The following milestones describe the broader goals. Open work includes wider token interchange, component state coverage, localization, screen reader verification, visual comparison and team review.

## Start with a task someone can finish

Make the first reference implementation a **team invitation flow**. Someone enters several addresses, chooses roles, corrects one invalid address, sends invitations, and retries a failed delivery without sending twice. A successful first release lets two independent agents design and implement that flow for two brands without either inventing a new component or losing another contributor's work.

The task puts important design decisions in view. Which information survives on a phone? How does keyboard focus return to an invalid row? Can the user see who received an invitation? What happens to already-entered information when the service fails?

## Milestones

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
