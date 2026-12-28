# Sharing a board (extension `share`)

Several people keep the same board, or one epic of it, in step through a folder they all can write: a OneDrive or SharePoint folder, a network drive. There is no server in between: each Atalaya stays the only writer of its own files, and of **one** journal in the shared folder.

## Files

In the shared folder, one subfolder per shared board (`<folder>/<shareId>/`):

| File | Written by | What |
|---|---|---|
| `share.json` | whoever started it | `{format: 2, id, createdAt, v, box}` (3 with [permissions](#permissions)); in the box, `{title, epic, epicTitle, by, name}`, signed by the first owner with permissions |
| `journal-<node>.jsonl` | only that node | Its changes, one entry per line, append only; each line is `{v: 2, box}` |
| `presence-<node>.json` | only that node | Who is connected and what they are editing, `{v: 2, box}` |

`box` is encrypted (see [Security](#security)). `<node>` is 16 hexadecimal digits: an HMAC, with the key of the board, of the user id and the computer name. It is always the same for that person on that computer, different on another one, and says neither. With permissions it comes from the key that signs, so that nobody can write with someone else's: 16 digits of the HMAC of the public key, `-`, and 8 of the other. Two people with the same user id and computer name would write the same journal.

**Boards shared by earlier versions** (`format: 1`) stay as they were, with no `box`: the same content in plain JSON, and `<node>` is `<user id>-<computer name>`. They keep working and can still be joined without an invitation. They are never converted on their own: someone on the board presses "Encrypt this board" (`encrypt`, below).

Each server keeps its own journal at `<data>/ext/share/<shareId>/journal-<node>.jsonl` and copies the new bytes to the shared folder. If the copy in the folder disappears or shrinks (OneDrive restore, someone deleted it), it is written again from the local one. The board file `boards/<id>.json` is only a cache: the shared state is what the journals say.

On the board, `board.extensions.share` holds the local settings `{folder, id, epic, encrypted, private, old, owner}`; they are never shared. `old` is the id of the unencrypted copy still in the folder after `encrypt`; `owner`, the code of the first owner, on a board with permissions. The key is not there but in `<data>/ext/share/<shareId>/key`, so it does not go out in a JSON copy, in the history or in what an AI reads.

**What stays on this computer:** the settings marked `private: true` in an `extension.json`, and the private extensions (not from a public repository: [extensions.md](extensions.md)) that are not in `private`, the list of those the user chose to share. For those nothing goes to the journal: not their name, their settings, their board data nor their card fields. Without `private` (a board shared before it existed) everything goes, as always: taking it out later would look like a deletion to the others.

**What others turn on waits here.** Each computer decides about its own programs and sessions. If another member turns on an extension that declares `programs` (`gh`, `az`, `docker`) or that the person installed, or changes its settings, nothing changes on this computer: it stays as it was and comes in `views.share.pending`, `[{name, settings, on, missing}]`. The same with one that is not installed (`missing`): written down on the board, it would turn on by itself the day it is installed. The panel shows it with its settings, and `POST …/ext/share/accept {name, settings}` applies it (409 if the settings are no longer those), with `onlyMe` if the extension has [that setting](extensions.md): without it, `true` for one that was off here, and as it was for one that was on. What another member writes in `onlyMe` is ignored. So does a private one that another member names: until then neither its data goes out nor what arrives is written over it. The others (`git`, `hours`) only change the board and are applied right away, and turning one off needs no permission.

## Security

`extensions/share/seal.js`. AES-256-GCM with a random 256-bit key per board. The key travels only in the invitation: `atalaya:<shareId>:<key>:<code>`, with the steps to join (`code` is who invites: see [Who signs what](#who-signs-what); earlier versions read it without that part). With permissions it ends in `:owner`, and `code` is the first owner whoever invites. What kind of piece it is (`journal`, `presence`, `share`) and the id of the board are bound to each box.

| Who | What they can do |
|---|---|
| Whoever sees the folder without the invitation: the service that syncs it, its administrators, someone with more access than they should | Read nothing. They see the name of the folder (`Atalaya - <title>`, for people to recognise it), how many computers there are, the sizes and when something changes |
| The same, if they can also write | Nothing the others accept: a line that the key does not open is skipped. They can delete files or hide changes that have not arrived yet: each computer keeps its own journal and copies it again, and every member has the whole board |
| Whoever has the invitation but not the folder | Nothing |
| Whoever has both | Everything: read, change and delete. A change with the name of another member goes in too, but it shows as not signed by them. With permissions, read everything and change only what an owner lets them |

### Who signs what

`extensions/share/sign.js`. The key of the board is everybody's, so it does not say who wrote a line. For that, each Atalaya has an Ed25519 key, the same for all its boards, in `<data>/ext/share/identity.json`: it never leaves the computer. It and the key of each board are protected with the account of the system (`app/protect.js`). With another account or on another computer they do not open: the boards are there, without syncing (`locked`), and nothing is replaced until the person pastes an invitation (`unlock`); then this computer starts signing with a new key, and those that did not open are set aside as `…-lost-<time>`. On a board with permissions, that new key is a new person: an owner has to give it permission again, and the first owner cannot get that back without a copy of their keys (`node app/protect.js <new folder>` makes one, unprotected; it goes in the data folder of the other computer). Without it they stop sharing and share again. Each entry carries `pub` (the public key), `n` (its number among those of that key on that board), `prev` (hash of the signature before) and `sig`, which covers the id of the board and the whole entry. 2.2.1 ignores those fields.

**A signature does not change the board**, only what is shown: `replay` does not look at it, so all the computers have the same board, with whatever versions and whoever they have confirmed. `whoWrote` gives `views.share.signers`, `[{print, by, name, was, state, broken}]`:

| `state` | When |
|---|---|
| `me`, `confirmed` | This computer; a key that the person confirmed. `was`: the name they confirmed, if it is another now |
| `unconfirmed` | It signs well, but nobody has said whose key it is. Another computer of the same person is another key |
| `unsigned` | It never signed: an earlier version |
| `invalid` | A signature that does not match; a line without one from a computer that already signed; a key used with two user ids; the same clock with two contents; or another key for a person and computer already confirmed |

`broken`: a line of that key is missing or repeated. `print` is the code that is read aloud to confirm: 16 characters, 80 bits of the SHA-256 of the key. `POST …/ext/share/confirm {print, ok?}` writes it in `<data>/ext/share/confirmed.json`, for all the boards. Joining with an invitation confirms who invites, and writes a line with no changes, so that the others see who has joined and can confirm them. Each change of others carries in the history `signs` (codes, `unsigned` or `invalid`), and the page says what is known now. No MCP tool confirms anyone.

What it does not do: stop someone from changing or deleting (that takes permissions), or protect from who uses that person's computer. The presence is not signed. A signature only counts written in one way (`checkLine`): the same bytes with other letters would be another line, with another hash, and would break the chain of its author. A line with a number that would not be written the same is refused (`isPlain` in `journal.js`): `1e999` is read as infinity and signed as `null`, so it could take the place of a `null` with the signature of someone else.

**One key, one computer.** The copy of `app/protect.js` is for moving to another one. If two sign with the same key at once, both write the same `n`: it shows as `broken` and, on a board with permissions, when an owner changes the permission of that person, one of the two branches is left out. On the second computer, join with the invitation.

### Permissions

`extensions/share/roles.js`, pure. Off unless the person who shares asks for it (`start` or `encrypt` with `{roles: true}`, which shares again with another key and invitation). Whoever does it is the **first owner**.

| `role` | What it can change (`can`) |
|---|---|
| `owner` | Everything, and gives permissions to the others |
| `editor` | `card`, `epic` and `ext:<name>` (linking a pull request). Not columns, catalogs, extensions, title, nor going back to an earlier moment |
| `reader` | Nothing: only their name counts |
| `''` | Has joined and nobody has given them a permission: like a reader, and not even their name counts |

**A permission is a line**: an entry with `grant: {print, by, role, seen: {n, link}}`, signed by an owner. `seen` is the last line of that person the owner had seen (its `n` and the hash of its signature). `judge` gives what counts of each line, and that is what `replay` gets:

1. The first owner is the key in the invitation, bound to every box: with another one, or without it, nothing opens. They also sign `share.json` (`openShare`): anyone who reads the board has its key, and could say that only an epic is shared, or the whole board. So a version that does not know permissions cannot open the board, and nobody can hand out an invitation that leaves them out.
2. A line counts with the permission its author had at **its number**, not at its time. After `seen.n`, the new one; up to `seen.n`, the one before, and only if following `prev` from `seen.link` reaches it. So whoever loses a permission gains nothing by writing an earlier date or another line with an old number. The price: what they did offline and had not arrived yet is lost on the board (it stays in the history of their computer, and `apply` takes it off their board too).
3. A permission is for one key and one user id (`by`): with another name, nothing.
4. **Only the first owner names or removes owners.** The others give and change `editor` and `reader`. If owners could remove each other, one already removed could write an earlier line that removes whoever removed them, and there would be no way to tell which came first.
5. If two owners decide about the same person at once, the last one (`hlc`) counts, everywhere.
6. A line whose signature or node is not of its author is left out before comparing it with any other (`readJournal`): with the same clock as a good one, it would take its place. It shows as `invalid`.

**The same rule on both sides.** `refuses` (`server.js`) turns down a local write with 403 if it would send an operation that the others would discard; what does not travel (another epic, a private extension) stays free. So a reader's computer does not archive or move cards on its own. The page asks `locked` to turn off its buttons and say why.

`views.share` adds `role`, `first` (this is the first owner) and, in each of `signers`, `role` and `ignored` (how many of their lines had something they could not do). `POST …/ext/share/role {print, role}` gives a permission and confirms the key, in one step; no MCP tool does it.

What it does not do: stop a reader from copying what they see, or someone from deleting files of the folder (each computer writes its own again). If the computer of the first owner is lost with its data, the other owners go on, but nobody can name more; with no other owner, the board has to be shared again.

- **Taking someone out:** take away their access to the folder. If they may see it again and kept the invitation, share the board once more: a new share has a new key.
- **Losing the key:** any member can copy the invitation again. If no computer has it, the folder cannot be read, but every member still has their own copy of the board.
- **A computer without its key** (a partial copy of the data): `views.share.locked`. Nothing is read or written, above all nothing in plain text. Pasting the invitation (`unlock`) puts the key back.
- **What others write is never trusted.** They may have the invitation and not use Atalaya to write. `parseLines` skips an entry with a clock that is not a date, an id that is not `T-n` or `E-n` (they end up in addresses), or a value more than 32 levels deep. `applyEntry` skips each operation on a core field that does not have its type, so the value before it stays. `materialize` only takes the kinds listed below, and cleans columns, catalogs and people (with a repeated id, the first one counts). `mend` (`core/boards.js`) gives its default to a field of an extension with another type.
- **What an extension reads with someone's session does not travel.** Its `keep` says what the board may hold of its data. `apply` passes through it what the journals bring, so an earlier version that sends more is not listened to, and nothing is written in return.
- **The same clock twice, with different content:** its author never writes that, so one of the two is somebody else's. The same one wins on every computer whichever arrives first (`prefer` in `journal.js`); otherwise their boards would be different for ever. If the one that loses had created cards, whoever already has them keeps them, moved to a column that exists, and whoever joins later does not get them: only a member who forges a line can cause it, and on a board with permissions that line is discarded before it is compared.
- **Clocks far ahead** (more than a day): the entry waits until its time comes, on every computer (`views.share.late`). Otherwise it would win over every change of the others for ever.
- **Files of the folder:** only plain files are read, never a link, and `share.json` and presence only up to 1 MB. If the own journal is a link, it is removed and written again.
- **The folder cannot be inside a git repository**, unless it is the one that holds the home folder and ignores it: `git` runs what the settings of a repository say, and those may have been written by someone else.
- On each computer, `~/.atalaya` is not encrypted: neither the boards nor the own journal nor the key.
- **If it changes:** the algorithm goes with `v`. Never write plain text to a board that has a key, nor accept a line without a box.

## Entry

What is inside each box of a journal:

```json
{"v": 1, "hlc": "2026-12-21T10:00:00.000Z/0000/3f9c2a7be1d04586", "by": "ana", "person": {"name": "Ana", "color": "#c0392b"},
 "next": {"T": 4, "E": 2}, "snapshot": true,
 "ops": [{"op": "set", "kind": "card", "id": "T-3", "field": "title", "value": "…", "born": "<hlc> T-3", "base": "<hlc>"}]}
```

- `hlc`: hybrid logical clock as sortable text, `ISO time / counter (4 digits) / node`. It is never lower than any clock the node has seen, so it orders entries even with skewed computer clocks; the node breaks ties. Unique per entry.
- `by`, `person`: the author and how to show them. `next`: the author's next free ids. `pub`, `n`, `prev`, `sig`: [who signs it](#who-signs-what). `grant`: [a permission](#permissions). `snapshot`: the entry that dumps the state when a board or epic becomes shared. `auto`: the server wrote it on its own (a task, the auto-archive sweep: any local write with `via`). `with`: the AI the author did it with, only for the history; the versions before 2.4.0 ignore it.
- Operations, one per field:

| `op` | Fields | Meaning |
|---|---|---|
| `set` | `kind, id, field, value?` | Put a value; no `value` removes the field |
| `add`, `remove` | `kind, id, field, value` | Add to or remove from a list. Plain lists compare by value; keyed lists by key (`validations`→`name`, `groups`→`code`, `columns`→`id`, `sizes`→`id`) |
| `reorder` | `kind, id, field, value` | New order of a list, as keys |
| `delete` | `kind, id` | Tombstone |
| `resolve` | `kind, id, field` | Clears a conflict mark without a value (used for `deleted`) |

`kind` is `card`, `epic`, `columns`, `catalogs`, `board` (title and archiving time), `extensions` or `ext:<name>`: anything else is ignored. Local fields (`id`, `version`, `updatedAt`, `updatedBy`, `conflicts`) and the settings `mode` and `share` never go to the journal.

- `born` (cards and epics): `"<hlc of the entry that created it> <id at birth>"`. It names the object even if its id changes.
- `base` (`set` and `reorder`): the clock of the value the author was looking at. A `set` whose `base` is not the field's current clock was made without seeing the current value: it is concurrent (see the merge rules below). An op without `base` on a field that has a value counts as concurrent.
- `refs` (card `parent`, `dependsOn` and `epic`): `{id: born}` of the cards or epics the value points to, as the author knew them. If one of them later gets another id (two created the same `T-n`), the link follows the one its author meant.
- `resolve: true` (on a `set`): the author chose this value to resolve the field's conflict mark.

Reading tolerates a half-written last line in someone else's journal (OneDrive may sync a file mid-write): the line is read again when it is complete. Broken lines in the middle are skipped, and so is an entry whose `hlc` is not a clock or that names `prototype` or something every object has, such as `__proto__`, `constructor` or `toString` (`parseLines`): other people write it. OneDrive conflict copies (`journal-x-PC.jsonl`) are read too; repeated entries count once (same `hlc`).

## Rebuilding the board

`journal.js` replays every entry of every journal in `hlc` order (with permissions, what `judge` leaves of them):

1. Entries are unique by `hlc`; order is the text order of `hlc`. Same entries in any order → same board and same marks (tested with every permutation).
2. A `set` on top of the value its author saw (`base` = current clock) just applies. A concurrent `set` merges by field type:

   | Field | Rule |
   |---|---|
   | Text (`title`, `description`, `multiline` fields of extensions… any string) | Three-way merge by lines against the value at `base`. Changes to different lines merge; lines both add at the same place are all kept (the earlier first). Both changing the same lines is a **conflict**. A one-line text changed to two different values is therefore a conflict too (`column`, `priority`, `type`, `size`, `due`…), and so are texts too long to compare (more than 4 million pairs of lines, such as 2,000 against 2,000) |
   | Number, boolean (`estimateH`, `archived`…) | Same value: nothing. Different: **conflict** |
   | Lists (`tags`, `dependsOn`, `owners`, `validations`) | `add`/`remove` of single items, applied in order: two different adds never clash. `reorder` (e.g. the main owner) and lists sent whole: last wins |
   | `order` | Last wins, never a conflict. Two cards left at the same position in a column are sorted by the user id of who placed them, then by card id (nudged by 1e-9 so every server draws them alike), as plain text: `localeCompare` depends on the language of each computer |
   | `doneAt`, objects and JSON values, everything that is not a card | Last wins, no mark |
   | Ops of an `auto` entry | A concurrent one is **dropped** (it was worked out from a value that is gone); on top of the current value it applies |

   On a conflict the later value is applied and the card gets `conflicts[field] = {values: [{by, at, value}]}`: the competing values with their latest author, nothing is lost. A later `set` that saw the current value leaves the mark; a `set` with `resolve: true` clears it, unless it is itself concurrent with a different value (then the mark stays).
3. `add`/`remove` apply in order.
4. Two new cards (or epics) with the same id and different `born`: the one born later gets the next free id. Later operations find it by `born`, and links by `refs`.
5. A tombstone hides the object. A later edit brings it back with `conflicts.deleted = {by, at}` (who deleted it, when): a warning to keep it (`resolve`) or delete it again. An edit earlier by clock than the delete stays deleted. Undoing a delete, or redoing a creation, adds its own `resolve`: it is the same person going back, not a clash.
6. Cards without `title` or `column` are left out. Broken references are repaired: unknown column → first column; unknown epic, group, parent, dependency, type or size → empty; a parent loop is cut at the lowest id.

## Conflicts

`conflicts` is a card field of the extension (`readOnly`, `hidden`): clients never write it and it never goes to the journal, the replay computes it on every server. The page shows `⚠ Conflict` with a dot in the colour of each person on the card, and in the card dialog, per field, "yours / theirs" with each value and, for a free text, "merge by hand". `POST …/ext/share/resolve {card, field, value?}` resolves it: `value` must be one of the values in conflict, or any text for a text field that is not a closed choice (`column`, `epic`, `group`, `parent`, `priority`, `type`, `size`); without `value` it keeps the current one; `field: "deleted"` dismisses the warning of a card brought back. It is one more journal entry, written as a share write (no undo), and the mark goes away on every computer. The MCP tool is `resolve_conflict`; agents resolve only when the user asks.

## Derived values

`doneAt` and the archived flag are written by the author's server in the same write as the move (`syncCards` in the core) and travel in the journal. A foreign write that already brings a new `doneAt` keeps it (restoring a done card does not set a new local time). The auto-archive sweep of loose cards runs on every server; its write is `auto`, so it never beats a restore it did not see, and two servers archiving the same card at once only leave two identical lines. `completed` of an epic is recomputed by each server from the same cards and gives the same result.

The result is applied to the local board as a **foreign** write (`via: "share"`, author `by`): no undo, the history keeps the author, the cards keep the author's `updatedAt`/`updatedBy` and get a new local `version` (a client with an old version gets 409, as always).

**Going back** (`POST /api/boards/:id/back`, "Go back to this moment" in the history): the state comes from the history of this computer, so nothing of it is in the journal: what changes goes as one more entry, like any other write, and what was deleted comes back without a mark (`resolve` of `deleted`, as with undo). It is how a board is put back after a member deletes or breaks everything. It never goes further back than when the board was shared or joined here, nor leaves it empty: that would take the cards away from everyone. The settings of the extensions, and so where it is shared, do not go back. Nothing stops that member from doing it again.

The server reads the shared folder every 2 seconds and appends each local write (`onCommit`) to its journal.

## Whole board or one epic

- **Private → shared** (`POST …/ext/share/start {folder, epic?, private?}`; `private`, the names of the private extensions that go too): the folder must be absolute, exist and not be inside a git repository. Makes the key, and writes `share.json` and a snapshot entry with the current state. With `epic`, only that epic, its cards, the columns, the catalogs and the extensions with their settings are shared. The data of the extensions (`ext:<name>`: the workday, the linked pull requests) is of the whole board: it neither goes nor comes. What another member writes outside the epic does not come in, they cannot turn off an extension here, and if they remove a column, the cards they do not see move to the first one; a card that leaves the epic leaves the shared board (and one that enters it is added). If a local card or epic clashes with a shared id, the local one moves to the next free id.
- **Where** (`GET …/ext/share/places`): the folders this computer already syncs (`places.js`: on Windows what OneDrive has in the registry, which includes the SharePoint libraries; `~/Library/CloudStorage` on macOS; Dropbox, iCloud, Nextcloud in the home folder), the shared boards in them or in their direct subfolders, and the name of the folder that `start` would create. `ready: false` is a OneDrive folder without a signed-in account: nothing there reaches anyone. It only reads, and only when someone opens the dialog. `start` with `create: true` makes `<folder>/Atalaya - <title>/`, a folder only for that board, which is what the user gives access to. `POST …/show` opens it in the file explorer. Atalaya never gives access to anyone: that is done in OneDrive.
- **Invite** (`GET …/ext/share/invite`): `{code}`, for the page to write the invitation; empty on a board that is not encrypted. No MCP tool gives it.
- **Join** (`POST …/ext/share/join {invite, folder?}`; `invite` is the code or the whole message, and without `folder` it is looked for in the synced folders and in their direct subfolders. For one without encryption, `GET …/ext/share/folder?path=` lists and `{folder, id}` joins): only from an empty board (no cards, no epics), and only once per Atalaya (409 if another of its boards is already in it: two boards would write the same journal). The page joins from a new board when the current one is not empty.
- **A private extension, later** (`POST …/ext/share/private {name}`): from then on it goes, with what the board already has. There is no way back, as the others already have it.
- **Shared → private** (`POST …/ext/share/stop`): the board keeps a local copy and stops syncing; the presence file is deleted. The others keep going.
- **Share again one of an earlier version** (`POST …/ext/share/encrypt`; 409 if there is no need, or if the copy of another time is still there): shares it again in the same folder, with a new key and id. It is for a board that is not encrypted, and for one whose journals hold more than an extension leaves on the board today (`views.share.leaked`: up to 2.2.1, all that `azure-prs` read travelled). The earlier copy stays, because the others are still on it until they join with the new invitation; `POST …/ext/share/forget` deletes it from the folder, only when the user asks (409 if there is none).
- **Put the key back** (`POST …/ext/share/unlock {invite}`): the invitation has to be for that board and open its `share.json` before the key is saved. Cards and epics created here meanwhile are sent; in the others, what the shared board says stays.
- `mode` follows the extension: `shared` while sharing, `private` otherwise.
- **JSON copy of a shared board:** a new board made from it is private and not connected to the folder (the extension is `exclusive`). Otherwise its old values would go to the journal as new changes and undo everyone's work.

## Presence

`presence-<node>.json`: `{node, by, name, color, card, field, at, until}`. The page sends `POST …/ext/share/presence {card, field}` when a card dialog opens and on focus changes, and every 20 s while it stays open. The file is written at most every 3 s and renewed every 20 s; it expires 60 s after the last renewal. Expired files and the node itself are left out.

`views.share`: `{shared, id, folder, epic, node, encrypted, locked, online, entries, late, presence, recent, private, pending, old, leaked, signers, print}`. `private` are the active private extensions that are not being shared. `recent` lists cards changed by others in the last 120 s (`{by, seconds}`); what arrives when joining or starting is not marked. The page shows connected people in the header, `✎ Name` on cards being edited, a warning in a card dialog someone else edits, and a frame in the author's colour on cards changed by others.

## Writes on Windows

OneDrive, antivirus and indexers hold files open for a moment (seen above 1.3 s). The core's `writeJson` and `appendLine` retry for about 300 ms and then keep the write queued and retry in the background, so a request never fails because a file is held; pending lines keep their order and a pending board is recovered from its temp file on start. A journal line that does not fit on the disk waits too, and is tried again every 2 s: when it is written its board is already saved, so refusing it would leave the others without that change. It is only lost if Atalaya closes before there is room. The shared folder uses the same writes.

## Measured OneDrive delay (one computer, December 2026)

`node dev/onedrive-latency.js` (see the file header) writes beats into a test subfolder of OneDrive and reads Explorer's sync state.

| Beat every | OneDrive notices (median) | Written → synced, median / p90 / max | Locks |
|---|---|---|---|
| 4 s | 108 ms | 2.1 / 2.4 / 3.3 s | 0 |
| 3 s | 132 ms | 2.0 / 5.3 / 5.3 s | 0 |
| 2 s | 143 ms | 3.5 / 3.9 / 6.0 s | 0 |
| 1 s | — | never settles | 0 |

Rewriting a file every second keeps OneDrive busy forever; hence presence is written at most every 3 s. Between two computers the delay is upload + download: run the script on both at the same time with the same `--run` (`node dev/onedrive-latency.js --run test1 --seconds 300`); each echoes the other's beats and measures the round trip with one clock.

## Limits

- One share per board (a whole board or one epic).
- Renaming a type, size or group in use changes its cards in the same entry. A card that someone else gives the old one at that same moment loses it (rule 6), with no mark.
- Only cards get conflict marks; epics, columns and catalogs merge texts by lines and otherwise the last writer wins.
- A delete that comes after an edit it did not see wins (the edit stays in the journal).
