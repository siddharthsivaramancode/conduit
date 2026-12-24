# The map, your chats and the team

## Chats and Claude Code

The **Chats** list holds your Conduit chats for this project. A ring is a Conduit chat and a square is a Claude Code chat. Search looks through what was said, not only titles, and also in chats from other folders.

Press **Connect Claude Code** below the list once. It does two things:

- It lists your Claude Code chats. Conduit reads them from `~/.claude/projects`, shows them in the app and sends them nowhere.
- It adds Conduit to Claude Code's tools (`claude mcp add`), so Claude can read and write the team board. If it is already there, nothing changes.

Then **New Claude chat** starts a chat that Claude Code answers, on your own Claude plan. You need [Claude Code](https://claude.com/claude-code) installed and signed in. Edits, commands and web requests go through Conduit's own prompts, and Plan mode only lets it read. You can also pick Opus, Sonnet or Haiku in the model menu. Conduit never puts Claude on a route by itself.

Pick an old Claude chat to see how it started and ended. **Continue here** carries on with a copy of it. **Use as notes** puts a short version into the message box, where you can read and edit it. It goes to a model only when you press send.

## The map

**Map** is the first tab (Ctrl Shift B). It lists the files your chats touched, newest first, and a wire runs from each chat to its files. A solid socket is a file that was changed, a hollow one was only read. Point at a chat or a file to light its wires. Folders no chat has touched are at the bottom.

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
