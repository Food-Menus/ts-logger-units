
/****************************************************
 * TS LOGGER - INVOICES FRONTEND
 ****************************************************/

const API_CONFIG = {
  // API المشروع القديم: قراءة الموظفين والشيفتات فقط
  SHIFTS_API:
    "https://script.google.com/macros/s/AKfycbzKyPWC183qOzCeX0FH4eEC-e3QAnaiaKydKkIpDoUwNiFUkFnV2JJLIhWwHkAcXuoF/exec",

  // ضع هنا رابط Web App الخاص بمشروع Invoices الجديد بعد نشره
  INVOICES_API:
    "https://script.google.com/macros/s/AKfycbzKyPWC183qOzCeX0FH4eEC-e3QAnaiaKydKkIpDoUwNiFUkFnV2JJLIhWwHkAcXuoF/exec"
};


/****************************************************
 * STATE
 ****************************************************/

let employees = [];
let allShifts = [];
let currentInvoice = null;
let archiveInvoices = [];

const $ = id => document.getElementById(id);


/****************************************************
 * GENERAL HELPERS
 ****************************************************/

function numberValue(value) {
  if (value === null || value === undefined || value === "") {
    return 0;
  }

  const result = Number(
    String(value).replace(/,/g, "")
  );

  return Number.isFinite(result) ? result : 0;
}


function money(value) {
  return numberValue(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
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


function showMessage(message, type = "") {
  const element = $("invoiceMessage");

  element.textContent = message;
  element.className = "message";

  if (type === "success") {
    element.classList.add("success-message");
  }

  if (type === "error") {
    element.classList.add("error-message");
  }
}


function showArchiveMessage(message, type = "") {
  const element = $("archiveMessage");

  element.textContent = message;
  element.className = "message";

  if (type === "success") {
    element.classList.add("success-message");
  }

  if (type === "error") {
    element.classList.add("error-message");
  }
}


function invoiceApiReady() {
  return (
    API_CONFIG.INVOICES_API &&
    API_CONFIG.INVOICES_API.startsWith("https://") &&
    !API_CONFIG.INVOICES_API.includes("PASTE_")
  );
}


async function getJSON(url) {
  const response = await fetch(url, {
    method: "GET",
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`HTTP Error: ${response.status}`);
  }

  const result = await response.json();

  if (result.success === false) {
    throw new Error(result.message || "API request failed");
  }

  return result;
}


async function postJSON(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`HTTP Error: ${response.status}`);
  }

  const result = await response.json();

  if (!result.success) {
    throw new Error(result.message || "Request failed");
  }

  return result;
}


function extractArray(response) {
  if (Array.isArray(response)) {
    return response;
  }

  if (Array.isArray(response.data)) {
    return response.data;
  }

  if (Array.isArray(response.employees)) {
    return response.employees;
  }

  if (Array.isArray(response.shifts)) {
    return response.shifts;
  }

  if (response.data && Array.isArray(response.data.rows)) {
    return response.data.rows;
  }

  if (response.data && Array.isArray(response.data.shifts)) {
    return response.data.shifts;
  }

  return [];
}


/****************************************************
 * DATE HELPERS
 ****************************************************/

function parseDate(value) {
  if (!value) return null;

  if (value instanceof Date) {
    return new Date(
      value.getFullYear(),
      value.getMonth(),
      value.getDate()
    );
  }

  const text = String(value).trim();

  // YYYY-MM-DD أو تاريخ ISO
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (isoMatch) {
    return new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    );
  }

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
}


function dateKey(value) {
  const date = parseDate(value);

  if (!date) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}


function formatDate(value) {
  const date = parseDate(value);

  if (!date) return "—";

  return date.toLocaleDateString("en-GB");
}


function dayName(value) {
  const date = parseDate(value);

  if (!date) return "—";

  return new Intl.DateTimeFormat("ar-EG", {
    weekday: "long"
  }).format(date);
}


function daysBetweenInclusive(start, end) {
  const first = parseDate(start);
  const last = parseDate(end);

  if (!first || !last || first > last) {
    return 0;
  }

  const oneDay = 24 * 60 * 60 * 1000;

  return Math.floor(
    (last.getTime() - first.getTime()) / oneDay
  ) + 1;
}


/****************************************************
 * TIME HELPERS
 ****************************************************/

function formatTime(value) {
  if (!value) return "—";

  const text = String(value).trim();

  // Google Sheets time string مثل:
  // Sat Dec 30 1899 08:30:00 GMT+0205
  const sheetMatch = text.match(
    /(?:1899\s+)?(\d{1,2}):(\d{2})(?::\d{2})?\s+GMT/
  );

  if (sheetMatch) {
    return `${String(sheetMatch[1]).padStart(2, "0")}:${sheetMatch[2]}`;
  }

  // وقت مباشر مثل 8:30:00
  const simpleMatch = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);

  if (simpleMatch) {
    return `${String(simpleMatch[1]).padStart(2, "0")}:${simpleMatch[2]}`;
  }

  // وقت ISO قادم من JSON
  const date = new Date(text);

  if (!Number.isNaN(date.getTime())) {
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  }

  return text;
}


/****************************************************
 * EMPLOYEES
 ****************************************************/

async function loadEmployees() {
  const select = $("employeeSelect");

  select.innerHTML = `
    <option value="">جاري تحميل الموظفين...</option>
  `;

  try {
    const url =
      `${API_CONFIG.SHIFTS_API}?action=employees`;

    const response = await getJSON(url);

    employees = extractArray(response);

    select.innerHTML = `
      <option value="">اختر الموظف</option>
    `;

    employees.forEach(employee => {
      const code =
        employee.EmployeeCode ??
        employee.employeeCode ??
        employee.code;

      const name =
        employee.EmployeeName ??
        employee.employeeName ??
        employee.name;

      if (code === undefined || !name) return;

      const option = document.createElement("option");

      option.value = String(code);
      option.textContent = `${name} - ${code}`;

      select.appendChild(option);
    });

    if (!employees.length) {
      throw new Error("لم يتم العثور على موظفين في نتيجة API");
    }

  } catch (error) {
    console.error("Employees Error:", error);

    select.innerHTML = `
      <option value="">تعذر تحميل الموظفين</option>
    `;

    showMessage(
      "تعذر تحميل الموظفين: " + error.message,
      "error"
    );
  }
}


/****************************************************
 * SHIFTS
 ****************************************************/

async function loadShifts() {
  const url =
    `${API_CONFIG.SHIFTS_API}?action=shifts`;

  const response = await getJSON(url);

  allShifts = extractArray(response);

  if (!allShifts.length) {
    throw new Error(
      "لم يتم العثور على شيفتات في نتيجة API"
    );
  }

  return allShifts;
}


/****************************************************
 * EMPLOYEE HELPERS
 ****************************************************/

function getSelectedEmployee() {
  const code = $("employeeSelect").value;

  return employees.find(employee =>
    String(
      employee.EmployeeCode ??
      employee.employeeCode ??
      employee.code
    ) === String(code)
  );
}


function getShiftEmployeeCode(shift) {
  return String(
    shift.EmployeeCode ??
    shift.employeeCode ??
    ""
  );
}


function getShiftDate(shift) {
  return (
    shift.PlannedStartDate ||
    shift.AttendanceDate ||
    shift.DepartureDate ||
    ""
  );
}


/****************************************************
 * BUILD INVOICE
 ****************************************************/

function buildInvoiceRows(employeeCode, startDate, endDate) {
  const start = parseDate(startDate);
  const end = parseDate(endDate);

  return allShifts
    .filter(shift => {
      const code = getShiftEmployeeCode(shift);
      const date = parseDate(getShiftDate(shift));

      if (!date || !start || !end) return false;

      return (
        code === String(employeeCode) &&
        date >= start &&
        date <= end
      );
    })
    .map(shift => {
      const date = getShiftDate(shift);

      const plannedAmount = numberValue(
        shift.PlannedAmount
      );

      const bonus = numberValue(
        shift.BonusTotal
      );

      const lateDeduction = numberValue(
        shift.LateDeduction
      );

      const earlyLeaveDeduction = numberValue(
        shift.EarlyLeaveDeduction
      );

      const advance = numberValue(
        shift.AdvanceTotal
      );

      const discountTotal = numberValue(
        shift.DiscountTotal
      );

      // DiscountTotal يحتوي على التأخير والانصراف المبكر
      // لذلك نستخرج الخصومات الأخرى دون تكرار.
      const otherDiscount = Math.max(
        0,
        discountTotal - lateDeduction - earlyLeaveDeduction
      );

      const totalDeductions = advance + discountTotal;

      const totalEntitlements = plannedAmount + bonus;

      const savedNet = shift.FinalNet;

      const finalNet =
        savedNet !== undefined &&
        savedNet !== null &&
        savedNet !== ""
          ? numberValue(savedNet)
          : totalEntitlements - totalDeductions;

      return {
        date: dateKey(date),
        day: dayName(date),
        status: "حضور",

        attendanceTime: formatTime(
          shift.AttendanceTime
        ),

        departureTime: formatTime(
          shift.DepartureTime
        ),

        actualHours:
          numberValue(shift.ActualWorkMinutes) / 60,

        plannedHours:
          numberValue(shift.PlannedHours),

        plannedAmount,
        bonus,

        // لا يوجد حقل حوافز مستقل في Shifts
        incentives: 0,

        lateDeduction,
        earlyLeaveDeduction,
        advance,
        otherDiscount,

        discountTotal,
        totalDeductions,
        totalEntitlements,
        finalNet
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}


/****************************************************
 * GENERATE INVOICE
 ****************************************************/

async function generateInvoice() {
  const employee = getSelectedEmployee();

  const startDate = $("startDate").value;
  const endDate = $("endDate").value;

  if (!employee) {
    showMessage("اختر الموظف أولاً", "error");
    return;
  }

  if (!startDate || !endDate) {
    showMessage("حدد تاريخ البداية والنهاية", "error");
    return;
  }

  if (startDate > endDate) {
    showMessage(
      "تاريخ البداية يجب أن يكون قبل تاريخ النهاية",
      "error"
    );
    return;
  }

  const button = $("generateInvoiceBtn");

  button.disabled = true;
  button.textContent = "جاري تجهيز الفاتورة...";

  try {
    showMessage("جاري قراءة بيانات الشيفتات...");

    if (!allShifts.length) {
      await loadShifts();
    }

    const employeeCode = String(
      employee.EmployeeCode ??
      employee.employeeCode ??
      employee.code
    );

    const rows = buildInvoiceRows(
      employeeCode,
      startDate,
      endDate
    );

    if (!rows.length) {
      currentInvoice = null;
      disableInvoiceActions();

      $("invoiceTableBody").innerHTML = `
        <tr>
          <td colspan="14" class="empty-cell">
            لا توجد شيفتات لهذا الموظف خلال الفترة المحددة
          </td>
        </tr>
      `;

      clearInvoiceSummary();

      showMessage(
        "لم يتم العثور على شيفتات في الفترة المحددة. لم يتم إنشاء فاتورة.",
        "error"
      );

      return;
    }

    const attendanceDates = new Set(
      rows.map(row => row.date)
    );

    const attendanceDays = attendanceDates.size;

    const totalCalendarDays = daysBetweenInclusive(
      startDate,
      endDate
    );

    const absenceDays = Math.max(
      0,
      totalCalendarDays - attendanceDays
    );

    const totalEntitlements = rows.reduce(
      (sum, row) => sum + row.totalEntitlements,
      0
    );

    const totalDeductions = rows.reduce(
      (sum, row) => sum + row.totalDeductions,
      0
    );

    const netSalary = rows.reduce(
      (sum, row) => sum + row.finalNet,
      0
    );

    const hourlyRate = numberValue(
      employee.HourlyRate ??
      employee.hourlyRate ??
      rows[0]?.hourlyRate
    ) || numberValue(
      rows.length ? (
        allShifts.find(shift =>
          getShiftEmployeeCode(shift) === employeeCode
        )?.HourlyRate
      ) : 0
    );

    currentInvoice = {
      invoiceID: null,

      employeeCode,
      employeeName:
        employee.EmployeeName ??
        employee.employeeName ??
        employee.name,

      startDate,
      endDate,

      attendanceDays,
      absenceDays,
      hourlyRate,

      totalEntitlements,
      totalDeductions,
      netSalary,

      shifts: rows,

      generatedAt: new Date().toISOString()
    };

    renderInvoice(currentInvoice);

    $("saveInvoiceBtn").disabled = false;
    $("exportExcelBtn").disabled = false;
    $("exportPngBtn").disabled = false;
    $("printInvoiceBtn").disabled = false;

    showMessage(
      `تم تجهيز الفاتورة بنجاح. عدد الشيفتات: ${rows.length}`,
      "success"
    );

  } catch (error) {
    console.error("Generate Invoice Error:", error);

    showMessage(
      "حدث خطأ أثناء إنشاء الفاتورة: " + error.message,
      "error"
    );

  } finally {
    button.disabled = false;
    button.textContent = "إنشاء الفاتورة";
  }
}


/****************************************************
 * RENDER INVOICE
 ****************************************************/

function renderInvoice(invoice) {
  $("displayInvoiceID").textContent =
    invoice.invoiceID || "غير مسجلة";

  $("infoEmployeeName").textContent =
    invoice.employeeName;

  $("infoEmployeeCode").textContent =
    invoice.employeeCode;

  $("displayStartDate").textContent =
    formatDate(invoice.startDate);

  $("displayEndDate").textContent =
    formatDate(invoice.endDate);

  $("attendanceDays").textContent =
    invoice.attendanceDays;

  $("absenceDays").textContent =
    invoice.absenceDays;

  $("hourlyRate").textContent =
    money(invoice.hourlyRate);

  $("totalEntitlements").textContent =
    money(invoice.totalEntitlements);

  $("totalDeductions").textContent =
    money(invoice.totalDeductions);

  $("netSalary").textContent =
    money(invoice.netSalary);

  $("invoiceGeneratedAt").textContent =
    invoice.generatedAt
      ? new Date(invoice.generatedAt).toLocaleString("ar-EG")
      : "—";

  renderInvoiceRows(invoice.shifts || []);
}


function renderInvoiceRows(rows) {
  const tbody = $("invoiceTableBody");

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="14" class="empty-cell">
          لا توجد بيانات
        </td>
      </tr>
    `;

    return;
  }

  tbody.innerHTML = rows.map(row => `
    <tr>
      <td>${escapeHTML(formatDate(row.date))}</td>
      <td>${escapeHTML(row.day)}</td>
      <td>${escapeHTML(row.status)}</td>
      <td>${escapeHTML(row.attendanceTime)}</td>
      <td>${escapeHTML(row.departureTime)}</td>
      <td>${money(row.actualHours)}</td>
      <td>${money(row.plannedHours)}</td>
      <td>${money(row.plannedAmount)}</td>
      <td>${money(row.bonus)}</td>
      <td>—</td>
      <td>${money(row.lateDeduction)}</td>
      <td>${money(row.earlyLeaveDeduction)}</td>
      <td>${money(row.advance)}</td>
      <td>${money(row.otherDiscount)}</td>
    </tr>
  `).join("");

  const totals = rows.reduce((result, row) => {
    result.actualHours += row.actualHours;
    result.plannedHours += row.plannedHours;
    result.plannedAmount += row.plannedAmount;
    result.bonus += row.bonus;
    result.lateDeduction += row.lateDeduction;
    result.earlyLeaveDeduction += row.earlyLeaveDeduction;
    result.advance += row.advance;
    result.otherDiscount += row.otherDiscount;

    return result;
  }, {
    actualHours: 0,
    plannedHours: 0,
    plannedAmount: 0,
    bonus: 0,
    lateDeduction: 0,
    earlyLeaveDeduction: 0,
    advance: 0,
    otherDiscount: 0
  });

  $("invoiceTableFooter").innerHTML = `
    <tr>
      <td colspan="5">الإجمالي</td>
      <td>${money(totals.actualHours)}</td>
      <td>${money(totals.plannedHours)}</td>
      <td>${money(totals.plannedAmount)}</td>
      <td>${money(totals.bonus)}</td>
      <td>—</td>
      <td>${money(totals.lateDeduction)}</td>
      <td>${money(totals.earlyLeaveDeduction)}</td>
      <td>${money(totals.advance)}</td>
      <td>${money(totals.otherDiscount)}</td>
    </tr>
  `;
}


function clearInvoiceSummary() {
  [
    "attendanceDays",
    "absenceDays",
    "hourlyRate",
    "totalEntitlements",
    "totalDeductions",
    "netSalary"
  ].forEach(id => {
    $(id).textContent = "0.00";
  });
}


function disableInvoiceActions() {
  $("saveInvoiceBtn").disabled = true;
  $("exportExcelBtn").disabled = true;
  $("exportPngBtn").disabled = true;
  $("printInvoiceBtn").disabled = true;
}


/****************************************************
 * SAVE INVOICE
 ****************************************************/

async function saveCurrentInvoice() {
  if (!currentInvoice) {
    showMessage("أنشئ الفاتورة أولاً", "error");
    return;
  }

  if (!invoiceApiReady()) {
    showMessage(
      "ضع رابط Web App الخاص بالفواتير داخل API_CONFIG.INVOICES_API أولاً",
      "error"
    );
    return;
  }

  const confirmed = confirm(
    "هل راجعت الفاتورة وتأكدت من صحة الحساب وتريد تسجيلها كفاتورة مدفوعة؟"
  );

  if (!confirmed) return;

  const button = $("saveInvoiceBtn");

  button.disabled = true;
  button.textContent = "جاري التسجيل...";

  try {
    const response = await postJSON(
      API_CONFIG.INVOICES_API,
      {
        action: "saveInvoice",
        invoice: currentInvoice
      }
    );

    currentInvoice.invoiceID = response.invoiceID;

    $("displayInvoiceID").textContent =
      response.invoiceID;

    $("saveInvoiceBtn").disabled = true;
    $("saveInvoiceBtn").textContent = "تم تسجيل الفاتورة";

    showMessage(
      "تم تسجيل الفاتورة بنجاح وحفظ نسخة ثابتة منها.",
      "success"
    );

    await loadArchive();

  } catch (error) {
    console.error("Save Invoice Error:", error);

    showMessage(
      "تعذر تسجيل الفاتورة: " + error.message,
      "error"
    );

    button.disabled = false;
    button.textContent = "تسجيل الفاتورة";

  }
}


/****************************************************
 * ARCHIVE
 ****************************************************/

async function loadArchive() {
  if (!invoiceApiReady()) {
    $("archiveTableBody").innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell">
          ضع رابط API الفواتير لتحميل الأرشيف
        </td>
      </tr>
    `;

    return;
  }

  const status = $("archiveStatus").value;

  try {
    const url = new URL(API_CONFIG.INVOICES_API);

    url.searchParams.set("action", "archive");
    url.searchParams.set("status", status);

    const response = await getJSON(url.toString());

    archiveInvoices = extractArray(response);

    renderArchive(archiveInvoices);

    showArchiveMessage(
      `عدد الفواتير: ${archiveInvoices.length}`,
      "success"
    );

  } catch (error) {
    console.error("Archive Error:", error);

    $("archiveTableBody").innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell">
          تعذر تحميل الأرشيف
        </td>
      </tr>
    `;

    showArchiveMessage(error.message, "error");
  }
}


function renderArchive(invoices) {
  const tbody = $("archiveTableBody");

  if (!invoices.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell">
          لا توجد فواتير مسجلة
        </td>
      </tr>
    `;

    return;
  }

  tbody.innerHTML = invoices.map(invoice => {
    const id = invoice.InvoiceID || "";
    const status = invoice.PaymentStatus || "UNPAID";

    const statusText =
      status === "PAID" ? "مدفوعة" : "غير مدفوعة";

    const statusClass =
      status === "PAID" ? "status-paid" : "status-unpaid";

    return `
      <tr>
        <td>${escapeHTML(id)}</td>
        <td>${escapeHTML(invoice.EmployeeName || "")}</td>
        <td>${escapeHTML(formatDate(invoice.StartDate))}</td>
        <td>${escapeHTML(formatDate(invoice.EndDate))}</td>
        <td>${money(invoice.NetSalary)}</td>
        <td class="${statusClass}">${statusText}</td>

        <td>
          <div class="archive-actions">
            <button
              class="small-btn"
              data-action="view"
              data-id="${escapeHTML(id)}">
              عرض
            </button>

            <button
              class="small-btn"
              data-action="payment"
              data-id="${escapeHTML(id)}"
              data-status="${status}">
              تغيير الدفع
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}


/****************************************************
 * VIEW ARCHIVED INVOICE
 ****************************************************/

async function viewArchivedInvoice(invoiceID) {
  try {
    const url = new URL(API_CONFIG.INVOICES_API);

    url.searchParams.set("action", "invoice");
    url.searchParams.set("invoiceId", invoiceID);

    const response = await getJSON(url.toString());

    if (!response.data) {
      throw new Error("بيانات الفاتورة غير موجودة");
    }

    currentInvoice = {
      ...response.data,
      invoiceID
    };

    renderInvoice(currentInvoice);

    // الفاتورة القديمة للعرض والتصدير فقط
    $("saveInvoiceBtn").disabled = true;
    $("saveInvoiceBtn").textContent = "فاتورة مسجلة";

    $("exportExcelBtn").disabled = false;
    $("exportPngBtn").disabled = false;
    $("printInvoiceBtn").disabled = false;

    showMessage(
      "تم تحميل نسخة الفاتورة المحفوظة.",
      "success"
    );

    $("invoicePaper").scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

  } catch (error) {
    showArchiveMessage(
      "تعذر عرض الفاتورة: " + error.message,
      "error"
    );
  }
}


/****************************************************
 * CHANGE PAYMENT STATUS
 ****************************************************/

async function changePaymentStatus(invoiceID, currentStatus) {
  const newStatus =
    currentStatus === "PAID" ? "UNPAID" : "PAID";

  const message =
    newStatus === "PAID"
      ? "هل تريد تغيير حالة الفاتورة إلى مدفوعة؟"
      : "هل تريد تغيير حالة الفاتورة إلى غير مدفوعة؟";

  if (!confirm(message)) return;

  try {
    await postJSON(
      API_CONFIG.INVOICES_API,
      {
        action: "updateInvoicePayment",
        invoiceID,
        status: newStatus
      }
    );

    showArchiveMessage(
      "تم تحديث حالة الدفع",
      "success"
    );

    await loadArchive();

  } catch (error) {
    showArchiveMessage(
      "تعذر تحديث حالة الدفع: " + error.message,
      "error"
    );
  }
}


/****************************************************
 * EXPORT EXCEL
 ****************************************************/

async function exportExcel() {
  if (!currentInvoice) return;

  if (typeof ExcelJS === "undefined") {
    showMessage("مكتبة Excel غير متاحة", "error");
    return;
  }

  try {
    const invoice = currentInvoice;

    const workbook = new ExcelJS.Workbook();

    const worksheet = workbook.addWorksheet(
      "كشف حساب",
      { views: [{ rightToLeft: true }] }
    );

    worksheet.columns = [
      { width: 14 },
      { width: 13 },
      { width: 11 },
      { width: 11 },
      { width: 11 },
      { width: 13 },
      { width: 14 },
      { width: 14 },
      { width: 11 },
      { width: 10 },
      { width: 12 },
      { width: 14 },
      { width: 11 },
      { width: 14 }
    ];

    const titleRow = worksheet.addRow([
      "كشف حساب موظف"
    ]);

    worksheet.mergeCells("A1:N1");

    titleRow.height = 30;

    titleRow.getCell(1).font = {
      name: "Arial",
      size: 16,
      bold: true
    };

    titleRow.getCell(1).alignment = {
      horizontal: "center",
      vertical: "middle"
    };

    worksheet.addRow([
      `الموظف: ${invoice.employeeName}`,
      "",
      "",
      "",
      "",
      `كود الموظف: ${invoice.employeeCode}`
    ]);

    worksheet.mergeCells("A2:E2");
    worksheet.mergeCells("F2:N2");

    worksheet.addRow([
      `من تاريخ: ${invoice.startDate}`,
      "",
      "",
      "",
      "",
      `إلى تاريخ: ${invoice.endDate}`
    ]);

    worksheet.mergeCells("A3:E3");
    worksheet.mergeCells("F3:N3");

    worksheet.addRow([]);

    const headers = [
      "التاريخ",
      "اليوم",
      "الحالة",
      "الحضور",
      "الانصراف",
      "ساعات العمل",
      "ساعات الوردية",
      "قيمة الوردية",
      "إضافي",
      "حوافز",
      "التأخير",
      "انصراف مبكر",
      "السلف",
      "خصومات أخرى"
    ];

    const headerRow = worksheet.addRow(headers);

    headerRow.height = 25;

    headerRow.eachCell(cell => {
      cell.font = {
        name: "Arial",
        size: 10,
        bold: true
      };

      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true
      };

      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE9EDF2" }
      };

      cell.border = {
        top: { style: "thin" },
        bottom: { style: "thin" },
        left: { style: "thin" },
        right: { style: "thin" }
      };
    });

    invoice.shifts.forEach(item => {
      const row = worksheet.addRow([
        formatDate(item.date),
        item.day,
        item.status,
        item.attendanceTime,
        item.departureTime,
        item.actualHours,
        item.plannedHours,
        item.plannedAmount,
        item.bonus,
        0,
        item.lateDeduction,
        item.earlyLeaveDeduction,
        item.advance,
        item.otherDiscount
      ]);

      row.eachCell(cell => {
        cell.font = {
          name: "Arial",
          size: 10
        };

        cell.alignment = {
          horizontal: "center",
          vertical: "middle"
        };

        cell.border = {
          top: { style: "thin" },
          bottom: { style: "thin" },
          left: { style: "thin" },
          right: { style: "thin" }
        };

        if (typeof cell.value === "number") {
          cell.numFmt = "#,##0.00";
        }
      });
    });

    worksheet.addRow([]);

    const summary = [
      ["أيام الحضور", invoice.attendanceDays],
      ["أيام الغياب", invoice.absenceDays],
      ["أجر الساعة", invoice.hourlyRate],
      ["إجمالي الاستحقاقات", invoice.totalEntitlements],
      ["إجمالي الاستقطاعات", invoice.totalDeductions],
      ["صافي الحساب", invoice.netSalary]
    ];

    summary.forEach(([label, value]) => {
      const row = worksheet.addRow([label, value]);

      worksheet.mergeCells(
        `A${row.number}:B${row.number}`
      );

      row.getCell(1).font = {
        name: "Arial",
        bold: true,
        size: 11
      };

      row.getCell(2).font = {
        name: "Arial",
        bold: true,
        size: 11
      };

      row.getCell(1).alignment = {
        horizontal: "right"
      };

      row.getCell(2).alignment = {
        horizontal: "center"
      };

      row.getCell(1).border = {
        bottom: { style: "thin" }
      };

      row.getCell(2).border = {
        bottom: { style: "thin" }
      };

      if (typeof value === "number") {
        row.getCell(2).numFmt = "#,##0.00";
      }
    });

    const buffer = await workbook.xlsx.writeBuffer();

    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });

    downloadBlob(
      blob,
      `Invoice_${invoice.employeeName}_${invoice.startDate}_${invoice.endDate}.xlsx`
    );

  } catch (error) {
    console.error("Excel Error:", error);

    showMessage(
      "تعذر إنشاء ملف Excel: " + error.message,
      "error"
    );
  }
}


/****************************************************
 * EXPORT PNG
 ****************************************************/

async function exportPNG() {
  if (!currentInvoice) return;

  if (typeof html2canvas === "undefined") {
    showMessage("مكتبة الصور غير متاحة", "error");
    return;
  }

  try {
    const canvas = await html2canvas(
      $("invoicePaper"),
      {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true
      }
    );

    canvas.toBlob(blob => {
      if (!blob) {
        showMessage("تعذر إنشاء الصورة", "error");
        return;
      }

      downloadBlob(
        blob,
        `Invoice_${currentInvoice.employeeName}.png`
      );
    });

  } catch (error) {
    console.error("PNG Error:", error);

    showMessage(
      "تعذر إنشاء الصورة: " + error.message,
      "error"
    );
  }
}


function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}


/****************************************************
 * PRINT
 ****************************************************/

function printInvoice() {
  if (!currentInvoice) return;

  window.print();
}


/****************************************************
 * EVENTS
 ****************************************************/

function setupEvents() {
  $("generateInvoiceBtn").addEventListener(
    "click",
    generateInvoice
  );

  $("saveInvoiceBtn").addEventListener(
    "click",
    saveCurrentInvoice
  );

  $("exportExcelBtn").addEventListener(
    "click",
    exportExcel
  );

  $("exportPngBtn").addEventListener(
    "click",
    exportPNG
  );

  $("printInvoiceBtn").addEventListener(
    "click",
    printInvoice
  );

  $("refreshArchiveBtn").addEventListener(
    "click",
    loadArchive
  );

  $("archiveStatus").addEventListener(
    "change",
    loadArchive
  );

  $("archiveTableBody").addEventListener(
    "click",
    event => {
      const button = event.target.closest("button");

      if (!button) return;

      const id = button.dataset.id;
      const action = button.dataset.action;

      if (action === "view") {
        viewArchivedInvoice(id);
      }

      if (action === "payment") {
        changePaymentStatus(
          id,
          button.dataset.status
        );
      }
    }
  );
}


/****************************************************
 * INITIALIZATION
 ****************************************************/

async function initializeInvoicePage() {
  setupEvents();

  disableInvoiceActions();

  await loadEmployees();

  if (invoiceApiReady()) {
    await loadArchive();
  } else {
    $("archiveTableBody").innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell">
          في انتظار إضافة رابط API الفواتير
        </td>
      </tr>
    `;
  }
}


document.addEventListener(
  "DOMContentLoaded",
  initializeInvoicePage
);
