---
name: forma-team
description: Coordinate multiple MCP clients editing the same Forma Studio project. Use to split frame ownership, avoid duplicate reference work, resolve edit conflicts and hand off revisions between agents.
---

# Coordinate work on a shared Forma canvas

For a hosted team, use the configured HTTPS server and your own FORMA_TOKEN_FILE with the local stdio adapter. Keep the key private. Check access with inspect and collaborate. The authenticated account owns its edits. A viewer can review and export only. Never switch to an empty local project after a connection failure.

For desktop work, use one local studio per project, with one stdio connection per agent. For a long session, start `node studio.cjs serve` before attaching clients so the shared history survives an agent exit. All clients need the same project path and port. Use a different stable FORMA_AGENT_ID for each author to resume personal undo and redo across restarts. Only recent history is reconstructed. Use checkpoint before broad edits. Respect locked pages and coordinate before unlocking. Read unresolved comments for your target frame.

- Before major changes or a handoff, use `checkpoint` with the latest revision to keep a complete project version. Include the version ID in the handoff. An on-disk conflict requires reopening and reconciling the current file. Preserve the existing project and its history when updating Forma.
- Call `collaborate` with a short name and task to see active agents, reservations and recent changes. Inspect the design before choosing a scope. Agree on the owner of shared color tokens, masters and brief changes. These may affect other frames.
- For sustained edits call `collaborate` with `{"action":"claim","frame":"discover","name":"Cover","task":"Refine reading order"}`, substituting your own ID and role. Reservations cover nested layers and last ten minutes. Renew with the same claim if needed. A blocked claim means another agent owns an overlapping frame. Choose independent work or coordinate a handoff. Reading, reviewing and collecting references can continue.
- Use `references` to find existing material before capturing a URL. Share reference IDs. Two captures may run concurrently. Search for the saved URL before retrying after a timeout.
- Use the latest observed revision for `apply`. Batches are atomic. Non-overlapping changes can merge. If the response says merged, re-inspect relevant frames before relying on assumptions about them. On conflict, inspect again and rebuild only the affected operations. Do not blindly substitute a newer revision. Avoid general undo to repair another session's edits.
- Use `snapshot` and `review` to check the combined result. Report affected IDs, saved reference IDs, verified revision and remaining dependencies. Call `collaborate` with `{"action":"release","frame":"discover","task":""}` when finished or blocked. Releasing without a frame frees all your reservations.
