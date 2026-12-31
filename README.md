# Conduit

A coding agent for your terminal that runs on free models and switches to the next one when a limit hits.

![Conduit's home screen: the name drawn in pipe letters above a wiring diagram of four free models](docs/images/home.svg)

Free models are good enough for a lot of coding work, but each one runs out: 40 requests a minute here, 50 a day there. Conduit lines up several as a **route**. The first one answers. When it hits a limit or goes down, the next one picks up the same task where it stopped.

Every provider is a wire with its own colour. The live wire colours the screen, so you always know who is answering.

![A finished task: the first model hit a rate limit, the second fixed the bug and ran the test](docs/images/chat.svg)

## Start

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/siddharthsivaramancode/conduit
cd conduit
npm link
```

Then, in any project:

```sh
conduit
```

If [OpenCode](https://opencode.ai) is installed, its free models work with no key. For more, type `/setup` and paste a free key from any of these:

| Provider | What is free | Get a key |
| --- | --- | --- |
| NVIDIA NIM | about 40 requests a minute | [build.nvidia.com](https://build.nvidia.com/settings/api-keys) |
| Groq | small daily limits, very fast | [console.groq.com](https://console.groq.com/keys) |
| Google Gemini | a free tier with a Google account | [aistudio.google.com](https://aistudio.google.com/apikey) |
| OpenRouter | `:free` models, 50 requests a day | [openrouter.ai](https://openrouter.ai/keys) |
| Kilo Code | its free models | [app.kilo.ai](https://app.kilo.ai) |
| Z.ai | GLM Flash models | [z.ai](https://z.ai/manage-apikey/apikey-list) |
| Pollinations | a daily allowance | [enter.pollinations.ai](https://enter.pollinations.ai) |
| Cloudflare Workers AI | a small daily allowance | [dash.cloudflare.com](https://dash.cloudflare.com/profile/api-tokens) |
| Ollama, LM Studio | runs on your own computer | [ollama.com](https://ollama.com), [lmstudio.ai](https://lmstudio.ai) |

Free tiers change often; these were checked in December 2026. Conduit reads each provider's live model list and hides the paid models it can recognise. Pollinations gives you a small free balance and some of its models draw on it.

## What it does

- **Works like the agents you know.** It reads and searches your code, edits files, runs commands, checks its work, and shows every change as a diff. It follows `AGENTS.md` and `CLAUDE.md`.
- **Keeps going.** Rate limits, used-up credit, outages and models that hang all move the work to the next wire. If every model is at a short limit, Conduit waits and carries on by itself.
- **Tries again elsewhere.** Send the same message to another model in one click. The first try's edits are put back first.
- **Takes it back.** In the desktop app, each answer lists the files it changed, with one Undo button for all of them.
- **Asks first.** You approve each edit and command, or allow a kind of step for the rest of the chat.
- **Works as a team.** Give one job to Claude Code and several free models, watch their cursors move over your files, and read what they found on one shared board. [More about it](docs/team.md).
- **Remembers.** Every Conduit chat, and your Claude Code chats if you connect them, is wired to the files it touched. Search them all, or carry on with an old one.
- **Skips models that never answer.** It tries NVIDIA's models for you, puts the working ones first and moves past the rest.
- **Runs helpers.** For a big job, helper agents read different parts of the code at the same time.
- **Runs Claude Code.** Pick any Claude model your plan offers, and how much effort it puts in, and it works inside Conduit on your own Claude plan, with Conduit's permission prompts. When it hits its limit, the next model on the route carries on.
- **Uses the plans you have.** Link ChatGPT, GitHub Copilot, Google Antigravity or Kimi through the company's own signed-in program. Conduit never sees your sign-in. New, and not yet tried with every real account. [More about it](docs/memberships.md).
- **Checks its edits.** It tells the model when an edit breaks a file, and can run your test command after changes and hand back what failed.
- **Finds a stand-in.** When a model stops answering, Conduit looks for the same model at another provider you have a key for.
- **Tests itself.** **Settings, Test everything** tries each model and key, Claude Code, Git and the terminal, and says what to fix.
- **Drives OpenCode.** Pick an `opencode/…` model and its agent runs inside Conduit, with Conduit's permission prompts.
- **Has no runtime dependencies.** The terminal app is plain Node.js. Electron is only needed for the desktop window.

## Let Claude Code use it

Conduit can take small reading jobs off Claude's hands. A free model reads the files and Claude gets only the answer.

```sh
claude mcp add --scope user conduit -- conduit mcp
```

Claude then has an `ask` tool for things like "summarise this log" or "find every place that writes to the database". It can also read and add notes on the project's shared board. It can't edit your files, run commands or open web pages. [More about it](docs/claude-code.md).

## Desktop app

**On Windows,** download `Conduit-windows-x64.zip` from the [latest release](https://github.com/siddharthsivaramancode/conduit/releases/latest), extract it and open `Conduit.exe`. It asks which project folder to work in. The app is not signed, so Windows may warn about an unknown publisher; the release page lists a checksum. It does not update itself.

Or run it from the source on any system:

```sh
npm install        # once, to get Electron
conduit app
```

![The desktop app: files, an open editor, a terminal, and the chat asking before an edit](docs/images/desktop.jpg)

The same agent in a workspace: file tree, editor tabs, search, git changes and a terminal around the chat. Pick many chats, files or changes at once, and undo a delete. [More about it](docs/desktop-app.md).

## Commands

| In your shell | |
| --- | --- |
| `conduit` | open the full-screen app in this folder |
| `conduit "add a dark mode"` | start with a message |
| `conduit -c` | continue the last conversation here |
| `conduit -p "explain src/"` | print one answer and exit; reads only, unless you add `--auto` |
| `conduit inline` | chat in the normal scrollback |
| `conduit app` | open the desktop app |
| `conduit mcp` | serve other agents |
| `conduit providers` | show which providers are ready |

| In the chat | |
| --- | --- |
| `Tab` | Build (asks first), Auto, Plan (reads only) |
| `Ctrl+K` | pick a model |
| `Ctrl+P` | every command |
| `@` and `!` | add a file; run a shell command yourself |
| `/route`, `/fallback` | change the order; add a backup model |
| `/undo`, `/diff`, `/review` | take back, see or review changes |
| `/link`, `/unlink` | use a membership, or stop using it |
| `/check` | set a command that checks each change, such as `npm test` |
| `/compact` | turn a long chat into notes |
| `/doctor` | check keys, models and timeouts |

## Before you trust it

What the model reads goes to the provider that is answering, and free providers may keep it. For private code, use a model on your own computer.

Auto mode is not a sandbox. It asks before risky commands and files outside the project, but a command still runs with your own rights. [SECURITY.md](SECURITY.md) says exactly what is protected and what isn't.

## Add your own provider

Any OpenAI-compatible API works. Add it to `~/.conduit/config.json`:

```json
{
  "custom": [
    { "id": "mine", "name": "My server", "baseURL": "http://127.0.0.1:4000/v1", "models": ["qwen3-coder"], "needsKey": false }
  ]
}
```

Addresses that aren't on your own computer or network must use `https`.

## Work on it

```sh
npm test                       # offline, against a scripted model
npm run test:models            # calls your real providers
node scripts/screens.mjs       # redraws the terminal pictures above
```

`src/agent.js` is the agent loop and the permission checks, `src/llm.js` the streaming and fallback, `src/providers.js` the provider list, `src/tui/` the terminal app, `src/server.js` and `ui/` the desktop app, `src/mcp.js` the link for other agents. [How fallback and timeouts work](docs/provider-timeouts-and-fallback.md).

## License

[MIT](LICENSE). Conduit is an independent project and is not connected to Anthropic, OpenCode or any provider it can use.
