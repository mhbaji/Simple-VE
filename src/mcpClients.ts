// Konfigurasi sambungan tiap asisten; panduannya di docs/Sambungan_Asisten_AI.md.
const json = (value: unknown) => JSON.stringify(value, null, 2);
const standard = (bridge: string) => json({ mcpServers: { "simple-ve": { command: "node", args: [bridge] } } });

export const CLIENTS: { label: string; config: (bridge: string) => string }[] = [
  { label: "Claude Desktop", config: standard },
  { label: "Claude Code", config: (bridge) => `claude mcp add --scope user simple-ve -- node "${bridge}"` },
  {
    label: "Codex",
    config: (bridge) => `[mcp_servers.simple-ve]\ncommand = "node"\nargs = [${JSON.stringify(bridge)}]\ntool_timeout_sec = 600`,
  },
  { label: "Antigravity", config: standard },
  {
    label: "OpenCode",
    config: (bridge) => json({
      $schema: "https://opencode.ai/config.json",
      mcp: { "simple-ve": { type: "local", command: ["node", bridge], enabled: true } },
    }),
  },
];
