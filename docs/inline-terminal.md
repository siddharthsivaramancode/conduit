# Inline terminal mode

`conduit inline` runs Conduit in the normal terminal scrollback instead of taking over the screen, so you can scroll, search and copy with your terminal, and earlier output stays after you quit. The agent, permissions, routes, sessions and commands are the same as in the full-screen app.

```sh
conduit inline               # start a chat
conduit inline "fix the tests"
```

## Keys and input

| Input | Action |
| --- | --- |
| Enter | Send the message |
| Ctrl+C | Interrupt the current task; press twice to quit when idle |
| Up / Down | Browse input history |
| Tab | Complete slash commands |
| `!command` | Run a shell command yourself |
| `/command` | Run a Conduit command (see `/help`) |
| `/exit` | Save the session and quit |

Permission prompts accept `y` (yes), `n` (no, the default on Enter) or `a` (always for this session). While a task is running, extra messages you type are queued and sent after the current turn finishes.

## Commands

`/model`, `/fallback`, `/route`, `/helper`, `/setup`, `/key`, `/providers`, `/mode`, `/new`, `/sessions`, `/resume`, `/rename`, `/undo`, `/diff`, `/copy`, `/export`, `/compact`, `/init`, `/review`, `/status`, `/doctor`, `/agents`, `/app`, `/help`, `/exit`.

- `/model provider/model` and `/fallback provider/model` also work without opening a picker.
- `/doctor` checks providers in parallel and shows timeout settings and route readiness.
- `/status` shows version, folder, mode, model, fallbacks, context size and saved keys.

## History and privacy

- Normal input is saved to `~/.conduit/inline_history` (last 200 lines on load).
- Permission answers and API key prompts are not written to history, and lines starting with `/key` or `/setup` are skipped.
- Sessions are saved in `~/.conduit` like in full-screen mode; `conduit -c` continues the latest session in the folder.
