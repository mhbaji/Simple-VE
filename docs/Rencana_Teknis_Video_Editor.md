# Rencana Teknis: Simple VE

**Tanggal:** 1 Januari 2027 · Pendamping PRD versi 1.1 · Dipakai sendiri · Coding di Claude Code · Terminal: Command Prompt
**Draf tampilan:** https://claude.ai/artifact/DFwcWVoejiSicyNj88PNF3

## 1. Teknologi

| Bagian | Teknologi | Catatan |
|---|---|---|
| Aplikasi desktop | Tauri 2 (Rust) | Windows, WebView2 |
| Tampilan | React + TypeScript + Vite | Mengikuti draf tampilan |
| State dan undo/redo | Zustand + pola command | Satu jalur perintah untuk tombol dan asisten AI |
| Timeline | Komponen React buatan sendiri | |
| Preview | Elemen video HTML + lapisan overlay | Proxy MP4 untuk codec yang tidak didukung |
| Edit dan render | FFmpeg, NVENC | CPU sebagai cadangan |
| Speech to text | Modul yang sudah ada | Dicek: engine, GPU, waktu per kata |
| Text to speech | OmniVoice (clone suara sendiri) | Dicek: modul dan lisensinya |
| Efek suara | Stable Audio 3 Small SFX | Cadangan: MOSS-SoundEffect |
| Aset animasi | Remotion | Butuh Node.js |
| Layanan AI | Python, proses terpisah | Dijalankan saat dipakai, lalu ditutup |
| Data | File JSON | Project, library, pengaturan |
| Asisten AI | Server MCP di Rust (`rmcp`) | Claude, ChatGPT desktop/Codex, Antigravity, OpenCode |

## 2. Struktur Folder

```
simple-ve/
  CLAUDE.md       aturan kerja untuk Claude Code
  src/            tampilan React
  src-tauri/      Rust: file, project, FFmpeg, proses AI, MCP
  services/
    stt/          speech to text
    tts/          OmniVoice
    sfx/          efek suara
  remotion/       template aset
  docs/           PRD dan rencana teknis
```

Rekaman suara, model AI, project, library, dan file media yang besar **tidak masuk repo** karena tercantum di `.gitignore`. Isi awalnya (dibuat di tahap 0):

```gitignore
# dependensi dan hasil build
node_modules/
dist/
src-tauri/target/
.venv/
__pycache__/
.env

# data pengguna
models/
voices/
recordings/
library/
projects/
output/

# model AI
*.pt
*.pth
*.ckpt
*.safetensors
*.onnx
*.gguf
*.bin

# video dan audio
*.mp4
*.mov
*.webm
*.mkv
*.wav
*.mp3
*.flac
*.m4a
```

## 3. Aturan Tiap Tahap

1. Kerjakan tugas tahap itu.
2. Coba sampai kriteria "Selesai jika" terpenuhi.
3. Berikan satu baris perintah `git add ... && git commit -m "..."`. Anda yang menjalankannya.
4. Jalankan `git status` untuk memastikan tidak ada file yang tertinggal atau ikut tanpa sengaja.

Daftar `git add` di bawah adalah rencana. Saat tahapnya selesai, daftarnya disesuaikan dengan file yang benar-benar berubah.

## 4. Tahapan Pengembangan

### Tahap 0: Setup folder dan proyek

- Cek Node.js, Rust, Microsoft C++ Build Tools, WebView2, FFmpeg, Git, Python, dan driver NVIDIA.
- Buat proyek Tauri (React + TypeScript) dan struktur folder.
- Buat `.gitignore` seperti di bagian 2, sebelum `git add` pertama.
- Salin PRD dan rencana ini ke `docs/`.
- Anda hubungkan folder ke GitHub.

**Selesai jika:** jendela aplikasi kosong terbuka di PC.

```bash
git add .gitignore CLAUDE.md README.md docs index.html package.json package-lock.json vite.config.ts tsconfig.json tsconfig.node.json public src src-tauri && git commit -m "chore: setup awal proyek Tauri dan struktur folder"
```

### Tahap 1: Fondasi editor

- Daftar project, autosave, pemulihan.
- Pengaturan folder.
- Impor media, proxy, preview, grid dan area aman.
- Timeline berlapis.
- Semua aksi edit dibuat sebagai command.

**Selesai jika:** video bisa diimpor, diputar, dan project bisa dibuka lagi.

```bash
git add src src-tauri package.json package-lock.json && git commit -m "feat: tambah project, impor media, preview, dan timeline"
```

### Tahap 2: Editing dasar dan ekspor

- Potong, sambung, salin, duplikat, snapping, freeze frame, flip.
- Crop dan posisi, kecepatan, volume per klip, pisah/bisukan audio, fade.
- Undo/redo, shortcut, hubungkan ulang file.
- Ekspor NVENC dengan pilihan kualitas, perkiraan ukuran, dan layar progres.

**Selesai jika:** video dipotong, disambung, dan diekspor dengan audio sinkron.

```bash
git add src src-tauri package.json package-lock.json && git commit -m "feat: tambah editing dasar dan ekspor video dengan NVENC"
```

### Tahap 3: Lapisan media

- Gambar dan B-roll.
- Teks bebas.
- Musik latar dengan volume otomatis mengecil.

**Selesai jika:** overlay, teks, dan musik ikut di hasil ekspor.

```bash
git add src src-tauri package.json package-lock.json && git commit -m "feat: tambah overlay, teks bebas, dan musik latar"
```

### Tahap 4: Caption SRT

- Impor dan ekspor SRT.
- Editor dan gaya caption.
- Burn-in saat render.

**Selesai jika:** posisi caption di hasil ekspor sama dengan di preview.

```bash
git add src src-tauri && git commit -m "feat: tambah editor caption dan impor ekspor SRT"
```

### Tahap 5: Auto caption

- Salin modul speech to text ke `services/stt`.
- Sambungkan ke aplikasi.
- Sorot kata per kata.

**Selesai jika:** satu klik menghasilkan caption bahasa Indonesia.

```bash
git add services/stt src src-tauri && git commit -m "feat: tambah auto caption dan sorot per kata"
```

### Tahap 6: Voice over dan audio

- Sambungkan OmniVoice di `services/tts` dan profil suara.
- Rekam mikrofon langsung di timeline.
- Bersihkan noise dan ratakan volume.

**Selesai jika:** naskah menjadi voice over dengan suara Anda, dan rekaman tampil beserta durasinya.

```bash
git add services/tts src src-tauri && git commit -m "feat: tambah voice over, rekam suara, dan pembersih audio"
```

### Tahap 7: Aset visual

- Template Remotion: judul, lower third, call to action, latar.
- Library aset global.

**Selesai jika:** aset yang dibuat di satu project bisa dipakai di project lain.

```bash
git add remotion src src-tauri package.json package-lock.json && git commit -m "feat: tambah generator aset Remotion dan library global"
```

### Tahap 8: Aset audio

- Generator efek suara di `services/sfx`.
- Masukkan hasilnya ke library.

**Selesai jika:** efek suara bisa dibuat, disimpan, dan dipakai ulang.

```bash
git add services/sfx src src-tauri && git commit -m "feat: tambah generator efek suara"
```

### Tahap 9: Pelengkap

- Thumbnail dari frame video.
- Menu Advance: kecerahan, kontras, saturasi, blur area.

**Selesai jika:** thumbnail tersimpan dan efek Advance ikut di hasil ekspor.

```bash
git add src src-tauri && git commit -m "feat: tambah thumbnail dan menu advance"
```

### Tahap 10: Koneksi asisten AI

- Server MCP yang memakai command dari tahap 1.
- Konfirmasi untuk hapus dan timpa file.
- Panduan sambungan tiap asisten di `docs/`.

**Selesai jika:** satu alur potong dan caption bisa dijalankan dari asisten AI.

```bash
git add src src-tauri docs && git commit -m "feat: tambah server MCP untuk asisten AI"
```

### Tahap 11: Installer dan uji akhir

- Buat installer `.exe`.
- Uji video 30 menit, 9:16 dan 16:9, dan ukur waktu render.
- Tulis cara pasang di README.

**Selesai jika:** aplikasi terpasang dan berjalan dari installer.

```bash
git add src-tauri README.md docs && git commit -m "build: siapkan installer Windows dan dokumentasi"
```

## 5. Dicek Sebelum Mulai

- Lokasi folder speech to text dan OmniVoice.
- Tipe GPU NVIDIA dan VRAM.
- Akun dan nama repo GitHub. Disarankan repo **private**.
