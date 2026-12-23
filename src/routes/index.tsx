import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { P2PRoom } from "@/lib/multiplayer";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const w = window as Window & { P2PRoom?: typeof P2PRoom };
    w.P2PRoom = P2PRoom;
    const el = frame.current;
    if (!el) return;
    // Set the class before the game document loads so Host can open a room.
    el.src = "/dart/index.html";
  }, []);

  return (
    <iframe
      ref={frame}
      title="Dart Blaster"
      allow="fullscreen"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        border: 0,
        background: "#0b0d0a",
      }}
    />
  );
}
