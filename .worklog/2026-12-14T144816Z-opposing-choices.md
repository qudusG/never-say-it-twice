# Refuse opposing choices

**Their words:** [pasted: the Mac Claude session rerunning demo steps 9 to 11: 9 and 10 PASS, 11 FAIL because nsit add saved "Use bun instead of npm" next to the pnpm rule (word overlap 0.25); about 45 lines]

**What I did:** Steps 9 and 10 now pass, and the false "save a fix" is gone. For step 11, I added a check in store.js: two rules of the form "use/prefer X instead of / not / over Y" in the same scope conflict when they avoid the same thing with a different pick, or one picks what the other avoids. `nsit add` refuses them like near-duplicates, and `nsit tidy` reports them. Added a test; 104 pass. Not committed. Noted that the Mac session wrote another work log file in the Mac copy.

**Files changed:** solution/lib/store.js, solution/test/clean.test.js

**Where it stands:** waiting for them to approve the commit, then a rerun of step 11 on the Mac.
