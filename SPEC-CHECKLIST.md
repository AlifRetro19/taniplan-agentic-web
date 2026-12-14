# SPEC CHECKLIST — Open Agentic Web Challenge (pass/fail)

Sumber resmi yang dibaca (14 Des 2026):
- Spec: https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md
  (MVP Profile 0.3, 18 Nov 2026, Cognizant AI Lab) — salinan lokal `spec-repo/docs/worldwide_agentic_web_mvp_spec.md`
- Rules Devpost: https://cognizant-agenticweb.devpost.com/rules
- Halaman challenge: https://cognizant-agenticweb.devpost.com/
- Contoh format manifest/network: `spec-repo/examples/guesthouse_agentified/agent-manifest.json`,
  `tidewhistle_guesthouse.network.json`, `links.json` (dibaca sebagai referensi format saja; kode kita orisinal)
- Provider Otari: `spec-repo/docs/providers/otari.md`

Catatan keamanan: salinan `spec-repo/` hanya dibaca sebagai teks. Tidak ada kode dari repo itu
yang dijalankan, disalin, atau dibundel ke proyek kita. Runtime kita ditulis sendiri dari spec.

## A. Syarat Devpost (Stage One pass/fail)

Dari Rules §4 "Submission Requirements" dan halaman challenge:

- [ ] Situs publik bisa diakses, jalan konsisten di browser modern, berfungsi seperti di video/deskripsi.
- [ ] URL situs memuat file `.json` publik yang konforman: mendeskripsikan agent network + kapabilitasnya.
- [ ] Ada file `runtime` yang menjalankan agent network di browser.
- [ ] Ada interface agar user/agent bisa berinteraksi dengan network.
- [ ] (Opsional) interface konfigurasi LLM + key.
- [ ] Network bisa berinteraksi dengan website-nya; opsional: dengan situs agentic lain dan/atau dipanggil situs lain.
- [ ] Deskripsi teks fitur/fungsi proyek (bahasa Inggris, Rules §4 Language Requirements).
- [ ] Video demo < 2 menit di YouTube publik: footage proyek jalan di browser + entrant menjelaskan sendiri
      (halaman challenge: "must include the Entrant explaining the Project (not AI generated)").
      Tanpa trademark/musik berhak cipta pihak ketiga tanpa izin.
- [ ] ≥1 screenshot website.
- [ ] Bila memakai Otari: cantumkan email akun Otari + 1–2 kalimat masalah saat memakai Otari & usulan perbaikan.
- [ ] Proyek tersedia gratis tanpa batasan untuk judging sampai Judging Period berakhir
      (11–18 Jan 2027 17:00 PT; winners diumumkan ±19 Jan 2027).
- [ ] Deadline submit: 11 Jan 2027 08:00 PT = 16:00 UTC = 23:00 WIB.
- [ ] Karya orisinal entrant; open-source pihak ketiga hanya sesuai lisensinya dan harus ditingkatkan/dibangun di atasnya.
- [ ] Eligibilitas: Indonesia tidak masuk daftar terlarang (Brazil, Quebec, Rusia, Crimea, Cuba, Iran, Korea Utara, sanksi OFAC).

## B. Spec Tenet 1 — Representasi network portabel (§2)

- [ ] Network definition mengikuti model data Neuro SAN HOCON; JSON adalah serialisasi HOCON yang sah,
      jadi kita menerbitkan JSON ter-resolve penuh (§2: "a site MAY publish an equivalent, fully resolved JSON").
- [ ] Published form TIDAK bergantung pada include lokal, substitusi environment, atau path file publisher (§2 MUST NOT).
- [ ] Isi minimum (§2.1): nama network stabil, deskripsi singkat, nama front agent;
      tiap agent: nama unik dalam network, deskripsi fungsi, instructions (bila memakai LLM),
      daftar agent/tool yang boleh dipanggilnya.
- [ ] Invocation schema: agent/tool yang bisa dipanggil mengekspos input JSON Schema-compatible (§2.1);
      output terstruktur SHOULD juga punya schema.
- [ ] Model settings adalah hint; router/model policy caller yang berlaku saat peer jalan di browser (§2.1).
- [ ] Private context (sly_data) terpisah dari chat, deny-by-default lintas batas situs;
      network MUST menyebut eksplisit field yang boleh lewat downstream/upstream (§2.1).
- [ ] External capability (URL network lain / MCP) boleh dirujuk; runtime MUST fail closed dan
      melaporkan kapabilitas yang tidak tersedia; MUST NOT menembus kontrol keamanan browser (§2.1).
- [ ] Network definition adalah data deklaratif; instruksi/schema terpublikasi adalah permukaan
      interoperabilitas publik, bukan mekanisme kerahasiaan (§2.2).

## C. Spec Tenet 2 — Eksekusi browser & komposisi situs (§3)

Runtime minimum (§3.1):
- [ ] Parse + validasi sebelum model call: tolak network malformed, referensi agent duplikat/hilang,
      front agent invalid, definisi executable yang tidak didukung.
- [ ] Agent loop: streaming model, tool calls, delegasi agent-ke-agent, propagasi error, history terbatas.
- [ ] Grounded capabilities: MCP sebagai baseline tool/data; minta approval user sebelum
      discover/call MCP pihak ketiga.
- [ ] Local site actions: terdaftar dengan name, purpose, JSON Schema, effect, handler;
      runtime MUST memvalidasi argumen dan menunjukkan destinasi + argumen ke user sebelum
      operasi write/irreversible.
- [ ] Outcome akurat: bedakan respons HTTP/tool dari outcome bisnis terverifikasi;
      timeout/disconnect sesudah write mulai = outcome "unknown"; runtime MUST NOT mengulang
      sendiri write yang outcome-nya unknown.
- [ ] Batas eksekusi finite: kedalaman komposisi, jumlah invokasi agent, remote calls,
      konkurensi, waktu elapsed. Invokasi berulang agent yang sama bukan otomatis cycle.

Protokol peer (§3.2):
- [ ] Peer network diidentifikasi URL HTTP/HTTPS yang komponen path terakhirnya = nama network;
      runtime mengambil `agent-manifest.json` dari base site (path sebelumnya). HTTPS wajib kecuali dev lokal.
- [ ] Peer jalan lokal di browser caller dengan router/model policy/limit caller.
      User key hanya dikirim ke router itu, tidak pernah ke peer site.
- [ ] Consent: runtime interaktif MUST mengidentifikasi origin eksternal + tujuan kontak dan
      memperoleh approval user sebelum tiap kontak (default). Relaksasi hanya atas pilihan eksplisit user.
- [ ] Resolusi manifest: pilih entri yang namanya persis sama dengan network yang diminta;
      tidak ada match persis = MUST fail, bukan memilih network lain.
- [ ] Definition fetch: resolve nilai `hocon` manifest terhadap base peer, fetch, validasi sebelum eksekusi.
- [ ] Result return lewat jalur tool-result normal; private context MUST NOT kembali lewat jalur itu
      kecuali field yang eksplisit diizinkan network caller.
- [ ] Per hop: tiap hop peer/MCP tambahan mengulang cek origin-policy + consent; runtime menghentikan
      cycle dan request yang melewati budget.

File publik minimum (§3.3):
- [ ] `agent-manifest.json`: ≥1 network dengan `name`, `front_man`, `hocon`; metadata LLM router
      top-site; peer policy; opsional brand/MCP/linking/deployment/action/theme/coded-tool.
      Public GET dari base site, CORS aktif untuk caller.
- [ ] Network definition: dokumen ter-resolve sesuai schema Neuro SAN, JSON untuk browser;
      lokasi HTTP(S) dinyatakan manifest; public GET; cross-origin harus diizinkan kontrol CORS standar.
- [ ] `links.json`: peta binding peer-network default milik publisher (nama simbolik → URL peer konkret).
      Public GET. Override user disimpan terpisah di storage caller, tidak mengubah file publisher.
- [ ] (Opsional) coded-tool bundle: modul JS self-contained + SRI opsional; bila dieksekusi wajib di
      Web Worker terisolasi dengan CSP + batas kapabilitas. → Kita TIDAK memakai coded-tool bundle peer.
- [ ] Produksi MUST HTTPS; HTTP loopback hanya untuk dev lokal (§3.3).
- [ ] Request artefak publik MUST NOT menyertakan kredensial privat caller (§3.4).

## D. Spec Tenet 3 — Inference pluggable (§4)

- [ ] Graph agent independen dari layanan inference.
- [ ] Default inference: situs MAY menerbitkan router+model default yang jalan tanpa key visitor.
- [ ] BYOK opsional; runtime bisa konforman tanpa BYOK bila jalur default jalan.
      Bila BYOK ditawarkan: user bisa memilih/memasukkan base URL router, model, kredensial.
- [ ] Credential handling: key BYOK tetap di browser caller, hanya dilampirkan ke request model
      ke router terpilih. MUST NOT masuk URL, manifest, network spec, prompt, argumen action,
      trace, analytics, atau request peer.
- [ ] Router-only disclosure: top site memilih router aktif; peer mewarisi router itu;
      manifest peer tidak bisa mengganti router atau menerima user key.
- [ ] Static BYOK: bundle statis boleh memanggil router OpenAI-compatible langsung bila router
      mengizinkan CORS browser; key hilang saat router butuh key = stop dengan error setup yang jelas.
- [ ] Storage referensi: profil BYOK di localStorage origin-scoped; user MUST bisa menghapus profil tersimpan.
- [ ] Threat boundary: minimalkan script pihak ketiga, deploy CSP restriktif (SHOULD).

## E. Keamanan & privasi lintas (§5)

- [ ] Instruksi peer = untrusted input ke model caller; validasi schema/sandbox tidak membuktikan kepercayaan.
- [ ] Runtime MUST NOT mengeksekusi kode peer yang tidak dideklarasikan.
- [ ] Destinasi eksplisit: sebelum kontak pihak ketiga tanpa otorisasi, consent mechanism MUST
      mengidentifikasi origin destinasi + sifat request. Redirect ke origin lain = destinasi baru.
- [ ] Private context by exception: field private MUST NOT lewat antar invokasi network secara default;
      hanya field bernama eksplisit yang boleh diteruskan.
- [ ] Fail closed: invokasi yang tidak bisa divalidasi/diresolusi/diotorisasi aman atau melewati limit
      MUST NOT dimulai/dilanjutkan dan MUST NOT direpresentasikan sukses; kegagalan dilaporkan ke network pemanggil.
- [ ] User-owned writes: runtime (bukan model) yang memegang konfirmasi; action, origin, argumen,
      request id, dan receipt terikat ke proposal yang direview.
- [ ] Observable execution (SHOULD): tampilkan router terpilih, origin yang dikontak, panggilan
      agent/tool, keputusan consent, error, receipt action — tanpa mengekspos secret.

## F. Uji interoperabilitas MVP (§6) — target demo kita

Implementasi interoperabel bila bisa mendemonstrasikan SEMUA ini tanpa kode integrasi khusus publisher:

1. [ ] Publish network HOCON dua agent + manifest dari host HTTPS biasa.
2. [ ] Load + run network itu di browser dengan router+model default terpublikasi situs;
       bila BYOK ditawarkan, demonstrasikan juga jalur pilihan user.
3. [ ] Panggil internal agent + ≥1 grounded capability lewat MCP atau local site action terdaftar.
4. [ ] Sesudah approval user, load network bernama persis dari origin kedua dan jalankan lokal di browser caller.
5. [ ] Saat user key aktif, tunjukkan situs kedua tidak pernah menerima key dan tidak bisa mengganti router caller.
6. [ ] Tunjukkan private context absen di peer kecuali field bernama yang eksplisit diizinkan.
7. [ ] Hentikan network invalid, composition cycle, request over-budget, dan origin yang ditolak
       dengan error yang terlihat.

## G. Keputusan implementasi kita (pemetaan ke checklist)

- Format: `agent-manifest.json` + `<network>.network.json` (JSON ter-resolve, model Neuro SAN:
  `metadata`, `llm_config` hint, `max_steps`, `tools[]` berisi agent {name, function{description,parameters},
  instructions, tools[], allow{sly_data}} dan toolbox tool {name, toolbox}).
- Runtime orisinal satu file `runtime/runtime.js`: validator, local deterministic engine (default, tanpa key),
  BYOK loop OpenAI-compatible (streaming SSE + tool calls), site-action registry + validasi schema,
  consent manager, peer loader (§3.2), MCP client HTTP JSON-RPC minimal, sly_data filter,
  budget/limit enforcer, trace + receipt hash-chain SHA-256.
- Default router terpublikasi: local engine (deterministic, grounded ke tool hasil hitung kode);
  BYOK router default `https://api.otari.ai/api/v1` model `alibaba/qwen3.8-flash`
  (sesuai docs/providers/otari.md), alternatif OpenRouter model gratis.
- Dua origin: situs utama + situs peer (bundle terpisah) agar §6.4–6.6 bisa didemonstrasikan nyata.
- Hosting statis HTTPS + CORS `*` untuk artefak publik + CSP restriktif (lihat PLAN.md).
