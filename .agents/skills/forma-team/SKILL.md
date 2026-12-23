---
name: forma-team
description: Coordinate multiple MCP clients editing the same Forma Studio project. Use to split frame ownership, avoid duplicate reference work, resolve edit conflicts and hand off revisions between agents.
---

# Coordinate work on a shared Forma canvas

Leave a compact handoff with revision, relevant frames, accepted choices, rejected choices, exceptions, reference and pin IDs, decision tests and evidence. On taking over, check this record against the latest active pins and superseded sources before reusing it.

Read the workflow returned by `inspect`. Its guard warns about viewer access, page locks and competing frame reservations. Recheck live status with collaborate before editing. Use guide topic start to recall the connection workflow.

For a hosted team, use the configured HTTPS server and your own FORMA_TOKEN_FILE with the local stdio adapter. Keep the key private. Call boards with `{"action":"list"}`. Choose the requested project and board, check the effective role and open it with `{"action":"open","board":"BOARD_ID"}`. Use inspect and collaborate after switching. A switch releases old claims. Confirm boardId before edits. Include the project and board ID in handoffs because layer IDs and revisions can repeat across boards. Use the directory revision for board creation and the board revision for artwork. Ask a team admin for missing access. Keep private references and library content on their source board unless the user requests a transfer. The authenticated account owns its edits. A viewer can review and export only. Never switch to an empty local project after a connection failure.

For desktop work, use one local studio per workspace, with one stdio connection per agent. Call boards with action list, open the target board, then inspect and confirm boardId. Keep each connection scoped to its own task. A new board is separate from the active one. Only create one when requested. Include project and board IDs in handoffs. For a long session, start `node studio.cjs serve` before attaching clients so the shared history survives an agent exit. All clients in one local workspace share a root file path and port. Set FORMA_BOARD_ID to choose a starting board. Use a different stable FORMA_AGENT_ID for each author to resume personal undo and redo across restarts. Only recent history is reconstructed. Use checkpoint before broad edits. Respect locked pages and coordinate before unlocking. Read unresolved comments for your target frame.

- Before major changes or a handoff, use `checkpoint` with the latest revision to keep a complete project version. Include the version ID in the handoff. An on-disk conflict requires reopening and reconciling the current file. Preserve the existing project and its history when updating Forma.
- Call `collaborate` with a short name and task to see active agents, reservations and recent changes. Inspect the design before choosing a scope. Agree on the owner of shared color tokens, masters and brief changes. These may affect other frames.
- For sustained edits call `collaborate` with `{"action":"claim","frame":"discover","name":"Cover","task":"Refine reading order"}`, substituting your own ID and role. Reservations cover nested layers and last ten minutes. Renew with the same claim if needed. A blocked claim means another agent owns an overlapping frame. Choose independent work or coordinate a handoff. Reading, reviewing and collecting references can continue.
- Use `references` to find existing material before capturing a URL. Share reference IDs. Two captures may run concurrently. Search for the saved URL before retrying after a timeout.
- Use the latest observed revision for `apply`. Batches are atomic. Non-overlapping changes can merge. If the response says merged, re-inspect relevant frames before relying on assumptions about them. On conflict, inspect again and rebuild only the affected operations. Do not blindly substitute a newer revision. Avoid general undo to repair another session's edits.
- Use `snapshot` and `review` to check the combined result. Report affected IDs, saved reference IDs, verified revision and remaining dependencies. Call `collaborate` with `{"action":"release","frame":"discover","task":""}` when finished or blocked. Releasing without a frame frees all your reservations.

## Compare alternatives

- Read accepted decisions with `proposals` action guidance. Filter by frame or query. A record is evidence for its own context. Check exceptions and counterexamples before reuse.
- Use action create with the current revision, goal, reason, a nonempty frames array, a nonempty criteria array and ops. Owner and references are optional. Store reference IDs only. Re-inspect after each draft since it advances the board revision. Avoid unrelated changes in a proposal.
- Use inspect with the proposal ID to review changed fields, tokens and affected instances. Use preview for each affected frame and shared use at phone and desktop sizes. Ask for a decision if approval is outside your assigned scope. On authorized acceptance send accept with the latest revision and evidence. Review any newly affected uses before acknowledging confirmImpact.
- Record counterexamples with action counterexample and evidence. A maintainer can retire guidance with a reason. Revert targets the accepted changes. Resolve a conflict by rereading the board and proposing a smaller change.
- To indicate a precise location, use `collaborate` action cursor with page, x, y and selection IDs. Let it expire after pointing something out. A pointer does not claim the frame.

## Close the loop

Read existing comment threads. Use comments action reply with the comment ID, revision and text to add evidence. Resolve only verified issues. Inspect handoff status for the frame. If the design changed after review, compare with the checkpoint ID, describe changed layers and ask the responsible reviewer to recheck before marking ready. Keep credentials and personal data out of source paths and usage examples.
