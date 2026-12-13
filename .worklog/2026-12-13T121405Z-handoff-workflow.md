# Handoff workflow

**Their words:** [pasted: instructions to set up a handoff workflow: add "Next step" and "Decisions" sections to PLAN.md, create .claude/commands/handoff.md, add a SessionStart hook to .claude/settings.json that prints PLAN.md, and add a PLAN.md line to CLAUDE.md if it is missing; about 15 lines]

**What I did:**
- Added "Next step" (Step 5) and "Decisions" (from Step 4) sections at the end of plan.md.
- Created .claude/commands/handoff.md with the text they gave.
- Merged a SessionStart hook (matcher clear|compact|startup) into .claude/settings.json and kept the existing permissions. The hook reads `plan.md` in lowercase because that is the file's real name.
- Skipped the CLAUDE.md step because CLAUDE.md already loads @plan.md.
- Checked that the settings JSON parses and that the hook command prints plan.md.

**Files changed:** plan.md, .claude/settings.json, .claude/commands/handoff.md

**Where it stands:** done and not committed. Waiting for them to review.
