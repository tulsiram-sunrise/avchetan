# Performance baseline

Dev-only scripts for measuring the apps with years of made-up history ([finding and using data §7](../../../docs/product/finding-and-using-data.md#7-performance-baseline)). Results go in the [roadmap](../../../docs/roadmap.md#phase-8--finding-and-using-data-v040). Windows only. Never run them against real data.

1. Quit any installed Avchetan (it holds the shortcut and port 8787), and rename `%APPDATA%\app.avchetan.demo` to keep the demo copy you have.
2. `pnpm --filter @avchetan/desktop demo:seed` fills a new demo database with 50,000 made-up entries over three years (`--entries`, `--years`, `--db`). It refuses a database outside an `app.avchetan.demo` folder or one that already has entries. Takes about 3 minutes.
3. `pnpm --filter @avchetan/desktop demo:bench` times the queries behind each page on Node's SQLite, on a copy of the database (pending migrations, such as the search index, are applied to the copy only, and their build time and size are reported). Run it before the demo has started twice: from v0.6.0 the app encrypts its database at the first start at which it holds a recovery key, and Node's SQLite can't read that (the scripts say so). For an encrypted demo, decrypt one of its backups with `age` and pass the plain copy with `--db`; `bench:sync` (apps/server) takes `--db` the same way.
4. Start the demo with the debug port (see [screenshots](../screenshots/README.md#the-demo-copy)), then:
   - `powershell -ExecutionPolicy Bypass -File tooling/perf/measure-hotkey.ps1` times the shortcut to the capture box (main window closed);
   - `node tooling/perf/measure-desktop.ts` times the main window's start and each page's first visit.
5. For sync, turn on **Home Hub on this PC** in the demo: everything seeded is queued, so the whole history uploads; watch `sync_outbox` empty and the hub's memory.
6. The hub's own work, in one Node process (apps/server, from v0.7.0; results in the [roadmap](../../../docs/roadmap.md#v070--faster-and-clearer-answers)):
   - `pnpm --filter @avchetan/server bench:server-device` fills a PGlite hub from a copy of the demo, then starts the server's own device (`--starts`, default 2) and reports how long each start takes to catch up and the memory it holds. `--hub <folder>` keeps the filled hub, so a later run compares the same hub without filling it again.
   - `pnpm --filter @avchetan/server bench:ask` asks seven made-up questions with Ollama on this PC (`--model`, default `granite4.2:8b`; `--only <n>` for one) and prints each pass of the model: its duration, tokens and the tools it asked for. It prints no answers unless `--show`. It searches by words only, since the demo has no embeddings. On a processor alone a run takes a long while; close other heavy programs first, as they change the numbers.

Afterwards, quit the demo and put your old `app.avchetan.demo` folder back.
