# Contributing to Forma

Pick a user task that is hard to complete or a design decision that agents regularly get wrong. Small fixes, examples, interaction tests and improvements to the [skills](.agents/skills) are welcome. [The roadmap](ROADMAP.md) lists larger proposals.

## Local checks

Use Node.js 20 or newer and a local Chrome, Chromium or Edge installation. Install with `npm ci --ignore-scripts`. Run `npm test` for the core suite. Set `FORMA_RENDER_TESTS=1` in the environment and run `npm test` again for browser rendering, URL capture and reference comparisons. Browser tests use a temporary local site. When editing HTML Lab, change the files in lab/ and run `npm run build:lab` to refresh Lab.html.

For manual checks use a throwaway `FORMA_PROJECT` file and a distinct `FORMA_PORT`. Start `node studio.cjs serve`. Connect MCP clients with the same settings. Keep real projects, downloaded backups, screenshots of private sites and local credentials out of commits.

## Pull requests

- Describe the task, how to reproduce the issue and what improved. Add a test that fails before the fix where possible.
- For UI changes show narrow and wide renders with shareable data. Describe keyboard behavior, failure states and any checks still needed.
- For document or storage changes, test an older project with references. Include an interrupted write and recovery. Preserve unrelated fields. Explain the migration and rollback path.
- For MCP changes, document arguments and errors in the schema and relevant skills. Exercise two independent clients when writes can overlap.
- For a new asset, include its source and license. Use original or permissively licensed fixtures.

Original contributions use the project’s [MIT license](LICENSE). Discuss incompatible schema or tool changes in an issue before relying on them across clients.
