const API_URL = "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec";

const $ = id => document.getElementById(id);

let employees = [];
let fingerprints = [];
let selectedEmployee = null;
let lastCalculation = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("employeeSearch").addEventListener("input", searchEmployees);
  $("employeeSuggestions").addEventListener("click", selectEmployee);
  document.addEventListener("click", hideEmployeeSuggestions);

  setupDoubleDeductionControls();
  $("doubleLateDeduction").addEventListener("change", invalidateCalculation);
  $("doubleEarlyDeduction").addEventListener("change", () => {
    updateEarlyDeductionLabel();
    invalidateCalculation();
  });

  $("attendance").addEventListener("change", updatePunchInfo);
  $("departure").addEventListener("change", updatePunchInfo);

  $("plannedHour").addEventListener("input", invalidateCalculation);
  $("plannedMinute").addEventListener("input", invalidateCalculation);
  $("plannedPeriod").addEventListener("change", invalidateCalculation);
  $("plannedHours").addEventListener("input", invalidateCalculation);

  $("calculateBtn").addEventListener("click", calculateShift);
  $("saveShiftBtn").addEventListener("click", saveShift);

  await loadEmployees();
}

async function loadEmployees() {
  try {
    const result = await apiGet("employees");
    employees = getArray(result);

    $("employeeSearch").disabled = false;
    $("employeeSearch").placeholder = "ابحث بالاسم أو كود الموظف...";
    $("employeeSearch").value = "";
    $("employee").innerHTML = '<option value="">اختر الموظف</option>';

  } catch (error) {
    showMessage(error.message, "error");
    $("employeeSearch").disabled = true;
    $("employeeSearch").placeholder = "تعذر تحميل الموظفين";
  }
}

function searchEmployees() {
  const query = $("employeeSearch").value.trim().toLowerCase();

  $("employee").value = "";
  selectedEmployee = null;
  $("hourlyRate").value = "";
  resetPunches();
  clearCalculation();

  const suggestions = $("employeeSuggestions");

  if (!query) {
    suggestions.hidden = true;
    return;
  }

  const matches = employees.filter(employee => {
    const code = getEmployeeCode(employee).toLowerCase();
    const name = String(getEmployeeName(employee)).toLowerCase();
    return name.includes(query) || code.includes(query);
  }).slice(0, 50);

  if (!matches.length) {
    suggestions.innerHTML =
      '<div class="employee-no-results">لا توجد نتائج مطابقة.</div>';
  } else {
    suggestions.innerHTML = matches.map(employee => `
      <div class="employee-suggestion"
           data-code="${escapeHtml(getEmployeeCode(employee))}">
        <strong>${escapeHtml(getEmployeeName(employee))}</strong>
        <small>كود الموظف: ${escapeHtml(getEmployeeCode(employee))}</small>
      </div>
    `).join("");
  }

  suggestions.hidden = false;
}

async function selectEmployee(event) {
  const item = event.target.closest(".employee-suggestion");
  if (!item) return;

  const code = item.dataset.code;
  const employee = employees.find(item =>
    getEmployeeCode(item) === code
  );

  if (!employee) return;

  $("employee").innerHTML =
    `<option value="${escapeHtml(code)}" selected>${escapeHtml(getEmployeeName(employee))}</option>`;
  $("employeeSearch").value =
    `${getEmployeeName(employee)} - ${code}`;
  $("employeeSuggestions").hidden = true;

  await onEmployeeChange();
}

function hideEmployeeSuggestions(event) {
  if (
    !$("employeeSearch").contains(event.target) &&
    !$("employeeSuggestions").contains(event.target)
  ) {
    $("employeeSuggestions").hidden = true;
  }
}

async function onEmployeeChange() {
  const code = $("employee").value;

  selectedEmployee = employees.find(employee =>
    getEmployeeCode(employee) === code
  );

  $("hourlyRate").value = selectedEmployee
    ? money(getRate(selectedEmployee))
    : "";

  resetPunches();
  clearCalculation();
  resetDoubleDeductionDefaults();

  if (!code) return;

  try {
    const result = await apiGet("fingerprints", {
      employeeCode: code
    });

    fingerprints = getArray(result).filter(isValidPunch);

    fillPunchSelects();

  } catch (error) {
    showMessage(error.message, "error");
  }
}

function setupDoubleDeductionControls() {
  const lateCheckbox = $("doubleLateDeduction");
  if (!lateCheckbox) return;

  const lateLabel = lateCheckbox.closest("label");
  if (!lateLabel) return;

  lateCheckbox.checked = true;

  if (!$("doubleEarlyDeduction")) {
    const earlyLabel = document.createElement("label");
    earlyLabel.className = lateLabel.className;
    earlyLabel.innerHTML = `
      <input id="doubleEarlyDeduction" type="checkbox" checked>
      <span>مضاعفة خصم الانصراف المبكر (× 2)</span>
    `;

    lateLabel.insertAdjacentElement("afterend", earlyLabel);
  }

  $("doubleEarlyDeduction").checked = true;
  updateEarlyDeductionLabel();
}

function resetDoubleDeductionDefaults() {
  $("doubleLateDeduction").checked = true;
  $("doubleEarlyDeduction").checked = true;
  updateEarlyDeductionLabel();
}

function updateEarlyDeductionLabel() {
  const checkbox = $("doubleEarlyDeduction");
  const label = $("earlyDeduction")
    ?.closest(".summary-card")
    ?.querySelector("span");

  if (!checkbox || !label) return;

  label.textContent = checkbox.checked
    ? "خصم الانصراف المبكر × 2"
    : "خصم الانصراف المبكر";
}

/* =========================
   Fingerprints
========================= */

function isValidPunch(punch) {
  const approved = punch.IsApproved ?? punch.isApproved;
  const classification =
    punch.FinalClassification ?? punch.finalClassification;

  return isApproved(approved) &&
    ["حضور", "انصراف"].includes(String(classification || "").trim()) &&
    getRecordKey(punch) !== "";
}

function isApproved(value) {
  return value === true ||
    String(value).trim().toLowerCase() === "true";
}

function fillPunchSelects() {
  const attendance = fingerprints.filter(
    punch => getClassification(punch) === "حضور"
  );

  const departure = fingerprints.filter(
    punch => getClassification(punch) === "انصراف"
  );

  fillPunchSelect("attendance", attendance, "اختر بصمة الحضور");
  fillPunchSelect("departure", departure, "اختر بصمة الانصراف");

  $("attendance").disabled = attendance.length === 0;
  $("departure").disabled = departure.length === 0;

  if (!attendance.length || !departure.length) {
    showMessage(
      "لا توجد بصمات حضور وانصراف معتمدة كافية لهذا الموظف.",
      "error"
    );
  }
}

function fillPunchSelect(id, records, placeholder) {
  const select = $(id);

  select.innerHTML = `<option value="">${placeholder}</option>`;

  records.forEach(punch => {
    const option = document.createElement("option");

    option.value = getRecordKey(punch);
    option.textContent = formatPunchLabel(punch);

    select.appendChild(option);
  });
}

function formatPunchLabel(punch) {
  const date = parsePunchDate(getPunchDate(punch));
  const time = parsePunchTime(getPunchTime(punch));

  return `${formatArabicDate(date)} — ${formatArabicTime(time)}`;
}

function updatePunchInfo() {
  const attendance = findPunch($("attendance").value);
  const departure = findPunch($("departure").value);

  $("attendanceInfo").textContent = attendance
    ? formatPunchLabel(attendance)
    : "لم يتم اختيار بصمة حضور.";

  $("departureInfo").textContent = departure
    ? formatPunchLabel(departure)
    : "لم يتم اختيار بصمة انصراف.";

  updatePlannedDateDisplay();
  clearCalculation();
}

function findPunch(recordKey) {
  return fingerprints.find(punch =>
    String(getRecordKey(punch)) === String(recordKey)
  );
}

/* =========================
   Date and time parsing
========================= */

function parsePunchDate(value) {
  if (!value) {
    throw new Error("تاريخ البصمة غير موجود.");
  }

  const text = String(value).trim();

  // ISO: 2026-11-15 أو 2026-11-15T...
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);

  if (match) {
    return makeValidDate(
      Number(match[1]),
      Number(match[2]),
      Number(match[3])
    );
  }

  // DD-MM-YYYY أو DD/MM/YYYY
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);

  if (match) {
    return makeValidDate(
      Number(match[3]),
      Number(match[2]),
      Number(match[1])
    );
  }

  // صيغة تاريخ إنجليزية مثل Sun Dec 15 2026
  const parsed = new Date(text);

  if (!Number.isNaN(parsed.getTime())) {
    return makeValidDate(
      parsed.getFullYear(),
      parsed.getMonth() + 1,
      parsed.getDate()
    );
  }

  throw new Error(`تعذر قراءة تاريخ البصمة: ${text}`);
}

function makeValidDate(year, month, day) {
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error("تاريخ البصمة غير صحيح.");
  }

  return date;
}

function parsePunchTime(value) {
  if (value === null || value === undefined || value === "") {
    throw new Error("وقت البصمة غير موجود.");
  }

  // Google Sheets Date Object أو تاريخ كامل
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return {
      hour: value.getHours(),
      minute: value.getMinutes()
    };
  }

  const text = String(value).trim();

  // صيغة Date string مثل:
  // Sat Dec 30 1899 08:30:00 GMT+0205 (...)
  const dateObjectMatch = text.match(
    /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s+GMT[+-]\d{4}/i
  );

  if (dateObjectMatch) {
    const hour = Number(dateObjectMatch[1]);
    const minute = Number(dateObjectMatch[2]);

    if (hour > 23 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return { hour, minute };
  }

  // 8:30 ص أو 8:30 م
  const arabicPeriod = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(ص|م)$/
  );

  if (arabicPeriod) {
    let hour = Number(arabicPeriod[1]);
    const minute = Number(arabicPeriod[2]);

    if (hour < 1 || hour > 12 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    if (arabicPeriod[4] === "ص") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }

    return { hour, minute };
  }

  // 8:30 AM أو 8:30 PM
  const englishPeriod = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i
  );

  if (englishPeriod) {
    let hour = Number(englishPeriod[1]);
    const minute = Number(englishPeriod[2]);
    const period = englishPeriod[4].toUpperCase();

    if (hour < 1 || hour > 12 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    if (period === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }

    return { hour, minute };
  }

  // 08:30 أو 08:30:00
  const normalTime = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/
  );

  if (normalTime) {
    const hour = Number(normalTime[1]);
    const minute = Number(normalTime[2]);

    if (hour > 23 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return { hour, minute };
  }

  throw new Error(`تعذر قراءة وقت البصمة: ${text}`);
}










































const API_URL = "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec";

const $ = id => document.getElementById(id);

let employees = [];
let fingerprints = [];
let selectedEmployee = null;
let lastCalculation = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("employeeSearch").addEventListener("input", searchEmployees);
  $("employeeSuggestions").addEventListener("click", selectEmployee);
  document.addEventListener("click", hideEmployeeSuggestions);

  setupDoubleDeductionControls();
  $("doubleLateDeduction").addEventListener("change", invalidateCalculation);
  $("doubleEarlyDeduction").addEventListener("change", () => {
    updateEarlyDeductionLabel();
    invalidateCalculation();
  });

  $("attendance").addEventListener("change", updatePunchInfo);
  $("departure").addEventListener("change", updatePunchInfo);

  $("plannedHour").addEventListener("input", invalidateCalculation);
  $("plannedMinute").addEventListener("input", invalidateCalculation);
  $("plannedPeriod").addEventListener("change", invalidateCalculation);
  $("plannedHours").addEventListener("input", invalidateCalculation);

  $("calculateBtn").addEventListener("click", calculateShift);
  $("saveShiftBtn").addEventListener("click", saveShift);

  await loadEmployees();
}

async function loadEmployees() {
  try {
    const result = await apiGet("employees");
    employees = getArray(result);

    $("employeeSearch").disabled = false;
    $("employeeSearch").placeholder = "ابحث بالاسم أو كود الموظف...";
    $("employeeSearch").value = "";
    $("employee").innerHTML = '<option value="">اختر الموظف</option>';

  } catch (error) {
    showMessage(error.message, "error");
    $("employeeSearch").disabled = true;
    $("employeeSearch").placeholder = "تعذر تحميل الموظفين";
  }
}

function searchEmployees() {
  const query = $("employeeSearch").value.trim().toLowerCase();

  $("employee").value = "";
  selectedEmployee = null;
  $("hourlyRate").value = "";
  resetPunches();
  clearCalculation();

  const suggestions = $("employeeSuggestions");

  if (!query) {
    suggestions.hidden = true;
    return;
  }

  const matches = employees.filter(employee => {
    const code = getEmployeeCode(employee).toLowerCase();
    const name = String(getEmployeeName(employee)).toLowerCase();
    return name.includes(query) || code.includes(query);
  }).slice(0, 50);

  if (!matches.length) {
    suggestions.innerHTML =
      '<div class="employee-no-results">لا توجد نتائج مطابقة.</div>';
  } else {
    suggestions.innerHTML = matches.map(employee => `
      <div class="employee-suggestion"
           data-code="${escapeHtml(getEmployeeCode(employee))}">
        <strong>${escapeHtml(getEmployeeName(employee))}</strong>
        <small>كود الموظف: ${escapeHtml(getEmployeeCode(employee))}</small>
      </div>
    `).join("");
  }

  suggestions.hidden = false;
}

async function selectEmployee(event) {
  const item = event.target.closest(".employee-suggestion");
  if (!item) return;

  const code = item.dataset.code;
  const employee = employees.find(item =>
    getEmployeeCode(item) === code
  );

  if (!employee) return;

  $("employee").innerHTML =
    `<option value="${escapeHtml(code)}" selected>${escapeHtml(getEmployeeName(employee))}</option>`;
  $("employeeSearch").value =
    `${getEmployeeName(employee)} - ${code}`;
  $("employeeSuggestions").hidden = true;

  await onEmployeeChange();
}

function hideEmployeeSuggestions(event) {
  if (
    !$("employeeSearch").contains(event.target) &&
    !$("employeeSuggestions").contains(event.target)
  ) {
    $("employeeSuggestions").hidden = true;
  }
}

async function onEmployeeChange() {
  const code = $("employee").value;

  selectedEmployee = employees.find(employee =>
    getEmployeeCode(employee) === code
  );

  $("hourlyRate").value = selectedEmployee
    ? money(getRate(selectedEmployee))
    : "";

  resetPunches();
  clearCalculation();
  resetDoubleDeductionDefaults();

  if (!code) return;

  try {
    const result = await apiGet("fingerprints", {
      employeeCode: code
    });

    fingerprints = getArray(result).filter(isValidPunch);

    fillPunchSelects();

  } catch (error) {
    showMessage(error.message, "error");
  }
}

function setupDoubleDeductionControls() {
  const lateCheckbox = $("doubleLateDeduction");
  if (!lateCheckbox) return;

  const lateLabel = lateCheckbox.closest("label");
  if (!lateLabel) return;

  lateCheckbox.checked = true;

  if (!$("doubleEarlyDeduction")) {
    const earlyLabel = document.createElement("label");
    earlyLabel.className = lateLabel.className;
    earlyLabel.innerHTML = `
      <input id="doubleEarlyDeduction" type="checkbox" checked>
      <span>مضاعفة خصم الانصراف المبكر (× 2)</span>
    `;

    lateLabel.insertAdjacentElement("afterend", earlyLabel);
  }

  $("doubleEarlyDeduction").checked = true;
  updateEarlyDeductionLabel();
}

function resetDoubleDeductionDefaults() {
  $("doubleLateDeduction").checked = true;
  $("doubleEarlyDeduction").checked = true;
  updateEarlyDeductionLabel();
}

function updateEarlyDeductionLabel() {
  const checkbox = $("doubleEarlyDeduction");
  const label = $("earlyDeduction")
    ?.closest(".summary-card")
    ?.querySelector("span");

  if (!checkbox || !label) return;

  label.textContent = checkbox.checked
    ? "خصم الانصراف المبكر × 2"
    : "خصم الانصراف المبكر";
}

/* =========================
   Fingerprints
========================= */

function isValidPunch(punch) {
  const approved = punch.IsApproved ?? punch.isApproved;
  const classification =
    punch.FinalClassification ?? punch.finalClassification;

  return isApproved(approved) &&
    ["حضور", "انصراف"].includes(String(classification || "").trim()) &&
    getRecordKey(punch) !== "";
}

function isApproved(value) {
  return value === true ||
    String(value).trim().toLowerCase() === "true";
}

function fillPunchSelects() {
  const attendance = fingerprints.filter(
    punch => getClassification(punch) === "حضور"
  );

  const departure = fingerprints.filter(
    punch => getClassification(punch) === "انصراف"
  );

  fillPunchSelect("attendance", attendance, "اختر بصمة الحضور");
  fillPunchSelect("departure", departure, "اختر بصمة الانصراف");

  $("attendance").disabled = attendance.length === 0;
  $("departure").disabled = departure.length === 0;

  if (!attendance.length || !departure.length) {
    showMessage(
      "لا توجد بصمات حضور وانصراف معتمدة كافية لهذا الموظف.",
      "error"
    );
  }
}

function fillPunchSelect(id, records, placeholder) {
  const select = $(id);

  select.innerHTML = `<option value="">${placeholder}</option>`;

  records.forEach(punch => {
    const option = document.createElement("option");

    option.value = getRecordKey(punch);
    option.textContent = formatPunchLabel(punch);

    select.appendChild(option);
  });
}

function formatPunchLabel(punch) {
  const date = parsePunchDate(getPunchDate(punch));
  const time = parsePunchTime(getPunchTime(punch));

  return `${formatArabicDate(date)} — ${formatArabicTime(time)}`;
}

function updatePunchInfo() {
  const attendance = findPunch($("attendance").value);
  const departure = findPunch($("departure").value);

  $("attendanceInfo").textContent = attendance
    ? formatPunchLabel(attendance)
    : "لم يتم اختيار بصمة حضور.";

  $("departureInfo").textContent = departure
    ? formatPunchLabel(departure)
    : "لم يتم اختيار بصمة انصراف.";

  updatePlannedDateDisplay();
  clearCalculation();
}

function findPunch(recordKey) {
  return fingerprints.find(punch =>
    String(getRecordKey(punch)) === String(recordKey)
  );
}

/* =========================
   Date and time parsing
========================= */

function parsePunchDate(value) {
  if (!value) {
    throw new Error("تاريخ البصمة غير موجود.");
  }

  const text = String(value).trim();

  // ISO: 2026-11-15 أو 2026-11-15T...
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);

  if (match) {
    return makeValidDate(
      Number(match[1]),
      Number(match[2]),
      Number(match[3])
    );
  }

  // DD-MM-YYYY أو DD/MM/YYYY
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);

  if (match) {
    return makeValidDate(
      Number(match[3]),
      Number(match[2]),
      Number(match[1])
    );
  }

  // صيغة تاريخ إنجليزية مثل Sun Dec 15 2026
  const parsed = new Date(text);

  if (!Number.isNaN(parsed.getTime())) {
    return makeValidDate(
      parsed.getFullYear(),
      parsed.getMonth() + 1,
      parsed.getDate()
    );
  }

  throw new Error(`تعذر قراءة تاريخ البصمة: ${text}`);
}

function makeValidDate(year, month, day) {
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error("تاريخ البصمة غير صحيح.");
  }

  return date;
}

function parsePunchTime(value) {
  if (value === null || value === undefined || value === "") {
    throw new Error("وقت البصمة غير موجود.");
  }

  // Google Sheets Date Object أو تاريخ كامل
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return {
      hour: value.getHours(),
      minute: value.getMinutes()
    };
  }

  const text = String(value).trim();

  // صيغة Date string مثل:
  // Sat Dec 30 1899 08:30:00 GMT+0205 (...)
  const dateObjectMatch = text.match(
    /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s+GMT[+-]\d{4}/i
  );

  if (dateObjectMatch) {
    const hour = Number(dateObjectMatch[1]);
    const minute = Number(dateObjectMatch[2]);

    if (hour > 23 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return { hour, minute };
  }

  // 8:30 ص أو 8:30 م
  const arabicPeriod = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(ص|م)$/
  );

  if (arabicPeriod) {
    let hour = Number(arabicPeriod[1]);
    const minute = Number(arabicPeriod[2]);

    if (hour < 1 || hour > 12 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    if (arabicPeriod[4] === "ص") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }

    return { hour, minute };
  }

  // 8:30 AM أو 8:30 PM
  const englishPeriod = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i
  );

  if (englishPeriod) {
    let hour = Number(englishPeriod[1]);
    const minute = Number(englishPeriod[2]);
    const period = englishPeriod[4].toUpperCase();

    if (hour < 1 || hour > 12 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    if (period === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }

    return { hour, minute };
  }

  // 08:30 أو 08:30:00
  const normalTime = text.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/
  );

  if (normalTime) {
    const hour = Number(normalTime[1]);
    const minute = Number(normalTime[2]);

    if (hour > 23 || minute > 59) {
      throw new Error("وقت البصمة غير صحيح.");
    }

    return { hour, minute };
  }

  throw new Error(`تعذر قراءة وقت البصمة: ${text}`);
}




































/* =========================
   Helpers
========================= */

function getArray(result) {
  if (Array.isArray(result)) return result;

  return result.records ||
    result.data ||
    result.employees ||
    result.fingerprints ||
    result.shifts ||
    [];
}

function getEmployeeCode(employee) {
  return String(
    employee.EmployeeCode ??
    employee.employeeCode ??
    employee.code ??
    ""
  );
}

function getEmployeeName(employee) {
  return employee.EmployeeName ??
    employee.employeeName ??
    employee.name ??
    "";
}

function getRate(employee) {
  return Number(
    employee?.HourlyRate ??
    employee?.hourlyRate ??
    employee?.rate ??
    0
  );
}

function getRecordKey(punch) {
  return punch.RecordKey ??
    punch.recordKey ??
    punch.recordID ??
    punch.id ??
    "";
}

function getClassification(punch) {
  return String(
    punch.FinalClassification ??
    punch.finalClassification ??
    ""
  ).trim();
}

function getPunchDate(punch) {
  return punch.Date ??
    punch.date ??
    punch.AttendanceDate ??
    punch.attendanceDate ??
    "";
}

function getPunchTime(punch) {
  return punch.Time ??
    punch.time ??
    punch.AttendanceTime ??
    punch.attendanceTime ??
    "";
}

function formatDateForApi(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function duration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;

  return `${hours} ساعة و ${remaining} دقيقة`;
}

function money(value) {
  return `${Number(value || 0).toFixed(2)} ج.م`;
}

function invalidateCalculation() {
  clearCalculation();
}

function clearCalculation() {
  lastCalculation = null;
  $("calculationResults").classList.add("hidden");
}

function resetPunches() {
  fingerprints = [];

  $("attendance").innerHTML =
    '<option value="">اختر الموظف أولًا</option>';

  $("departure").innerHTML =
    '<option value="">اختر الموظف أولًا</option>';

  $("attendance").disabled = true;
  $("departure").disabled = true;

  $("attendanceInfo").textContent =
    "لم يتم اختيار بصمة حضور.";

  $("departureInfo").textContent =
    "لم يتم اختيار بصمة انصراف.";

  $("plannedDateDisplay").textContent =
    "سيتم تحديده من تاريخ بصمة الحضور";
}

function showMessage(message, type) {
  const box = $("message");

  box.textContent = message;
  box.className = `message ${type}`;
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

/* =========================
   API
========================= */

async function apiGet(action, params = {}) {
  const query = new URLSearchParams({
    action,
    ...params
  });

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