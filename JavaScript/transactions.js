const API_URL = "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec";

const $ = id => document.getElementById(id);

let shifts = [];
let transactions = [];
let selectedShift = null;
let visibleEmployees = [];

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("shiftDate").value = new Date().toISOString().slice(0, 10);

  $("shiftDate").addEventListener("change", () => loadShifts(false));
  $("employeeSearch").addEventListener("input", searchEmployees);
  $("employeeSuggestions").addEventListener("click", selectEmployee);
  $("shiftSelect").addEventListener("change", onShiftChange);

  $("transactionType").addEventListener("change", onTypeChange);
  $("unit").addEventListener("change", updatePreview);
  $("value").addEventListener("input", updatePreview);
  $("saveTransactionBtn").addEventListener("click", saveTransaction);
  $("cancelEditBtn").addEventListener("click", resetForm);
  $("refreshBtn").addEventListener("click", loadTransactions);

  document.addEventListener("click", event => {
    if (
      !event.target.closest("#employeeSearch") &&
      !event.target.closest("#employeeSuggestions")
    ) {
      $("employeeSuggestions").classList.add("hidden");
    }
  });

  onTypeChange();
  await loadShifts(true);
}

// ========================================
// LOAD SHIFTS
// ========================================

async function loadShifts(isInitialLoad = false) {
  const date = $("shiftDate").value;
  if (!date) return;

  hideMessage();

  shifts = [];
  visibleEmployees = [];

  $("employeeSearch").value = "";
  $("employeeSearch").disabled = true;
  $("employeeSearch").placeholder = "جاري تحضير البيانات...";

  $("employeeSuggestions").innerHTML = "";
  $("employeeSuggestions").classList.add("hidden");

  $("shiftSelect").disabled = true;
  $("shiftSelect").innerHTML =
    '<option value="">جاري تحميل الورديات...</option>';

  clearShift();

  try {
    const result = await apiGet("shifts", { date });
    shifts = getArray(result);

    if (!shifts.length) {
      $("employeeSearch").disabled = true;
      $("employeeSearch").placeholder = "لا توجد ورديات في هذا التاريخ";

      $("shiftSelect").innerHTML =
        '<option value="">لا توجد ورديات في هذا التاريخ</option>';

      if (!isInitialLoad) {
        showMessage("لا توجد ورديات في التاريخ المحدد.", "error");
      }
      return;
    }

    hideMessage();
    $("employeeSearch").disabled = false;
    $("employeeSearch").placeholder = "اكتب اسم الموظف أو الكود...";

    $("shiftSelect").innerHTML =
      '<option value="">اختر الموظف أولًا</option>';

  } catch (error) {
    showMessage(error.message, "error");

    $("employeeSearch").disabled = true;
    $("employeeSearch").placeholder = "تعذر تحميل البيانات";

    $("shiftSelect").innerHTML =
      '<option value="">تعذر تحميل الورديات</option>';
  }
}

// ========================================
// EMPLOYEE SEARCH
// ========================================

function getEmployeeName(shift) {
  return shift.EmployeeName ?? shift.employeeName ?? "موظف";
}

function getEmployeeCode(shift) {
  return shift.EmployeeCode ?? shift.employeeCode ?? "";
}

function getEmployeeKey(shift) {
  const code = String(getEmployeeCode(shift)).trim();

  if (code) {
    return `CODE:${code.toLowerCase()}`;
  }

  return `NAME:${String(getEmployeeName(shift)).trim().toLowerCase()}`;
}

function getEmployees() {
  const employees = new Map();

  shifts.forEach(shift => {
    const key = getEmployeeKey(shift);

    if (!employees.has(key)) {
      employees.set(key, {
        key,
        name: getEmployeeName(shift),
        code: getEmployeeCode(shift),
        shifts: []
      });
    }

    employees.get(key).shifts.push(shift);
  });

  return Array.from(employees.values());
}

function searchEmployees() {
  const query = $("employeeSearch").value.trim().toLowerCase();

  selectedShift = null;
  transactions = [];

  $("shiftSelect").disabled = true;
  $("shiftSelect").innerHTML =
    '<option value="">اختر الموظف أولًا</option>';

  clearShift();

  if (!query) {
    $("employeeSuggestions").innerHTML = "";
    $("employeeSuggestions").classList.add("hidden");
    return;
  }

  visibleEmployees = getEmployees().filter(employee => {
    const name = String(employee.name).toLowerCase();
    const code = String(employee.code).toLowerCase();

    return name.includes(query) || code.includes(query);
  });

  renderEmployeeSuggestions();
}

function renderEmployeeSuggestions() {
  const box = $("employeeSuggestions");

  if (!visibleEmployees.length) {
    box.innerHTML =
      '<div class="suggestion-empty">لا يوجد موظف مطابق للبحث.</div>';

    box.classList.remove("hidden");
    return;
  }

  box.innerHTML = visibleEmployees.map((employee, index) => `
    <button
      type="button"
      class="employee-suggestion"
      data-employee-index="${index}"
    >
      <span class="employee-suggestion-name">
        ${escapeHtml(employee.name)}
      </span>

      <span class="employee-suggestion-details">
        ${employee.code ? `الكود: ${escapeHtml(employee.code)} | ` : ""}
        ${employee.shifts.length} وردية
      </span>
    </button>
  `).join("");

  box.classList.remove("hidden");
}

function selectEmployee(event) {
  const button = event.target.closest("[data-employee-index]");
  if (!button) return;

  const index = Number(button.dataset.employeeIndex);
  const employee = visibleEmployees[index];

  if (!employee) return;

  $("employeeSearch").value = employee.name;

  $("employeeSuggestions").classList.add("hidden");
  $("employeeSuggestions").innerHTML = "";

  selectedShift = null;
  transactions = [];

  $("shiftSelect").innerHTML =
    '<option value="">اختر الوردية</option>' +
    employee.shifts.map(shift => {
      const id = getShiftId(shift);

      const start = `${shift.PlannedStartDate ?? shift.plannedStartDate ?? ""} ${
        shift.PlannedStartTime ?? shift.plannedStartTime ?? ""
      }`;

      return `
        <option value="${escapeHtml(id)}">
          ${escapeHtml(start)}
        </option>
      `;
    }).join("");

  $("shiftSelect").disabled = false;

  clearShift();
}

// ========================================
// SHIFT SELECTION
// ========================================

async function onShiftChange() {
  const id = $("shiftSelect").value;

  selectedShift = shifts.find(
    shift => String(getShiftId(shift)) === String(id)
  );

  if (!selectedShift) {
    clearShift();
    return;
  }

  renderShiftInfo();
  renderFinancialSummary();

  await loadTransactions();
}

// ========================================
// TRANSACTIONS
// ========================================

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

function supportsTimeUnits(type) {
  return type === "DISCOUNT" || type === "BONUS";
}

function onTypeChange() {
  const type = $("transactionType").value;
  const unitField = $("unitField");
  const unit = $("unit");

  if (supportsTimeUnits(type)) {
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

  const rate = Number(
    selectedShift?.HourlyRate ??
    selectedShift?.hourlyRate ??
    0
  );

  if (!Number.isFinite(value) || value <= 0) {
    $("amountPreview").textContent = "قيمة المعاملة: —";
    return;
  }

  let amount = value;

  if (supportsTimeUnits(type)) {
    if (unit === "MINUTE") amount = value * rate / 60;
    if (unit === "HOUR") amount = value * rate;
  }

  $("amountPreview").textContent =
    `قيمة المعاملة: ${money(amount)}`;
}

async function saveTransaction() {
  if (!selectedShift) {
    showMessage("اختر الوردية أولًا.", "error");
    return;
  }

  const id = $("transactionId").value;
  const type = $("transactionType").value;
  const unit = supportsTimeUnits(type) ? $("unit").value : "AMOUNT";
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

    if (!result.success) {
      throw new Error(result.message || "تعذر حفظ المعاملة.");
    }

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
    body.innerHTML =
      '<tr><td colspan="6" class="empty">لا توجد معاملات مسجلة لهذه الوردية.</td></tr>';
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
    button.addEventListener("click", () => {
      editTransaction(button.dataset.edit);
    });
  });

  body.querySelectorAll("[data-delete]").forEach(button => {
    button.addEventListener("click", () => {
      deleteTransaction(button.dataset.delete);
    });
  });
}

function editTransaction(id) {
  const item = transactions.find(
    t => String(getTransactionId(t)) === String(id)
  );

  if (!item) return;

  $("transactionId").value = getTransactionId(item);
  $("transactionType").value =
    item.TransactionType ?? item.transactionType;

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

    if (!result.success) {
      throw new Error(result.message || "تعذر حذف المعاملة.");
    }

    showMessage(result.message || "تم حذف المعاملة.", "success");

    await loadTransactions();

  } catch (error) {
    showMessage(error.message, "error");
  }
}

// ========================================
// SHIFT INFORMATION
// ========================================

function renderShiftInfo() {
  const s = selectedShift;

  const employee = s.EmployeeName ?? s.employeeName ?? "";
  const rate = Number(s.HourlyRate ?? s.hourlyRate ?? 0);

  const start = `${s.PlannedStartDate ?? s.plannedStartDate ?? ""} ${
    s.PlannedStartTime ?? s.plannedStartTime ?? ""
  }`;

  const hours = s.PlannedHours ?? s.plannedHours ?? "";

  $("shiftInfo").textContent =
    `الموظف: ${employee} | بداية الوردية: ${start} | الساعات: ${hours} | أجر الساعة: ${money(rate)}`;
}

// ========================================
// FINANCIAL SUMMARY
// ========================================

function renderFinancialSummary() {
  if (!selectedShift) return;

  const baseNet = Number(
    selectedShift.FinalNet ?? selectedShift.finalNet ??
    selectedShift.BaseNet ?? selectedShift.baseNet ?? 0
  );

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

  $("finalNet").textContent =
    money(baseNet + bonus - advance - discount);
}

// ========================================
// RESET
// ========================================

function clearShift() {
  selectedShift = null;
  transactions = [];

  $("shiftInfo").textContent = "اختر وردية لعرض تفاصيلها.";

  $("transactionsBody").innerHTML =
    '<tr><td colspan="6" class="empty">اختر وردية لعرض المعاملات.</td></tr>';

  [
    "baseNet",
    "bonusTotal",
    "advanceTotal",
    "discountTotal",
    "finalNet"
  ].forEach(id => {
    $(id).textContent = "—";
  });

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

// ========================================
// API
// ========================================

async function apiGet(action, params = {}) {
  const query = new URLSearchParams({ action, ...params });

  const response = await fetch(`${API_URL}?${query}`);
  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(
      data.message || "حدث خطأ أثناء الاتصال بالخادم."
    );
  }

  return data;
}

async function apiPost(payload) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(
      data.message || "حدث خطأ أثناء إرسال البيانات."
    );
  }

  return data;
}

// ========================================
// HELPERS
// ========================================

function getArray(result) {
  if (Array.isArray(result)) return result;

  return result.records ||
    result.data ||
    result.shifts ||
    result.transactions ||
    [];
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

function hideMessage() {
  const box = $("message");

  box.textContent = "";
  box.className = "message hidden";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}