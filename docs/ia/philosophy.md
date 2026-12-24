# Philosophy and rules that must not break

Atalaya is a Kanban board that one person runs on their own machine, and that people and AI agents edit at the same time. It stays small so anyone (or any agent) can read all of it and change it safely.

## Principles

- **Small and boring.** One server, one page, one MCP file. Plain JS, no framework, no build, no dependencies: `node core/server.js` is the whole install. Before adding code, check whether the standard library, the browser or the existing code already does it.
- **The server is the only writer.** The page, the MCP server and any script are clients of the HTTP API. Nobody else writes `~/.atalaya/`. This is what makes the history, the versions and the live refresh trustworthy.
- **Nothing is lost.** Every write is a history entry with the state before and after; the last own changes can be undone and redone; a stale write is refused (409) instead of overwriting; deleting a board moves it to `deleted/`; an import never deletes; each board that changes gets one copy a day (the last 7), which the user can turn off. A damaged file never takes the rest with it: an unreadable board is set aside and said, an unreadable history line is skipped.
- **Data, not code.** Columns, roles, catalogs (types, sizes, validations) are board data the user edits. Code finds columns by **role**, never by name.
- **Generic core.** The core knows nothing about a team, a company or a tool (git hosts, ticket systems, time tracking). Those are extensions and packages ([extensions.md](extensions.md)): generic ones live in `extensions/`, anything company specific in a package outside this repo.
- **Local and private.** Listens on `127.0.0.1` only, refuses non-local `Host` headers, asks for the key of the data folder (another account of the computer and a container get to the port, but not to the file), sends no CORS headers, accepts writes only as JSON (so another web page cannot write). The data folder must not be versionable. It goes to the internet only for what the user turns on (updates, an extension), and sends nothing of theirs.
- **Readable by people and agents.** The Markdown export is the human and AI format; the JSON export is the exact copy. Both import back with a preview.

## Rules that must not break

| Rule | Where it is enforced |
|---|---|
| No dependencies, no build step | Review: no `package.json` dependencies, no bundler. TypeScript only checks, from `dev/types/`, and Playwright only tests, from `dev/prerelease/` |
| The rules of the board touch neither the disk nor the network: the server and the demo of the web run the same code | `core/rules.js`, `core/boards.js`; `web/web.test.js` runs them without a server |
| Only the server writes the data | `core/server.js` (`diskStore`) and `commit` in `core/boards.js`; MCP and page use HTTP |
| Only one server per data folder | `lockData` in `core/server.js`; `test/server.test.js` |
| Every board write goes through `touch` + `commit` | `core/rules.js`, `core/boards.js`; tests check history and versions |
| Card and epic writes with an old `version` get 409 with the current one | `checkVersion` in `PATCH` and `DELETE` of cards and epics |
| `127.0.0.1`, local `Host`, no CORS, JSON writes (415) | `createServer` |
| Nothing without the key, and the key only to who proves to have it | `app/key.js`, `createServer`; `test/key.test.js` |
| The page only runs its own code and asks nothing outside | `content-security-policy` in `createServer`; `test/server.test.js` |
| Data outside any git repo that does not ignore it | `isVersionable` at start |
| No company specifics in `core/` or `mcp/` | Review |
| Page never uses `prompt`/`confirm`; uses `ask()` | `core/page/index.html` (automated browsers can drive it) |
| Page texts in `TEXTS`, Spanish and English | `core/page/index.html` |
| What the user chooses on the page (a new preference too) goes in `prefs` + `savePrefs()`, never only in the browser | `core/page/index.html`; `test/api.test.js` |
| Atalaya starts with a double click, without installing anything or being administrator: no dependency, no build, nothing that needs elevation | `app/launch.js`, `dev/build-portable.js`; `test/app.test.js` |
| Page logic that decides something (filters, lanes, columns, copy texts, history lines) lives in `core/page/logic.js`, with a test | `test/page.test.js` |
| Page dialogs are its own `<dialog>`s: Enter accepts, Escape or a click outside cancels (asking if there are unsaved changes), focus returns to where it was | Browser check |
| Docs for agents (`AGENTS.md`, `docs/`) are never served | `test/server.test.js` |
| Of an extension only `page.js` is served, and only for boards that enable it | `test/extensions.test.js`, page `loadScripts` |
| Extension writes go through the same `touch` + `commit`; periodic ones are marked `via` and not undone | `core/boards.js` (`context`), `test/extensions.test.js` |
| External systems (Azure DevOps, ticket tools) read only | Review; extension tests use recorded responses |
| Code, API, MCP, export format and agent docs in English; code comments short | Review |
