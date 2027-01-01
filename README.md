# Simple VE

Aplikasi desktop video editing untuk pemakaian sendiri di Windows (GPU NVIDIA).

## Kebutuhan

Node.js, Rust (toolchain MSVC), Microsoft C++ Build Tools, WebView2, dan FFmpeg.

## Menjalankan

```
npm install
npm run tauri dev
```

Menjalankan tes:

```
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

## Struktur

| Folder | Isi |
|---|---|
| `src/` | Tampilan React |
| `src-tauri/` | Rust |
| `services/` | Speech to text, OmniVoice, efek suara |
| `remotion/` | Template aset |
| `docs/` | PRD, rencana teknis, desain |
