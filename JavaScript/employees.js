
function getConfig() {
    return {
        API_URL: "/api/employees",
        TABLE: "Employees"
    };
}

function showMessage(message) {
    const element = document.getElementById("message");
    element.textContent = message;
    element.style.display = "block";

    setTimeout(() => element.style.display = "none", 3000);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

async function apiRequest(action, data = {}, id = "") {
    const payload = {
        action,
        sheet: getConfig().TABLE
    };

    if (["create", "upload"].includes(action)) payload.data = data;
    if (action === "read") payload.filters = data;
    if (action === "update") {
        payload.id = id;
        payload.data = data;
    }
    if (action === "delete") payload.id = id;

    const response = await fetch(getConfig().API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.error || "فشل الاتصال بالخادم");
    }

    return result.data;
}

function getDriveImageUrl(link) {
    const match = String(link || "").match(/(?:\/d\/|id=)([a-zA-Z0-9_-]+)/);
    return match
        ? "https://drive.google.com/uc?export=view&id=" + match[1]
        : link;
}

function openImage(url) {
    document.getElementById("modalImage").src = getDriveImageUrl(url);
    document.getElementById("imageModal").style.display = "flex";
}

function closeImage() {
    document.getElementById("imageModal").style.display = "none";
    document.getElementById("modalImage").src = "";
}

function previewFile(inputId, previewId) {
    const file = document.getElementById(inputId).files[0];
    const preview = document.getElementById(previewId);

    if (!file) return;

    preview.src = URL.createObjectURL(file);
    preview.style.display = "block";
}

function resetForm() {
    const form = document.getElementById("employeeForm");

    form.reset();
    delete form.dataset.originalCode;

    document.getElementById("formMode").textContent = "إضافة موظف جديد";
    document.getElementById("saveBtn").textContent = "حفظ الموظف";

    ["frontPreview", "backPreview"].forEach(id => {
        const image = document.getElementById(id);
        image.removeAttribute("src");
        image.style.display = "none";
    });
}

function fillForm(employee) {
    const form = document.getElementById("employeeForm");

    form.dataset.originalCode = employee.EmployeeCode;

    document.getElementById("employeeCode").value = employee.EmployeeCode;
    document.getElementById("employeeName").value = employee.EmployeeName;
    document.getElementById("hourlyRate").value = employee.HourlyRate;

    [
        ["frontPreview", employee.NationalIDFront],
        ["backPreview", employee.NationalIDBack]
    ].forEach(([id, url]) => {
        const image = document.getElementById(id);
        image.src = getDriveImageUrl(url);
        image.style.display = url ? "block" : "none";
    });

    document.getElementById("formMode").textContent = "تعديل بيانات الموظف";
    document.getElementById("saveBtn").textContent = "حفظ التعديلات";

    form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderEmployees(employees) {
    const table = document.getElementById("employeesTable");

    document.getElementById("employeeCount").textContent = employees.length + " موظف";

    if (!employees.length) {
        table.innerHTML = '<tr><td colspan="6" class="empty-message">لا توجد بيانات موظفين</td></tr>';
        return;
    }

    table.innerHTML = employees.map(employee => `
        <tr>
            <td>${escapeHTML(employee.EmployeeCode)}</td>
            <td>${escapeHTML(employee.EmployeeName)}</td>
            <td>${escapeHTML(employee.HourlyRate)}</td>
            <td>
                <button class="table-action" data-action="upload-front" data-code="${escapeHTML(employee.EmployeeCode)}">رفع الوجه</button>
                ${employee.NationalIDFront ? `<button class="table-action" data-action="view-front" data-code="${escapeHTML(employee.EmployeeCode)}">عرض الوجه</button>` : ""}
            </td>
            <td>
                <button class="table-action" data-action="upload-back" data-code="${escapeHTML(employee.EmployeeCode)}">رفع الظهر</button>
                ${employee.NationalIDBack ? `<button class="table-action" data-action="view-back" data-code="${escapeHTML(employee.EmployeeCode)}">عرض الظهر</button>` : ""}
            </td>
            <td>
                <button class="table-action edit-btn" data-action="edit" data-code="${escapeHTML(employee.EmployeeCode)}">تعديل</button>
                <button class="table-action delete-btn" data-action="delete" data-code="${escapeHTML(employee.EmployeeCode)}">حذف</button>
            </td>
        </tr>
    `).join("");
}

async function uploadImage(file, code, side) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        throw new Error("يجب اختيار ملف صورة");
    }

    if (file.size > 2 * 1024 * 1024) {
        throw new Error("حجم الصورة يجب ألا يتجاوز 2 MB");
    }

    const imageData = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
        reader.readAsDataURL(file);
    });

    await apiRequest("upload", {
        EmployeeCode: code,
        side,
        fileName: file.name,
        mimeType: file.type,
        imageData
    });
}

function selectEmployeeImage(code, side) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";

    input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;

        try {
            showMessage("جاري رفع الصورة...");
            await uploadImage(file, code, side);
            showMessage("تم رفع الصورة بنجاح");
            await loadEmployees();
        } catch (error) {
            showMessage(error.message);
        }
    };

    input.click();
}

async function loadEmployees() {
    const table = document.getElementById("employeesTable");
    table.innerHTML = '<tr><td colspan="6" class="empty-message">جاري تحميل البيانات...</td></tr>';

    try {
        window.employeeRecords = await apiRequest("read") || [];
        renderEmployees(window.employeeRecords);
    } catch (error) {
        table.innerHTML = `<tr><td colspan="6" class="empty-message">${escapeHTML(error.message)}</td></tr>`;
        showMessage(error.message);
    }
}

function searchEmployees() {
    const query = document.getElementById("searchInput").value.trim().toLowerCase();

    renderEmployees((window.employeeRecords || []).filter(employee =>
        String(employee.EmployeeCode).toLowerCase().includes(query) ||
        String(employee.EmployeeName).toLowerCase().includes(query)
    ));
}

async function saveEmployee(event) {
    event.preventDefault();

    const form = document.getElementById("employeeForm");
    const originalCode = form.dataset.originalCode;

    const employee = {
        EmployeeCode: document.getElementById("employeeCode").value.trim(),
        EmployeeName: document.getElementById("employeeName").value.trim(),
        HourlyRate: document.getElementById("hourlyRate").value
    };

    if (!employee.EmployeeCode || !employee.EmployeeName || employee.HourlyRate === "") {
        showMessage("يرجى إدخال البيانات الأساسية");
        return;
    }

    if (!Number.isFinite(Number(employee.HourlyRate)) || Number(employee.HourlyRate) < 0) {
        showMessage("سعر الساعة غير صحيح");
        return;
    }

    const button = document.getElementById("saveBtn");
    button.disabled = true;

    try {
        if (originalCode) {
            await apiRequest("update", employee, originalCode);
        } else {
            await apiRequest("create", employee);
            form.dataset.originalCode = employee.EmployeeCode;
        }

        await uploadImage(
            document.getElementById("nationalIDFront").files[0],
            employee.EmployeeCode,
            "NationalIDFront"
        );

        await uploadImage(
            document.getElementById("nationalIDBack").files[0],
            employee.EmployeeCode,
            "NationalIDBack"
        );

        showMessage(originalCode ? "تم تعديل بيانات الموظف بنجاح" : "تم إضافة الموظف بنجاح");
        resetForm();
        await loadEmployees();

    } catch (error) {
        showMessage(error.message);
    } finally {
        button.disabled = false;
    }
}

async function deleteEmployee(code) {
    if (!confirm("هل أنت متأكد من حذف هذا الموظف؟")) return;

    try {
        await apiRequest("delete", {}, code);

        if (document.getElementById("employeeForm").dataset.originalCode === code) {
            resetForm();
        }

        showMessage("تم حذف الموظف بنجاح");
        await loadEmployees();
    } catch (error) {
        showMessage(error.message);
    }
}

function handleEmployeeTableClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const code = button.dataset.code;
    const action = button.dataset.action;
    const employee = (window.employeeRecords || []).find(item =>
        String(item.EmployeeCode) === code
    );

    if (action === "edit" && employee) fillForm(employee);
    if (action === "delete") deleteEmployee(code);
    if (action === "upload-front") selectEmployeeImage(code, "NationalIDFront");
    if (action === "upload-back") selectEmployeeImage(code, "NationalIDBack");

    if (action === "view-front" && employee?.NationalIDFront) {
        openImage(employee.NationalIDFront);
    }

    if (action === "view-back" && employee?.NationalIDBack) {
        openImage(employee.NationalIDBack);
    }
}

function initEmployees() {
    document.getElementById("employeeForm").addEventListener("submit", saveEmployee);
    document.getElementById("newEmployeeBtn").addEventListener("click", resetForm);
    document.getElementById("cancelBtn").addEventListener("click", resetForm);
    document.getElementById("refreshBtn").addEventListener("click", loadEmployees);
    document.getElementById("searchInput").addEventListener("input", searchEmployees);
    document.getElementById("employeesTable").addEventListener("click", handleEmployeeTableClick);

    document.getElementById("nationalIDFront").addEventListener("change", () =>
        previewFile("nationalIDFront", "frontPreview")
    );

    document.getElementById("nationalIDBack").addEventListener("change", () =>
        previewFile("nationalIDBack", "backPreview")
    );

    document.getElementById("closeImage").addEventListener("click", closeImage);

    document.getElementById("imageModal").addEventListener("click", event => {
        if (event.target.id === "imageModal") closeImage();
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeImage();
    });

    loadEmployees();
}
