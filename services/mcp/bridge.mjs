// Server MCP (stdio) Simple VE. Dijalankan oleh asisten AI; tiap pemanggilan alat
// diteruskan ke aplikasi yang sedang terbuka lewat koneksi lokal (127.0.0.1).
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";

const tools = JSON.parse(readFileSync(new URL("./tools.json", import.meta.url), "utf8"));
// Ditulis aplikasi saat koneksi diizinkan: port dan kunci sekali pakai per sesi.
const infoFile = process.env.SIMPLEVE_MCP_FILE ?? join(process.env.APPDATA ?? "", "com.mhbaji.simpleve", "mcp.json");
const CLOSED = "Simple VE belum bisa dihubungi. Buka aplikasinya, lalu di menu Atur centang \"Izinkan koneksi dari PC ini\".";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

function callApp(name, args) {
  return new Promise((resolve, reject) => {
    let info;
    try {
      info = JSON.parse(readFileSync(infoFile, "utf8"));
    } catch {
      return reject(new Error(CLOSED));
    }
    let answer = "";
    const socket = connect(info.port, "127.0.0.1", () => socket.write(`${JSON.stringify({ token: info.token, name, args })}\n`));
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => (answer += chunk));
    socket.on("error", () => reject(new Error(CLOSED)));
    socket.on("end", () => {
      try {
        const reply = JSON.parse(answer);
        if (reply.error) reject(new Error(reply.error));
        else resolve(reply.result);
      } catch {
        reject(new Error("Jawaban aplikasi tidak terbaca."));
      }
    });
  });
}

async function handle({ id, method, params }) {
  if (id === undefined) return; // notifikasi
  switch (method) {
    case "initialize":
      return send({ id, result: {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "simple-ve", version: "0.1.0" },
        instructions: "Editor video Simple VE. Mulai dengan get_status, lalu get_project. Waktu selalu dalam detik di timeline. Semua perubahan timeline bisa di-undo.",
      } });
    case "ping":
      return send({ id, result: {} });
    case "tools/list":
      return send({ id, result: { tools } });
    case "tools/call":
      try {
        const result = await callApp(params.name, params.arguments ?? {});
        return send({ id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
      } catch (error) {
        return send({ id, result: { content: [{ type: "text", text: error.message }], isError: true } });
      }
    default:
      return send({ id, error: { code: -32601, message: `Metode tidak dikenal: ${method}` } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: "JSON tidak sah" } });
  }
  void handle(message);
});
