# The Mind, memory and the team

**Mind** is the first tab in the desktop app (Ctrl Shift B).

## Memory

The **Memory** list on the left holds your Conduit chats. Press **Connect Claude Code** to add your Claude Code chats from this computer. Conduit reads them from `~/.claude/projects`, shows them in the app and sends them nowhere. Search looks through what was said, not only titles.

Pick a chat to see how it started and ended. **Use in chat** puts a short version into the message box, where you can read and edit it. It goes to a model only when you press send.

## The map

Each folder is a region and each file is a dot in it. Grey lines show which files import or mention each other. Coloured lines run from each chat to the files it read or changed; the thicker ones are changes. Click a file to open it, or a chat to read it. Scroll to zoom and drag to move.

An open file also has a button that lists the chats that worked on it and the files connected to it.

Agents appear as cursors on the file they are working on. Claude Code shows up here too when you run it in your own terminal, once it is connected.

## The team

Open **Team** on the right. Choose one or more agents, describe a job and press **Give job**. Up to four can work at once.

| Agent | Reading | With "Can change files" on |
| --- | --- | --- |
| Free models | Reads the project | Asks you before each change |
| Claude Code | Reads the project, on your own Claude plan | Changes files in the project without asking. No terminal, no web, no connectors |
| OpenCode, Gemini CLI and others | Not offered | Follow their own rules, and may run commands |

Only one agent at a time can be given a job that changes files. If two agents change the same file within ten minutes, a warning lands on the shared board.

Every result is posted on the board, and every agent gets the recent notes with its next job. Those notes go to that agent's provider, so keep private things off the board.

## Let Claude Code use the board

```sh
claude mcp add --scope user conduit -- conduit mcp
```

Claude then has `team_read` and `team_post`, next to `ask` and `models`. See [Use Conduit from Claude Code](claude-code.md).
