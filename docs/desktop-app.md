# Desktop app

`conduit app` opens Conduit in its own window. It is the same agent as the terminal app, in a workspace with a map of your project, a file tree, editor tabs, search, git changes and a terminal. Several chats can run at once, each on its own model.

## Find your way

The tabs on the left open Chats, Memory, Files, Find and Git. The middle holds the [Mind](team.md) and your open files, with the terminal below. Chat and Team are on the right. Three buttons at the top hide or show the side panel, the terminal and the chat. Drag the lines between panels to resize them; Conduit remembers the sizes.

| Keys | What it does |
| --- | --- |
| Ctrl+P | open a file by name |
| Ctrl+Shift+P | every command |
| Ctrl+Shift+F | search in all files |
| Ctrl+Shift+E, Ctrl+Shift+G | files, changes |
| Ctrl+S, Ctrl+W, Ctrl+F | save, close the tab, find in the file |
| Ctrl+` | terminal |
| Ctrl+B, Ctrl+J | hide or show the side panel, the chat |
| Ctrl+Shift+B | the Mind and your memory |
| Ctrl+K, Shift+Tab | models, mode |

When Conduit edits a file you have open, the tab updates. If you have unsaved changes there, they stay, and you choose which version to keep.

## Delete many things at once

Press **Select** above a list, or use Ctrl+click and Shift+click, then **Delete**. It works for chats, files and git changes. **Undo** shows for ten seconds.

Deleted files and discarded changes are moved to `~/.conduit/trash` and removed after a week. If you delete a file because it holds a password, empty that folder too. Deleted chats can be undone until the message goes away; they are not kept on disk.

## Start it

```sh
npm install                  # once, to get Electron
conduit app                  # opens the Electron window
conduit app --browser        # uses an Edge or Chrome window instead
conduit app --no-open        # starts the server and prints nothing else
```

Without Electron, `conduit app` opens the same page in an Edge or Chrome app window, or your normal browser.

## How it is protected

- The server listens on `127.0.0.1` only and checks the Host and Origin of every request.
- The window opens with a code that works once. The page swaps it for a token and sends that token in a header.
- The page has a strict content security policy: no scripts, images or connections from anywhere else.
- In Electron, new windows, downloads and permission requests (camera, microphone and so on) are blocked. Links open in your normal browser.

## Build a Windows app

```sh
npm run desktop:pack         # writes dist/Conduit-win32-x64/Conduit.exe
```

This downloads `@electron/packager` with `npx` when you run it. For another system, change `--platform` and `--arch` in the script. The build is not signed, so Windows may warn before opening it.
