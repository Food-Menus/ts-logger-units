const API_URL = "https://script.google.com/macros/s/AKfycbwueiFOHa5OzVg74h0aWpgkfSC43yo52-QhDtZ49eKDZnqjpzQ1DGsGk6nXq3IrY_V6/exec";

const $ = (id) => document.getElementById(id);

let employees = [];
let fingerprints = [];
let selectedEmployee = null;
let lastCalculation = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("employee").addEventListener("change", onEmployeeChange);
  $("attendance").addEventListener("change", updatePunchInfo);
  $("departure").addEventListener("change", updatePunchInfo);
  $("calculateBtn").addEventListener("click", calculateShift);
  $("saveShiftBtn").addEventListener("click", saveShift);

  $("plannedDate").value = new Date().toISOString().slice(0, 10);

  try {
    const result = await apiGet("employees");
    employees = getArray(result);

    $("employee").innerHTML =
      '<option value="">اختر الموظف</option>' +
      employees.map((e, i) => `
        <option value="${escapeHtml(e.EmployeeCode ?? e.employeeCode ?? e.code ?? "")}">
          ${escapeHtml(e.EmployeeName ?? e.employeeName ?? e.name ?? "")}
        </option>
      `).join("");
  } catch (error) {
    showMessage(error.message, "error");
    $("employee").innerHTML = '<option value="">تعذر تحميل الموظفين</option>';
  }
}

async function onEmployeeChange() {
  const code = $("employee").value;
  selectedEmployee = employees.find(e =>
    String(e.EmployeeCode ?? e.employeeCode ?? e.code) === String(code)
  );

  $("hourlyRate").value = selectedEmployee
    ? money(getRate(selectedEmployee))
    : "";

  resetPunches();

  if (!code) return;

  try {
    const result = await apiGet("fingerprints", { employeeCode: code });
    fingerprints = getArray(result).filter(isValidPunch);
    fillPunchSelects();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function isValidPunch(p) {
  const approved = p.IsApproved ?? p.isApproved ?? p.approved;
  const classification = p.FinalClassification ?? p.finalClassification;
  return isApproved(approved) &&
    ["حضور", "انصراف"].includes(String(classification || "").trim());
}

function isApproved(value) {
  return value === true || String(value).toLowerCase() === "true";
}

function fillPunchSelects() {
  const attendance = fingerprints.filter(p => getClassification(p) === "حضور");
  const departure = fingerprints.filter(p => getClassification(p) === "انصراف");

  fillSelect("attendance", attendance, "اختر بصمة الحضور");
  fillSelect("departure", departure, "اختر بصمة الانصراف");

  $("attendance").disabled = attendance.length === 0;
  $("departure").disabled = departure.length === 0;

  if (!attendance.length || !departure.length) {
    showMessage("لا توجد بصمات حضور وانصراف معتمدة كافية لهذا الموظف.", "error");
  }
}

function fillSelect(id, records, placeholder) {
  $(id).innerHTML = `<option value="">${placeholder}</option>` +
    records.map((p, i) => {
      const key = getRecordKey(p);
      const date = getPunchDate(p);
      const time = getPunchTime(p);
      return `<option value="${escapeHtml(key)}">${escapeHtml(date)} - ${escapeHtml(time)}</option>`;
    }).join("");
}

function updatePunchInfo() {
  const attendance = findPunch($("attendance").value);
  const departure = findPunch($("departure").value);

  $("attendanceInfo").textContent = attendance
    ? `التاريخ: ${getPunchDate(attendance)} | الوقت: ${getPunchTime(attendance)}`
    : "التاريخ والوقت سيظهران هنا.";

  $("departureInfo").textContent = departure
    ? `التاريخ: ${getPunchDate(departure)} | الوقت: ${getPunchTime(departure)}`
    : "التاريخ والوقت سيظهران هنا.";

  lastCalculation = null;
}

function findPunch(key) {
  return fingerprints.find(p => String(getRecordKey(p)) === String(key));
}

function calculateShift() {
  try {
    const attendance = findPunch($("attendance").value);
    const departure = findPunch($("departure").value);
    const date = $("plannedDate").value;
    const time = $("plannedTime").value;
    const hours = Number($("plannedHours").value);
    const rate = getRate(selectedEmployee);

    if (!selectedEmployee || !attendance || !departure || !date || !time) {
      throw new Error("أكمل بيانات الموظف والبصمات وبداية الوردية.");
    }

    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
      throw new Error("عدد ساعات الوردية يجب أن يكون أكبر من صفر ولا يزيد عن 24.");
    }

    if (getEmployeeCode(attendance) !== String($("employee").value) ||
        getEmployeeCode(departure) !== String($("employee").value)) {
      throw new Error("البصمات المختارة لا تخص الموظف المحدد.");
    }

    const actualStart = makeDateTime(getPunchDate(attendance), getPunchTime(attendance));
    const actualEnd = makeDateTime(getPunchDate(departure), getPunchTime(departure));
    const plannedStart = makeDateTime(date, time);
    const plannedEnd = new Date(plannedStart.getTime() + hours * 3600000);

    if (actualEnd <= actualStart) {
      throw new Error("تاريخ ووقت الانصراف يجب أن يكونا بعد الحضور.");
    }

    const actualMinutes = Math.round((actualEnd - actualStart) / 60000);
    const lateMinutes = Math.max(0, Math.round((actualStart - plannedStart) / 60000));
    const earlyMinutes = Math.max(0, Math.round((plannedEnd - actualEnd) / 60000));

    const lateDeduction = rate / 60 * lateMinutes * 2;
    const earlyDeduction = rate / 60 * earlyMinutes * 2;
    const plannedAmount = hours * rate;
    const net = plannedAmount - lateDeduction - earlyDeduction;

    lastCalculation = {
      attendance,
      departure,
      actualMinutes,
      lateMinutes,
      lateDeduction,
      earlyMinutes,
      earlyDeduction,
      plannedAmount,
      net
    };

    $("actualDuration").textContent = duration(actualMinutes);
    $("lateMinutes").textContent = `${lateMinutes} دقيقة`;
    $("lateDeduction").textContent = money(lateDeduction);
    $("earlyMinutes").textContent = `${earlyMinutes} دقيقة`;
    $("earlyDeduction").textContent = money(earlyDeduction);
    $("plannedAmount").textContent = money(plannedAmount);
    $("baseNet").textContent = money(net);

    showMessage("تم حساب الوردية مبدئيًا. راجع البيانات قبل الحفظ.", "success");
  } catch (error) {
    lastCalculation = null;
    showMessage(error.message, "error");
  }
}

async function saveShift() {
  if (!lastCalculation) calculateShift();
  if (!lastCalculation) return;

  const payload = {
    action: "createShift",
    employeeCode: $("employee").value,
    attendanceRecordKey: getRecordKey(lastCalculation.attendance),
    departureRecordKey: getRecordKey(lastCalculation.departure),
    plannedStartDate: $("plannedDate").value,
    plannedStartTime: $("plannedTime").value,
    plannedHours: Number($("plannedHours").value)
  };

  $("saveShiftBtn").disabled = true;
  $("saveShiftBtn").textContent = "جاري الحفظ...";

  try {
    const result = await apiPost(payload);
    if (!result.success) throw new Error(result.message || "لم يتم حفظ الوردية.");

    showMessage(result.message || "تم حفظ الوردية بنجاح.", "success");
    lastCalculation = null;
  } catch (error) {
    showMessage(error.message, "error");
  } finally {
    $("saveShiftBtn").disabled = false;
    $("saveShiftBtn").textContent = "حفظ الوردية";
  }
}

function resetPunches() {
  fingerprints = [];
  $("attendance").innerHTML = '<option value="">جاري التحميل...</option>';
  $("departure").innerHTML = '<option value="">جاري التحميل...</option>';
  $("attendance").disabled = true;
  $("departure").disabled = true;
  $("attendanceInfo").textContent = "التاريخ والوقت سيظهران هنا.";
  $("departureInfo").textContent = "التاريخ والوقت سيظهران هنا.";
  lastCalculation = null;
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
  return result.records || result.data || result.employees ||
    result.fingerprints || result.shifts || [];
}

function getRate(e) {
  return Number(e?.HourlyRate ?? e?.hourlyRate ?? e?.rate ?? 0);
}

function getRecordKey(p) {
  return p.RecordKey ?? p.recordKey ?? p.recordID ?? p.id ?? "";
}

function getClassification(p) {
  return String(p.FinalClassification ?? p.finalClassification ?? "").trim();
}

function getPunchDate(p) {
  return String(p.Date ?? p.date ?? p.AttendanceDate ?? p.attendanceDate ?? "").slice(0, 10);
}

function getPunchTime(p) {
  return String(p.Time ?? p.time ?? p.AttendanceTime ?? p.attendanceTime ?? "").slice(0, 8);
}

function getEmployeeCode(p) {
  return String(p.EmployeeCode ?? p.employeeCode ?? "");
}

function makeDateTime(date, time) {
  const value = new Date(`${date}T${time}`);
  if (Number.isNaN(value.getTime())) throw new Error("صيغة التاريخ أو الوقت غير صحيحة.");
  return value;
}

function duration(minutes) {
  return `${Math.floor(minutes / 60)} ساعة و ${minutes % 60} دقيقة`;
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