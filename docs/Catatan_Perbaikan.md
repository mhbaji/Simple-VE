# Catatan perbaikan

Dicatat dulu, dikerjakan nanti.

## Belum dikerjakan

Urutan pengerjaan yang diusulkan ada di [Analisis_Pengembangan.md](Analisis_Pengembangan.md).

### 4. Profil suara dibuat tanpa membuka project (dicatat 2 Januari 2027)

Permintaan pemilik: pembuatan profil suara bisa dilakukan tanpa masuk ke project dulu, dengan tampilan sendiri.

Bahan untuk saat dikerjakan:
- Sekarang hanya bisa dari menu **Suara** di dalam project.
- Profil sudah disimpan di library (`library\suara`), bukan di project, jadi dipakai bersama oleh semua project.

### 2. Preview besar dan bisa dilepas (dicatat 2 Januari 2027)

**Selesai dikerjakan (tahap 13).** Permintaan pemilik: preview sekarang terlalu kecil. Taruh di sebelah kanan, setinggi mungkin, mendekati lebar desktop, dan bisa dilepas menjadi jendela sendiri sesuai keinginan.

### 3. Tombol auto caption di halaman edit (dicatat 2 Januari 2027)

**Selesai dikerjakan (tahap 15).** Permintaan pemilik: auto caption muncul di halaman edit utama berbentuk shortcut. Bawaannya mati; kalau ada audio yang diaktifkan, berubah jadi menyala.

Diputuskan pemilik: tombol nyala/mati di halaman edit. Saat dinyalakan, caption dibuat dari audio yang aktif. Mengedit klip tidak membuatnya ulang. Saat dimatikan, caption **tetap ada dan tetap tampil**.

### 1. Gambar dan suara terpisah otomatis di timeline (dicatat 2 Januari 2027)

**Selesai dikerjakan (tahap 14).** Permintaan pemilik: saat video dimasukkan, gambar dan suaranya otomatis terpisah menjadi dua baris (baris gambar dan baris audio). Tampilan Kdenlive lebih cocok.

Tambahan: baris gambar dan baris audio bisa lebih dari satu dan saling tumpuk, seperti di Kdenlive.

Tambahan: hanya ada **dua jenis baris**, yaitu gambar dan audio, supaya lebih umum. Baris tidak lagi dibedakan menurut isinya.

Bahan untuk saat dikerjakan:
- Diputuskan pemilik: hanya baris gambar utama yang **merapat** otomatis; baris overlay bebas.
- Diputuskan pemilik: gambar dan suara satu video **dipotong, digeser, dan dihapus bersama**, dengan pilihan melepas pasangannya.
- Pemahaman sementara: baris **gambar** menampung video, foto, B-roll, teks, aset, dan kotak blur; baris **audio** menampung suara video, voice over, musik, dan efek suara. Yang di baris atas menutupi yang di bawah.
- Diputuskan pemilik: caption ikut baris gambar biasa, tanpa baris khusus. Klipnya tetap ditandai sebagai caption, supaya gaya caption bersama dan ekspor SRT tetap jalan.
- Perlu dipastikan: fitur yang bergantung pada jenis baris, yaitu musik mengecil otomatis saat ada suara, perlu penanda pengganti.
- Sekarang jenis barisnya tetap, satu untuk tiap jenis. Banyak baris mengubah susunan dasar timeline, preview, dan ekspor, dan project lama harus tetap bisa dibuka.
- Sekarang suara menempel di klip video. Pemisahan hanya manual (pisah audio), ke baris **Audio klip**.
- Perlu dipastikan dengan pemilik, mengikuti Kdenlive atau tidak:
  - gelombang suara terlihat di baris audio, cuplikan gambar di baris video;
  - urutan dan tinggi baris.
