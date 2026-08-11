# RupiahPulse — Product Requirements

## Problem statement
Aplikasi pencatatan keuangan pribadi berbahasa Indonesia dengan autentikasi email/password, saldo kumulatif, transaksi universal, pos custom, tracker batas bulanan, notifikasi overspend, dan pengingat tagihan rutin.

## Architecture
- Expo Router / React Native Web frontend dengan tab bawah Dashboard, Input, Tagihan, Profil.
- FastAPI backend pada `/api`, JWT session, bcrypt password hashing, dan MongoDB.
- Managed transactional email untuk verifikasi akun dan reset password; token development hanya tersedia saat `APP_ENV` bukan production.
- Semua query transaksi, pos, dan tagihan dibatasi `user_id` akun yang sedang login.

## User personas
- Individu yang ingin melihat saldo total tanpa terikat filter bulan.
- Pengguna yang mengelola tujuan finansial custom dan tagihan rutin.

## Core requirements (static)
- Login/register email-password, verifikasi email, reset password.
- Saldo = pemasukan + investasi - pengeluaran sepanjang waktu.
- Form transaksi adaptif untuk expense, income, investment, dan limit.
- Pos custom tersimpan per user dan memfilter riwayat.
- Batas pengeluaran bulanan serta peringatan overspend bulan sebelumnya.
- Tagihan rutin dengan pengingat tujuh hari sebelum jatuh tempo.

## Implemented (2026-08-11)
- Backend FastAPI/MongoDB dengan auth, JWT, token verification/reset, transaksi, pos, bills, dashboard summary, and alerts.
- UI Expo modern dengan tema emerald/terracotta, IDR formatting, responsive preview, tab navigation, progress tracker, transaction list, custom position modal, bill management, and profile logout.
- Tested API register → verify → login → transaction → dashboard balance/limit, plus preview auth/register navigation and lint checks.
- Added dynamic current date, previous-month overspend logic, latest-limit selection, bill deletion action, and API URL fallback contract.
- Fixed React Web preview crash `destroy is not a function` by wrapping async dashboard loaders inside synchronous `useEffect` callbacks.
- Added period slicer (daily/weekly/monthly), transaction deletion, bill deletion, category budget CRUD, and per-category remaining/usage progress cards.
- Iteration 2 API testing passed budget math, delete ownership isolation, and bill create/delete; missing bill IDs now correctly return 404.

## Prioritized backlog
- P0: Production email delivery monitoring and deep-link verification/reset screens.
- P1: Monthly chart visualization, edit transactions, export CSV, and richer bill recurrence controls.
- P2: Push notifications, biometric unlock, multi-currency support, and shared household budgets.

## Next tasks
1. Add a secure clickable verification/reset link flow for native devices.
2. Add charts and transaction search/filter controls.
3. Add server-side indexes and pagination for large personal ledgers.