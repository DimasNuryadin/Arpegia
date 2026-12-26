# Arpegia · Hasil audit ulang dan panduan perbaikan

26 Desember 2026 · [Commit 9b30e51](https://github.com/DimasNuryadin/Arpegia/commit/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83) · [Laporan awal Antigravity](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/AUDIT_FIX_REPORT.md)

**Rekomendasi** — Tuntaskan instalasi Lite, keutuhan edit, dan ekspor audio hening sebelum melanjutkan desain antarmuka. Perbaikan diagram dan transpose sudah lolos pengujian ulang.

## Hasil yang terverifikasi

| Pemeriksaan | Hasil di salinan lokal |
| --- | --- |
| Web | 33/33 lulus, TypeScript lulus, ESLint 0 error dan 9 peringatan |
| Build produksi Next.js | 15/15 halaman statis berhasil dibuat |
| API | 75/75 lulus dengan dependensi tambahan untuk transliterasi dan pengujian |
| Audio engine | 64/70 lulus. Enam gagal saat pipeline menggunakan mode cepat bawaan |
| Kasus dari audit pertama | 168 diagram lolos aturan interval yang diuji. Teks bahasa Indonesia tetap utuh. Tab utama mempertahankan 40 dari 40 segmen G dan D, serta tidak mengisi nada pada N |
| Simpan dan ekspor saat online | Edit variasi dari fret 3 ke 5 tidak mengubah tab utama. Isi ASCII, PDF, MusicXML dan MIDI sesuai dengan perubahan |
| Pengujian baru dalam paket ini | 2 dari 12 lulus. Sepuluh pemeriksaan gagal pada kasus tepi yang dijelaskan di bawah |

Pemeriksaan dilakukan di Linux dengan Python 3.12 dan Node 24. Tes React memakai JSDOM dan respons HTTP terkontrol. Tes API mengakses aplikasi FastAPI secara lokal melalui ASGI. Build memakai kode aplikasi dan lockfile dari commit tersebut. Pengujian ini tidak mencakup pemeriksaan visual situs live, seluruh aset publik, model Demucs penuh, mikrofon fisik, atau akurasi pada rekaman gitar sungguhan.

## P0 · Perbaikan sebelum rilis

### 1. Versi Lite gagal saat startup

Lingkungan Python baru yang hanya dipasangi [requirements-lite.txt](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/requirements-lite.txt) gagal mengimpor aplikasi karena [chords_lyrics_service.py](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/chords_lyrics_service.py#L25) mengimpor `pykakasi`. Paket sudah tercantum pada profil Full. Setelah menambahkan `pykakasi>=2.3.0` pada lingkungan uji, pemeriksaan kesehatan, status Lite, lima preset tuner, dan analisis cepat WAV berhasil.

**Kriteria selesai** — Tambahkan dependensi tersebut ke Lite atau muat secara opsional saat transliterasi diperlukan. Validasi pada lingkungan baru sebelum paket pengujian atau profil Full dipasang. Uji juga status fitur dan penolakan pemisahan stem dengan HTTP 503 pada Lite.

### 2. Edit yang belum tersimpan bisa hilang

- Dua nada bermula di fret `[3, 2]`. Respons pertama HTTP 503. Editor lokal menampilkan `[5, 2]`. Setelah koneksi pulih, edit nada kedua berhasil disimpan. Layar berubah ke `[3, 4]` dengan pesan sukses. Seharusnya kedua perubahan tetap ada sebagai `[5, 4]`.
- Saya menahan respons PUT dari lagu A, memilih preset B, lalu melepas respons A. Lagu aktif kembali ke A. Tombol reset saat unggah sudah membatalkan permintaan dengan benar.

[StudioContext](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/context/StudioContext.tsx#L468-L514) mengganti seluruh hasil dengan respons server. [Klien API](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/lib/api.ts#L718-L762) mengirim perubahan terkini saja. Status belum tersimpan belum memuat daftar edit yang tertunda.

**Kriteria selesai** — Simpan perubahan tertunda per job dan variasi. Saat tersambung kembali, kirim ulang semuanya secara berurutan atau kirim salinan terbaru yang utuh. Cegah respons lama menimpa lagu baru dan tandai tersimpan hanya setelah revisi terakhir terkonfirmasi. Periksa kembali hasil ekspor dan GET setelah pemulihan. Terapkan pemeriksaan job aktif juga pada [pembuatan aransemen](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/context/StudioContext.tsx#L517-L550).

## P1 · Konsistensi hasil

### 3. Audio hening masih menghasilkan musik

WAV hening tiga detik menghasilkan satu segmen N dan nol nada pada tab utama. Variasi Fingerstyle bawaan tetap berisi empat nada. Parser MIDI membaca satu nada bernomor 43 pada ekspor tab utama. Ekspor ASCII juga mengisi progresi chord contoh dan kehilangan keterangan asal tab. MusicXML pada sampel hening itu tidak berisi nada.

- [Normalisasi aransemen API](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/analyzer_service.py#L1103-L1132) membuat variasi walau mesin tidak mengembalikannya. [Generator pengganti](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/analyzer_service.py#L503-L558) memakai contoh bila daftar kosong dan membatasi hasil ke empat segmen. Uji fungsi dengan 40 segmen menghasilkan hanya empat birama untuk variasi bawaan.
- [Eksportir MIDI](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/services/audio-engine/engine/exporters.py#L165-L180) menambahkan nada saat daftar kosong. [Eksportir ASCII](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/services/audio-engine/engine/exporters.py#L479-L510) mengisi progresi contoh. [Label di serializer API](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/export_service.py#L314-L325) tidak muncul saat [eksportir mesin diprioritaskan](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/export_service.py#L460-L490).

**Kriteria selesai** — Pertahankan jeda di seluruh variasi dan ekspor. Jika tidak ada materi yang bisa dimainkan, berikan keluaran kosong yang valid atau penjelasan eksplisit. Jangan menyisipkan materi demo. Tampilkan sumber tab pada hasil ekspor yang mendukung teks. Uji bagian hening di tengah audio, input kosong, dan lebih dari empat segmen.

### 4. Sumber tab belum konsisten

Preset contoh muncul sebagai “Audio Transcription”. Setelah edit lokal saat offline, [applyTablatureUpdate](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/lib/tab-utils.ts#L311-L320) juga menghilangkan `source`. [Pemilihan judul](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/context/StudioContext.tsx#L197-L218) lalu bergantung pada mode analisis. Tetapkan sumber pada [preset demo](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/web/src/lib/mock-data.ts#L1071-L1088) dan simulasi. Pertahankan metadata ketika memperbarui tab dan pastikan label sesuai pada UI serta ekspor.

### 5. Masa simpan hasil dan status gagal

Dalam simulasi waktu, job yang usianya melewati enam jam masih bisa dibaca sebelum ada penyimpanan baru. Sebanyak 205 status gagal juga tetap tertinggal setelah masa simpan berakhir dan ada penyimpanan baru. [Pembersihan](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/analyzer_service.py#L717-L740) hanya memeriksa timestamp yang dibuat oleh [save_job](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/analyzer_service.py#L932-L943). Beri waktu kedaluwarsa juga pada [status gagal](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/apps/api/app/services/analyzer_service.py#L882-L903), batasi jumlahnya, dan pastikan pembacaan menolak hasil kedaluwarsa tanpa mengganggu pekerjaan aktif.

### 6. Selaraskan tes audio dengan mode yang diminta

Laporan sebelumnya mencatat tujuh kegagalan. Di lingkungan ini ada enam. Pada salinan uji terpisah saya menambahkan `mode="full"` ke panggilan pipeline terkait, tanpa mengubah implementasi atau assertion. Keenam tes tersebut lulus. [Default pipeline](https://github.com/DimasNuryadin/Arpegia/blob/9b30e51d5b6febbc6e4116b0f1d7ad299401dd83/services/audio-engine/engine/orchestrator.py#L1003-L1024) tetap `fast_chords`. Pertahankan cakupan mode bawaan dan kompatibilitas pemanggilan lama. Pisahkan pemeriksaan yang khusus menuntut transkripsi, aransemen atau pemisahan stem ke mode lengkap.

## Prompt untuk Antigravity

> Baca laporan ini dan AUDIT_FIX_REPORT.md. Reproduksi masalah di commit terbaru dengan tes dalam folder audit-ulang. Mulai dengan instalasi Lite yang benar-benar bersih. Prioritaskan data edit dan akurasi keluaran saat hening, lalu perbaiki metadata, masa simpan dan kontrak tes audio. Pertahankan pemeriksaan regresi yang sudah lulus. Pisahkan skenario fast_chords dan full tanpa mengubah default publik. Jika implementasi berbeda, sesuaikan cara uji dengan tetap membuktikan perilaku pengguna. Jalankan kembali tes web, API, audio, TypeScript, lint dan build. Laporkan hasil sebelum dan sesudah beserta risiko tersisa. Jangan redesign, commit atau push dalam tahap ini.

## Cara mengulang tes tambahan

Ekstrak folder `audit-ulang` dari ZIP ke akar repositori, sejajar dengan `apps`. Jalankan perintah dari akar repositori. Gunakan virtual environment Python baru untuk pemeriksaan Lite pertama.

```sh
python -m pip install -r apps/api/requirements-lite.txt
python -c "import sys; sys.path.insert(0, 'apps/api'); import app.main"
```

Pada commit yang diaudit, perintah kedua gagal. Setelah mencatat kegagalan, pasang dependensi yang kurang pada lingkungan lokal untuk mengisolasi pemeriksaan berikut.

```sh
python -m pip install "pykakasi>=2.3.0" pytest httpx mido
python -m pytest -q audit-ulang/test_api_recheck.py --tb=short
python -m pytest -q apps/api/tests services/audio-engine/tests --tb=short
```

Untuk tes React, gunakan Node 24 dan instal dependensi web sesuai lockfile. Instal JSDOM di folder pengujian agar manifest aplikasi tetap utuh.

```sh
npm ci --prefix apps/web
npm install --prefix audit-ulang --no-save --no-package-lock jsdom@31.3.0
node --import ./apps/web/src/lib/__tests__/ts-resolve-hook.mjs --test audit-ulang/studio-recheck.test.mjs
npm test --prefix apps/web
```

Tes tambahan memeriksa tujuh perilaku API dan lima perilaku studio. Hasil awal yang diharapkan pada commit ini adalah enam kegagalan API dan empat kegagalan studio. Tes yang lulus memeriksa tab utama saat hening dan pembatalan unggahan. Pemeriksaan Lite bersih merupakan langkah terpisah.

