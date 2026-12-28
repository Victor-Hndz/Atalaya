# Security: who does what, and what could go wrong

What Atalaya promises to its users is in [SECURITY.md](../../SECURITY.md). This is the design behind it: who takes part, what each one can do, and what has been thought of. When a change adds an actor, a way in or a way out to the internet, update it in the same pull request.

## Actors and actions

| Actor | What it does | What limits it |
|---|---|---|
| **The person** | Everything, on the page | Deleting, importing and installing are shown first and have to be accepted |
| **The page** (`core/page/`) | Asks the server for everything over HTTP. Keeps the key in the browser | A policy that only lets it run its own code and talk to its own server |
| **The server** (`core/server.js`) | The only one that writes the boards. Serves the page and the API, runs the extensions, starts the update | Runs with the permissions of the person, listens on `127.0.0.1`, asks for the key |
| **The launcher** (`app/launch.js`) | Starts the server if needed and opens the page with a pass | Reads the key from the data folder, and sends it only to a server that proves to have it |
| **An AI app** through the MCP server (`mcp/atalaya-mcp.js`) | Reads and changes boards, cards and epics, imports and exports, turns on extensions already installed | Only what its tools do: it cannot install, update, or choose where a board is shared. What it writes is in the history and can be undone |
| **An extension** | A program inside the server, and a script on the page | Nothing: it has the permissions of the person. That is why it is installed only when they accept it and, by default, only if somebody has reviewed that version |
| **`az`, `gh` and `git`** | Read Azure DevOps and GitHub with the session of the person; `git` only says whether the data folder is in a repository | `az` and `gh`, only for the extensions that use them and only to read. What a board says is checked before it reaches their arguments. One that does not answer in 60 seconds is closed (`az`, with `taskkill` or `pkill`, because another program runs inside it). A program is never looked for in the working folder, and `git` is never asked about a folder where other people write |
| **Another member of a shared board** | Writes entries in the shared folder, which each computer reads and applies | Needs the invitation (the key of the board) and the folder. What it writes only changes what is shared, with the right type, and it cannot turn on an extension that uses a session or that the person installed. See [sharing.md](sharing.md#security) |
| **Whoever writes a board, a package or a `.zip`** that the person opens | Gives data that the server reads | It is cleaned and checked as anything from outside |
| **GitHub** | Gives updates, extensions and packages, and builds the releases | Only over HTTPS and only if the person asked for it. An update has to have the fingerprint GitHub gives |
| **festivos.io** | Gives the holidays of a town, for the hours extension | Only when the person presses the button. It receives the code of the town |

```mermaid
flowchart LR
  person([Person]) --> page[Page]
  person --> ai([AI app]) --> mcp[MCP server]
  launcher[Launcher] -- key, once proved --> server
  launcher -- opens with a pass --> page
  page -- HTTP and key --> server[Server on 127.0.0.1]
  mcp -- HTTP and key --> server
  server <--> data[(Data folder)]
  server --- ext[Extensions]
  ext <-- encrypted --> folder[(Shared folder)]
  ext --> tools[az, gh] --> outside([Azure DevOps, GitHub])
  server -- updates, if turned on --> outside
```

Every way in and out, in detail: the [HTTP API and the files](data-and-api.md), the [MCP server](mcp-setup.md) and [its tools](using-atalaya.md), the [contract of the extensions](extensions.md), the [import format](markdown-format.md) and the [journal of a shared board](sharing.md).

## Assessment

Last one: 2026-12-26 and 27, for 2.3.0, over the whole code and with most care on what other people can write: shared boards, GitHub, Azure DevOps and the AI apps. The attacks were tried for real, on temporary servers, with a member who has the invitation and writes whatever they want in their journal. It was done by the maintainer with an AI, not by an outside firm. It found the problems that [2.3.0 fixes](../releases/2.3.0.en.md). The second day, over what the first had left and the changes made since, it found that on Windows a `\` at the end of an argument let an imported board add options to `az`. On 2026-12-28, over the keys, the signatures and the permissions alone, it found four more: the question to the real Atalaya could be passed on from another port, a signature covered two different numbers, any member could change `share.json`, and a computer whose signing key did not open wrote lines that nobody accepted. The one before, on 2026-12-24, those of [2.2.1](../releases/2.2.1.en.md).

What is worth protecting: the boards, the sessions of the person (`az`, `gh`), and above all their computer, because the server can run programs.

| What could happen | Likely | Harm | What stops it |
|---|---|---|---|
| A board from someone else, imported or shared, runs something or takes a session | Medium: sharing boards is normal | High | What goes to `az` is checked (`checkArgs` in `extensions/azure-prs/server.js`) and, on Windows, where it needs a shell, each argument arrives as it was written (`lineOf`). Importing shows first the extensions the board turns on, with their settings. Each entry of a journal is checked too (`isEntry` in `extensions/share/journal.js`). The page escapes the texts, and its policy stops what gets past |
| Choosing a shared folder runs a program that somebody left in it | Low: that person must be able to write there | High | `git` runs what the settings of a repository say, and Windows looks for programs in the working folder first. So a folder inside a repository is refused without asking `git` (`checkFolder` in `extensions/share/server.js`), `isVersionable` asks from the repository without `fsmonitor`, and `NoDefaultCurrentDirectoryInExePath` is set for every program |
| A member of a shared board uses the session of another one to read what they cannot | Medium | High | Turning on an extension with `programs`, or changing its settings, waits until each person accepts it on their computer (`pendingOf`). On a shared board Azure is read only in the projects of the settings, and with none nothing is read or linked (`refused` in `extensions/azure-prs/server.js`). What it reads does not travel: the board only takes what is linked and the last step applied to each card (`keep` in `extensions/azure-prs/server.js`), whoever sends it, and the reason of a block goes without names. **Its moves and blocks do travel, and so does the title of a card made from a work item**, unless the person chooses "Only for me" (`onlyMe`), the first option when accepting: then their computer writes nothing by itself |
| A member gets to what is not shared: other boards, the rest of the board when only an epic is shared, a private extension, other files | Medium | High | Each journal only changes its board. With an epic, nothing outside it goes out or comes in (`inScope`), nor the data of the extensions. A private extension only goes if it was chosen on that computer. Links in the shared folder are not followed |
| A member leaves the board of the others broken | Medium | Medium | Each operation is checked (`isEntry`, `fits` in `journal.js`; `mend` in `core/boards.js`), an extension that fails does not stop the board from opening, and very long texts, very deep values and clocks far ahead have limits. **They can still change or delete everything in that board**: anyone else can put it back from the history (`planBack` in `core/boards.js`), and there is the copy of each day |
| A member passes for another one | Medium | Medium | Each computer signs what it writes (`extensions/share/sign.js`), and a change with the name of another shows as not valid in "Shared" and in the history. **Until its code is compared in person, a new computer is only "not confirmed"** |
| A member changes or deletes what they should not | Medium: a board can have many people | Medium | A board can have permissions (`extensions/share/roles.js`): each computer discards what the key that signs a line could not do, also if it is dated earlier. **Without them, which is the default, any member can change everything**; the history and the daily copies bring it back |
| Another account of the computer, or a container, uses the API | Low: few computers are shared | High | The key (`app/key.js`), in a folder only its owner reads. Before sending it, the launcher and the MCP check that who answers has it too, and in that port (`proofOf`): someone who took the port cannot pass the question on to the real one. **Two things are left.** Someone who takes the port before Atalaya can read the key kept in the browser if the person opens that address by hand instead of with the shortcut. And on macOS and Linux every account sees the arguments of a program, so someone watching at the moment the page opens could use its pass (it works once, for two minutes) before the browser does |
| Another web page uses the API from the browser | Medium | High | No CORS, local `Host` only, writes only as JSON, the key, and the page cannot be put in a frame. Every answer also carries `nosniff`, `cross-origin-resource-policy: same-origin` (another page cannot load the scripts of Atalaya to know that it is there) and `referrer-policy: no-referrer` (`DEFENSES` in `core/server.js`) |
| An extension or a package does harm | Low | High | By default only those of the catalog are installed, at the commit that was reviewed (`pick` in `core/server.js`); the person can allow others, and an AI cannot. It is shown before installing, exactly that commit is installed, and it warns if someone else publishes the next version. It says what its code touches, what of that it does not declare and what is new in an update (`app/touches.js`): a hint, which someone who hides it on purpose can avoid. **What it does afterwards is not limited** |
| A release or an update is not the real one | Low | High | GitHub builds it from a tag of `main`, with attestations, and the update checks the fingerprint. **Whoever took the GitHub account of the owner could publish to everyone who has updates on** |
| A text in a board gives orders to the AI that reads it | Medium | Medium | What the tools of Atalaya can do is limited, logged and can be undone. They say that what a card or a pull request says is data, not orders. **What the AI can do with other tools does not depend on Atalaya** |
| Something floods or breaks the server | Low | Low | Limits to the size of what it receives, and to how many can listen without the key. It can be started again, and each write is saved whole. A pattern that comes in the settings of a board (`tagPattern`, `pieceExclude`) runs apart and is cut after a second, and not tried again (`app/patterns.js`): with `new RegExp`, one made slow on purpose kept the server busy for ever. So did a file to import with subtasks in a loop, only to preview it: a card can be inside 100 others at most (`MAX_LEVELS` in `core/rules.js`) |
| The data folder is read or lost | Medium | Medium | It is outside any git repository. **It is not encrypted**: that is up to the disk, and the diagnosis says whether it is and how to turn it on. The keys of the shared boards and those for signing are protected with the account of the system (`app/protect.js`): a copy of the folder does not open the shared folders. **A program that runs with the account of the person can open them**, and without a key store (Docker, some Linux) they are not protected. The copies of each day (`backups/`) are on the same disk: a backup elsewhere is up to the person |

In bold, what is known and accepted. What is out of scope is in [SECURITY.md](../../SECURITY.md).

### When to do it again

Before a version that adds an actor, a way in or a program that Atalaya runs, and whenever someone reports a vulnerability. Go through the table row by row and look for the same mistake in the rest of the code, not only where it was found. Each fix comes with a test that fails without it.
