# Dart Blaster (prototype)

Top-down toy dart blaster. The single-player game is still `index.html`: open it, or play the copy on GitHub Pages.

https://jonas-bots.github.io/dart-blaster-proto/

Online play is an Arena match on a private server you run yourself. It is not on GitHub Pages. Two people join with a lobby code. They land on opposite teams, and bots fill the other eight slots.

## Single player

Open `index.html` in a browser, or use the Pages link. Nothing else has to be running. Arena, Extraction, Hide & Seek, Juggernaut, Capture the Flag, and Defend the Fort are unchanged.

## Online Arena (two browsers, one private server)

The server needs Node.js 18 or newer. From this folder:

```bash
cd server
npm install
npm start
```

That listens on `0.0.0.0:8787` and also serves the game page. On the machine running it, open:

http://127.0.0.1:8787/

A friend on the same network opens `http://<this-computer's-LAN-IP>:8787/`. The page's server box should already say `ws://` plus that same host. If you opened the GitHub Pages build instead, type the address yourself, for example `ws://192.168.1.20:8787`.

1. Both players pick a kit and, on the host's screen, a map.
2. One player types a name and presses **Host**. A four-letter code appears.
3. The other player types that code and presses **Join**.
4. The match starts. Host is on the left team, joiner on the right team, so you can tag each other. WASD, mouse, Shift, Q, and E work as in single player.

Other host and port:

```bash
node index.js --host 0.0.0.0 --port 8790
```

`HOST` and `PORT` environment variables do the same job.

Stop the server with Ctrl+C. Closing the page drops that player; their slot becomes a bot. This build has no public relay and no accounts.

Team picking, a ready check, and a host-start button are not in this version. Extraction and Capture the Flag are still single player only.
