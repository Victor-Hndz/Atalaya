# Data model and HTTP API

For clients without MCP (scripts, other tools). The MCP server ([mcp-setup.md](mcp-setup.md)) wraps this same API.

Base URL: `http://127.0.0.1:6431` (`node core/server.js [--port 6431] [--data ~/.atalaya]`).

## Rules for clients

- Send `content-type: application/json` on every non-GET request, even without body (415 otherwise). Use a local `Host` header (`127.0.0.1` or `localhost`).
- Send the key in the header `x-atalaya-key` (401 without it). It is the text of the file `key` of the data folder, made on the first start; `GET /api/app` says which folder. Before sending it, check that the server has it too: `GET /api/app?nonce=<32 hex digits>` answers `proof`, the HMAC-SHA256 of `atalaya <nonce>` with the key, in hex. The last four digits of the nonce are the port you are calling, and the server only answers for its own (and, in a container, the one it has outside): otherwise a program that took the port could pass the question on to the real one, in another port. In Node, `keyOf(url)` of `app/key.js` does both. Never print it nor put it in an address or a command. The demo, the walkthrough and the tests ask for none.
- Errors are `{error: "message"}` with status 400 (invalid data), 403 (an extension does not let this person: a shared board with permissions), 404 (not found), 409 (conflict), 413, 415. A 409 for an old version also has the current one, in `card`, `epic`, `column`, `catalogs`, `board` or `settings`.
- Columns, `catalogs` and the board itself also have a `version`, a stamp of their content (8 characters) that the server computes on reading: it is not in the board file nor in the exports. That of the board is only of its `title`, `mode` and `archiveAfterH`.
- Every board write answers `change`, the id of its history entry: `POST /api/boards/:id/undo {change}` undoes that one; without it, the last own change. `POST …/redo` does again what was undone, the last one first or the one asked for (the same `change`), until there is another own change.
- The header `x-atalaya-client` (URI-encoded) says through which AI the user is writing: the MCP server sends the name of the app it talks to. The history keeps it in `with`, in one line and cut to 40 characters. Without the header, the user did it on the page.
- Send the `version` you read in every card, epic, column, catalogs or board write. Without it the server accepts the write, but you may overwrite someone else's change.
- `rename` says what the cards get instead of something that is renamed or removed, in the same write: `{types: {"bug": "error"}, sizes: {…}, validations: {…}}` in the catalogs, `{groups: {…}}` in an epic. The new one must be in the list sent; `""` leaves the cards without one. The estimate of a card does not change with its size.
- `GET /api/events` is a Server-Sent Events stream: one `data: {"board": "<id>"}` per write. Reload that board when it comes. An `EventSource` carries no headers, so here the key can go as `?key=`; without it the stream is empty. A browser opens six connections at most to the same address, and this one never ends: with one per tab, the sixth tab leaves them all unable to read or save. The page shares one among all its tabs (`core/page/events.js`).

## Data

Stored in `<data>/` (default `~/.atalaya/`). Only one server runs on a data folder: a second one refuses to start (a named pipe on Windows, `server.sock` in the folder on Linux and macOS; the system releases it if the server crashes). It does not see a server of another computer on the same network folder.


- `config.json`: `{user: {id, name, color}, packages: ["/path/to/package", …]}`. The id defaults to the OS user. `packages` loads packages from their own folder ([extensions.md](extensions.md)). What the user installs on the page is in `extensions/<name>/` and `packages/<name>/`, each with its `.origin.json`.
- `key`: the key of the API. Deleting it with Atalaya closed makes a new one, and each browser has to be opened from the shortcut again. On Linux and macOS nobody else can enter the folder; on Windows that is so inside the folder of the user, so with `--data` choose one that others cannot read.
- `prefs.json`: the preferences of the page (theme, language, open board, view, grouping, compact…), one key each. The filters are of each board, in `filters:<id>`. The server only keeps them; the page gives them their meaning and has a copy in the browser to paint the theme at once. A broken file is ignored.
- `boards/<id>.json`: one board. One that cannot be read does not stop the others: it is left out, its file stays as it is, `GET /api/boards` lists it in `unreadable` and the check-up gets it back (`POST /api/app/recover/<id>`): its last copy that can be read, and on top the last thing the history says of each card, epic and part. The damaged file goes to `deleted/<id>.damaged-<time>.json`.
- `boards/<id>.history.jsonl`: one line per write, `{id, at, by, changes: [{kind, id, before, after}], undoes?, redoes?, back?, via?, with?}`. `by` is the user and `with` the AI they did it with, if they did not do it on the page: undo treats both the same, and the page asks before undoing one of an AI. `back` is the entry the board went back to. `undoes` and `redoes` carry the id of the original change: the last of them says whether it is undone. `kind` is `card`, `epic`, `columns`, `catalogs`, `board`, `extensions` or `ext:<extension>` (that extension's board data). A line that cannot be read (a cut while writing) is skipped, and the next one starts on a new line. `via: <extension>` marks a write made by an extension on its own (periodic task), and `via: "auto-archive"` the core's own sweep: undo skips both.
- `deleted/`: deleted boards with their history, and the damaged files of those recovered.
- `backups/<id>/<YYYY-MM-DD>.json`: the board as it was that day the first time the server looked (at start, then every hour), only if it had changed since the copy before. The last 7 of each board; none with the preference `copies: false`. Without the history. To put one back: with Atalaya closed, copy it over `boards/<id>.json`; or import it as a new board.
- `vault.json`: how to ask the system for the key that protects the others (`app/protect.js`): the keys of the shared boards (`ext/share/<id>/key`), the one this computer signs with (`ext/share/identity.json`) and `signing-key.pem`, which start with `atalaya-protected 1`. DPAPI on Windows (`box` is what it returned), the Keychain on a Mac and `secret-tool` on Linux. Those that were not protected get protected when they are read, and the old one is replaced once the new one has been read back. Without a store, and in Docker, there is no `vault.json` and they are kept as they are. `key` is never protected: the launcher and the MCP read it, and it is no use on another computer.
- `ext/<extension>/`: files an extension keeps on its own (e.g. the local journals of `share`, [sharing.md](sharing.md), and what `azure-prs` read for each board, which is not in the board).

`via: "share"` entries carry `foreign: true`: changes made by someone else on a shared board, written with their author in `by` ([sharing.md](sharing.md)).

Board:

```json
{
  "id": "uuid", "title": "…", "mode": "private | shared", "archiveAfterH": 24,
  "package": "", "extensions": {"hours": {}}, "ext": {"hours": {"workday": {}}},
  "next": {"T": 8, "E": 3},
  "columns": [{"id": "todo", "name": "Pendiente", "role": "todo", "color": "#8a94a6"}, {"id": "doing", "name": "En curso", "role": "doing", "color": "#2f6fde", "limit": 3}],
  "catalogs": {"types": ["tarea"], "sizes": [{"id": "M", "hours": 8}], "validations": ["Probado"]},
  "people": {"ana": {"name": "Ana", "color": "#cc3333"}},
  "epics": [{"id": "E-1", "title": "…", "color": "", "description": "", "groups": [{"code": "API", "title": "…"}], "completed": false, "archived": false, "version": 1}],
  "cards": [{
    "id": "T-1", "title": "…", "description": "", "column": "todo", "order": 1,
    "epic": "", "group": "", "parent": "", "priority": "medium", "tags": [], "dependsOn": [],
    "type": "", "size": "", "estimateH": 0, "due": "", "validations": [{"name": "Probado", "ok": false}], "blocked": "", "paused": "",
    "archived": false, "doneAt": "", "creator": "ana", "owners": ["ana"], "createdAt": "…",
    "version": 1, "updatedAt": "…", "updatedBy": "ana"
  }]
}
```

- Column `role` is unique per board (`[a-z][a-z0-9-]*`). The `done` role completes cards and epics.
- `order` is fractional: to place a card between two, use the mean of their orders. The server renumbers the column when two get closer than 1e-6.
- `owners[0]` is the main owner. A card with `parent` is a subtask; with no `epic` given it takes its parent's epic and group. No cycles in `parent`, and 100 levels at most.
- Epic `completed` is computed on every write; never send it. When it turns true, `archived` turns true too; when it turns false again (a card goes back, or a new one is added), the epic comes out of the archive, so that nothing pending stays hidden. Its `version` goes up on every change, also on these.
- `version`, `updatedAt`, `updatedBy`, `creator`, `createdAt` are set by the server.
- `due` is the day a card has to be done by, `YYYY-MM-DD`, with no hour and no time zone (empty: none). Anything else gets 400.
- `paused` is why the person leaves a card for now (empty: not paused): it stays in its column, can be blocked too, and reaching `done` clears it.
- `blocked` is the reason a card is blocked (empty: not blocked). Moving a card into the `doing` column or a later one with unfinished `dependsOn` still works, and the response has `warnings: ["…"]`.
- `limit` of a column is how many cards it should hold; a column without one has no such field. It never stops a write: creating a card there or moving one in when that leaves it over its limit gives a warning too. Every card in the column counts, also the blocked and the paused ones, but not the archived ones.
- A card with no `epic` is a loose card. `archived` hides a card from the board; it can be set by hand on any card. A loose card that reaches the `done` column is archived on its own after `archiveAfterH` hours (board setting, default 24; `0` archives at once): the server checks every 10 minutes and writes it with `via: "auto-archive"`. `doneAt` is when the card reached `done` (server-set; restoring a done card restarts it).
- Boards and cards saved before these fields get them on load.
- `extensions` are the board's active extensions with their settings; `package` is the package the board was created from; `ext` holds each extension's board data. Active extensions add their fields to cards and epics (flat, next to the core ones).

## Endpoints

| Method and path | Body or query | Result |
|---|---|---|
| `GET /api/me` | | `{user}` |
| `PATCH /api/me` | `{name?, color?}` | `{user}` (the id cannot change) |
| `GET /api/prefs` | | `{prefs}` |
| `PATCH /api/prefs` | `{prefs: {key: value, …}}` | `{prefs}`, merged by key |
| `GET /api/app` | | `{name: 'atalaya', version, homepage, repository, bugs, dataDir, canStop, environment, utcOffset, update}`: how the launcher recognises a running Atalaya, and what the footer shows (`homepage`, `repository` and `bugs` come from `package.json`; `update` is the newer version found, or empty; `environment` is `{name, test}` in a Docker environment with a name, or `null`; `utcOffset`, the minutes from UTC of the container of `compose.yaml`, whose time zone is the one of that file, or `null` anywhere else: the page warns if it is not the one of the computer) |
| `GET /api/app` without the key | | `{name, version, dataDir, canStop, locked: true, canOpen, container, proof}`. These two and the next two are the only ones that answer without it, besides the page and its scripts |
| `POST /api/app/key` | `{ticket}` | `{key}` for the page. A ticket works once and for two minutes; 403 otherwise |
| `POST /api/app/open` | `{}` | Opens the page with a ticket in the browser of who runs the server, and answers `{}`; 429 if it has just done it, not in a container |
| `POST /api/app/ticket` | `{}` | `{ticket}`, with the key: for `<url>/#ticket=<ticket>`, the address the launcher and `node app/key.js` open or write |
| `GET /api/app/setup` | | `{dataDir, folder, system, canWindow, shortcuts: {desktop, startup}, ai: {clients, chats, copies, config}, update}`. `copies` are the `<file>.before-atalaya` there are. `canWindow`: there is an Edge or a Chrome to open Atalaya in its own window (`prefs.ownWindow`). A shortcut is `here`, `old` (it opens this folder with the previous logo; only on Windows), `other` (it opens another folder) or `none`; `shortcuts` is `null` in Docker and has no `desktop` in the copy of Microsoft Store (`update.kind` is `store`). `system` is `process.platform`: on `linux`, `desktop` is the applications menu. A client is `{id, name, file, detected, state}` with state `connected`, `other` (another folder or port, given in `other: {folder, url}`, empty the one that matches), `none` or `unreadable` |
| `GET /api/app/notes` | | `{version, notes: {es, en}}`: what is new in the running version (`docs/releases`) |
| `POST /api/app/recover/<id>` | `{}` | `{id, title}`: gets back a board that could not be read. 404 if it is not one of those, or has no copy |
| `GET /api/app/diagnosis` | | `{checks: [{level, id, args, recover?}], report}` (`app/diagnose.js`): what is fine and what is not in the data, whether their disk is encrypted (`diskOf`: without administrator rights, and unknown when in doubt), the version, the extensions, their programs and the AI apps. `level` is `ok`, `warn` or `bad`; `id` is the text of the page; `recover`, the board that can be got back. `report` is to be pasted in public: it never has titles, paths, names of people, the state of the disk or anything of a private extension. It writes nothing and does not go out to the internet |
| `PUT /api/app/shortcuts/:kind` | `{on}` | The same as `setup`. `kind`: `desktop` or `startup` |
| `PUT /api/app/ai/:id` | `{on}` | The same as `setup`. Adds or removes only the `atalaya` entry of that AI and keeps the previous file as `<file>.before-atalaya`; 409 if the file is not plain JSON |
| `POST /api/app/update` | `{install?}` | The same as `setup`. Looks for a newer release now; with `install: true`, installs the one found and opens it (portable folder only). See [distribution.md](distribution.md) |
| `POST /api/app/extensions` | `{source, commit?}`, or `{file: {name, data}, commit?}` | `{kind, name, version, title, about, description, author, atalaya, deprecated, compatible, private, own, source, repo, commit, owner, key, touches, touched, installed, changed}`. `source` is a GitHub address or the full path of a folder or `.zip`; `kind` is `extension` or `package`, and `own` the extensions a package brings; `key` is the fingerprint of the key that signs it, `touches` is what its code touches and `touched` the same of the installed one, to point out what is new ([extensions.md](extensions.md)), and `changed` says that the installed one was published by someone else. `file` is a `.zip` chosen on the page, with its content in base64 (up to 20 MB): `source` comes back empty and `file` with its name. Without `commit`, only looks at what is there; with it, installs exactly that (409 if it changed or is not `compatible` with this version). See [extensions.md](extensions.md). `reviewed`: it is in the catalog at that commit. 403 if it is not in the catalog and `prefs.otherExtensions` does not allow it (`others` in `GET /api/extensions`) |
| `DELETE /api/app/extensions/:name`, `DELETE /api/app/packages/:name` | `{}` | `{removed}`; 409 if a board has it on (for a package, one of its own extensions), 404 if the user did not install it |
| `POST /api/app/stop` | `{}` | `{stopped: true}` and the server ends; 404 when `canStop` is false (tests, demo) |
| `POST /api/app/uninstall` | `{data}` | `{kind, folder, dataDir, failed, copies, kept}`, and then the server ends and deletes (`app/uninstall.js`): the shortcuts and AI entries that open this copy, the `<file>.before-atalaya` next to the settings of each AI, its folder if it is the portable one and, with `data: true`, the data folder. `failed` are the AI apps it could not disconnect, `copies` the files deleted next to their settings, and `kept` the ones that stay because those settings are missing or cannot be read. 404 when `canStop` is false. The MCP has no tool for it, on purpose: only the user uninstalls |
| `GET /api/boards` | | `{boards: [{id, title, mode}], unreadable?: [{id, title}]}`: `unreadable` only if there is one whose file is damaged |
| `POST /api/boards` | `{title, mode?, package?, lang?}` | 201 `{board}`; with `package`, seeded from it. `lang` (`es` or `en`, by default the language of the system) is the one of the starting columns and catalogs |
| `POST /api/boards` | `{content, apply?, title?, lang?}` | New board from an export: `{plan}`, or 201 `{board, plan}` with `apply: true` |
| `GET /api/boards/:id` | | `{board, views, undo?, redo?}`; `views[extension]` is what each active extension computes for the page; `undo` and `redo` are the next change each would touch: `{id, change, count, with?}` |
| `PUT /api/boards/:id/extensions` | `{name: settings, …}` | `{extensions}`; 400 if an extension misses a column role or a required extension, or a declared setting has another type. One the board already had and is no longer loaded stays as it was. It replaces them all: to change one, the next two |
| `PATCH /api/boards/:id/extensions/:name` | `{settings, from?}` | `{extensions}`. Turns it on if it was off. `settings` is only what changes: it is merged with what it has, and `null` takes a setting away. `from` is how those settings were for whoever writes: if someone else has changed one of them since, or turned the extension off, 409 `{error, settings}` with the current ones (`null`: off). The same 400 as above |
| `DELETE /api/boards/:id/extensions/:name` | | `{extensions}`: turns it off, with its settings |
| `POST /api/boards/:id/package` | `{package, apply?}` | `{add: [{kind, name, key?}], keep: [{kind, name, key?, mine, theirs}], problems}`. Without `apply` it writes nothing; with it, adds what is in `add` (409 if there are `problems`) |
| `METHOD /api/boards/:id/ext/:name/…` | per extension | Routes of an active extension ([extensions.md](extensions.md)) |
| `GET /api/extensions` | | `{extensions: [{name, package, version, description, about, author, license, atalaya, deprecated, compatible, roles, requires, programs, settings, how, fields, labels, page, tools, origin, private, exclusive, active, boards}], broken: [{…, problem}]}`; `active` says if any board uses it and `boards` on how many; `programs` is `[{name, found}]`; `how` is `{es, en}`, the text of `how.<lang>.md`; `origin` is `{source, repo, commit}` for one the user installed, `null` for the rest; `broken` are the installed ones that could not be loaded (another version of Atalaya, a broken `extension.json`) |
| `GET /api/packages` | | `{packages: [{name, title, version, description, about, author, license, atalaya, deprecated, compatible, private, origin, extensions, own, columns, types, sizes, validations, boards}], broken: [{…, problem}]}`; `own` are the extensions it brings and `boards` how many were created from it (or got it as their first package) |
| `PATCH /api/boards/:id` | `{version, title?, mode?, archiveAfterH?}` | `{board}`; 400 if `archiveAfterH` is not a number ≥ 0; 409 `{error, board}` on an old version, with those three fields and the current one |
| `DELETE /api/boards/:id` | | Moves it to `deleted/`; 409 for the last board |
| `POST /api/boards/:id/columns` | `{name, role?, color?, limit?, index?}` | 201 `{column}` |
| `PATCH /api/boards/:id/columns/:col` | `{name?, role?, color?, limit?, index?}` | `{column}` (`index` reorders; `limit: 0` removes it) |
| `DELETE /api/boards/:id/columns/:col` | `{moveTo?}` | 409 if it has cards and no `moveTo` |
| `PUT /api/boards/:id/catalogs` | `{types?, sizes?, validations?, rename?}` | `{catalogs}`; 409 if a type or size in use is removed without saying in `rename` what its cards get |
| `POST /api/boards/:id/epics` | `{title, description?, color?, archived?, groups?, cards?}` | 201 `{epic}`; `cards` (ids) move into it, with no group |
| `PATCH /api/boards/:id/epics/:epic` | `{version, …same fields}` | `{epic}`; 409 `{error, epic}` on an old version; 409 if a group in use is removed without its `rename`; 400 if a `cards` id does not exist |
| `DELETE /api/boards/:id/epics/:epic` | `{version}` | 409 if it has cards or on an old version |
| `POST /api/boards/:id/cards` | card fields, `title` required | 201 `{card, warnings}`; creator and owner = current user unless `owners` |
| `PATCH /api/boards/:id/cards/:card` | `{version, …fields}` | `{card, warnings}`; 409 `{error, card}` on an old version |
| `DELETE /api/boards/:id/cards/:card` | `{version}` | 409 with subtasks or on an old version |
| `GET /api/boards/:id/history` | `?card=T-1&limit=200` | `{entries}`, newest first |
| `GET /api/boards/:id/recap` | `?from=2026-12-21&to=2026-12-25`, both included; one alone is that day; none, the last day with changes before today | What was done, from the history: `{from, to, today, finished, moved, created, cards, changed, due, blocked, extensions}`. Each card is once, where it started and where it ended: `{id, title, from, to, finished?, created?, gone?, by, via, with?}` (`from` empty: created; `to` empty: deleted; `gone`: it no longer exists). The finished ones first. `moved` leaves out the finished and the created ones. `changed`: ids of those that changed without moving. `due` and `blocked` are how things are now, not in those days: `due` has the cards due today or earlier that are not done, the oldest first. Days are those of the clock of the computer. What was undone and the auto-archive do not count; what came from another computer counts on the day it was made |
| `POST /api/boards/:id/undo`, `…/redo` | `{change?}` | `{entry}`; 404 nothing to undo or redo, 409 changed afterwards, also if a card would be left pointing to something that is gone |
| `POST /api/boards/:id/back` | `{to, last?, apply?}` | The board as it was right after the history entry `to` (`"start"`: before the first one). Without `apply`, `{changes: [{kind, id, before, after}], kept, last}`: nothing is written, `kept` says that the extensions changed since then and stay as they are, and `last` is the last entry. With `apply: true`, `{entry}`, one write that can be undone; 409 if `last` is not the last entry any more. 404 if the entry is not there. 409 on a shared board if it was not shared yet then or if it would be left empty |
| `GET /api/boards/:id/export` | `?format=md\|json&epic=E-1&card=T-3` | `{content, filename}` |
| `POST /api/boards/:id/import` | `{content, match?, apply?}` | `{plan, match}`, and also `entry` with `apply: true`. `match`: whether the cards and epics with the same number change (by default, unless the file [comes from another board](markdown-format.md#from-another-board)) or all come in as new |
| `GET /api/events` | | SSE stream |

The import plan is `{create: [{kind, id, title, from?}], change: [{kind, id, title, was?, fields}], ignore: [{kind, id, title, reason}]}` (`from`: its number in the file; `was`: the title before, if it changes). A JSON export into a new board also lists in `create` the extensions it turns on (`kind: "extension"`), with their `settings`: show them to the user. Formats: [markdown-format.md](markdown-format.md).

The JSON export is the exact board. Importing it into a new board (`POST /api/boards {content}`) gives the same board, with its package, active extensions, their board data (`ext`) and `readOnly` fields. Left out, and listed in `ignore`: the extensions not installed here and the `exclusive` ones ([extensions.md](extensions.md)); a copy of a shared board starts private. Importing it back into the same board also brings `readOnly` fields and the `ext` data of the extensions active there (plan `kind: "ext"`). A JSON import does not run the extensions' `onChange`: the file already has what they computed.

A write that cannot be saved to disk (it is full, for example) is refused with 500, and the board stays as it was in memory, on disk and in the history: the board and the line of its history are saved together or not at all. A file that another process (OneDrive, antivirus, indexer) holds open is not a failure: the server tries for about 300 ms, answers as usual and keeps retrying in the background until it is saved (history lines keep their order; on start, a pending temp file `<file>.<pid>-<n>.tmp` newer than its file is taken, for boards, `config.json` and `prefs.json`). `DELETE /api/boards/:id` waits up to 2 s and answers 409 if the files are still held.
