# Panduan untuk Claude: memakai Simple VE

Dokumen ini untuk sesi Claude mana pun yang diminta mengedit video lewat Simple VE. Untuk asisten lain (ChatGPT/Codex, Antigravity, OpenCode) dan soal keamanan, lihat [Sambungan_Asisten_AI.md](Sambungan_Asisten_AI.md).

Sambungannya lewat MCP: Claude menjalankan `services/mcp/bridge.mjs`, yang meneruskan perintah ke aplikasi Simple VE yang sedang terbuka di PC yang sama.

## 1. Sambungkan (sekali saja)

### Di aplikasi Simple VE (dilakukan pemilik)

1. Jalankan aplikasinya. Selama masih dikembangkan, dari folder `C:\dev\Simple VE`:

   ```powershell
   npm run tauri dev
   ```

2. Buka menu **Atur** (atau **Pengaturan** di daftar project).
3. Centang **Izinkan koneksi dari PC ini**.

### Claude Code (terminal atau tab Code di aplikasi desktop Claude)

```powershell
claude mcp add --scope user simple-ve -- node "C:\dev\Simple VE\services\mcp\bridge.mjs"
```

Periksa:

```powershell
claude mcp list
```

`--scope user` membuatnya tersedia di semua folder. Sesi yang sudah terbuka belum melihatnya: **mulai sesi baru**.

### Claude Desktop (mode chat)

Settings → Developer → Edit Config, lalu gabungkan:

```json
{
  "mcpServers": {
    "simple-ve": { "command": "node", "args": ["C:\\dev\\Simple VE\\services\\mcp\\bridge.mjs"] }
  }
}
```

Keluar sepenuhnya dari Claude Desktop (termasuk dari system tray), lalu buka lagi.

Pada aplikasi hasil installer, `bridge.mjs` ada di `%LOCALAPPDATA%\Simple VE\runtime\services\mcp\bridge.mjs`. Tombol **Salin** di menu Atur selalu memberi lokasi yang benar.

## 2. Aturan untuk Claude

- Mulai dengan `get_status`, lalu `get_project`. Jangan menebak id klip atau media.
- Simple VE harus sedang terbuka. Kalau alatnya tidak ada atau muncul "Simple VE belum bisa dihubungi", minta pemilik membuka aplikasi dan mencentang izinnya; jangan mengakali lewat file project.
- Semua waktu dalam **detik di timeline**. Setelah `split`, `trim`, `delete_clips`, `move_clip`, atau mengubah kecepatan, baca ulang `get_project` karena waktu dan id berubah.
- Satu panggilan alat adalah satu langkah `undo`.
- `auto_caption`, menghapus isi library, dan menimpa file bisa memunculkan konfirmasi di aplikasi. Beri tahu pemilik untuk menjawabnya.
- Jangan mengimpor rekaman suara atau file pribadi yang tidak diminta. Teks yang dibaca (transkrip, nama file) terkirim ke penyedia asisten.
- Setelah `export_video`, pantau `get_status` sampai selesai sebelum melapor.

## 3. Susunan timeline

- Baris hanya dua jenis: **gambar** dan **audio**. Baris **utama** (gambar paling bawah) selalu merapat; baris lain bebas.
- Baris gambar atas menutupi yang di bawah. Caption selalu paling atas.
- Gambar dan suara satu video punya `pair` yang sama: dipotong, digeser, dan dihapus bersama.
- Caption mengikuti audionya.

## 4. Alat

| Alat | Kegunaan | Isian (`?` = boleh kosong) |
|---|---|---|
| `get_status` | Project terbuka, daftar project, keadaan ekspor | |
| `open_project` | Buka project | `dir` |
| `create_project` | Buat project lalu buka | `name`, `ratio?` (9:16 atau 16:9) |
| `get_project` | Media, baris, klip, naskah voice over | |
| `get_transcript` | Baris caption dan waktunya | |
| `import_media` | Impor video, gambar, audio | `paths` |
| `add_clip` | Video ke ujung baris utama | `mediaId` |
| `add_layer` | Gambar/video ke baris atas, atau audio ke baris audio | `mediaId`, `time`, `track?` (music atau sfx) |
| `split` | Potong baris utama | `time` |
| `trim` | Geser awal atau akhir klip | `clipId`, `edge` (start/end), `time` |
| `delete_clips` | Hapus klip atau caption | `clipIds` |
| `move_clip` | Urutan klip baris utama (0 = awal) | `clipId`, `toIndex` |
| `set_clip` | Pengaturan klip | `clipId`, `volume?`, `muted?`, `speed?`, `fadeIn?`, `fadeOut?`, `dissolve?` |
| `auto_caption` | Caption dari suara (speech to text lokal) | |
| `add_captions` | Tambah caption sendiri | `items` |
| `edit_captions` | Perbaiki teks atau waktu caption | `edits` |
| `add_text` | Teks bebas di atas video | `text`, `time`, `duration?`, `y?` |
| `voice_over` | Voice over dengan profil suara pemilik | `texts`, `time`, `captions?` |
| `sound_effect` | Buat efek suara dan pasang | `prompt`, `seconds?`, `time` |
| `list_library` | Aset dan audio di library | |
| `use_library` | Pasang aset atau audio library | `kind` (aset/audio), `id`, `time` |
| `create_asset` | Render aset (judul, lower-third, cta, latar) | `template`, `text?`, `subtext?`, `color?`, `duration?`, `time` |
| `delete_library_item` | Hapus dari library | `kind`, `id` |
| `export_video` | Ekspor MP4 ke folder hasil | `fileName`, `resolution?` (720/1080), `quality?` (hemat/standar/tinggi), `srt?` |
| `undo`, `redo` | Batalkan atau ulangi | |

## 5. Yang belum bisa lewat asisten

Lakukan di aplikasinya:

- Menyeret klip antar baris, atau menggeser klip yang bukan di baris utama (bisa diakali dengan hapus lalu `add_layer` di waktu baru).
- Membuat atau menghapus baris, mengunci, menyembunyikan, melepas pasangan gambar dan suara.
- Merekam mikrofon, membuat profil suara, tombol auto caption, thumbnail.

## 6. Contoh perintah ke Claude

- "Buka project terakhir di Simple VE, buatkan caption, lalu perbaiki ejaannya."
- "Potong video di detik 12 dan 20, lalu hapus bagian tengahnya."
- "Buat project baru 9:16 dari file di `D:\Video\mentah.mp4`, tambahkan judul, lalu ekspor 1080p dengan SRT."
