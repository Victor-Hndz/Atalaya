# Atalaya Markdown format (`atalaya/1`)

A board, an epic or a card exported as Markdown, readable by people and writable by an AI. Import it with `POST /api/boards/:id/import` (merge into a board) or `POST /api/boards` with `content` (new board). Both return a plan first (`create`, `change`, `ignore`) and only write with `"apply": true`.

## Example

```markdown
---
format: atalaya/1
board: demo-web
mode: private
scope: board
---

# Web de ejemplo

## Catalogs
- types: tarea, error, mejora
- sizes: S 2, M 8, L 24
- validations: Probado, Revisado

## People
- demo: Demo Usuaria #2f6fde
- luis: Luis Ejemplo #c2410c

## Epics

### E-1 Alta de clientes
- color: #7c3aed
- archived: no
- completed: no
- group: FORM Formulario
- group: MAIL Correo de bienvenida

  Everything needed for a customer to sign up.

## Columns

### Pendiente
- id: todo
- role: todo
- color: #8a94a6

- [ ] T-2 Formulario de alta
  - priority: high
  - type: tarea
  - size: M
  - estimateH: 8
  - due: 2027-01-14
  - epic: E-1
  - group: FORM
  - dependsOn: T-6
  - tags: web, móvil
  - owners: luis, demo
  - creator: demo
  - validations: [x] Probado, [ ] Revisado

  Description: any text, indented two spaces.

  It may have blank lines, lists or `- key: value` lines: after the blank line it is all description.

### Hecho
- id: done
- role: done

- [x] T-5 Logotipo

## Loose

- [x] T-7 Renovar dominio
  - column: done
  - archived: yes
```

## Rules

- **Front matter:** `format`, `board`, `mode` (`private` or `shared`), `scope` (`board`, `epic E-1` or `card T-3`). On import, `mode` is read only for a new board, and `board` says where the numbers come from: with the id of another board, everything comes in as new ([below](#from-another-board)). In a file that you write yourself, leave `board` out.
- **`# Title`:** the board title. Used only when the import creates a new board.
- **Sections** are `##` headings: `Catalogs`, `People`, `Epics`, `Columns`, `Loose`. Objects inside are `###` headings. Any section may be left out.
- **`## Loose`:** the cards with no epic, by column and order, with no `###` headings: each one says its column in a `- column: <id>` line. `## Columns` lists only cards with an epic.
- **`archived`:** `yes` or `no` on cards and epics. `doneAt` is only in the JSON export.
- **Fields** are `- key: value` lines right under the heading (cards: `  - key: value`, two spaces). The first blank line ends the fields.
- **Description:** after the fields and a blank line, lines indented two spaces. Epics also accept unindented text, but it cannot contain lines that start with `#`, `##` or `###`.
- **A comma inside a name** (a type `Diseño, web`) is written `\,`, and a backslash `\\`. In the code of a group, a space is `\ `. A line break in a title or a reason is written as a space.
- **Lists** are comma separated (`tags`, `dependsOn`, `owners`, catalog `types` and `validations`). `owners`: the first one is the main owner; a new card without an `owners` line gets the importing user as its only owner (and as creator if there is no `creator`), and an empty `- owners:` line keeps it without owners (the export writes it). `validations`: `[x] Name` done, `[ ] Name` pending; a new card without that line gets those of the catalog, pending, and an empty one keeps it without any.
- **`due`:** the day the card has to be done by, `YYYY-MM-DD`; empty means none.
- **`blocked`:** the reason the card is blocked; empty or missing means not blocked. **`paused`:** the same, for a card that was left for now.
- **Extension fields:** the text, list and number fields of the board's active extensions that are not `readOnly` (for example `project`, `branch`, `prs`) are written and read like core fields. Fields of extensions the board does not have are ignored on import.
- **Not in Markdown:** extension fields of type `object` or `json`, `readOnly` fields (for example the column steps of `hours`), each extension's board data (`ext`: workday, linked PRs…), the active extensions and the package. For an exact copy use the JSON export: it has all of that, and importing it gives the same board.
- **Sizes:** `id hours` pairs, comma separated. The hours are the last word: the id may have spaces.
- **Card line:** `- [ ] T-12 Title`. The id is `T-` and up to 8 digits, and it is optional: a card without id is new and gets the next free id. The checkbox is informative only (`[x]` when the column has the `done` role); the column is the `###` heading the card is under, or its `column` line under `## Loose`.
- **Card order:** the order of the lines inside a column. Cards that keep their current relative order keep their position. The place of the loose cards between those of an epic is not in the file: on the same board they stay where they were, and on a new one they go after.
- **Epic heading:** `### E-3 Title`; without id it matches an epic with the same title or creates a new one. `completed` is computed by the server and ignored on import; `archived` is `yes` or `no`. Each `group:` line is `CODE Title`.
- **Column heading:** `### Name`, with `- id:` to match an existing column; without id it matches a column with the same name or creates one. `role` must be unique in the board. `- limit: 3` is how many cards it should hold; `- limit: 0` takes the limit away.
- **People:** `- id: Name #rrggbb`. Only people missing from the board are added.

## Merge semantics

- Objects are matched by id (columns also by name, epics also by title). The `epic` of a card can be its title too, also of a new epic of the same file.
- A field that is not written keeps its current value; on a new object it gets the default. An empty value (`- tags:`) clears a list.
- Nothing is deleted by an import: catalogs and epic groups are merged, extra columns, epics and cards stay.
- An object that fails the checks (unknown type or size, missing column, inside more than 100 subtasks…) is listed in `ignore` with the reason, and the rest is still imported.
- A card that depends on one that is neither in the file nor on the board, or is its subtask, comes in without that link, and `ignore` says which.
- Exporting and importing back into the same board changes nothing; importing into a new board gives the same board (`test/import-export.test.js`).
- The JSON export (`?format=json`) is the exact board; importing it uses the same merge, including `order` numbers.

### From another board

Every board counts from `T-1`, so the `T-1` of another board is another card. When the file says that it comes from another board (`board` in the front matter, the `id` in JSON), nothing that was here changes:

- Every card and epic comes in as new, with the next free numbers, and the links between them (`epic`, `parent`, `dependsOn`) change with them. A link to something that is not in the file is left out, and the plan says it in `ignore`.
- Columns are matched by role, then by name, then by id, and stay as they are here, like the hours of the sizes. Only what is missing is added: the columns that some card of the file needs, and the names in the catalogs.
- The cards go after the ones of each column, in their order. The `ext` data of a JSON export does not come.

`match` in the request chooses it by hand: `true` changes the ones with the same number, for a copy of this board that was worked on somewhere else; `false` brings any file in as new. In the plan, `from` is the number that a new one had in the file, and `was` the title before of one that changes.
