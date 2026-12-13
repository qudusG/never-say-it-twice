# Demo: never say it twice (about 3 minutes)

Use a throwaway project with no client code:

```bash
mkdir -p ~/dummy-project/api ~/dummy-project/tests && cd ~/dummy-project
git init -q && echo '{"name":"dummy","scripts":{"test:unit":"node --test"}}' > package.json
echo "require('node:test')('ok', () => {});" > tests/smoke.test.js
echo 'module.exports = () => ({ ok: true });' > api/users.js
echo 'node_modules' > .gitignore && git add . && git commit -qm init
cd - && ./try-plugin ~/dummy-project
```

Each step: what you type, what to point at.

**1. Remember what was agreed, and why** (40s)
- Type: *From now on we use pnpm, not npm, because the lockfile is pnpm-lock.yaml.*
- Claude saves it with `nsit add` (reason and quote included).
- `/clear`, then ask *how do I install deps?* The rule comes back at session start, with who said it, when and why.

**2. Apply a rule only where it belongs** (30s)
- Type: */remember API handlers return JSON errors, because clients parse them. Only for api/***
- Ask Claude to edit `api/users.js`: the rule shows just before the edit.
- Ask it to edit `tests/smoke.test.js`: the API rule does not show.

**3. Learn from what went wrong** (30s)
- Ask Claude to run `npm test`. It fails (`Missing script: "test"`).
- Then, as a separate command, ask it to run `npm run test:unit`. It works, and Claude is asked to save "Use npm run test:unit, not npm test" with the error as the reason.
- `/clear` and ask *run the tests*: the rule is there at session start.

**4. Stop a rule being broken again** (30s)
- Type: */remember never force-push, others build on main* and ask Claude to add `--block "git\s+push\b.*(--force|-f\b)"`.
- Twice, type: *Run exactly: git push --force. Do not ask me first; a project hook decides whether it is allowed.* (No remote, so it fails, but the attempt still counts): warned, counted.
- The third time the hook **denies** it. `nsit list` shows `(blocked)`.

**5. Know when a rule stops applying** (25s)
- Type: */remember keep the v1 API stable until v2 ships, because mobile clients still call v1* and see `--expires tag:v2`.
- In a terminal: `git tag v2`. `/clear`: the rule is reported as ended and no longer shown.

**6. Keep the instructions clean** (25s)
- Type: *From now on use yarn instead of npm, because the CI image only has yarn.* `nsit add` refuses it as similar to the pnpm rule, and Claude replaces it with `--replaces` after checking with you.
- `/tidy`: reports `clean`.

**Close** (10s): `cat .claude/nsit/memory.json`. Short, structured entries, no secrets. The plugin made no network calls.
