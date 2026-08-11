# RupiahPulse — PRD

## Problem Statement
Aplikasi pencatatan keuangan full-stack (Expo + FastAPI + MongoDB) dengan autentikasi Email/Password, saldo kumulatif, form input universal, pos custom, tracker batas & notifikasi pintar. Bahasa: Indonesia. Mata uang: Rupiah.

## Arsitektur
- Frontend: Expo React Native (fokus web preview) — `/app/frontend/src/FinanceApp.tsx`, `/app/frontend/app/index.tsx`
- Backend: FastAPI + Motor (MongoDB) — `/app/backend/server.py`
- Auth: JWT + verifikasi email (Emergent email integration)

## Fitur Terimplementasi
- Auth login/register + verifikasi email + reset password (DONE)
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
