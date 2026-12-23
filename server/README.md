# Private server

From this folder:

```bash
npm install
npm start
```

Open http://127.0.0.1:8787/ . In the lobby, **Host with a simulated player** adds a second connection that moves, aims, and fires. The connection row is **Off** unless you pick Perfect, Typical home, Far away, Poor, or Custom. A match shows ping, jitter, updates per second, frames per second, and how smooth the other player looks.

This check starts its own server and plays every mode under each preset. It does not turn on `DART_TEST`.

```bash
npm run check
```

Other host and port: `node index.js --host 0.0.0.0 --port 8790`.
