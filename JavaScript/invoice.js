
/* =========================================
   TS LOGGER - EMPLOYEE INVOICE
   Employee Search + All Employees Report
========================================= */

const API_CONFIG = {
  EMPLOYEES_SHEET_ID:
    "1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw",

  EMPLOYEES_SHEET_NAME: "Employees",

  SHIFTS_SHEET_ID:
    "1dhpJ4DcGS6gmE4UG5PlxMKtnsNOEca4ut7ssE7zN0Wg",

  SHIFTS_SHEET_NAME: "Shifts",

  INVOICES_API:
    "https://script.google.com/macros/s/AKfycbzKyPWC183qOzCeX0FH4eEC-e3QAnaiaKydKkIpDoUwNiFUkFnV2JJLIhWwHkAcXuoF/exec"
};

let employees = [];
let allShifts = [];
let currentInvoice = null;
let allEmployeesReport = null;
let selectedEmployee = null;

/* =========================================
   BASIC HELPERS
========================================= */

function $(id) {
  return document.getElementById(id);
}

function num(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function money(value) {
  return num(value).toFixed(2);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showMessage(message, type = "success") {
  const element = $("message");
  if (!element) return;

  element.textContent = message;
  element.className = `message ${type}`;
}

function hideMessage() {
  const element = $("message");
  if (!element) return;

  element.className = "message hidden";
}

function showReportMessage(message, type = "success") {
  const element = $("allReportMessage");
  if (!element) return;

  element.textContent = message;
  element.className = `message ${type}`;
}

function hideReportMessage() {
  const element = $("allReportMessage");
  if (!element) return;

  element.className = "message hidden";
}

function isIgnoreAbsenceEnabled() {
  const checkbox = $("ignoreAbsenceCheck");
  return checkbox ? Boolean(checkbox.checked) : false;
}

function formatDate(dateString) {
  if (!dateString) return "—";

  const parts = String(dateString).split("-");
  if (parts.length !== 3) return dateString;

  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getDateObject(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getDayName(dateString) {
  return getDateObject(dateString).toLocaleDateString("ar-EG", {
    weekday: "long"
  });
}

function getDateRange(startDate, endDate) {
  const dates = [];
  const current = getDateObject(startDate);
  const end = getDateObject(endDate);

  while (current <= end) {
    const year = current.getFullYear();
    const month = String(current.getMonth() + 1).padStart(2, "0");
    const day = String(current.getDate()).padStart(2, "0");

    dates.push(`${year}-${month}-${day}`);
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

function setButtonLoading(button, loading, loadingText, normalText) {
  if (!button) return;

  button.disabled = loading;
  button.textContent = loading ? loadingText : normalText;
}

/* =========================================
   GVIZ VALUE CONVERSION
========================================= */

function normalizeDate(value) {
  if (!value) return "";

  const text = String(value).trim();

  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const dateMatch = text.match(
    /^Date\((\d+),(\d+),(\d+)(?:,.*)?\)$/
  );

  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]) + 1;
    const day = Number(dateMatch[3]);

    return [
      year,
      String(month).padStart(2, "0"),
      String(day).padStart(2, "0")
    ].join("-");
  }

  const parsed = new Date(text);

  if (!Number.isNaN(parsed.getTime())) {
    return [
      parsed.getFullYear(),
      String(parsed.getMonth() + 1).padStart(2, "0"),
      String(parsed.getDate()).padStart(2, "0")
    ].join("-");
  }

  return text;
}

function normalizeTime(value, formattedValue = "") {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  if (value instanceof Date) {
    return [
      String(value.getHours()).padStart(2, "0"),
      String(value.getMinutes()).padStart(2, "0")
    ].join(":");
  }

  if (formattedValue) {
    const formatted = String(formattedValue).trim();

    const formattedMatch = formatted.match(
      /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i
    );

    if (formattedMatch) {
      let hours = Number(formattedMatch[1]);
      const minutes = formattedMatch[2];
      const period = (formattedMatch[4] || "").toUpperCase();

      if (period === "PM" && hours < 12) hours += 12;
      if (period === "AM" && hours === 12) hours = 0;

      return `${String(hours).padStart(2, "0")}:${minutes}`;
    }
  }

  const text = String(value).trim();

  const dateMatch = text.match(
    /^Date\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)$/
  );

  if (dateMatch) {
    return `${String(Number(dateMatch[4])).padStart(2, "0")}:${String(Number(dateMatch[5])).padStart(2, "0")}`;
  }

  const jsDateMatch = text.match(
    /1899.*?(\d{1,2}):(\d{2})(?::\d{2})?/
  );

  if (jsDateMatch) {
    return `${String(Number(jsDateMatch[1])).padStart(2, "0")}:${jsDateMatch[2]}`;
  }

  const timeMatch = text.match(/^(\d{1,2}):(\d{2})/);

  if (timeMatch) {
    return `${String(Number(timeMatch[1])).padStart(2, "0")}:${timeMatch[2]}`;
  }

  return text;
}

function convertGvizCell(cell, columnName) {
  if (!cell || cell.v === null || cell.v === undefined) {
    return "";
  }

  const value = cell.v;
  const formatted = cell.f || "";

  if (
    /Date$/i.test(columnName) ||
    columnName === "PlannedStartDate"
  ) {
    return normalizeDate(value);
  }

  if (
    /Time$/i.test(columnName) ||
    columnName === "AttendanceTime" ||
    columnName === "DepartureTime"
  ) {
    return normalizeTime(value, formatted);
  }

  return value;
}

/* =========================================
   GOOGLE SHEETS READER
========================================= */

async function readGoogleSheet(sheetID, sheetName) {
  const url =
    `https://docs.google.com/spreadsheets/d/${sheetID}/gviz/tq` +
    `?tqx=out:json&headers=1&sheet=${encodeURIComponent(sheetName)}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Google Sheets Error: ${response.status}`);
  }

  const responseText = await response.text();

  const start = responseText.indexOf("{");
  const end = responseText.lastIndexOf("}");

  if (start === -1 || end === -1) {
    throw new Error("Google Sheets returned an invalid response.");
  }

  const result = JSON.parse(
    responseText.substring(start, end + 1)
  );

  if (!result.table) {
    throw new Error("Unable to read the spreadsheet.");
  }

  const columns = result.table.cols.map((column, index) => {
    return column.label || column.id || `Column${index}`;
  });

  return result.table.rows.map(row => {
    const item = {};

    row.c.forEach((cell, index) => {
      if (index >= columns.length) return;

      const columnName = columns[index];
      item[columnName] = convertGvizCell(cell, columnName);
    });

    return item;
  });
}

/* =========================================
   INVOICES API
========================================= */

async function invoiceAPI(action, data = {}) {
  if (
    !API_CONFIG.INVOICES_API ||
    API_CONFIG.INVOICES_API.includes("PUT_YOUR")
  ) {
    throw new Error(
      "ضع رابط Web App الخاص بالفواتير داخل INVOICES_API."
    );
  }

  const readActions = ["list", "get"];
  let url = API_CONFIG.INVOICES_API;
  const options = {};

  if (readActions.includes(action)) {
    const params = new URLSearchParams({
      action,
      ...data
    });

    url += `?${params.toString()}`;
  } else {
    options.method = "POST";
    options.headers = {
      "Content-Type": "text/plain;charset=utf-8"
    };

    options.body = JSON.stringify({
      action,
      ...data
    });
  }

  const response = await fetch(url, options);

  if (!response.ok) {
    throw new Error(`Invoices API Error: ${response.status}`);
  }

  const result = await response.json();

  if (!result.success) {
    throw new Error(result.message || "Invoice API request failed.");
  }

  return result;
}

/* =========================================
   LOAD EMPLOYEES
========================================= */

async function loadEmployees() {
  const select = $("employeeSelect");

  if (select) {
    select.innerHTML = '<option value="">جاري تحميل الموظفين...</option>';
  }

  employees = await readGoogleSheet(
    API_CONFIG.EMPLOYEES_SHEET_ID,
    API_CONFIG.EMPLOYEES_SHEET_NAME
  );

  employees = employees.filter(employee => {
    return employee.EmployeeCode !== null &&
      employee.EmployeeCode !== undefined &&
      String(employee.EmployeeCode).trim() !== "";
  });

  if (select) {
    select.innerHTML = '<option value="">اختر الموظف</option>';

    employees.forEach(employee => {
      const option = document.createElement("option");

      option.value = employee.EmployeeCode;
      option.textContent =
        `${employee.EmployeeName || "بدون اسم"} - ${employee.EmployeeCode}`;

      select.appendChild(option);
    });
  }

  setupEmployeeSearch();
}

/* =========================================
   EMPLOYEE LIVE SEARCH
========================================= */

function setupEmployeeSearch() {
  const searchInput = $("employeeSearch");
  const select = $("employeeSelect");
  const suggestions = $("employeeSuggestions");

  if (!searchInput || !select || !suggestions) return;

  searchInput.value = selectedEmployee
    ? `${selectedEmployee.EmployeeName || "بدون اسم"} - ${selectedEmployee.EmployeeCode}`
    : "";

  select.value = selectedEmployee
    ? String(selectedEmployee.EmployeeCode)
    : "";

  function hideSuggestions() {
    suggestions.classList.add("hidden");
    suggestions.innerHTML = "";
  }

  function renderSuggestions(query) {
    const searchTerm = query.trim().toLowerCase();

    if (!searchTerm) {
      hideSuggestions();
      return;
    }

    const matches = employees.filter(employee => {
      const name = String(employee.EmployeeName || "").toLowerCase();
      const code = String(employee.EmployeeCode || "").toLowerCase();

      return name.includes(searchTerm) || code.includes(searchTerm);
    }).slice(0, 30);

    if (!matches.length) {
      suggestions.innerHTML = `
        <div class="employee-suggestions-empty">
          لا توجد نتائج مطابقة.
        </div>
      `;

      suggestions.classList.remove("hidden");
      return;
    }

    suggestions.innerHTML = matches.map(employee => `
      <div
        class="employee-suggestion-item"
        data-employee-code="${escapeHTML(employee.EmployeeCode)}"
      >
        <span class="employee-suggestion-name">
          ${escapeHTML(employee.EmployeeName || "بدون اسم")}
        </span>

        <span class="employee-suggestion-code">
          ${escapeHTML(employee.EmployeeCode)}
        </span>
      </div>
    `).join("");

    suggestions.classList.remove("hidden");
  }

  searchInput.oninput = () => {
    selectedEmployee = null;
    select.value = "";
    renderSuggestions(searchInput.value);
  };

  searchInput.onfocus = () => {
    if (searchInput.value.trim()) {
      renderSuggestions(searchInput.value);
    }
  };

  suggestions.onclick = event => {
    const item = event.target.closest("[data-employee-code]");
    if (!item) return;

    const code = item.dataset.employeeCode;

    const employee = employees.find(item => {
      return String(item.EmployeeCode) === String(code);
    });

    if (!employee) return;

    selectedEmployee = employee;
    select.value = String(employee.EmployeeCode);

    searchInput.value =
      `${employee.EmployeeName || "بدون اسم"} - ${employee.EmployeeCode}`;

    hideSuggestions();
  };

  searchInput.onkeydown = event => {
    if (event.key === "Escape") {
      hideSuggestions();
    }

    if (event.key === "Enter") {
      event.preventDefault();

      const firstItem = suggestions.querySelector(
        "[data-employee-code]"
      );

      if (firstItem) {
        firstItem.click();
      }
    }
  };

  document.addEventListener("click", event => {
    if (
      !event.target.closest(".employee-search-wrapper")
    ) {
      hideSuggestions();
    }
  });
}

function getSelectedEmployee() {
  const code = $("employeeSelect")?.value;

  if (!code) return null;

  return employees.find(employee => {
    return String(employee.EmployeeCode) === String(code);
  }) || null;
}

/* =========================================
   LOAD SHIFTS
========================================= */

async function loadShifts() {
  allShifts = await readGoogleSheet(
    API_CONFIG.SHIFTS_SHEET_ID,
    API_CONFIG.SHIFTS_SHEET_NAME
  );

  return allShifts;
}

function getShiftDate(shift) {
  return normalizeDate(
    shift.PlannedStartDate || shift.AttendanceDate
  );
}

function getEmployeeShifts(employeeCode, startDate, endDate) {
  return allShifts.filter(shift => {
    const sameEmployee =
      String(shift.EmployeeCode) === String(employeeCode);

    const date = getShiftDate(shift);

    return sameEmployee && date >= startDate && date <= endDate;
  });
}

/* =========================================
   DAILY DATA
========================================= */

function buildDailyRows(
  shifts,
  startDate,
  endDate,
  ignoreAbsence = false
) {
  const dates = getDateRange(startDate, endDate);
  const grouped = {};

  shifts.forEach(shift => {
    const date = getShiftDate(shift);
    if (!date) return;

    if (!grouped[date]) grouped[date] = [];
    grouped[date].push(shift);
  });

  const rows = [];

  dates.forEach(date => {
    const dayShifts = grouped[date] || [];

    if (!dayShifts.length) {
      if (ignoreAbsence) return;

      rows.push({
        date,
        day: getDayName(date),
        status: "غياب",
        attendance: "",
        departure: "",
        actualHours: 0,
        plannedHours: 0,
        plannedAmount: 0,
        extra: 0,
        incentives: 0,
        lateDeduction: 0,
        earlyDeduction: 0,
        advances: 0,
        generalDiscount: 0,
        finalNet: 0
      });

      return;
    }

    let actualMinutes = 0;
    let plannedHours = 0;
    let plannedAmount = 0;
    let extra = 0;
    let lateDeduction = 0;
    let earlyDeduction = 0;
    let advances = 0;
    let discountTotal = 0;
    let finalNet = 0;

    const attendanceTimes = [];
    const departureTimes = [];

    dayShifts.forEach(shift => {
      actualMinutes += num(shift.ActualWorkMinutes);
      plannedHours += num(shift.PlannedHours);
      plannedAmount += num(shift.PlannedAmount);

      extra += num(shift.BonusTotal);

      lateDeduction += num(shift.LateDeduction);
      earlyDeduction += num(shift.EarlyLeaveDeduction);

      advances += num(shift.AdvanceTotal);
      discountTotal += num(shift.DiscountTotal);
      finalNet += num(shift.FinalNet);

      if (shift.AttendanceTime) {
        attendanceTimes.push(String(shift.AttendanceTime));
      }

      if (shift.DepartureTime) {
        departureTimes.push(String(shift.DepartureTime));
      }
    });

    const generalDiscount = Math.max(
      0,
      discountTotal - lateDeduction - earlyDeduction
    );

    const hasAttendance = dayShifts.some(shift => {
      return Boolean(
        shift.AttendanceTime ||
        shift.AttendanceRecordKey ||
        num(shift.ActualWorkMinutes) > 0
      );
    });

    if (!hasAttendance && ignoreAbsence) return;

    rows.push({
      date,
      day: getDayName(date),
      status: hasAttendance ? "حضور" : "غياب",

      attendance: attendanceTimes.sort()[0] || "",
      departure: departureTimes.sort().at(-1) || "",

      actualHours: actualMinutes / 60,
      plannedHours,
      plannedAmount,

      extra,
      incentives: 0,

      lateDeduction,
      earlyDeduction,
      advances,
      generalDiscount,

      finalNet
    });
  });

  return rows;
}

/* =========================================
   CALCULATE TOTALS
========================================= */

function calculateTotals(rows, ignoreAbsence = false) {
  const totals = {
    attendanceDays: 0,
    absentDays: 0,

    actualHours: 0,
    plannedHours: 0,
    plannedAmount: 0,

    extra: 0,
    incentives: 0,

    lateDeduction: 0,
    earlyDeduction: 0,
    advances: 0,
    generalDiscount: 0,

    totalEntitlements: 0,
    totalDeductions: 0,
    netSalary: 0
  };

  rows.forEach(row => {
    if (row.status === "حضور") {
      totals.attendanceDays++;
    } else if (!ignoreAbsence) {
      totals.absentDays++;
    }

    totals.actualHours += row.actualHours;
    totals.plannedHours += row.plannedHours;
    totals.plannedAmount += row.plannedAmount;

    totals.extra += row.extra;
    totals.incentives += row.incentives;

    totals.lateDeduction += row.lateDeduction;
    totals.earlyDeduction += row.earlyDeduction;
    totals.advances += row.advances;
    totals.generalDiscount += row.generalDiscount;

    totals.netSalary += row.finalNet;
  });

  if (ignoreAbsence) {
    totals.absentDays = 0;
  }

  totals.totalEntitlements =
    totals.plannedAmount +
    totals.extra +
    totals.incentives;

  totals.totalDeductions =
    totals.lateDeduction +
    totals.earlyDeduction +
    totals.advances +
    totals.generalDiscount;

  return totals;
}

/* =========================================
   RENDER INVOICE TABLE
========================================= */

function renderInvoice(invoice) {
  currentInvoice = invoice;

  $("invoicePeriod").textContent =
    `من تاريخ ${formatDate(invoice.periodStart)} إلى تاريخ ${formatDate(invoice.periodEnd)}`;

  $("invoiceEmployee").textContent = invoice.employeeName;

  $("attendanceDays").textContent =
    `${invoice.totals.attendanceDays} يوم`;

  $("absentDays").textContent =
    `${invoice.totals.absentDays} يوم`;

  $("hourlyRate").textContent =
    `${money(invoice.hourlyRate)} جنيه`;

  $("totalEntitlements").textContent =
    `${money(invoice.totals.totalEntitlements)} جنيه`;

  $("totalDeductions").textContent =
    `${money(invoice.totals.totalDeductions)} جنيه`;

  $("netSalary").textContent =
    `${money(invoice.totals.netSalary)} جنيه`;

  const tbody = $("shiftsTable");

  if (!invoice.rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="14" class="empty">لا توجد أيام لعرضها.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = invoice.rows.map(row => {
    const rowClass = row.status === "حضور"
      ? "present-row"
      : "absent-row";

    return `
      <tr class="${rowClass}">
        <td>${formatDate(row.date)}</td>
        <td>${escapeHTML(row.day)}</td>
        <td>${escapeHTML(row.status)}</td>
        <td>${escapeHTML(row.attendance || "—")}</td>
        <td>${escapeHTML(row.departure || "—")}</td>
        <td>${money(row.actualHours)}</td>
        <td>${money(row.plannedHours)}</td>
        <td>${money(row.plannedAmount)}</td>
        <td>${money(row.extra)}</td>
        <td>${money(row.incentives)}</td>
        <td>${money(row.lateDeduction)}</td>
        <td>${money(row.earlyDeduction)}</td>
        <td>${money(row.advances)}</td>
        <td>${money(row.generalDiscount)}</td>
      </tr>
    `;
  }).join("");

  renderTotalsRow(invoice.totals);
}

function renderTotalsRow(totals) {
  const combinedExtraIncentives =
    num(totals.extra) + num(totals.incentives);

  $("invoiceTotals").innerHTML = `
    <tr>
      <td colspan="5">الإجمالي</td>
      <td>${money(totals.actualHours)}</td>
      <td>${money(totals.plannedHours)}</td>
      <td>${money(totals.plannedAmount)}</td>
      <td>${money(combinedExtraIncentives)}</td>
      <td>${money(totals.lateDeduction)}</td>
      <td>${money(totals.earlyDeduction)}</td>
      <td>${money(totals.advances)}</td>
      <td>${money(totals.generalDiscount)}</td>
    </tr>
  `;
}

/* =========================================
   GENERATE SINGLE EMPLOYEE INVOICE
========================================= */

async function generateInvoice() {
  hideMessage();

  const employee = getSelectedEmployee();
  const startDate = $("startDate").value;
  const endDate = $("endDate").value;
  const ignoreAbsence = isIgnoreAbsenceEnabled();

  if (!employee) {
    showMessage("اختر الموظف أولاً.", "error");
    return;
  }

  if (!startDate || !endDate) {
    showMessage("حدد تاريخ البداية والنهاية.", "error");
    return;
  }

  if (startDate > endDate) {
    showMessage(
      "تاريخ البداية يجب أن يكون قبل تاريخ النهاية.",
      "error"
    );
    return;
  }

  const button = $("generateBtn");

  setButtonLoading(
    button,
    true,
    "جاري تجهيز الكشف...",
    "عرض كشف الحساب"
  );

  try {
    await loadShifts();

    const shifts = getEmployeeShifts(
      employee.EmployeeCode,
      startDate,
      endDate
    );

    if (!shifts.length) {
      currentInvoice = null;

      $("registerBtn").disabled = true;
      $("printBtn").disabled = true;

      $("shiftsTable").innerHTML = `
        <tr>
          <td colspan="14" class="empty">
            لا توجد شيفتات مسجلة لهذا الموظف خلال الفترة.
          </td>
        </tr>
      `;

      $("invoiceTotals").innerHTML = `
        <tr><td colspan="14">لا توجد إجماليات.</td></tr>
      `;

      showMessage(
        "لا توجد شيفتات لهذا الموظف في الفترة المحددة، لذلك لم يتم إنشاء فاتورة.",
        "error"
      );

      return;
    }

    const rows = buildDailyRows(
      shifts,
      startDate,
      endDate,
      ignoreAbsence
    );

    const totals = calculateTotals(rows, ignoreAbsence);

    const invoice = {
      employeeCode: employee.EmployeeCode,
      employeeName: employee.EmployeeName || "",
      hourlyRate: num(employee.HourlyRate),

      periodStart: startDate,
      periodEnd: endDate,
      issueDate: new Date().toISOString(),

      rows,
      totals
    };

    renderInvoice(invoice);

    $("registerBtn").disabled = false;
    $("printBtn").disabled = false;

    showMessage("تم تجهيز كشف الحساب بنجاح.");

  } catch (error) {
    console.error("Generate Invoice Error:", error);
    showMessage(error.message, "error");

  } finally {
    setButtonLoading(
      button,
      false,
      "جاري تجهيز الكشف...",
      "عرض كشف الحساب"
    );
  }
}

/* =========================================
   REGISTER INVOICE
========================================= */

async function registerInvoice() {
  if (!currentInvoice || !currentInvoice.rows.length) {
    showMessage("لا يوجد كشف حساب جاهز للتسجيل.", "error");
    return;
  }

  const confirmed = confirm(
    "هل تريد تسجيل الفاتورة وحفظ نسخة ثابتة منها في الأرشيف؟"
  );

  if (!confirmed) return;

  const button = $("registerBtn");

  setButtonLoading(
    button,
    true,
    "جاري التسجيل...",
    "تسجيل الفاتورة"
  );

  try {
    const totals = currentInvoice.totals;

    const data = {
      EmployeeCode: currentInvoice.employeeCode,
      EmployeeName: currentInvoice.employeeName,

      PeriodStart: currentInvoice.periodStart,
      PeriodEnd: currentInvoice.periodEnd,
      IssueDate: currentInvoice.issueDate,

      AttendanceDays: totals.attendanceDays,
      AbsentDays: totals.absentDays,

      TotalEntitlements: totals.totalEntitlements,
      TotalDeductions: totals.totalDeductions,
      NetSalary: totals.netSalary,

      SnapshotJSON: JSON.stringify(currentInvoice)
    };

    await invoiceAPI("create", { data });

    showMessage(
      "تم تسجيل الفاتورة بنجاح وحفظها في الأرشيف."
    );

    await loadArchive();

  } catch (error) {
    console.error("Register Invoice Error:", error);
    showMessage(error.message, "error");

  } finally {
    setButtonLoading(
      button,
      false,
      "جاري التسجيل...",
      "تسجيل الفاتورة"
    );
  }
}

/* =========================================
   PRINT
========================================= */

function printInvoice() {
  if (!currentInvoice) {
    showMessage("اعرض كشف الحساب أولاً.", "error");
    return;
  }

  window.print();
}

/* =========================================
   ARCHIVE
========================================= */

async function loadArchive() {
  const tbody = $("archiveTable");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="empty">جاري تحميل الأرشيف...</td>
    </tr>
  `;

  try {
    const result = await invoiceAPI("list");
    const invoices = result.data || [];

    if (!invoices.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="empty">لا توجد فواتير مسجلة.</td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = invoices.map(invoice => `
      <tr>
        <td>${escapeHTML(String(invoice.InvoiceID).substring(0, 8))}</td>
        <td>${escapeHTML(invoice.EmployeeName)}</td>
        <td>
          ${formatDate(invoice.PeriodStart)}
          -
          ${formatDate(invoice.PeriodEnd)}
        </td>
        <td>${num(invoice.AttendanceDays)}</td>
        <td>${num(invoice.AbsentDays)}</td>
        <td>${money(invoice.NetSalary)} جنيه</td>
        <td><span class="status">مسجلة</span></td>
        <td>
          <button
            class="small-btn"
            data-invoice-id="${escapeHTML(invoice.InvoiceID)}"
          >عرض</button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll("[data-invoice-id]").forEach(button => {
      button.addEventListener("click", () => {
        viewInvoice(button.dataset.invoiceId);
      });
    });

  } catch (error) {
    console.error("Archive Error:", error);

    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="empty">
          ${escapeHTML(error.message)}
        </td>
      </tr>
    `;
  }
}

/* =========================================
   VIEW SAVED INVOICE
========================================= */

async function viewInvoice(id) {
  try {
    const result = await invoiceAPI("get", { id });
    const invoice = result.data;
    const snapshot = JSON.parse(invoice.SnapshotJSON);

    $("invoiceDetails").innerHTML = `
      <div class="detail-grid">
        <div class="detail-item">
          <span>الموظف</span>
          ${escapeHTML(invoice.EmployeeName)}
        </div>

        <div class="detail-item">
          <span>كود الموظف</span>
          ${escapeHTML(invoice.EmployeeCode)}
        </div>

        <div class="detail-item">
          <span>بداية الفترة</span>
          ${formatDate(invoice.PeriodStart)}
        </div>

        <div class="detail-item">
          <span>نهاية الفترة</span>
          ${formatDate(invoice.PeriodEnd)}
        </div>

        <div class="detail-item">
          <span>أيام الحضور</span>
          ${num(invoice.AttendanceDays)}
        </div>

        <div class="detail-item">
          <span>أيام الغياب</span>
          ${num(invoice.AbsentDays)}
        </div>

        <div class="detail-item">
          <span>إجمالي الاستحقاقات</span>
          ${money(invoice.TotalEntitlements)} جنيه
        </div>

        <div class="detail-item">
          <span>إجمالي الخصومات</span>
          ${money(invoice.TotalDeductions)} جنيه
        </div>

        <div class="detail-item">
          <span>صافي الراتب</span>
          ${money(invoice.NetSalary)} جنيه
        </div>

        <div class="detail-item">
          <span>عدد أيام الكشف</span>
          ${(snapshot.rows || []).length}
        </div>

        <div class="detail-item">
          <span>قيمة ساعة الموظف وقت إنشاء الكشف</span>
          ${money(snapshot.hourlyRate)} جنيه
        </div>
      </div>
    `;

    $("invoiceModal").classList.remove("hidden");

  } catch (error) {
    alert(error.message);
  }
}

/* =========================================
   ALL EMPLOYEES REPORT
========================================= */

function createEmptyReportTotals() {
  return {
    employeeCount: 0,
    shiftCount: 0,

    attendanceDays: 0,
    absentDays: 0,

    actualHours: 0,
    plannedHours: 0,
    plannedAmount: 0,

    extra: 0,
    incentives: 0,

    lateDeduction: 0,
    earlyDeduction: 0,
    advances: 0,
    generalDiscount: 0,

    totalEntitlements: 0,
    totalDeductions: 0,
    netSalary: 0
  };
}

function addEmployeeTotalsToReport(reportTotals, employeeTotals) {
  reportTotals.attendanceDays += employeeTotals.attendanceDays;
  reportTotals.absentDays += employeeTotals.absentDays;

  reportTotals.actualHours += employeeTotals.actualHours;
  reportTotals.plannedHours += employeeTotals.plannedHours;
  reportTotals.plannedAmount += employeeTotals.plannedAmount;

  reportTotals.extra += employeeTotals.extra;
  reportTotals.incentives += employeeTotals.incentives;

  reportTotals.lateDeduction += employeeTotals.lateDeduction;
  reportTotals.earlyDeduction += employeeTotals.earlyDeduction;
  reportTotals.advances += employeeTotals.advances;
  reportTotals.generalDiscount += employeeTotals.generalDiscount;

  reportTotals.totalEntitlements += employeeTotals.totalEntitlements;
  reportTotals.totalDeductions += employeeTotals.totalDeductions;
  reportTotals.netSalary += employeeTotals.netSalary;
}

function buildAllEmployeesReport(startDate, endDate, ignoreAbsence) {
  const reportTotals = createEmptyReportTotals();

  const employeeReports = employees.map(employee => {
    const shifts = getEmployeeShifts(
      employee.EmployeeCode,
      startDate,
      endDate
    );

    const rows = buildDailyRows(
      shifts,
      startDate,
      endDate,
      ignoreAbsence
    );

    const totals = calculateTotals(rows, ignoreAbsence);

    const employeeReport = {
      employeeCode: employee.EmployeeCode,
      employeeName: employee.EmployeeName || "بدون اسم",
      hourlyRate: num(employee.HourlyRate),

      shiftCount: shifts.length,

      periodStart: startDate,
      periodEnd: endDate,

      rows,
      totals
    };

    addEmployeeTotalsToReport(reportTotals, totals);

    reportTotals.shiftCount += shifts.length;

    return employeeReport;
  });

  reportTotals.employeeCount = employeeReports.length;

  return {
    periodStart: startDate,
    periodEnd: endDate,
    ignoreAbsence,
    generatedAt: new Date().toISOString(),

    totals: reportTotals,
    employees: employeeReports
  };
}

/* =========================================
   RENDER ALL REPORT SUMMARY
========================================= */

function renderAllReportSummary(report) {
  const totals = report.totals;

  $("reportEmployeeCount").textContent =
    totals.employeeCount;

  $("reportAttendanceDays").textContent =
    totals.attendanceDays;

  $("reportAbsentDays").textContent =
    totals.absentDays;

  $("reportActualHours").textContent =
    money(totals.actualHours);

  $("reportPlannedHours").textContent =
    money(totals.plannedHours);

  $("reportPlannedAmount").textContent =
    money(totals.plannedAmount);

  $("reportExtra").textContent =
    money(totals.extra + totals.incentives);

  $("reportLateDeduction").textContent =
    money(totals.lateDeduction);

  $("reportEarlyDeduction").textContent =
    money(totals.earlyDeduction);

  $("reportAdvances").textContent =
    money(totals.advances);

  $("reportGeneralDiscount").textContent =
    money(totals.generalDiscount);

  $("reportEntitlements").textContent =
    money(totals.totalEntitlements);

  $("reportDeductions").textContent =
    money(totals.totalDeductions);

  $("reportNetSalary").textContent =
    money(totals.netSalary);

  $("allReportPeriod").textContent =
    `${formatDate(report.periodStart)} - ${formatDate(report.periodEnd)}`;

  $("reportEmployeesCount").textContent =
    `${report.employees.length} موظف`;

  $("allReportSummary").classList.remove("hidden");
}

/* =========================================
   RENDER EMPLOYEES SUMMARY TABLE
========================================= */

function renderAllEmployeesTable(report) {
  const tbody = $("allReportEmployeesTable");
  const tfoot = $("allReportEmployeesTotals");

  if (!tbody || !tfoot) return;

  if (!report.employees.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="16" class="empty">
          لا يوجد موظفون لعرضهم.
        </td>
      </tr>
    `;

    tfoot.innerHTML = "";
    return;
  }

  tbody.innerHTML = report.employees.map((employee, index) => {
    const totals = employee.totals;

    return `
      <tr>
        <td>${index + 1}</td>

        <td>${escapeHTML(employee.employeeCode)}</td>

        <td>${escapeHTML(employee.employeeName)}</td>

        <td>${totals.attendanceDays}</td>

        <td>${totals.absentDays}</td>

        <td>${money(totals.actualHours)}</td>

        <td>${money(totals.plannedAmount)}</td>

        <td>${money(totals.extra + totals.incentives)}</td>

        <td>${money(totals.lateDeduction)}</td>

        <td>${money(totals.earlyDeduction)}</td>

        <td>${money(totals.advances)}</td>

        <td>${money(totals.generalDiscount)}</td>

        <td>${money(totals.totalEntitlements)}</td>

        <td>${money(totals.totalDeductions)}</td>

        <td>${money(totals.netSalary)}</td>

        <td>
          <button
            type="button"
            class="report-details-btn"
            data-report-employee="${index}"
          >
            التفاصيل
          </button>
        </td>
      </tr>
    `;
  }).join("");

  const totals = report.totals;

  tfoot.innerHTML = `
    <tr>
      <td colspan="3">الإجمالي العام</td>

      <td>${totals.attendanceDays}</td>

      <td>${totals.absentDays}</td>

      <td>${money(totals.actualHours)}</td>

      <td>${money(totals.plannedAmount)}</td>

      <td>${money(totals.extra + totals.incentives)}</td>

      <td>${money(totals.lateDeduction)}</td>

      <td>${money(totals.earlyDeduction)}</td>

      <td>${money(totals.advances)}</td>

      <td>${money(totals.generalDiscount)}</td>

      <td>${money(totals.totalEntitlements)}</td>

      <td>${money(totals.totalDeductions)}</td>

      <td>${money(totals.netSalary)}</td>

      <td>—</td>
    </tr>
  `;

  tbody.querySelectorAll("[data-report-employee]").forEach(button => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.reportEmployee);
      renderEmployeeReportDetails(index);
    });
  });
}

/* =========================================
   RENDER EMPLOYEE DAILY DETAILS
========================================= */

function renderEmployeeReportDetails(index) {
  if (!allEmployeesReport) return;

  const employee = allEmployeesReport.employees[index];
  if (!employee) return;

  const container = $("allReportEmployeeDetails");
  if (!container) return;

  const totals = employee.totals;

  const rowsHTML = employee.rows.length
    ? employee.rows.map(row => `
        <tr class="${row.status === "حضور" ? "present-row" : "absent-row"}">
          <td>${formatDate(row.date)}</td>
          <td>${escapeHTML(row.day)}</td>
          <td>${escapeHTML(row.status)}</td>
          <td>${escapeHTML(row.attendance || "—")}</td>
          <td>${escapeHTML(row.departure || "—")}</td>
          <td>${money(row.actualHours)}</td>
          <td>${money(row.plannedHours)}</td>
          <td>${money(row.plannedAmount)}</td>
          <td>${money(row.extra + row.incentives)}</td>
          <td>${money(row.lateDeduction)}</td>
          <td>${money(row.earlyDeduction)}</td>
          <td>${money(row.advances)}</td>
          <td>${money(row.generalDiscount)}</td>
          <td>${money(row.finalNet)}</td>
        </tr>
      `).join("")
    : `
        <tr>
          <td colspan="14" class="empty">
            لا توجد أيام أو ورديات لهذا الموظف خلال الفترة.
          </td>
        </tr>
      `;

  container.innerHTML = `
    <div class="employee-report-card" id="employeeReportCard">

      <div class="employee-report-card-header">
        <div>
          <h3>
            ${escapeHTML(employee.employeeName)}
            - ${escapeHTML(employee.employeeCode)}
          </h3>

          <span>
            ${formatDate(employee.periodStart)}
            -
            ${formatDate(employee.periodEnd)}
          </span>
        </div>

        <span>
          عدد الورديات: ${employee.shiftCount}
        </span>
      </div>

      <div class="report-stats-grid">

        <div class="report-stat-card">
          <span>الحضور</span>
          <strong>${totals.attendanceDays}</strong>
        </div>

        <div class="report-stat-card">
          <span>الغياب</span>
          <strong>${totals.absentDays}</strong>
        </div>

        <div class="report-stat-card">
          <span>ساعات العمل</span>
          <strong>${money(totals.actualHours)}</strong>
        </div>

        <div class="report-stat-card">
          <span>قيمة الورديات</span>
          <strong>${money(totals.plannedAmount)}</strong>
        </div>

        <div class="report-stat-card">
          <span>الإضافي والحوافز</span>
          <strong>${money(totals.extra + totals.incentives)}</strong>
        </div>

        <div class="report-stat-card">
          <span>إجمالي الاستحقاقات</span>
          <strong>${money(totals.totalEntitlements)}</strong>
        </div>

        <div class="report-stat-card">
          <span>إجمالي الاستقطاعات</span>
          <strong>${money(totals.totalDeductions)}</strong>
        </div>

        <div class="report-stat-card report-net-card">
          <span>صافي المستحقات</span>
          <strong>${money(totals.netSalary)}</strong>
        </div>

      </div>

      <div class="table-wrapper">
        <table class="archive-table">

          <thead>
            <tr>
              <th>التاريخ</th>
              <th>اليوم</th>
              <th>الحالة</th>
              <th>الحضور</th>
              <th>الانصراف</th>
              <th>ساعات العمل</th>
              <th>ساعات الوردية</th>
              <th>قيمة الوردية</th>
              <th>إضافي وحوافز</th>
              <th>التأخير</th>
              <th>انصراف مبكر</th>
              <th>السلف</th>
              <th>الخصم</th>
              <th>الصافي</th>
            </tr>
          </thead>

          <tbody>
            ${rowsHTML}
          </tbody>

          <tfoot>
            <tr>
              <td colspan="5">الإجمالي</td>
              <td>${money(totals.actualHours)}</td>
              <td>${money(totals.plannedHours)}</td>
              <td>${money(totals.plannedAmount)}</td>
              <td>${money(totals.extra + totals.incentives)}</td>
              <td>${money(totals.lateDeduction)}</td>
              <td>${money(totals.earlyDeduction)}</td>
              <td>${money(totals.advances)}</td>
              <td>${money(totals.generalDiscount)}</td>
              <td>${money(totals.netSalary)}</td>
            </tr>
          </tfoot>

        </table>
      </div>

    </div>
  `;

  container.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

/* =========================================
   GENERATE ALL EMPLOYEES REPORT
========================================= */

async function generateAllEmployeesReport() {
  hideReportMessage();

  const startDate = $("allReportStartDate")?.value;
  const endDate = $("allReportEndDate")?.value;
  const ignoreAbsence = isIgnoreAbsenceEnabled();

  if (!startDate || !endDate) {
    showReportMessage(
      "حدد تاريخ البداية والنهاية أولاً.",
      "error"
    );
    return;
  }

  if (startDate > endDate) {
    showReportMessage(
      "تاريخ البداية يجب أن يكون قبل تاريخ النهاية.",
      "error"
    );
    return;
  }

  if (!employees.length) {
    showReportMessage(
      "لا توجد بيانات موظفين لإنشاء التقرير.",
      "error"
    );
    return;
  }

  const button = $("generateAllReportBtn");

  setButtonLoading(
    button,
    true,
    "جاري إنشاء التقرير...",
    "إنشاء التقرير الشامل"
  );

  $("exportAllReportBtn").disabled = true;

  try {
    // تحميل الورديات مرة واحدة فقط.
    await loadShifts();

    // استخدام نفس دوال تنظيف وحساب بيانات الموظف الواحد.
    allEmployeesReport = buildAllEmployeesReport(
      startDate,
      endDate,
      ignoreAbsence
    );

    renderAllReportSummary(allEmployeesReport);
    renderAllEmployeesTable(allEmployeesReport);

    $("allReportEmployeeDetails").innerHTML = "";

    $("exportAllReportBtn").disabled = false;

    showReportMessage(
      `تم إنشاء التقرير بنجاح لعدد ${allEmployeesReport.employees.length} موظف.`
    );

  } catch (error) {
    console.error("All Employees Report Error:", error);

    allEmployeesReport = null;

    showReportMessage(error.message, "error");

  } finally {
    setButtonLoading(
      button,
      false,
      "جاري إنشاء التقرير...",
      "إنشاء التقرير الشامل"
    );
  }
}

/* =========================================
   EXCEL HELPERS
========================================= */

function excelFont(size = 10, bold = false, color = "FF000000") {
  return {
    name: "Arial",
    size,
    bold,
    color: { argb: color }
  };
}

function excelBorder() {
  const side = {
    style: "thin",
    color: { argb: "FFBFC7D1" }
  };

  return {
    top: side,
    bottom: side,
    left: side,
    right: side
  };
}

function styleExcelHeader(row) {
  row.height = 26;

  row.eachCell(cell => {
    cell.font = excelFont(10, true);
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true
    };

    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE2E8F0" }
    };

    cell.border = excelBorder();
  });
}

function styleExcelDataRow(row) {
  row.eachCell(cell => {
    cell.font = excelFont(10);
    cell.alignment = {
      horizontal: "center",
      vertical: "middle"
    };

    cell.border = excelBorder();

    if (typeof cell.value === "number") {
      cell.numFmt = "#,##0.00";
    }
  });
}

function safeWorksheetName(name, usedNames) {
  let base = String(name || "Employee")
    .replace(/[\\/*?:[\]]/g, "_")
    .trim()
    .substring(0, 25);

  if (!base) base = "Employee";

  let result = base;
  let counter = 1;

  while (usedNames.has(result.toLowerCase())) {
    const suffix = `_${counter++}`;
    result = base.substring(0, 31 - suffix.length) + suffix;
  }

  usedNames.add(result.toLowerCase());

  return result;
}

function addExcelReportHeader(ws, title, report) {
  ws.views = [{ rightToLeft: true }];

  ws.mergeCells("A1:E1");
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = excelFont(16, true);
  ws.getCell("A1").alignment = {
    horizontal: "center",
    vertical: "middle"
  };

  ws.getRow(1).height = 32;

  ws.mergeCells("A2:B2");
  ws.getCell("A2").value = "من تاريخ:";
  ws.getCell("C2").value = formatDate(report.periodStart);

  ws.mergeCells("D2:E2");
  ws.getCell("D2").value = "إلى تاريخ:";
  ws.getCell("F2").value = formatDate(report.periodEnd);

  ws.getRow(2).eachCell(cell => {
    cell.font = excelFont(10, true);
    cell.alignment = {
      horizontal: "center",
      vertical: "middle"
    };
  });

  ws.getRow(2).height = 23;
}

/* =========================================
   EXPORT ALL EMPLOYEES REPORT TO EXCEL
========================================= */

async function exportAllEmployeesReport() {
  if (!allEmployeesReport) {
    showReportMessage(
      "أنشئ التقرير الشامل أولاً.",
      "error"
    );
    return;
  }

  if (typeof ExcelJS === "undefined") {
    showReportMessage(
      "مكتبة ExcelJS غير محملة.",
      "error"
    );
    return;
  }

  const button = $("exportAllReportBtn");

  setButtonLoading(
    button,
    true,
    "جاري تجهيز Excel...",
    "تصدير Excel"
  );

  try {
    const report = allEmployeesReport;
    const workbook = new ExcelJS.Workbook();

    workbook.creator = "TS Logger";
    workbook.created = new Date();

    const usedNames = new Set();

    /* -------------------------------------
       SHEET 1: GENERAL SUMMARY
    ------------------------------------- */

    const summarySheet = workbook.addWorksheet("التقرير العام", {
      views: [{ rightToLeft: true }],
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0
      }
    });

    summarySheet.columns = [
      { width: 8 },
      { width: 18 },
      { width: 25 },
      { width: 13 },
      { width: 13 },
      { width: 15 },
      { width: 16 },
      { width: 17 },
      { width: 15 },
      { width: 17 },
      { width: 14 },
      { width: 15 },
      { width: 17 },
      { width: 17 },
      { width: 17 }
    ];

    addExcelReportHeader(
      summarySheet,
      "التقرير الشامل لجميع الموظفين",
      report
    );

    summarySheet.addRow([]);

    const generalHeaders = [
      "#",
      "كود الموظف",
      "اسم الموظف",
      "الحضور",
      "الغياب",
      "ساعات العمل",
      "قيمة الورديات",
      "إضافي وحوافز",
      "التأخير",
      "انصراف مبكر",
      "السلف",
      "الخصومات",
      "الاستحقاقات",
      "الاستقطاعات",
      "الصافي"
    ];

    const headerRow = summarySheet.addRow(generalHeaders);
    styleExcelHeader(headerRow);

    report.employees.forEach((employee, index) => {
      const totals = employee.totals;

      const row = summarySheet.addRow([
        index + 1,
        String(employee.employeeCode),
        employee.employeeName,
        totals.attendanceDays,
        totals.absentDays,
        totals.actualHours,
        totals.plannedAmount,
        totals.extra + totals.incentives,
        totals.lateDeduction,
        totals.earlyDeduction,
        totals.advances,
        totals.generalDiscount,
        totals.totalEntitlements,
        totals.totalDeductions,
        totals.netSalary
      ]);

      styleExcelDataRow(row);
    });

    const generalTotals = report.totals;

    const totalRow = summarySheet.addRow([
      "",
      "",
      "الإجمالي العام",
      generalTotals.attendanceDays,
      generalTotals.absentDays,
      generalTotals.actualHours,
      generalTotals.plannedAmount,
      generalTotals.extra + generalTotals.incentives,
      generalTotals.lateDeduction,
      generalTotals.earlyDeduction,
      generalTotals.advances,
      generalTotals.generalDiscount,
      generalTotals.totalEntitlements,
      generalTotals.totalDeductions,
      generalTotals.netSalary
    ]);

    totalRow.eachCell(cell => {
      cell.font = excelFont(10, true);
      cell.alignment = {
        horizontal: "center",
        vertical: "middle"
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" }
      };
      cell.border = excelBorder();
    });

    /* -------------------------------------
       SHEET 2+: EACH EMPLOYEE
    ------------------------------------- */

    const employeeHeaders = [
      "التاريخ",
      "اليوم",
      "الحالة",
      "الحضور",
      "الانصراف",
      "ساعات العمل",
      "ساعات الوردية",
      "قيمة الوردية",
      "إضافي وحوافز",
      "التأخير",
      "انصراف مبكر",
      "السلف",
      "الخصومات",
      "الصافي"
    ];

    report.employees.forEach(employee => {
      const sheetName = safeWorksheetName(
        `${employee.employeeName}_${employee.employeeCode}`,
        usedNames
      );

      const ws = workbook.addWorksheet(sheetName, {
        views: [{ rightToLeft: true }],
        pageSetup: {
          orientation: "landscape",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0
        }
      });

      ws.columns = [
        { width: 14 },
        { width: 14 },
        { width: 12 },
        { width: 12 },
        { width: 12 },
        { width: 14 },
        { width: 14 },
        { width: 15 },
        { width: 16 },
        { width: 14 },
        { width: 16 },
        { width: 13 },
        { width: 14 },
        { width: 15 }
      ];

      addExcelReportHeader(
        ws,
        `كشف حساب ${employee.employeeName}`,
        report
      );

      ws.mergeCells("A3:B3");
      ws.getCell("A3").value = "كود الموظف:";
      ws.getCell("C3").value = String(employee.employeeCode);

      ws.mergeCells("D3:E3");
      ws.getCell("D3").value = "قيمة الساعة:";
      ws.getCell("F3").value = employee.hourlyRate;

      ws.getRow(3).eachCell(cell => {
        cell.font = excelFont(10, true);
        cell.alignment = {
          horizontal: "center",
          vertical: "middle"
        };
      });

      ws.addRow([]);

      const employeeHeader = ws.addRow(employeeHeaders);
      styleExcelHeader(employeeHeader);

      employee.rows.forEach(item => {
        const row = ws.addRow([
          formatDate(item.date),
          item.day,
          item.status,
          item.attendance || "—",
          item.departure || "—",
          item.actualHours,
          item.plannedHours,
          item.plannedAmount,
          item.extra + item.incentives,
          item.lateDeduction,
          item.earlyDeduction,
          item.advances,
          item.generalDiscount,
          item.finalNet
        ]);

        styleExcelDataRow(row);
      });

      const totals = employee.totals;

      const employeeTotalRow = ws.addRow([
        "الإجمالي",
        "",
        "",
        "",
        "",
        totals.actualHours,
        totals.plannedHours,
        totals.plannedAmount,
        totals.extra + totals.incentives,
        totals.lateDeduction,
        totals.earlyDeduction,
        totals.advances,
        totals.generalDiscount,
        totals.netSalary
      ]);

      employeeTotalRow.eachCell(cell => {
        cell.font = excelFont(10, true);
        cell.alignment = {
          horizontal: "center",
          vertical: "middle"
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE2E8F0" }
        };
        cell.border = excelBorder();
      });

      ws.addRow([]);

      const summaryStart = ws.rowCount + 1;

      const employeeSummary = [
        ["عدد أيام الحضور", totals.attendanceDays],
        ["عدد أيام الغياب", totals.absentDays],
        ["إجمالي ساعات العمل", totals.actualHours],
        ["إجمالي قيمة الورديات", totals.plannedAmount],
        ["إجمالي الإضافي والحوافز", totals.extra + totals.incentives],
        ["خصومات التأخير", totals.lateDeduction],
        ["خصومات الانصراف المبكر", totals.earlyDeduction],
        ["إجمالي السلف", totals.advances],
        ["إجمالي الخصومات", totals.generalDiscount],
        ["إجمالي الاستحقاقات", totals.totalEntitlements],
        ["إجمالي الاستقطاعات", totals.totalDeductions],
        ["صافي المستحقات", totals.netSalary]
      ];

      employeeSummary.forEach((item, index) => {
        const row = ws.getRow(summaryStart + index);

        row.getCell(1).value = item[0];
        row.getCell(2).value = item[1];

        row.getCell(1).font = excelFont(10, true);
        row.getCell(2).font = excelFont(10, true);

        row.getCell(1).alignment = {
          horizontal: "right",
          vertical: "middle"
        };

        row.getCell(2).alignment = {
          horizontal: "center",
          vertical: "middle"
        };

        row.getCell(1).border = excelBorder();
        row.getCell(2).border = excelBorder();

        if (typeof item[1] === "number") {
          row.getCell(2).numFmt = "#,##0.00";
        }
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();

    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
      `TS_Logger_All_Employees_${report.periodStart}_${report.periodEnd}.xlsx`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);

    showReportMessage("تم تصدير التقرير الشامل بنجاح.");

  } catch (error) {
    console.error("Export All Report Error:", error);

    showReportMessage(
      `تعذر تصدير التقرير: ${error.message}`,
      "error"
    );

  } finally {
    setButtonLoading(
      button,
      false,
      "جاري تجهيز Excel...",
      "تصدير Excel"
    );
  }
}

/* =========================================
   EVENTS
========================================= */

function setupEvents() {
  $("generateBtn")?.addEventListener(
    "click",
    generateInvoice
  );

  $("registerBtn")?.addEventListener(
    "click",
    registerInvoice
  );

  $("printBtn")?.addEventListener(
    "click",
    printInvoice
  );

  $("archiveBtn")?.addEventListener(
    "click",
    loadArchive
  );

  $("generateAllReportBtn")?.addEventListener(
    "click",
    generateAllEmployeesReport
  );

  $("exportAllReportBtn")?.addEventListener(
    "click",
    exportAllEmployeesReport
  );

  $("refreshBtn")?.addEventListener("click", async () => {
    try {
      await loadEmployees();
      await loadArchive();

      showMessage("تم تحديث البيانات.");

    } catch (error) {
      showMessage(error.message, "error");
    }
  });

  $("closeModalBtn")?.addEventListener("click", () => {
    $("invoiceModal")?.classList.add("hidden");
  });

  $("invoiceModal")?.addEventListener("click", event => {
    if (event.target === $("invoiceModal")) {
      $("invoiceModal")?.classList.add("hidden");
    }
  });
}

/* =========================================
   INITIALIZATION
========================================= */

async function initializeInvoicePage() {
  setupEvents();

  try {
    await loadEmployees();

  } catch (error) {
    console.error("Employees Error:", error);

    const select = $("employeeSelect");

    if (select) {
      select.innerHTML =
        '<option value="">تعذر تحميل الموظفين</option>';
    }

    const searchInput = $("employeeSearch");

    if (searchInput) {
      searchInput.placeholder = "تعذر تحميل الموظفين";
    }

    showMessage(
      "تعذر تحميل الموظفين. تأكد من صلاحية قراءة Google Sheets.",
      "error"
    );
  }

  try {
    await loadArchive();

  } catch (error) {
    console.error("Archive Error:", error);
  }
}

document.addEventListener(
  "DOMContentLoaded",
  initializeInvoicePage
);
