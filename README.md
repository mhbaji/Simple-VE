# Simple VE

Aplikasi desktop video editing untuk pemakaian sendiri di Windows (GPU NVIDIA).

## Cara pasang

### 1. Program pendukung

Installer tidak membawa program berikut. Pasang dulu, dan pastikan bisa dipanggil dari Command Prompt (ada di `PATH`).

| Program | Dipakai untuk | Cek |
|---|---|---|
| FFmpeg dan ffprobe | impor, preview, ekspor | `ffmpeg -version` |
| Python 3.13 | auto caption, suara, efek suara | `python --version` |
| Node.js | generator aset dan sambungan asisten AI | `node --version` |
| Driver NVIDIA terbaru | render NVENC dan model AI | `nvidia-smi` |

Paket Python:

```
pip install torch --index-url https://download.pytorch.org/whl/cu128
pip install faster-whisper==1.2.1 ctranslate2==4.8.5
```

WebView2 sudah ada di Windows 11.

### 2. Model AI

Model tidak ikut installer. Di menu **Atur**, arahkan **Model AI** ke folder yang berisi:

| Isi folder | Fitur |
|---|---|
| `models--mobiuslabsgmbh--faster-whisper-large-v3-turbo` | auto caption |
| `OmniVoice-GGUF` | voice over dengan suara sendiri (lisensi CC-BY-NC, tidak untuk pemakaian komersial) |
| `Stable-Audio-3-Small-SFX-GGUF` | efek suara |
| `tools\audiocpp` | mesin untuk suara dan efek suara |

Di PC pembuatnya folder itu adalah `C:\dev\Simple TS\models`. Editing, caption dari SRT, aset, dan ekspor tetap jalan tanpa model.

### 3. Pasang aplikasi

Jalankan `Simple VE_0.1.0_x64-setup.exe`, lalu buka **Simple VE** dari menu Start. Pemasangan hanya untuk akun Windows Anda, tanpa hak admin.

Installer tidak ditandatangani, jadi Windows SmartScreen bisa menampilkan peringatan: pilih **More info**, lalu **Run anyway**.

Project, library, dan hasil ekspor disimpan di `Documents\SimpleVE` (bisa diubah di menu Atur). Menghapus aplikasi tidak menghapus folder itu.

Sambungan asisten AI: lihat [docs/Sambungan_Asisten_AI.md](docs/Sambungan_Asisten_AI.md). Panduan khusus untuk Claude di sesi lain: [docs/Panduan_Claude.md](docs/Panduan_Claude.md). Setelah memasang aplikasi, salin ulang konfigurasinya dari menu Atur, karena lokasi `bridge.mjs` berubah.

## Waktu render

Diukur 1 Januari 2027 dengan aplikasi terpasang di PC pembuatnya (RTX 2050 4 GB), video sumber 1080p sepanjang 30 menit berupa pola uji, ekspor 1080p kualitas standar dengan 704 baris caption tertempel:

| Pekerjaan | Waktu |
|---|---|
| Auto caption | 1 menit 53 detik |
| Ekspor 16:9 | 5 menit 14 detik |
| Ekspor 9:16 | 5 menit 11 detik |

Hasilnya sekitar 1,7 GB per video. Rekaman kamera, banyak overlay, atau blur bisa membuatnya lebih lama.

## Membuat installer

Selain program di atas, butuh Rust (toolchain MSVC) dan Microsoft C++ Build Tools.

```
npm install
npx remotion browser ensure
npm run installer
```

Hasilnya di `src-tauri\target\release\bundle\nsis\`.

## Timeline

Baris hanya dua jenis: **gambar** dan **audio**, jumlahnya bebas (tombol **+ Gambar** dan **+ Audio**).

- Baris **Utama** selalu merapat. Baris lain bebas, dan klip bisa diseret antar baris sejenis.
- Baris gambar yang di atas menutupi yang di bawah. Caption selalu paling atas.
- Video masuk sebagai pasangan gambar dan suara yang dipotong, digeser, dan dihapus bersama. Tombol **Lepas pasangan** memisahkannya.
- Latar blur dan cross dissolve hanya ada di baris Utama.

Project dari versi lama dipindahkan otomatis saat dibuka. Sebelum ditimpa, file lamanya disimpan sebagai `project.v1.bak.json` di folder project.

## Auto caption

Tombol **Auto caption** di atas timeline bawaannya mati, dan diingat per project.

- Saat menyala, audio yang aktif dibuatkan caption. Audio yang ditambahkan kemudian menyusul sendiri.
- Caption mengikuti audionya di baris mana pun: ikut digeser, dipotong, dipercepat, dan terhapus.
- Memotong atau menggeser klip tidak membuat ulang, jadi ejaan yang sudah diperbaiki tetap.
- Saat dimatikan, caption yang ada tetap tampil.
- Untuk membuat ulang semuanya, pakai tombol di menu Caption.

## Pengembangan

```
npm run tauri dev
```

Tes:

```
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

Uji tampilan (menjalankan aplikasi, menjelajahi semua layar, memutar sampai habis, dan ekspor):

```
npm run uji:tampilan
```

Sekitar satu sampai dua menit (pertama kali lebih lama karena membangun aplikasi uji). Jendela aplikasi uji akan muncul dan bergerak sendiri; jangan disentuh. Pengaturan dan project Anda tidak dipakai. Jika gagal, disebutkan langkahnya dan disimpan gambar layarnya.

## Struktur

| Folder | Isi |
|---|---|
| `src/` | Tampilan React |
| `src-tauri/` | Rust |
| `services/` | Speech to text, OmniVoice, efek suara, jembatan MCP |
| `remotion/` | Template aset |
| `scripts/` | Penyiapan isi installer |
| `docs/` | PRD, rencana teknis, desain, panduan asisten AI |
