# Private server

The team plays on the one Render link. See the root README. This folder is the local check.

From this folder:

```bash
npm install
npm start
```

Open http://127.0.0.1:8787/ . Host and Join use that page. In the lobby, **Host with a simulated player** adds a second connection that moves, aims, and fires. The simulated player stays off unless you press that. The connection row is **Off** unless you pick Perfect, Typical home, Far away, Poor, or Custom. A match shows ping, jitter, updates per second, frames per second, and how smooth the other player looks only while one of those presets is selected. That line sits under the objective banner.

This check starts its own server and plays every mode under each preset. It does not turn on `DART_TEST`.

```bash
npm run check
```

Other host and port: `node index.js --host 0.0.0.0 --port 8790`.
