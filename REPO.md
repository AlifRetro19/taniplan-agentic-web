# REPO — TaniPlan GitHub publik

Dipublikasikan: Senin 14 Des 2026 ±14:03 WIB (subagent, deal Alinov 14 Des 2026).

## Repo

- **URL: https://github.com/AlifRetro19/taniplan-agentic-web**
- Visibilitas: **PUBLIC** (terverifikasi via `gh repo view`)
- Branch: `main`
- Homepage repo: https://taniplan.pages.dev
- Deskripsi: "TaniPlan — agentic planting desk for small farms, with CuacaDesk peer rain desk. Open Agentic Web Challenge (MVP Profile 0.3). Live: taniplan.pages.dev + cuacadesk.pages.dev"
- Akun: AlifRetro19 (gh CLI VM)

## Isi teratas (29 file saat publikasi pertama)

```
.gitignore
CONCEPT.md
PLAN.md
README.md
SPEC-CHECKLIST.md
screenshot-mvp.png
site/       agent-manifest.json, taniplan.network.json, links.json, index.html,
            styles.css, _headers, data/crops.json, runtime/{runtime,site-actions,app}.js
peer/       agent-manifest.json, cuaca_desk.network.json, links.json, index.html,
            styles.css, _headers, runtime/runtime.js
validator/  validate.mjs
tests/      run-tests.mjs, static-server.mjs
tools/      build.mjs
```

## Yang SENGAJA tidak ikut

- `spec-repo/` — salinan referensi pihak ketiga (cognizant-ai-labs/agentic-web), hanya dibaca sebagai teks format; dikecualikan via `.gitignore`.
- `deploy/*.zip` — artefak deploy Cloudflare Pages; dikecualikan via `.gitignore`.
- Kredensial: scan pola secret (sk-/ghp_/gho_/AKIA/private key/api_key=/password=/Bearer) atas semua file terpublikasi = **0 temuan**; tidak ada `.env*`, `*.pem`, `*.key`, file credentials di pohon proyek (di luar spec-repo).

## Verifikasi

- `node tests/run-tests.mjs` sebelum commit: **32 passed, 0 failed**.
- Push pertama: commit "TaniPlan: agentic planting desk + CuacaDesk peer (Open Agentic Web Challenge)".
- Sesudah push: `gh repo view` → PUBLIC; daftar file via GitHub API cocok dengan isi lokal (29 file, tanpa spec-repo/deploy).

## Catatan untuk langkah berikut

- Repo lokal = `~/workspace/open-agentic-web/` (git sudah terinit, remote `origin` terpasang) — update minggu 2–4 cukup commit + push dari folder ini.
- Kode situs live TIDAK diubah dalam tugas ini (deploy Cloudflare Pages tetap dari zip yang sudah live).
- Berikutnya (agen utama): registrasi Devpost + Otari, uji BYOK Otari nyata, review agy+Gemini.
