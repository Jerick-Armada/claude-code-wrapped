---
name: wrapped
description: Make this person's Claude Code Wrapped, a tap-through page of their own year with Claude Code. Use when they type /wrapped or ask for their Claude Code Wrapped.
---

1. Run `node --version`. `<path>` is `${CLAUDE_SKILL_DIR}` for now.
   - Node 20 or newer: `<run>` is `node "<path>/scripts/wrapped.mjs"`.
   - Missing or older: `<run>` is `sh "<path>/scripts/without-node.sh"`. Say: "You don't have Node 20 or newer, so I'm getting a temporary copy from nodejs.org (30 to 60 MB). It is deleted once your page is made." Never install Node.
2. Run `<run> latest` with a 5 minute timeout. It gets the newest version and prints JSON.
   - If the temporary copy of Node could not be used, tell the person what it said, add that Claude Code Wrapped needs Node 20 or newer, and stop.
   - If it fails in any other way, tell the person you could not check for a newer version, and keep the same `<path>`.
3. If `note` is not null, tell the person what it says, in one line.
4. From now on `<path>` is the `path` it printed. Read `STEPS.md` in that folder and follow it, with the same kind of `<run>`.
