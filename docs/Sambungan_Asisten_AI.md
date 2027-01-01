# Sambungan asisten AI (MCP)

Asisten AI bisa mengendalikan Simple VE: membaca project, memotong klip, membuat caption, voice over, efek suara, aset, dan ekspor. Perubahannya langsung terlihat di aplikasi dan bisa di-undo.

## Persiapan (sekali saja)

1. Node.js terpasang (`node --version` di Command Prompt).
2. Buka Simple VE, masuk ke menu **Atur** (atau **Pengaturan** di daftar project), centang **Izinkan koneksi dari PC ini**.
3. Di bagian yang sama, tekan **Salin ...** sesuai asisten Anda. Konfigurasi yang disalin sudah berisi lokasi `bridge.mjs` yang benar.

Simple VE harus **sedang terbuka** saat asisten dipakai. Contoh di bawah memakai folder project (`C:\\dev\\Simple VE`). Pada aplikasi yang dipasang lewat installer, lokasinya `%LOCALAPPDATA%\Simple VE\runtime\services\mcp\bridge.mjs`; tombol **Salin** sudah mengisinya dengan benar.

## Claude Desktop

Buka Settings, bagian Developer, tekan Edit Config (`%APPDATA%\Claude\claude_desktop_config.json`). Gabungkan:

```json
{
  "mcpServers": {
    "simple-ve": { "command": "node", "args": ["C:\\dev\\Simple VE\\services\\mcp\\bridge.mjs"] }
  }
}
```

Tutup Claude Desktop sampai benar-benar keluar, lalu buka lagi.

## Claude Code

```cmd
claude mcp add --scope user simple-ve -- node "C:\dev\Simple VE\services\mcp\bridge.mjs"
```

Periksa dengan `claude mcp list`.

## ChatGPT desktop / Codex

Tambahkan ke `%USERPROFILE%\.codex\config.toml`:

```toml
[mcp_servers.simple-ve]
command = "node"
args = ["C:\\dev\\Simple VE\\services\\mcp\\bridge.mjs"]
tool_timeout_sec = 600
```

`tool_timeout_sec` diperbesar karena membuat voice over atau efek suara bisa lama.

## Google Antigravity

Di panel agen, buka pengelola MCP server, pilih lihat konfigurasi mentah (`mcp_config.json`), lalu gabungkan isi yang sama dengan Claude Desktop.

## OpenCode

Tambahkan ke `opencode.json` (di folder project atau `%USERPROFILE%\.config\opencode\`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "simple-ve": {
      "type": "local",
      "command": ["node", "C:\\dev\\Simple VE\\services\\mcp\\bridge.mjs"],
      "enabled": true
    }
  }
}
```

Nama menu tiap asisten bisa berubah antarversi; kalau berbeda, cari bagian "MCP" di pengaturannya.

## Contoh perintah

- "Buka project terakhir di Simple VE, buatkan caption, lalu perbaiki ejaannya."
- "Potong video di detik 12 dan 20, lalu hapus bagian tengahnya."
- "Ekspor jadi video-baru, 1080p, sertakan SRT."

## Keamanan

- Aplikasi hanya menerima koneksi dari PC ini (127.0.0.1) dengan kunci acak yang berganti tiap sesi (`%APPDATA%\com.mhbaji.simpleve\mcp.json`).
- Menghapus isi library dan menimpa file selalu ditanyakan dulu di aplikasi.
- Asisten bisa mengimpor file media dari folder mana pun di PC ini yang Anda (atau asistennya) sebutkan.
- Teks yang dibaca asisten, seperti transkrip, nama file, dan lokasi project, terkirim ke penyedia asisten itu.
- Matikan centangnya jika tidak dipakai.

## Jika tidak tersambung

- "Simple VE belum bisa dihubungi": aplikasinya belum dibuka atau centangnya mati.
- Asisten tidak melihat alat Simple VE: periksa lokasi `bridge.mjs`, lalu mulai ulang asistennya.
