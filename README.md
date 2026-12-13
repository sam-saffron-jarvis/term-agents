# Agents for term-llm

Put a few favourite agents beside your chats. Select a name to resume one ongoing conversation, a face to edit the agent, or the pencil for a separate chat. On a phone, swipe through the names under the header. **•••** opens the full team.

![The profile drawer and the phone switcher, using a synthetic research assistant](.github/screens.jpg)

## Install

Use [term-llm](https://github.com/term-llm/term-llm) with Web extension databases, native agent files, memory and jobs. Tested against [60dbd0dd](https://github.com/term-llm/term-llm/commit/60dbd0dd). Earlier builds with the same version string may lack these APIs.

Run as the user serving the Web UI:

```sh
term-llm extensions install sam-saffron-jarvis/term-agents
```

Review the code and SQL before approving. In **Settings → Extensions**, rescan, enable **Agents**, then save and reload. Use a selectable host: omit `--agent`, or replace it with `--default-agent NAME` to keep a favourite as the default. This is an intentional change from a locked host: **all selectable agents become available**, not just those pinned in the sidebar. Keep your existing authentication. Projects are optional.

Start with **Agents → +**. Pin an installed native agent or create a user agent. New definitions request `ask_user` and no preloaded skills; review actual tools, host capabilities and policy before use. No sample chats, prompts or external services are installed.

## How it works

- **Ongoing** is a bookmark to a real Term session, not an unlimited context window. It is created on the first tap, without sending anything. Turning the preference off makes future taps start new chats; turning it back on reuses the bookmark. The usual **New chat** and the pencil never replace it. Concurrent first opens can leave a spare blank chat, not two bookmarks.
- A profile’s name, role, face, group label and starter questions belong to its team. Each expanded project has its own team and bookmarks. A group is a heading, not an automatic multi-agent run. Removing a seat forgets the bookmark but does not delete the agent or conversations.
- **Prompt** edits `system.md`; **Tools** browses native files, including `agent.yaml`. Changes affect the real agent across workspaces. Existing non-executable user files are editable, built-ins are read-only. Use native tools for binary files or scripts. Saves are revision-checked. Copy an unsaved draft before reloading a conflict.
- **Memory** browses, searches and edits the agent’s native notes across workspaces. Open recorded source conversations where available. Confirmed deletion removes the fragment and source links, not the original conversations. **Clock** inspects schedules and runs. Both features need owner access; jobs need a configured scheduler. Read [Term’s extension guide](https://github.com/term-llm/term-llm/blob/main/docs-site/content/guides/extensions.md) before connecting a separate scheduler: it gives owners read access to all its jobs.
- **Consult** appends a plain-text request naming the selected agents and asking the current model to use `spawn_agent`. It neither sends the draft nor guarantees delegation. The active agent must support it. Look for actual tool calls in the native transcript. Conversation starters also just fill the composer.

## Trust and recovery

For a trusted personal server. The extension uses native UI helpers, not a second chat client. Trusted extensions can change real agents and their capabilities. The SQLite roster is **shared and writable across authenticated clients**, including linked devices with access to the extension database. Do not store secrets in profiles or starters. Pinning is not an access control. The database stores appearance, group labels, starters, native agent names, workspace and session IDs, and preferences. It does not copy conversations, files, memories or job output.

For a local checkout, put the extension in the server’s extensions directory as `term-agents`, run `term-llm extensions approve-db term-agents`, then rescan. For a reviewed non-interactive GitHub install, SQL requires `--allow-db` in addition to `--yes`. Session creation is deliberate. The Personal sidebar, header and empty-chat placements depend on Term’s current DOM; project slots use `ui.projects.mount`. After a host upgrade, check both layouts. If an extension breaks the page, open `?safe-mode=1` and disable it. Disabling does not roll back native changes.

## Tests

Linux, Node 22.18+ (native `.mts`), Python 3.11+, `script` from util-linux and the target `term-llm` on PATH:

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium webkit
node tests/navigation.mts
python3 tests/run.py
```

The integration tests create disposable homes, approve only their copies of this checkout, and use a loopback fixture model. They test real native turns, conflicts, two-device bookmarks, project isolation, mobile taps and drafts, and a visual-viewport keyboard simulation. `CHROMIUM` can point to a system binary. WebKit with touch emulation is not a physical iPhone test.
