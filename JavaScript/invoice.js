
/* =====================================
   TS-LOGGER - INVOICE MODULE
===================================== */

const API_CONFIG = {
  EMPLOYEES_SHEET_ID:
    "1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw",

  EMPLOYEES_SHEET_NAME: "Employees",

  SHIFTS_SHEET_ID:
    "1dhpJ4DcGS6gmE4UG5PlxMKtnsNOEca4ut7ssE7zN0Wg",

  SHIFTS_SHEET_NAME: "Shifts",

  // ضع هنا رابط Web App الجديد الخاص بمشروع Invoices
  INVOICES_API: "https://script.google.com/macros/s/AKfycbzKyPWC183qOzCeX0FH4eEC-e3QAnaiaKydKkIpDoUwNiFUkFnV2JJLIhWwHkAcXuoF/exec"
};

let employees = [];
let allShifts = [];
let currentInvoice = null;

/* =====================================
   HELPERS
===================================== */

function $(id) {
  return document.getElementById(id);
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatMoney(value) {
  return numberValue(value).toFixed(2);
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

  element.textContent = message;
  element.className = `message ${type}`;
}

function hideMessage() {
  $("message").className = "message hidden";
}

function normalizeDate(value) {
  if (!value) return "";

  if (value instanceof Date) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0")
    ].join("-");
  }

  const text = String(value).trim();

  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return text.substring(0, 10);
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

function convertGvizValue(value) {
  if (value === null || value === undefined) return "";

  if (typeof value === "string") {
    const dateMatch = value.match(
      /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/
    );

    if (dateMatch) {
      const [, year, month, day, hour, minute, second] = dateMatch;

      const date = new Date(
        Number(year),
        Number(month),
        Number(day),
        Number(hour || 0),
        Number(minute || 0),
        Number(second || 0)
      );

      if (Number(year) === 1899) {
        return [
          String(date.getHours()).padStart(2, "0"),
          String(date.getMinutes()).padStart(2, "0"),
          String(date.getSeconds()).padStart(2, "0")
        ].join(":");
      }

      return normalizeDate(date);
    }
  }

  return value;
}

/* =====================================
   GOOGLE SHEETS GVIZ READER
===================================== */

async function readGoogleSheet(sheetID, sheetName) {
  const url =
    `https://docs.google.com/spreadsheets/d/${sheetID}/gviz/tq` +
    `?tqx=out:json&sheet=${encodeURIComponent(sheetName)}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Google Sheets Error: ${response.status}`);
  }

  const responseText = await response.text();

  const start = responseText.indexOf("{");
  const end = responseText.lastIndexOf("}");

  if (start === -1 || end === -1) {
    throw new Error("Invalid Google Sheets response");
  }

  const result = JSON.parse(
    responseText.substring(start, end + 1)
  );

  if (!result.table) {
    throw new Error("Unable to read the spreadsheet table");
  }

  const columns = result.table.cols.map((column, index) => {
    return column.label || `Column${index}`;
  });

  return result.table.rows.map(row => {
    const item = {};

    row.c.forEach((cell, index) => {
      if (index >= columns.length) return;

      const value = cell ? cell.v : "";

      item[columns[index]] = convertGvizValue(value);
    });

    return item;
  });
}

/* =====================================
   INVOICES API
===================================== */

async function invoiceAPI(action, data = {}) {
  if (
    !API_CONFIG.INVOICES_API ||
    API_CONFIG.INVOICES_API.includes("PUT_YOUR")
  ) {
    throw new Error("ضع رابط Apps Script الجديد في INVOICES_API");
  }

  const isReadAction = ["list", "get"].includes(action);

  let url = API_CONFIG.INVOICES_API;
  const options = {};

  if (isReadAction) {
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
    throw new Error(result.message || "API request failed");
  }

  return result;
}

/* =====================================
   EMPLOYEES
===================================== */

async function loadEmployees() {
  try {
    $("employeeSelect").innerHTML =
      '<option value="">جاري تحميل الموظفين...</option>';

    employees = await readGoogleSheet(
      API_CONFIG.EMPLOYEES_SHEET_ID,
      API_CONFIG.EMPLOYEES_SHEET_NAME
    );

    employees = employees.filter(employee => {
      return employee.EmployeeCode;
    });

    const select = $("employeeSelect");

    select.innerHTML =
      '<option value="">اختر الموظف</option>';

    employees.forEach(employee => {
      const option = document.createElement("option");

      option.value = employee.EmployeeCode;
      option.textContent =
        `${employee.EmployeeName || "بدون اسم"} - ${employee.EmployeeCode}`;

      select.appendChild(option);
    });

  } catch (error) {
    console.error("Employees Error:", error);

    $("employeeSelect").innerHTML =
      '<option value="">تعذر تحميل الموظفين</option>';

    showMessage(
      "حدث خطأ أثناء تحميل الموظفين. تأكد من صلاحية قراءة الشيت.",
      "error"
    );
  }
}

function getSelectedEmployee() {
  const code = $("employeeSelect").value;

  return employees.find(employee => {
    return String(employee.EmployeeCode) === String(code);
  });
}

/* =====================================
   SHIFTS
===================================== */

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

    return sameEmployee &&
      date >= startDate &&
      date <= endDate;
  }).sort((a, b) => {
    return getShiftDate(a).localeCompare(getShiftDate(b));
  });
}

/* =====================================
   DATE AND SUMMARY CALCULATIONS
===================================== */

function getCalendarDays(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);

  return Math.floor((end - start) / 86400000) + 1;
}

function getUniqueAttendanceDays(shifts) {
  return new Set(
    shifts.map(getShiftDate).filter(Boolean)
  ).size;
}

function calculateInvoice(shifts, startDate, endDate) {
  const attendanceDays = getUniqueAttendanceDays(shifts);

  const calendarDays = getCalendarDays(startDate, endDate);

  const absentDays = Math.max(
    0,
    calendarDays - attendanceDays
  );

  let totalEntitlements = 0;
  let totalDeductions = 0;
  let netSalary = 0;

  const details = shifts.map(shift => {
    const plannedAmount = numberValue(shift.PlannedAmount);
    const bonus = numberValue(shift.BonusTotal);

    const lateDeduction = numberValue(shift.LateDeduction);
    const earlyDeduction = numberValue(shift.EarlyLeaveDeduction);

    const advance = numberValue(shift.AdvanceTotal);
    const discount = numberValue(shift.DiscountTotal);

    // DiscountTotal قد يتضمن خصم التأخير والانصراف.
    // لذلك لا نضيف هذه الخصومات مرة ثانية.
    const otherDiscounts = Math.max(
      0,
      discount - lateDeduction - earlyDeduction
    );

    const actualDeductions =
      Math.max(discount, lateDeduction + earlyDeduction) +
      advance;

    const finalNet = numberValue(shift.FinalNet);

    totalEntitlements += plannedAmount + bonus;
    totalDeductions += actualDeductions;
    netSalary += finalNet;

    return {
      date: getShiftDate(shift),
      day: getDayName(getShiftDate(shift)),
      attendance: shift.AttendanceTime || "",
      departure: shift.DepartureTime || "",
      actualHours:
        numberValue(shift.ActualWorkMinutes) / 60,
      plannedHours: numberValue(shift.PlannedHours),
      plannedAmount,
      bonus,
      lateDeduction,
      earlyDeduction,
      advance,
      otherDiscounts,
      finalNet
    };
  });

  return {
    attendanceDays,
    absentDays,
    totalEntitlements,
    totalDeductions,
    netSalary,
    details
  };
}

function getDayName(dateString) {
  if (!dateString) return "";

  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString("ar-EG", {
    weekday: "long"
  });
}

/* =====================================
   DISPLAY INVOICE
===================================== */

function renderInvoice(invoice) {
  currentInvoice = invoice;

  $("attendanceDays").textContent =
    invoice.attendanceDays;

  $("absentDays").textContent =
    invoice.absentDays;

  $("totalEntitlements").textContent =
    formatMoney(invoice.totalEntitlements);

  $("totalDeductions").textContent =
    formatMoney(invoice.totalDeductions);

  $("netSalary").textContent =
    formatMoney(invoice.netSalary);

  $("periodLabel").textContent =
    `الفترة من ${invoice.periodStart} إلى ${invoice.periodEnd}`;

  const tbody = $("shiftsTable");

  if (!invoice.details.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="13" class="empty">
          لا توجد شيفتات في الفترة المحددة.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = invoice.details.map(item => `
    <tr>
      <td>${escapeHTML(item.date)}</td>
      <td>${escapeHTML(item.day)}</td>
      <td>${escapeHTML(item.attendance)}</td>
      <td>${escapeHTML(item.departure)}</td>
      <td>${formatMoney(item.actualHours)}</td>
      <td>${formatMoney(item.plannedHours)}</td>
      <td>${formatMoney(item.plannedAmount)}</td>
      <td>${formatMoney(item.bonus)}</td>
      <td>${formatMoney(item.lateDeduction)}</td>
      <td>${formatMoney(item.earlyDeduction)}</td>
      <td>${formatMoney(item.advance)}</td>
      <td>${formatMoney(item.otherDiscounts)}</td>
      <td>${formatMoney(item.finalNet)}</td>
    </tr>
  `).join("");
}

/* =====================================
   GENERATE INVOICE
===================================== */

async function generateInvoice() {
  hideMessage();

  const employee = getSelectedEmployee();
  const startDate = $("startDate").value;
  const endDate = $("endDate").value;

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
  button.textContent = "جاري التحميل...";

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

      renderInvoice({
        attendanceDays: 0,
        absentDays: 0,
        totalEntitlements: 0,
        totalDeductions: 0,
        netSalary: 0,
        details: [],
        periodStart: startDate,
        periodEnd: endDate
      });

      showMessage(
        "لا توجد شيفتات لهذا الموظف خلال الفترة المحددة.",
        "error"
      );

      return;
    }

    const calculated = calculateInvoice(
      shifts,
      startDate,
      endDate
    );

    currentInvoice = {
      employeeCode: employee.EmployeeCode,
      employeeName: employee.EmployeeName || "",
      hourlyRate: numberValue(employee.HourlyRate),
      periodStart: startDate,
      periodEnd: endDate,
      issueDate: new Date().toISOString(),

      attendanceDays: calculated.attendanceDays,
      absentDays: calculated.absentDays,
      totalEntitlements: calculated.totalEntitlements,
      totalDeductions: calculated.totalDeductions,
      netSalary: calculated.netSalary,

      details: calculated.details
    };

    renderInvoice(currentInvoice);

    $("registerBtn").disabled = false;

    showMessage("تم تجهيز الفاتورة بنجاح.");

  } catch (error) {
    console.error("Generate Invoice Error:", error);

    showMessage(error.message, "error");

  } finally {
    button.disabled = false;
    button.textContent = "عرض الفاتورة";
  }
}

/* =====================================
   REGISTER INVOICE
===================================== */

async function registerInvoice() {
  if (!currentInvoice || !currentInvoice.details.length) {
    showMessage("لا توجد فاتورة جاهزة للتسجيل.", "error");
    return;
  }

  if (!confirm("هل تريد تسجيل الفاتورة وحفظها في الأرشيف؟")) {
    return;
  }

  const button = $("registerBtn");

  button.disabled = true;
  button.textContent = "جاري التسجيل...";

  try {
    const invoiceData = {
      EmployeeCode: currentInvoice.employeeCode,
      EmployeeName: currentInvoice.employeeName,

      PeriodStart: currentInvoice.periodStart,
      PeriodEnd: currentInvoice.periodEnd,
      IssueDate: currentInvoice.issueDate,

      AttendanceDays: currentInvoice.attendanceDays,
      AbsentDays: currentInvoice.absentDays,

      TotalEntitlements: currentInvoice.totalEntitlements,
      TotalDeductions: currentInvoice.totalDeductions,
      NetSalary: currentInvoice.netSalary,

      SnapshotJSON: JSON.stringify(currentInvoice)
    };

    await invoiceAPI("create", {
      data: invoiceData
    });

    showMessage("تم تسجيل الفاتورة وحفظها بنجاح.");

    await loadArchive();

  } catch (error) {
    console.error("Register Invoice Error:", error);

    showMessage(error.message, "error");

  } finally {
    button.disabled = false;
    button.textContent = "تسجيل الفاتورة";
  }
}

/* =====================================
   INVOICE ARCHIVE
===================================== */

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
          ${escapeHTML(invoice.PeriodStart)}
          -
          ${escapeHTML(invoice.PeriodEnd)}
        </td>
        <td>${numberValue(invoice.AttendanceDays)}</td>
        <td>${numberValue(invoice.AbsentDays)}</td>
        <td>${formatMoney(invoice.NetSalary)}</td>
        <td><span class="status">مسجلة</span></td>
        <td>
          <button
            class="small-btn"
            data-invoice-id="${escapeHTML(invoice.InvoiceID)}"
          >
            عرض
          </button>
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
          ${escapeHTML(invoice.PeriodStart)}
        </div>

        <div class="detail-item">
          <span>نهاية الفترة</span>
          ${escapeHTML(invoice.PeriodEnd)}
        </div>

        <div class="detail-item">
          <span>أيام الحضور</span>
          ${numberValue(invoice.AttendanceDays)}
        </div>

        <div class="detail-item">
          <span>أيام الغياب</span>
          ${numberValue(invoice.AbsentDays)}
        </div>

        <div class="detail-item">
          <span>إجمالي الاستحقاقات</span>
          ${formatMoney(invoice.TotalEntitlements)}
        </div>

        <div class="detail-item">
          <span>إجمالي الخصومات</span>
          ${formatMoney(invoice.TotalDeductions)}
        </div>

        <div class="detail-item">
          <span>صافي المستحق</span>
          ${formatMoney(invoice.NetSalary)}
        </div>

        <div class="detail-item">
          <span>حالة الفاتورة</span>
          ${escapeHTML(invoice.Status)}
        </div>
      </div>

      <h3>عدد الشيفتات المسجلة: ${
        snapshot.details ? snapshot.details.length : 0
      }</h3>
    `;

    $("invoiceModal").classList.remove("hidden");

  } catch (error) {
    alert(error.message);
  }
}

/* =====================================
   EVENTS
===================================== */

function setupEvents() {
  $("generateBtn").addEventListener("click", generateInvoice);

  $("registerBtn").addEventListener("click", registerInvoice);

  $("archiveBtn").addEventListener("click", loadArchive);

  $("refreshBtn").addEventListener("click", async () => {
    await loadEmployees();
    await loadArchive();
  });

  $("closeModalBtn").addEventListener("click", () => {
    $("invoiceModal").classList.add("hidden");
  });

  $("invoiceModal").addEventListener("click", event => {
    if (event.target === $("invoiceModal")) {
      $("invoiceModal").classList.add("hidden");
    }
  });
}

/* =====================================
   INITIALIZATION
===================================== */

async function initializeInvoicePage() {
  setupEvents();

  await loadEmployees();
  await loadArchive();
}

document.addEventListener(
  "DOMContentLoaded",
  initializeInvoicePage
);
