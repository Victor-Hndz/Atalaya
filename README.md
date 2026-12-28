<div align="center">

<img src="docs/img/logo.svg" alt="" width="84" height="84">

# Atalaya Kanban

**A local Kanban board, with no account, that your AI can use too.**

[![CI](https://github.com/Victor-Hndz/Atalaya/actions/workflows/ci.yml/badge.svg)](https://github.com/Victor-Hndz/Atalaya/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Victor-Hndz/Atalaya)](https://github.com/Victor-Hndz/Atalaya/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![WCAG 2.2 AA, self-assessed](https://img.shields.io/badge/WCAG_2.2-AA_self--assessed-047857)](#accessibility)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18670/badge)](https://www.bestpractices.dev/projects/18670)
[![OpenSSF Baseline, level 2](https://www.bestpractices.dev/projects/18670/baseline)](https://www.bestpractices.dev/projects/18670/baseline-2)

**English** · [Try it in your browser](https://victor-hndz.github.io/Atalaya/en/demo/) · [Web and guide](https://victor-hndz.github.io/Atalaya/en/) · [Español](README.es.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/board.en.dark.png">
  <img src="docs/img/board.en.png" alt="An Atalaya board with four columns and the cards grouped by epic">
</picture>

</div>

- **Local.** It only listens on `127.0.0.1`, needs no account and does not go out to the internet unless you turn it on. Your data is in `~/.atalaya/` ([privacy](https://victor-hndz.github.io/Atalaya/en/privacy.html)).
- **Nothing to install.** Extract the folder on Windows, macOS or Linux and open it. No administrator rights.
- **Made for AI too.** An MCP server gives Claude, Gemini, GitHub Copilot, Codex, Cursor and others the same board you see, and everything they do is in the history.
- **Undo without fear.** Every change is kept with its author; `Ctrl+Z` undoes yours, `Ctrl+Y` redoes them and, if something goes very wrong, the board goes back to how it was at any moment.
- **Shared without a server.** Several people on the same board through a folder you all have, such as OneDrive. The board is encrypted there: only whoever has your invitation, which Atalaya writes for you, can open it. If you want, you decide who reads and who changes it.
- **Light.** No dependencies, and each change is saved in thousandths of a second: [the figures, their limits and how to repeat them](https://victor-hndz.github.io/Atalaya/en/performance.html).
- **In English and Spanish**, with light and dark mode.

## Get started on Windows

Open Terminal from the Start menu (on Windows 10, PowerShell), paste this command and press Enter. It downloads the `Atalaya` folder to your user folder and opens it in your browser:

```
cmd /c "curl -fLo Atalaya.zip https://github.com/Victor-Hndz/Atalaya/releases/latest/download/Atalaya-win-x64.zip && tar -xf Atalaya.zip && del Atalaya.zip && Atalaya\Atalaya.cmd"
```

The welcome helps you with the rest: your name, a desktop shortcut, the extensions, your AI and a guided tour.

Or with the zip:

1. Download [`Atalaya-win-x64.zip`](https://github.com/Victor-Hndz/Atalaya/releases/latest/download/Atalaya-win-x64.zip), from the latest release.
2. Extract the whole zip wherever you like and double-click `Atalaya`. It opens in your browser.

With the zip, Windows may ask the first time, because it comes from the internet and is not signed. So that it does not: before extracting it, right click on the zip, "Properties", tick "Unblock" and accept. Each published version is built by GitHub from this code, and anyone can check it: `gh attestation verify Atalaya-win-x64.zip --repo Victor-Hndz/Atalaya`.

To update, choose in "Guide and help", "On your computer", whether Atalaya tells you about new versions or installs them on its own; until you do, it looks for none. By hand: close Atalaya from its menu and replace the folder with the new one. Your data is not in it.

## Get started on macOS or Linux

[Get started](https://victor-hndz.github.io/Atalaya/en/start.html#macos) has the command that downloads the folder for each system: Mac with an Apple chip, Mac with Intel and Linux x64. Then open `Atalaya.command` (macOS) or `atalaya.sh` (Linux) and everything is the same as on Windows. They are new and have not been tried on a real Mac yet, only in the automatic tests: if something fails, [tell us](https://github.com/Victor-Hndz/Atalaya/issues/new/choose).

## With Docker

Download [`compose.yaml`](compose.yaml) and, in its folder:

```
docker compose up -d
docker exec atalaya node app/key.js
```

The second one writes the address that opens it, only on your computer: it carries the key for your browser, and later http://127.0.0.1:6431 is enough. The boards stay in a volume. To update: `docker compose pull` and the same again.

It keeps the time of Madrid. If yours is another, write it in a file called `.env` next to `compose.yaml`, for example `TZ=America/New_York`, and run `docker compose up -d` again.

If you already use Atalaya and want another one for tests, or to keep boards apart, turn on the "Docker environments" extension: it creates them, empties them and copies boards between them without touching yours.

## Run it from the repo

You need Node 22 or later, on Windows, macOS or Linux. There is no `npm install` and no build.

| Command | What it does |
|---|---|
| `npm start` | Starts Atalaya in the background, if it was not running, and opens it at http://127.0.0.1:6431 |
| `npm run server` | The server in this console, until Ctrl+C |
| `npm run demo` | A demo with sample data at http://127.0.0.1:6439. It is deleted on Ctrl+C |
| `npm run portable` | Builds in `dist/` the folder for the system you run it on, with Node inside, and its compressed file |
| `npm test` | All the tests |
| `npm run types` | Checks the types. It downloads TypeScript to `dev/types/`: Atalaya does not need it |
| `npm run a11y` | The accessibility check, with the Edge or Chrome you have |
| `npm run bench` | Measures how long it takes and how much room it needs, with the Edge or Chrome you have and made-up boards. About a minute |
| `npm run prerelease` | Everything to try before a release: the page in three browsers, in Chrome on an Android (with the Android SDK) and in Safari on a Mac, iPhone and iPad (on GitHub's Macs), the portable folder on Ubuntu and Fedora (with Docker), the tests and accessibility, with one report. It downloads Playwright to `dev/prerelease/`: Atalaya does not need it |

To pass options, call Node directly: `node core/server.js --port 7000`, `node dev/demo.js --lang es`.

## Connect your AI

In Atalaya, open **Guide and help → Connect an AI** and press the button of yours. To do it by hand, or with another app that accepts local MCP servers, see [mcp-setup.md](docs/ia/mcp-setup.md).

Browser chats (Microsoft Copilot, Gemini, ChatGPT) cannot reach a program on your computer. For them there is a copy and paste route in the same place, and you see the changes before applying them.

## Extensions

They are chosen per board, in **Extensions**, in the menu on the left: each one has its page with what it does, what it needs, how it is used and its settings.

| Extension | What it adds |
|---|---|
| Share boards | Several people on the same board through a shared folder, with conflict marks |
| Hours | Time per card within your workday, with vacations and summaries |
| Git | Project, branch, commits and files of each card |
| GitHub | Pull requests and CI of a repository, linked to the cards, which move as they progress, and what came out in each version. Read only |
| Azure DevOps | Pull requests and work items linked to cards. Read only |

There you can also install those made by others: paste the address of one in the catalog, see what it is and whose, and accept. For the rest, such as a folder or `.zip` your company gives you, tick "Allow other extensions" first. Packages are installed the same way: extensions, columns and settings ready for a way of working, for a new board or to add to yours. An extension is a program, so install only those of people you trust.

You can [write your own](docs/ia/extensions.md) without touching the core.

## Accessibility

Atalaya aims at level AA of [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Everything can be done with the keyboard, with a finger and without dragging, at 400 % zoom, and with the high contrast themes of Windows. An automatic check goes through every screen on each change.

It is a self-assessment, not a certificate. It has been tried with Windows Narrator, not with other screen readers. [What it meets and its limits](https://victor-hndz.github.io/Atalaya/en/accessibility.html). If something gets in your way, [tell us](https://github.com/Victor-Hndz/Atalaya/issues/new/choose): it counts as a bug.

## Contributing

Bugs, ideas and pull requests are welcome, in English or Spanish. Start with [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

The code is explained in [AGENTS.md](AGENTS.md) (rules and map) and [docs/ia/](docs/ia/).

## License

[MIT](LICENSE). The downloadable folder also carries Node.js, with its own license in `runtime/LICENSE`.
