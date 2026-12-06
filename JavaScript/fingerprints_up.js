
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
let employeesLoaded = false;

/* =========================
   Normalization
========================= */

function normalizeDigits(value) {
  return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const persian = "۰۱۲۳۴۵۶۷۸۹";

    if (arabic.includes(digit)) {
      return String(arabic.indexOf(digit));
    }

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
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }

  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);

  if (!m) return "";

  let a = Number(m[1]);
  let b = Number(m[2]);
  let y = m[3];
  let day, month;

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

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return "";
  }

  const d = new Date(Number(y), month - 1, day);

  if (
    d.getFullYear() !== Number(y) ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return "";
  }

  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeTime(value) {
  let v = cleanText(value).toLowerCase().replace(/\s+/g, "");

  if (!v) return "";

  const am = /am|ص/.test(v);
  const pm = /pm|م/.test(v);

  v = v.replace(/am|pm|ص|م/g, "");

  const m = v.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);

  if (!m) return "";

  let h = Number(m[1]);
  let min = Number(m[2]);
  let sec = Number(m[3] || 0);

  if (am || pm) {
    if (h < 1 || h > 12) return "";

    if (pm && h !== 12) h += 12;
    if (am && h === 12) h = 0;
  }

  if (h > 23 || min > 59 || sec > 59) return "";

  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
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

/* =========================
   CSV
========================= */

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

      if (row.some(x => x !== "")) {
        rows.push(row);
      }

      row = [];
      value = "";
    } else {
      value += c;
    }
  }

  row.push(value.trim());

  if (row.some(x => x !== "")) {
    rows.push(row);
  }

  if (quoted) {
    throw new Error("ملف CSV يحتوي على علامات اقتباس غير مكتملة");
  }

  if (rows.length < 2) {
    throw new Error("ملف CSV لا يحتوي على سجلات");
  }

  const headers = rows.shift().map(normalizeHeader);

  return rows.map(values => {
    const obj = {};

    headers.forEach((h, i) => {
      obj[h] = (values[i] || "").trim();
    });

    return obj;
  });
}

function getValue(record, names) {
  for (const n of names) {
    const k = normalizeHeader(n);

    if (record[k] !== undefined && record[k] !== "") {
      return String(record[k]).trim();
    }
  }

  return "";
}

function convertCSVRecord(record) {
  return canonicalRecord({
    EmployeeCode: getValue(record, ["رقم الموظف", "EmployeeCode", "EmployeeID"]),
    EmployeeName: getValue(record, ["اسم الموظف", "EmployeeName", "Name"]),
    Date: getValue(record, ["التاريخ", "Date"]),
    Time: getValue(record, ["توقيت البصمة", "Time", "PunchTime"]),
    MovementType: getValue(record, ["نوع الحركة", "MovementType", "Type"]),
    DeviceIP: getValue(record, ["IP الجهاز", "DeviceIP", "IP"])
  });
}

/* =========================
   Employees
========================= */

function createEmployeeMap(employees) {
  const map = new Map();

  employees.forEach(e => {
    const code = cleanText(
      e.EmployeeCode ??
      e.EmployeeID ??
      e["رقم الموظف"]
    );

    const name = cleanText(
      e.EmployeeName ??
      e.Name ??
      e["اسم الموظف"]
    );

    if (code && name) {
      map.set(code, name);
    }
  });

  return map;
}

async function fetchJSON(url) {
  const res = await fetch(url);
  const txt = await res.text();

  if (!res.ok) {
    throw new Error(`فشل قراءة البيانات (${res.status})`);
  }

  let data;

  try {
    data = JSON.parse(txt);
  } catch {
    throw new Error("مصدر البيانات لم يرجع JSON صالحًا");
  }

  if (!Array.isArray(data)) {
    throw new Error("صيغة بيانات Google Sheets غير صحيحة");
  }

  return data;
}

async function loadEmployees() {
  try {
    const employees = await fetchJSON(CONFIG.EMPLOYEES_URL);

    employeeMap = createEmployeeMap(employees);
    employeesLoaded = true;

    updateManualEmployeeName();

  } catch (error) {
    employeesLoaded = false;

    $("manualName").value = "";
    $("manualName").placeholder = "تعذر تحميل بيانات الموظفين";

    showMessage(
      "تعذر تحميل بيانات الموظفين. لا يمكن إضافة بصمة يدويًا قبل نجاح الاتصال بشيت الموظفين.",
      "error"
    );
  }
}

function updateManualEmployeeName() {
  const code = cleanText($("manualCode").value);
  const nameInput = $("manualName");

  if (!code) {
    nameInput.value = "";
    nameInput.placeholder = "سيظهر اسم الموظف تلقائيًا";
    return;
  }

  if (!employeesLoaded) {
    nameInput.value = "";
    nameInput.placeholder = "جاري تحميل بيانات الموظفين...";
    return;
  }

  const officialName = employeeMap.get(code);

  nameInput.value = officialName || "";

  nameInput.placeholder = officialName
    ? ""
    : "رقم الموظف غير موجود في شيت الموظفين";
}

/* =========================
   Google Sheets API
========================= */

async function fetchSavedFromAPI() {
  const res = await fetch(`${CONFIG.GAS_URL}?action=list`);
  const txt = await res.text();

  let data;

  try {
    data = JSON.parse(txt);
  } catch {
    throw new Error("تعذر قراءة السجلات من Apps Script");
  }

  if (!res.ok || !data.success) {
    throw new Error(data.error || "فشل قراءة سجلات الشيت");
  }

  return data;
}

/* =========================
   Records Classification
========================= */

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
    importedRecords.filter(r => r.status === status).length;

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

/* =========================
   UI Helpers
========================= */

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

  span.textContent = ({
    new: "جديدة",
    duplicate: "مكررة",
    invalid: "غير صالحة",
    saved: "محفوظة"
  })[status] || status;

  return span;
}

/* =========================
   Table Rendering
========================= */

function renderCurrentView() {
  elements.table.replaceChildren();

  const isSaved = activeFilter === "saved";

  let records = isSaved
    ? savedRecords
    : importedRecords;

  if (!isSaved && activeFilter !== "all") {
    records = records.filter(r =>
      activeFilter === "valid"
        ? (r.status === "new" || r.status === "duplicate")
        : r.status === activeFilter
    );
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

    const values = [
      record.EmployeeCode,
      record.EmployeeName,
      record.Date,
      record.Time,
      record.MovementType,
      record.DeviceIP
    ];

    fields.forEach((field, j) => {
      const td = document.createElement("td");

      // رقم الموظف واسمه للعرض فقط
      if (isSaved || j < 2) {
        td.textContent = values[j] ?? "";

        if (!isSaved && j < 2) {
          td.className = "readonly-cell";
        }

      } else {
        td.appendChild(
          makeCellInput(
            values[j],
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
    td.textContent = `يتم عرض أول ${CONFIG.PREVIEW_LIMIT} سجل من أصل ${records.length}`;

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

/* =========================
   Refresh Saved Records
========================= */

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

/* =========================
   Analyze CSV File
========================= */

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
    employeesLoaded = true;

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
      `اكتمل التحليل: ${importedRecords.length} سجل، ${importedRecords.filter(r => r.status === "new").length} جديد، ${importedRecords.filter(r => r.status === "duplicate").length} مكرر.`,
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

/* =========================
   Save Records
========================= */

async function saveFingerprints() {
  const records = importedRecords
    .filter(r => r.status === "new")
    .map(canonicalRecord);

  if (!analyzed || !records.length) return;

  if (!confirm(
    `سيتم إرسال ${records.length} بصمة جديدة للحفظ. سيعيد السيرفر فحص التكرار قبل الإضافة. هل تريد المتابعة؟`
  )) {
    return;
  }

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
      `تم الحفظ. تمت إضافة ${inserted} بصمة، وتم تجاهل ${skipped} سجل مكرر من جهة السيرفر.`,
      "success"
    );

    importedRecords = importedRecords.filter(
      r => r.status !== "new"
    );

    classifyRecords();
    setFilter("all");
    setStatus("تم الحفظ", "ready");

  } catch (error) {
    showMessage(
      error.message + " افحص الشيت قبل إعادة المحاولة إذا لم تتأكد من نتيجة الطلب.",
      "error"
    );

  } finally {
    elements.save.textContent = "حفظ السجلات الجديدة";
    elements.analyze.disabled = !selectedFile;

    updateStats();
    renderCurrentView();
  }
}

/* =========================
   Manual Punch
========================= */

function addManualRecord(event) {
  event.preventDefault();

  if (!employeesLoaded) {
    showMessage(
      "انتظر تحميل بيانات الموظفين أو حدّث الصفحة وحاول مرة أخرى.",
      "error"
    );
    return;
  }

  updateManualEmployeeName();

  const code = cleanText($("manualCode").value);
  const officialName = employeeMap.get(code);

  if (!officialName) {
    showMessage(
      "رقم الموظف غير موجود في شيت الموظفين. راجع الرقم قبل الإضافة.",
      "error"
    );
    return;
  }

  const record = canonicalRecord({
    EmployeeCode: code,
    EmployeeName: officialName,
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
  updateManualEmployeeName();

  showMessage(
    "تمت إضافة البصمة إلى قائمة المراجعة. اضغط حفظ السجلات الجديدة عند الانتهاء.",
    "success"
  );
}

/* =========================
   Events
========================= */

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
  const btn = event.target.closest("[data-filter]");

  if (btn) {
    setFilter(btn.dataset.filter);
  }
});

elements.manualForm.addEventListener("submit", addManualRecord);

$("manualCode").addEventListener("input", updateManualEmployeeName);

/* =========================
   Start
========================= */

loadEmployees();
refreshSavedRecords();
