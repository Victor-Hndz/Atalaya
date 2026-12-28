# Atalaya · notes for AI agents

Atalaya is a local Kanban board and task manager: a small Node server with no dependencies, one HTML page and an MCP server. Everything specific to a team or a company lives in extensions and packages, never in the core.

## Rules that must not break

- **No dependencies, no build.** Only Node's standard library and plain browser JS. TypeScript only checks the JSDoc types, in `dev/types/`, and Playwright only tries the page in other browsers, in `dev/prerelease/`: nothing that runs depends on them.
- **One writer.** While the server runs, it is the only process that writes the board files, and only one server runs per data folder. Change boards through the HTTP API or the MCP, never by editing the JSON.
- **Every write is logged and versioned.** Board writes go through `touch` (`core/rules.js`) + `commit` (`core/boards.js`). A card or epic write with an old `version` gets 409. The only write the core makes on its own is the auto-archive sweep of loose done cards (`via: "auto-archive"`, every 10 minutes). It also keeps one copy a day of each board that changes in `backups/` (the last 7, unless the user turns it off): the board itself is not touched.
- **Local only.** `127.0.0.1`, local `Host` header only, the key of the data folder in every request (`app/key.js`), no CORS headers, not inside a frame of another page, writes only with `content-type: application/json`.
- **Boards come from other people.** What a board, a package or a journal says is never trusted: it does not reach a command (`az`, `gh`, `git`), an address or the name of a field without a check, and the check has its test.
- **Private data** in `~/.atalaya/`, never inside a git repo that does not ignore it.
- **Shared boards replay the same everywhere.** `extensions/share/journal.js` must give the same board and the same conflict marks for the same journal entries in any order; every merge rule has its test. Conflicts are resolved only when the user asks.
- **Generic core.** No company names, URLs, workflows or team fields in `core/` or `mcp/`. The AI apps Atalaya can connect to are data, in `app/ai-clients.json`.
- **The user's computer is theirs.** Shortcuts and the settings of an AI app change only when the user presses the button, and only Atalaya's own entry. Tests pass `home` and `folders` to `createServer`, never the real ones.
- **Accessible.** The page keeps WCAG 2.2 AA: everything works with the keyboard and without dragging. `node dev/a11y.js` must end without problems.
- **Every screen is in the walkthrough.** With every change, check whether `dev/screens.js` needs something: a new view, dialog, menu or state gets its entry and its line in `BRIEFS` (what to try there), and one that changes or goes away is updated. `dev/review.js` and `dev/a11y.js` only see what is there. If a new screen needs data the examples do not have, add it to `dev/examples/` in both languages.
- **Code and docs for agents in English; page texts in `TEXTS`** (Spanish and English). These docs are never served by HTTP.

## Test

```
node --test "**/*.test.js"
```

All green before handing back, `npm run types` too (it downloads TypeScript to `dev/types/`), and `node dev/a11y.js` when the page changes (the glob also runs the tests of `extensions/`; plain `node --test` would run fixture scripts). Try the page with `node dev/demo.js` (port 6439, example data in `$TEMP/atalaya-demo-<port>`, emptied on start and deleted with Ctrl+C; `--lang es` or `--lang en`, by default the language of the system; `--package <folder>` adds a board from a package; `--dos-usuarios` starts two servers, Ana on 6439 and Luis on 6440, sharing a board through a temporary folder; `--azure-falso` answers `az` with the recorded `dev/examples/azure.json` and adds a "Demo Azure" board to try "Search Azure"; `--azure <address> --proyectos "A,B"` uses the real `az`, only to read: [azure-test.md](docs/ia/azure-test.md)), never against the user's real boards. `node dev/review.js` (port 6438) goes through every screen of `dev/screens.js`, each with fresh sample data, and keeps the user's verdicts in `dev/review-notes.json` (ignored by git): read it when the user asks to fix what they marked. `node dev/onedrive-latency.js` measures how long OneDrive takes to sync (see its header).

Before a release, and only then, `node dev/prerelease.js` ([distribution.md](docs/ia/distribution.md#before-a-release)): no commit or ordinary pull request launches it.

## More

| To | Read |
|---|---|
| Pick up the project (state, gaps, how to start) | [HANDOFF.md](HANDOFF.md) |
| Use the board for the user | [docs/ia/using-atalaya.md](docs/ia/using-atalaya.md) (also MCP resource `atalaya://guide`) |
| Connect the MCP server | [docs/ia/mcp-setup.md](docs/ia/mcp-setup.md) |
| Understand the design rules | [docs/ia/philosophy.md](docs/ia/philosophy.md) |
| Data model and HTTP API | [docs/ia/data-and-api.md](docs/ia/data-and-api.md) |
| Write a file to import | [docs/ia/markdown-format.md](docs/ia/markdown-format.md) |
| Change the code | [docs/ia/making-changes.md](docs/ia/making-changes.md) |
| Accessibility: what is checked and what to keep | [docs/ia/accessibility.md](docs/ia/accessibility.md) |
| Extensions and packages | [docs/ia/extensions.md](docs/ia/extensions.md) |
| Security: who does what, what could go wrong, and when to review it again | [docs/ia/security.md](docs/ia/security.md) |
| Releases, the portable folder of each system, the Windows and macOS warnings, Microsoft Store, Docker, the web and updates | [docs/ia/distribution.md](docs/ia/distribution.md) |
| Try the Azure extension with a real Azure DevOps | [docs/ia/azure-test.md](docs/ia/azure-test.md) |
| Share a board through a folder (journal format, merge rules, conflicts, presence) | [docs/ia/sharing.md](docs/ia/sharing.md) |

| Path | What |
|---|---|
| `core/rules.js` | The rules of the board: cleaning and checks, versions, undo, Markdown, import. Pure: no disk, no network, so they also run in a browser |
| `core/boards.js` | The boards and their API (`handle(method, parts, query, body)`), on a store that is passed in: the disk in the server, the memory of the tab in the demo of the web |
| `core/server.js` | HTTP server, storage on disk, extensions and packages, the routes of the app |
| `core/page/index.html` | The page |
| `core/page/guide.js` | Welcome and help (guide tabs, shortcut, AI connection), the Extensions section (list and detail of each one, with its settings) and the guided tour, served at `/guide.js` |
| `core/page/events.js` | The live notices of the server, with one connection for all the tabs of a browser: it is a script of the page and also its SharedWorker, served at `/events.js` |
| `core/page/icons.js` | Icons, languages and their flags, served at `/icons.js` |
| `core/page/logic.js` | Pure page logic (filters, columns, lanes, Loose and Archive views, header summary, copy texts, history lines), served at `/logic.js`; tests in `test/page.test.js` |
| `app/` | Atalaya as an app on the computer: `launch.js` (start if needed and open the page), `browser.js` (open it in the browser or in its own window), `docker.js` (environments in Docker), `key.js` (the key of the API and the links that open the page with it), `patterns.js` (regular expressions that come from someone else, cut after a second), `desktop.js` (shortcut and start with the computer on each system), `connect.js` + `ai-clients.json` (add the MCP server to the settings of each AI; `toml-entry.js` for those in TOML), `update.js` (new versions, only if the user wants), `install.js` (extensions and packages, from GitHub, a folder or a `.zip`), `releases.js` (what each version says), `diagnose.js` (the check-up and its report), `uninstall.js` (remove it from the computer, with or without the data), `store.js` (what is different when it comes from Microsoft Store), `touches.js` (what the code of one touches, without running it), `sign.js` (their signature), `protect.js` (the keys, protected with the account of the system), icon |
| `mcp/atalaya-mcp.js` | MCP server (stdio), a client of the HTTP API; adds the tools of the extensions |
| `extensions/` | Generic extensions (`git`, `github`, `hours`, `azure-prs` with "Search Azure", `share`, `docker`), each with its tests, and `atalaya.d.ts`, the types of their contract |
| `web/` | The public web (GitHub Pages): pages in Spanish and English, its drawings, fonts and screenshots, the catalog of extensions, the demo that runs in the browser (`demo.js`), `build.js` and `community.js` (adds and checks those of other people) |
| `dev/` | Demo (`demo.js`), every screen by hand with next and back (`review.js`, `review.html`), the list of screens (`screens.js`), the accessibility check (`a11y.js`), how long it takes and what it needs (`bench.js`), everything to try before a release (`prerelease.js`, `prerelease/`), the portable folder of each system (`build-portable.js`), the package for Microsoft Store and its listing (`build-store.js`, `store/`), the check of what was published (`check-release.js`), asking again for what GitHub left without a free Mac (`retry-release.js`), the type check (`types/`) and the OneDrive measuring script |
| `test/` | `node:test` suites |
| `docs/ia/` | Docs for AI agents |
| `docs/releases/` | What each version changes and asks for, in both languages: no release without it |
| `docs/img/` | Logo, screenshots of the README (the demo in each language, light and dark) and `social.png`, the image GitHub shows when the repo is shared |
| `README.md`, `README.es.md` | For people, in English and Spanish: change both |
| `Dockerfile`, `compose.yaml` | Atalaya in Docker |
| `.github/` | CI, the release on each `v*` tag, issue and pull request forms |
