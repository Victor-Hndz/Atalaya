# Connecting the MCP server

`mcp/atalaya-mcp.js` is an MCP server over stdio (JSON-RPC 2.0, one message per line), with no SDK and no dependencies. It calls the HTTP API, so **Atalaya must be running** (its shortcut, `npm start` or `node core/server.js`). It never writes files. It speaks both ages of the protocol: the 2026-07-28, where each request says its version and who it is in `_meta` (`server/discover`, `subscriptions/listen`), and the ones before it, which start with `initialize` (2025-11-25, 2025-06-18, 2025-03-26 with its batches, 2024-11-05). A new version goes at the front of `PROTOCOLS`. If the client starts before Atalaya, it only sees the core tools: after the first call that gets an answer, the server tells it to read the list again (`notifications/tools/list_changed`); a client that ignores this needs a restart of the MCP server.

- Tools: see [using-atalaya.md](using-atalaya.md). Resources: `atalaya://guide` and `atalaya://markdown-format`. The usage rules also come in the `instructions` of `server/discover` and `initialize`.
- Environment: `ATALAYA_URL` (default `http://127.0.0.1:6431`). Point it to another port to use a test server, for example the demo: `http://127.0.0.1:6439`.
- The key of the API: the server reads it from the data folder that Atalaya says, so nothing has to be set. It has to run with the same user of the computer (or inside the container, with `docker exec`). An AI app that was open while Atalaya was updated from 2.2.0 or earlier has to be restarted.
- Replace `/path/to/Atalaya` below with the folder of this repo. On Windows use forward slashes (`C:/Users/me/source/repos/Atalaya/...`) or escaped backslashes in JSON.

## From the page (the easy way)

"Guide and help" → "Connect an AI" lists the AI apps found on the computer and adds or removes the entry with one button. It uses the Node and the folder Atalaya runs with, touches nothing else in the file and keeps the previous one as `<file>.before-atalaya`, which uninstalling Atalaya deletes. Restart the AI app after it. The list is data, `app/ai-clients.json`: to support another app, add its settings file there, and in `says` the name it gives itself on connecting, if it is not its `id`: the history shows the changes made with each AI by its name.

| App | Settings file it writes |
|---|---|
| Claude Code | `~/.claude.json` |
| Claude Desktop | `claude_desktop_config.json` (see below) |
| Gemini (Antigravity) | `~/.gemini/config/mcp_config.json` |
| Gemini CLI (company licences) | `~/.gemini/settings.json` |
| GitHub Copilot (VS Code and CLI) | `~/.copilot/mcp-config.json` |
| Codex | `~/.codex/config.toml` (only the table `[mcp_servers.atalaya]`; if the servers are written in another way, it changes nothing and says so) |
| Cursor | `~/.cursor/mcp.json` |

The browser chats (**Microsoft Copilot**, Gemini, ChatGPT) and Copilot Studio only accept remote MCP servers, and Atalaya is local only. For them the same tab has a copy and paste route: "Copy the board" copies it as Markdown with instructions, and the answer of the chat goes into Import, which shows the changes before applying them.

The rest of this page is how to do it by hand.

## Claude Code

For all your projects:

```
claude mcp add --scope user atalaya -e ATALAYA_URL=http://127.0.0.1:6431 -- node /path/to/Atalaya/mcp/atalaya-mcp.js
```

Or for one project, in `.mcp.json` at its root (check it is ignored by git if the path is personal):

```json
{
  "mcpServers": {
    "atalaya": {
      "command": "node",
      "args": ["/path/to/Atalaya/mcp/atalaya-mcp.js"],
      "env": { "ATALAYA_URL": "http://127.0.0.1:6431" }
    }
  }
}
```

Check with `claude mcp list`, or `/mcp` inside a session.

## Claude Desktop

Settings → Developer → Edit Config opens `claude_desktop_config.json` (Windows: `%LOCALAPPDATA%\Claude-Data\claude_<id>\` in current versions, `%APPDATA%\Claude\` in older ones; macOS: `~/Library/Application Support/Claude/`). Add:

```json
{
  "mcpServers": {
    "atalaya": {
      "command": "node",
      "args": ["/path/to/Atalaya/mcp/atalaya-mcp.js"],
      "env": { "ATALAYA_URL": "http://127.0.0.1:6431" }
    }
  }
}
```

Restart Claude Desktop.

## VS Code (GitHub Copilot agent mode)

`.vscode/mcp.json` in a workspace, or the user `mcp.json` (command palette: "MCP: Open User Configuration"):

```json
{
  "servers": {
    "atalaya": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/Atalaya/mcp/atalaya-mcp.js"],
      "env": { "ATALAYA_URL": "http://127.0.0.1:6431" }
    }
  }
}
```

Start it from the file (Start link) or "MCP: List Servers", then use Copilot Chat in Agent mode.

## Gemini (Antigravity) and Gemini CLI

Antigravity: `~/.gemini/config/mcp_config.json`. Gemini CLI: `~/.gemini/settings.json`. The same `mcpServers` entry as Claude Desktop in both.

## Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.atalaya]
command = "node"
args = ["/path/to/Atalaya/mcp/atalaya-mcp.js"]
env = { ATALAYA_URL = "http://127.0.0.1:6431" }
```

Check with `codex mcp list`.

## Cursor

`~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "atalaya": {
      "command": "node",
      "args": ["/path/to/Atalaya/mcp/atalaya-mcp.js"],
      "env": { "ATALAYA_URL": "http://127.0.0.1:6431" }
    }
  }
}
```

Enable it in Settings → MCP.

## Check by hand

With Atalaya running (PowerShell or bash):

```
'{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_boards","arguments":{}}}' | node mcp/atalaya-mcp.js
```

An `isError` result saying Atalaya is not reachable means the server is not running or `ATALAYA_URL` is wrong.
