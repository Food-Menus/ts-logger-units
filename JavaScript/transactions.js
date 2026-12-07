const API_URL = "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec";

const $ = id => document.getElementById(id);

let shifts = [];
let transactions = [];
let selectedShift = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("shiftDate").value = new Date().toISOString().slice(0, 10);

  $("shiftDate").addEventListener("change", loadShifts);
  $("shiftSelect").addEventListener("change", onShiftChange);
  $("transactionType").addEventListener("change", onTypeChange);
  $("unit").addEventListener("change", updatePreview);
  $("value").addEventListener("input", updatePreview);
  $("saveTransactionBtn").addEventListener("click", saveTransaction);
  $("cancelEditBtn").addEventListener("click", resetForm);
  $("refreshBtn").addEventListener("click", loadTransactions);

  onTypeChange();
  await loadShifts();
}

async function loadShifts() {
  const date = $("shiftDate").value;
  if (!date) return;

  $("shiftSelect").innerHTML = '<option value="">جاري تحميل الورديات...</option>';

  try {
    const result = await apiGet("shifts", { date });
    shifts = getArray(result);

    $("shiftSelect").innerHTML = '<option value="">اختر الوردية</option>' +
      shifts.map(s => {
        const id = getShiftId(s);
        const employee = s.EmployeeName ?? s.employeeName ?? "موظف";
        const start = `${s.PlannedStartDate ?? s.plannedStartDate ?? ""} ${s.PlannedStartTime ?? s.plannedStartTime ?? ""}`;
        return `<option value="${escapeHtml(id)}">${escapeHtml(employee)} - ${escapeHtml(start)}</option>`;
      }).join("");

    if (!shifts.length) {
      $("shiftSelect").innerHTML = '<option value="">لا توجد ورديات في هذا التاريخ</option>';
      clearShift();
    }
  } catch (error) {
    showMessage(error.message, "error");
    $("shiftSelect").innerHTML = '<option value="">تعذر تحميل الورديات</option>';
  }
}

async function onShiftChange() {
  const id = $("shiftSelect").value;
  selectedShift = shifts.find(s => String(getShiftId(s)) === String(id));

  if (!selectedShift) {
    clearShift();
    return;
  }

  renderShiftInfo();
  renderFinancialSummary();
  await loadTransactions();
}

async function loadTransactions() {
  if (!selectedShift) return;

  try {
    const result = await apiGet("transactions", {
      shiftId: getShiftId(selectedShift)
    });

    transactions = getArray(result);
    renderTransactions();
    renderFinancialSummary();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function onTypeChange() {
  const type = $("transactionType").value;
  const unitField = $("unitField");
  const unit = $("unit");

  if (type === "DISCOUNT") {
    unitField.classList.remove("hidden");
    unit.disabled = false;
  } else {
    unit.value = "AMOUNT";
    unit.disabled = true;
    unitField.classList.add("hidden");
  }

  updatePreview();
}

function updatePreview() {
  const value = Number($("value").value);
  const type = $("transactionType").value;
  const unit = $("unit").value;
  const rate = Number(selectedShift?.HourlyRate ?? selectedShift?.hourlyRate ?? 0);

  if (!Number.isFinite(value) || value <= 0) {
    $("amountPreview").textContent = "قيمة المعاملة: —";
    return;
  }

  let amount = value;

  if (type === "DISCOUNT") {
    if (unit === "MINUTE") amount = value * rate / 60;
    if (unit === "HOUR") amount = value * rate;
  }

  $("amountPreview").textContent = `قيمة المعاملة: ${money(amount)}`;
}

async function saveTransaction() {
  if (!selectedShift) {
    showMessage("اختر الوردية أولًا.", "error");
    return;
  }

  const id = $("transactionId").value;
  const type = $("transactionType").value;
  const unit = type === "DISCOUNT" ? $("unit").value : "AMOUNT";
  const value = Number($("value").value);
  const reason = $("reason").value.trim();

  if (!Number.isFinite(value) || value <= 0) {
    showMessage("أدخل قيمة صحيحة أكبر من صفر.", "error");
    return;
  }

  if (!reason) {
    showMessage("اكتب سبب المعاملة.", "error");
    return;
  }

  const payload = {
    action: "saveTransaction",
    transactionId: id || "",
    shiftId: getShiftId(selectedShift),
    employeeCode: selectedShift.EmployeeCode ?? selectedShift.employeeCode,
    employeeName: selectedShift.EmployeeName ?? selectedShift.employeeName,
    transactionType: type,
    unit,
    value,
    reason
  };

  $("saveTransactionBtn").disabled = true;
  $("saveTransactionBtn").textContent = "جاري الحفظ...";

  try {
    const result = await apiPost(payload);
    if (!result.success) throw new Error(result.message || "تعذر حفظ المعاملة.");

    showMessage(result.message || "تم حفظ المعاملة.", "success");
    resetForm();
    await loadTransactions();
  } catch (error) {
    showMessage(error.message, "error");
  } finally {
    $("saveTransactionBtn").disabled = false;
    $("saveTransactionBtn").textContent = "حفظ المعاملة";
  }
}

function renderTransactions() {
  const body = $("transactionsBody");

  if (!transactions.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty">لا توجد معاملات مسجلة لهذه الوردية.</td></tr>';
    return;
  }

  body.innerHTML = transactions.map(t => {
    const id = getTransactionId(t);
    const type = t.TransactionType ?? t.transactionType ?? "";
    const unit = t.Unit ?? t.unit ?? "AMOUNT";
    const value = Number(t.Value ?? t.value ?? 0);
    const amount = Number(t.Amount ?? t.amount ?? 0);
    const reason = t.Reason ?? t.reason ?? "";

    return `
      <tr>
        <td>${typeLabel(type)}</td>
        <td>${unitLabel(unit)}</td>
        <td>${escapeHtml(value)}</td>
        <td>${money(amount)}</td>
        <td>${escapeHtml(reason)}</td>
        <td>
          <button class="action-btn edit-btn" data-edit="${escapeHtml(id)}">تعديل</button>
          <button class="action-btn delete-btn" data-delete="${escapeHtml(id)}">حذف</button>
        </td>
      </tr>
    `;
  }).join("");

  body.querySelectorAll("[data-edit]").forEach(button => {
    button.addEventListener("click", () => editTransaction(button.dataset.edit));
  });

  body.querySelectorAll("[data-delete]").forEach(button => {
    button.addEventListener("click", () => deleteTransaction(button.dataset.delete));
  });
}

function editTransaction(id) {
  const item = transactions.find(t => String(getTransactionId(t)) === String(id));
  if (!item) return;

  $("transactionId").value = getTransactionId(item);
  $("transactionType").value = item.TransactionType ?? item.transactionType;
  onTypeChange();

  $("unit").value = item.Unit ?? item.unit ?? "AMOUNT";
  $("value").value = item.Value ?? item.value ?? "";
  $("reason").value = item.Reason ?? item.reason ?? "";

  $("formTitle").textContent = "تعديل المعاملة";
  $("saveTransactionBtn").textContent = "حفظ التعديلات";
  $("cancelEditBtn").classList.remove("hidden");

  updatePreview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteTransaction(id) {
  const confirmed = confirm("هل أنت متأكد من حذف هذه المعاملة؟");
  if (!confirmed) return;

  try {
    const result = await apiPost({
      action: "deleteTransaction",
      transactionId: id,
      shiftId: getShiftId(selectedShift)
    });

    if (!result.success) throw new Error(result.message || "تعذر حذف المعاملة.");

    showMessage(result.message || "تم حذف المعاملة.", "success");
    await loadTransactions();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function renderShiftInfo() {
  const s = selectedShift;
  const employee = s.EmployeeName ?? s.employeeName ?? "";
  const rate = Number(s.HourlyRate ?? s.hourlyRate ?? 0);
  const start = `${s.PlannedStartDate ?? s.plannedStartDate ?? ""} ${s.PlannedStartTime ?? s.plannedStartTime ?? ""}`;
  const hours = s.PlannedHours ?? s.plannedHours ?? "";

  $("shiftInfo").textContent =
    `الموظف: ${employee} | بداية الوردية: ${start} | الساعات: ${hours} | أجر الساعة: ${money(rate)}`;
}

function renderFinancialSummary() {
  if (!selectedShift) return;

  const baseNet = Number(selectedShift.FinalNet ?? selectedShift.finalNet ??
    selectedShift.BaseNet ?? selectedShift.baseNet ?? 0);

  const bonus = transactions
    .filter(t => (t.TransactionType ?? t.transactionType) === "BONUS")
    .reduce((sum, t) => sum + Number(t.Amount ?? t.amount ?? 0), 0);

  const advance = transactions
    .filter(t => (t.TransactionType ?? t.transactionType) === "ADVANCE")
    .reduce((sum, t) => sum + Number(t.Amount ?? t.amount ?? 0), 0);

  const discount = transactions
    .filter(t => (t.TransactionType ?? t.transactionType) === "DISCOUNT")
    .reduce((sum, t) => sum + Number(t.Amount ?? t.amount ?? 0), 0);

  $("baseNet").textContent = money(baseNet);
  $("bonusTotal").textContent = money(bonus);
  $("advanceTotal").textContent = money(advance);
  $("discountTotal").textContent = money(discount);
  $("finalNet").textContent = money(baseNet + bonus - advance - discount);
}

function clearShift() {
  selectedShift = null;
  transactions = [];
  $("shiftInfo").textContent = "اختر وردية لعرض تفاصيلها.";
  $("transactionsBody").innerHTML =
    '<tr><td colspan="6" class="empty">اختر وردية لعرض المعاملات.</td></tr>';

  ["baseNet", "bonusTotal", "advanceTotal", "discountTotal", "finalNet"]
    .forEach(id => $(id).textContent = "—");

  resetForm();
}

function resetForm() {
  $("transactionId").value = "";
  $("transactionType").value = "BONUS";
  $("unit").value = "AMOUNT";
  $("value").value = "";
  $("reason").value = "";
  $("formTitle").textContent = "إضافة معاملة مالية";
  $("saveTransactionBtn").textContent = "حفظ المعاملة";
  $("cancelEditBtn").classList.add("hidden");
  onTypeChange();
}

async function apiGet(action, params = {}) {
  const query = new URLSearchParams({ action, ...params });
  const response = await fetch(`${API_URL}?${query}`);
  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "حدث خطأ أثناء الاتصال بالخادم.");
  }

  return data;
}

async function apiPost(payload) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });

  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "حدث خطأ أثناء إرسال البيانات.");
  }

  return data;
}

function getArray(result) {
  if (Array.isArray(result)) return result;
  return result.records || result.data || result.shifts || result.transactions || [];
}

function getShiftId(s) {
  return s.ShiftID ?? s.shiftId ?? s.id ?? "";
}

function getTransactionId(t) {
  return t.TransactionID ?? t.transactionId ?? t.id ?? "";
}

function typeLabel(type) {
  return {
    BONUS: "مكافأة",
    ADVANCE: "سلفة",
    DISCOUNT: "خصم"
  }[type] || type;
}

function unitLabel(unit) {
  return {
    AMOUNT: "مبلغ ثابت",
    MINUTE: "دقائق",
    HOUR: "ساعات"
  }[unit] || unit;
}

function money(value) {
  return `${Number(value || 0).toFixed(2)} ج.م`;
}

function showMessage(message, type) {
  const box = $("message");
  box.textContent = message;
  box.className = `message ${type}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}