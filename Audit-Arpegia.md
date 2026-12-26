# Arpegia · Audit produk dan kode

26 Desember 2026 · [DimasNuryadin/Arpegia · main · aa9792e](https://github.com/DimasNuryadin/Arpegia/tree/aa9792e56a803fb23afd5985786bc22237bed81a)

**Rekomendasi rilis** — Pertahankan Arpegia sebagai beta untuk latihan gitar. Sebelum menambah modul, pastikan pengguna bisa membedakan hasil deteksi dan pola buatan, memainkan diagram yang tepat, lalu mengunduh versi tab yang baru diedit.

## Yang sudah kuat

- Timeline punya [loop A–B](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/components/AudioPlayerTimeline.tsx#L953-L978) dan [kecepatan 0,5× hingga 1,5×](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/components/AudioPlayerTimeline.tsx#L1334-L1346). Keduanya cocok untuk mengulang bagian yang sulit.
- [Pemutar tab](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/components/TablatureViewer.tsx#L503-L557) bisa mengisolasi bass, melodi, harmoni, dan perkusi. Kombinasi ini berguna untuk belajar fingerstyle satu lapis demi satu lapis.
- Semua 29 tes web dari [tuner dan deteksi chord](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/__tests__/tuner-dsp.test.ts) serta [sintetisator](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/__tests__/synth-gain-staging.test.ts) lulus. Tes menggunakan sinyal sintetis dan simulasi Web Audio. Akurasi pada rekaman gitar sungguhan masih perlu diukur.

## Urutan perbaikan

| Prioritas | Dampak | Syarat selesai |
| --- | --- | --- |
| P0 · Versi Lite | Server bisa gagal menyala sebelum menerima permintaan | Instalasi Lite dapat menjalankan API dan menganalisis file pendek dalam mode cepat |
| P0 · Sumber tab | Pengguna bisa berlatih dari pola buatan yang terlihat seperti transkripsi | Sumber tab terlihat di layar dan ekspor. Segmen senyap tidak menghasilkan nada |
| P0 · Simpan dan ekspor | Unduhan bisa memuat versi sebelum diedit | Edit tab asli dan variasi menghasilkan file yang sesuai di semua format |
| P1 · Diagram dan lirik | Pengguna mendapat posisi jari keliru atau kata berubah saat transpose | Pemeriksaan di lampiran lulus dan simbol chord yang didukung tetap dikenali |
| P1 · Batal dan ganti file | Hasil lama berpotensi menimpa lagu baru | Setelah A dibatalkan, hanya B yang boleh memperbarui layar |
| P1 · Operasional | Pekerjaan berat bisa memperlambat API dan hasil sementara terus bertambah | Pemrosesan dibatasi, hasil kedaluwarsa dibersihkan, dan status layanan bisa diperiksa |

### 1. Pisahkan dependensi Lite dan Full

**Diuji sebagian.** Saat mengimpor aplikasi di lingkungan tanpa PyTorch, proses berhenti dengan `ModuleNotFoundError: No module named 'torch'`. [Router](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/api/v1/__init__.py#L1-L12) selalu memuat [endpoint stems](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/api/v1/endpoints/stems.py#L8-L13). [Layanan stem](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/stem_service.py#L21-L34) langsung mengimpor Torch, Torchaudio, dan Demucs. Paket ini sengaja dikeluarkan dari [requirements-lite.txt](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/requirements-lite.txt). [Orkestrator](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/services/audio-engine/engine/orchestrator.py#L3-L12) juga memerlukan LangGraph yang belum tercantum di daftar Lite.

- Muat layanan stem hanya ketika fitur tersedia. Di Lite, sembunyikan tindakan yang tidak tersedia atau tampilkan alasan yang jelas. Pastikan jalur analisis cepat memiliki dependensi yang diperlukan.
- Uji instalasi bersih per profil. Periksa startup, `/health`, preset tuner, lalu kirim WAV pendek ke mode cepat. Uji pemisahan stem secara terpisah pada Full. [Dockerfile API](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/infrastructure/docker/Dockerfile.api#L11-L16) memasang dependensi lengkap sehingga temuan Lite ini tidak membuktikan deployment Full gagal.

### 2. Pisahkan transkripsi audio, pola latihan, dan demo

**Diuji di tingkat fungsi.** [Mode cepat melewati transkripsi](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/services/audio-engine/engine/orchestrator.py#L716-L738), lalu [API membuat tab pengganti](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/analyzer_service.py#L1061-L1077). [Judul ekspor](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/context/StudioContext.tsx#L177-L187) untuk tab utama tetap menggunakan “Original Transcription Tab”. [Fungsi pembuat pola](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/analyzer_service.py#L349-L421) memiliki kasus khusus untuk G dan batas 32 segmen.

| Masukan saat tab dari mesin kosong | Keluaran yang saya ukur |
| --- | --- |
| Satu segmen `N` yang berarti tanpa chord | 4 nada |
| Daftar chord kosong | 4 nada sepanjang 2,4 detik |
| 40 segmen G, masing-masing 2 detik | 1 birama, berhenti pada detik ke-2 |
| 40 segmen D, masing-masing 2 detik | 32 birama, berhenti pada detik ke-64 dari 80 |

Berikan pilihan **Buat pola latihan** dan **Ekstrak tab lengkap** setelah analisis cepat. Simpan sumber tab dalam respons API dan tampilkan di ekspor. Gunakan jeda untuk `N`. Pindahkan pola contoh G ke data tes. Tampilkan tanda “—” ketika tidak ada chord, karena [nilai pengganti saat ini 92%](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/context/StudioContext.tsx#L183-L188) bisa terlihat seperti hasil pengukuran. Periksa pula [variasi bawaan di web](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/api.ts#L172-L180) agar daftar kosong tidak diisi data demo.

### 3. Samakan isi editor dan unduhan

**Simulasi lokal dengan respons HTTP tiruan.** Saya membuat variasi berisi satu nada pada fret 3, menjalankan fungsi edit web ke fret 5, lalu memakai hasil ekspor ASCII dari layanan Python sebagai respons sukses bagi klien web. Editor memuat fret 5. Unduhan masih memuat fret 3.

[Edit variasi](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/context/StudioContext.tsx#L403-L441) hanya memperbarui state React. [Klien ekspor](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/api.ts#L835-L899) mengirim ID variasi melalui GET. [Server](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/export_service.py#L434-L462) mengambil variasi yang tersimpan. Ekspor lokal saat offline memakai jalur lain.

Simpan variasi dan tunggu konfirmasi sebelum ekspor, atau buat ekspor dari salinan tab yang sedang terlihat. Beri status **Belum tersimpan** jika sinkronisasi gagal. Ulangi kasus fret 3 ke 5 untuk tab asli dan variasi, secara online maupun offline. Periksa nada yang terdengar pada MIDI, posisi senar dan fret pada format yang memuatnya, serta hasil setelah halaman dimuat ulang.

### 4. Validasi diagram dan lindungi lirik saat transpose

**Diuji langsung.** Saya menghitung nada dari posisi fret [generator diagram web](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/chord-transposer.ts#L487-L610) dalam tuning standar untuk 12 nada dasar × 14 jenis chord. Pemeriksaan ini menilai kesesuaian posisi fret dengan simbol chord. Angka berikut tidak mengukur akurasi deteksi audio.

| Masalah | Jumlah | Contoh |
| --- | ---: | --- |
| Nada di luar chord | 17 | 4 sus2, 1 sus4, 10 add9, 2 dim7. Gsus4 memuat B. Dadd9 memuat C |
| Nada keenam hilang | 24 | Seluruh 12 diagram 6 dan 12 diagram m6 yang diuji |
| Total dua kelompok tanpa tumpang tindih | 41 dari 168 | Diagram lain belum dinilai dari sisi kenyamanan jari atau kelengkapan semua interval |

Pisahkan aturan `add9` dari dominan 9 dan buat bentuk khusus untuk `6` serta `m6`. Periksa [bentuk Gsus4](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/chord-transposer.ts#L248) dan posisi senar ketiga pada sus2. Tambahkan pengujian untuk semua nada dasar serta variasi ejaan kres dan mol.

[Pengenal chord](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/chord-transposer.ts#L58-L68) menerima sembarang huruf kecil setelah A–G. Pada [baris yang dianggap seluruhnya chord](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/lib/chord-transposer.ts#L170-L189), transpose +2 mengubah “Aku Bisa” menjadi “Bku C#isa”. Kontrol `G/B` berhasil menjadi `A/C#`. Batasi akhiran ke simbol musik yang sah dan pertahankan teks jika ragu. Uji pula baris berisi `Bm7(b5)`, `F#m7b5` dan format ChordPro.

### 5. Cegah hasil lama muncul kembali

**Risiko dari pembacaan kode.** [Tombol Cancel](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/app/transcribe/page.tsx#L223-L237) memanggil [reset tampilan](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/context/StudioContext.tsx#L507-L537), sementara [callback unggahan](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/context/StudioContext.tsx#L191-L282) masih dapat menulis hasil. Beri setiap permintaan ID aktif, teruskan sinyal pembatalan ke jaringan, lalu hentikan polling dan tutup WebSocket. Hapus referensi file lama saat pindah ke demo. Uji dengan mengunggah A, membatalkan, mengunggah B, lalu membuat respons A datang terakhir.

### 6. Rapikan deployment dan pengujian

**Dari pembacaan kode.** [Endpoint stem](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/api/v1/endpoints/stems.py#L19-L53) menjalankan pemisahan sinkron di handler async. Terapkan batas ukuran dan durasi, antrean terbatas, serta masa simpan untuk [hasil WAV](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/stem_service.py#L90-L120) dan [job dalam memori](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/analyzer_service.py#L717-L725). Tentukan cara memulihkan proyek saat proses server dimulai ulang.

[Docker Compose](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/docker-compose.yml) menjalankan PostgreSQL, Redis, dan kontainer audio terpisah. [Perintah kontainer audio](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/infrastructure/docker/Dockerfile.audio-engine) hanya mencetak pesan lalu selesai, sedangkan [API memanggil mesin langsung](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/api/app/services/analyzer_service.py#L1131-L1160). Untuk profil ringan, aktifkan layanan tambahan hanya bila digunakan. Jika diperlukan antrean, pastikan worker benar-benar mengambil dan menyelesaikan job.

Tambahkan perintah tes di [package.json](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/package.json), lalu jalankan tes web, pemeriksaan Lite, dan regresi ekspor di CI. Untuk evaluasi lanjutan gunakan rekaman sendiri yang sudah diberi penanda waktu, termasuk petikan, strumming, dan jeda. Ukur kecocokan chord berdasarkan durasi dan periksa apakah hasil tab bisa dimainkan.

## Usulan produk setelah perbaikan

1. **Rapikan halaman awal.** Utamakan Unggah audio, Buka tab, dan Tuner. [Dua tombol demo](https://github.com/DimasNuryadin/Arpegia/blob/aa9792e56a803fb23afd5985786bc22237bed81a/apps/web/src/app/transcribe/page.tsx#L312-L319) memanggil fungsi yang sama. Gabungkan menjadi “Coba demo”. Pindahkan nama pustaka, status localhost, dan sakelar simulasi ke pengaturan pengembang. Letakkan konverter serta pemisah stem di menu Alat.
2. **Beri kontrol pada musisi.** Klik bagian timeline untuk memperbaiki chord, memindahkan batas, atau menandai jeda. Simpan perubahan dan sediakan urungkan. Sorot bagian yang perlu diperiksa lebih dulu.
3. **Hubungkan tab dengan teori chord.** Saat pengguna memilih satu birama, tampilkan kandidat chord, nada penyusun, nada bass, serta posisi jari. Tawarkan lebih dari satu kandidat jika petikan tidak cukup untuk menentukan chord.
4. **Lanjutkan latihan.** Simpan rentang A–B, tempo, capo, dan perubahan tab per proyek. Tambahkan opsi menaikkan tempo 5 BPM setelah tiga putaran. Pemain bisa melatih bass dahulu, lalu melodi, lalu keduanya bersamaan.

## Lampiran uji

Saya memeriksa kode pada commit di atas dan menjalankan tes web memakai Node 24 dengan pemuat TypeScript sementara yang menghapus impor khusus tipe. Saya tidak menjalankan build produksi, seluruh suite Python, pengujian mikrofon fisik, atau evaluasi visual situs live. Simulasi ekspor tidak menggunakan server produksi. Tidak ada perubahan pada repositori.

Kedua pemeriksaan berikut dijalankan dari akar repositori pada Bash. Kegagalan pada revisi yang diaudit menandai masalah yang dijelaskan di atas. Uji Python membutuhkan dependensi dasar API, termasuk FastAPI dan Pydantic Settings.

### Diagram dan lirik · Node 24

```bash
node --input-type=module <<'JS'
import { resolveDynamicChordDiagram, parseAndTransposeSong } from "./apps/web/src/lib/chord-transposer.ts"

const names = "C C# D D# E F F# G G# A A# B".split(" ")
const shapes = {
  "": [0,4,7], m: [0,3,7], maj7: [0,4,7,11], m7: [0,3,7,10],
  "7": [0,4,7,10], sus2: [0,2,7], sus4: [0,5,7], dim: [0,3,6],
  m7b5: [0,3,6,10], add9: [0,4,7,2], aug: [0,4,8],
  dim7: [0,3,6,9], "6": [0,4,7,9], m6: [0,3,7,9]
}
const open = [40,45,50,55,59,64]
const unexpected = [], missingSixth = []
for (const [q, allowed] of Object.entries(shapes)) {
  for (const [i, root] of names.entries()) {
    const symbol = root + q
    const { frets } = resolveDynamicChordDiagram(symbol)
    const notes = frets.flatMap((f, s) => f < 0 ? [] : [(open[s] + f) % 12])
    const extra = notes.filter(n => !allowed.includes((n - i + 12) % 12))
    if (extra.length) unexpected.push([symbol, extra.map(n => names[n])])
    if (["6","m6"].includes(q) && !notes.includes((i+9)%12)) missingSixth.push(symbol)
  }
}
console.log("Di luar chord", unexpected.length, unexpected)
console.log("Tanpa nada keenam", missingSixth.length, missingSixth)
const lyric = ["Aku Bisa", "Cinta", "Dia"]
const lines = parseAndTransposeSong(lyric.join("\n"), 2)
console.log("Hasil transpose", lines.map(l => l.raw))
const positive = parseAndTransposeSong("G/B", 2)[0].raw
console.log("Kontrol G/B", positive)
const lyricOK = lines.every((l, i) => l.raw === lyric[i] && l.type === "plain")
if (unexpected.length || missingSixth.length || !lyricOK || positive !== "A/C#") process.exitCode = 1
JS
```

### Tab pengganti · Python

```bash
(cd apps/api && python - <<'PY'
from app.services.analyzer_service import analyzer_service, ChordItem, TablatureData

def simulate(symbol, count):
    segments = [
        ChordItem(chord=symbol, start_time=2*i, end_time=2*i+2, confidence=0.91)
        for i in range(count)
    ]
    tab = analyzer_service._parse_engine_tablature(TablatureData().model_dump(), segments)
    print(symbol, count, "segmen,", len(tab.measures), "birama,",
          sum(len(m.notes) for m in tab.measures), "nada, selesai pada detik",
          max((m.end_time for m in tab.measures), default=0))
    return tab

silent = simulate("N", 1)
empty = simulate("D", 0)
g_first = simulate("G", 40)
long = simulate("D", 40)
assert not any(m.notes for m in silent.measures), "Bagian N harus diam"
PY
)
```

