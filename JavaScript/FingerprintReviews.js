
/* ==========================================
   TS - FINGERPRINTS REVIEW
   Frontend Application
========================================== */


/* ==========================================
   CONFIGURATION
========================================== */

const APP_CONFIG = {

  // رابط ملف البصمات الخام من مشروع TS-Logger
  RAW_FINGERPRINTS_URL:
    "https://opensheet.elk.sh/1f5WLE81c_vIxOu2ZfYjUMSMAHfm-aGgy11oYvXgKiR0/fingerprints_up",

  // رابط ملف الموظفين
  EMPLOYEES_URL:
    "https://opensheet.elk.sh/1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw/Employees",

  // ضع هنا رابط Google Apps Script الجديد بعد النشر
  REVIEW_API_URL:
    "https://script.google.com/macros/s/AKfycby2RNV2iq2NN8V1--QzwhZo5mhg7s7riKpzrcFjiFsxI02NPxMHWWyfqjU5f8CNKtJ-/exec"

};


/* ==========================================
   APPLICATION STATE
========================================== */

const state = {

  employees: [],
  employeeMap: new Map(),

  rawRecords: [],
  records: [],

  savedReviews: new Map(),

  loaded: false,
  saving: false

};


/* ==========================================
   DOM ELEMENTS
========================================== */

const elements = {

  employeeScope: document.getElementById("employeeScope"),
  employeeField: document.getElementById("employeeField"),
  employeeSelect: document.getElementById("employeeSelect"),
  employeeSearch: document.getElementById("employeeSearch"),
  employeeSuggestions: document.getElementById("employeeSuggestions"),

  startDate: document.getElementById("startDate"),
  endDate: document.getElementById("endDate"),

  loadBtn: document.getElementById("loadBtn"),
  loadMessage: document.getElementById("loadMessage"),

  connectionDot: document.getElementById("connectionDot"),
  connectionText: document.getElementById("connectionText"),

  statisticsSection: document.getElementById("statisticsSection"),
  reviewSection: document.getElementById("reviewSection"),

  totalCount: document.getElementById("totalCount"),
  undefinedCount: document.getElementById("undefinedCount"),
  attendanceCount: document.getElementById("attendanceCount"),
  departureCount: document.getElementById("departureCount"),
  ignoredCount: document.getElementById("ignoredCount"),
  approvedCount: document.getElementById("approvedCount"),

  approvalFilter: document.getElementById("approvalFilter"),
  classificationFilter: document.getElementById("classificationFilter"),
  searchInput: document.getElementById("searchInput"),

  recordsTableBody: document.getElementById("recordsTableBody"),
  emptyState: document.getElementById("emptyState"),

  visibleCount: document.getElementById("visibleCount"),

  saveBtn: document.getElementById("saveBtn"),
  changesCount: document.getElementById("changesCount")

};


/* ==========================================
   HELPERS
========================================== */

function normalizeValue(value) {

  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();

}


function normalizeEmployeeCode(value) {

  const code = normalizeValue(value);

  if (/^\d+\.0+$/.test(code)) {
    return code.replace(/\.0+$/, "");
  }

  return code;

}


function normalizeDate(value) {

  if (!value) {
    return "";
  }

  const text = normalizeValue(value);

  // YYYY-MM-DD
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // DD/MM/YYYY
  const arabicDateMatch = text.match(
    /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/
  );

  if (arabicDateMatch) {

    const day = arabicDateMatch[1].padStart(2, "0");
    const month = arabicDateMatch[2].padStart(2, "0");
    const year = arabicDateMatch[3];

    return `${year}-${month}-${day}`;
  }

  // Date fallback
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


function normalizeTime(value) {

  if (!value) {
    return "";
  }

  const text = normalizeValue(value);

  const match = text.match(
    /(?:T|\s)?(\d{1,2}):(\d{2})(?::(\d{2}))?/
  );

  if (!match) {
    return text;
  }

  return [
    match[1].padStart(2, "0"),
    match[2],
    (match[3] || "00").padStart(2, "0")
  ].join(":");

}


function escapeHTML(value) {

  return normalizeValue(value).replace(
    /[&<>"']/g,
    character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]
  );

}


/* ==========================================
   IDENTITY
========================================== */

// يجب أن تطابق طريقة تكوين المفتاح في Config.gs / Main.gs

function createRecordIdentity(record) {

  return [
    normalizeEmployeeCode(record.EmployeeCode),
    normalizeDate(record.Date),
    normalizeTime(record.Time),
    normalizeValue(record.MovementType),
    normalizeValue(record.DeviceIP)
  ].join("|");

}


/* ==========================================
   CONNECTION STATUS
========================================== */

function setConnectionStatus(status, message) {

  elements.connectionDot.className = "status-dot";

  if (status === "connected") {
    elements.connectionDot.classList.add("connected");
  }

  if (status === "error") {
    elements.connectionDot.classList.add("error");
  }

  elements.connectionText.textContent = message;

}


/* ==========================================
   MESSAGE
========================================== */

function showMessage(message, type = "info") {

  elements.loadMessage.textContent = message;
  elements.loadMessage.className = `message ${type}`;
  elements.loadMessage.hidden = false;

}


function hideMessage() {

  elements.loadMessage.hidden = true;

}


/* ==========================================
   API REQUEST
========================================== */

async function apiRequest(action, payload = null) {

  if (
    !APP_CONFIG.REVIEW_API_URL ||
    APP_CONFIG.REVIEW_API_URL.includes("PUT_YOUR")
  ) {
    throw new Error("يرجى وضع رابط Google Apps Script الجديد.");
  }

  const url = new URL(APP_CONFIG.REVIEW_API_URL);
  let response;

  if (action === "list" || action === "health") {

    url.searchParams.set("action", action);

    response = await fetch(url.toString(), {
      method: "GET",
      redirect: "follow"
    });

  } else if (action === "save") {

    response = await fetch(APP_CONFIG.REVIEW_API_URL, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload)
    });

  } else {
    throw new Error(`Unsupported API action: ${action}`);
  }

  if (!response.ok) {
    throw new Error(`HTTP Error: ${response.status}`);
  }

  const responseText = await response.text();

  let result;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(
      "استجابة Google Apps Script ليست JSON صالحًا. راجع نشر Web App."
    );
  }

  if (!result || typeof result !== "object") {
    throw new Error("استجابة API فارغة أو غير صحيحة.");
  }

  if (result.success !== true) {
    throw new Error(result.message || "API request failed.");
  }

  return result;
}


/* ==========================================
   LOAD EMPLOYEES
========================================== */

function getEmployeeCodeFromRow(row) {

  return normalizeEmployeeCode(
    row.EmployeeCode ??
    row.EmployeeID ??
    row.EmployeeId ??
    row.Code ??
    row["رقم الموظف"]
  );

}


function getEmployeeNameFromRow(row) {

  return normalizeValue(
    row.EmployeeName ??
    row.Name ??
    row.name ??
    row["اسم الموظف"]
  );

}


async function loadEmployees() {
  try {
    const response = await fetch(APP_CONFIG.EMPLOYEES_URL);

    if (!response.ok) {
      throw new Error("تعذر تحميل الموظفين.");
    }

    const employees = await response.json();

    if (!Array.isArray(employees)) {
      throw new Error("بيانات الموظفين غير صحيحة.");
    }

    state.employees = employees
      .map(employee => ({
        code: getEmployeeCodeFromRow(employee),
        name: getEmployeeNameFromRow(employee)
      }))
      .filter(employee => employee.code && employee.name);

    state.employeeMap.clear();

    state.employees.forEach(employee => {
      state.employeeMap.set(employee.code, employee.name);
    });

    renderEmployeeOptions();

    return true;

  } catch (error) {
    console.error("Employees Error:", error);

    elements.employeeSearch.disabled = true;
    elements.employeeSearch.placeholder = "تعذر تحميل الموظفين";
    elements.employeeSelect.value = "";

    throw error;
  }
}


/* ==========================================
   EMPLOYEE OPTIONS
========================================== */

function renderEmployeeOptions() {
  elements.employeeSelect.value = "";

  elements.employeeSearch.disabled = false;
  elements.employeeSearch.value = "";
  elements.employeeSearch.placeholder = "ابحث بالاسم أو رقم الموظف...";

  elements.employeeSuggestions.innerHTML = "";
  elements.employeeSuggestions.hidden = true;
}


function searchEmployeeSuggestions() {
  const query = normalizeValue(
    elements.employeeSearch.value
  ).toLowerCase();

  // عند تغيير النص يجب اختيار موظف من النتائج مرة أخرى
  elements.employeeSelect.value = "";

  if (!query) {
    elements.employeeSuggestions.innerHTML = "";
    elements.employeeSuggestions.hidden = true;
    return;
  }

  const matches = state.employees.filter(employee => {
    const code = employee.code.toLowerCase();
    const name = employee.name.toLowerCase();

    return code.includes(query) || name.includes(query);
  });

  if (matches.length === 0) {
    elements.employeeSuggestions.innerHTML = `
      <div class="employee-no-results">
        لا توجد نتائج مطابقة
      </div>
    `;

    elements.employeeSuggestions.hidden = false;
    return;
  }

  elements.employeeSuggestions.innerHTML = matches
    .slice(0, 50)
    .map(employee => `
      <div
        class="employee-suggestion"
        data-code="${escapeHTML(employee.code)}"
      >
        <strong>${escapeHTML(employee.name)}</strong>
        <small>رقم الموظف: ${escapeHTML(employee.code)}</small>
      </div>
    `)
    .join("");

  elements.employeeSuggestions.hidden = false;
}


function selectEmployeeSuggestion(event) {
  const suggestion = event.target.closest(".employee-suggestion");

  if (!suggestion) return;

  const code = suggestion.dataset.code;

  const employee = state.employees.find(
    item => item.code === code
  );

  if (!employee) return;

  elements.employeeSelect.value = employee.code;

  elements.employeeSearch.value =
    `${employee.code} - ${employee.name}`;

  elements.employeeSuggestions.hidden = true;
  elements.employeeSuggestions.innerHTML = "";
}


function hideEmployeeSuggestions(event) {
  if (
    !elements.employeeSearch.contains(event.target) &&
    !elements.employeeSuggestions.contains(event.target)
  ) {
    elements.employeeSuggestions.hidden = true;
  }
}

/* ==========================================
   LOAD SAVED REVIEWS
========================================== */

async function loadSavedReviews() {

  const result = await apiRequest("list");

  state.savedReviews.clear();

  (result.data || []).forEach(review => {

    const key = createRecordIdentity(review);

    state.savedReviews.set(key, {
      FinalClassification: normalizeValue(
        review.FinalClassification
      ),

      IsApproved: review.IsApproved === true
    });

  });

  return state.savedReviews;

}


/* ==========================================
   LOAD RAW FINGERPRINTS
========================================== */

async function loadRawFingerprints() {

  const response = await fetch(APP_CONFIG.RAW_FINGERPRINTS_URL);

  if (!response.ok) {
    throw new Error("تعذر تحميل ملف البصمات الخام.");
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error("صيغة ملف البصمات غير صحيحة.");
  }

  return data;

}


/* ==========================================
   NORMALIZE RAW RECORD
========================================== */

function normalizeRawRecord(raw) {

  return {

    EmployeeCode: normalizeEmployeeCode(
      raw.EmployeeCode
    ),

    EmployeeName: normalizeValue(
      raw.EmployeeName
    ),

    Date: normalizeDate(
      raw.Date
    ),

    Time: normalizeTime(
      raw.Time
    ),

    MovementType: normalizeValue(
      raw.MovementType
    ),

    DeviceIP: normalizeValue(
      raw.DeviceIP
    ),

    FinalClassification: "غير محدد",

    IsApproved: false,

    Suggestion: "غير محدد",

    OriginalClassification: "غير محدد",

    OriginalApproval: false,

    Identity: ""

  };

}


/* ==========================================
   SYSTEM SUGGESTION
========================================== */

function getSystemSuggestion(record) {

  const movement = normalizeValue(record.MovementType);

  if (movement.includes("حضور")) {
    return "حضور";
  }

  if (movement.includes("انصراف")) {
    return "انصراف";
  }

  return "غير محدد";

}


/* ==========================================
   APPLY SAVED REVIEWS
========================================== */

function applySavedReviews(records) {

  return records.map(record => {

    const key = createRecordIdentity(record);

    const saved = state.savedReviews.get(key);

    const suggestion = getSystemSuggestion(record);

    const classification = saved
      ? saved.FinalClassification
      : "غير محدد";

    const approval = saved
      ? saved.IsApproved
      : false;

    return {

      ...record,

      Suggestion: suggestion,

      FinalClassification: classification,

      IsApproved: approval,

      OriginalClassification: classification,

      OriginalApproval: approval,

      Identity: key

    };

  });

}


/* ==========================================
   FILTER RAW RECORDS
========================================== */

function filterRawRecords(records) {

  const scope = elements.employeeScope.value;

  const selectedEmployee = elements.employeeSelect.value;

  const startDate = elements.startDate.value;

  const endDate = elements.endDate.value;

  if (scope === "one" && !selectedEmployee) {
    throw new Error("من فضلك اختر الموظف.");
  }

  if (startDate && endDate && startDate > endDate) {
    throw new Error("تاريخ البداية يجب أن يكون قبل تاريخ النهاية.");
  }

  return records.filter(record => {

    if (
      scope === "one" &&
      normalizeEmployeeCode(record.EmployeeCode) !== selectedEmployee
    ) {
      return false;
    }

    const date = normalizeDate(record.Date);

    if (startDate && date < startDate) {
      return false;
    }

    if (endDate && date > endDate) {
      return false;
    }

    return true;

  });

}


/* ==========================================
   LOAD BUTTON
========================================== */

async function handleLoadFingerprints() {

  if (state.saving) {
    return;
  }

  if (getChangedRecords().length > 0) {

    const confirmed = confirm(
      "يوجد تعديلات لم يتم حفظها. تحميل بيانات جديدة سيؤدي إلى فقدان هذه التعديلات. هل تريد المتابعة؟"
    );

    if (!confirmed) {
      return;
    }

  }

  elements.loadBtn.disabled = true;
  elements.loadBtn.textContent = "جاري التحميل...";

  hideMessage();

  try {

const rawRecords = await loadRawFingerprints();

    await loadSavedReviews();

    state.rawRecords = rawRecords.map(normalizeRawRecord);

    const filtered = filterRawRecords(state.rawRecords);

    const uniqueRecords = new Map();

    filtered.forEach(record => {

      const key = createRecordIdentity(record);

      // تجنب عرض نفس البصمة مرتين
      if (!uniqueRecords.has(key)) {
        uniqueRecords.set(key, record);
      }

    });

    state.records = applySavedReviews(
      Array.from(uniqueRecords.values())
    );

    state.loaded = true;

    elements.statisticsSection.hidden = false;
    elements.reviewSection.hidden = false;

    elements.approvalFilter.value = "all";
    elements.classificationFilter.value = "all";
    elements.searchInput.value = "";

    renderAll();

    setConnectionStatus("connected", "متصل");

    showMessage(
      `تم تحميل ${state.records.length} بصمة بنجاح.`,
      "success"
    );

  } catch (error) {

    console.error(error);

    setConnectionStatus("error", "حدث خطأ");

    showMessage(error.message, "error");

  } finally {

    elements.loadBtn.disabled = false;
    elements.loadBtn.textContent = "تحميل البصمات";

  }

}


/* ==========================================
   CHANGE DETECTION
========================================== */

function hasRecordChanged(record) {

  return (
    record.FinalClassification !== record.OriginalClassification ||
    record.IsApproved !== record.OriginalApproval
  );

}


function getChangedRecords() {

  return state.records.filter(hasRecordChanged);

}


/* ==========================================
   UPDATE CHANGE COUNTER
========================================== */

function updateChangesCounter() {

  const changed = getChangedRecords();

  elements.changesCount.textContent =
    changed.length > 0
      ? `${changed.length} سجل تم تعديله`
      : "لا توجد تعديلات";

  elements.saveBtn.disabled =
    changed.length === 0 || state.saving;

}


/* ==========================================
   UPDATE STATISTICS
========================================== */

function updateStatistics() {

  const records = state.records;

  elements.totalCount.textContent = records.length;

  elements.undefinedCount.textContent =
    records.filter(r => r.FinalClassification === "غير محدد").length;

  elements.attendanceCount.textContent =
    records.filter(r => r.FinalClassification === "حضور").length;

  elements.departureCount.textContent =
    records.filter(r => r.FinalClassification === "انصراف").length;

  elements.ignoredCount.textContent =
    records.filter(r => r.FinalClassification === "تجاهل").length;

  elements.approvedCount.textContent =
    records.filter(r => r.IsApproved).length;

}


/* ==========================================
   GET FILTERED VIEW
========================================== */

function getVisibleRecords() {

  const approval = elements.approvalFilter.value;

  const classification = elements.classificationFilter.value;

  const search = normalizeValue(
    elements.searchInput.value
  ).toLowerCase();

  return state.records.filter(record => {

    if (
      approval === "approved" &&
      !record.IsApproved
    ) {
      return false;
    }

    if (
      approval === "pending" &&
      record.IsApproved
    ) {
      return false;
    }

    if (
      classification !== "all" &&
      record.FinalClassification !== classification
    ) {
      return false;
    }

    if (search) {

      const employeeCode = record.EmployeeCode.toLowerCase();

      const employeeName = record.EmployeeName.toLowerCase();

      if (
        !employeeCode.includes(search) &&
        !employeeName.includes(search)
      ) {
        return false;
      }

    }

    return true;

  });

}


/* ==========================================
   CLASSIFICATION STYLE
========================================== */

function getClassificationClass(value) {

  switch (value) {

    case "حضور":
      return "attendance";

    case "انصراف":
      return "departure";

    case "تجاهل":
      return "ignored";

    default:
      return "undefined";

  }

}


/* ==========================================
   RENDER TABLE
========================================== */

function renderTable() {

  const records = getVisibleRecords();

  elements.recordsTableBody.innerHTML = "";

  elements.visibleCount.textContent =
    `${records.length} من ${state.records.length} سجل`;

  elements.emptyState.hidden = records.length !== 0;

  records.forEach(record => {

    const row = document.createElement("tr");

    if (hasRecordChanged(record)) {
      row.classList.add("changed");
    }

    const classificationClass = getClassificationClass(
      record.FinalClassification
    );

    const suggestionClass = getClassificationClass(
      record.Suggestion
    );

    const isClassified =
      record.FinalClassification !== "غير محدد";

    row.innerHTML = `

      <td>${escapeHTML(record.EmployeeCode)}</td>

      <td>${escapeHTML(record.EmployeeName)}</td>

      <td>${escapeHTML(record.Date)}</td>

      <td>${escapeHTML(record.Time)}</td>

      <td>
        <span class="suggestion ${suggestionClass}">
          ${escapeHTML(record.Suggestion)}
        </span>
      </td>

      <td>
        <select
          class="classification-select ${classificationClass}"
          data-identity="${escapeHTML(record.Identity)}"
          aria-label="التصنيف النهائي"
        >

          <option value="غير محدد"
            ${record.FinalClassification === "غير محدد" ? "selected" : ""}>
            غير محدد
          </option>

          <option value="حضور"
            ${record.FinalClassification === "حضور" ? "selected" : ""}>
            حضور
          </option>

          <option value="انصراف"
            ${record.FinalClassification === "انصراف" ? "selected" : ""}>
            انصراف
          </option>

          <option value="تجاهل"
            ${record.FinalClassification === "تجاهل" ? "selected" : ""}>
            تجاهل
          </option>

        </select>
      </td>

      <td>
        <span class="review-status ${isClassified ? "done" : ""}">
          ${isClassified ? "تم التصنيف" : "لم تتم المراجعة"}
        </span>
      </td>

      <td>
        <input
          type="checkbox"
          class="approval-checkbox"
          data-identity="${escapeHTML(record.Identity)}"
          ${record.IsApproved ? "checked" : ""}
          ${!isClassified ? "disabled" : ""}
          aria-label="اعتماد البصمة"
        >
      </td>

    `;

    elements.recordsTableBody.appendChild(row);

  });

}


/* ==========================================
   RENDER ALL
========================================== */

function renderAll() {

  updateStatistics();

  renderTable();

  updateChangesCounter();

}


/* ==========================================
   UPDATE CLASSIFICATION
========================================== */

function handleClassificationChange(event) {

  const select = event.target.closest(".classification-select");

  if (!select) {
    return;
  }

  const identity = select.dataset.identity;

  const record = state.records.find(
    item => item.Identity === identity
  );

  if (!record) {
    return;
  }

  record.FinalClassification = select.value;

  // لا يمكن اعتماد بصمة بدون تصنيف
  if (record.FinalClassification === "غير محدد") {
    record.IsApproved = false;
  }

  renderAll();

}


/* ==========================================
   UPDATE APPROVAL
========================================== */

function handleApprovalChange(event) {

  const checkbox = event.target.closest(".approval-checkbox");

  if (!checkbox) {
    return;
  }

  const identity = checkbox.dataset.identity;

  const record = state.records.find(
    item => item.Identity === identity
  );

  if (!record) {
    return;
  }

  if (record.FinalClassification === "غير محدد") {
    checkbox.checked = false;
    return;
  }

  record.IsApproved = checkbox.checked;

  renderAll();

}


/* ==========================================
   SAVE CHANGES
========================================== */

async function handleSaveChanges() {

  const changedRecords = getChangedRecords();

  if (changedRecords.length === 0) {
    return;
  }

  const confirmed = confirm(
    `سيتم حفظ تعديلات ${changedRecords.length} بصمة فقط. هل تريد المتابعة؟`
  );

  if (!confirmed) {
    return;
  }

  state.saving = true;

  elements.saveBtn.disabled = true;
  elements.saveBtn.textContent = "جاري الحفظ...";

  try {

    const payloadRecords = changedRecords.map(record => ({

      EmployeeCode: record.EmployeeCode,

      EmployeeName: record.EmployeeName,

      Date: record.Date,

      Time: record.Time,

      MovementType: record.MovementType,

      DeviceIP: record.DeviceIP,

      FinalClassification: record.FinalClassification,

      IsApproved: record.IsApproved

    }));

    const result = await apiRequest("save", {
      action: "save",
      records: payloadRecords
    });


    /*
      Update local baseline only after successful response.
    */

    changedRecords.forEach(record => {

      record.OriginalClassification =
        record.FinalClassification;

      record.OriginalApproval =
        record.IsApproved;

    });


    // Reload saved reviews to keep the local state synchronized
    await loadSavedReviews();

    renderAll();

    showMessage(
      `تم الحفظ بنجاح. السجلات المحفوظة أو المحدثة: ${result.saved}، المحذوفة من التصنيفات: ${result.deleted}.`,
      "success"
    );

  } catch (error) {

    console.error("Save Error:", error);

    showMessage(
      `فشل الحفظ: ${error.message}`,
      "error"
    );

  } finally {

    state.saving = false;

    elements.saveBtn.textContent = "حفظ التعديلات";

    updateChangesCounter();

  }

}


/* ==========================================
   EVENT LISTENERS
========================================== */

function setupEvents() {
elements.employeeSearch.addEventListener(
  "input",
  searchEmployeeSuggestions
);

elements.employeeSuggestions.addEventListener(
  "click",
  selectEmployeeSuggestion
);

document.addEventListener(
  "click",
  hideEmployeeSuggestions
);
  elements.employeeScope.addEventListener("change", () => {

    const isSpecific =
      elements.employeeScope.value === "one";

    elements.employeeField.hidden = !isSpecific;

  });


  elements.loadBtn.addEventListener(
    "click",
    handleLoadFingerprints
  );


  elements.saveBtn.addEventListener(
    "click",
    handleSaveChanges
  );


  elements.recordsTableBody.addEventListener(
    "change",
    event => {

      if (event.target.matches(".classification-select")) {
        handleClassificationChange(event);
      }

      if (event.target.matches(".approval-checkbox")) {
        handleApprovalChange(event);
      }

    }
  );


  elements.approvalFilter.addEventListener(
    "change",
    renderTable
  );


  elements.classificationFilter.addEventListener(
    "change",
    renderTable
  );


  elements.searchInput.addEventListener(
    "input",
    renderTable
  );

}


/* ==========================================
   INITIALIZE
========================================== */

async function initializeApp() {

  setupEvents();

  setConnectionStatus("connecting", "جاري الاتصال...");

  try {

    await loadEmployees();

    // Test the new review API
    await apiRequest("health");

    setConnectionStatus("connected", "متصل");

  } catch (error) {

    console.error("Initialization Error:", error);

    setConnectionStatus("error", "تعذر الاتصال");

    showMessage(
      error.message,
      "error"
    );

  }

}


document.addEventListener(
  "DOMContentLoaded",
  initializeApp
);










setupEvents