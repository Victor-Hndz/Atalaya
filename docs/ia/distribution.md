# How Atalaya reaches a computer

Four ways, with the same code and no build: the portable folder for Windows, macOS and Linux, Docker, a clone of the repository, and the Microsoft Store (the package is ready, not published yet). Files: `dev/build-portable.js`, `dev/build-store.js`, `Dockerfile`, `compose.yaml`, `.github/workflows/release.yml`, `app/launch.js`.

## A release

Merge into `main` the pull request that raises `version` (with its `docs/releases/`), then tag that commit `v<version>` at once: the web already tells what is new in it. Its links and those of the README go to `releases/latest/download/`, so until the release is out they give the one before. `release.yml` does the rest, and what fails, fails before anybody sees the version:

| Job | What it does |
|---|---|
| `check` | The version is like `2.1.0` (no `-beta`: the Store does not admit it) and says what is new. The tag matches `package.json`, is in `main` and is newer than the latest release |
| `ci` | The whole `ci.yml` |
| `build` | On each system, `.github/test/`: the tests, and the portable folder made and started. On Windows also the package for the Store, installed and tried |
| `image`, `try-image` | The Docker image for amd64 and arm64, uploaded **without a tag** and started by its digest on both processors |
| `publish` | Only if all of the above passed: a draft release with the four files, each one also under a name without the number, and their lists of components, then the tags `<version>` and `latest` on the image already tried, and the draft becomes the release |
| `verify`, `verify-origin` | What was published, as a person gets it: on each system an old portable folder finds it, checks its fingerprint, updates and starts (`dev/check-release.js`); the attestations are valid; the image can be downloaded without a session. A failure here is after publishing: fix it and publish another version |

- **Rehearsal:** the same workflow, without publishing anything, in each pull request that touches how it is published or raises the version, and by hand (Actions, Release, Run workflow).
- **If it fails before `publish`** nothing is visible: fix it, delete the tag and push it again. If `publish` fails, run its failed jobs again: it makes the draft again.
- **The first time**, the image is private: `verify-origin` fails and says where to make it public (Packages, atalaya, Package settings, Change visibility). Then run that job again.
- **Microsoft Store is still by hand**: see [below](#microsoft-store).

The files and the image get an attestation: `gh attestation verify <file> --repo <owner>/<repo>` proves that GitHub built it from this code. Each one says what it carries (SBOM): each folder in a `.cdx.json` with its name, next to it in the release (CycloneDX: Atalaya, Node and the libraries inside Node, from `process.versions`; `bom()` in `dev/build-portable.js`), and the image in its own attestation (`docker buildx imagetools inspect <image> --format "{{ json .SBOM }}"`).

What is tried on each system is in `.github/test/`, used by `ci.yml` (Linux and Windows), `macos.yml` and `release.yml`. The workflows that make or try the folders ask `actions/setup-node` for `check-latest`: without it, it takes the Node that GitHub keeps on that machine, and the Intel Macs were months behind. `publish` stops if the folders do not have all the same Node. macOS is apart because GitHub sometimes has no Mac free and cancels the job after 15 minutes: read its annotation before looking for a bug, and run it again. When that happens in a release, `retry-release.yml` does it on its own (`dev/retry-release.js`): it asks again for up to three hours, only for what never started. What failed is not repeated. It runs on each pull request, not on `main`, and on an Intel Mac: the ARM ones run out far more often, so they are kept for what needs them, the ARM folder that `release.yml` builds and tries.

The `Dockerfile` pins `node:24-alpine` by digest: a fix in that image only arrives by merging the pull request that Dependabot opens each week.

`scorecard.yml` runs OpenSSF Scorecard on each push to `main` and every Monday, for internal use: the result is in Security › Code scanning and is not published. The score is not a goal: several checks ask for more than one maintainer or for months of history. It runs through an action of this repository (`.github/scorecard/`), because the official one, even pinned to a commit, downloads its program by version number; here it is pinned by digest and Dependabot raises it. Only the actions of GitHub and of this repository are allowed in its settings: one from anybody else does not start.

One release with one file per system, never one release per system: Atalaya updates from `releases/latest` and takes from it its own file. `fileOf` in `app/update.js` gives the names, for who builds and for who looks for them: `Atalaya-<version>-win-x64.zip`, `-mac-arm64.tar.gz`, `-mac-x64.tar.gz` and `-linux-x64.tar.gz`. Each one also goes up without the number (`Atalaya-win-x64.zip`): it is the one that the web and the README link to. The release is made at once, when all of them are ready.

### What each version says

`docs/releases/<version>.es.md` and `.en.md`, with three sections that must say something, even if it is "Nothing": what changes, what the user has to do and what those who publish extensions have to do (`SECTIONS` in `app/releases.js`). Write them in the change that raises `version`: without them the tests fail and `release.yml` does not publish. They are shown:

- in the note of the GitHub release (`node app/releases.js`), before the list of pull requests that GitHub adds;
- on the web, `releases.html`;
- in the page, before updating (read from the note of the release, only the language of the page) and once after it (`GET /api/app/notes`, `prefs.seenVersion`).

Write them for the person who uses Atalaya: what they notice and what they have to do, not what changed in the code.

## Before a release

```
node dev/prerelease.js [--only webkit,linux] [--lang es|en] [--no-open]
```

It tries on this computer what the CI does not, or not in one place, and leaves one report in `dist/prerelease/index.html`: what is good, what fails, **what was not tried**, and a picture of every screen in every browser and size, to look through. Run it before pushing the tag.

**Only with a release.** These tests are long and some cost money, so no commit and no ordinary pull request launches them, neither here nor on GitHub: a workflow that runs any of them starts from `release.yml` or by hand, never on `pull_request` or `push` to `main`. The only exception is a pull request that changes the tests themselves, to prove that they work. `ci.yml` is what every pull request gets.

It exits with an error if something fails, not if something is missing: read the report.

| Lane | What it tries |
|---|---|
| `chromium`, `firefox`, `webkit` | At computer, tablet and phone size: a common journey (create, edit, two people at once, move with the menu, the keyboard and the mouse, undo, export and import, live changes, theme, turning the device), checked against the API, and every screen of `dev/screens.js` with the measures of `dev/a11y.js` |
| `linux` | The portable folder, built in a Linux container, on a clean Ubuntu and Fedora without Node and as a normal user: open, save, MCP, applications menu, reopen, update with a made-up release. It needs Docker |
| `android` | The real Chrome of Android in a virtual phone, which is also a tablet: the web and its demo first, because that is what people open on a phone (Atalaya only opens on its own computer), then the journey of the browsers, and every screen at phone size. It adds what a small window does not have: the address bar, the on-screen keyboard, touch and turning. It needs the Android SDK (Android Studio) with a Google Play image; without them it is reported as not tried |
| `safari` | The real Safari on a Mac, and on the iPhone and iPad of its simulators, on GitHub's Macs (`.github/workflows/safari.yml`): the web and its demo, the journey and every screen, plus dragging and the keyboard on the Mac with the system's own mouse and keys. It needs `gh` signed in and the commit pushed; without them it is reported as not tried |
| `tests`, `a11y`, `web` | The tests and the types; the accessibility check of the page and of the web |
| `safety` | `test/safety.test.js` and `test/random.test.js` with `ATALAYA_LONG=1`: 40 sudden stops while it saves, 8 writers with 800 changes on one card, 3,000 random histories of a shared board, and badly made lines, permissions and files to import, also at random (with other seeds each time: a failure says its own). Every change runs the short ones. The page "Performance" says these numbers: change both |
| `bench` | `node dev/bench.js`, alone, against `web/benchmarks.json`: fails if something takes much longer. It only compares on the same kind of computer and the same Node as the saved figures |
| `claude`, `copilot`, `antigravity`, `codex` | **Only when named** (`--only claude,codex`): each spends the plan of whoever runs it, and needs its program installed and signed in, or it is reported as not tried. The AI, connected with the file that Atalaya writes, gets the tasks of `TASKS` (`dev/prerelease/ai.js`) in a person's words, and the board says whether it did them: create, find a card by its description, keep what someone else changed at the same time, write down a list, and show the plan of an import before applying it |

- **A result is only for the code it tried**: the content of the files, committed or not. After any change the lanes are back to "not run". `--only` repeats some and keeps the others.
- **WebKit is not Safari.** Playwright's WebKit for Windows does not deliver custom types when dragging, so there that step is reported as not tried; the `safari` lane tries it in the real one.
- A new step of the journey goes in `JOURNEY` (`dev/prerelease/browsers.js`), a new lane in `LANES` and what no lane tries in `MISSING` (`dev/prerelease.js`). A step that a browser cannot try gets a `skip` with the reason, never a silent pass.
- Playwright and its browsers stay inside `dev/prerelease/node_modules/`: in the folder it shares with the whole computer, installing deletes browsers that it believes nobody uses.
- **An AI does not always do the same**: each task is tried twice, and a third time if they differ; two good ones pass. Each try has its own Atalaya with sample data, an empty folder, a time limit and permission only for the tools of Atalaya. Permission is not enough (without asking, some read files or list the open programs), so their other tools are taken away too. Antigravity has no way to do that nor to ignore the user's settings: the lane watches it and stops at the first thing it does outside Atalaya. A lane for Copilot stops at once if the user's organization blocks MCP servers. Ten tasks can use up most of the weekly allowance of a free Antigravity account. What each one said stays in `dist/prerelease/<ai>/`. When a task fails, look first at what `mcp/atalaya-mcp.js` tells the AI: that is what these lanes test. Another AI is another entry in `AIS`; before trusting it, ask it to run a command and to read a file outside its folder.
- `android` makes its own phone in `dist/prerelease/android/` (about 5 GB) and deletes it when it ends; it never touches the ones of the person. It is in airplane mode and without Google Play, which would start updating everything. It runs alone, after the other lanes, and takes about 6 minutes: with others at the same time it is too slow and steps fail for no reason. If the lane is cut short, turn the phone off with `adb -s emulator-5580 emu kill`.
- `safari` runs on GitHub and this computer only waits, about 20 minutes if there are Macs free. `dev/prerelease/safari-github.js` launches the workflow for the current commit (or takes the run it already has), and asks again, up to four times, when GitHub finds no Mac: **no Mac is "not tried", never a failure**. `release.yml` does the same on each tag, and there a real failure stops the release. The workflow can only be launched once it is in `main`.
- In `safari`, Playwright is not used, because it cannot drive Safari: `dev/prerelease/safari.js` talks to Apple's `safaridriver` through an object with the methods of a Playwright page that the journey uses. If a new step needs another method, add it there. The desktop runs on `macos-15-intel`, because on `macos-26-intel` `safaridriver` cannot open it; the simulators, on `macos-26-intel`.
- The simulator is slow and Safari may take a tap for a long press: each tap checks that the page got its click and is repeated. If the simulator closes Safari, another session is opened and that part is repeated once; the report says so, and a second time is a failure. After pressing a link to another page, run nothing in the one that is leaving: it hangs `safaridriver` or kills the session. Ask it for the address instead. Turning the device and typing with its keyboard cannot be done there, and the report says so.
- **Heights are `dvh`, never `vh`**: on a phone `100vh` also counts what the address bar covers, and the last button ends up out of reach.
- **Claude Desktop, VS Code and Cursor are tried by hand**, one at a time:
  1. In the real Atalaya, connect it with its button, restart it and ask "What boards do I have in Atalaya?". It only reads, and it proves that the app reads the file Atalaya writes.
  2. Start `node dev/demo.js`. Its buttons write to a made-up home, so add its entry by hand: copy the one that "Connect an AI" of the demo shows for other apps, call it `atalaya-demo` and turn off `atalaya` in the app, so that nothing reaches the real boards.
  3. Ask for the tasks of `TASKS` in the words of their `says`. In `conflicto`, change the card in the page while the AI works. `importar` has to show the plan and wait for a yes.
  4. Look at the board and its history, not at what the AI says. Then remove `atalaya-demo` and turn `atalaya` on.
- **A browser chat is tried by hand too**: in the demo, "Copy the board", paste it in the chat with a request that changes one card and adds two, and paste the answer in Import. The plan must show only that. Chats ask to verify that a person is there: no script does it.
- `linux` cannot use the distribution's desktop: it checks that the menu entry is written, not how it looks.

## Dependencies

What reaches the user has two parts: the code of this repository and Node.js. There are no packages from npm in it, and adding one is not accepted ([philosophy.md](philosophy.md)).

| What | For | Where it comes from | Pinned by |
|---|---|---|---|
| Node.js, in the portable folders | Running Atalaya | The official builds, through `actions/setup-node` | The latest of its major version on the day of the release. The `.cdx.json` of each file says which one it was |
| `node:24-alpine` | The Docker image | Docker Hub | Digest, in `Dockerfile` |
| TypeScript and `@types/node` | Checking the types, in development | npm, with `npm ci` | `dev/types/package-lock.json` |
| Playwright and its browsers | Trying the page before a release | npm, with `npm ci`, and Playwright | `dev/prerelease/package-lock.json` |
| The actions of the workflows | CI and releases | GitHub, only its own | Commit |
| Scorecard | Reviewing the repository | ghcr.io | Digest, in `.github/scorecard/Dockerfile` |

- **Choosing one.** First, whether Node, the browser or the code already does it. If not, only for development, in its own folder of `dev/`, from a known project that is maintained and has an open source license, and pinned. `npm ci` runs with `--ignore-scripts`: installing runs nothing of theirs.
- **Keeping them up to date.** Dependabot opens a pull request each week with what is new (`.github/dependabot.yml`) and warns about known vulnerabilities. It is merged when the tests pass.
- **A vulnerability of Node** that affects Atalaya is only fixed with a new version of Atalaya: the portable folder brings its own Node and does not take it from the system.

## The OpenSSF badge

`.bestpractices.json` holds the answers for the "passing", "baseline-1" and "baseline-2" levels of [bestpractices.dev](https://www.bestpractices.dev): the site reads it and fills in the form as proposals, and the owner checks and signs them. "Passing" was granted on 2026-12-24: [project 18670](https://www.bestpractices.dev/en/projects/18670), with its two badges in the READMEs, "passing" and the level of baseline.

- Two answers are not in the file on purpose, `know_secure_design` and `know_common_errors`: they are about what the owner knows, so the owner gave them on the site.
- "Baseline-1" and "baseline-2" were granted that same day. In the first one (the keys `osps_…`), `osps_ac_01_01` is not in the file either: whether the account of the owner uses two factors, only the owner can say.
- Two that are only suggested say "Unmet", both about dynamic analysis. They do not stop the badge.
- When something changes that an answer mentions (coverage, algorithms, first bug report), change it here and press "Save (and continue) 🤖" on the site.

## The portable folder

`node dev/build-portable.js` makes the one of the system it runs on, with the Node that runs it (`runtime/`), so each one is built on its system.

| | Windows | macOS | Linux |
|---|---|---|---|
| Opens with | `Atalaya.cmd` | `Atalaya.command` | `atalaya.sh` |
| Shortcut (`app/desktop.js`) | `Atalaya.lnk` on the desktop | `Atalaya.command` on the desktop | `atalaya.desktop` in the applications menu |
| Start with the computer | `Atalaya.lnk` in Startup | `~/Library/LaunchAgents/atalaya.plist` | `~/.config/autostart/atalaya.desktop` |

- On macOS the start goes through a login shell (`zsh -l`): launchd gives a `PATH` without Homebrew, and the extensions would not find `gh`.
- On Linux the shortcut is in the menu because most desktops do not show or trust files on the desktop.
- **What has been tried:** Windows, on a real computer. Linux, in a container: opening, closing, updating itself and valid `.desktop` files, but not the menu of a real desktop. macOS, only what the CI does: the tests and starting the folder. Nobody has yet double-clicked it, created the shortcut or signed in with the start enabled on a Mac.

## The macOS warning

Apple's Gatekeeper checks what carries the quarantine mark, which browsers add: without the signature of a developer and the notarization of Apple (a paid account), it does not open until the user allows it in System Settings, Privacy & Security, Open Anyway ([Apple](https://support.apple.com/en-us/102445)). `curl` and `tar` do not add or copy that mark ([Apple's forum for developers](https://developer.apple.com/forums/thread/706442), read only through a search engine; not checked on a Mac). That is why the web gives a command, and says why: it does not remove any mark, and the address is on view. Do not add steps that remove it (`xattr -d`).

## The Windows warning

What the user sees is not a detection: Defender finds nothing in the zip (checked on 2.1.0 with `MpCmdRun -Scan -ScanType 3`), and `runtime/node.exe` keeps the valid signature of the OpenJS Foundation. Windows marks what the browser downloads (Mark of the Web), Explorer copies the mark to what it extracts, and opening a marked `Atalaya.cmd`, which nobody signs, asks first. With Smart App Control on, it is refused.

- **With a command (what the web and the README give first):** `curl.exe` adds no mark, so there is no question. It is one line that works the same in PowerShell 5.1, PowerShell 7 and `cmd` (`cmd /c "… && …"`: PowerShell 5.1 has no `&&`, and its `curl` is something else). It saves the zip, extracts it, deletes it and opens Atalaya, and stops at the first thing that fails. **Do not pipe the zip into `tar`** as on macOS and Linux: `tar` cannot read a zip well that way and leaves files out (9 of 77). Tried on Windows 11 with a local server and a stand-in for `Atalaya.cmd`; `web/web.test.js` pastes it into PowerShell.
- **With the zip, without spending anything:** right click on the zip, Properties, Unblock, before extracting. There is no mark, so there is no question. What Atalaya downloads by itself (updates) has no mark either.
- **Do not** hide it: no launcher that removes marks on its own, no self-extracting `.exe`. An unsigned `.exe` gets a worse warning than a `.cmd`, and tricks are what malware does.
- **To make it go away for everyone** somebody has to vouch for the publisher. It needs an account in the owner's name, so it is the owner's step. No certificate does it from the first day: reputation builds with time, and the expensive ones (EV) no longer skip the warning either ([Microsoft](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation), read through a search engine). Only the Store does:

| Option | Cost | Result |
|---|---|---|
| Microsoft Store (MSIX) | Free for individuals | Microsoft signs the package: no warning, and it updates on its own. The package is ready: [Microsoft Store](#microsoft-store) |
| SignPath Foundation | Free for open source | Signs an `.exe` or `.msi` with their name as publisher. Asks for a published release and two-factor authentication. Windows still warns until the file gets reputation |
| Azure Artifact Signing | Monthly fee | For individuals it was only open to the USA and Canada when this was written |

A `.cmd` cannot be signed: the last two need a small `.exe` launcher.

## Uninstalling

`app/uninstall.js`, from the guide, "On your computer". It deletes by name what belongs to Atalaya, never a whole folder: what the user put next to it stays. Only the portable folder is deleted; a clone, or any other folder, is left where it is and the page says so. A new piece in the portable folder goes in its `APP` list (`dev/build-portable.js` fails without it), and a new file in the data folder, in `DATA`. Windows cannot delete a running `node.exe`: PowerShell deletes what is left once the server has ended. In Docker there is no button: the container is removed with Docker.

## Microsoft Store

`node dev/build-portable.js && node dev/build-store.js` makes `dist/store/Atalaya-<version>-x64.msix` from the portable folder (it needs the Windows SDK). It is not signed: Microsoft signs it. `dev/store/try.ps1` installs it, tries it with temporary data and removes it; on a computer it needs the developer mode of Windows, and in the CI it also signs it with a throwaway certificate and tries the Start menu and the start with the computer.

What is different in that copy (`app/store.js`, `kindOf` gives `store`):

- Its folder is read only and its name changes with each version, and other programs cannot run what is inside. From outside it is reached through the alias `atalaya-node.exe`, which is its `node.exe`: an alias ignores the parameters of the manifest, so the entry of each AI and the start with the computer say what to load with `-e`, and the path comes from `process.execPath`.
- It does not update itself or ask GitHub: Windows updates it. There is no desktop shortcut to create, because it is in the Start menu.
- Windows redirects what a packaged app creates in `AppData`, but not what it writes in folders that already exist (tried on Windows 11): that is why connecting Claude Desktop works without asking for more capabilities.
- `node.exe` is a console program: a console window shows for a moment when it opens from the Start menu. Avoiding it needs a compiled launcher.
- Uninstalling it from Windows leaves the data, the entries of the AI apps and the start with the computer. "Uninstall" in the page removes them first and then opens the Windows settings, because only Windows can remove the package.

**To publish it** (the account belongs to the owner):

1. Done on 2026-12-23: the individual developer account (free, at [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com)) and the name. "Atalaya" was taken, so it is **Atalaya Kanban**, the full name everywhere (see [the name](#the-web)).
2. Done too: `dev/store/identity.json` has that name (`title`) and the Name, Publisher and PublisherDisplayName of "Product identity". They have to be exactly those of Partner Center, or Microsoft refuses the package. They are public: they go inside it.
3. Take the `store` artifact from the run of the release (it is kept for 30 days) and upload it in Partner Center. The first time it also asks for everything else: see the listing, below. Policy 10.2.2 looks at code that is downloaded, so the certification notes explain the extensions; only the review will tell whether it is accepted.
4. For the next versions, only the new package.

**The listing.** `node dev/store/pictures.js` makes `dist/listing/index.html`: every screen of Partner Center in its order, with what to choose, each text with a button to copy it, and the pictures of each language. Everything comes from `dev/store/listing.js` (texts, answers, screenshots and the sample board they show), and `test/listing.test.js` checks the limits of the Store. Make it again when the page changes, so the screenshots are those of the version that is sent. What to keep:

- Upload the package first: only then does Partner Center show the languages to fill in ("Spanish" and "English", with no country) and the question about `runFullTrust`, which takes 500 characters.
- No addresses, HTML or code in the description, and no names of other products in the search terms.
- No text in the 16:9 image, and nothing important in the bottom third of any of them: the Store writes there.
- Do not tick "generative AI" (Atalaya has none and calls none). "Accessibility tested" is ticked because it was tried by hand with the aids of Windows ([accessibility.md](accessibility.md)): repeat it when the page changes a lot.
- `node dev/store/pictures.js --icons` draws `dev/store/icons/`, the icons of the package in each size, with those of the light and dark taskbar. `build-store.js` indexes them with `makepri`.

**Sending it from the CI** is only possible once the first one is live, and needs a Microsoft Entra application with the Manager role in Partner Center, and its four values as secrets. The way is still to be decided by the owner: the action of Microsoft is not allowed in the settings of this repository, which only admit those of GitHub.

## Docker

`compose.yaml` publishes the port on `127.0.0.1` only: never publish it on the network. The key of the API is in the volume, so the first time the page is opened with the address that `docker exec atalaya node app/key.js` writes. Inside the container the server runs with `--container`, which only changes four things: there are no shortcuts, it listens on every interface of the container (`127.0.0.1` there is not reachable from outside), it cannot be closed from the page, and the AI tab gives the text to copy, which runs the MCP server with `docker exec` in the container `ATALAYA_CONTAINER`.

- **Environments.** The same `compose.yaml` makes several, each with its container, volume, port and computer name: `ATALAYA_ENV` (empty for the plain one, `atalaya`; with a name, `atalaya-<name>`), `ATALAYA_PORT`, `ATALAYA_TEST` (its data can be emptied) and `ATALAYA_IMAGE`. What is known about each one is in the labels of its container (`atalaya.env`, `atalaya.port`, `atalaya.test`); nothing is saved elsewhere.
- **`app/docker.js`** runs `docker` for the launcher (`node app/launch.js --docker <name>`: opens it, starts it or creates it) and for the extension `docker`, which is the panel. It reads the key of each environment with `docker exec`. It builds the image from its own folder (`atalaya:<version>`), so an environment has the version of who creates it, also before there is an image in `ghcr.io`. Ports from 6441; a stopped one keeps its own.
- Docker is always run from outside. Never mount `docker.sock` in the container: it gives control of the whole computer. Inside, the extension says so and does nothing.
- Only a test environment can be emptied, and removing it deletes its volume. Removing another one keeps the volume: creating one with the same name brings the boards back.
- Boards go from one to another as a JSON copy and always as a new board. A backup (`docker cp` of the data folder to `<data>/ext/docker/backups/`) is a whole data folder: `node app/launch.js --data <folder>` opens it.
- The page says which environment it is, with a strip at the top and in the title (`environment` in `GET /api/app`).
- Everyday Atalaya does not move to Docker: it is one more option. What is lost inside: `gh` and `az`, connecting an AI with a button, the shortcuts and the extensions installed outside.
- The boards are in the volume `atalaya`, mounted on the home folder of the user `node`. It is not the `~/.atalaya` of the computer: two servers must not use the same data, and the lock does not cross the container.
- `ATALAYA_USER` and `hostname` tell people and computers apart on a shared board. Two people with the same pair would write the same journal.
- To share boards, mount the synced folder on `/shared`. `gh` and `az` are not in the image, so the extensions that need them do not work there.
- No `RUN` in the `Dockerfile`: that is why arm64 builds without emulation. Keep it that way.
- Upkeep: Dependabot raises the base image, and the `docker` job of the CI builds it, starts it, checks that it only answers to this computer, that the boards survive a new container and that the MCP answers.

## The web

`https://victor-hndz.github.io/Atalaya/` (the `homepage` of `package.json`): home, get started, guide and the catalog of extensions, in Spanish and English. The long explanations live there and the page of Atalaya links to the section of each thing, so it can be brief.

- **The address has a capital A**, like the repository, and GitHub Pages tells them apart: `/atalaya/` gives 404. Only the Docker image (`ghcr.io/victor-hndz/atalaya`) and the `purl` of the SBOM stay in lower case, because their formats ask for it.
- **Files:** `web/pages/<lang>/*.html` (the first line is title and description), `web/style.css`, `web/drawings.js` (the towers, as SVG), `web/fonts/` (Rokkitt for titles and Libre Franklin for text, served from here, each with its OFL license), `web/img/` (the screenshots of the home page), `web/community.json` (extensions and packages from others, written and checked by `web/community.js`: see [extensions.md](extensions.md)). `node web/build.js` writes `dist/web`; everything in the page of each extension comes from its own files (`extension.json`, `how.<lang>.md`, `server.js`).
- **The look:** watchtowers that signal to each other, with smoke by day and fire by night. Orange is only for the fire, for what is pressed and for the logo. No text goes over a drawing (see [accessibility.md](accessibility.md)). The screenshots of `web/img/` are taken with a taller window and cut at 860 px, so that no cut text shows behind the battlements: `docs/img/board.*` does not work there.
- **The fonts** are cut to what the web uses: Latin alphabets (Latin-1 and Latin Extended-A), and only the weights of `web/style.css` (Rokkitt at 750, Libre Franklin from 400 to 700). They went from 321 to 44 KB. For another weight or alphabet, take the font again from [google/fonts](https://github.com/google/fonts/tree/main/ofl) and cut it with fonttools, outside the repo: `fonttools varLib.instancer Rokkitt.ttf wght=750` (or `wght=400:700`), then `pyftsubset <file> --unicodes=U+0020-007E,U+00A0-017F,U+2010-2044,U+20AC,U+2122,U+2190-2193,U+2212 --flavor=woff2`.
- **The name** is **Atalaya Kanban** where somebody meets it for the first time: the title of the READMEs, the header and titles of the web, `social.png`, the Store and the `title` of the MCP server. After that, and inside the app, just Atalaya. What programs use does not change: the repository, the folder `Atalaya`, `~/.atalaya`, the Docker image and the `name` of the MCP server. There are other products called Atalaya, one of them also a task manager.
- **The logo** is the A of Atalaya as a tower, in the orange of the fire (`#b43a07`, and `#ffab45` on dark). Not in blue: another task manager called Atalaya has a white tower on blue. The colour of the buttons is another one (`--accent`). It is in `docs/img/logo.svg` (READMEs and web), the `favicon` of `core/page/index.html` (also the one in the sidebar), and `app/atalaya.svg` and `app/atalaya.ico` for the shortcuts. `docs/img/social.png` and the screenshots show it too: change all of them together, and the icons of the Store (`dev/store/pictures.js --icons`). Windows remembers an icon by its path, so the shortcut uses a copy in the data folder with its fingerprint in the name (`atalaya-<8 digits>.ico`); when the logo changes, "On your computer" offers to put the new one.
- **The catalog:** the filter by use is only CSS (`:has()`): in a browser without it, everything is shown. "Install in Atalaya" is a link to `http://127.0.0.1:6431/#install=<address>`: it only leaves the address written in "Install another" (any page could link there), and the address is also there to copy, for another port or with Atalaya closed.
- **The demo** (`/<lang>/demo/`): the page of Atalaya as it is, with nothing to install. `web/build.js` copies `core/page/`, `core/rules.js`, `core/boards.js` and the sample boards of `dev/examples/`, and puts `web/demo.js` before them, which answers `/api/…` and the live events inside the tab. So it is never behind the real one. `environment.demo` in `GET /api/app` tells the page to hide what needs a computer (extensions, shortcuts, AI). Nothing written in it leaves the tab, and reloading starts again. A new route the page calls on load has to be answered there too: `web/web.test.js` and `node dev/a11y.js --web` fail if it does not start.
- **What it promises:** `privacy.html` says everything Atalaya keeps, where, and every time it goes out to the internet; `accessibility.html` is the accessibility statement. Change them, with their date, in the same change that makes them untrue.
- **Performance** (`performance.html`): its figures come from `web/benchmarks.json`, which `node dev/bench.js --save` writes. Save them again, with nothing else running, when a version changes them; never edit them by hand, and read the page afterwards, because its sentences and limits are written for them. The size of the download is written by hand with its version.
- **Search engines:** `web/build.js` gives each page one address (`addressOf`), the same in its `canonical`, its languages, `og:url` and `sitemap.xml`; the home page also says what Atalaya is (JSON-LD, with no ratings: there are none, so Google shows no stars). `404.html` is what GitHub Pages shows for any address that does not exist, so its links are whole. There is no `robots.txt`: it only counts at the root of the domain, which is GitHub's. With a domain of our own, change `homepage` and add it. The owner registers `sitemap.xml` in Google Search Console and Bing.
- **Compared with Trello** (`trello-alternative.html`): what it says of Trello carries the date it was checked and its sources. Check it again when changing it, and change the page when Atalaya gets something it says it lacks.
- **Publishing:** `.github/workflows/pages.yml`, on each push to `main` that touches it. The settings of the repo need Pages → Source → GitHub Actions once.
- **Links from the page:** `docsLink('guide#keys', text)`, `data-docs="guide#import"`, `docs:` of each guide tab and `ctx.docsLink` in an extension. `web/web.test.js` fails if a section does not exist, if the two languages differ or if an extension of the repo has no explanation.
- **Accessibility:** `node dev/a11y.js --web --lang es|en`, also in CI. JavaScript only adds comfort, in `web/web.js`: the theme button, the marked section in the index of the guide and when the button to go up shows. Everything reads the same without it. The dark colours are written once, behind `prefers-color-scheme`; `web.js` turns those rules on or off.

## Its own window

`app/browser.js`. Off until the user turns it on (`prefs.ownWindow`, in the guide, "On your computer"). The launcher then opens the page with `--app=<url>` in the Edge or Chrome of the computer: no tabs, no address bar, and nothing to install or update, unlike Electron. Without either of them, or if it does not start, the page opens in the usual browser. Environments in Docker always open in the browser.

## Updates

`app/update.js`. Off until the user turns it on (`prefs.updates`: `off`, `notify` or `auto`), in the guide, "On your computer". Then, once a day, it asks the GitHub API for the latest release of the `repository` of `package.json`, and the page says so in its footer. "Look now" asks once without turning anything on. Nothing about the user is sent.

- **Only the portable folder updates itself**, on any system. A clone is told `git pull`, Docker `docker compose pull`, the one of the Store is updated by Windows, and any other copy gets the link.
- **What it trusts:** a file of the releases of the `repository` of `package.json`, whose SHA-256 is the one GitHub gives. Any other thing is not installed. The attestation is not checked here: it needs `gh`.
- **How it changes the folder** (`swap`): it renames file by file to `.previous/` and puts the new ones in place; if one fails, all of them go back. A running `node.exe` can be renamed but not deleted, so the MCP server of an open AI keeps working with the old one until that AI restarts it. The next start deletes `.previous/`.
- Then it opens the new `app/launch.js`, which already knew how to take the place of an older running Atalaya. The page notices the new version and reloads, unless something is half written.
- `auto` installs only while no page is open.
- Try it with `options.update` of `createServer` (`request`, `extract`, `root`, `execPath`, `platform`, `arch`), never against GitHub or this folder: see `test/update.test.js`.
