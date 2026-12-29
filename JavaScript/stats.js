/* ==========================================
   TS LOGGER - ANALYTICS & STATS
========================================== */

const STATS_CONFIG = {
  SHIFTS_SHEET_ID: "1dhpJ4DcGS6gmE4UG5PlxMKtnsNOEca4ut7ssE7zN0Wg",
  EMPLOYEES_SHEET_ID: "1L4wDun9sBgLMdZkA5lqDt2Cgi8B4-lvJTqepq_0nsrw"
};

const $ = id => document.getElementById(id);

const state = {
  allShifts: [],
  allEmployees: [],
  filteredShifts: []
};

document.addEventListener("DOMContentLoaded", () => {
  $("refreshBtn").addEventListener("click", loadAllData);
  $("printBtn").addEventListener("click", () => window.print());
  $("dateFrom").addEventListener("change", applyFiltersAndRender);
  $("dateTo").addEventListener("change", applyFiltersAndRender);
  $("employeeFilter").addEventListener("change", applyFiltersAndRender);
  $("resetFiltersBtn").addEventListener("click", resetFilters);

  loadAllData();
});

/* ==========================================
   FETCH GOOGLE SHEETS (GVIZ JSON)
========================================== */

function gvizUrl(sheetId) {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json`;
}

async function fetchSheetRows(sheetId) {
  const response = await fetch(gvizUrl(sheetId));
  if (!response.ok) {
    throw new Error("تعذر الاتصال بـ Google Sheets.");
  }

  const raw = await response.text();
  const match = raw.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
  if (!match) {
    throw new Error("تنسيق استجابة Google Sheets غير صالح. تأكد أن الشيت متاح للعرض (Anyone with link).");
  }

  const json = JSON.parse(match[1]);
  const cols = (json.table?.cols || []).map(c => (c.label || "").trim());
  const rows = json.table?.rows || [];

  return rows.map(row => {
    const obj = {};
    (row.c || []).forEach((cell, i) => {
      const key = cols[i] || `col_${i}`;
      obj[key] = cell ? (cell.f ?? cell.v ?? "") : "";
    });
    return obj;
  });
}

async function loadAllData() {
  hideMessage();
  $("dataStatus").textContent = "جاري تحميل البيانات من Google Sheets...";
  $("refreshBtn").disabled = true;

  try {
    const [shifts, employees] = await Promise.all([
      fetchSheetRows(STATS_CONFIG.SHIFTS_SHEET_ID),
      fetchSheetRows(STATS_CONFIG.EMPLOYEES_SHEET_ID)
    ]);

    state.allShifts = shifts.filter(s => String(s.ShiftID || "").trim() !== "");
    state.allEmployees = employees.filter(e => String(e.EmployeeCode || "").trim() !== "");

    populateEmployeeFilter();
    applyFiltersAndRender();

    $("dataStatus").textContent = `تم تحميل ${state.allShifts.length} وردية و ${state.allEmployees.length} موظف`;
  } catch (err) {
    showMessage(err.message || "حدث خطأ أثناء تحميل البيانات.", "error");
    $("dataStatus").textContent = "فشل تحميل البيانات";
  } finally {
    $("refreshBtn").disabled = false;
  }
}

/* ==========================================
   DATE & TIME HELPERS
========================================== */

function normalizeDateStr(val) {
  if (!val) return "";
  const str = String(val).trim();

  // YYYY-MM-DD
  let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;

  // DD/MM/YYYY or MM/DD/YYYY
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  return "";
}

function parseTimeToMinutes(val) {
  if (!val) return null;
  const str = String(val).trim();

  // Extract HH:MM[:SS] even from "Sat Dec 30 1899 08:30:00 GMT+0205..."
  const m = str.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;

  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;

  return hh * 60 + mm;
}

function formatTimeShort(val) {
  const mins = parseTimeToMinutes(val);
  if (mins === null) return "غير محدد";
  const hh = Math.floor(mins / 60) % 24;
  const mm = mins % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function getWeekBounds(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(d.getTime())) return null;

  // الأسبوع يبدأ السبت (نظام العمل الشائع في مصر)
  const day = d.getDay(); // 0=Sun, 6=Sat
  const diffToSat = (day + 1) % 7;

  const start = new Date(d);
  start.setDate(d.getDate() - diffToSat);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  return {
    key: fmt(start),
    label: `${fmt(start)} إلى ${fmt(end)}`
  };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function money(v) {
  return `${num(v).toFixed(2)} ج.م`;
}

function hours(mins) {
  return `${(num(mins) / 60).toFixed(2)} س`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}

/* ==========================================
   FILTERS
========================================== */

function populateEmployeeFilter() {
  const select = $("employeeFilter");
  const current = select.value;

  const map = new Map();
  state.allEmployees.forEach(e => {
    const code = String(e.EmployeeCode).trim();
    if (code) map.set(code, String(e.EmployeeName || code).trim());
  });
  state.allShifts.forEach(s => {
    const code = String(s.EmployeeCode).trim();
    if (code && !map.has(code)) map.set(code, String(s.EmployeeName || code).trim());
  });

  select.innerHTML =
    '<option value="">كل الموظفين</option>' +
    Array.from(map.entries())
      .map(([code, name]) => `<option value="${escapeHtml(code)}">${escapeHtml(name)} (${escapeHtml(code)})</option>`)
      .join("");

  select.value = current;
}

function resetFilters() {
  $("dateFrom").value = "";
  $("dateTo").value = "";
  $("employeeFilter").value = "";
  applyFiltersAndRender();
}

function applyFiltersAndRender() {
  const from = $("dateFrom").value;
  const to = $("dateTo").value;
  const empCode = $("employeeFilter").value;

  state.filteredShifts = state.allShifts.filter(s => {
    const d = normalizeDateStr(s.PlannedStartDate || s.AttendanceDate);
    if (from && d && d < from) return false;
    if (to && d && d > to) return false;
    if (empCode && String(s.EmployeeCode).trim() !== empCode) return false;
    return true;
  });

  renderDashboard();
}

/* ==========================================
   COMPUTE & RENDER
========================================== */

function renderDashboard() {
  const shifts = state.filteredShifts;

  // Overall totals
  let totalActualMin = 0;
  let totalPlannedHours = 0;
  let totalLateMin = 0;
  let totalDeductions = 0;
  let totalBonus = 0;
  let totalNet = 0;

  const empStatsMap = new Map();
  const weeklyMap = new Map();
  const shiftTimeMap = new Map();

  // Seed employee map with all employees if no employee filter is active
  const empFilter = $("employeeFilter").value;
  state.allEmployees.forEach(e => {
    const code = String(e.EmployeeCode).trim();
    if (empFilter && code !== empFilter) return;
    empStatsMap.set(code, {
      code,
      name: String(e.EmployeeName || code).trim(),
      rate: num(e.HourlyRate),
      shifts: 0,
      actualMin: 0,
      plannedHours: 0,
      lateMin: 0,
      lateCount: 0,
      earlyInMin: 0,
      earlyInCount: 0,
      earlyOutMin: 0,
      earlyOutCount: 0,
      lateOutMin: 0,
      lateOutCount: 0,
      bonus: 0,
      advance: 0,
      discount: 0,
      net: 0
    });
  });

  shifts.forEach(s => {
    const code = String(s.EmployeeCode || "").trim() || String(s.EmployeeName || "unknown").trim();
    const name = String(s.EmployeeName || code).trim();
    const actualMin = num(s.ActualWorkMinutes);
    const plannedHrs = num(s.PlannedHours);
    const lateMin = num(s.LateMinutes);
    const earlyOutMin = num(s.EarlyLeaveMinutes);
    const lateDed = num(s.LateDeduction);
    const earlyDed = num(s.EarlyLeaveDeduction);
    const bonus = num(s.BonusTotal);
    const advance = num(s.AdvanceTotal);
    const discount = num(s.DiscountTotal);
    const net = num(s.FinalNet);

    // Early arrival & Late departure (overtime)
    const attMin = parseTimeToMinutes(s.AttendanceTime);
    const planStartMin = parseTimeToMinutes(s.PlannedStartTime);
    const depMin = parseTimeToMinutes(s.DepartureTime);
    const planEndMin = parseTimeToMinutes(s.PlannedEndTime);

    let earlyInMin = 0;
    if (attMin !== null && planStartMin !== null && attMin < planStartMin) {
      earlyInMin = planStartMin - attMin;
    }

    let lateOutMin = 0;
    if (depMin !== null && planEndMin !== null) {
      let diff = depMin - planEndMin;
      if (diff < -720) diff += 1440; // عبور منتصف الليل
      if (diff > 0 && diff < 720) lateOutMin = diff;
    }

    totalActualMin += actualMin;
    totalPlannedHours += plannedHrs;
    totalLateMin += lateMin;
    totalDeductions += (lateDed + earlyDed);
    totalBonus += bonus;
    totalNet += net;

    // Employee aggregation
    if (!empStatsMap.has(code)) {
      empStatsMap.set(code, {
        code,
        name,
        rate: num(s.HourlyRate),
        shifts: 0,
        actualMin: 0,
        plannedHours: 0,
        lateMin: 0,
        lateCount: 0,
        earlyInMin: 0,
        earlyInCount: 0,
        earlyOutMin: 0,
        earlyOutCount: 0,
        lateOutMin: 0,
        lateOutCount: 0,
        bonus: 0,
        advance: 0,
        discount: 0,
        net: 0
      });
    }

    const emp = empStatsMap.get(code);
    emp.shifts += 1;
    emp.actualMin += actualMin;
    emp.plannedHours += plannedHrs;
    emp.lateMin += lateMin;
    if (lateMin > 0) emp.lateCount += 1;
    emp.earlyInMin += earlyInMin;
    if (earlyInMin > 0) emp.earlyInCount += 1;
    emp.earlyOutMin += earlyOutMin;
    if (earlyOutMin > 0) emp.earlyOutCount += 1;
    emp.lateOutMin += lateOutMin;
    if (lateOutMin > 0) emp.lateOutCount += 1;
    emp.bonus += bonus;
    emp.advance += advance;
    emp.discount += discount;
    emp.net += net;

    // Weekly aggregation
    const dStr = normalizeDateStr(s.PlannedStartDate || s.AttendanceDate);
    if (dStr) {
      const wb = getWeekBounds(dStr);
      if (wb) {
        if (!weeklyMap.has(wb.key)) {
          weeklyMap.set(wb.key, {
            key: wb.key,
            label: wb.label,
            shifts: 0,
            actualMin: 0,
            plannedHours: 0,
            lateMin: 0,
            earlyOutMin: 0,
            net: 0
          });
        }
        const wk = weeklyMap.get(wb.key);
        wk.shifts += 1;
        wk.actualMin += actualMin;
        wk.plannedHours += plannedHrs;
        wk.lateMin += lateMin;
        wk.earlyOutMin += earlyOutMin;
        wk.net += net;
      }
    }

    // Shift start time aggregation
    const startLabel = formatTimeShort(s.PlannedStartTime);
    if (!shiftTimeMap.has(startLabel)) {
      shiftTimeMap.set(startLabel, {
        time: startLabel,
        count: 0,
        actualMin: 0,
        lateMin: 0
      });
    }
    const st = shiftTimeMap.get(startLabel);
    st.count += 1;
    st.actualMin += actualMin;
    st.lateMin += lateMin;
  });

  // KPIs
  $("kpiEmployees").textContent = state.allEmployees.length;
  $("kpiShifts").textContent = shifts.length;
  $("kpiActualHours").textContent = hours(totalActualMin);
  $("kpiPlannedHours").textContent = `${totalPlannedHours.toFixed(2)} س`;
  $("kpiLateMinutes").textContent = `${totalLateMin} د`;
  $("kpiDeductions").textContent = money(totalDeductions);
  $("kpiBonus").textContent = money(totalBonus);
  $("kpiNet").textContent = money(totalNet);

  // Leaders
  const empList = Array.from(empStatsMap.values()).filter(e => e.shifts > 0);
  const pickTop = (arr, fn) => arr.length ? arr.reduce((a, b) => (fn(b) > fn(a) ? b : a)) : null;

  const topWorker = pickTop(empList, e => e.actualMin);
  $("topWorkerName").textContent = topWorker ? topWorker.name : "—";
  $("topWorkerMeta").textContent = topWorker ? `${hours(topWorker.actualMin)} (${topWorker.shifts} وردية)` : "لا توجد بيانات";

  const topLate = pickTop(empList.filter(e => e.lateMin > 0), e => e.lateMin);
  $("topLateName").textContent = topLate ? topLate.name : "لا يوجد تأخير";
  $("topLateMeta").textContent = topLate ? `${topLate.lateMin} دقيقة (${topLate.lateCount} مرة)` : "—";

  const topEarlyIn = pickTop(empList.filter(e => e.earlyInMin > 0), e => e.earlyInMin);
  $("topEarlyInName").textContent = topEarlyIn ? topEarlyIn.name : "—";
  $("topEarlyInMeta").textContent = topEarlyIn ? `${topEarlyIn.earlyInMin} دقيقة قبل الموعد (${topEarlyIn.earlyInCount} مرة)` : "لا توجد بيانات";

  const topEarlyOut = pickTop(empList.filter(e => e.earlyOutMin > 0), e => e.earlyOutMin);
  $("topEarlyOutName").textContent = topEarlyOut ? topEarlyOut.name : "لا يوجد";
  $("topEarlyOutMeta").textContent = topEarlyOut ? `${topEarlyOut.earlyOutMin} دقيقة (${topEarlyOut.earlyOutCount} مرة)` : "—";

  const topLateOut = pickTop(empList.filter(e => e.lateOutMin > 0), e => e.lateOutMin);
  $("topLateOutName").textContent = topLateOut ? topLateOut.name : "—";
  $("topLateOutMeta").textContent = topLateOut ? `${topLateOut.lateOutMin} دقيقة بعد الموعد (${topLateOut.lateOutCount} مرة)` : "لا توجد بيانات";

  const shiftGroups = Array.from(shiftTimeMap.values()).sort((a, b) => b.count - a.count);
  const topShift = shiftGroups[0] || null;
  $("topShiftTime").textContent = topShift ? `شيفت ${topShift.time}` : "—";
  $("topShiftMeta").textContent = topShift ? `${topShift.count} حضور (${shifts.length ? ((topShift.count / shifts.length) * 100).toFixed(1) : 0}%)` : "لا توجد بيانات";

  // Weekly table
  const weeks = Array.from(weeklyMap.values()).sort((a, b) => b.key.localeCompare(a.key));
  $("weeklyCount").textContent = `${weeks.length} أسبوع`;
  $("weeklyBody").innerHTML = weeks.length
    ? weeks.map(w => `
        <tr>
          <td>${escapeHtml(w.label)}</td>
          <td>${w.shifts}</td>
          <td>${hours(w.actualMin)}</td>
          <td>${w.plannedHours.toFixed(2)} س</td>
          <td>${w.lateMin} د</td>
          <td>${w.earlyOutMin} د</td>
          <td><strong>${money(w.net)}</strong></td>
        </tr>
      `).join("")
    : '<tr><td colspan="7" class="empty-state">لا توجد بيانات في النطاق المحدد.</td></tr>';

  // Shift groups table
  $("shiftGroupsCount").textContent = `${shiftGroups.length} شيفت`;
  $("shiftGroupsBody").innerHTML = shiftGroups.length
    ? shiftGroups.map(g => {
        const pct = shifts.length ? ((g.count / shifts.length) * 100) : 0;
        const avgLate = g.count ? (g.lateMin / g.count) : 0;
        return `
          <tr>
            <td><strong>${escapeHtml(g.time)}</strong></td>
            <td>${g.count}</td>
            <td>
              <span class="bar-wrap"><span class="bar-fill" style="width:${pct.toFixed(1)}%"></span></span>
              ${pct.toFixed(1)}%
            </td>
            <td>${hours(g.actualMin)}</td>
            <td>${avgLate.toFixed(1)} د</td>
          </tr>
        `;
      }).join("")
    : '<tr><td colspan="5" class="empty-state">لا توجد بيانات في النطاق المحدد.</td></tr>';

  // Per employee table
  const allEmpsSorted = Array.from(empStatsMap.values()).sort((a, b) => b.actualMin - a.actualMin);
  $("employeesCount").textContent = `${allEmpsSorted.length} موظف`;
  $("employeesBody").innerHTML = allEmpsSorted.length
    ? allEmpsSorted.map(e => `
        <tr>
          <td>${escapeHtml(e.code)}</td>
          <td><strong>${escapeHtml(e.name)}</strong></td>
          <td>${money(e.rate)}</td>
          <td>${e.shifts}</td>
          <td>${hours(e.actualMin)}</td>
          <td>${e.lateMin} د</td>
          <td>${e.earlyInMin} د</td>
          <td>${e.earlyOutMin} د</td>
          <td>${e.lateOutMin} د</td>
          <td>${money(e.bonus)}</td>
          <td>${money(e.advance)}</td>
          <td>${money(e.discount)}</td>
          <td><strong>${money(e.net)}</strong></td>
        </tr>
      `).join("")
    : '<tr><td colspan="13" class="empty-state">لا توجد بيانات للعرض.</td></tr>';
}

/* ==========================================
   MESSAGES
========================================== */

function showMessage(text, type = "error") {
  const box = $("message");
  box.textContent = text;
  box.className = `message ${type}`;
}

function hideMessage() {
  const box = $("message");
  box.textContent = "";
  box.className = "message hidden";
}