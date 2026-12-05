
const CONFIG = {
    // رابط قراءة البصمات القديمة
    FINGERPRINTS_URL:
        "https://opensheet.elk.sh/1f5WLE81c_vIxOu2ZfYjUMSMAHfm-aGgy11oYvXgKiR0/fingerprints_up",

    // رابط قراءة بيانات الموظفين
    EMPLOYEES_URL:
        "https://opensheet.elk.sh/1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw/Employees",

    // ضع رابط Google Apps Script هنا
    GAS_URL: "https://script.google.com/macros/s/AKfycbwFTYY_zT1-EVbysZDonWS4TfxxAz4A0JQ6s3u-sWcagqq2goBMbLbwF2NNwBCm3QLI/exec",

    PREVIEW_LIMIT: 100
};

const elements = {
    file: document.getElementById("csvFile"),
    fileName: document.getElementById("fileName"),
    analyze: document.getElementById("analyzeBtn"),
    save: document.getElementById("saveBtn"),
    total: document.getElementById("totalCount"),
    newCount: document.getElementById("newCount"),
    duplicate: document.getElementById("duplicateCount"),
    invalid: document.getElementById("invalidCount"),
    table: document.getElementById("previewTable"),
    status: document.getElementById("analysisStatus"),
    message: document.getElementById("message")
};

let selectedFile = null;
let newRecords = [];
let analyzed = false;

// ======================================
// CSV PARSER
// ======================================

function parseCSV(text) {
    text = text.replace(/^\uFEFF/, "");

    const rows = [];
    let row = [];
    let value = "";
    let insideQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const next = text[i + 1];

        if (char === '"') {
            if (insideQuotes && next === '"') {
                value += '"';
                i++;
            } else {
                insideQuotes = !insideQuotes;
            }
        } else if (char === "," && !insideQuotes) {
            row.push(value.trim());
            value = "";
        } else if (
            (char === "\n" || char === "\r") &&
            !insideQuotes
        ) {
            if (char === "\r" && next === "\n") {
                i++;
            }

            row.push(value.trim());

            if (row.some(cell => cell !== "")) {
                rows.push(row);
            }

            row = [];
            value = "";
        } else {
            value += char;
        }
    }

    row.push(value.trim());

    if (row.some(cell => cell !== "")) {
        rows.push(row);
    }

    if (insideQuotes) {
        throw new Error("ملف CSV يحتوي على علامات اقتباس غير مكتملة");
    }

    if (rows.length < 2) {
        throw new Error("ملف CSV لا يحتوي على سجلات");
    }

    const headers = rows.shift().map(normalizeHeader);

    return rows.map(values => {
        const record = {};

        headers.forEach((header, index) => {
            record[header] = (values[index] || "").trim();
        });

        return record;
    });
}

function normalizeHeader(value) {
    return String(value || "")
        .replace(/^\uFEFF/, "")
        .trim()
        .replace(/\s+/g, "");
}

// ======================================
// DATA HELPERS
// ======================================

function getValue(record, possibleNames) {
    for (const name of possibleNames) {
        if (record[name] !== undefined && record[name] !== "") {
            return String(record[name]).trim();
        }
    }

    return "";
}

function normalizeCode(value) {
    return String(value || "").trim();
}

function normalizeKeyValue(value) {
    return String(value || "")
        .trim()
        .toLowerCase();
}

function createFingerprintKey(record) {
    return [
        record.EmployeeCode,
        record.Date,
        record.Time,
        record.MovementType,
        record.DeviceIP
    ].map(normalizeKeyValue).join("|");
}

function convertCSVRecord(record) {
    return {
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
    };
}

function isValidRecord(record) {
    return Boolean(
        record.EmployeeCode &&
        record.Date &&
        record.Time &&
        record.MovementType &&
        record.DeviceIP
    );
}

// ======================================
// READ GOOGLE SHEETS JSON
// ======================================

async function fetchJSON(url) {
    const response = await fetch(
        url + (url.includes("?") ? "&" : "?") + "_=" + Date.now()
    );

    if (!response.ok) {
        throw new Error("فشل الاتصال بمصدر البيانات");
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
        throw new Error("صيغة بيانات Google Sheets غير صحيحة");
    }

    return data;
}

// ======================================
// EMPLOYEE NAME LOOKUP
// ======================================

function createEmployeeMap(employees) {
    const map = new Map();

    employees.forEach(employee => {
        const code = normalizeCode(
            employee.EmployeeCode ??
            employee.EmployeeID ??
            employee["رقم الموظف"]
        );

        const name = String(
            employee.EmployeeName ??
            employee.Name ??
            employee["اسم الموظف"] ??
            ""
        ).trim();

        if (code && name) {
            map.set(code, name);
        }
    });

    return map;
}

// ======================================
// ANALYZE CSV
// ======================================

async function analyzeFile() {
    if (!selectedFile) {
        showMessage("اختر ملف CSV أولاً", "error");
        return;
    }

    setLoading(elements.analyze, true, "جاري التحليل...");

    elements.save.disabled = true;
    elements.message.textContent = "";
    analyzed = false;
    newRecords = [];

    try {
        const text = await selectedFile.text();

        const csvRecords = parseCSV(text);

        // قراءة البصمات والموظفين بالتوازي
        const [oldFingerprints, employees] = await Promise.all([
            fetchJSON(CONFIG.FINGERPRINTS_URL),
            fetchJSON(CONFIG.EMPLOYEES_URL)
        ]);

        const employeeMap = createEmployeeMap(employees);

        // تخزين مفاتيح البصمات القديمة
        const existingKeys = new Set();

        oldFingerprints.forEach(record => {
            existingKeys.add(createFingerprintKey({
                EmployeeCode: record.EmployeeCode,
                Date: record.Date,
                Time: record.Time,
                MovementType: record.MovementType,
                DeviceIP: record.DeviceIP
            }));
        });

        let duplicateCount = 0;
        let invalidCount = 0;

        const candidates = [];

        csvRecords.forEach(csvRecord => {
            const record = convertCSVRecord(csvRecord);

            if (!isValidRecord(record)) {
                invalidCount++;
                return;
            }

            // اعتماد اسم الموظف من ملف الموظفين
            const officialName = employeeMap.get(
                normalizeCode(record.EmployeeCode)
            );

            if (officialName) {
                record.EmployeeName = officialName;
            }

            const key = createFingerprintKey(record);

            if (existingKeys.has(key)) {
                duplicateCount++;
                return;
            }

            // منع التكرار داخل نفس ملف CSV أيضاً
            existingKeys.add(key);

            candidates.push(record);
        });

        newRecords = candidates;

        elements.total.textContent = csvRecords.length;
        elements.newCount.textContent = newRecords.length;
        elements.duplicate.textContent = duplicateCount;
        elements.invalid.textContent = invalidCount;

        renderPreview(newRecords);

        analyzed = true;
        elements.save.disabled = newRecords.length === 0;

        elements.status.textContent = "تم التحليل";
        elements.status.className = "status ready";

        showMessage(
            `اكتمل التحليل. تم العثور على ${newRecords.length} سجل جديد.`,
            "success"
        );

    } catch (error) {
        elements.status.textContent = "فشل التحليل";
        elements.status.className = "status error";

        showMessage(error.message, "error");

    } finally {
        setLoading(elements.analyze, false, "تحليل الملف");
    }
}

// ======================================
// PREVIEW
// ======================================

function renderPreview(records) {
    elements.table.innerHTML = "";

    if (!records.length) {
        elements.table.innerHTML = `
            <tr>
                <td colspan="6" class="empty">
                    لا توجد سجلات جديدة
                </td>
            </tr>
        `;
        return;
    }

    const preview = records.slice(0, CONFIG.PREVIEW_LIMIT);

    preview.forEach(record => {
        const tr = document.createElement("tr");

        [
            record.EmployeeCode,
            record.EmployeeName,
            record.Date,
            record.Time,
            record.MovementType,
            record.DeviceIP
        ].forEach(value => {
            const td = document.createElement("td");
            td.textContent = value;
            tr.appendChild(td);
        });

        elements.table.appendChild(tr);
    });

    if (records.length > CONFIG.PREVIEW_LIMIT) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");

        td.colSpan = 6;
        td.className = "empty";
        td.textContent =
            `يتم عرض أول ${CONFIG.PREVIEW_LIMIT} سجل من أصل ${records.length}`;

        tr.appendChild(td);
        elements.table.appendChild(tr);
    }
}

// ======================================
// SAVE NEW FINGERPRINTS
// ======================================

async function saveFingerprints() {
    if (!analyzed || newRecords.length === 0) {
        return;
    }

    if (
        !CONFIG.GAS_URL ||
        CONFIG.GAS_URL.includes("PUT_YOUR")
    ) {
        showMessage("ضع رابط Google Apps Script داخل CONFIG أولاً", "error");
        return;
    }

    const confirmed = confirm(
        `سيتم إضافة ${newRecords.length} بصمة جديدة. هل تريد المتابعة؟`
    );

    if (!confirmed) return;

    setLoading(elements.save, true, "جاري الحفظ...");
    elements.analyze.disabled = true;

    try {
        const response = await fetch(CONFIG.GAS_URL, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({
                action: "append",
                data: newRecords
            })
        });

        if (!response.ok) {
            throw new Error("فشل إرسال البيانات إلى Google Apps Script");
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error || "فشل حفظ البصمات");
        }

        const inserted = Number(result.inserted || 0);

        showMessage(
            `تمت إضافة ${inserted} بصمة بنجاح.`,
            "success"
        );

        elements.newCount.textContent = "0";
        elements.save.disabled = true;

        newRecords = [];
        analyzed = false;

        renderPreview([]);

        elements.status.textContent = "تم الحفظ";
        elements.status.className = "status ready";

    } catch (error) {
        showMessage(
            error.message +
            " إذا لم يظهر تأكيد الحفظ، افحص الشيت قبل إعادة المحاولة لتجنب التكرار.",
            "error"
        );

    } finally {
        setLoading(elements.save, false, "حفظ البصمات الجديدة");
        elements.analyze.disabled = !selectedFile;
    }
}

// ======================================
// UI HELPERS
// ======================================

function showMessage(message, type) {
    elements.message.textContent = message;
    elements.message.className = "message " + type;
}

function setLoading(button, loading, normalText) {
    button.disabled = loading;
    button.textContent = loading ? normalText : normalText;
}

// ======================================
// EVENTS
// ======================================

elements.file.addEventListener("change", event => {
    selectedFile = event.target.files[0] || null;

    elements.fileName.textContent = selectedFile
        ? selectedFile.name
        : "لم يتم اختيار ملف حتى الآن";

    elements.analyze.disabled = !selectedFile;
    elements.save.disabled = true;

    newRecords = [];
    analyzed = false;

    elements.total.textContent = "0";
    elements.newCount.textContent = "0";
    elements.duplicate.textContent = "0";
    elements.invalid.textContent = "0";

    elements.table.innerHTML = `
        <tr>
            <td colspan="6" class="empty">
                اضغط على تحليل الملف
            </td>
        </tr>
    `;

    elements.status.textContent = "في انتظار التحليل";
    elements.status.className = "status";
    elements.message.textContent = "";
});

elements.analyze.addEventListener("click", analyzeFile);
elements.save.addEventListener("click", saveFingerprints);
