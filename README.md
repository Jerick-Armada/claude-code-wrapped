# Claude Code Wrapped

Your year with Claude Code, one card at a time: chats, busiest day, favorite topic, favorite model, how many agents you had working at once, PRs, and how often you cursed. The last card saves as a picture you can post. You also get all the cards as a PDF, if you have Chrome, Edge, Brave or Chromium.

An unofficial fan project. Not made by Anthropic.

## Install

You need Claude Code. In Claude Code, type these one at a time:

```
/plugin marketplace add Jerick-Armada/claude-code-wrapped
/plugin install wrapped@claude-code-wrapped
```

Then type `/wrapped`. If another command already has that name, type `/wrapped:wrapped`.

`/wrapped` gets the newest version each time you run it.

It runs on Node 20 or newer. If you do not have that, it gets a temporary copy from nodejs.org (30 to 60 MB), checks its fingerprint, and deletes it once your page is made. Nothing is installed.

## What leaves your computer

The counting happens on your computer and nobody collects your numbers. Two things do go out:

- Your chat titles and numbers go to Claude, on your own account, so it can pick your title and topics.
- GitHub is asked how many PRs you made, if you have `gh` signed in.

Your chat titles never go on the page. Folder, project and branch names are checked for and refused, but a private name can still slip through, so look at every card before you post.

## Where the numbers come from

- Chats, tool runs, skills and models: Claude Code's own files in `~/.claude`. It deletes old chats, so some cards start later than others. Cards say when their count starts.
- Other models: Codex and OpenCode, if you use them.
- Agent hours and the cursing card: also T3 Code, if you use it.

A card with nothing to show is left out.

## Work on it

`node --test` runs the tests. There is nothing to install.

The font is [Archivo](https://github.com/Omnibus-Type/Archivo), under the SIL Open Font License.
