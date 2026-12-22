# Desktop app

`conduit app` opens Conduit in its own window. It is the same agent as the terminal app, with your chats on the left, the conversation in the middle, and a panel on the right for changes, files and a terminal. Several chats can run at once, each on its own model.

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
