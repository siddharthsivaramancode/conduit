# Use a plan you already have

Conduit can send a message through a membership you already pay for, or have for free, next to the free models on your route.

It never signs in for you and never reads your sign-in. Each membership works through the company's own program, installed and signed in by you. Conduit starts that program, passes your message along, and shows its answer and its requests for permission.

| Membership | The program it uses | Install | Sign in |
| --- | --- | --- | --- |
| Claude | Claude Code | [its website](https://claude.com/claude-code) | `claude` |
| ChatGPT | [Codex](https://github.com/openai/codex) | `npm install -g @openai/codex` | `codex login` |
| GitHub Copilot, free or paid | [Copilot CLI](https://github.com/github/copilot-cli) | `npm install -g @github/copilot` | `copilot login` |
| Google | [Antigravity](https://antigravity.google) | from its website | `agy login` |
| Kimi | [Kimi Code](https://www.kimi.com/code) | `npm install -g @moonshot-ai/kimi-code` | `kimi`, then `/login` |

On Windows, the Codex desktop app is enough: if you are signed in there, press **Link** and skip the install.
| OpenCode Go | [OpenCode](https://opencode.ai) | from its website | `opencode auth login` |

## Link one

In the desktop app, open **Settings, Models & keys, Memberships** and press **Link**. In the terminal, type `/link chatgpt`, and `/link` on its own to see them all. Linking asks the program who is signed in. It sends no message, so it uses none of your plan.

Then pick it like any other model. `/unlink chatgpt`, or **Unlink** in Settings, stops Conduit using it and leaves you signed in to the program itself.

Claude Code and OpenCode need no linking. Once they are signed in, their models are in the menu.

## How it behaves

- **Only when you pick it.** Conduit never adds a membership to your route by itself. At its limit, the next model on your route carries on.
- **Your permission prompts.** Requests to edit or run something come to Conduit's own panel. It only ever answers "this once" to the program, and it switches the program to a mode that asks. If it can't, it refuses to start.
- **Undo.** Edits that were asked about can be taken back with one click, including edits to several files at once.
- **What is stored.** The plan name, how much of the limit is used and the model names, in `~/.conduit/members.json`. No email address, no token.

## Know this first

- These links were built from each company's documentation and tested with stand-in programs. They have not yet been tried with every real account. If one misbehaves, please [open an issue](https://github.com/siddharthsivaramancode/conduit/issues).
- The program decides when to ask. Codex runs with its read-only sandbox on. The others can have rules of their own that let a step through without asking, and none of them has to ask before reading a file.
- Your plan's own terms still apply. They can change, and a company can decide to stop allowing this.

## Not supported, on purpose

- **Gemini CLI with a Google sign-in.** Google's terms don't allow other software to use that sign-in. A free Gemini API key works, and so does Antigravity.
- **The Z.ai GLM Coding Plan.** It may only be used in the tools Z.ai lists. An ordinary Z.ai key works.
- **Copying a token out of another program.** Conduit will not do this for any company.

Checked on 31 December 2026.
