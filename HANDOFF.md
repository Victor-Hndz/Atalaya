# Atalaya · handoff

Snapshot of the whole project, enough to keep developing from this folder alone. Start with [AGENTS.md](AGENTS.md) (rules, tests, map) and [docs/ia/](docs/ia/) (design, API, extensions, sharing).

## What is in and what is not

- **In:** the core, the MCP server, the generic extensions, all tests and fixtures, the docs and the local test bench `dev/`.
- **Not in:** git history before this handoff (the first commit is the handoff as it came), any user data (`~/.atalaya/`) and any company package. Company-specific workflows always live outside the repo, as packages installed on the page or loaded from `~/.atalaya/config.json` (`packages: [path…]`); see [docs/ia/extensions.md](docs/ia/extensions.md) and the sample package in `test/fixtures/sample-package/`.
- `dev/` is tracked: the docs and the way to try a change depend on it, and it only has made-up data.

## Requirements

Node 22 or later (the test command uses glob patterns; built and tested with Node 26). No `npm install`: there are no dependencies and no build. Only `npm run types` downloads something, TypeScript, to check the types.

## Start

```
node --test "**/*.test.js"                      # all green
node dev/demo.js [--lang es|en]                 # demo on http://127.0.0.1:6439, data in $TEMP, deleted on Ctrl+C
node dev/demo.js --dos-usuarios                 # two users sharing a board (6439 and 6440)
node dev/demo.js --azure-falso                  # "Search Azure" with recorded answers, never calls Azure
node dev/demo.js --azure <address> --proyectos "A,B"   # the real `az`, only to read: docs/ia/azure-test.md
node app/launch.js [--no-open] [--port 6431] [--data <folder>]   # real use: starts it hidden if needed and opens the browser; data in ~/.atalaya
node core/server.js [--port 6431] [--data <folder>]   # the same server in this console
node dev/review.js [--lang es|en]               # every screen by hand, with next and back, on http://127.0.0.1:6438/review
node dev/a11y.js [--lang es|en] [--only <name>]  # accessibility check in a real browser, about 2 min 30 s, or only some screens
node dev/bench.js [--save]                      # how long it takes and what it needs, about a minute, with nothing else running
node dev/prerelease.js [--only webkit,linux]    # everything to try before a release, with one report in dist/prerelease/
node dev/prerelease.js --only claude,copilot,antigravity,codex   # the same report, with tasks for real AIs (they spend your plan)
npm run types                                   # checks the JSDoc types with TypeScript, also in CI
node dev/build-portable.js                      # dist/Atalaya + its file for this system, with Node inside
```

The MCP server (`mcp/atalaya-mcp.js`) talks to a running server; setup for each AI (also from the page, "Connect an AI") in [docs/ia/mcp-setup.md](docs/ia/mcp-setup.md).

## State

Everything planned is built and tested:

1. **Core:** several boards (private or shared), columns as data with stable roles and an optional limit of cards, fractional order, creator and several owners, card and epic versions with 409 on stale writes, one server per data folder, history per board with undo and redo, epics with groups that complete and archive themselves, loose cards with auto-archive and an Archive view, catalogs (types, sizes, validations), dependencies and blocked cards.
2. **Import and export:** exact JSON copy and a Markdown format for humans and AIs ([docs/ia/markdown-format.md](docs/ia/markdown-format.md)), with a preview plan before applying; round trip tested.
3. **MCP:** hand-written JSON-RPC over stdio, 21 core tools plus the tools and card fields of the extensions that some board uses; short answers by default (`full` for everything); usage rules in `initialize` and in the `atalaya://guide` resource.
4. **Extensions contract** (fields, roles, server hooks, routes, periodic tasks, MCP tools, page hooks) and **packages** (seed columns, catalogs and extension settings).
5. **Generic extensions:** `git` (project, branch, commit, files), `hours` (clock inside a workday with vacations and holidays, summaries), `github` (pull requests and CI of a repository with `gh`, read only: links, moves and blocks cards), `azure-prs` (read-only pull requests and work items with `az`, automatic forward moves and blocks, "Search Azure"), `share` (sharing through a folder such as OneDrive: one encrypted journal per user and computer, with the key in the invitation, hybrid logical clock, merge by field type, conflict marks resolved by the user, presence, signed lines and, if the owner wants, permissions), `docker` (other Atalayas in Docker, for tests or separate, with copies of boards between them).
6. **Page:** own dialogs, moving cards by dragging, with the keyboard or from their menu, filters, due dates, paused cards, what was done yesterday (`R`), going back to an earlier moment, a View menu (lanes, one line per card, hide done and empty columns), light and dark theme, a side menu that can be hidden (`M`), a footer with the connection status, the version, help, the keyboard shortcuts (`?`), the bug form and the source, Spanish and English texts. The user's preferences are kept by the server, so they survive restarts, another port or another browser.
7. **App for anyone:** a portable folder with Node inside for Windows, macOS and Linux, no installation and no administrator rights; shortcut and start with the computer; its own window with Edge or Chrome, if the user wants; a welcome that explains the extensions, a tab per extension that has a guide (`share`), a 12-step tour, connection with AI apps in one click and a copy and paste route for browser chats.
8. **Accessibility:** WCAG 2.2 AA as a self-assessment, with an automatic check of every screen (`dev/a11y.js`, also in CI) and the rest by hand ([docs/ia/accessibility.md](docs/ia/accessibility.md)).
9. **Repo:** README, contributing, security and conduct guides and forms in English and Spanish; MIT license; CI on Linux and Windows, and on macOS in its own workflow; pushing a `v<version>` tag tries everything, publishes the release with one file per system and the Docker image, each with its list of components (SBOM), and checks what was published (`.github/workflows/release.yml`, which is also a rehearsal in pull requests); OpenSSF Scorecard for internal use (`scorecard.yml`).
10. **Extensions and packages from others:** installed on the page from GitHub (public, or private with the user's `gh`), a folder or a `.zip`, exactly what the user accepted, without a restart; private ones stay out of logs and shared boards; a package makes a new board or adds to one, with a preview; an optional signature (`app/sign.js`), and a warning when someone else publishes the next version ([docs/ia/extensions.md](docs/ia/extensions.md)). Their own section in the side menu: a list (installed on the computer) and a page for each one (on in this board or not, author, versions of Atalaya it works with, what it needs, how it is used, its settings as a form).
11. **Distribution:** Docker with `compose.yaml`, updates that the user turns on, and a public web in `web/` that the page links to, with a demo that runs in the browser ([docs/ia/distribution.md](docs/ia/distribution.md)).

## Version

2.1.0 was the first release (2026-12-23). Since then each change raises the version by semver, with what is new in `docs/releases/`, and is published by tagging `v<version>`. The first one for the Microsoft Store is 2.2.1: 2.2.0 was sent but not published, because 2.2.1 fixes security problems.

## Known gaps and decisions worth revisiting

- Tried by hand with the accessibility aids of Windows, Narrator among them, not with other screen readers.
- Its own window (`app/browser.js`): the command has been tried with a headless Edge on Windows, which opens the page. The owner has used the real one on Windows; nobody has on macOS or Linux.
- The portable folder has been used on Windows only. Linux was tried in a container and macOS only in the CI: nobody has double-clicked it on a Mac. It is not signed: Windows and macOS may warn when it comes from the browser. Why, and the way out through the Microsoft Store, in [docs/ia/distribution.md](docs/ia/distribution.md).
- Microsoft Store: the package is made and tried in the CI, with the real identity and the name reserved there, "Atalaya Kanban" ("Atalaya" was taken). 2.2.1 was sent to certification on 2026-12-24, with manual publication, in the place of 2.2.0; once approved, the owner presses "Publish now", and then the Store goes in the web and the READMEs. Sending the next ones from the CI is a decision: see the same document. Not tried: a real update by Windows.
- Undo and opening a board read its whole history: fine up to tens of thousands of changes, but 100,000 (120 MB) take more than half a second and 1 GB of memory. A damaged `config.json` still stops the start, unlike a damaged board. A power cut has not been tried, only killing the process.
- Performance is measured on one fast Windows desktop only (`web/benchmarks.json`), not on a modest laptop, macOS or Linux. With 3,000 cards in view, a change takes about 0.2 s to show.
- The check-up (`app/diagnose.js`) does not look at each shared board: its own view says whether the folder answers.
- Updates are tested with a made-up release, and by hand with real ones only on Windows. The Docker image is built and checked only in the CI.
- The entries for Claude Desktop and VS Code (GitHub Copilot) have been tried by hand inside the app, connecting and reading the boards. Those for Gemini CLI and Cursor follow their documentation and the MCP server starts from them, but nobody has tried them inside the app. When an app changes the place of its settings, change `app/ai-clients.json`.
- The chats of Microsoft Copilot, Gemini and ChatGPT in the browser only accept remote servers, so they cannot reach a program that is local only: they get the copy and paste route.
- Not tested against the real services: Azure DevOps (only recorded answers; [docs/ia/azure-test.md](docs/ia/azure-test.md) says how) and OneDrive delay between two computers (`dev/onedrive-latency.js` measures it; one computer gave a median of about 2 s).
- A board that stops sharing keeps the conflict marks of its cards, and they can only be resolved while sharing.
- The MCP can enable an installed extension, but not turn it off, install it, create a board from a package or add one to a board: that is done on the page.
- Cards of archived epics are hidden unless "show archived" is on.
- Only one share per board (the whole board or one epic), and a board can only join a share when it is empty (the page makes a new one). Google Drive on Windows is a drive letter and is not detected: its path is typed.
- Work items are linked as a copy, and their title, type and state are read again with the pull requests, with the `az` session of each person.
- Several timings are constants, not settings: pull requests every 10 min in Azure and every 2 in GitHub, auto-archive sweep every 10 min, presence every 3 s with a 60 s expiry.
