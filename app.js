import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
const CATEGORIES = {
  expense: [
    "ค่าเดินทาง",
    "ค่าอาหาร",
    "ค่ายา",
    "ค่าของใช้ส่วนตัว",
    "ค่าเติมเกม",
    "จิปาถะ"
  ],
  income: [
    "เงินเดือน",
    "ค่าจ้าง",
    "เงินจากที่บ้าน",
    "เงินจากการขายของ"
  ]
};

const DEFAULT_COLORS = {
  "ค่าเดินทาง": "#f59e0b",
  "ค่าอาหาร": "#ef4444",
  "ค่ายา": "#10b981",
  "ค่าของใช้ส่วนตัว": "#3b82f6",
  "ค่าเติมเกม": "#8b5cf6",
  "จิปาถะ": "#64748b",
  "เงินเดือน": "#16a34a",
  "ค่าจ้าง": "#22c55e",
  "เงินจากที่บ้าน": "#0ea5e9",
  "เงินจากการขายของ": "#eab308"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

// State
let currentUser = null;
let unsubTx = null;
let unsubColors = null;
let allTransactions = [];
let categoryColors = { ...DEFAULT_COLORS };
let selectedMonth = getTodayBangkok().slice(0, 7); // "YYYY-MM"
let chartInstance = null;

// Modal drill-down state
let modalCategory = null; // null = ทั้งหมด, string = เฉพาะหมวด
let modalEditMode = false;

// DOM Elements
const authView = document.getElementById("authView");
const appView = document.getElementById("appView");
const googleLoginBtn = document.getElementById("googleLoginBtn");
const authError = document.getElementById("authError");
const logoutBtn = document.getElementById("logoutBtn");
const userEmail = document.getElementById("userEmail");

const monthLabel = document.getElementById("monthLabel");
const prevMonthBtn = document.getElementById("prevMonthBtn");
const nextMonthBtn = document.getElementById("nextMonthBtn");

const netBalanceText = document.getElementById("netBalanceText");
const carryOverText = document.getElementById("carryOverText");
const monthIncomeText = document.getElementById("monthIncomeText");
const monthExpenseText = document.getElementById("monthExpenseText");
const txCountText = document.getElementById("txCountText");

const expenseCanvas = document.getElementById("expenseChart");
const chartEmpty = document.getElementById("chartEmpty");
const categoryLegend = document.getElementById("categoryLegend");
const mainTxList = document.getElementById("mainTxList");
const openAllTxBtn = document.getElementById("openAllTxBtn");
const openAddBtn = document.getElementById("openAddBtn");

// List Modal
const listModal = document.getElementById("listModal");
const modalTitle = document.getElementById("modalTitle");
const modalSubtitle = document.getElementById("modalSubtitle");
const toggleEditModeBtn = document.getElementById("toggleEditModeBtn");
const closeListModalBtn = document.getElementById("closeListModalBtn");
const modalDateFilter = document.getElementById("modalDateFilter");
const clearModalDateBtn = document.getElementById("clearModalDateBtn");
const editHint = document.getElementById("editHint");
const modalTxList = document.getElementById("modalTxList");

// Form Modal
const formModal = document.getElementById("formModal");
const formTitle = document.getElementById("formTitle");
const closeFormModalBtn = document.getElementById("closeFormModalBtn");
const cancelFormBtn = document.getElementById("cancelFormBtn");
const txForm = document.getElementById("txForm");
const txIdInput = document.getElementById("txIdInput");
const txTitleInput = document.getElementById("txTitleInput");
const txAmountInput = document.getElementById("txAmountInput");
const txDateInput = document.getElementById("txDateInput");
const txTypeInput = document.getElementById("txTypeInput");
const txCategoryInput = document.getElementById("txCategoryInput");
const txNoteInput = document.getElementById("txNoteInput");
const deleteTxBtn = document.getElementById("deleteTxBtn");

// Helpers
function getTodayBangkok() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year").value;
  const m = parts.find((p) => p.type === "month").value;
  const d = parts.find((p) => p.type === "day").value;
  return `${y}-${m}-${d}`;
}

function formatMonthThai(ym) {
  const [y, m] = ym.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat("th-TH", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(date);
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMoney(num) {
  return `${Number(num || 0).toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })} ฿`;
}

function populateCategories(type, selectedCat = null) {
  const list = CATEGORIES[type] || CATEGORIES.expense;
  txCategoryInput.innerHTML = list
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join("");
  if (selectedCat && list.includes(selectedCat)) {
    txCategoryInput.value = selectedCat;
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Auth
googleLoginBtn.addEventListener("click", async () => {
  authError.hidden = true;
  try {
    await setPersistence(auth, browserLocalPersistence);
    await signInWithPopup(auth, provider);
  } catch (err) {
    authError.textContent = err.message || "เข้าสู่ระบบไม่สำเร็จ";
    authError.hidden = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  await signOut(auth);
});

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (unsubTx) unsubTx();
  if (unsubColors) unsubColors();

  if (!user) {
    authView.hidden = false;
    appView.hidden = true;
    allTransactions = [];
    return;
  }

  authView.hidden = true;
  appView.hidden = false;
  userEmail.textContent = user.email || "";

  const txCol = collection(db, "users", user.uid, "transactions");
  const qTx = query(txCol, orderBy("txDate", "desc"));
  unsubTx = onSnapshot(qTx, (snap) => {
    allTransactions = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    allTransactions.sort((a, b) => {
      if (a.txDate !== b.txDate) return b.txDate.localeCompare(a.txDate);
      const ta = a.createdAt?.toMillis?.() || 0;
      const tb = b.createdAt?.toMillis?.() || 0;
      return tb - ta;
    });
    renderDashboard();
    if (!listModal.hidden) renderModalList();
  });

  const colorDoc = doc(db, "users", user.uid, "settings", "categories");
  unsubColors = onSnapshot(colorDoc, (snap) => {
    const saved = snap.data()?.colors || {};
    categoryColors = { ...DEFAULT_COLORS, ...saved };
    renderDashboard();
  });
});

// Month navigation
prevMonthBtn.addEventListener("click", () => {
  selectedMonth = shiftMonth(selectedMonth, -1);
  renderDashboard();
});

nextMonthBtn.addEventListener("click", () => {
  selectedMonth = shiftMonth(selectedMonth, 1);
  renderDashboard();
});

// Calculations (opening balance = 0)
function computeMonthStats(ym) {
  const monthStart = `${ym}-01`;
  let carryOver = 0;
  let monthIncome = 0;
  let monthExpense = 0;
  const monthTx = [];
  const expenseByCat = {};

  for (const tx of allTransactions) {
    const amt = Number(tx.amount) || 0;
    if (tx.txDate < monthStart) {
      carryOver += tx.type === "income" ? amt : -amt;
    } else if (tx.txDate.startsWith(ym)) {
      monthTx.push(tx);
      if (tx.type === "income") {
        monthIncome += amt;
      } else {
        monthExpense += amt;
        expenseByCat[tx.category] = (expenseByCat[tx.category] || 0) + amt;
      }
    }
  }

  return {
    carryOver,
    monthIncome,
    monthExpense,
    netBalance: carryOver + monthIncome - monthExpense,
    monthTx,
    expenseByCat
  };
}

function renderDashboard() {
  monthLabel.textContent = formatMonthThai(selectedMonth);
  const stats = computeMonthStats(selectedMonth);

  netBalanceText.textContent = formatMoney(stats.netBalance);
  carryOverText.textContent = formatMoney(stats.carryOver);
  monthIncomeText.textContent = formatMoney(stats.monthIncome);
  monthExpenseText.textContent = formatMoney(stats.monthExpense);
  txCountText.textContent = `${stats.monthTx.length} รายการ`;

  renderChartAndLegend(stats.expenseByCat, stats.monthExpense);

  mainTxList.innerHTML = stats.monthTx.length
    ? stats.monthTx.map((tx) => renderTxRow(tx, false)).join("")
    : `<li class="muted">ยังไม่มีรายการในเดือนนี้</li>`;
}

function renderChartAndLegend(expenseByCat, totalExpense) {
  const entries = Object.entries(expenseByCat).sort((a, b) => b[1] - a[1]);

  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }

  if (!entries.length) {
    chartEmpty.hidden = false;
    categoryLegend.innerHTML = `<div class="muted">ไม่มีข้อมูลรายจ่ายสำหรับสรุปสัดส่วน</div>`;
    return;
  }

  chartEmpty.hidden = true;
  const labels = entries.map(([cat]) => cat);
  const values = entries.map(([, amt]) => amt);
  const colors = labels.map((cat) => categoryColors[cat] || "#64748b");

  chartInstance = new Chart(expenseCanvas, {
    type: "doughnut",
    data: {
      labels,
      datasets: [{ data: values, backgroundColor: colors, borderWidth: 1 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false }
      },
      onClick: () => openListModal(null)
    }
  });

  categoryLegend.innerHTML = entries
    .map(([cat, amt]) => {
      const pct = totalExpense ? ((amt / totalExpense) * 100).toFixed(1) : "0.0";
      const color = categoryColors[cat] || "#64748b";
      return `
        <div class="legend-row" data-category="${escapeHtml(cat)}">
          <div class="legend-left">
            <span class="legend-dot" style="background:${color}"></span>
            <span>${escapeHtml(cat)}</span>
          </div>
          <div class="legend-meta">
            <span class="muted">${pct}%</span>
            <strong>${formatMoney(amt)}</strong>
            <input
              class="color-input"
              type="color"
              value="${color}"
              data-color-cat="${escapeHtml(cat)}"
              title="เปลี่ยนสีหมวดหมู่"
            />
          </div>
        </div>
      `;
    })
    .join("");

  categoryLegend.querySelectorAll(".legend-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.matches(".color-input")) return;
      openListModal(row.dataset.category);
    });
  });

  categoryLegend.querySelectorAll(".color-input").forEach((input) => {
    input.addEventListener("input", async (e) => {
      const cat = e.target.dataset.colorCat;
      const newColor = e.target.value;
      categoryColors[cat] = newColor;
      renderDashboard();
      if (currentUser) {
        const ref = doc(db, "users", currentUser.uid, "settings", "categories");
        await setDoc(ref, { colors: { [cat]: newColor } }, { merge: true });
      }
    });
  });
}

function renderTxRow(tx, editable) {
  const sign = tx.type === "income" ? "+" : "-";
  const cls = tx.type === "income" ? "text-income" : "text-expense";
  const notePart = tx.note ? ` · ${escapeHtml(tx.note)}` : "";
  return `
    <li class="tx-item ${editable ? "editable" : ""}" data-tx-id="${tx.id}">
      <div class="tx-main">
        <div class="tx-title">${escapeHtml(tx.title)}</div>
        <div class="tx-sub">${tx.txDate} · ${escapeHtml(tx.category)}${notePart}</div>
      </div>
      <div class="tx-amount ${cls}">${sign}${formatMoney(tx.amount)}</div>
    </li>
  `;
}

// List Modal (Drill-down)
openAllTxBtn.addEventListener("click", () => openListModal(null));
expenseCanvas.addEventListener("click", () => {
  if (!chartInstance) openListModal(null);
});

function openListModal(category) {
  modalCategory = category;
  modalEditMode = false;
  modalDateFilter.value = "";
  toggleEditModeBtn.textContent = "แก้ไข";
  editHint.hidden = true;
  listModal.hidden = false;
  renderModalList();
}

closeListModalBtn.addEventListener("click", () => {
  listModal.hidden = true;
});

modalDateFilter.addEventListener("change", renderModalList);
clearModalDateBtn.addEventListener("click", () => {
  modalDateFilter.value = "";
  renderModalList();
});

toggleEditModeBtn.addEventListener("click", () => {
  modalEditMode = !modalEditMode;
  toggleEditModeBtn.textContent = modalEditMode ? "เสร็จสิ้น" : "แก้ไข";
  editHint.hidden = !modalEditMode;
  renderModalList();
});

function renderModalList() {
  const dateFilter = modalDateFilter.value;
  const filtered = allTransactions.filter((tx) => {
    const matchMonth = dateFilter
      ? tx.txDate === dateFilter
      : tx.txDate.startsWith(selectedMonth);
    const matchCat = !modalCategory || tx.category === modalCategory;
    return matchMonth && matchCat;
  });

  const sum = filtered.reduce(
    (acc, tx) => acc + (tx.type === "income" ? Number(tx.amount) : -Number(tx.amount)),
    0
  );

  modalTitle.textContent = modalCategory ? `หมวด: ${modalCategory}` : "รายการทั้งหมด";
  modalSubtitle.textContent = `${dateFilter || formatMonthThai(selectedMonth)} · ${filtered.length} รายการ · สุทธิ ${formatMoney(sum)}`;

  modalTxList.innerHTML = filtered.length
    ? filtered.map((tx) => renderTxRow(tx, modalEditMode)).join("")
    : `<li class="muted">ไม่พบรายการตามเงื่อนไขที่เลือก</li>`;

  if (modalEditMode) {
    modalTxList.querySelectorAll(".tx-item").forEach((li) => {
      li.addEventListener("click", () => openEditForm(li.dataset.txId));
    });
  }
}

// Add / Edit Form Modal
openAddBtn.addEventListener("click", () => {
  txIdInput.value = "";
  formTitle.textContent = "เพิ่มรายการใหม่";
  txTitleInput.value = "";
  txAmountInput.value = "";
  txDateInput.value = getTodayBangkok();
  txTypeInput.value = "expense";
  populateCategories("expense");
  txNoteInput.value = "";
  deleteTxBtn.hidden = true;
  formModal.hidden = false;
});

function openEditForm(txId) {
  const tx = allTransactions.find((t) => t.id === txId);
  if (!tx) return;
  txIdInput.value = tx.id;
  formTitle.textContent = "แก้ไขรายการ";
  txTitleInput.value = tx.title || "";
  txAmountInput.value = tx.amount ?? "";
  txDateInput.value = tx.txDate || getTodayBangkok();
  txTypeInput.value = tx.type || "expense";
  populateCategories(tx.type || "expense", tx.category);
  txNoteInput.value = tx.note || "";
  deleteTxBtn.hidden = false;
  formModal.hidden = false;
}

txTypeInput.addEventListener("change", () => {
  populateCategories(txTypeInput.value);
});

closeFormModalBtn.addEventListener("click", () => (formModal.hidden = true));
cancelFormBtn.addEventListener("click", () => (formModal.hidden = true));

txForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const payload = {
    title: txTitleInput.value.trim(),
    amount: Number(txAmountInput.value),
    txDate: txDateInput.value,
    type: txTypeInput.value,
    category: txCategoryInput.value,
    note: txNoteInput.value.trim() || null
  };

  const txId = txIdInput.value;
  const colRef = collection(db, "users", currentUser.uid, "transactions");

  if (txId) {
    await updateDoc(doc(colRef, txId), payload);
  } else {
    await addDoc(colRef, { ...payload, createdAt: serverTimestamp() });
  }

  formModal.hidden = true;
});

deleteTxBtn.addEventListener("click", async () => {
  const txId = txIdInput.value;
  if (!currentUser || !txId) return;
  await deleteDoc(doc(db, "users", currentUser.uid, "transactions", txId));
  formModal.hidden = true;
});

// PWA Service Worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}