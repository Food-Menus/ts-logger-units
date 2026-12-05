
const CONFIG = {
  FINGERPRINTS_URL: "https://opensheet.elk.sh/1f5WLE81c_vIxOu2ZfYjUMSMAHfm-aGgy11oYvXgKiR0/fingerprints_up",
  EMPLOYEES_URL: "https://opensheet.elk.sh/1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw/Employees",
  GAS_URL: "https://script.google.com/macros/s/AKfycbwFTYY_zT1-EVbysZDonWS4TfxxAz4A0JQ6s3u-sWcagqq2goBMbLbwF2NNwBCm3QLI/exec",
  PREVIEW_LIMIT: 300
};

const $ = id => document.getElementById(id);

const elements = {
  file: $("csvFile"),
  fileName: $("fileName"),
  analyze: $("analyzeBtn"),
  save: $("saveBtn"),
  total: $("totalCount"),
  newCount: $("newCount"),
  duplicate: $("duplicateCount"),
  valid: $("validCount"),
  invalid: $("invalidCount"),
  sheetCount: $("sheetCount"),
  table: $("previewTable"),
  status: $("analysisStatus"),
  message: $("message"),
  filterBar: $("filterBar"),
  viewInfo: $("viewInfo"),
  refresh: $("refreshSheetBtn"),
  manualForm: $("manualForm")
};

let selectedFile = null;
let importedRecords = [];
let savedRecords = [];
let employeeMap = new Map();
let activeFilter = "all";
let analyzed = false;

function normalizeDigits(value) {
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const persian = "۰۱۲۳۴۵۶۷۸۹";

  return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => {
    const arabicIndex = arabic.indexOf(digit);
    if (arabicIndex !== -1) return String(arabicIndex);

    return String(persian.indexOf(digit));
  });
}

function cleanText(value) {
  return normalizeDigits(value).trim().replace(/\s+/g, " ");
}

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}

function normalizeDate(value) {
  const v = cleanText(value);

  if (!v) return "";

  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);

  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);

    if (!isValidDate(year, month, day)) return "";

    return `${m[1]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);

  if (!m) return "";

  const a = Number(m[1]);
  const b = Number(m[2]);
  const year = Number(m[3]);

  let day;
  let month;

  if (a > 12) {
    day = a;
    month = b;
  } else if (b > 12) {
    month = a;
    day = b;
  } else {
    day = a;
    month = b;
  }

  if (!isValidDate(year, month, day)) return "";

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDate(year, month, day) {
  const date = new Date(year, month - 1, day);

  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function normalizeTime(value) {
  let v = cleanText(value).toLowerCase().replace(/\s+/g, "");

  if (!v) return "";

  const am = /am|ص/.test(v);
  const pm = /pm|م/.test(v);

  v = v.replace(/am|pm|ص|م/g, "");

  const m = v.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);

  if (!m) return "";

  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = Number(m[3] || 0);

  if (am || pm) {
    if (hour < 1 || hour > 12) return "";

    if (pm && hour !== 12) hour += 12;
    if (am && hour === 12) hour = 0;
  }

  if (hour > 23 || minute > 59 || second > 59) return "";

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
}

function normalizeKeyPart(value) {
  return cleanText(value).toLowerCase();
}

function canonicalRecord(record) {
  return {
    EmployeeCode: cleanText(record.EmployeeCode),
    EmployeeName: cleanText(record.EmployeeName),
    Date: normalizeDate(record.Date),
    Time: normalizeTime(record.Time),
    MovementType: cleanText(record.MovementType),
    DeviceIP: cleanText(record.DeviceIP)
  };
}

function createFingerprintKey(record) {
  const r = canonicalRecord(record);

  return [
    r.EmployeeCode,
    r.Date,
    r.Time,
    normalizeKeyPart(r.MovementType),
    normalizeKeyPart(r.DeviceIP)
  ].join("|");
}

function isValidRecord(record) {
  const r = canonicalRecord(record);

  return Boolean(
    r.EmployeeCode &&
    r.EmployeeName &&
    r.Date &&
    r.Time &&
    r.MovementType &&
    r.DeviceIP
  );
}

// ======================================
// CSV
// ======================================

function parseCSV(text) {
  text = String(text).replace(/^\uFEFF/, "");

  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '"') {
      if (quoted && next === '"') {
        value += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (c === "," && !quoted) {
      row.push(value.trim());
      value = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && next === "\n") i++;

      row.push(value.trim());

      if (row.some(x => x !== "")) rows.push(row);

      row = [];
      value = "";
    } else {
      value += c;
    }
  }

  row.push(value.trim());

  if (row.some(x => x !== "")) rows.push(row);

  if (quoted) {
    throw new Error("ملف CSV يحتوي على علامات اقتباس غير مكتملة");
  }

  if (rows.length < 2) {
    throw new Error("ملف CSV لا يحتوي على سجلات");
  }

  const headers = rows.shift().map(normalizeHeader);

  return rows.map(values => {
    const obj = {};

    headers.forEach((header, index) => {
      obj[header] = (values[index] || "").trim();
    });

    return obj;
  });
}

function getValue(record, names) {
  for (const name of names) {
    const key = normalizeHeader(name);

    if (record[key] !== undefined && record[key] !== "") {
      return String(record[key]).trim();
    }
  }

  return "";
}

function convertCSVRecord(record) {
  return canonicalRecord({
    EmployeeCode: getValue(record, [
      "رقم الموظف",
      "EmployeeCode",
      "EmployeeID"
    ]),

    EmployeeName: getValue(record, [
      "اسم الموظف",
      "EmployeeName",
      "Name"
    ]),

    Date: getValue(record, [
      "التاريخ",
      "Date"
    ]),

    Time: getValue(record, [
      "توقيت البصمة",
      "Time",
      "PunchTime"
    ]),

    MovementType: getValue(record, [
      "نوع الحركة",
      "MovementType",
      "Type"
    ]),

    DeviceIP: getValue(record, [
      "IP الجهاز",
      "DeviceIP",
      "IP"
    ])
  });
}

// ======================================
// EMPLOYEES
// ======================================

function createEmployeeMap(employees) {
  const map = new Map();

  employees.forEach(employee => {
    const code = cleanText(
      employee.EmployeeCode ??
      employee.EmployeeID ??
      employee["رقم الموظف"]
    );

    const name = cleanText(
      employee.EmployeeName ??
      employee.Name ??
      employee["اسم الموظف"]
    );

    if (code && name) {
      map.set(code, name);
    }
  });

  return map;
}

// ======================================
// API
// ======================================

async function fetchJSON(url) {
  const response = await fetch(url);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`فشل قراءة البيانات (${response.status})`);
  }

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("مصدر البيانات لم يرجع JSON صالحًا");
  }

  if (!Array.isArray(data)) {
    throw new Error("صيغة بيانات Google Sheets غير صحيحة");
  }

  return data;
}

async function fetchSavedFromAPI() {
  const response = await fetch(`${CONFIG.GAS_URL}?action=list`);
  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("تعذر قراءة السجلات من Apps Script");
  }

  if (!response.ok || !data.success) {
    throw new Error(data.error || "فشل قراءة سجلات الشيت");
  }

  return data;
}

// ======================================
// CLASSIFICATION
// ======================================

function classifyRecords() {
  const existing = new Set(savedRecords.map(createFingerprintKey));
  const seen = new Set();

  importedRecords.forEach(record => {
    record.status = "";
    record.reason = "";

    if (!isValidRecord(record)) {
      record.status = "invalid";
      record.reason = "بيانات ناقصة أو تاريخ/وقت غير صحيح";
      return;
    }

    const key = createFingerprintKey(record);

    if (existing.has(key) || seen.has(key)) {
      record.status = "duplicate";

      record.reason = existing.has(key)
        ? "موجودة بالفعل في الشيت"
        : "مكررة داخل الملف";
    } else {
      record.status = "new";
      seen.add(key);
    }
  });

  updateStats();
}

function updateStats() {
  const count = status =>
    importedRecords.filter(record => record.status === status).length;

  elements.total.textContent = importedRecords.length;
  elements.newCount.textContent = count("new");
  elements.duplicate.textContent = count("duplicate");
  elements.valid.textContent = count("new") + count("duplicate");
  elements.invalid.textContent = count("invalid");
  elements.sheetCount.textContent = savedRecords.length;

  $("filterAllCount").textContent = importedRecords.length;
  $("filterNewCount").textContent = count("new");
  $("filterDuplicateCount").textContent = count("duplicate");
  $("filterValidCount").textContent = count("new") + count("duplicate");
  $("filterInvalidCount").textContent = count("invalid");
  $("filterSavedCount").textContent = savedRecords.length;

  elements.save.disabled = !analyzed || count("new") === 0;
}

// ======================================
// UI
// ======================================

function showMessage(message, type = "info") {
  elements.message.textContent = message;
  elements.message.className = `message ${type}`;
}

function setStatus(message, type = "") {
  elements.status.textContent = message;
  elements.status.className = `status ${type}`.trim();
}

function makeCellInput(value, field, record, index) {
  const input = document.createElement("input");

  input.className = "edit-input";
  input.value = value ?? "";
  input.dataset.field = field;
  input.dataset.index = index;
  input.setAttribute("aria-label", field);

  input.addEventListener("change", () => {
    record[field] = input.value.trim();

    if (field === "Date") {
      record.Date = normalizeDate(record.Date);
    }

    if (field === "Time") {
      record.Time = normalizeTime(record.Time);
    }

    classifyRecords();
    renderCurrentView();
  });

  return input;
}

function badge(status) {
  const span = document.createElement("span");

  span.className = `row-status ${status}`;

  span.textContent = {
    new: "جديدة",
    duplicate: "مكررة",
    invalid: "غير صالحة",
    saved: "محفوظة"
  }[status] || status;

  return span;
}

function renderCurrentView() {
  elements.table.replaceChildren();

  const isSaved = activeFilter === "saved";

  let records = isSaved ? savedRecords : importedRecords;

  if (!isSaved && activeFilter !== "all") {
    records = records.filter(record => {
      if (activeFilter === "valid") {
        return record.status === "new" ||
          record.status === "duplicate";
      }

      return record.status === activeFilter;
    });
  }

  const shown = records.slice(0, CONFIG.PREVIEW_LIMIT);

  if (!shown.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");

    td.colSpan = 7;
    td.className = "empty";
    td.textContent = isSaved
      ? "لا توجد سجلات محفوظة للعرض"
      : "لا توجد سجلات في هذا التصنيف";

    tr.appendChild(td);
    elements.table.appendChild(tr);
  }

  shown.forEach(record => {
    const tr = document.createElement("tr");

    const fields = [
      "EmployeeCode",
      "EmployeeName",
      "Date",
      "Time",
      "MovementType",
      "DeviceIP"
    ];

    fields.forEach(field => {
      const td = document.createElement("td");

      if (isSaved) {
        td.textContent = record[field] ?? "";
      } else {
        td.appendChild(
          makeCellInput(
            record[field],
            field,
            record,
            importedRecords.indexOf(record)
          )
        );
      }

      tr.appendChild(td);
    });

    const state = document.createElement("td");

    if (isSaved) {
      state.appendChild(badge("saved"));
    } else {
      state.appendChild(badge(record.status));

      if (record.reason) {
        const small = document.createElement("div");
        small.className = "reason";
        small.textContent = record.reason;
        state.appendChild(small);
      }
    }

    tr.appendChild(state);
    elements.table.appendChild(tr);
  });

  if (records.length > CONFIG.PREVIEW_LIMIT) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");

    td.colSpan = 7;
    td.className = "empty";
    td.textContent =
      `يتم عرض أول ${CONFIG.PREVIEW_LIMIT} سجل من أصل ${records.length}`;

    tr.appendChild(td);
    elements.table.appendChild(tr);
  }

  elements.viewInfo.textContent =
    `المعروض ${shown.length} من ${records.length} سجل`;
}

function setFilter(filter) {
  activeFilter = filter;

  elements.filterBar
    .querySelectorAll("button")
    .forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.filter === filter
      );
    });

  renderCurrentView();
}

// ======================================
// REFRESH SHEET
// ======================================

async function refreshSavedRecords() {
  elements.refresh.disabled = true;
  elements.refresh.textContent = "جاري التحديث...";

  try {
    const result = await fetchSavedFromAPI();

    savedRecords = (result.data || []).map(canonicalRecord);

    elements.sheetCount.textContent =
      result.totalCount ?? savedRecords.length;

    classifyRecords();
    renderCurrentView();

  } catch (error) {
    showMessage(error.message, "error");

  } finally {
    elements.refresh.disabled = false;
    elements.refresh.textContent = "تحديث بيانات الشيت";
  }
}

// ======================================
// ANALYZE FILE
// ======================================

async function analyzeFile() {
  if (!selectedFile) return;

  elements.analyze.disabled = true;
  elements.analyze.textContent = "جاري التحليل...";
  elements.save.disabled = true;

  showMessage("");

  try {
    const [csvText, employees] = await Promise.all([
      selectedFile.text(),
      fetchJSON(CONFIG.EMPLOYEES_URL)
    ]);

    const csvRecords = parseCSV(csvText);

    employeeMap = createEmployeeMap(employees);

    const sheetData = await fetchSavedFromAPI();

    savedRecords = (sheetData.data || []).map(canonicalRecord);

    importedRecords = csvRecords
      .map(convertCSVRecord)
      .map(record => {
        const official = employeeMap.get(record.EmployeeCode);

        if (official) {
          record.EmployeeName = official;
        }

        return record;
      });

    analyzed = true;

    classifyRecords();
    setFilter("all");
    setStatus("تم التحليل", "ready");

    showMessage(
      `اكتمل التحليل: ${importedRecords.length} سجل، ` +
      `${importedRecords.filter(r => r.status === "new").length} جديد، ` +
      `${importedRecords.filter(r => r.status === "duplicate").length} مكرر.`,
      "success"
    );

  } catch (error) {
    analyzed = false;

    setStatus("فشل التحليل", "error");
    showMessage(error.message, "error");

  } finally {
    elements.analyze.disabled = !selectedFile;
    elements.analyze.textContent = "تحليل الملف";

    updateStats();
    renderCurrentView();
  }
}

// ======================================
// SAVE
// ======================================

async function saveFingerprints() {
  const records = importedRecords
    .filter(record => record.status === "new")
    .map(canonicalRecord);

  if (!analyzed || !records.length) return;

  const confirmed = confirm(
    `سيتم إرسال ${records.length} بصمة جديدة للحفظ. ` +
    "سيعيد السيرفر فحص التكرار قبل الإضافة. هل تريد المتابعة؟"
  );

  if (!confirmed) return;

  elements.save.disabled = true;
  elements.save.textContent = "جاري الحفظ...";
  elements.analyze.disabled = true;

  try {
    const response = await fetch(CONFIG.GAS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action: "append",
        data: records
      })
    });

    const text = await response.text();

    let result;

    try {
      result = JSON.parse(text);
    } catch {
      throw new Error("استجابة Apps Script غير صالحة");
    }

    if (!response.ok || !result.success) {
      throw new Error(result.error || "فشل حفظ البصمات");
    }

    await refreshSavedRecords();

    const inserted = Number(result.inserted || 0);
    const skipped = Number(result.duplicatesSkipped || 0);

    showMessage(
      `تم الحفظ. تمت إضافة ${inserted} بصمة، ` +
      `وتم تجاهل ${skipped} سجل مكرر من جهة السيرفر.`,
      "success"
    );

    importedRecords = importedRecords.filter(
      record => record.status !== "new"
    );

    classifyRecords();
    setFilter("all");
    setStatus("تم الحفظ", "ready");

  } catch (error) {
    showMessage(
      error.message +
      " افحص الشيت قبل إعادة المحاولة إذا لم تتأكد من نتيجة الطلب.",
      "error"
    );

  } finally {
    elements.save.textContent = "حفظ السجلات الجديدة";
    elements.analyze.disabled = !selectedFile;

    updateStats();
    renderCurrentView();
  }
}

// ======================================
// MANUAL RECORD
// ======================================

function addManualRecord(event) {
  event.preventDefault();

  const record = canonicalRecord({
    EmployeeCode: $("manualCode").value,
    EmployeeName: $("manualName").value,
    Date: $("manualDate").value,
    Time: $("manualTime").value,
    MovementType: $("manualMovement").value,
    DeviceIP: $("manualIP").value
  });

  if (!isValidRecord(record)) {
    showMessage(
      "راجع البيانات: كل الحقول مطلوبة والتاريخ والوقت يجب أن يكونا صحيحين.",
      "error"
    );

    return;
  }

  importedRecords.push(record);

  analyzed = true;

  classifyRecords();
  setFilter("all");
  setStatus("توجد تعديلات غير محفوظة", "ready");

  elements.manualForm.reset();

  showMessage(
    "تمت إضافة البصمة إلى قائمة المراجعة. اضغط حفظ السجلات الجديدة عند الانتهاء.",
    "success"
  );
}

// ======================================
// EVENTS
// ======================================

elements.file.addEventListener("change", event => {
  selectedFile = event.target.files[0] || null;

  elements.fileName.textContent = selectedFile
    ? selectedFile.name
    : "لم يتم اختيار ملف حتى الآن";

  importedRecords = [];
  analyzed = false;

  elements.total.textContent = "0";
  elements.newCount.textContent = "0";
  elements.duplicate.textContent = "0";
  elements.valid.textContent = "0";
  elements.invalid.textContent = "0";

  elements.analyze.disabled = !selectedFile;
  elements.save.disabled = true;

  setStatus("في انتظار التحليل");
  setFilter("all");
  renderCurrentView();

  showMessage("");
});

elements.analyze.addEventListener("click", analyzeFile);
elements.save.addEventListener("click", saveFingerprints);
elements.refresh.addEventListener("click", refreshSavedRecords);

elements.filterBar.addEventListener("click", event => {
  const button = event.target.closest("[data-filter]");

  if (button) {
    setFilter(button.dataset.filter);
  }
});

elements.manualForm.addEventListener("submit", addManualRecord);

refreshSavedRecords();
