/* ==========================================
   TS LOGGER - EDIT SHIFTS
========================================== */


/* ==========================================
   CONFIGURATION
========================================== */

const APP_CONFIG = {

  SHIFTS_API_URL: "https://script.google.com/macros/s/AKfycbzEnBOD4FlLb8KR3aEHnO3nIcIqlrB2WNQgE1MFO-BK5nkqa9njT-4n61NVyH1yoSoD/exec"

};


/* ==========================================
   DOM ELEMENTS
========================================== */

const elements = {

  message: document.getElementById("message"),

  searchInput: document.getElementById("searchInput"),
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

  saveBtn: document.getElementById("saveBtn"),
  cancelBtn: document.getElementById("cancelBtn")

};


/* ==========================================
   STATE
========================================== */

const state = {

  shifts: [],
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

    response = await fetch(apiUrl, {

      method: "POST",

      redirect: "follow",

      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },

      body: JSON.stringify({
        action: "updateShift",
        ShiftID: payload.ShiftID,
        PlannedStartTime: payload.PlannedStartTime,
        PlannedHours: payload.PlannedHours
      })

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


  try {

    state.saving = true;

    elements.saveBtn.disabled = true;
    elements.saveBtn.textContent = "جاري الحفظ...";


    const result = await apiRequest(
      "updateShift",
      {
        ShiftID: shiftID,
        PlannedStartTime: plannedStartTime,
        PlannedHours: plannedHours
      }
    );


    showMessage(
      result.message || "تم تعديل الوردية بنجاح.",
      "success"
    );


    state.selectedShift.PlannedStartTime =
      plannedStartTime;

    state.selectedShift.PlannedHours =
      plannedHours;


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