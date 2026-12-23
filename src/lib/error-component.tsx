import type { ErrorComponentProps } from "@tanstack/react-router";

export function AppErrorComponent({ error }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : "Something went wrong";
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, color: "#fff", background: "#111" }}>
      <h1 style={{ fontSize: 20 }}>Dart Blaster hit an error</h1>
      <p>{message}</p>
    </main>
  );
}
