
/* ==========================================
   TS LOGGER - EDIT SHIFTS
========================================== */


/* ==========================================
   CONFIGURATION
========================================== */

const APP_CONFIG = {

  SHIFTS_API_URL: "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec",
  SHIFT_EMPLOYEES_CACHE_KEY: "ts_logger_shift_employees_v1"

};


/* ==========================================
   DOM ELEMENTS
========================================== */

const elements = {

  message: document.getElementById("message"),

  searchInput: document.getElementById("searchInput"),
  searchSuggestions: document.getElementById("searchSuggestions"),
  searchBtn: document.getElementById("searchBtn"),
  searchStatus: document.getElementById("searchStatus"),

  resultsBody: document.getElementById("resultsBody"),
  resultsCount: document.getElementById("resultsCount"),

  editSection: document.getElementById("editSection"),
  editForm: document.getElementById("editForm"),

  shiftID: document.getElementById("shiftID"),

  selectedEmployeeName: document.getElementById("selectedEmployeeName"),
  selectedEmployeeCode: document.getElementById("selectedEmployeeCode"),
  selectedShiftID: document.getElementById("selectedShiftID"),
  selectedShiftDate: document.getElementById("selectedShiftDate"),

  plannedStartTime: document.getElementById("plannedStartTime"),
  plannedHours: document.getElementById("plannedHours"),
  lateDeductionMode: document.getElementById("lateDeductionMode"),
  earlyDeductionMode: document.getElementById("earlyDeductionMode"),

  saveBtn: document.getElementById("saveBtn"),
  cancelBtn: document.getElementById("cancelBtn")

};


/* ==========================================
   STATE
========================================== */

const state = {

  shifts: [],
  shiftEmployees: [],
  selectedShift: null,
  searching: false,
  saving: false,
  deleting: false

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


function normalizeArabic(text) {

  return normalizeValue(text)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");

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


function formatTime(value) {

  const time = normalizeValue(value);

  if (!time) return "";

  const match = time.match(/^(\d{1,2}):(\d{2})/);

  if (!match) return time;

  return `${match[1].padStart(2, "0")}:${match[2]}`;

}


function parseModeValue(raw) {

  if (raw === undefined || raw === null || raw === "") return null;

  const text = String(raw).trim().toLowerCase();

  if (text === "0" || text === "none" || text === "بدون خصم") return 0;
  if (text === "2" || text === "double" || text === "دوبل" || text === "مضاعف") return 2;
  if (text === "1" || text === "normal" || text === "عادي") return 1;

  const num = Number(raw);
  if ([0, 1, 2].includes(num)) return num;

  return null;

}


function extractLateDeductionMode(shift) {

  if (!shift || typeof shift !== "object") return 1;

  const raw =
    shift.LateDeductionMode ??
    shift.lateDeductionMode ??
    shift.LateMultiplier ??
    shift.lateMultiplier ??
    shift.DeductionMode ??
    shift.deductionMode;

  const parsed = parseModeValue(raw);
  if (parsed !== null) return parsed;

  const rate = Number(shift.HourlyRate ?? shift.hourlyRate ?? 0);
  const lateMin = Number(shift.LateMinutes ?? shift.lateMinutes ?? 0);
  const lateDed = Number(shift.LateDeduction ?? shift.lateDeduction ?? 0);

  if (rate > 0 && lateMin > 0) {
    if (lateDed === 0) return 0;
    const unitDeduction = (rate / 60) * lateMin;
    const ratio = lateDed / unitDeduction;
    if (Math.abs(ratio - 2) < 0.15) return 2;
    if (Math.abs(ratio - 1) < 0.15) return 1;
  }

  return 1;

}


function extractEarlyDeductionMode(shift) {

  if (!shift || typeof shift !== "object") return 1;

  const raw =
    shift.EarlyDeductionMode ??
    shift.earlyDeductionMode ??
    shift.EarlyMultiplier ??
    shift.earlyMultiplier;

  const parsed = parseModeValue(raw);
  if (parsed !== null) return parsed;

  const rate = Number(shift.HourlyRate ?? shift.hourlyRate ?? 0);
  const earlyMin = Number(shift.EarlyLeaveMinutes ?? shift.earlyLeaveMinutes ?? 0);
  const earlyDed = Number(shift.EarlyLeaveDeduction ?? shift.earlyLeaveDeduction ?? 0);

  if (rate > 0 && earlyMin > 0) {
    if (earlyDed === 0) return 0;
    const unitDeduction = (rate / 60) * earlyMin;
    const ratio = earlyDed / unitDeduction;
    if (Math.abs(ratio - 2) < 0.15) return 2;
    if (Math.abs(ratio - 1) < 0.15) return 1;
  }

  return 1;

}


function extractEmployeeFromRow(row) {

  if (!row || typeof row !== "object") return null;

  const code = normalizeValue(
    row.EmployeeCode ?? row.employeeCode ?? row.code ?? ""
  );
  const name = normalizeValue(
    row.EmployeeName ?? row.employeeName ?? row.name ?? ""
  );

  if (!code && !name) return null;

  return {
    EmployeeCode: code,
    EmployeeName: name
  };

}


function loadCachedShiftEmployees() {

  try {
    const raw = localStorage.getItem(APP_CONFIG.SHIFT_EMPLOYEES_CACHE_KEY);
    if (!raw) return;

    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      cacheShiftEmployees(parsed, false);
    }
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }

}


function saveCachedShiftEmployees(list) {

  try {
    localStorage.setItem(
      APP_CONFIG.SHIFT_EMPLOYEES_CACHE_KEY,
      JSON.stringify(list)
    );
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }

}


function cacheShiftEmployees(shifts, persist = true) {

  if (!Array.isArray(shifts) || shifts.length === 0) return;

  const map = new Map();

  state.shiftEmployees.forEach(emp => {
    const clean = extractEmployeeFromRow(emp);
    if (clean) map.set(`${clean.EmployeeCode}||${clean.EmployeeName}`, clean);
  });

  shifts.forEach(row => {
    const clean = extractEmployeeFromRow(row);
    if (clean) map.set(`${clean.EmployeeCode}||${clean.EmployeeName}`, clean);
  });

  state.shiftEmployees = Array.from(map.values());

  if (persist) {
    saveCachedShiftEmployees(state.shiftEmployees);
  }

}


async function fetchJsonAction(params) {

  const apiUrl = APP_CONFIG.SHIFTS_API_URL;
  if (!apiUrl || apiUrl.includes("PUT_YOUR")) return null;

  const url = new URL(apiUrl);
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  const response = await fetch(url.toString(), {
    method: "GET",
    redirect: "follow"
  });

  if (!response.ok) return null;

  const text = await response.text();
  return JSON.parse(text);

}


async function loadShiftEmployees() {

  loadCachedShiftEmployees();

  const attempts = [
    { action: "shiftEmployees" },
    { action: "searchShifts", q: " " },
    { action: "searchShifts", q: "*" },
    { action: "shifts" }
  ];

  for (const params of attempts) {
    try {
      const result = await fetchJsonAction(params);
      if (!result || result.success === false) continue;

      const list = Array.isArray(result)
        ? result
        : (result.data || result.employees || result.shifts || result.records || []);

      if (Array.isArray(list) && list.length > 0) {
        cacheShiftEmployees(list, true);
        return;
      }
    } catch {
      // جرّب المحاولة التالية
    }
  }

}


function showMessage(message, type = "info") {

  elements.message.textContent = message;
  elements.message.className = `message ${type}`;

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });

}


function hideMessage() {

  elements.message.className = "message hidden";
  elements.message.textContent = "";

}


function setSearchStatus(message) {

  elements.searchStatus.textContent = message;

}


/* ==========================================
   SUGGESTIONS (SHIFT EMPLOYEES ONLY)
========================================== */

function hideSuggestions() {

  if (elements.searchSuggestions) {
    elements.searchSuggestions.hidden = true;
    elements.searchSuggestions.innerHTML = "";
  }

}


function renderSuggestions() {

  const query = normalizeArabic(elements.searchInput.value);

  if (!query) {
    hideSuggestions();
    return;
  }

  if (state.shiftEmployees.length === 0) {
    elements.searchSuggestions.innerHTML = `
      <div class="search-no-results">
        قائمة أصحاب الورديات فارغة بعد — اضغط بحث مرة واحدة لتحديثها.
      </div>
    `;
    elements.searchSuggestions.hidden = false;
    return;
  }

  const matches = state.shiftEmployees.filter(emp => {
    const name = normalizeArabic(emp.EmployeeName);
    const code = normalizeArabic(emp.EmployeeCode);
    return name.startsWith(query) || code.startsWith(query);
  }).slice(0, 20);

  if (matches.length === 0) {
    elements.searchSuggestions.innerHTML = `
      <div class="search-no-results">
        لا توجد أسماء مطابقة من الموظفين أصحاب الورديات.
      </div>
    `;
    elements.searchSuggestions.hidden = false;
    return;
  }

  elements.searchSuggestions.innerHTML = matches.map(emp => `
    <div
      class="search-suggestion-item"
      data-name="${escapeHTML(emp.EmployeeName)}"
      data-code="${escapeHTML(emp.EmployeeCode)}"
    >
      <strong>${escapeHTML(emp.EmployeeName || emp.EmployeeCode)}</strong>
      <small>كود: ${escapeHTML(emp.EmployeeCode || "—")}</small>
    </div>
  `).join("");

  elements.searchSuggestions.hidden = false;

}


/* ==========================================
   API REQUEST
========================================== */

async function apiRequest(action, payload = null) {

  const apiUrl = APP_CONFIG.SHIFTS_API_URL;

  if (
    !apiUrl ||
    apiUrl.includes("PUT_YOUR")
  ) {
    throw new Error(
      "يرجى وضع رابط Google Apps Script الخاص بالورديات داخل ملف JavaScript."
    );
  }


  let response;


  if (action === "searchShifts") {

    const url = new URL(apiUrl);

    url.searchParams.set("action", "searchShifts");
    url.searchParams.set("q", payload.query);

    response = await fetch(url.toString(), {
      method: "GET",
      redirect: "follow"
    });

  }


  else if (action === "updateShift") {

    const body = {
      action: "updateShift",
      ShiftID: payload.ShiftID,
      PlannedStartTime: payload.PlannedStartTime,
      PlannedHours: payload.PlannedHours,
      LateDeductionMode: payload.LateDeductionMode,
      EarlyDeductionMode: payload.EarlyDeductionMode
    };

    response = await fetch(apiUrl, {

      method: "POST",

      redirect: "follow",

      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },

      body: JSON.stringify(body)

    });

  }


  else if (action === "deleteShift") {

    response = await fetch(apiUrl, {

      method: "POST",

      redirect: "follow",

      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },

      body: JSON.stringify({
        action: "deleteShift",
        ShiftID: payload.ShiftID
      })

    });

  }


  else {

    throw new Error("Unsupported API action.");

  }


  if (!response.ok) {

    throw new Error(
      `HTTP Error: ${response.status}`
    );

  }


  const responseText = await response.text();

  let result;

  try {

    result = JSON.parse(responseText);

  } catch {

    throw new Error(
      "استجابة Google Apps Script غير صحيحة. تأكد من نشر Web App."
    );

  }


  if (!result || result.success !== true) {

    throw new Error(
      result?.message || "حدث خطأ أثناء تنفيذ الطلب."
    );

  }


  return result;

}


/* ==========================================
   SEARCH SHIFTS
========================================== */

async function searchShifts() {

  hideMessage();
  hideSuggestions();

  if (state.searching) return;


  const query = normalizeValue(
    elements.searchInput.value
  );


  if (!query) {

    showMessage(
      "اكتب اسم الموظف أو كود الموظف أو رقم الوردية.",
      "error"
    );

    return;

  }


  try {

    state.searching = true;

    elements.searchBtn.disabled = true;
    elements.searchBtn.textContent = "جاري البحث...";

    setSearchStatus("جاري البحث عن الورديات...");

    elements.resultsBody.innerHTML = `
      <tr>
        <td colspan="8" class="empty-state">
          جاري تحميل النتائج...
        </td>
      </tr>
    `;


    elements.editSection.hidden = true;
    state.selectedShift = null;


    const result = await apiRequest(
      "searchShifts",
      { query }
    );


    if (!Array.isArray(result.data)) {

      throw new Error(
        "بيانات الورديات المستلمة غير صحيحة."
      );

    }


    state.shifts = result.data;
    cacheShiftEmployees(state.shifts, true);

    renderSearchResults();

  }


  catch (error) {

    console.error("Search Shifts Error:", error);

    state.shifts = [];

    renderEmptyResults(
      "تعذر تحميل نتائج البحث."
    );

    setSearchStatus("فشل البحث.");

    showMessage(error.message, "error");

  }


  finally {

    state.searching = false;

    elements.searchBtn.disabled = false;
    elements.searchBtn.textContent = "بحث";

  }

}


/* ==========================================
   RENDER SEARCH RESULTS
========================================== */

function renderSearchResults() {

  const shifts = state.shifts;

  elements.resultsCount.textContent =
    `${shifts.length} وردية`;


  if (shifts.length === 0) {

    renderEmptyResults(
      "لم يتم العثور على ورديات مطابقة."
    );

    setSearchStatus(
      "لم يتم العثور على نتائج."
    );

    return;

  }


  elements.resultsBody.innerHTML = shifts.map(
    (shift, index) => `

      <tr>

        <td>
          ${escapeHTML(shift.ShiftID)}
        </td>

        <td>
          ${escapeHTML(shift.EmployeeCode)}
        </td>

        <td>
          ${escapeHTML(shift.EmployeeName)}
        </td>

        <td>
          ${escapeHTML(shift.PlannedStartDate)}
        </td>

        <td>
          ${escapeHTML(formatTime(shift.PlannedStartTime))}
        </td>

        <td>
          ${escapeHTML(shift.PlannedHours)}
        </td>

        <td>
          ${
            Number(shift.TransactionCount) > 0
              ? `<span class="transaction-info">بها ${escapeHTML(shift.TransactionCount)} معاملة: ${escapeHTML(
                  Array.isArray(shift.TransactionTypes)
                    ? shift.TransactionTypes.join("، ")
                    : normalizeValue(shift.TransactionTypes)
                )}</span>`
              : `<span class="no-transactions">لا توجد تعاملات مالية</span>`
          }
        </td>

        <td>
          <div class="shift-actions">

            <button
              type="button"
              class="select-btn"
              data-index="${index}"
            >
              تعديل
            </button>

            <button
              type="button"
              class="delete-btn"
              data-index="${index}"
              ${state.deleting ? "disabled" : ""}
            >
              حذف
            </button>

          </div>
        </td>

      </tr>

    `

  ).join("");


  setSearchStatus(
    `تم العثور على ${shifts.length} وردية.`
  );

}


/* ==========================================
   EMPTY RESULTS
========================================== */

function renderEmptyResults(message) {

  elements.resultsBody.innerHTML = `
    <tr>
      <td colspan="8" class="empty-state">
        ${escapeHTML(message)}
      </td>
    </tr>
  `;

  elements.resultsCount.textContent = "0 وردية";

}


/* ==========================================
   SELECT SHIFT
========================================== */

function selectShift(index) {

  const shift = state.shifts[index];

  if (!shift) return;


  state.selectedShift = shift;


  elements.shiftID.value =
    normalizeValue(shift.ShiftID);


  elements.selectedEmployeeName.textContent =
    normalizeValue(shift.EmployeeName) || "—";


  elements.selectedEmployeeCode.textContent =
    normalizeValue(shift.EmployeeCode) || "—";


  elements.selectedShiftID.textContent =
    normalizeValue(shift.ShiftID) || "—";


  elements.selectedShiftDate.textContent =
    normalizeValue(shift.PlannedStartDate) || "—";


  elements.plannedStartTime.value =
    formatTime(shift.PlannedStartTime);


  elements.plannedHours.value =
    normalizeValue(shift.PlannedHours);


  elements.lateDeductionMode.value =
    String(extractLateDeductionMode(shift));


  elements.earlyDeductionMode.value =
    String(extractEarlyDeductionMode(shift));


  elements.editSection.hidden = false;


  elements.editSection.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

}


/* ==========================================
   UPDATE SHIFT
========================================== */

async function updateShift(event) {

  event.preventDefault();

  hideMessage();


  if (state.saving) return;


  if (!state.selectedShift) {

    showMessage(
      "اختر الوردية التي تريد تعديلها أولًا.",
      "error"
    );

    return;

  }


  const shiftID = normalizeValue(
    elements.shiftID.value
  );


  const plannedStartTime = normalizeValue(
    elements.plannedStartTime.value
  );


  const plannedHours = Number(
    elements.plannedHours.value
  );


  const lateDeductionMode = Number(
    elements.lateDeductionMode.value
  );


  const earlyDeductionMode = Number(
    elements.earlyDeductionMode.value
  );


  if (!shiftID) {

    showMessage(
      "رقم الوردية غير موجود.",
      "error"
    );

    return;

  }


  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(plannedStartTime)) {

    showMessage(
      "وقت بداية الوردية غير صحيح.",
      "error"
    );

    return;

  }


  if (
    !Number.isFinite(plannedHours) ||
    plannedHours <= 0
  ) {

    showMessage(
      "عدد ساعات الوردية يجب أن يكون أكبر من صفر.",
      "error"
    );

    return;

  }


  if (![0, 1, 2].includes(lateDeductionMode)) {

    showMessage(
      "نظام خصم التأخير غير صحيح.",
      "error"
    );

    return;

  }


  if (![0, 1, 2].includes(earlyDeductionMode)) {

    showMessage(
      "نظام خصم الانصراف المبكر غير صحيح.",
      "error"
    );

    return;

  }


  try {

    state.saving = true;

    elements.saveBtn.disabled = true;
    elements.saveBtn.textContent = "جاري الحفظ...";


    const result = await apiRequest(
      "updateShift",
      {
        ShiftID: shiftID,
        PlannedStartTime: plannedStartTime,
        PlannedHours: plannedHours,
        LateDeductionMode: lateDeductionMode,
        EarlyDeductionMode: earlyDeductionMode
      }
    );


    showMessage(
      result.message || "تم تعديل الوردية بنجاح.",
      "success"
    );


    const updated = result.data || {};

    state.selectedShift.PlannedStartTime =
      updated.PlannedStartTime ?? plannedStartTime;

    state.selectedShift.PlannedHours =
      updated.PlannedHours ?? plannedHours;

    state.selectedShift.LateDeduction =
      updated.LateDeduction ?? state.selectedShift.LateDeduction;

    state.selectedShift.EarlyLeaveDeduction =
      updated.EarlyLeaveDeduction ?? state.selectedShift.EarlyLeaveDeduction;

    state.selectedShift.LateDeductionMode =
      updated.LateDeductionMode ?? lateDeductionMode;

    state.selectedShift.EarlyDeductionMode =
      updated.EarlyDeductionMode ?? earlyDeductionMode;


    renderSearchResults();

    selectShift(
      state.shifts.indexOf(state.selectedShift)
    );

  }


  catch (error) {

    console.error("Update Shift Error:", error);

    showMessage(
      error.message,
      "error"
    );

  }


  finally {

    state.saving = false;

    elements.saveBtn.disabled = false;
    elements.saveBtn.textContent = "حفظ التعديلات";

  }

}


/* ==========================================
   DELETE SHIFT WITH ITS TRANSACTIONS
========================================== */

async function deleteShift(index) {

  const shift = state.shifts[index];

  if (!shift || state.deleting) return;


  const shiftId = normalizeValue(shift.ShiftID);

  if (!shiftId) {

    showMessage(
      "رقم الوردية غير موجود.",
      "error"
    );

    return;

  }


  const confirmed = window.confirm(
    "سيتم حذف الوردية وجميع التعاملات المالية المرتبطة بها. لا يمكن التراجع عن هذا الإجراء. هل أنت متأكد؟"
  );

  if (!confirmed) return;


  try {

    state.deleting = true;

    const buttons = elements.resultsBody.querySelectorAll(".delete-btn");

    buttons.forEach(button => {

      button.disabled = true;

      if (button.dataset.index === String(index)) {
        button.textContent = "جاري الحذف...";
      }

    });


    const result = await apiRequest(
      "deleteShift",
      { ShiftID: shiftId }
    );


    const selectedShiftId = state.selectedShift
      ? normalizeValue(state.selectedShift.ShiftID)
      : "";


    state.shifts = state.shifts.filter(item =>
      normalizeValue(item.ShiftID) !== shiftId
    );


    if (selectedShiftId === shiftId) {
      cancelEdit();
    }


    renderSearchResults();


    showMessage(
      result.message || "تم حذف الوردية وجميع تعاملاتها المالية بنجاح.",
      "success"
    );

  }


  catch (error) {

    console.error("Delete Shift Error:", error);

    showMessage(
      error.message || "تعذر حذف الوردية.",
      "error"
    );

  }


  finally {

    state.deleting = false;

    renderSearchResults();

  }

}


/* ==========================================
   CANCEL EDIT
========================================== */

function cancelEdit() {

  state.selectedShift = null;

  elements.editForm.reset();

  elements.editSection.hidden = true;

}


/* ==========================================
   EVENTS
========================================== */

elements.searchInput.addEventListener(
  "input",
  renderSuggestions
);

elements.searchInput.addEventListener(
  "focus",
  renderSuggestions
);

elements.searchSuggestions.addEventListener(
  "click",
  event => {
    const item = event.target.closest(".search-suggestion-item");
    if (!item) return;

    const name = normalizeValue(item.dataset.name);
    const code = normalizeValue(item.dataset.code);

    elements.searchInput.value = name || code;
    hideSuggestions();
    searchShifts();
  }
);

document.addEventListener(
  "click",
  event => {
    if (
      !elements.searchInput.contains(event.target) &&
      !elements.searchSuggestions.contains(event.target)
    ) {
      hideSuggestions();
    }
  }
);

elements.searchBtn.addEventListener(
  "click",
  searchShifts
);


elements.searchInput.addEventListener(
  "keydown",
  event => {

    if (event.key === "Enter") {

      event.preventDefault();

      searchShifts();

    }

  }
);


elements.resultsBody.addEventListener(
  "click",
  event => {

    const deleteButton = event.target.closest(".delete-btn");

    if (deleteButton) {

      const index = Number(deleteButton.dataset.index);

      deleteShift(index);

      return;

    }


    const selectButton = event.target.closest(".select-btn");

    if (!selectButton) return;


    const index = Number(selectButton.dataset.index);

    selectShift(index);

  }
);


elements.editForm.addEventListener(
  "submit",
  updateShift
);


elements.cancelBtn.addEventListener(
  "click",
  cancelEdit
);


loadShiftEmployees();