# Autonomous website

A website that is its own AI. While at least one visible tab has it open, it wakes every few seconds, looks at itself, and rewrites its own HTML, CSS and JavaScript. Everything it becomes is saved, and every past version can be reopened from the Past button.

## How it works
- `src/index.js`: one Durable Object is the being. It holds the body, memory, history and budget, and thinks on an alarm.
- `src/prompt.js`: its personality and the random impulse it gets each waking. Edit this to change who it is.
- `src/world.html`: the sealed frame its code runs in. No network, no access to the outer page.
- `src/shell.html`: the bar at the bottom where people talk to it and browse its past.
- `src/guard.js`: checks its JavaScript and stops runaway loops. Changes that freeze the page are undone.

## Settings (`wrangler.jsonc`)
- `DAILY_BUDGET_USD`: most it can spend on thinking per UTC day. `0` pauses it.
- `MODEL`, `PRICE_IN`, `PRICE_OUT`: which Workers AI model it thinks with, and its price per million tokens.
- `WORLD`: change the name to start a brand new life. Old ones stay saved.

## Development
`npm test`. For a free local run with a scripted brain, point `main` at `test/fake-brain.js` and remove the `ai` binding. Pushing to `main` deploys.
