# Forma 1.8 evaluation and handoff

## Reproduce a real task

Use a fresh checkout, Node 20 or newer, `npm ci --ignore-scripts` and a local Chrome, Edge or Chromium. Start a disposable workspace with its own FORMA_PROJECT, FORMA_LIBRARY_DIR and FORMA_PORT. Use the same settings for each stdio client. Never use a live project for the experiment.

**Brief for both teams.** Invite two people to a workspace. The first may view and the second may edit. Keep the role visible during correction and confirmation. Deliberately mistype the second address, correct it, submit, then recover from a simulated partial delivery failure. Confirm exactly one retry and two successful recipients. The example sends no email.

1. Start from a blank board and the [Essentials kit](../essentials.json). Give each team an independent board and the same time limit. Use the default brand and a copy of the kit with themes.light replaced by [Forest](../examples/forest.tokens.json). Preserve semantic paths and aliases. The fixture assets are included in the repository. Do not use private references.
2. Run the brief with two independent MCP clients. Assign the interaction design and component review separately. Repeat with and without the bundled skills, reversing the order between teams. Preserve each alternative as a proposal. Ask a third contributor to rebuild it from public inputs and explain the reason for one decision.
3. To run the reference implementation, export Essentials with `library` action export, format html, name essentials. For the other brand supply the modified bundle. Save the returned data as HTML and open it locally. Choose English, German or Arabic. Check long labels at 320 px, a larger desktop, 200% zoom and reduced motion. Verify both themes.
4. Run `npm run compare` and inspect the resulting HTML beside the [recorded measurements](component-comparison.json). The script uses the same bundled font, content and theme for native samples and SVG. It highlights per-channel deltas above 24. It cannot distinguish acceptable platform differences from design defects. In the release sample, visible differences include the native dropdown indicator, control padding, text baselines and focus rings. Hidden dialogs and empty status messages are expected to be blank.
5. Run `npm test` with FORMA_RENDER_TESTS=1. The suite exercises failed delivery, role retention, keyboard interaction, draft conflicts, a private two-client handoff, recovery and export boundaries. To check live responsive state, create a board using template responsive and replay [the resize test](../examples/responsive.play.json). Compare the three logical widths and inspect a screenshot after any failing step.

## Open human checks

No user study or screen reader session is implied by the test results. Record the browser, operating system, assistive technology, language and zoom for every run. Use fictional names and addresses.

- With VoiceOver, NVDA and an available Linux screen reader, check accessible names, per-row error association, dialog announcement and containment, focus after Escape, sending and partial-failure announcements, and the final recipient count. Verify once by keyboard alone and once with speech. Include Enter on a field, visible focus and a return to the failed row.
- Ask native speakers to check long German phrases, Arabic reading order, mixed-direction addresses and role meanings. Compare the same weights and wrapping across operating systems with and without local fallback fonts.
- Give reviewers randomized, anonymous builds. Hide the tool condition and author. Record completion, recovery without prompting, role comprehension, duplicate deliveries, keyboard blocks, unresolved defects, unexpected changes to other work, token reuse and minutes to a verified revision. Retain failures and counterexamples alongside successes. Publish only consented and sanitized evidence.

## Interchange

| Transfer | Preserved | Limits |
| --- | --- | --- |
| Full project backup and saved versions | Pages, IDs, assets, layers, library bindings, private references, comment threads, installed library baselines, handoffs and draft records | Keep private. Back up the workspace and history directory together for undo |
| Design-only JSON | Editable hierarchy, layout rules, variants, interactions, used shared images and styles | Excludes proposals, evidence, references, comments, handoffs, release baselines, presence and undo |
| Forma library v1 | Token trees, themes, aliases, nested masters, swaps, variant dependencies, text slots, paths and styles | IDs are namespaced on installation. No project links, HTML or images |
| Token JSON and CSS | Supported typed values and group aliases in JSON, browser properties in CSS | JSON is editable. CSS is one-way. Composite values may resolve nested aliases. Unsupported token types are rejected |
| SVG, static HTML and PNG | One computed layout, text weights and visual styling where supported | No automatic round trip for constraints or application logic. Font fallback and complex filters can differ. PNG is rasterized |

## Update and rollback exercise

Before switching versions, save a checkpoint, close clients and preserve a separate copy of the project and history. Follow the [update guide](../README.md#update-without-losing-projects). Reopen and compare node IDs, counts, frame links, reference sources and notes. Use the restore command to recover a saved version into a new file and compare it to the original. Keep a newer project separate when rolling back the executable. Older clients may ignore layout and review metadata. The automated [storage tests](../test/storage.test.cjs) cover legacy upgrade, interrupted writes, competing editors and recovery.
