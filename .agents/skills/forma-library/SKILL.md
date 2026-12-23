---
name: forma-library
description: Use, create and share reusable Forma component libraries, typed design tokens, themes and CSS across projects. Use for component discovery, token bindings, library versions and design handoff.
---

# Reuse a design system in Forma

Before drawing a new component, search the installed masters and variants by purpose, state and size. Preview the closest match with real content. Explain why it fits or identify the specific missing state or constraint. Preserve approved component styling.

On connection, call `inspect` and confirm the intended `boardId`. If a board needs selecting, use `boards` list and open, then inspect again. Pass a frame ID as `frame` for focused guidance. Read workflow tips and choose relevant suggestions. Identical layer IDs can occur in different boards.

Start with `inspect`, `collaborate` and `library` with `{"action":"list"}`. Check which sets are installed and whether another contributor owns the tokens. Use `comments` for the target frame. Checkpoint before a broad theme or library change.

## Choose and place a component

1. Inspect the catalog with `{"action":"inspect","name":"essentials","version":"1.0.0"}`. Read each component's purpose, alternatives, states and keyboard behavior. Choose the smallest component that supports the task. Inspect an installed set using its namespace instead of name.
2. If needed, install with `{"action":"install","name":"essentials","version":"1.0.0","namespace":"ui","revision":1}`. Substitute the live revision. Keep existing namespaces intact. The result lists master IDs. A new version can coexist under another namespace.
3. For a frame called form, call library with `{"action":"place","component":"ui_button","parent":"form","slots":{"label":"Invite team"},"x":24,"y":120,"revision":2}`. Use an instance for repeated controls. Edit a master only when a change should affect every instance.
4. Use apply to bind layers with `{"op":"set","id":"title","props":{"bindings":{"typography":"ui.type.title","fill":"ui.color.text"}}}`. Merge existing bindings before writing. Prefer semantic roles and keep token aliases intact. Use `{"op":"theme","namespace":"ui","theme":"dark"}` to switch themes. Inspect all affected frames. For a master shared across pages, coordinate with each owner first.

## Share and verify

Use library export to inspect the exact package. Choose namespace for an installed set, or componentIds for local masters. Exports can contain the text of those masters. Remove identifying copy before publishing. Use `{"action":"publish","namespace":"ui","name":"fieldkit","version":"1.0.0","revision":3}` with the current revision to save an immutable local copy. A second project on this machine can list and install it. On another machine, pass the exported library as bundle to install.

Export tokens once per theme for DTCG JSON, css for all themes and html for the working Essentials example. Use guide topic schema for the supported types. Compare snapshots at scale 2 in both themes. Review long labels, keyboard focus, error states and motion in the working example. Report which version, instances, states and widths you verified. State any limitations of static artwork.

## Verify states and reuse

Inspect an Essentials component's guide and states, then call `library` with `{"action":"preview","component":"field","state":"invalid","theme":"dark"}`. Compare the returned SVG and HTML with the same text slots. Run `npm run compare` in the checkout for every state. Inspect focus, truncation and native control differences. Verify behavior separately using the invitation example, including its German and Arabic options and a second brand token tree.

For interactive instances, map states to master IDs with variants and connect variantKey to a Play variable. Match text layers by slot across masters. Map nested instance IDs to replacement master IDs with swaps. Export, install under a fresh namespace and test a state change there. Check effects and motion using the binding and interchange limits in the schema.

## Review a release

Use a modes map such as `{"ui":"dark"}` on a frame to check theme inheritance, overrides and nested instances alongside another theme. Use library action updates, then planUpdate with namespace and version. Check local edits, conflicts and affected frames. Keep a checkpoint. Use update with the latest revision only for an authorized upgrade. Reinspect affected instances, compare screenshots in each mode and verify interactive states. If the installed baseline is unavailable or the merge conflicts, preserve the original copy.
