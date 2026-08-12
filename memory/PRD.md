# RupiahPulse — PRD

## Problem Statement
Aplikasi pencatatan keuangan full-stack (Expo + FastAPI + MongoDB) dengan autentikasi Email/Password, saldo kumulatif, form input universal, pos custom, tracker batas & notifikasi pintar. Bahasa: Indonesia. Mata uang: Rupiah.

## Arsitektur
- Frontend: Expo React Native (fokus web preview) — `/app/frontend/src/FinanceApp.tsx`, `/app/frontend/app/index.tsx`
- Backend: FastAPI + Motor (MongoDB) — `/app/backend/server.py`
- Auth: JWT + verifikasi email (Emergent email integration)

## Fitur Terimplementasi
- **[2026-08-12] Ekspor PDF berisi riwayat transaksi + tombol di daftar transaksi (period-aware); edit nominal batas pos langsung (upsert, tanpa hapus)** (DONE)
- **[2026-08-12] Batch 6 fitur** (DONE): pemilih bulan/tanggal pada slicer; edit transaksi (`PUT /api/transactions/{id}` + modal); search & filter transaksi; donut chart pengeluaran (urut terbesar); ekspor laporan bulanan PDF (expo-print); push notification pengingat tagihan 7 & 3 hari sebelum jatuh tempo (register-push + send_push + APScheduler harian 01:00 UTC)
- Auth login/register + verifikasi email + reset password (DONE)
- **[2026-08-12] Perbaikan placeholder input hilang di build produksi** (DONE) — semua TextInput dibungkus wrapper `TInput` dengan `placeholderTextColor` eksplisit
- **[2026-08-12] Anggaran per pos bersifat bulanan & reset otomatis** (DONE) — budget di-key per bulan; bulan baru mulai kosong; tombol "Salin batas bulan lalu" (`POST /api/budgets/copy-previous`)
- **[2026-08-12] Deployment hardening** (DONE) — DB_NAME, JWT_SECRET, EMAIL_BASE_URL wajib dari env (tanpa fallback hardcode)
- Saldo kumulatif statis (tidak terpengaruh slicer) (DONE)
- Slicer periode Harian/Mingguan/Bulanan (DONE)
- Form input universal (Pengeluaran/Pemasukan/Investasi/Batas) (DONE)
- Pos custom + kategori (DONE)
- Batas anggaran per kategori + progress bar (DONE)
- Notifikasi batas bocor bulan lalu & pengingat tagihan H-7 (DONE)
- Hapus transaksi/tagihan/budget (DONE)
- **[2026-08-11] Tampilan Sisa Saldo Kumulatif terhadap budget kategori** (DONE)
  - Kartu ringkasan: total dialokasikan + sisa saldo kumulatif bebas
  - Per pos: "Sisa saldo kumulatif setelah pos ini"
  - Preview live di modal tambah budget
  - Backend: `balance_after_budget`, `summary.allocated_budget`, `summary.unallocated_balance`

## Backlog
- P2: Link klik verifikasi/reset untuk native device
- P3: Grafik & pencarian/filter transaksi
- P4: Index server-side & paginasi

## Test Credentials
Tidak ada akun statis; testing membuat user via `/api/auth/register` (dev token tersedia saat APP_ENV=development).
