# Connecting the MCP server

`mcp/atalaya-mcp.js` is an MCP server over stdio (JSON-RPC 2.0, one message per line), with no SDK and no dependencies. It calls the HTTP API, so **Atalaya must be running** (`node core/server.js`). It never writes files. If the client starts before Atalaya, it only sees the core tools: after the first call that gets an answer, the server tells it to read the list again (`notifications/tools/list_changed`); a client that ignores this needs a restart of the MCP server.

- Tools: see [using-atalaya.md](using-atalaya.md). Resources: `atalaya://guide` and `atalaya://markdown-format`. The usage rules also come in the `instructions` of `initialize`.
- Environment: `ATALAYA_URL` (default `http://127.0.0.1:6431`). Point it to another port to use a test server, for example the demo: `http://127.0.0.1:6439`.
- Replace `/path/to/Atalaya` below with the folder of this repo. On Windows use forward slashes (`C:/Users/me/source/repos/Atalaya/...`) or escaped backslashes in JSON.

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

Settings → Developer → Edit Config opens `claude_desktop_config.json` (Windows: `%APPDATA%\Claude\`, macOS: `~/Library/Application Support/Claude/`). Add:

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
