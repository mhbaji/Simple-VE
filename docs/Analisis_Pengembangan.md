# Analisis pengembangan lanjutan

Ditulis 2 Januari 2027, setelah tahap 0–11 dan cross dissolve. Permintaan pemilik ada di [Catatan_Perbaikan.md](Catatan_Perbaikan.md). Belum ada yang dikerjakan.

## Ringkasan

| Permintaan | Besar pekerjaan | Risiko |
|---|---|---|
| Preview besar di kanan | Kecil–sedang | Rendah |
| Preview dilepas jadi jendela sendiri | Sedang | Sedang, perlu dicoba dulu |
| Auto caption jadi tombol nyala/mati | Kecil | Sedang, soal perilaku |
| Dua jenis baris, bisa banyak, suara terpisah otomatis | Besar | Tinggi |

Usulan urutan: **pengaman → preview → timeline → auto caption**.

## Keadaan sekarang

Sudah jalan: potong dan susun, caption dan auto caption, voice over, aset, efek suara, cross dissolve, thumbnail, ekspor 30 menit (sekitar 5 menit di PC ini), sambungan asisten AI, dan installer.

Yang masih lemah:
- Tes otomatis hanya menguji hitungan, tidak menguji tampilan. Layar hitam di akhir video lolos karena itu.
- Belum diuji: memutar preview dan rekam mikrofon di aplikasi terpasang, dan sambungan dari aplikasi asisten sungguhan.
- Video tanpa informasi warna bisa tampil sedikit beda antara preview dan hasil ekspor.
- Cross dissolve hanya meleburkan gambar, belum suara.
- Installer yang ada masih memuat bug layar hitam. Dibangun ulang setelah semua fix.

## 1. Preview

**Sekarang:** preview berada di tengah, diapit panel kiri dan panel pengaturan, dengan timeline setinggi 318 px di bawahnya. Di jendela 1600 × 950, video 9:16 hanya sekitar 180 × 320 px.

**Usulan:** preview menempati kolom kanan setinggi jendela. Panel media dan pengaturan pindah ke kiri, timeline di bawahnya. Batas kolom bisa digeser, dan ukurannya diingat.

**Jendela terlepas:** jendela kedua tidak otomatis berbagi data dengan jendela utama. Posisi putar, isi timeline, dan suara harus disamakan. Ini dicoba kecil dulu sebelum dikerjakan penuh. Jika jendelanya ditutup, preview kembali ke tempat semula.

## 2. Timeline dua jenis baris

**Sekarang:** ada tujuh jenis baris yang tetap, satu untuk tiap jenis. Nama jenis itu dipakai di lebih dari 20 file, termasuk perintah timeline, preview, ekspor, dan alat asisten AI.

**Usulan:** baris hanya bertipe **gambar** atau **audio**, jumlahnya bebas. Jenis isi (video, teks, caption, blur) menempel di klip, bukan di baris. Gambar di baris atas menutupi yang di bawah; semua baris audio dicampur.

Yang ikut berubah:
- **Data project:** project lama dipindahkan otomatis ke susunan baru. File lama disimpan sebagai cadangan.
- **Suara video:** saat dimasukkan, video menjadi klip gambar dan klip suara yang berpasangan.
- **Ekspor dan preview:** sekarang hanya baris video utama yang mendukung latar blur dan cross dissolve. Itu harus berlaku di semua baris gambar, atau dibatasi ke baris paling bawah.
- **Musik mengecil otomatis:** tidak ada lagi baris musik, jadi diganti centang di klip atau di baris.
- **Asisten AI:** alat dan panduannya disesuaikan.

Dikerjakan bertahap: data dan pemindahan project, lalu ekspor, preview, dan terakhir tampilan timeline.

## 3. Auto caption sebagai tombol

Membuat caption perlu waktu (sekitar 2 menit untuk video 30 menit) dan memakai GPU. Kalau caption dibuat ulang setiap kali timeline berubah, ejaan yang sudah diperbaiki akan hilang.

**Usulan:**
- Bawaannya mati.
- Saat dinyalakan, caption dibuat dari semua audio yang aktif.
- Memotong atau menggeser klip tidak membuat ulang; caption ikut bergeser.
- Audio baru hanya menambah caption untuk bagian itu.
- Saat dimatikan, caption tetap ada dan tetap tampil. Hanya pembuatan otomatisnya yang berhenti.

Dikerjakan setelah timeline, karena arti "audio yang aktif" bergantung pada susunan baris.

## Usulan tahapan

| Tahap | Isi | Selesai jika |
|---|---|---|
| 12. Pengaman (selesai 2 Januari 2027) | Skrip uji tampilan otomatis: buka, putar sampai habis, semua menu, ekspor | Skrip gagal kalau layar error muncul, dan lolos di versi sekarang |
| 13. Preview (selesai 2 Januari 2027) | Kolom kanan, batas bisa digeser, jendela terlepas | Preview setinggi jendela, dan tetap sinkron saat dilepas |
| 14. Timeline (selesai 2 Januari 2027) | Dua jenis baris, banyak baris, suara terpisah otomatis | Project lama terbuka benar, dan hasil ekspornya sama seperti sebelumnya |
| 15. Auto caption (selesai 2 Januari 2027) | Tombol nyala/mati di halaman edit | Nyala membuat caption, dan perbaikan ejaan tidak hilang setelah mengedit |

## Keputusan

- **Susunan klip tetap merapat otomatis** hanya untuk baris gambar utama (paling bawah); baris overlay bebas, bisa ditaruh di waktu mana saja (diputuskan 2 Januari 2027). Ini membuat tahap 14 lebih ringan daripada timeline bebas.
- **Gambar dan suara satu video dipotong, digeser, dan dihapus bersama**, dengan pilihan untuk melepas pasangannya (diputuskan 2 Januari 2027).

Semua keputusan sudah ada. Perilaku auto caption disetujui pemilik pada 2 Januari 2027.
