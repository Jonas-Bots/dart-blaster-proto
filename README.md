# Dart Blaster (prototype)

Top-down toy dart blaster. The single-player game is still `index.html`: open it, or play the copy on GitHub Pages.

https://jonas-bots.github.io/dart-blaster-proto/

Online play is an Arena match on a private server you run yourself. It is not on GitHub Pages. Players join a lobby with a code, pick a team, ready up, and the host starts. Bots fill every slot a human did not take.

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

1. Both players pick a kit. The host's map is the one the match uses.
2. One player types a name and presses **Host**. A four-letter code appears. The host starts on the left team.
3. The other player types that code and presses **Join**. They start on the right team.
4. Either player can switch with **Left team** or **Right team**. Switching clears that player's ready check. A side holds up to five humans.
5. Each player presses **Ready**. The list shows who is ready. Press it again to unready.
6. When everyone in the lobby is ready, the host presses **Start match**. Only the host can start. Bots fill the empty slots, and you play on the team you picked. WASD, mouse, Shift, Q, and E work as in single player.

A host who is alone can ready up and start with nine bots. Closing the page before the match hands the host role to the next player still in the lobby.

Other host and port:

```bash
node index.js --host 0.0.0.0 --port 8790
```

`HOST` and `PORT` environment variables do the same job.

Stop the server with Ctrl+C. Closing the page during a match turns that player into a bot. This build has no public relay and no accounts.

Extraction, Capture the Flag, and the other modes are still single player only.
