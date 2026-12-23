# Making a change, step by step

Read [philosophy.md](philosophy.md) first. A change that adds a dependency, a build step, a second writer or company specifics in the core is not accepted, however small.

1. **Understand the flow.** Read the code the change touches end to end: the route in `write()` or `read()` of `core/boards.js` (or in `core/server.js`, those of the app), the `clean*`/`check*` functions of `core/rules.js` it uses, and the part of `core/page/index.html` that calls it. For the MCP, `mcp/atalaya-mcp.js` only maps tools to HTTP calls.
2. **Decide where it goes.**
   - Generic for any board → core (`core/`, and an MCP tool if agents need it).
   - Specific to a team, tool or company → extension or package ([extensions.md](extensions.md)), never the core.
   - New card or epic field: add it to `CARD_DEFAULTS`/`EPIC_DEFAULTS` (old boards get it in `upgrade`), clean it in `cleanCard`/`cleanEpic`, export it in `MD_CARD_FIELDS` if it belongs in Markdown, and document it in [data-and-api.md](data-and-api.md) and [markdown-format.md](markdown-format.md).
3. **Test first.** Add the test in `test/` (`api.test.js` for the API, `import-export.test.js` for formats, `server.test.js` for serving and security, `mcp.test.js` for the MCP, `extensions.test.js` for the extension contract) or next to the extension (`extensions/<name>/<name>.test.js`). Each suite starts its own server on a free port with a temp data folder. Run it and see it fail.
4. **Minimum code.** Follow the style around it: small functions, `httpError(message, status)` for errors (messages in English; if the page can show it, add its Spanish text to `TEXTS.es.server`), every board write as `touch(board, changes, kind, id)` before changing and `commit(board, changes)` after. Never write a board file in another way.
5. **Page texts** go to `TEXTS` in Spanish and English. No `prompt`/`confirm`: use `ask()`. Page logic with a decision in it goes to `core/page/logic.js` (pure functions, tested in `test/page.test.js`); `index.html` only draws and wires events. Purely visual changes are checked in a browser at 1900, 1100 and 375 px, light and dark, and every change of the page passes `node dev/a11y.js` ([accessibility.md](accessibility.md)). Icons come from `core/page/icons.js` (`icon(name)`, or `data-i` in the HTML).
6. **Green.** `node --test "**/*.test.js"` from the repo root, all of it (core and extensions), and `npm run types`. Types are JSDoc comments and never change what runs: write one when the checker asks or when it says something the names do not.
7. **Try it.** `node dev/demo.js` (port 6439, example data in `$TEMP/atalaya-demo-<port>`, emptied on start and deleted with Ctrl+C; `--package <folder>` adds a board seeded from a package) and the page in a browser; for the MCP, `ATALAYA_URL=http://127.0.0.1:6439`. Never against the user's real `~/.atalaya`.
8. **Walkthrough.** Does the change add, change or remove something a person sees? Then update `dev/screens.js`: one entry per view, dialog, menu or state, in the group where the user would look for it, and its line in `BRIEFS`: what to look at or try there, in Spanish and in one or two lines (a test asks for it). Open it with `node dev/review.js` and check that it shows what its name says. The accessibility check uses the same list, so a screen left out is not checked by anyone.
9. **Docs.** Update `docs/ia/` if the API, the data, the formats or the MCP tools changed. Keep `AGENTS.md` short.

Never commit, push or publish for the user unless they ask: they own the git history.
