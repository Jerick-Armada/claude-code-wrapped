---
name: wrapped
description: Make this person's Claude Code Wrapped, a tap-through page of their own year with Claude Code. Use when they type /wrapped or ask for their Claude Code Wrapped.
---

1. Run `node --version`. If Node is missing or older than 20, say "Claude Code Wrapped needs Node 20 or newer" and stop. Do not install it.
2. Run `node "${CLAUDE_SKILL_DIR}/scripts/wrapped.mjs" latest` with a 4 minute timeout. It gets the newest version and prints JSON. If it fails, tell the person you could not check for a newer version, and use `${CLAUDE_SKILL_DIR}` as `path`.
3. If `note` is not null, tell the person what it says, in one line.
4. Read `STEPS.md` in the folder `path` names, and follow it. Use that folder for every later command.
