/* =========================================
   TS LOGGER - EMPLOYEE INVOICE
========================================= */

const API_CONFIG = {
  EMPLOYEES_SHEET_ID:
    "1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw",

  EMPLOYEES_SHEET_NAME: "Employees",

  SHIFTS_SHEET_ID:
    "1dhpJ4DcGS6gmE4UG5PlxMKtnsNOEca4ut7ssE7zN0Wg",

  SHIFTS_SHEET_NAME: "Shifts",

  INVOICES_API: "https://script.google.com/macros/s/AKfycbzKyPWC183qOzCeX0FH4eEC-e3QAnaiaKydKkIpDoUwNiFUkFnV2JJLIhWwHkAcXuoF/exec"
};

let employees = [];
let allShifts = [];
let currentInvoice = null;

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

function isIgnoreAbsenceEnabled() {
  const checkbox = $("ignoreAbsenceCheck");
  return checkbox ? Boolean(checkbox.checked) : false;
}

function formatDate(dateString) {
  if (!dateString) return "—";

  const parts = dateString.split("-");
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

/* =========================================
   GVIZ VALUE CONVERSION
========================================= */

function normalizeDate(value) {
  if (!value) return "";

  const text = String(value).trim();

  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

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
    throw new Error("ضع رابط Web App الخاص بالفواتير داخل INVOICES_API.");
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

  select.innerHTML = '<option value="">جاري تحميل الموظفين...</option>';

  employees = await readGoogleSheet(
    API_CONFIG.EMPLOYEES_SHEET_ID,
    API_CONFIG.EMPLOYEES_SHEET_NAME
  );

  employees = employees.filter(employee => employee.EmployeeCode);

  select.innerHTML = '<option value="">اختر الموظف</option>';

  employees.forEach(employee => {
    const option = document.createElement("option");

    option.value = employee.EmployeeCode;
    option.textContent =
      `${employee.EmployeeName || "بدون اسم"} - ${employee.EmployeeCode}`;

    select.appendChild(option);
  });
}

function getSelectedEmployee() {
  const code = $("employeeSelect").value;

  return employees.find(employee => {
    return String(employee.EmployeeCode) === String(code);
  });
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

function buildDailyRows(shifts, startDate, endDate, ignoreAbsence = false) {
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
      <tr><td colspan="14" class="empty">لا توجد أيام لعرضها.</td></tr>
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
  const combinedExtraIncentives = num(totals.extra) + num(totals.incentives);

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
   GENERATE INVOICE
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
    showMessage("تاريخ البداية يجب أن يكون قبل تاريخ النهاية.", "error");
    return;
  }

  const button = $("generateBtn");
  button.disabled = true;
  button.textContent = "جاري تجهيز الكشف...";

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

    const rows = buildDailyRows(shifts, startDate, endDate, ignoreAbsence);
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
    button.disabled = false;
    button.textContent = "عرض كشف الحساب";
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
  button.disabled = true;
  button.textContent = "جاري التسجيل...";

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

    showMessage("تم تسجيل الفاتورة بنجاح وحفظها في الأرشيف.");

    await loadArchive();

  } catch (error) {
    console.error("Register Invoice Error:", error);
    showMessage(error.message, "error");

  } finally {
    button.disabled = false;
    button.textContent = "تسجيل الفاتورة";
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

  tbody.innerHTML = `
    <tr><td colspan="8" class="empty">جاري تحميل الأرشيف...</td></tr>
  `;

  try {
    const result = await invoiceAPI("list");
    const invoices = result.data || [];

    if (!invoices.length) {
      tbody.innerHTML = `
        <tr><td colspan="8" class="empty">لا توجد فواتير مسجلة.</td></tr>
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
   EVENTS
========================================= */

function setupEvents() {
  $("generateBtn")?.addEventListener("click", generateInvoice);

  $("registerBtn")?.addEventListener("click", registerInvoice);

  $("printBtn")?.addEventListener("click", printInvoice);

  $("archiveBtn")?.addEventListener("click", loadArchive);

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
      select.innerHTML = '<option value="">تعذر تحميل الموظفين</option>';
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

































