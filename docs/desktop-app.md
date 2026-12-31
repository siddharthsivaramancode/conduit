# Desktop app

`conduit app` opens Conduit in its own window. It is the same agent as the terminal app, in a workspace with a map of your project, a file tree, editor tabs, search, git changes and a terminal. Several chats can run at once, each on its own model.

## Find your way

The tabs on the left open Chats, Files (with search inside files at the top) and Changes. The middle holds the [map](team.md) and your open files, with the terminal below. Chat and Team are on the right. Three buttons at the top hide or show the side panel, the terminal and the chat. Drag the lines between panels to resize them; Conduit remembers the sizes.

| Keys | What it does |
| --- | --- |
| Ctrl+P | open a file by name |
| Ctrl+Shift+P | every command |
| Ctrl+Shift+F | search in all files |
| Ctrl+Shift+E, Ctrl+Shift+G | files, changes |
| Ctrl+S, Ctrl+W, Ctrl+F | save, close the tab, find in the file |
| Ctrl+` | terminal |
| Ctrl+B, Ctrl+J | hide or show the side panel, the chat |
| Ctrl+Shift+B | the map and your chats |
| Ctrl+K, Shift+Tab | models, mode |

When Conduit edits a file you have open, the tab updates. If you have unsaved changes there, they stay, and you choose which version to keep.

## While it works

- **Send the next message now.** It waits above the box and goes out when the answer is done. You can edit it, remove it or send it straight away. If you stop the answer, it stays there until you send it.
- **Undo an answer.** Under each answer is a list of the files it changed. **Undo** puts them all back. A file that was changed again since is left alone. Files changed by a command are not in the list; use Changes for those.
- **Questions wait for you.** A chat that needs your yes says **Needs you** in the list, and the question is still there after a reload.
- **Modes stay in their chat.** Turning on Auto in one chat does not turn it on in the others.
- **Switch projects.** Press the folder name at the top left for recent projects.

## If a model does not work

Open **Settings, Test everything** and press **Start**. It sends one short question to each model on your route and to each key, asks Claude Code once, and checks Git and the terminal. A model that does not answer is skipped. If the same model answers at another provider you have a key for, Conduit uses that one; `"sameModelElsewhere": false` in the config file turns this off.

Pollinations checks your balance against the longest possible answer. When it is too small, Conduit asks again for a shorter answer. Models listed there under `community/` are run by other users: the names may not be true, and the host can read what you send.

**Settings, Models & keys, Replace** swaps a key. If the new one is refused, the old one stays.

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
