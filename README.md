# Dart Blaster (prototype)

Top-down toy dart blaster. The single-player game is still `index.html`: open it, or play the copy on GitHub Pages.

https://jonas-bots.github.io/dart-blaster-proto/

Multiplayer is one Render link. That service serves this page and runs the lobby server in the same process, so everyone who opens the link joins the same lobbies. The page connects to that server on its own. GitHub Pages stays the single-player site. Players join a lobby with a code, pick a team, ready up, and the host starts Arena, Extraction, Capture the Flag, Hide & Seek, Juggernaut, or Defend the Fort. Bots fill every slot a human did not take.

## Single player

Open `index.html` in a browser, or use the Pages link. Nothing else has to be running. Arena, Extraction, Hide & Seek, Juggernaut, Capture the Flag, and Defend the Fort are unchanged.

## Online (one Render link)

Open the Render service URL and share that same link. Host and Join use this page's own host. There is no address to type. On GitHub Pages the single-player game is unchanged, and the online box there still points at a server you name.

The blueprint is `render.yaml`: one web service, plan `free`, Node 22. Render sets `PORT`. The process binds `0.0.0.0` and serves the page and the WebSocket on that port.

1. Both players pick a kit. The host's map is the one the match uses.
2. One player types a name and presses **Host**. A four-letter code appears. The host starts on the left team.
3. The other player types that code and presses **Join**. They start on the right team.
4. Either player can switch with **Left team** or **Right team**. Switching clears that player's ready check. Arena and Capture the Flag hold five humans a side. Extraction holds three a side. Hide & Seek holds one Seeker on the left and up to ten Hiders on the right. Juggernaut holds up to ten Hunters on the left and one Juggernaut on the right. Defend the Fort holds up to three defenders on the left. The right side is the attacking waves, which are toy bots, so a player cannot stand there.
5. Each player presses **Ready**. The list shows who is ready. Press it again to unready.
6. The host picks **Arena**, **Extraction**, **CTF**, **Hide & Seek**, **Juggernaut**, or **Defend the Fort**, then presses **Start** once everyone is ready. Only the host can start. WASD, mouse, Shift, Q, and E work as in single player. In Extraction and Capture the Flag, C or Ctrl walks.

Arena is 5v5. Left and right take up to five humans each.

Extraction is the same rules as the single-player mode: 3 attackers and 4 defenders, one life, 90-second rounds, first to 4. The left team attacks first (up to 3 players). The right team defends (up to 3 players, and a bot fills the fourth defender). Take the artifact from A into B or C. Entering a site with it locks that site; attackers inside cannot leave, and the team has to hold it for 10 seconds. After round 3 the sides swap. You only see enemies inside your team's vision. Smoke still hides anyone farther than two tiles.

Capture the Flag is 5v5, one life, 90-second rounds, first to 4. Left and right take up to five humans each. Steal the enemy flag, bring it into your camp, and hold it there for 10 seconds. Camps swap after round 3. A flag or a carrier you cannot see is not drawn, and the game does not point at them.

Hide & Seek uses the same rules as the single-player mode. In the lobby, the host presses **Hide & Seek**, then **Start Hide & Seek** once everyone is ready. The left team is the Seeker: one player, 10 lives, 10 darts that return one per second, and a longer view. The right team is the Hiders: up to 10 players, one life, and one dart. Bots fill every slot a friend did not take. The kit you picked is not used in this mode. Hiders have 15 seconds to move while the Seeker is frozen and cannot see. Then the Seeker hunts. Hiders win if any are still standing when the 4 minutes run out, or if the Seeker runs out of lives. The Seeker wins by finding every hider. You see enemies only inside your own vision: your cone, walls, lights, and smoke. Teammates can see each other. Smoke still hides anyone farther than two tiles. A player you cannot see is not sent to you.

Juggernaut uses the same rules as the single-player mode. In the lobby, the host presses **Juggernaut**, then **Start Juggernaut** once everyone is ready. The left team hunts: up to 10 players. The right team starts as the Juggernaut: one player, 10 HP, a doubled magazine, double darts, double fire rate, and ammo that refills at 3 a second. A point is scored for each tag the Juggernaut lands. Tag the Juggernaut and you become it. First to 15 points wins, or the high score when 4 minutes run out. A tie for the high score is a draw. Bots fill every slot a friend did not take, including the Juggernaut when nobody stands on the right. The kit you picked is the one you bring in. You see enemies only inside your team's vision: cones, walls, lights, and smoke. Teammates can see each other, and a hunter sees the Juggernaut when any living hunter can. Smoke still hides anyone farther than two tiles. A player you cannot see is not sent to you, and the game does not point at them.

Defend the Fort uses the same rules as the single-player mode. In the lobby, the host presses **Defend the Fort**, then **Start Defend the Fort** once everyone is ready. The left team defends: up to 3 players. The right side is the attacking waves, and those are toy bots, so players cannot join that side. Bots fill every defender slot a friend did not take. The match always uses the fort map. Stand in the point to heal, 1 HP every 2 seconds. The fort falls at 20 damage, and that ends the match. Defenders respawn. The wait is 3 seconds the first time and 1 second longer after each later death. While you wait you can switch kit. The next wave starts once 90% of the current wave is gone. The kit you picked is the one you bring in. You see enemies only inside your team's vision: cones, the point's own view, walls, lights, and smoke. Teammates can see each other. Smoke still hides anyone farther than two tiles. An enemy you cannot see is not sent to you, and the game does not point at them.

A host who is alone can ready up and start with bots. Closing the page before the match hands the host role to the next player still in the lobby.

From the lobby, the host can press **Add simulated player** (or **Host with a simulated player** before the room opens). That player is a second connection to this server. It joins, readies, and then moves, aims, and fires, so you can watch another player being synced. It is not a server-side bot. It stays off unless you press that button. The connection row stays on **Off** unless you change it. **Perfect**, **Typical home**, **Far away**, and **Poor** delay and drop the real traffic. **Custom** takes a delay, a jitter, and a loss percent. During a match the screen shows ping, jitter, updates per second, frames per second, and whether the other player looks smooth, a little jumpy, stuttering, or snapping, and only while a preset is selected. That line sits under the objective banner.

A free Render web service is enough. WebSockets stay up, and an incoming WebSocket message keeps the free instance awake. It sleeps after 15 minutes with no page loads and no WebSocket messages, then the next visit wakes it in about a minute. Render shows a loading page while it wakes. The Hobby workspace includes 750 free instance hours and 5 GB of outbound bandwidth a month, at $0. This blueprint does not create a paid service. Snapshots are the outbound traffic, so a few hours of play in a month fit in that 5 GB; past it, Render suspends free services until the next month unless the workspace has a card, in which case extra bandwidth is $0.15 per GB.

### Connect Render once

1. Sign in at https://dashboard.render.com. GitHub login is enough. Stay on the Hobby workspace, which is $0.
2. Choose **New**, then **Blueprint**.
3. Select the repo `Jonas-Bots/dart-blaster-proto`.
4. Use the branch for this pull request. Do not use `main`. `main` is the GitHub Pages single-player site and does not run this server.
5. Confirm the service name `dart-blaster` and plan **Free**, then apply the blueprint.
6. When the deploy is live, open the `onrender.com` URL from the dashboard. That URL is the link the team shares.

No API key belongs in the repo. `DART_TEST` stays unset, so it stays off.

## Local check

The connection check and a local server are for trying a change on one computer. The team plays on the Render link above.

The server needs Node.js 18 or newer. From this folder:

```bash
cd server
npm install
npm start
```

That listens on `0.0.0.0:8787` and also serves the game page. Open http://127.0.0.1:8787/ . Host and Join use that same page.

Other host and port:

```bash
node index.js --host 0.0.0.0 --port 8790
```

`HOST` and `PORT` environment variables do the same job. Stop the server with Ctrl+C. Closing the page during a match turns that player into a bot. This build has no accounts.

## Connection check

One computer can play against the simulated player, or run every mode under each connection preset. The check starts its own server. `DART_TEST` stays off.

```bash
cd server
npm install
npm run check
```

To play instead of running the check, use `npm start` in `server` and open http://127.0.0.1:8787/ . Host with a simulated player, pick a connection preset if you want one, ready up, and start. See `server/README.md`.

Arena, Extraction, Capture the Flag, Hide & Seek, Juggernaut, and Defend the Fort can all be played on this server.
