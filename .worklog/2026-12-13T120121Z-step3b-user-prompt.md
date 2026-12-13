**Their words:**
go on

**What I did:**
I wrote solution/hooks/user-prompt.js. It redacts the prompt, finds the first sentence that isn't a question and contains a decision phrase, and asks Claude to save it with nsit add (rule, why, who, quote of at most 120 chars). It writes nothing to disk.
I registered it under UserPromptSubmit in hooks.json and added test/user-prompt.test.js: 10 phrases that trigger, 8 that don't, a secret that gets masked, quote length and quoting, bad input, and no files written. All 52 tests pass.
I updated plan.md Progress to say 3b is done. I haven't committed: I'm waiting for them to approve the diff.

**Files changed:**
solution/hooks/user-prompt.js, solution/hooks/hooks.json, solution/test/user-prompt.test.js, plan.md

**Where it stands:**
Step 3b is built and its tests pass, but it isn't committed yet. Waiting for their approval to commit. 3c not started.
