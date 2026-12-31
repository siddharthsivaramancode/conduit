# Security

Conduit gives a language model tools that can change files and run commands on your computer. This page says what protects you, and what does not.

## Report a problem

Please don't open a public issue for a security problem. Use **Security → Report a vulnerability** on this repository's GitHub page. Say what an attacker could do and the steps to repeat it.

## What leaves your computer

Your messages, and any file, search result or command output the model looks at, go to the model provider that is answering. When Conduit falls back, the next provider gets the conversation too. Free providers may keep or train on what you send; read their terms. For private code, use Ollama or LM Studio, which run on your own machine. Conduit has no server of its own and collects nothing.

## What protects you

- **Permissions.** *Ask* mode asks before every edit, command and web page. *Plan* mode can only read. *Auto* mode edits and runs commands without asking, but still asks for files outside the project, files that usually hold passwords, files other programs obey (such as `.git/hooks` and CI files), web pages, and commands that delete, reach outside the project, download code or hide what they do.
- **Typing can't approve by accident.** A request that appears while you type doesn't take the keyboard, and the terminal app waits for a short pause before a key counts.
- **Opening a project doesn't run it.** Git hooks and filters set by a downloaded folder are switched off, or git is not run there.
- **Your code goes where you chose.** A provider can't redirect a request to another address.
- **"Always allow" is narrow.** It covers that exact command, that one web host, or edits in this project, and it ends with the chat.
- **Paths.** Links, junctions, network paths and Windows device names are resolved before the check, so a link can't lead out of the project unnoticed.
- **Keys.** They are kept in `~/.conduit/config.json`, readable only by your user where the system supports it. Commands the model runs don't get your provider keys in their environment, and known key values are removed from tool results.
- **The desktop app's local server** listens on `127.0.0.1` only. It checks the Host and Origin of each request and needs a token that is handed over once, at launch.
- **Web pages.** Fetches refuse private and local addresses, and are limited in size and time.
- **OpenCode** is given a fixed list of tools. Anything not on the list, including its browser scripting tool, is refused.
- **`conduit mcp`** can read a project and add notes to its shared board. It has no tool to edit your files, run or fetch, and refuses your home folder and settings folders.
- **No runtime dependencies**, so there is no npm supply chain behind the terminal app.
- **Claude Code chats** are read only after you connect them, and shown only in the app. A chat reaches a model only if you put it in a message and send it.
- **Claude Code as a teammate** starts without a terminal, web access, your connectors or a project's own settings. It can change files only when you tick the box for that job.

## What does not protect you

- **Auto mode is not a sandbox.** A command runs with your own rights. The check for risky commands is a list of patterns, and patterns miss things. Use a container or a virtual machine for code you don't trust.
- **Prompt injection is not solved.** Text in a file or web page can try to steer the model. Conduit tells the model to treat such text as information and keeps the permission checks outside the model, but read what you approve.
- **Other agents you start from Conduit** follow their own rules, not these.
- Programs already running as your user can read your saved keys.
- **The shared board is sent to agents.** Recent notes go with every team job, to that agent's provider. A misled agent could write a misleading note; notes are marked as information, which helps but is no guarantee.
- **Linked memberships run the company's own program**, which decides when to ask. Conduit shows every request it gets and only ever allows it once, but a program's own rules can let a step through, and reading a file usually needs no permission. Conduit never reads or stores the sign-in. [More about it](docs/memberships.md).
- **Other agents, such as OpenCode or Gemini CLI, follow their own rules** when you give them a team job, and may run commands.
