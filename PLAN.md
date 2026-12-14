# PLAN — TaniPlan sampai deadline 11 Jan 2027

Deadline submit: **Senin 11 Jan 2027 16:00 UTC = 23:00 WIB** (Devpost Rules §1, §4).
Judging: 11–18 Jan 2027. Situs harus live gratis sampai judging berakhir (≥18 Jan 2027).
Pool: $5.000 / $3.000 / $2.000 cash + kredit Otari $1.500/$750/$500.

## Status fondasi (14 Des 2026)

Selesai minggu ini:
- Spec MVP Profile 0.3 + Rules Devpost dibaca tuntas → `SPEC-CHECKLIST.md`.
- Konsep terpilih: **TaniPlan** (lihat `CONCEPT.md`).
- MVP lokal jalan: `site/` (network `taniplan`, 4 agent, 6 site actions, runtime orisinal
  dengan validator, local engine, BYOK streaming, consent, peer loader, MCP client,
  sly_data filter, budget, trace + receipt SHA-256) dan `peer/` (network `cuaca_desk`).
- Bukti uji: `node tools/build.mjs` PASS (kedua bundle), `node tests/run-tests.mjs`
  32 passed 0 failed; serve lokal + curl 200 untuk halaman/manifest/network/runtime;
  run live dengan Open-Meteo asli (Bogor: 268,15 mm/16 hari) menghasilkan plan lengkap
  dengan consent Open-Meteo + peer, field privat tertahan, chain receipt terverifikasi.
- Validator komunitas: `validator/validate.mjs`.

## Hosting gratis — rekomendasi

**Pilihan utama: Cloudflare Pages (Free)** untuk KEDUA origin (situs utama + peer sebagai
project terpisah, mis. `taniplan.pages.dev` dan `cuacadesk.pages.dev`).

Alasan (terverifikasi 14 Des 2026):
- Free plan tanpa kartu kredit (halaman produk Cloudflare Pages; dicek via ringkasan
  sumber resmi — konfirmasi final saat signup oleh agen utama).
- Limits resmi (https://developers.cloudflare.com/pages/platform/limits/, updated 2026-11-28):
  500 builds/bulan, 20.000 file/situs, maks 25 MiB/file, 100 custom domain/project,
  100 project/akun; request statis tidak dibatasi kuota Functions (kita murni statis).
- `_headers` didukung resmi → CORS `*` untuk artefak publik + CSP restriktif bisa dipasang
  persis seperti file `_headers` yang sudah kita siapkan.
- HTTPS otomatis (syarat spec §3.3 produksi MUST HTTPS).
- Dua project = dua origin sungguhan untuk demo komposisi peer §6.4–6.6.

Alternatif:
- **GitHub Pages**: gratis untuk repo publik, teramati menyajikan `access-control-allow-origin: *`,
  tapi tidak ada mekanisme header kustom (CSP tidak bisa dipasang) dan project site berbagi
  origin `*.github.io` per akun (path berbeda bukan origin berbeda) → peer origin kedua
  butuh akun/repo terpisah dan tetap tanpa CSP. Cocok sebagai mirror cadangan.
- **Vercel Hobby**: gratis tanpa kartu, tapi Terms membatasi Hobby untuk personal/non-commercial;
  hackathon berhadiah uang bisa diperdebatkan komersial → risiko ToS, hindari sebagai utama.

### Langkah deploy persis (dilakukan agen utama, BUKAN di tugas ini)
1. Buat repo GitHub publik `taniplan` (akun AlifRetro19) berisi folder proyek ini
   (tanpa `spec-repo/`, tanpa kredensial apa pun).
2. Akun Cloudflare gratis (email Alinov) → Workers & Pages → Create → Pages →
   Connect to Git → repo `taniplan`:
   - Project 1 `taniplan`: build command `node tools/build.mjs`, output directory `site`.
   - Project 2 `cuacadesk`: build command `node tools/build.mjs`, output directory `peer`.
3. Sesudah kedua URL hidup, perbarui `site/links.json` + `site/agent-manifest.json`
   (`allowed_peers`, `linking.imports`) ke URL peer final bila nama project berbeda,
   lalu redeploy. (Nilai saat ini sudah mengasumsikan `cuacadesk.pages.dev`.)
4. Verifikasi live: `curl -i` manifest kedua origin (CORS `*`, CSP), jalankan
   `node validator/validate.mjs` terhadap salinan terunduh, buka situs dan jalankan
   satu plan penuh + panel konformansi; catat screenshot untuk Devpost.
5. Daftarkan kedua situs ke daftar komunitas bila dibuka PR (opsional, dampak):
   PR ke `docs/agentic_websites.md` repo challenge — hanya sesudah situs live stabil.

## Jadwal kerja (milestone mingguan)

### Minggu 1 — 14–20 Des 2026: fondasi → live
- [x] Spec checklist, konsep, MVP lokal, validator, tes (14 Des).
- [ ] Review MVP oleh agy + Gemini (formasi deterministik): audit runtime terhadap
      SPEC-CHECKLIST §F satu per satu; perbaiki temuan.
- [ ] Deploy dua origin Cloudflare Pages (agen utama) + verifikasi CORS/CSP live.
- [ ] Uji BYOK nyata dengan Otari (kredit registrasi hackathon): satu run tool-calling
      penuh; catat masalah Otari untuk field submission (wajib bila memakai Otari).
- [ ] Screenshot awal + draft deskripsi Devpost (Inggris).

### Minggu 2 — 21–27 Des 2026: kedalaman produk
- [ ] Dataset: tambah 6 tanaman + catatan sumber per tanaman; editor harga di UI
      (asumsi bisa diubah user, tersimpan lokal).
- [ ] Timeline tanam visual (SVG): jendela tanam peer, fase pupuk susulan, panen.
- [ ] Mode bahasa: toggle EN/ID untuk label UI (submission tetap Inggris; ID memperkuat dampak lokal).
- [ ] Peer kedua arah: CuacaDesk menampilkan contoh caller + tombol "ask TaniPlan"
      (komposisi dua arah seperti situs peserta kuat lain).
- [ ] Uji ketahanan: Open-Meteo mati, peer mati, consent ditolak, network peer rusak —
      semua harus fail closed dengan error terlihat (spec §6.7).

### Minggu 3 — 28 Des 2026–3 Jan 2027: polish + komunitas
- [ ] Desain: ilustrasi SVG orisinal, mode gelap, aksesibilitas (fokus, aria, kontras),
      performa HP kelas bawah (bundle < 300 KB, tanpa CDN).
- [ ] Validator: tambah mode URL (fetch manifest remote) + halaman hasil yang bisa dibagikan.
- [ ] Minta 2–3 situs peserta lain memanggil `taniplan` (komposisi eksternal nyata) —
      lewat daftar agentic_websites; catat bukti di submission.
- [ ] Rekam draf video (Muse siapkan rekaman layar; Alinov rekam narasi dari naskah di bawah).

### Minggu 4 — 4–11 Jan 2027: submit
- [ ] 4–6 Jan: freeze fitur; hanya perbaikan bug. Uji akhir checklist §F di browser bersih.
- [ ] 7 Jan: finalisasi deskripsi, screenshot (≥3: plan, consent peer, trace/receipt), video final <2 menit.
- [ ] 8 Jan: submit Devpost (target 3 hari sebelum deadline). Verifikasi semua field.
- [ ] 9–11 Jan: buffer; pantau situs live; jangan ubah artefak publik sesudah submit
      kecuali perbaikan kritis (dan catat perubahannya).
- [ ] 11–18 Jan: situs tetap live selama judging; pantau uptime harian.

## Kebutuhan submission Devpost

Dari Rules §4 + halaman challenge:
- Akun Devpost gratis + klik "Join Hackathon" (registrasi memberi info kredit Otari).
- URL situs publik (taniplan.pages.dev) yang memuat:
  `.json` network konforman, `runtime` file, interface interaksi, (opsional) interface LLM/key,
  network berinteraksi dengan situs + situs agentic lain + bisa dipanggil situs lain.
- Deskripsi teks (Inggris): fitur, cara kerja 4 agent, komposisi peer, privasi sly_data,
  mode local/BYOK, alat komunitas (validator), kejujuran data.
- Video demo <2 menit, YouTube publik: footage proyek jalan di browser + Alinov menjelaskan
  sendiri (narasi AI dilarang). Tanpa trademark/musik berhak cipta.
- ≥1 screenshot (rencana: 3).
- Bila memakai Otari: email akun Otari + 1–2 kalimat masalah saat memakai Otari & usulan perbaikan.
- Opsional berdampak: tautan alat komunitas (validator + repo).
- Semua materi bahasa Inggris (atau terjemahan Inggris).

Field yang perlu disiapkan agen utama/Alinov:
- Devpost: nama proyek "TaniPlan", tagline, deskripsi, URL situs, URL repo, video YouTube,
  screenshot, email Otari, kalimat masalah Otari.
- YouTube: akun Alinov untuk upload video publik.

## Draf naskah video demo (<2 menit, untuk direkam Alinov)

Bahasa sederhana, kalimat pendek. Durasi bicara ±100 detik. Rekam suara sambil layar
menunjukkan langkah yang disebut (Muse menyiapkan rekaman layar; Alinov membaca naskah).

> Hello. My name is Alinov, from Indonesia.
> This is TaniPlan. It helps small farmers plan planting.
>
> I choose chili. I choose Bogor. My plot is 500 square meters.
> I press "Build my plan".
>
> Now the agents work. The weather agent reads live rain data.
> The site asks me first. I approve.
> The crop agent counts plants, seeds, and fertilizer.
> Code does the math. The model only explains.
>
> Next, TaniPlan asks a second website, CuacaDesk.
> The site asks me again. I approve.
> CuacaDesk judges the best planting week.
> My farm name and my budget never leave my browser.
> The trace shows exactly what was sent.
>
> Here is my plan. Planting date. Harvest window.
> Seed and fertilizer amounts. Water to prepare. Cost estimate.
> Every number comes from a tool. Nothing is guessed.
>
> The site also works with my own AI key.
> The key stays in my browser. The peer never sees it.
>
> TaniPlan is free. It needs no key. It runs on a phone browser.
> We also share a free validator for other builders.
>
> Thank you for watching.

Catatan rekaman: bicara pelan, satu kalimat satu napas; wajah tidak wajib penuh —
yang wajib adalah entrant menjelaskan sendiri (suara asli, bukan AI).

## Risiko & mitigasi

- **Stage One gagal karena default inference**: mode local deterministic adalah jalur default
  terpublikasi dan BYOK Otari didemonstrasikan; runtime juga lulus cek §6 tanpa key.
  Mitigasi: uji BYOK Otari nyata minggu 1 dan tampilkan kedua mode di video.
- **Peer origin berubah nama**: links.json + manifest adalah satu-satunya sumber URL peer;
  perbarui dua file itu saat deploy, validator menangkap binding yang hilang.
- **Open-Meteo berubah/CORS**: API publik gratis tanpa key; runtime fail closed dan plan
  tetap jalan dengan label "weather unavailable" (parsial jujur, bukan angka karangan).
- **Klaim agronomi berlebihan**: semua angka berlabel asumsi perencanaan yang bisa diedit;
  UI + deskripsi menyatakan verifikasi lokal wajib.
- **Deadline video**: naskah siap sejak sekarang; rekaman layar disiapkan Muse minggu 3.
