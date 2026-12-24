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
| **An extension** | A program inside the server, and a script on the page | Nothing: it has the permissions of the person. That is why it is installed only when they accept it |
| **`az` and `gh`** | Read Azure DevOps and GitHub with the session of the person | Only for the extensions that use them, and only to read. What a board says is checked before it reaches their arguments |
| **Another member of a shared board** | Writes entries in the shared folder, which each computer reads and applies | Needs the invitation (the key of the board) and the folder. See [sharing.md](sharing.md#security) |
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

Last one: 2026-12-24, for 2.2.1, over the whole code. It was done by the maintainer with an AI, not by an outside firm. It found the problems that [2.2.1 fixes](../releases/2.2.1.en.md).

What is worth protecting: the boards, the sessions of the person (`az`, `gh`), and above all their computer, because the server can run programs.

| What could happen | Likely | Harm | What stops it |
|---|---|---|---|
| A board from someone else, imported or shared, runs something or takes a session | Medium: sharing boards is normal | High | What goes to `az` is checked (`checkArgs` in `extensions/azure-prs/server.js`) and so is each entry of a journal (`isEntry` in `extensions/share/journal.js`). The page escapes the texts, and its policy stops what gets past |
| Another account of the computer, or a container, uses the API | Low: few computers are shared | High | The key (`app/key.js`), in a folder only its owner reads |
| Another web page uses the API from the browser | Medium | High | No CORS, local `Host` only, writes only as JSON, the key, and the page cannot be put in a frame |
| An extension or a package does harm | Low | High | It is shown before installing, exactly that commit is installed, and it warns if someone else publishes the next version. **What it does afterwards is not limited** |
| A release or an update is not the real one | Low | High | GitHub builds it from a tag of `main`, with attestations, and the update checks the fingerprint. **Whoever took the GitHub account of the owner could publish to everyone who has updates on** |
| A text in a board gives orders to the AI that reads it | Medium | Medium | What the tools of Atalaya can do is limited, logged and can be undone. **What the AI can do with other tools does not depend on Atalaya** |
| Something floods or breaks the server | Low | Low | Limits to the size of what it receives. It can be started again, and each write is saved whole |
| The data folder is read or lost | Medium | Medium | It is outside any git repository. **It is not encrypted**: that is up to the disk. The copies of each day (`backups/`) are on the same disk: a backup elsewhere is up to the person |

In bold, what is known and accepted. What is out of scope is in [SECURITY.md](../../SECURITY.md).

### When to do it again

Before a version that adds an actor, a way in or a program that Atalaya runs, and whenever someone reports a vulnerability. Go through the table row by row and look for the same mistake in the rest of the code, not only where it was found. Each fix comes with a test that fails without it.
