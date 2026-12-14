# CONCEPT — Open Agentic Web Challenge

Kriteria Stage Two (sama bobot, Rules §6): Technological Implementation, Design,
Potential Impact, Quality of the Idea. Semua konsep di bawah dinilai terhadap empat itu
plus kelayakan selesai sebelum 11 Jan 2027 oleh Muse+agy dan risiko Stage One.

Catatan lanskap: daftar `spec-repo/docs/agentic_websites.md` sudah memuat ±80 situs peserta
(trust checker, deadline/bounty desk, document explainer, procurement, travel, flight-rights,
recall, dll.). Konsep kita harus menghindari kategori yang sudah jenuh itu.

## Tiga konsep kandidat

### Konsep A — TaniPlan: planting desk untuk petani kecil
Situs agentic yang membantu petani kecil/penyuluh merencanakan tanam: pilih tanaman, luas lahan,
tanggal, lokasi → jaringan agent mengambil prakiraan hujan live (Open-Meteo, gratis tanpa key),
menghitung kebutuhan benih/pupuk/air secara deterministik (kode yang menghitung, model yang menjelaskan),
memeriksa jendela tanam terbaik lewat peer network di origin kedua, lalu menyusun rencana + daftar belanja
dengan anggaran yang tetap privat di browser.

- Implementation: kuat — multi-agent nyata (front, weather, crop, budget), site actions terdaftar,
  peer composition dua origin, sly_data (nama kebun + plafon anggaran tidak pernah ke peer),
  consent card untuk origin pihak ketiga, receipt hash-chain, validator konformansi.
- Design: produk utuh berbentuk "meja perencanaan" (form + kartu rencana + timeline + trace),
  bukan chatbot kosong; demo 2 menit mudah: isi form → consent → peer menjawab → rencana jadi.
- Impact: spesifik dan kredibel — petani kecil Indonesia/global sering salah jendela tanam dan
  salah dosis pupuk; alat gratis tanpa key, jalan di HP browser. Data cuaca live asli, bukan mock.
- Idea: non-obvious — agentic web dipakai untuk keputusan musiman berisiko (tanam), dengan
  pemisahan tegas "kode memutuskan angka, model menjelaskan", dan peer cuaca yang bisa dipanggil
  situs pertanian lain. Belum ada konsep serupa di daftar peserta (yang terdekat: hazard desk umum).
- Risiko: akurasi agronomi harus jujur (dataset rentang umum + label "alat bantu perencanaan,
  verifikasi lokal"); Open-Meteo CORS tersedia (API publik gratis); semua deterministik bisa diuji offline.

### Konsep B — WarungPlan: meja operasi warung makan
Agent menghitung biaya per porsi dari resep, margin, daftar belanja pasar, rotasi menu anti-basi;
peer "PasarHarga" di origin kedua memberi kisaran harga bahan.

- Implementation: kuat, mirip A; tapi data harga bahan adalah dataset contoh (tidak live),
  sehingga grounding demo lebih lemah daripada cuaca live.
- Design: bagus, visual menu/kartu biaya menarik.
- Impact: nyata (warung = tulang punggung kuliner Indonesia), tapi audiens global juri lebih sempit
  dan dataset harga cepat basi tanpa sumber live gratis yang andal.
- Idea: cukup segar, namun "shop assistant" sudah ada peserta (Kasirku, storefront Indonesia)
  sehingga diferensiasi lebih tipis.
- Risiko: harga contoh bisa dinilai tidak grounded; perlu disclaimer besar.

### Konsep C — KelasKu: perencana pelajaran guru
Agent menyusun rencana pelajaran + lembar kerja dari tujuan kurikulum; peer kamus/ensiklopedia.

- Implementation: sedang — sangat bergantung LLM generatif; grounding deterministik lemah,
  sulit membuktikan "kode memutuskan" dan mudah terlihat seperti chatbot biasa.
- Design: bisa rapi, tapi pengalaman intinya teks generatif.
- Impact: pendidikan itu besar, tetapi klaim dampaknya generik dan sudah banyak alat serupa.
- Idea: kurang non-obvious untuk agentic web; komposisi peer terasa tempelan.
- Risiko: tanpa key, mode deterministiknya tipis → demo Stage One lebih rapuh.

## Pilihan: Konsep A — TaniPlan

Alasan ringkas: satu-satunya yang menggabungkan (1) data live gratis asli (Open-Meteo),
(2) matematika deterministik yang bisa diverifikasi juri (benih/pupuk/air/anggaran),
(3) komposisi peer dua origin yang bermakna (peer cuaca menilai jendela tanam),
(4) privasi sly_data yang masuk akal (anggaran + nama kebun tetap lokal),
(5) audiens nyata dan spesifik, dan (6) kategori yang belum jenuh di daftar peserta.

### Jaringan agent (network `taniplan`, front `tani_concierge`)
- `tani_concierge` (front): memahami permintaan, mendelegasikan, menyusun kartu rencana final.
  Tool: `weather_scout`, `crop_planner`, `budget_clerk`, peer `cuaca_desk` (via links.json),
  site actions baca `get_site_state`.
- `weather_scout`: mengambil prakiraan 16 hari Open-Meteo lewat site action `open_meteo_forecast`
  (kontak origin pihak ketiga → consent card), merangkum hujan/suhu/ET0.
- `crop_planner`: site actions `lookup_crop`, `calc_inputs` (tanaman/ha, benih kg, NPK kg,
  kebutuhan air L, jendela panen) dari dataset tanaman terkurasi di situs.
- `budget_clerk`: site action `calc_budget` (estimasi biaya dari asumsi harga yang bisa diedit user)
  dan write action `save_plan` (konfirmasi user wajib; simpan lokal + ekspor).
- Peer `cuaca_desk` (origin kedua, network sendiri): agent `rain_analyst` + tool deterministik
  `rain_window_calc` menilai jendela tanam 5 hari terbaik dari array hujan harian + kebutuhan air tanaman.
  Peer hanya menerima: nama tanaman, region kasar, array hujan, kebutuhan air. Tidak menerima
  nama kebun, anggaran, atau koordinat presisi (sly_data deny-by-default; hanya `crop_name` dan
  `rain_series` yang di-allow ke peer, dan hanya `window_verdict` yang boleh kembali).

### Mode inference
- Default (tanpa key): local deterministic engine menjalankan graph yang sama dengan planner berbasis
  aturan di atas tool yang sama — semua angka dari kode, trace menampilkan delegasi agent.
- BYOK: loop tool-calling OpenAI-compatible (default router Otari `https://api.otari.ai/api/v1`,
  model `alibaba/qwen3.8-flash`; OpenRouter model gratis sebagai alternatif). Key hanya ke router.
- MCP: runtime menyertakan MCP client HTTP JSON-RPC (initialize/tools/list/tools/call) dengan
  consent sebelum discovery/call, untuk kapabilitas grounded tambahan.

### Alat komunitas (kriteria Impact)
- `validator/validate.mjs`: pemeriksa konformansi zero-dependency untuk bundle agentic statis
  (manifest, network, front agent, referensi, sly_data, links) — bisa dipakai peserta lain.
- Panel konformansi di halaman menjalankan cek §6 yang sama terhadap bundle sendiri secara live.

### Kejujuran data
Dataset tanaman = rentang agronomi umum untuk perencanaan (dicantumkan sebagai asumsi yang bisa
diedit), cuaca = Open-Meteo live dengan atribusi. UI menyatakan alat bantu perencanaan, bukan
nasihat agronomi resmi; keputusan akhir tetap verifikasi lokal/penyuluh.
