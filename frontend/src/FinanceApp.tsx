/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Ionicons } from "@expo/vector-icons";
import { PieChart } from "react-native-gifted-charts";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";

const API = ((Constants.expoConfig?.extra as any)?.EXPO_BACKEND_URL || process.env.EXPO_BACKEND_URL || process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "") + "/api";
const money = (n: number) => `Rp ${Math.round(n || 0).toLocaleString("id-ID")}`;
const dateKey = (d: Date) => d.toISOString().slice(0, 10);
const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const CHART_COLORS = ["#0F5132", "#C85A32", "#8A6A32", "#516A5D", "#0F8C62", "#D23F64", "#94A3B8"];
const kinds: any[] = [
  { key: "expense", label: "Pengeluaran", icon: "arrow-down-circle", color: "#C85A32" },
  { key: "income", label: "Pemasukan", icon: "arrow-up-circle", color: "#0F5132" },
  { key: "investment", label: "Investasi", icon: "trending-up", color: "#8A6A32" },
  { key: "limit", label: "Batas Bulanan", icon: "shield-checkmark", color: "#516A5D" },
];
const FILTERS = [
  { key: "all", label: "Semua" },
  { key: "expense", label: "Pengeluaran" },
  { key: "income", label: "Pemasukan" },
  { key: "investment", label: "Investasi" },
];

async function request(path: string, options: any = {}, token?: string) {
  const res = await fetch(`${API}${path}`, { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || "Terjadi kesalahan");
  return body;
}
const TInput = (props: any) => <TextInput placeholderTextColor="#94A3B8" {...props} />;

async function registerForPush(userId: string) {
  if (Platform.OS === "web" || !Device.isDevice) return;
  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") return;
    const tokenResp = await Notifications.getDevicePushTokenAsync();
    await fetch(`${API}/register-push`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user_id: userId, platform: Platform.OS, device_token: tokenResp.data }) });
  } catch { /* push best-effort */ }
}

function buildReportHtml(name: string, periodLabel: string, rows: any[], budgets: any[], balance: number) {
  const income = rows.filter((x: any) => x.kind === "income" || x.kind === "investment").reduce((a: number, x: any) => a + x.amount, 0);
  const expense = rows.filter((x: any) => x.kind === "expense").reduce((a: number, x: any) => a + x.amount, 0);
  const trRows = rows.map((x: any) => `<tr><td>${x.date}</td><td>${x.category}</td><td>${kinds.find(k => k.key === x.kind)?.label || x.kind}</td><td style="text-align:right;color:${x.kind === "expense" ? "#C85A32" : "#0F5132"}">${x.kind === "expense" ? "-" : "+"}${money(x.amount)}</td><td>${x.note || ""}</td></tr>`).join("");
  const budRows = (budgets || []).map((b: any) => `<tr><td>${b.category}</td><td style="text-align:right">${money(b.spent)}</td><td style="text-align:right">${money(b.amount)}</td></tr>`).join("");
  return `<html><head><meta charset="utf-8"><style>body{font-family:-apple-system,Helvetica,Arial;padding:28px;color:#1E293B}h1{color:#0F5132;margin:0}h2{color:#0F5132;font-size:16px;margin:22px 0 8px;border-bottom:2px solid #E5F1E9;padding-bottom:6px}.meta{color:#64748B;margin-top:4px}.cards{display:flex;gap:12px;margin-top:16px}.card{flex:1;background:#F4F8F5;border-radius:12px;padding:14px}.card .l{color:#64748B;font-size:12px}.card .v{font-size:18px;font-weight:800;margin-top:4px}table{width:100%;border-collapse:collapse;margin-top:8px;font-size:12px}th,td{padding:8px;border-bottom:1px solid #E2E8F0;text-align:left}th{background:#E5F1E9;color:#0F5132}</style></head><body><h1>Laporan Keuangan RupiahPulse</h1><div class="meta">${name} · ${periodLabel}</div><div class="cards"><div class="card"><div class="l">Saldo Total (Kumulatif)</div><div class="v">${money(balance)}</div></div><div class="card"><div class="l">Total Pemasukan</div><div class="v" style="color:#0F5132">${money(income)}</div></div><div class="card"><div class="l">Total Pengeluaran</div><div class="v" style="color:#C85A32">${money(expense)}</div></div></div>${budRows ? `<h2>Anggaran per Pos</h2><table><tr><th>Pos</th><th style="text-align:right">Terpakai</th><th style="text-align:right">Batas</th></tr>${budRows}</table>` : ""}<h2>Riwayat Transaksi Pemasukan &amp; Pengeluaran (${rows.length})</h2><table><tr><th>Tanggal</th><th>Kategori</th><th>Jenis</th><th style="text-align:right">Nominal</th><th>Catatan</th></tr>${trRows || '<tr><td colspan="5">Belum ada transaksi pada periode ini.</td></tr>'}</table></body></html>`;
}

async function doExport(html: string) {
  if (Platform.OS === "web") { await Print.printAsync({ html }); }
  else { const { uri } = await Print.printToFileAsync({ html }); if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Laporan RupiahPulse" }); }
}

function Auth({ onLogin }: any) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      let r;
      if (mode === "register") { r = await request("/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }); Alert.alert("Akun dibuat", r.dev_verification_token ? `Token verifikasi: ${r.dev_verification_token}` : r.message); setMode("verify"); }
      else if (mode === "login") { r = await request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }); await AsyncStorage.setItem("rp_token", r.token); onLogin(r.token, r.user); }
      else if (mode === "verify") { r = await request("/auth/verify", { method: "POST", body: JSON.stringify({ token: code }) }); Alert.alert("Berhasil", r.message); setMode("login"); }
      else if (mode === "forgot") { r = await request("/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }); Alert.alert("Instruksi reset", r.dev_reset_token ? `Token reset: ${r.dev_reset_token}` : r.message); setMode("reset"); }
      else { r = await request("/auth/reset", { method: "POST", body: JSON.stringify({ token: code, password }) }); Alert.alert("Berhasil", r.message); setMode("login"); }
    } catch (e: any) { Alert.alert("Belum berhasil", e.message); } finally { setBusy(false); }
  };
  const title: any = { login: "Selamat datang kembali", register: "Buat akun baru", verify: "Verifikasi email", forgot: "Lupa password", reset: "Password baru" };
  return (
    <SafeAreaView style={s.auth}>
      <View style={s.brand}><View style={s.logo}><Ionicons name="leaf" size={24} color="#FFF" /></View><Text style={s.brandText}>Rupiah<Text style={{ color: "#C85A32" }}>Pulse</Text></Text></View>
      <Text style={s.eyebrow}>KEUANGAN LEBIH TENANG</Text>
      <Text style={s.h1}>{title[mode]}</Text>
      <Text style={s.muted}>Pantau setiap rupiah, tanpa terasa rumit.</Text>
      <View style={s.form}>
        {mode === "register" && <TInput testID="name-input" style={s.input} placeholder="Nama lengkap" value={name} onChangeText={setName} />}
        {mode !== "verify" && mode !== "reset" && <TInput testID="email-input" style={s.input} placeholder="Email" autoCapitalize="none" value={email} onChangeText={setEmail} />}
        {(mode === "login" || mode === "register" || mode === "reset") && <TInput testID="password-input" style={s.input} placeholder="Password (min. 8 karakter)" secureTextEntry value={password} onChangeText={setPassword} />}
        {(mode === "verify" || mode === "reset") && <TInput testID="token-input" style={s.input} placeholder="Token dari email" value={code} onChangeText={setCode} />}
      </View>
      <Pressable testID="auth-submit" style={s.primary} onPress={submit}>{busy ? <ActivityIndicator color="#FFF" /> : <Text style={s.primaryText}>{mode === "login" ? "Masuk" : mode === "register" ? "Daftar sekarang" : mode === "verify" ? "Verifikasi" : mode === "forgot" ? "Kirim instruksi" : "Simpan password"}</Text>}</Pressable>
      <View style={s.authLinks}>
        {mode === "login" && <><Pressable onPress={() => setMode("forgot")}><Text style={s.link}>Lupa password?</Text></Pressable><Pressable onPress={() => setMode("register")}><Text style={s.link}>Belum punya akun? Daftar</Text></Pressable></>}
        {mode !== "login" && <Pressable onPress={() => setMode("login")}><Text style={s.link}>Kembali ke login</Text></Pressable>}
      </View>
    </SafeAreaView>
  );
}

function DatePickerModal({ visible, period, anchor, onClose, onApply }: any) {
  const [year, setYear] = useState(anchor.getFullYear());
  const [month, setMonth] = useState(anchor.getMonth());
  const [day, setDay] = useState(anchor.getDate());
  useEffect(() => { if (visible) { setYear(anchor.getFullYear()); setMonth(anchor.getMonth()); setDay(anchor.getDate()); } }, [visible]);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const apply = () => { const d = new Date(year, month, period === "day" ? Math.min(day, daysInMonth) : 1); onApply(d); onClose(); };
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={s.modal}>
        <View style={s.modalCard}>
          <Text style={s.h2}>Pilih {period === "day" ? "tanggal" : period === "week" ? "minggu" : "bulan"}</Text>
          <View style={s.yearRow}>
            <Pressable testID="picker-year-prev" onPress={() => setYear(year - 1)} style={s.yearBtn}><Ionicons name="chevron-back" size={22} color="#0F5132" /></Pressable>
            <Text style={s.yearText}>{year}</Text>
            <Pressable testID="picker-year-next" onPress={() => setYear(year + 1)} style={s.yearBtn}><Ionicons name="chevron-forward" size={22} color="#0F5132" /></Pressable>
          </View>
          <View style={s.monthGrid}>
            {MONTHS_SHORT.map((m, i) => (
              <Pressable key={m} testID={`picker-month-${i}`} onPress={() => setMonth(i)} style={[s.monthCell, month === i && s.monthCellActive]}>
                <Text style={[s.monthCellText, month === i && s.monthCellTextActive]}>{m}</Text>
              </Pressable>
            ))}
          </View>
          {period === "day" && (
            <ScrollView style={{ maxHeight: 170 }}>
              <View style={s.dayGrid}>
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dd) => (
                  <Pressable key={dd} testID={`picker-day-${dd}`} onPress={() => setDay(dd)} style={[s.dayCell, day === dd && s.dayCellActive]}>
                    <Text style={[s.dayCellText, day === dd && s.monthCellTextActive]}>{dd}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}
          <Pressable testID="picker-apply" style={s.primary} onPress={apply}><Text style={s.primaryText}>Terapkan</Text></Pressable>
          <Pressable onPress={onClose} style={s.cancel}><Text style={s.muted}>Batal</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

function PeriodPicker({ period, setPeriod, anchor, setAnchor, onOpenPicker }: any) {
  const move = (n: number) => { const d = new Date(anchor); if (period === "day") d.setDate(d.getDate() + n); if (period === "week") d.setDate(d.getDate() + n * 7); if (period === "month") d.setMonth(d.getMonth() + n); setAnchor(d); };
  const label = period === "day" ? anchor.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" }) : period === "week" ? `Minggu ${anchor.toLocaleDateString("id-ID", { day: "numeric", month: "short" })}` : `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`;
  return (
    <View style={s.periodBox}>
      <View style={s.periodTabs}>
        {[{ k: "day", t: "Harian" }, { k: "week", t: "Mingguan" }, { k: "month", t: "Bulanan" }].map((x) => (
          <Pressable key={x.k} testID={`period-${x.k}`} onPress={() => setPeriod(x.k)} style={[s.periodTab, period === x.k && s.periodActive]}>
            <Text style={[s.periodText, period === x.k && s.periodActiveText]}>{x.t}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.periodRow}>
        <Pressable testID="period-prev" onPress={() => move(-1)}><Ionicons name="chevron-back" size={23} color="#64748B" /></Pressable>
        <Pressable testID="period-open-picker" onPress={onOpenPicker} style={s.periodLabelBtn}><Text style={s.periodLabel}>{label}</Text><Ionicons name="calendar-outline" size={16} color="#0F5132" /></Pressable>
        <Pressable testID="period-next" onPress={() => move(1)}><Ionicons name="chevron-forward" size={23} color="#64748B" /></Pressable>
      </View>
    </View>
  );
}

function ExpenseDonut({ breakdown, total }: any) {
  if (breakdown.length === 0) return null;
  const top = breakdown.slice(0, 6);
  const rest = breakdown.slice(6).reduce((a: number, x: any) => a + x.amount, 0);
  const rows = rest > 0 ? [...top, { category: "Lainnya", amount: rest }] : top;
  const pieData = rows.map((x: any, i: number) => ({ value: x.amount, color: CHART_COLORS[i % CHART_COLORS.length] }));
  return (
    <View testID="expense-chart" style={s.chartCard}>
      <Text style={s.h3}>Komposisi pengeluaran</Text>
      <Text style={s.hint}>Diurutkan dari pos terbesar</Text>
      <View style={s.chartRow}>
        <PieChart donut radius={72} innerRadius={46} data={pieData} innerCircleColor="#FFF" centerLabelComponent={() => (
          <View style={{ alignItems: "center" }}><Text style={s.chartCenterLabel}>Total</Text><Text style={s.chartCenterValue}>{money(total)}</Text></View>
        )} />
        <View style={{ flex: 1, gap: 8 }}>
          {rows.map((x: any, i: number) => (
            <View key={x.category} style={s.legendRow} testID={`legend-${i}`}>
              <View style={[s.legendDot, { backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }]} />
              <Text style={s.legendName} numberOfLines={1}>{x.category}</Text>
              <Text style={s.legendValue}>{money(x.amount)}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function TxForm({ value, onChange }: any) {
  return (
    <>
      <ScrollView horizontal contentContainerStyle={s.chipRowContent} showsHorizontalScrollIndicator={false} style={s.chipRow}>
        {kinds.map((k) => (
          <Pressable key={k.key} testID={`kind-${k.key}`} onPress={() => onChange({ ...value, kind: k.key })} style={[s.kind, value.kind === k.key && s.kindActive]}>
            <Ionicons name={k.icon} size={20} color={k.color} /><Text style={s.kindText}>{k.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Text style={s.label}>Nominal</Text>
      <TInput testID="tx-amount" style={s.bigInput} placeholder="0" keyboardType="numeric" value={value.amount} onChangeText={(t: string) => onChange({ ...value, amount: t })} />
      <Text style={s.label}>Kategori / Pos</Text>
      <TInput testID="tx-category" style={s.input} value={value.category} onChangeText={(t: string) => onChange({ ...value, category: t })} placeholder="Contoh: Makan" />
      <Text style={s.label}>Catatan</Text>
      <TInput testID="tx-note" style={s.input} value={value.note} onChangeText={(t: string) => onChange({ ...value, note: t })} placeholder="Opsional" />
      <Text style={s.label}>Tanggal (YYYY-MM-DD)</Text>
      <TInput testID="tx-date" style={s.input} value={value.date} onChangeText={(t: string) => onChange({ ...value, date: t })} />
    </>
  );
}

function Dashboard({ token, user, data, load }: any) {
  const [period, setPeriod] = useState("month");
  const [anchor, setAnchor] = useState(new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [editing, setEditing] = useState<any>(null);
  const [editBudget, setEditBudget] = useState<any>(null);
  const [editBudgetAmount, setEditBudgetAmount] = useState("");
  const [exporting, setExporting] = useState(false);

  const filtered = useMemo(() => {
    if (!data) return [];
    const key = dateKey(anchor); const month = monthKey(anchor);
    return data.transactions.filter((x: any) => period === "day" ? x.date === key : period === "month" ? x.date.startsWith(month) : (() => { const d = new Date(x.date); const start = new Date(anchor); start.setDate(start.getDate() - start.getDay()); const end = new Date(start); end.setDate(start.getDate() + 6); return d >= start && d <= end; })());
  }, [data, period, anchor]);

  const visible = useMemo(() => filtered.filter((x: any) => (kindFilter === "all" || x.kind === kindFilter) && (search.trim() === "" || x.category.toLowerCase().includes(search.toLowerCase()) || (x.note || "").toLowerCase().includes(search.toLowerCase()))), [filtered, kindFilter, search]);
  const periodIncome = filtered.filter((x: any) => x.kind === "income" || x.kind === "investment").reduce((a: number, x: any) => a + x.amount, 0);
  const periodExpense = filtered.filter((x: any) => x.kind === "expense").reduce((a: number, x: any) => a + x.amount, 0);
  const breakdown = useMemo(() => {
    const map: any = {};
    filtered.filter((x: any) => x.kind === "expense").forEach((x: any) => { map[x.category] = (map[x.category] || 0) + x.amount; });
    return Object.entries(map).map(([category, amount]) => ({ category, amount: amount as number })).sort((a: any, b: any) => b.amount - a.amount);
  }, [filtered]);

  if (!data) return <View style={s.center}><ActivityIndicator color="#0F5132" /></View>;

  const remove = async (id: string) => { try { await request(`/transactions/${id}`, { method: "DELETE" }, token); load(); } catch (e: any) { Alert.alert("Gagal menghapus", e.message); } };
  const saveBudget = async () => { try { await request("/budgets", { method: "POST", body: JSON.stringify({ category, amount: Number(amount), month: monthKey(new Date()) }) }, token); setBudgetOpen(false); setCategory(""); setAmount(""); load(); } catch (e: any) { Alert.alert("Gagal menyimpan", e.message); } };
  const copyPrevious = async () => { try { const r = await request("/budgets/copy-previous", { method: "POST" }, token); Alert.alert("Selesai", r.copied > 0 ? `${r.copied} batas disalin dari bulan lalu.` : "Tidak ada batas bulan lalu untuk disalin."); load(); } catch (e: any) { Alert.alert("Gagal", e.message); } };
  const saveEdit = async () => {
    try {
      await request(`/transactions/${editing.transaction_id}`, { method: "PUT", body: JSON.stringify({ kind: editing.kind, amount: Number(editing.amount), category: editing.category, note: editing.note, date: editing.date, target_amount: null }) }, token);
      setEditing(null); load();
    } catch (e: any) { Alert.alert("Gagal menyimpan", e.message); }
  };
  const saveEditBudget = async () => {
    try {
      await request("/budgets", { method: "POST", body: JSON.stringify({ category: editBudget.category, amount: Number(editBudgetAmount), month: monthKey(new Date()) }) }, token);
      setEditBudget(null); load();
    } catch (e: any) { Alert.alert("Gagal menyimpan", e.message); }
  };
  const periodLabel = period === "day" ? anchor.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : period === "week" ? `Minggu ${anchor.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}` : `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`;
  const exportPdf = async () => {
    setExporting(true);
    try { await doExport(buildReportHtml(user.name, periodLabel, filtered, data.budgets, data.summary.balance)); }
    catch (e: any) { Alert.alert("Gagal ekspor", e.message); }
    finally { setExporting(false); }
  };

  return (
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <View style={s.topline}>
        <View><Text style={s.eyebrow}>{new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}</Text><Text style={s.h2}>Halo, {user.name.split(" ")[0]} 👋</Text></View>
        <View style={s.avatar}><Text style={s.avatarText}>{user.name[0]}</Text></View>
      </View>
      <View style={s.balanceCard}><Text style={s.cardLabel}>SALDO TOTAL</Text><Text testID="balance" style={s.balance}>{money(data.summary.balance)}</Text><Text style={s.balanceMeta}>Kumulatif sejak transaksi pertama</Text></View>

      <PeriodPicker period={period} setPeriod={setPeriod} anchor={anchor} setAnchor={setAnchor} onOpenPicker={() => setPickerOpen(true)} />
      <DatePickerModal visible={pickerOpen} period={period} anchor={anchor} onClose={() => setPickerOpen(false)} onApply={setAnchor} />

      <View style={s.statRow}>
        <View style={s.stat}><Text style={s.statTitle}>Pemasukan</Text><Text style={s.income}>{money(periodIncome)}</Text></View>
        <View style={s.stat}><Text style={s.statTitle}>Pengeluaran</Text><Text style={s.expense}>{money(periodExpense)}</Text></View>
      </View>

      <ExpenseDonut breakdown={breakdown} total={periodExpense} />

      <View style={s.sectionHead}>
        <View style={{ flex: 1 }}><Text style={s.h3}>Anggaran per pos</Text><Text style={s.hint}>Batas berlaku untuk bulan {monthKey(new Date())} · otomatis kembali kosong tiap bulan baru</Text></View>
        <Pressable testID="add-budget" onPress={() => setBudgetOpen(true)}><Text style={s.link}>+ Tambah</Text></Pressable>
      </View>
      <Pressable testID="copy-previous-budget" onPress={copyPrevious} style={s.copyBtn}><Ionicons name="copy-outline" size={15} color="#0F5132" /><Text style={s.copyText}>Salin batas bulan lalu</Text></Pressable>
      {data.budgets.length > 0 && (
        <View testID="allocation-summary" style={s.allocCard}>
          <View style={s.allocRow}><Text style={s.allocLabel}>Total dialokasikan ke pos</Text><Text style={s.allocValue}>{money(data.summary.allocated_budget)}</Text></View>
          <View style={s.allocDivider} />
          <View style={s.allocRow}><Text style={s.allocLabelStrong}>Sisa saldo kumulatif bebas</Text><Text testID="unallocated-balance" style={[s.allocValueStrong, { color: data.summary.unallocated_balance < 0 ? "#C85A32" : "#0F5132" }]}>{money(data.summary.unallocated_balance)}</Text></View>
        </View>
      )}
      {data.budgets.length === 0 && <Text style={s.muted}>Belum ada batas kategori untuk {monthKey(new Date())}.</Text>}
      {data.budgets.map((b: any) => (
        <View style={s.budget} key={b.budget_id}>
          <View style={s.sectionHead}><Text style={s.txName}>{b.category}</Text><View style={s.budgetHeadRight}><Text style={s.txAmount}>{money(b.remaining)} tersisa</Text><Pressable testID={`edit-budget-${b.budget_id}`} onPress={() => { setEditBudget(b); setEditBudgetAmount(String(b.amount)); }} style={s.rowBtn}><Ionicons name="create-outline" size={18} color="#0F5132" /></Pressable></View></View>
          <View style={s.progressTrack}><View style={[s.progress, { width: `${b.percent}%` }]} /></View>
          <Text style={s.txNote}>{money(b.spent)} dari {money(b.amount)} terpakai</Text>
          <View style={s.balanceAfterBox}><Ionicons name="wallet-outline" size={14} color="#516A5D" /><Text testID={`balance-after-${b.budget_id}`} style={s.balanceAfterText}>Sisa saldo kumulatif setelah pos ini: {money(b.balance_after_budget)}</Text></View>
          <View style={s.budgetActions}>
            <Pressable testID={`edit-budget-link-${b.budget_id}`} onPress={() => { setEditBudget(b); setEditBudgetAmount(String(b.amount)); }}><Text style={s.editText}>Ubah nominal</Text></Pressable>
            <Pressable testID={`delete-budget-${b.budget_id}`} onPress={async () => { await request(`/budgets/${b.budget_id}`, { method: "DELETE" }, token); load(); }}><Text style={s.deleteText}>Hapus batas</Text></Pressable>
          </View>
        </View>
      ))}

      <View style={s.sectionHead}><Text style={s.h3}>Riwayat transaksi</Text><Pressable testID="export-dashboard" onPress={exportPdf} style={s.exportLink}>{exporting ? <ActivityIndicator color="#0F5132" size="small" /> : <><Ionicons name="download-outline" size={16} color="#0F5132" /><Text style={s.link}>Ekspor PDF</Text></>}</Pressable></View>
      <Text style={s.hint}>Ekspor berisi pemasukan &amp; pengeluaran periode: {periodLabel}</Text>
      <View style={s.searchBox}><Ionicons name="search" size={18} color="#94A3B8" /><TInput testID="search-input" style={s.searchInput} placeholder="Cari kategori atau catatan..." value={search} onChangeText={setSearch} />{search !== "" && <Pressable testID="search-clear" onPress={() => setSearch("")}><Ionicons name="close-circle" size={18} color="#94A3B8" /></Pressable>}</View>
      <ScrollView horizontal contentContainerStyle={s.chipRowContent} showsHorizontalScrollIndicator={false} style={s.chipRow}>
        {FILTERS.map((f) => (
          <Pressable key={f.key} testID={`filter-${f.key}`} onPress={() => setKindFilter(f.key)} style={[s.filterChip, kindFilter === f.key && s.filterChipActive]}>
            <Text style={[s.filterChipText, kindFilter === f.key && s.filterChipTextActive]}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {visible.length === 0 && <Text style={s.muted}>Tidak ada transaksi yang cocok.</Text>}
      {visible.map((x: any) => (
        <View key={x.transaction_id} style={s.transaction}>
          <View style={s.txIcon}><Ionicons name={x.kind === "expense" ? "arrow-down" : "arrow-up"} size={18} color={x.kind === "expense" ? "#C85A32" : "#0F5132"} /></View>
          <View style={{ flex: 1 }}><Text style={s.txName}>{x.category}</Text><Text style={s.txNote}>{x.note || x.date}</Text></View>
          <Text style={[s.txAmount, { color: x.kind === "expense" ? "#C85A32" : "#0F5132" }]}>{x.kind === "expense" ? "-" : "+"}{money(x.amount)}</Text>
          <Pressable testID={`edit-transaction-${x.transaction_id}`} onPress={() => setEditing({ ...x, amount: String(x.amount) })} style={s.rowBtn}><Ionicons name="create-outline" size={19} color="#0F5132" /></Pressable>
          <Pressable testID={`delete-transaction-${x.transaction_id}`} onPress={() => remove(x.transaction_id)} style={s.rowBtn}><Ionicons name="trash-outline" size={19} color="#C85A32" /></Pressable>
        </View>
      ))}

      <Modal transparent visible={budgetOpen} animationType="fade" onRequestClose={() => setBudgetOpen(false)}>
        <View style={s.modal}><View style={s.modalCard}>
          <Text style={s.h2}>Batas pengeluaran per pos</Text>
          <Text style={s.muted}>Contoh: Makan, Transportasi, atau Dana Liburan.</Text>
          <TInput testID="budget-category" style={s.input} placeholder="Nama kategori / pos" value={category} onChangeText={setCategory} />
          <TInput testID="budget-amount" style={s.input} placeholder="Nominal batas" keyboardType="numeric" value={amount} onChangeText={setAmount} />
          <View style={s.previewBox}><Text style={s.previewLabel}>Sisa saldo kumulatif setelah pos ini</Text><Text testID="budget-preview" style={[s.previewValue, { color: (data.summary.balance - Number(amount || 0)) < 0 ? "#C85A32" : "#0F5132" }]}>{money(data.summary.balance - Number(amount || 0))}</Text><Text style={s.previewMeta}>Dari saldo kumulatif {money(data.summary.balance)}</Text></View>
          <Pressable testID="budget-save" style={s.primary} onPress={saveBudget}><Text style={s.primaryText}>Simpan batas</Text></Pressable>
          <Pressable onPress={() => setBudgetOpen(false)} style={s.cancel}><Text style={s.muted}>Batal</Text></Pressable>
        </View></View>
      </Modal>

      <Modal transparent visible={!!editBudget} animationType="fade" onRequestClose={() => setEditBudget(null)}>
        <View style={s.modal}><View style={s.modalCard}>
          <Text style={s.h2}>Ubah batas {editBudget?.category}</Text>
          <Text style={s.muted}>Perbarui nominal batas tanpa menghapus lalu membuat ulang.</Text>
          <TInput testID="edit-budget-amount" style={s.input} placeholder="Nominal batas" keyboardType="numeric" value={editBudgetAmount} onChangeText={setEditBudgetAmount} />
          <View style={s.previewBox}><Text style={s.previewLabel}>Sisa saldo kumulatif setelah pos ini</Text><Text testID="edit-budget-preview" style={[s.previewValue, { color: (data.summary.balance - Number(editBudgetAmount || 0)) < 0 ? "#C85A32" : "#0F5132" }]}>{money(data.summary.balance - Number(editBudgetAmount || 0))}</Text></View>
          <Pressable testID="edit-budget-save" style={s.primary} onPress={saveEditBudget}><Text style={s.primaryText}>Simpan perubahan</Text></Pressable>
          <Pressable onPress={() => setEditBudget(null)} style={s.cancel}><Text style={s.muted}>Batal</Text></Pressable>
        </View></View>
      </Modal>

      <Modal transparent visible={!!editing} animationType="fade" onRequestClose={() => setEditing(null)}>
        <View style={s.modal}><ScrollView contentContainerStyle={{ justifyContent: "center", flexGrow: 1 }}><View style={s.modalCard}>
          <Text style={s.h2}>Edit transaksi</Text>
          {editing && <TxForm value={editing} onChange={setEditing} />}
          <Pressable testID="edit-save" style={s.primary} onPress={saveEdit}><Text style={s.primaryText}>Simpan perubahan</Text></Pressable>
          <Pressable onPress={() => setEditing(null)} style={s.cancel}><Text style={s.muted}>Batal</Text></Pressable>
        </View></ScrollView></View>
      </Modal>
    </ScrollView>
  );
}

function InputScreen({ token, positions, onSaved }: any) {
  const [form, setForm] = useState({ kind: "expense", amount: "", category: positions[0] || "Umum", note: "", date: dateKey(new Date()) });
  const save = async () => {
    try {
      await request("/transactions", { method: "POST", body: JSON.stringify({ kind: form.kind, amount: Number(form.amount), category: form.category, note: form.note, date: form.date, target_amount: null }) }, token);
      Alert.alert("Tersimpan", "Transaksi berhasil dicatat."); setForm({ ...form, amount: "", note: "" }); onSaved();
    } catch (e: any) { Alert.alert("Belum berhasil", e.message); }
  };
  return (
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <Text style={s.eyebrow}>CATAT SEKARANG</Text>
      <Text style={s.h1}>Transaksi baru</Text>
      <Text style={s.muted}>Pilih kategori atau buat nama posmu sendiri.</Text>
      <TxForm value={form} onChange={setForm} />
      <Pressable testID="save-transaction" style={s.primary} onPress={save}><Text style={s.primaryText}>Simpan transaksi</Text></Pressable>
    </ScrollView>
  );
}

function Bills({ token, data, reload }: any) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("");
  const save = async () => { try { await request("/bills", { method: "POST", body: JSON.stringify({ name, amount: Number(amount), due_day: Number(day) }) }, token); setName(""); setAmount(""); setDay(""); reload(); } catch (e: any) { Alert.alert("Belum berhasil", e.message); } };
  return (
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <Text style={s.eyebrow}>PENGINGAT RUTIN</Text>
      <Text style={s.h1}>Tagihan</Text>
      <Text style={s.muted}>Tanggal yang dipilih adalah tanggal jatuh tempo. Notifikasi muncul 7 & 3 hari sebelumnya.</Text>
      <View style={s.billForm}>
        <TInput testID="bill-name" style={s.input} placeholder="Nama tagihan" value={name} onChangeText={setName} />
        <TInput testID="bill-amount" style={s.input} placeholder="Nominal" keyboardType="numeric" value={amount} onChangeText={setAmount} />
        <TInput testID="bill-day" style={s.input} placeholder="Tanggal jatuh tempo (1-31)" keyboardType="numeric" value={day} onChangeText={setDay} />
        <Pressable testID="save-bill" style={s.primary} onPress={save}><Text style={s.primaryText}>Tambah pengingat</Text></Pressable>
      </View>
      {data?.bills?.map((b: any) => (
        <View style={s.bill} key={b.bill_id}>
          <Ionicons name="calendar-outline" size={22} color="#0F5132" />
          <View style={{ flex: 1 }}><Text style={s.txName}>{b.name}</Text><Text style={s.txNote}>Jatuh tempo tgl {b.due_day} · {money(b.amount)}</Text></View>
          <Pressable testID={`delete-bill-${b.bill_id}`} onPress={async () => { await request(`/bills/${b.bill_id}`, { method: "DELETE" }, token); reload(); }}><Ionicons name="trash-outline" size={20} color="#C85A32" /></Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

function Profile({ user, data, logout }: any) {
  const [busy, setBusy] = useState(false);
  const exportPdf = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const month = monthKey(new Date());
      const rows = data.transactions.filter((x: any) => x.date.startsWith(month));
      const label = `${MONTHS[new Date().getMonth()]} ${new Date().getFullYear()}`;
      await doExport(buildReportHtml(user.name, label, rows, data.budgets, data.summary.balance));
    } catch (e: any) { Alert.alert("Gagal ekspor", e.message); } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={s.scroll}>
      <Text style={s.eyebrow}>AKUNMU</Text>
      <Text style={s.h1}>Profil</Text>
      <View style={s.profile}><View style={s.avatarLarge}><Text style={s.avatarText}>{user.name[0]}</Text></View><Text style={s.h2}>{user.name}</Text><Text style={s.muted}>{user.email}</Text></View>
      <Pressable testID="export-report" style={s.reportBtn} onPress={exportPdf} disabled={busy}>
        {busy ? <ActivityIndicator color="#0F5132" /> : <><Ionicons name="document-text-outline" size={20} color="#0F5132" /><View style={{ flex: 1 }}><Text style={s.reportTitle}>Ekspor laporan bulan ini (PDF)</Text><Text style={s.reportMeta}>Ringkasan saldo, anggaran & transaksi</Text></View><Ionicons name="download-outline" size={20} color="#0F5132" /></>}
      </Pressable>
      <View style={s.info}><Ionicons name="shield-checkmark-outline" size={22} color="#0F5132" /><Text style={s.infoText}>Data kamu terisolasi dan hanya bisa diakses oleh akun ini.</Text></View>
      <Pressable testID="logout" onPress={logout} style={s.outline}><Text style={s.outlineText}>Keluar dari akun</Text></Pressable>
    </ScrollView>
  );
}

export default function FinanceApp() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  const [tab, setTab] = useState("Dashboard");
  const [data, setData] = useState<any>(null);
  const logout = async () => { await AsyncStorage.removeItem("rp_token"); setToken(null); setUser(null); setData(null); };
  const load = () => token && request("/dashboard", {}, token).then(setData).catch(logout);
  useEffect(() => { AsyncStorage.getItem("rp_token").then((t) => { if (t) { setToken(t); request("/me", {}, t).then(setUser).catch(logout); } }); }, []);
  useEffect(() => { load(); }, [token]);
  useEffect(() => { if (user?.user_id) registerForPush(user.user_id); }, [user?.user_id]);

  if (!token || !user) return <Auth onLogin={(t: string, u: any) => { setToken(t); setUser(u); }} />;
  return (
    <SafeAreaView style={s.app}>
      <View style={{ flex: 1 }}>
        {tab === "Dashboard" && <Dashboard token={token} user={user} data={data} load={load} />}
        {tab === "Input" && <InputScreen token={token} positions={data?.positions || []} onSaved={load} />}
        {tab === "Tagihan" && <Bills token={token} data={data} reload={load} />}
        {tab === "Profil" && <Profile user={user} data={data} logout={logout} />}
      </View>
      <View style={s.nav}>
        {[{ n: "Dashboard", i: "grid-outline" }, { n: "Input", i: "add-circle-outline" }, { n: "Tagihan", i: "calendar-outline" }, { n: "Profil", i: "person-outline" }].map((x) => (
          <Pressable testID={`tab-${x.n}`} key={x.n} onPress={() => setTab(x.n)} style={s.navItem}>
            <Ionicons name={x.i as any} size={22} color={tab === x.n ? "#0F5132" : "#94A3B8"} />
            <Text style={[s.navText, tab === x.n && { color: "#0F5132" }]}>{x.n}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: "#F8FAF9" },
  auth: { flex: 1, backgroundColor: "#F8FAF9", padding: 28, justifyContent: "center" },
  brand: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 48 },
  logo: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#0F5132", alignItems: "center", justifyContent: "center" },
  brandText: { fontSize: 24, fontWeight: "800", color: "#1E293B" },
  scroll: { padding: 24, paddingBottom: 120, gap: 10 },
  eyebrow: { color: "#8A6A32", fontSize: 11, letterSpacing: 1.5, fontWeight: "800" },
  h1: { fontSize: 32, fontWeight: "800", color: "#1E293B", marginTop: 8 },
  h2: { fontSize: 22, fontWeight: "800", color: "#1E293B" },
  h3: { fontSize: 17, fontWeight: "800", color: "#1E293B" },
  muted: { color: "#64748B", fontSize: 14, lineHeight: 21 },
  form: { gap: 12, marginVertical: 24 },
  input: { backgroundColor: "#FFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 14, paddingHorizontal: 16, paddingVertical: 15, fontSize: 15, color: "#1E293B" },
  bigInput: { backgroundColor: "#FFF", borderBottomWidth: 2, borderColor: "#0F5132", paddingVertical: 10, fontSize: 38, fontWeight: "800", color: "#1E293B" },
  primary: { backgroundColor: "#0F5132", borderRadius: 14, minHeight: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, marginTop: 12 },
  primaryText: { color: "#FFF", fontWeight: "800", fontSize: 15 },
  link: { color: "#0F5132", fontWeight: "700", padding: 10 },
  authLinks: { alignItems: "center", marginTop: 16 },
  topline: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 18 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#E5F1E9", alignItems: "center", justifyContent: "center" },
  avatarLarge: { width: 72, height: 72, borderRadius: 36, backgroundColor: "#E5F1E9", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  avatarText: { color: "#0F5132", fontWeight: "800", fontSize: 20 },
  balanceCard: { backgroundColor: "#0F5132", borderRadius: 22, padding: 24, marginBottom: 16 },
  cardLabel: { color: "#B5D3BE", fontSize: 11, letterSpacing: 1.5, fontWeight: "800" },
  balance: { color: "#FFF", fontSize: 30, fontWeight: "800", marginVertical: 12 },
  balanceMeta: { color: "#D7E9DC", fontSize: 12 },
  periodBox: { backgroundColor: "#FFF", borderRadius: 18, padding: 8, marginBottom: 14 },
  periodTabs: { flexDirection: "row", backgroundColor: "#F1F5F9", borderRadius: 13, padding: 4 },
  periodTab: { flex: 1, paddingVertical: 12, alignItems: "center", borderRadius: 10 },
  periodActive: { backgroundColor: "#FFF" },
  periodText: { color: "#64748B", fontWeight: "700" },
  periodActiveText: { color: "#1E293B" },
  periodRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 12 },
  periodLabelBtn: { flexDirection: "row", alignItems: "center", gap: 6 },
  periodLabel: { color: "#1E293B", fontWeight: "800", fontSize: 16 },
  yearRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  yearBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: "#E5F1E9", alignItems: "center", justifyContent: "center" },
  yearText: { fontSize: 20, fontWeight: "800", color: "#1E293B" },
  monthGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  monthCell: { width: "22%", flexGrow: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#F1F5F9", alignItems: "center" },
  monthCellActive: { backgroundColor: "#0F5132" },
  monthCellText: { color: "#1E293B", fontWeight: "700", fontSize: 13 },
  monthCellTextActive: { color: "#FFF" },
  dayGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  dayCell: { width: 40, height: 40, borderRadius: 10, backgroundColor: "#F1F5F9", alignItems: "center", justifyContent: "center" },
  dayCellActive: { backgroundColor: "#0F5132" },
  dayCellText: { color: "#1E293B", fontWeight: "700", fontSize: 13 },
  statRow: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, backgroundColor: "#FFF", borderRadius: 16, padding: 16 },
  statTitle: { color: "#64748B", fontSize: 13 },
  income: { color: "#0F8C62", fontSize: 17, fontWeight: "800", marginTop: 8 },
  expense: { color: "#D23F64", fontSize: 17, fontWeight: "800", marginTop: 8 },
  chartCard: { backgroundColor: "#FFF", borderRadius: 18, padding: 16, marginTop: 14 },
  chartRow: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12 },
  chartCenterLabel: { color: "#94A3B8", fontSize: 10, fontWeight: "700" },
  chartCenterValue: { color: "#1E293B", fontSize: 12, fontWeight: "800" },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendDot: { width: 12, height: 12, borderRadius: 4 },
  legendName: { flex: 1, color: "#1E293B", fontSize: 13, fontWeight: "600" },
  legendValue: { color: "#64748B", fontSize: 12, fontWeight: "700" },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18, marginBottom: 6 },
  hint: { color: "#94A3B8", fontSize: 11, marginTop: 3, lineHeight: 15 },
  progressTrack: { height: 9, backgroundColor: "#E2E8F0", borderRadius: 8, overflow: "hidden" },
  progress: { height: "100%", backgroundColor: "#C85A32", borderRadius: 8 },
  budget: { backgroundColor: "#FFF", borderRadius: 16, padding: 15, marginTop: 8 },
  budgetHeadRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  budgetActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  editText: { color: "#0F5132", fontWeight: "700", fontSize: 12 },
  exportLink: { flexDirection: "row", alignItems: "center", gap: 4 },
  allocCard: { backgroundColor: "#E5F1E9", borderRadius: 16, padding: 16, marginTop: 8 },
  allocRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  allocLabel: { color: "#516A5D", fontSize: 13, fontWeight: "600" },
  allocValue: { color: "#0F5132", fontSize: 14, fontWeight: "700" },
  allocLabelStrong: { color: "#0F5132", fontSize: 14, fontWeight: "800" },
  allocValueStrong: { color: "#0F5132", fontSize: 18, fontWeight: "800" },
  allocDivider: { height: 1, backgroundColor: "#C7DFCF", marginVertical: 10 },
  copyBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: "#B5D3BE", borderRadius: 12, paddingVertical: 10, marginTop: 8 },
  copyText: { color: "#0F5132", fontWeight: "700", fontSize: 13 },
  balanceAfterBox: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#F4F8F5", borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginTop: 10 },
  balanceAfterText: { flex: 1, color: "#516A5D", fontSize: 12, fontWeight: "600" },
  previewBox: { backgroundColor: "#F4F8F5", borderRadius: 14, padding: 14, marginTop: 4 },
  previewLabel: { color: "#516A5D", fontSize: 12, fontWeight: "700" },
  previewValue: { fontSize: 22, fontWeight: "800", marginTop: 4 },
  previewMeta: { color: "#94A3B8", fontSize: 11, marginTop: 2 },
  txName: { color: "#1E293B", fontWeight: "700", fontSize: 14 },
  txNote: { color: "#94A3B8", fontSize: 12, marginTop: 3 },
  txAmount: { color: "#1E293B", fontWeight: "800", fontSize: 13 },
  deleteText: { color: "#C85A32", fontWeight: "700", fontSize: 12, marginTop: 8 },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 14, paddingHorizontal: 14, marginTop: 4 },
  searchInput: { flex: 1, paddingVertical: 13, fontSize: 14, color: "#1E293B" },
  chipRow: { marginTop: 8, flexGrow: 0 },
  chipRowContent: { gap: 8, paddingRight: 8 },
  filterChip: { flexShrink: 0, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#E2E8F0", alignItems: "center", justifyContent: "center" },
  filterChipActive: { backgroundColor: "#0F5132", borderColor: "#0F5132" },
  filterChipText: { color: "#64748B", fontWeight: "700", fontSize: 13 },
  filterChipTextActive: { color: "#FFF" },
  transaction: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#FFF", borderRadius: 16, padding: 13, marginTop: 8 },
  txIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: "#FBEDE8", alignItems: "center", justifyContent: "center" },
  rowBtn: { padding: 6 },
  label: { color: "#64748B", fontWeight: "700", fontSize: 13, marginTop: 18 },
  kind: { flexShrink: 0, minHeight: 72, width: 116, borderRadius: 16, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFF", padding: 12, justifyContent: "space-between" },
  kindActive: { borderColor: "#0F5132", backgroundColor: "#F4F8F5" },
  kindText: { color: "#1E293B", fontSize: 12, fontWeight: "700" },
  nav: { height: 78, borderTopWidth: 1, borderTopColor: "#E2E8F0", backgroundColor: "#FFF", flexDirection: "row", justifyContent: "space-around", paddingTop: 10 },
  navItem: { alignItems: "center", minWidth: 64 },
  navText: { color: "#94A3B8", fontSize: 11, marginTop: 4, fontWeight: "700" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  modal: { flex: 1, backgroundColor: "rgba(15,81,50,.35)", justifyContent: "center", padding: 24 },
  modalCard: { backgroundColor: "#FFF", borderRadius: 22, padding: 24, gap: 10 },
  cancel: { alignItems: "center", padding: 14 },
  billForm: { marginTop: 22, gap: 8 },
  bill: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#FFF", borderRadius: 16, padding: 14, marginTop: 8 },
  profile: { alignItems: "center", marginVertical: 28 },
  reportBtn: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#E5F1E9", borderRadius: 16, padding: 16, minHeight: 60 },
  reportTitle: { color: "#0F5132", fontWeight: "800", fontSize: 14 },
  reportMeta: { color: "#516A5D", fontSize: 12, marginTop: 2 },
  info: { flexDirection: "row", gap: 12, backgroundColor: "#F1F5F9", padding: 16, borderRadius: 16, alignItems: "center", marginTop: 12 },
  infoText: { flex: 1, color: "#516A5D", lineHeight: 20 },
  outline: { borderWidth: 1, borderColor: "#C85A32", minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 24 },
  outlineText: { color: "#C85A32", fontWeight: "800" },
});
