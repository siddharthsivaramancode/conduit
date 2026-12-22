# Use Conduit from Claude Code

`conduit mcp` is a small MCP server. It lets Claude Code, or any other MCP client, hand reading and drafting jobs to a free model and get back only the answer. The files are read by the free model, so they don't fill up Claude's context.

## Add it

```sh
claude mcp add --scope user conduit -- conduit mcp
```

On Windows, if `conduit` is not found, give the full paths:

```sh
claude mcp add --scope user conduit -- node C:\path\to\conduit\bin\conduit.js mcp
```

Remove it with `claude mcp remove conduit -s user`.

## The tools

| Tool | What it does |
| --- | --- |
| `ask` | Runs one job on the best free model that is ready. Takes `task`, and optionally `folder` (an absolute project path) and `model`. |
| `models` | Lists the models that are ready, in the order they are tried. |
| `team_read` | Reads the project's shared board. |
| `team_post` | Adds a note to it. A note can't be signed as you. |

Good jobs: "summarise these logs", "list every place that writes to the database", "draft a commit message for this change", "what does this module export".

Leave out anything private, and anything where a wrong answer is costly. Free models are smaller and make mistakes, so every answer ends with the name of the model that wrote it and a reminder to check it.

## Limits

- It can read and search one folder, and add notes to the shared board in Conduit's own folder. It has no way to edit your files, run commands or open web pages.
- It refuses whole drives, your home folder, and settings folders such as `~/.ssh`.
- Files that usually hold passwords are refused, because nobody is there to say yes.
- A job stops after 4 minutes, and 4 jobs can run at once.
- The task and the files the model reads are sent to that model's provider.

To make Claude reach for it by default, add a line to your `CLAUDE.md`:

```
For bulk reading and first drafts, use the conduit ask tool, then check what it says.
```
