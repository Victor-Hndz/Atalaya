# Extensions and packages

Everything specific to a tool, a team or a company is an extension or a package. The core never names one.

## Extension

A folder named like the extension, in `extensions/` of this repo, in `<package>/extensions/` or, when the user installs it, in `<data>/extensions/`:

| File | Required | What |
|---|---|---|
| `extension.json` | yes | What it is and what it adds |
| `server.js` | no | Server hooks (`require`d once at start) |
| `page.js` | no | Page hooks; the only file ever served (`GET /ext/<name>/page.js`); the page loads it only on boards that enable the extension |
| `how.es.md`, `how.en.md` | no | How it is used, for people: shown in its page in the Extensions section and in the catalog of the web |

Anything else in the folder (tests, docs, `server.js`, `extension.json`) is never served. `how.<lang>.md` reaches the page as text inside `GET /api/extensions`.

### extension.json

```json
{
  "name": "hours",
  "version": "1.0.0",
  "author": "Ana Pérez",
  "license": "MIT",
  "atalaya": ">=2.1.0 <3.0.0",
  "description": "…",
  "about": {"es": {"title": "Horas", "text": "…", "for": "Para quien…"}, "en": {"title": "Hours", "text": "…", "for": "For people who…"}},
  "programs": ["gh"],
  "touches": {"sites": ["github.com"], "folders": {"es": "…", "en": "…"}},
  "settings": {"projects": {"type": "list", "label": {"es": "Proyectos", "en": "Projects"}, "help": {"es": "…", "en": "…"}}},
  "roles": ["doing"],
  "requires": ["git"],
  "fields": {
    "card": {"adjustH": {"type": "number", "signed": true, "hidden": true}, "steps": {"type": "json", "readOnly": true, "default": []}},
    "epic": {"project": {"type": "text"}}
  },
  "labels": {"es": {"adjustH": "Ajuste (h)"}, "en": {"adjustH": "Adjustment (h)"}}
}
```

- `name` must be the folder name and unique across the repo and all packages.
- `description` is for agents; `about` is what a person reads in its page of the Extensions section and in the catalog of the web: `title`, `text` (what it gives, one or two sentences without jargon) and `for` (who it is for). Without it the page shows `name` and `description`.
- `author` (who publishes and maintains it) and `license` are shown in its page.
- `atalaya`: the versions of Atalaya it works with, conditions separated by spaces (`>=2.1.0 <3.0.0`; `>=`, `>`, `<`, `<=`, `=`). Outside the range it is not installed; one already installed is not loaded, and the section shows it as not working, with the reason, so the user can remove it. A board that had it on keeps its settings.
- `deprecated`: a text that says it is obsolete and what to use instead. It still works; its page and the install dialog show the text.
- `uses`: what it is for, to filter the catalog of the web: any of `team`, `time` and `code`.
- `programs`: programs of the computer it needs (`gh`, `az`). The section says whether each one is in the `PATH`; nothing is run to check it.
- `touches`: what else it uses, for whoever installs it. `sites`: hosts it connects to (their subdomains count), also through a program; `folders`: which files it reads or writes, per language; `programs`: those that come with the system or it can do without, which are not looked for in the `PATH`.
- `settings`: its settings on a board, painted as a form in its page. Types `text`, `number`, `boolean`, `list` (of texts); options `label` and `help` per language, `placeholder`, `advanced: true` to put it under "Advanced", and `private: true` when its value belongs to this computer or this person: it is never written to a shared board ([sharing.md](sharing.md)). A `boolean` with `private: true` called `onlyMe` has a meaning of its own: declare it if the extension changes cards **by itself** (a task). On a shared board (`ctx.board.mode === 'shared'`) with `onlyMe` on, it must only show, in `view`, and write nothing; the page asks for it when the extension is turned on or accepted there, with "Only for me" as the first option. What the person does by hand is still written. A `ctx.commit` with status 403 means the same: this person can only read the board. The server refuses a declared setting of another type. Settings it does not declare (objects, for instance) go in the JSON of "Advanced". An empty field is removed: the extension uses its default.
- `roles`: column roles the board must have to enable it. Extensions find columns **by role, never by name or id** (`ctx.column('doing')`).
- `requires`: other extensions that must be enabled on the same board.
- `exclusive`: `true` if its settings can only be on one board (`share`: two boards with the same share would write to the same journal). Only the extension itself changes them, from its routes: neither `PUT …/extensions` nor a package. A new board from a JSON copy starts without the extension and `private`.
- `fields`: card and epic fields it adds, stored flat on the card or epic. A field name may not clash with the core or another extension (the server refuses to start). Types and defaults: `text` `''`, `list` `[]`, `number` `0`, `object` `{}`, `json` `null`. Options:
  - `default`: another default value.
  - `inherit`: a new subtask takes it from its parent when not given.
  - `readOnly`: clients cannot write it (it is dropped from input, Markdown and the page form); only the extension's server code sets it.
  - `signed`: a number that may be negative (otherwise ≥ 0).
  - `hidden`: the page does not show it in the generic form (the extension shows it its own way).

  The MCP adds the fields that are not `readOnly` to `create_card`, `update_card` and `save_epic`, with their English label, while some board has the extension on.
- `labels`: field names for the page, per language.

Fields of an extension the board does not have are ignored on write. Enabling it fills its fields with the defaults.

### server.js

Exports an object; every member is optional. The types of the whole contract are in [`extensions/atalaya.d.ts`](../../extensions/atalaya.d.ts): with this line above, the editor completes `ctx` and warns of what does not exist. Outside this repo, copy the file and change the path.

```js
/** @type {import('../atalaya').ExtensionServer} */
```

```js
module.exports = {
  validateCard(card, input, ctx) {},   // after the core checks, before saving; throw ctx.error(msg, status) to refuse
  validateEpic(epic, input, ctx) {},
  keep(data) { return data; },         // what the board may hold of its data (ctx.data()), which everyone on a shared board sees: a list of what stays. On opening the board and in every write, also what comes from another computer. It must take anything
  onChange(changes, ctx) {},           // inside every board write (not undo or redo, not foreign), may touch and change more; if it throws, the write is refused
  onTurnOff(ctx) {},                   // when the person turns it off on the board: close what it has open, in the same write. If it throws, it is turned off all the same
  refuses(entry, ctx) {},              // before every write is saved, undo and import too: the reason why this person may not make it (403), or ''
  onCommit(entry, ctx) {},             // after every saved write (its history entry), outside the write; errors are only logged
  view(ctx) { return {}; },            // computed on GET /api/boards/:id → views[name]
  recap(ctx, { from, to }) { return {}; }, // what it adds to the summary of those days (GET …/recap → extensions[name])
  routes: { 'GET summary': (ctx) => ({}), 'DELETE prs/:key': (ctx) => [200, {}] },
  tools: [{ name: 'hours_summary', description: '…', route: 'GET summary', inputSchema: {type: 'object', properties: {}} }],
  tasks: [{ minutes: 10, atStart: true, run: async (ctx) => {} }],   // or seconds: 2
  api: {},                             // shared with other extensions (ctx.use(name)) and with tests
};
```

`ctx`, the same for every hook:

| Member | What |
|---|---|
| `board`, `name`, `user`, `config` | The board, the extension name, the current user, its settings on this board |
| `data()` | Its board data, `board.ext[name]` (created empty) |
| `touch(kind, id)`, `commit(extra?)` | Write like the core: `touch` before changing (`card`, `epic`, `ext:<name>`…), `commit` once after |
| `set(kind, id, value)` | Replace a whole object (`card`, `epic`, `columns`, `catalogs`…; `null` deletes it), touching it first |
| `commit({foreign: true, by})` | A change made by someone else (synchronization): `onChange` does not run, undo skips it, the cards keep their `updatedAt`/`updatedBy` and only get a new local `version`; `by` is the author in the history |
| `dir`, `writeJson(file, value)`, `appendLine(file, line)` | The extension's own folder `<data>/ext/<name>` (not created for you) and the core's lock-safe writes, also for files outside it |
| `readSecret(file)`, `writeSecret(file, text)` | For a key: the file is protected with the account of the system (`app/protect.js`), if there is somewhere to. `''` if it is not there; it throws if this account cannot open it |
| `notify()` | Tell the open pages the board changed (SSE) without a write |
| `column(role)`, `rank(columnId)`, `move(card, columnId)` | Columns by role, their position, move a card to the end of a column |
| `createCard(fields)` | Create a card with the core checks (call `commit` after) |
| `use(name)` | `api` of another extension |
| `keep(name, data)` | What the `keep` of another extension leaves of that data; the same data if it has none |
| `consentOf(name)` | Whether another member of a shared board can turn that extension on: `free`, it only changes the board; `ask`, it declares `programs` or the person installed it, and they have to accept it; `missing`, it is not installed ([sharing.md](sharing.md)) |
| `others()` | The other boards, `[{id, title, config}]`, with their settings of this extension |
| `error(message, status = 400)` | Error to throw |
| `lang` | Language of the page, for a text the extension leaves on the board |
| `now()`, `services` | Clock and injected services (tests pass fakes, e.g. `services.az`) |
| `params`, `query`, `body` | In routes |
| `before`, `via` | In validators (the card before the change, `null` when new) and in `onChange` (`via` of the write) |

Rules:

- **Routes** are mounted at `/api/boards/:id/ext/<name>/<path>` and only answer on boards that enable the extension. A handler returns the body, or `[status, body]`. Its writes are the user's: undoable.
- **Tasks** run every `minutes` or `seconds` (and once at start with `atStart`) for each board that enables the extension. Their writes are marked `via: <name>` and undo skips them. Tests pass `timers: false` to `createServer` and call `server.runTasks(name)`.
- If a route or a task throws, what it touched goes back to how it was. If `view` throws, the board opens with an empty view for that extension.
- On a shared board, `data()` and the fields of the extension may come from another computer without passing through its routes: the core gives them the declared type, the rest is checked by the extension.
- **Tools** become MCP tools, listed while some board has the extension on (the MCP sends `tools/list_changed` when that changes): the MCP adds the required `board` argument, fills `:params` of the route from the arguments, and sends the rest as the query (GET) or the body. A `GET` tool is marked as read only for the client.
- No dependencies, no build. External systems are read only unless the user's own tool decides otherwise; never store credentials.

### page.js

Plain script, loaded only for the extensions active on the current board. It asks for its data with `ctx.api`, which sends the key of the API (a `fetch` of its own answers 401), and it loads nothing from outside the computer, neither scripts nor images: `content-security-policy` stops it. What comes from the internet goes through `server.js`:

```js
Atalaya.register('git', {
  badges: (card, ctx) => [card.branch && { text: `⎇ ${card.branch}`, title: 'branch' }].filter(Boolean),
  header: (ctx) => [/* nodes next to the board selector */],
  detail: (card, ctx) => ({ node, read: () => ({ /* fields to save */ }) }),
  filters: (ctx) => [{ id: 'branch', label: 'Branch: all', options: [['main', 'main']], match: (card, value) => card.branch === value }],
  keys: { g: (ctx) => {} },            // single-key shortcuts (not while typing); the page keeps n, /, c, r, m and ? for itself
  highlight: (card, ctx) => ({ color: '#2e7d32', seconds: 120, title: 'changed by Luis' }),   // or null
  guide: (ctx) => ({ title: 'Share boards', nodes: [/* how to use it */] }),
  errors: { es: [[/^folder not found: (.+)$/, 'no existe la carpeta $1']] },   // its server's messages, for the page
});
```

- `blocked(text, ctx)` returns the reason of a block that the extension wrote, in the language of the page and with the detail this computer has, or `''`. On the board, write a reason without names or language: on a shared board everyone reads it, and two computers in different languages would rewrite it to each other. `ctx.blockedText(text)` gives it to other extensions.
- `locked(kind, what, ctx)` returns why this person cannot change something, or `''`: the page turns off its buttons and shows the reason. `kind`: `card`, `epic`, `board`, `columns`, `catalogs`, `extensions` or `back`; `what`: which one, if it is about one. What really refuses is `refuses`, in `server.js`.
- `recap(found, ctx)` returns what to show in the summary of the board (the `Yesterday` button) from `found`, what each `recap` of a `server.js` returned, by extension name: `{figures: [['6 h', 'on the clock']], cards: {'T-1': '2 h'}}`. A card with text that did not change column is listed too.
- `history(entry, ctx)` returns nodes to add to an entry of the history, next to who wrote it. `share` says there whether the change is signed (`entry.signs`).
- `badges` returns strings, `{text, title, className, tone, quiet}` (`tone`: `info|ok|warn|accent|bad`; `quiet: true` shows it only in the card detail, not on the card face), `{bar, over, label, title}` (a progress bar under the card; `bar` from 0 to 1) or nodes.
- `header` returns nodes for the top bar (buttons that open views).
- `detail` adds a part to the card dialog; `read()` returns the fields to send when saving (only changed ones are sent).
- `filters` adds selects to the filter bar (`label` is the "all" option, `options` are `[value, text]`); `keys` adds shortcuts.
- `highlight` draws a coloured frame around the card that fades out in `seconds`.
- `sharing` returns a warning for whoever is about to share the board, or `''`: it shows in the dialog of `share`.
- `guide` adds a part to its page in the Extensions section while the extension is active on the board (`title` is its heading): what needs code, such as choosing a folder or a repository. How it is used goes in `how.<lang>.md`. `ctx.openGuide()` opens that page.
- **What is not saved yet.** In a view (`ctx.openView`) and in `guide`, the fields inside a `<form>` count, with a `name` or without it: closing with something written asks first, and the page of the extension is not drawn again while someone writes in it. Fill the form before you open the view: what comes later looks like something the person wrote. A field that only searches, or chooses what to see, goes outside the form or inside something with `data-read`.
- `errors`: the server's messages are in English, also for agents; here goes their text in the other languages of the page. A message without one is shown as it comes.
- `ctx`: `board`, `view` (its `views[name]`), `data` (`board.ext[name]`), `config`, `me`, `lang`, `el(tag, class, text)`, `api(method, url, body)` (it gives up after 30 s and says so, but waits as long as it takes for the routes of extensions), `url(rest)` (its routes on this board), `run(promise)` (shows errors), `toast(text)`, `ask({title, text, input, choices, danger})`, `button(text, onClick, className)`, `copy(text, toastText)`, `avatar(personId)`, `openCard(id)`, `openGuide()` (its guide tab), `showBoard(id)`, `homepage` (the web of Atalaya), `docsLink('guide#share', text)` (a link to one of its sections; see [distribution.md](distribution.md)), `errorText(message)` (a server message in the language of the page), `openView(title, ...nodes)` (a dialog), `closeView()`, `refresh()`.
- The page already edits text, list and number fields that are not `readOnly` or `hidden`, with their `labels`; a text field with `"multiline": true` gets a textarea.
- CSS classes ready for views: `panel`, `panels`, `subline`, `row`, `stack`, `spacer`, `muted`, `chip` (with `tone-*`), `list` (`.sub` for a second line), `figures`, `segmented`, `ol.steps`, `details.box`, `file-pick`, `total`, and buttons `primary`, `ghost`, `danger`, `link`, `a.button`. No external fonts, icons or CSS.
- Texts in Spanish and English inside the file.

## Install one, and publish yours

In "Extensions" (menu on the left), "Install another", the user says where it is. It works for extensions and for packages (`app/install.js`):

| Source | How it is read | `commit` |
|---|---|---|
| `https://github.com/owner/repo`, or a folder in it (`…/tree/main/folder`) | The public address, without a session | The commit |
| The same, when the repository is private | `gh api`, with the user's own session, only after the public address answers 404. Atalaya never sees nor keeps a token | The commit |
| The full path of a folder or a `.zip` (this computer, a network drive, a synced company folder) | Read from there; dot-files are left out | `sha256` of its files, the same for the folder and its `.zip` |
| A `.zip` chosen or dropped on the page | It travels in the request: the browser does not say where it was, so there is no "Look for changes". To update it, choose the new one | The same `sha256` |

**By default, only what is in the catalog** (`web/community.json` on `main`, read each time from GitHub) is installed, at the commit that was reviewed, whatever branch or commit the address says: anything else gets 403 before it is downloaded, and without a connection to read the catalog, 502. "Allow other extensions" (`prefs.otherExtensions`), on the page and never through the MCP, opens the rest: any repository, a folder or a `.zip`. If nobody has touched it, it is on when there is already one that is not from the catalog. With it on, the address of one in the catalog still gives the reviewed commit, unless it names a branch or a commit. What was installed at the reviewed commit has `reviewed: true` in `.origin.json`. What is already installed goes on working either way.

The page shows what it is, whose, whether that version has been reviewed and which commit or fingerprint; only after accepting is exactly that installed in `<data>/extensions/<name>/` or `<data>/packages/<name>/`, with its origin in `.origin.json`. If it changed in between, 409: look again. It works at once, without a restart. "Look for changes" does the same with what is there now, and "Uninstall" asks to turn it off on every board first. At most 20 MB; a `.zip` with paths outside its folder, or with a password, is refused.

- **It is a program.** `server.js` runs with the user's permissions and `page.js` inside the page: there is no sandbox. That is why nothing is installed or updated on its own, and why the MCP has no tool for it: only the user installs, on the page. The MCP can turn on one that is already installed (`enable_extension`, which shows its `description`: name its settings there), but not write the settings of an `exclusive` one. Never do it for them through the API unless they ask for that extension.
- **What it touches** (`app/touches.js`): its page, the install dialog and the catalog say whether it runs programs, connects to the internet or reads and writes files, from what it declares (`programs` and `touches`) and from reading its code without running it. What the code does and `extension.json` does not declare is shown with a warning, and so is code that cannot be followed (`eval`, a `require` with a computed name, `vm`…); when updating, what is new is pointed out. Its own data (`ctx.dir`, `ctx.writeJson`) does not count. It searches the text, so it is a hint for whoever installs and whoever reviews: **it does not stop anyone who wants to hide something**.
- An installed extension that clashes or does not start is not installed, and the previous version stays. If it breaks later, it is left out at start with a line in `atalaya.log`, and Atalaya opens without it.
- One made by hand works too: put its folder in `<data>/extensions/` (or `<data>/packages/`) and restart.
- **Private ones** are those that did not come from a public repository: a folder, a `.zip`, a private repository, `config.json` or by hand. They carry `private: true` in `GET /api/extensions` and `GET /api/packages`. Their names never go to `atalaya.log`, "Look for changes" only asks the place they came from, and on a shared board they stay on this computer unless the user ticks them ([sharing.md](sharing.md)).
- **Who publishes it** (`changed` in the answer of `POST /api/app/extensions`): the next version is compared with the one installed, and the dialog warns if it comes from someone else. With a signature, by its key; without one, by the number of the GitHub account that owns the repository, which survives a change of name and is never reused. A folder or `.zip` without a signature has nothing to compare: sign what you hand out that way.
- **To sign one** (optional): `node app/sign.js <folder>` before publishing each version. It writes `atalaya-signature.json` (Ed25519 over the fingerprint of all its files; line endings do not count). The key is created once in `~/.atalaya/signing-key.pem`, protected with the account of the system: keep a copy with `node app/protect.js <new folder>` (put the `.pem` back in its place to use it), never share it. A signature that does not match the files is refused. **It says who publishes, not that it is good.**
- **To publish one:** a public repository with `extension.json` at the root (or a folder for each), `about` in Spanish and English, no dependencies and no build: what is in the repository is what runs.
- **To appear in the catalog of the web:** `node web/community.js add <address>` and a pull request with the change of `web/community.json`. The entry points to a commit: a person reviews that code, and the CI (`node web/community.js`) downloads it again and checks that it says the same, that it can be read whole (no minified code, no binaries, no `node_modules`), that it declares all it touches, that it names its author, license and versions of Atalaya, and that it says how it is used: `how.es.md` and `how.en.md`, at most 5000 characters each, next to each `extension.json`, also those of a package. The guide of an extension is kept in the entry and shown on its page of the catalog. It runs nothing of it. A new version is a new pull request. Whoever installs from the catalog gets that commit, and "Look for changes" offers the last one reviewed, not the last one published.

## Package

Extensions, columns and settings ready for a way of working. A folder with `atalaya-package.json` and, if it has any, its own extensions in `<package>/extensions/`. It is installed on the page like an extension (see above) and has its page in the same list. `~/.atalaya/config.json` (`{"packages": ["/path/to/package"]}`) still loads one from its own folder, for whoever develops it: that one is updated and removed there.

```json
{
  "name": "acme",
  "version": "1.0.0",
  "author": "…",
  "license": "…",
  "atalaya": ">=2.1.0",
  "about": {"es": {"title": "ACME", "text": "…"}, "en": {"title": "ACME", "text": "…"}},
  "extensions": {"hours": {}, "azure-prs": {"organization": "https://dev.azure.com/acme", "production": "prod"}},
  "board": {
    "columns": [{"id": "todo", "name": "To do", "role": "todo"}, {"id": "doing", "name": "Doing", "role": "doing"}, {"id": "done", "name": "Done", "role": "done"}],
    "catalogs": {"types": ["story"], "sizes": [{"id": "S", "hours": 2}], "validations": ["Reviewed"]},
    "ext": {"hours": {"workday": {}}}
  }
}
```

`author`, `license`, `atalaya`, `deprecated` and `about` mean the same as in an extension; the older `title` and `description` still work. A package goes in whole or not at all: if one of its extensions clashes or does not start, nothing of it is installed.

- **New board:** `POST /api/boards {title, package}` creates it with its columns, catalogs and extension data, and its extensions enabled. After that the board is independent: changing the package does not change existing boards.
- **On a board that exists:** `POST /api/boards/:id/package {package}` answers what it would do and writes nothing; with `apply: true` it does it, in one change that can be undone. It only adds: columns, types, sizes, validations, extensions, and settings the board does not have. What clashes stays as the board has it and is listed in `keep`; what stops it (a missing extension or role, an extension that can only be on one board) is in `problems`, and then `apply` is a 409.
 Extensions are chosen per board (`PUT /api/boards/:id/extensions`, or the board dialog on the page).

## Extensions in this repo

| Extension | Needs | What |
|---|---|---|
| `git` | | Card `project`, `branch` (inherited by subtasks), `commit`, `files`; epic `project` |
| `hours` | role `doing` | Clock while a card is in `doing`, from the moment the extension is turned on and not while it is off, within the workday (days with start, end and break, special workdays, vacations, holidays), manual adjustment (`spentH`), card `steps`, its hours in the summary of the board, today and week in the header. The page can fill in the holidays of a town of Spain: routes `towns` (by province) and `holidays?town=<INE code>` ask festivos.io (CC BY 4.0) only when the user presses the button; those not touched since carry `auto: true` in `workday.holidays` and are replaced when filling again. The town is kept in the browser, not on the board, which may be shared |
| `share` | | Shares a whole board or one epic through a shared folder (OneDrive, network drive): one journal per person and computer, merge by field type, conflict marks on cards (card field `conflicts`, route `resolve`, MCP tool `resolve_conflict`), presence, changes of others highlighted. See [sharing.md](sharing.md) |
| `docker` | | The panel of the Docker environments of this computer (`app/docker.js`; see [distribution.md](distribution.md)): routes `environments` (list, create, start, stop, update, empty, remove, backup, copy a board there or here). No fields and no MCP tools |
| `github` | role `done` | Pull requests and CI of one GitHub repository, read with the user's `gh` (only `pr list`, `run list`, `repo view`, `repo list` and queries of `api graphql`) every 2 minutes. Card field `pulls` (`#5`). Setting `onlyMe`: nothing is written and `view.links` has what it would link |
| `azure-prs` | `git`, roles `in-review`, `merged`, `done` | Azure DevOps pull requests and work items read with the user's `az` (only `list`, `show`, `query` and `rest` GET): link by project + repo + number, pieces and deployments by tag pattern, pushed commits, cards moved only forward and once for each change of state, automatic block with marker `[PR-n]`, read every 10 minutes (each `az` call is left after 60 seconds). "Search Azure": my active PRs (creator or reviewer) and my open work items per configured project, to link them to cards or create a card from a work item. Setting `onlyMe`: it reads, but does not move, block or add cards to a PR |

`github`, in detail:

- Settings: `repo` (`owner/name`), chosen in its page of the Extensions section (`PUT repo {repo}` checks that it exists; `GET repos` lists the user's), and `prefix` (optional, letters and digits).
- A card is linked by hand (`pulls`: `5`, `#5` or the address; the address of another repository is refused, and any address while the board has no `repo`), or on its own when the pull request is newer than the card and its branch is the card's `branch` (extension `git`) or its branch or title names the card: `T-12`, or only `ATA-12` with the prefix `ATA`. Before you name a branch or a pull request after a card, look at `prefix` in `github_status`.
- **Numbers repeat from board to board.** Without a prefix, `T-12` is not enough when another board of this computer reads the same repository without a prefix either, nor on a private board when the pull request is from another person (a bot counts as the user). Those are not linked: `views.github.unlinked` lists them as `[pull request, card]`, and `twin` is the title of the other board. The branch noted on the card always links.
- Pull requests from a fork are never linked on their own: in a public repository anyone could move cards with a title.
- Each reading brings the 50 newest pull requests, and the older ones linked with a card that is not in `done`, or that one of them blocks, in one GraphQL call of up to 100. A merged one is not read again. A card waits while one of its own did not fit; a number that does not exist does not count.
- Moves by role, only forward and once per change, so a card moved back by hand stays: draft → `doing`, open → `in-review` (if the board has it), all merged → `merged` or `done`. Blocks with the marker `[#5]` when the CI fails, there are conflicts or it is closed without merging; a block by hand is never touched. Its writes are `via: github`.
- What it reads stays in memory (`views.github`); the board only keeps the last role applied to each card. The reason of a block is one of `CI fails`, `merge conflicts` or `closed without merging`: the page translates it and adds which checks fail.
- Versions (`versions.js`): the git tags that are a version number (`v2.2.1`, `2.2`; not `v2.3.0-rc.1` nor `web@1.0.0`), the newest 20. A pull request came out in the version whose range of commits, from the previous tag, holds its merge commit, never by dates; one merged into the branch of another comes out with that one. A card, in the last version of its pull requests, and in none while one is unreleased. One GraphQL call per reading; the rest only when a tag, the main branch or a pull request changes, and a range already released is not read again. Up to 1,000 commits per version (`partial` if there are more) and the last 1,000 pull requests; `unknown` counts the merged ones whose version is not known.
- Planned versions: the card tags that are a version number with no git tag yet, with what is missing. `missed`, in a released one: cards with its tag that did not come out in it nor before; a done card without pull requests is not one of them. Nothing of this is written on the board.
- Route `GET versions?full=true` (`full` adds the titles). `views.github` has `version`, `unreleased` (commits) and `released` (`{"T-5": "v2.2.1"}`, `''` for unreleased).
- MCP tools: `github_status`, `github_sync`, `github_versions`.

Settings of `azure-prs`: `organization`, `projects` (where "Search Azure" looks; without them there is no search, and on a shared board nothing is read or linked: `view.needsProjects`), `user` (Azure user for the search; default: the account of `az account show`), `doneStates` (work item states that are not open, default `Closed`, `Done`, `Removed`), `typeMap` (work item type → card type, e.g. `{"Bug": "fix"}`; without an entry, a card type with the same name, case ignored, or none), `tagPattern` (regex with groups `env`, `piece`, `version`; default `^refs/tags/(?<env>[a-z]+)-(?<piece>.+)-(?<version>[^-]+)$`), `tagContains` (default `-{piece}-`), `pieceExclude` (default `\.Tests?$`), `production` (env that means done, default `prod`). The user, projects and states may not contain `"`, `'` or `%`. The two patterns come with the board, which may be someone else's: they run with `app/patterns.js`, which cuts one that takes more than a second.

Keys of `azure-prs`:

- A PR is `PR-<number>` and a work item `WI-<id>`: Azure numbers both per organization, so one board talks to one organization. The board only keeps `{key, number, project, repo}` of each PR (`ext['azure-prs'].prs`), `{key, id, project}` of each work item (`ext['azure-prs'].workItems`), and the last step applied to each card, so that one moved back by hand stays there (`ext['azure-prs'].applied`: `PR-7 T-1 in-review`). It is a list so that what two computers of a shared board note at once is joined; with only an epic shared it does not travel, and each computer applies each step once. What is read (titles, states, branches, commits, policies, deployments) is in `<data>/ext/azure-prs/<board>.json` of this computer and in `views['azure-prs'].prs` and `.workItems`, each with `error` if the session of the person cannot read it. So on a shared board each one sees what their own session can read. Linking the same number from another project or repo is refused with 409, so two PRs never mix.
- Card fields `prs` and `workItems` hold keys; a key must be linked on the board first.
- Routes: `GET search` (read only, nothing is saved; each PR has `linked` and `cards`, each work item `cards`), `POST link {card, pr: {number, project, repo} | workItem: {id, project, title, type, state}}`, `POST work-items/card {workItem, column?, epic?, group?}` (409 if a card already has it), plus `GET prs`, `POST prs`, `DELETE prs/:key`, `POST sync`.
- MCP tools: `azure_prs_list`, `azure_prs_link`, `azure_prs_unlink`, `azure_prs_sync`, `azure_search`, `azure_link`, `azure_work_item_card`.

## Tests

Each extension has its `*.test.js` next to it; run everything with `node --test "**/*.test.js"` from the repo root. A package runs its own tests with `node --test` in its folder, starting the core from this repo. External tools are never called in tests: pass recorded responses through `services`.
