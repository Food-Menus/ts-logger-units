
function getConfig() {
    return {
        API_URL: "https://script.google.com/macros/s/AKfycbykgy5m641RiO2D3BnUXlHn8TCxF8je0mMRMB6pCLEnG5zb_ajkJGrFp9Lf-P2_3f8v/exec",
        TABLE: "Employees"
    };
}

function showMessage(message) {
    const element = document.getElementById("message");

    element.textContent = message;
    element.style.display = "block";

    setTimeout(function() {
        element.style.display = "none";
    }, 3000);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, function(char) {
        return {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char];
    });
}

async function apiRequest(action, data = {}, id = "") {
    const config = getConfig();

    const payload = {
        action: action,
        sheet: config.TABLE
    };

    if (action === "create") payload.data = data;
    if (action === "read") payload.filters = data;
    if (action === "update") {
        payload.id = id;
        payload.data = data;
    }
    if (action === "delete") payload.id = id;

    const response = await fetch(config.API_URL, {
        method: "POST",
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        throw new Error("فشل الاتصال بالخادم");
    }

    const result = await response.json();

    if (!result.success) {
        throw new Error(result.error || "حدث خطأ");
    }

    return result.data;
}

function getDriveImageUrl(link) {
    if (!link) return "";

    const match = link.match(/(?:\/d\/|id=)([a-zA-Z0-9_-]+)/);

    return match
        ? "https://drive.google.com/uc?export=view&id=" + match[1]
        : link;
}

function previewImage(inputId, previewId) {
    const link = document.getElementById(inputId).value.trim();
    const preview = document.getElementById(previewId);

    if (!link) {
        preview.removeAttribute("src");
        preview.style.display = "none";
        return;
    }

    preview.src = getDriveImageUrl(link);
    preview.style.display = "block";

    preview.onerror = function() {
        preview.style.display = "none";
    };
}

function resetForm() {
    const form = document.getElementById("employeeForm");

    form.reset();
    delete form.dataset.originalCode;

    document.getElementById("formMode").textContent = "إضافة موظف جديد";
    document.getElementById("saveBtn").textContent = "حفظ الموظف";

    previewImage("nationalIDFront", "frontPreview");
    previewImage("nationalIDBack", "backPreview");
}

function fillForm(employee) {
    const form = document.getElementById("employeeForm");

    form.dataset.originalCode = employee.EmployeeCode;

    document.getElementById("employeeCode").value = employee.EmployeeCode;
    document.getElementById("employeeName").value = employee.EmployeeName;
    document.getElementById("hourlyRate").value = employee.HourlyRate;
    document.getElementById("nationalIDFront").value = employee.NationalIDFront || "";
    document.getElementById("nationalIDBack").value = employee.NationalIDBack || "";

    document.getElementById("formMode").textContent = "تعديل بيانات الموظف";
    document.getElementById("saveBtn").textContent = "حفظ التعديلات";

    previewImage("nationalIDFront", "frontPreview");
    previewImage("nationalIDBack", "backPreview");

    form.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function renderEmployees(employees) {
    const table = document.getElementById("employeesTable");

    document.getElementById("employeeCount").textContent =
        employees.length + " موظف";

    if (!employees.length) {
        table.innerHTML = `
            <tr>
                <td colspan="6" class="empty-message">لا توجد بيانات موظفين</td>
            </tr>
        `;
        return;
    }

    table.innerHTML = employees.map(function(employee) {
        return `
            <tr>
                <td>${escapeHTML(employee.EmployeeCode)}</td>
                <td>${escapeHTML(employee.EmployeeName)}</td>
                <td>${escapeHTML(employee.HourlyRate)}</td>
                <td>${employee.NationalIDFront ? "متوفرة" : "غير متوفرة"}</td>
                <td>${employee.NationalIDBack ? "متوفرة" : "غير متوفرة"}</td>
                <td>
                    <button class="table-action edit-btn"
                        data-action="edit"
                        data-code="${escapeHTML(employee.EmployeeCode)}">
                        تعديل
                    </button>

                    <button class="table-action delete-btn"
                        data-action="delete"
                        data-code="${escapeHTML(employee.EmployeeCode)}">
                        حذف
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

async function loadEmployees() {
    const table = document.getElementById("employeesTable");

    table.innerHTML = `
        <tr>
            <td colspan="6" class="empty-message">جاري تحميل البيانات...</td>
        </tr>
    `;

    try {
        const employees = await apiRequest("read");

        window.employeeRecords = employees || [];

        renderEmployees(window.employeeRecords);

    } catch (error) {
        table.innerHTML = `
            <tr>
                <td colspan="6" class="empty-message">
                    ${escapeHTML(error.message)}
                </td>
            </tr>
        `;

        showMessage(error.message);
    }
}

function searchEmployees() {
    const query = document.getElementById("searchInput")
        .value.trim().toLowerCase();

    const filtered = (window.employeeRecords || []).filter(function(employee) {
        return (
            String(employee.EmployeeCode).toLowerCase().includes(query) ||
            String(employee.EmployeeName).toLowerCase().includes(query)
        );
    });

    renderEmployees(filtered);
}

async function saveEmployee(event) {
    event.preventDefault();

    const form = document.getElementById("employeeForm");
    const originalCode = form.dataset.originalCode;

    const employee = {
        EmployeeCode: document.getElementById("employeeCode").value.trim(),
        EmployeeName: document.getElementById("employeeName").value.trim(),
        HourlyRate: document.getElementById("hourlyRate").value,
        NationalIDFront: document.getElementById("nationalIDFront").value.trim(),
        NationalIDBack: document.getElementById("nationalIDBack").value.trim()
    };

    if (
        !employee.EmployeeCode ||
        !employee.EmployeeName ||
        employee.HourlyRate === ""
    ) {
        showMessage("يرجى إدخال البيانات الأساسية");
        return;
    }

    if (Number(employee.HourlyRate) < 0 || !Number.isFinite(Number(employee.HourlyRate))) {
        showMessage("سعر الساعة غير صحيح");
        return;
    }

    const button = document.getElementById("saveBtn");

    button.disabled = true;

    try {
        if (originalCode) {
            await apiRequest("update", employee, originalCode);
            showMessage("تم تعديل بيانات الموظف بنجاح");
        } else {
            await apiRequest("create", employee);
            showMessage("تم إضافة الموظف بنجاح");
        }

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

        showMessage("تم حذف الموظف بنجاح");

        if (document.getElementById("employeeForm").dataset.originalCode === code) {
            resetForm();
        }

        await loadEmployees();

    } catch (error) {
        showMessage(error.message);
    }
}

function handleEmployeeTableClick(event) {
    const button = event.target.closest("button[data-action]");

    if (!button) return;

    const code = button.dataset.code;

    if (button.dataset.action === "edit") {
        const employee = (window.employeeRecords || []).find(function(item) {
            return String(item.EmployeeCode) === code;
        });

        if (employee) fillForm(employee);
    }

    if (button.dataset.action === "delete") {
        deleteEmployee(code);
    }
}

function handleImageRemoval(event) {
    const button = event.target.closest(".remove-image");

    if (!button) return;

    const input = document.getElementById(button.dataset.image);

    input.value = "";

    previewImage(
        button.dataset.image,
        button.dataset.image === "nationalIDFront"
            ? "frontPreview"
            : "backPreview"
    );
}

function initEmployees() {
    document.getElementById("employeeForm")
        .addEventListener("submit", saveEmployee);

    document.getElementById("newEmployeeBtn")
        .addEventListener("click", resetForm);

    document.getElementById("cancelBtn")
        .addEventListener("click", resetForm);

    document.getElementById("refreshBtn")
        .addEventListener("click", loadEmployees);

    document.getElementById("searchInput")
        .addEventListener("input", searchEmployees);

    document.getElementById("employeesTable")
        .addEventListener("click", handleEmployeeTableClick);

    document.querySelectorAll(".remove-image").forEach(function(button) {
        button.addEventListener("click", handleImageRemoval);
    });

    document.getElementById("nationalIDFront")
        .addEventListener("input", function() {
            previewImage("nationalIDFront", "frontPreview");
        });

    document.getElementById("nationalIDBack")
        .addEventListener("input", function() {
            previewImage("nationalIDBack", "backPreview");
        });

    loadEmployees();
}
