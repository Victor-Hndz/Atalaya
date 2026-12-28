# Accessibility

Goal: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA, in Spanish and English, light and dark. It is a self-assessment: nobody outside the project has certified it. The owner has tried it by hand on Windows (December 2026) with Narrator, Magnifier at 200 %, the on-screen keyboard, a contrast theme, the display scaled to 200 % and only the keyboard, each time with the same route: create a card, edit it, move it, search, undo and go through "Guide and help". Not with other screen readers nor by people who depend on one. The public statement is `web/pages/{es,en}/accessibility.html`: change it when what is tested, a limit or a result here changes.

## Check it

```
node dev/a11y.js [--lang es|en] [--only <part of a screen's name, or of a check of MORE>] [--port 6471] [--web]
```

It starts its own demo and an Edge or Chrome without a window, goes through the screens and dialogs of `dev/screens.js` in 7 sizes and themes, and exits with an error if something fails. It takes about half a minute. CI runs it too (job `accessibility`, not required to merge, because a new browser version could change a measurement).

| It measures | Criterion |
|---|---|
| Contrast of text, placeholders and field borders | 1.4.3, 1.4.11 |
| Nothing out of the window at 320 × 256 px (400 % zoom), 320 and 375 px, nor with more space in the text | 1.4.10, 1.4.12 |
| Names of what can be used, and that they include the visible text | 4.1.2, 2.5.3 |
| Heading levels and unique ids | 1.3.1 |
| Size of what is pressed (24 × 24 px or enough space around) | 2.5.8 |
| With Tab: focus visible and not covered | 2.4.7, 2.4.11 |
| With a Windows contrast theme: the colours to choose look different, and the focus is seen on what is already chosen | 1.4.11, 2.4.7 |
| Saving a new card is said aloud, outside the dialog that closes | 4.1.3 |
| When the board is redrawn, the focus and the view stay where they were, and no card is left as it was before (`--only repintar`) | 2.4.3, 3.2.2 |
| A dialog with something written asks before it closes or shows something else, one just opened does not, and a change that comes from outside does not erase what is being written (`--only "sin guardar"`; the screens that leave something written are in `UNSAVED`, in `dev/screens.js`) | — |
| Seven tabs of the same browser load, save and hear of the changes of the others, and a save without an answer is said (`--only "muchas pestañas"`) | — |
| Only with `--web`: no text over a drawing or an image, at 12 widths from 320 to 3840 px, also with more space in the text | 1.4.3 |

A new dialog or view goes in `dev/screens.js`, which `dev/review.js` (every screen by hand, with next and back) uses too. When a check is wrong, fix the check: do not add exceptions by name.

## What a machine does not see

Checked by hand, with keyboard and mouse. Keep it when you change the page:

- **Nothing needs dragging (2.5.7) or a mouse (2.1.1).** Cards move with the "⋯" menu or with Alt+arrows; columns, with their options. HTML drag does not work on touch screens, so the menu is also the only way there.
- **Focus comes back** to the card or button that opened a dialog or a menu, also after the board is drawn again (`focusCard`).
- **The title is the card's control**: a `div role="button"`, because Firefox does not start a drag from a `<button>`. The card itself takes no focus.
- **Messages are read aloud (4.1.3)**: `say()` writes in one live region and moves it into the open dialog, since the rest of the page is inert. `toast()` already calls it. What is said just before a dialog closes is said again outside it, and every form of `onSave` says at least "Saved".
- **Single-key shortcuts can be turned off (2.1.4)** in "Keyboard shortcuts" (`prefs.keysOff`). A new one, also from an extension, goes after that check.
- **Escape hides the buttons that appear over a card (1.4.13).**
- **No information by colour alone (1.4.1)**: priority has a symbol, a due date is said in words, the epic is written in its lane and in the card, and swatches have names.
- **Chosen colours stay readable.** As text, their lightness is limited with `--ink-min` and `--ink-max`; as a background, `inkFor` picks black or white, whichever reads better. A colour added to `SWATCHES` (`logic.js`) needs its name in both `swatchNames`.
- **A colour of one's own is chosen with three native sliders or its code**, never by dragging over a plane.
- **Muted, not transparent.** To dim something use `--muted`; `opacity` lowers the contrast below the minimum. Borders of fields use `--field`.
- **Cards out of sight are not laid out** (`content-visibility: auto` on `.card`), but they stay in the accessibility tree and `Tab` and the page search reach them. It clips what sticks out of the card, so anything drawn outside it needs `visible`, like the frame of a change of someone else.
- **No text over a drawing** (web). A drawing grows with the window and slides under the text where nobody looked: it happened on wide screens. In the page the drawing goes after the text, and only the sky, which is a plain background, may be behind it. The check does not read gradients: it measures the text against `--sky-worst` (`web/style.css`), the end of the sky with less contrast. Keep it true if the sky changes.
- `prefers-reduced-motion` removes the animations, also the entrance of the first load (`enter()`) the card that grows into its detail and back (`openFrom`, `closeDialog`: a View Transition; without support, or with the card out of sight, it slides from the side) and what is moved from code (ask `canMove()` first), and `forced-colors` (Windows contrast themes) marks what is chosen with an outline, a double one when it also has the focus. Windows replaces every background there: where the colour itself is the choice, use `forced-color-adjust: none`.

## Known limits

- The server speaks English. The page translates the messages of the core (`TEXTS.es.server`) and those of each extension (`errors` in its `page.js`); one without a translation is shown in English.
- Colours that the user picks for columns and epics may have little contrast as a dot or a bar, which only repeat what is written next to them.
- Undo, errors and other notices go away on their own (5 s or more, by length). What they say is also in the history, except errors.
- A description is shown with its headings, lists and boxes, but a Markdown table in it stays as it was typed, without the structure of a table.
