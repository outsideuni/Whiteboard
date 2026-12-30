<div align="center">

<img src="build/icon.svg" width="88" alt="Whiteboard icon">

# Whiteboard

**Notes with pictures, all in one place.**

A simple Windows app for copying and pasting pictures, marking changes on them and writing notes, by Unimotions.

[Download](../../releases/latest) · [Quick start](#quick-start) · [Shortcuts](#shortcuts) · [Build it yourself](#build-it-yourself)

</div>

![Explainer in 30 seconds: drag a screenshot onto the board, mark the changes on it, drop a picture into a note and keep writing below it, tick off a list and copy it all as text](docs/explainer.gif)

## What it is made for

- **Capture ideas:** put pictures, notes and lists next to each other before they get lost.
- **Explain designs:** show right on the screenshot what should change, and why.
- **Troubleshoot:** list bugs with a screenshot and tick them off when they are fixed.
- **Brief an LLM:** give Claude, ChatGPT or another assistant one clear overview instead of many single messages. Pictures and explanations are optional: use as many or as few as you need.

## What it does

- **Pictures first:** drag in files or pictures from your browser, or paste a screenshot with Ctrl+V.
- **Mark changes on the picture:** numbers with a comment, arrows, frames, pen and marker. Move or resize the picture and the marks come along.
- **Notes with pictures inside:** drop a picture between two lines, or paste it while you write, and keep writing below it.
- **Lists:** tick off what is done.
- **Several boards**, with undo, zoom, and a light and a dark design.
- **Share:** save or copy the board as a picture, or copy all notes as text.
- **Saves by itself:** there is no save button, and nothing is lost when you close the app.

## Give a board to an LLM

1. Mark the problems on your screenshot with numbers and write a short comment on each.
2. Choose **Share**, then **Copy as picture**, and paste it into the chat.
3. Choose **Share**, then **Copy notes as text**, and paste that too.

The numbers in the text match the numbers in the picture, so the assistant knows which spot you mean:

```text
1. [ ] Bigger button
2. [ ] Warmer photo

Before launch
- [x] Check phone view
- [ ] Ask for feedback
```

You only want to share a part? Select it first.

## Quick start

1. Download the ZIP from the [latest release](../../releases/latest) and extract it to a place where it can stay.
2. Open the folder `Whiteboard`, then `App`, and run `Whiteboard.exe`.
3. Drag a picture onto the board, or double-click to write a note.

The EXE is not code-signed, so Windows SmartScreen may warn you the first time you start it.

**Update:** close the app and replace the folder `App`. Your boards are next to it and stay as they are.

Windows 10 or 11, 64-bit.

## Shortcuts

| Key | What it does |
| --- | --- |
| Double-click | New note, or edit an existing one |
| 1 to 9, 0 | Choose a tool: select, note, text, list, number, arrow, frame, pen, marker, picture |
| Ctrl+V | Paste a picture or text |
| Mouse wheel | Zoom |
| Right mouse button or Space + drag | Move the board |
| Ctrl+1 / Ctrl+0 | Show everything / 100 % |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+D | Duplicate |
| Alt while dragging | Move a picture without its marks, or without putting it into a note |

## Privacy

Your boards are ordinary files in the folder `Boards` next to the app: one folder per board, with the pictures in it. There is no account, no cloud and no tracking. The app only goes online when you drag in a picture from a website, to download that picture.

## Build it yourself

You need [Node.js](https://nodejs.org) 22 or later.

```powershell
npm install
npm start
```

`npm run dist` builds the ZIP into `dist\`, and `npm test` operates the real app like a person would, in a throwaway folder.

For a German interface, set `"language": "de"` in `app/package.json`.

<details>
<summary>Source files</summary>

| File | Purpose |
| --- | --- |
| `app/main.js` | Window, files and clipboard |
| `app/preload.js` | The few functions the interface may use |
| `app/ui/app.js` | The board: drawing, editing, mouse and keyboard |
| `app/ui/text.js` | Texts of the interface in German |
| `app/ui/board.css`, `app/ui/app.css` | Look of the elements and of the interface |
| `build/build.ps1`, `build/exe.mjs` | Build, with name, version and icon of the EXE |
| `build/icon.svg`, `build/icon.js` | Icon |
| `test/test.mjs` | Test of the whole app |

</details>

## License

© 2026 Unimotions. All rights reserved. Whiteboard is built with [Electron](https://www.electronjs.org) (MIT). The licenses of Electron and Chromium are included in the download.
