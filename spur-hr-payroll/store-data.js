/* ============================================================================
 * store-data.js
 * Single Source of Truth: State, Storage Migration, Date Helpers, SARS PAYE,
 * SA ID Age Rebates, Staff Vault UI, Register Dropdowns & Event Bus
 * ============================================================================ */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'hospitality_payroll_suite_v1';
  const LEGACY_KEYS = [
    'hospitality_payroll_v2',
    'hospitality_payroll_v1',
    'spur_payroll_data',
    'sab_payroll_v1',
    'payroll_app_state'
  ];

  const STORES = {
    SAB: { code: 'SAB', name: 'Sabino Canyon Spur', shortName: 'Sabino Canyon Spur', location: 'Malmesbury' },
    TDK: { code: 'TDK', name: 'The Daily Coffee Café Knysna', shortName: 'The Daily Coffee Café', location: 'Knysna' },
    '1702': { code: '1702', name: '1702 Heritage Kitchen', shortName: '1702 Heritage Kitchen', location: 'Durbanville Hills' }
  };

  /* --------------------------------------------------------------------------
   * 1. Date & Calendar Helpers (SAST-Safe Local Noon Parsing)
   * -------------------------------------------------------------------------- */
  function todayISO() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function parseLocalDate(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return new Date();
    const clean = isoStr.slice(0, 10);
    const parts = clean.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }

  function formatLocalISO(dateObj) {
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function addDaysISO(isoStr, days) {
    const d = parseLocalDate(isoStr);
    d.setDate(d.getDate() + days);
    return formatLocalISO(d);
  }

  function getMondayOfWeek(dateInput) {
    const d = dateInput instanceof Date ? new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate(), 12, 0, 0) : parseLocalDate(dateInput || todayISO());
    const day = d.getDay(); // 0=Sun, 1=Mon ... 6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return formatLocalISO(d);
  }

  function getSundayOfWeek(weekStartISO) {
    return addDaysISO(getMondayOfWeek(weekStartISO), 6);
  }

  function getWeekDates(weekStartISO) {
    const mon = getMondayOfWeek(weekStartISO);
    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const days = [];
    for (let i = 0; i < 7; i++) {
      const iso = addDaysISO(mon, i);
      const d = parseLocalDate(iso);
      const shortLabel = `${String(d.getDate()).padStart(2, '0')} ${monthNames[d.getMonth()]}`;
      days.push({
        dateStr: iso,
        iso: iso,
        dayShort: dayNames[i],
        dayName: dayNames[i],
        shortDate: shortLabel,
        shortLabel: shortLabel,
        dayIndex: i,
        isSunday: i === 6
      });
    }
    return days;
  }

  function getLastFridayOfMonth(monthStr) {
    const cleanMonth = (monthStr || todayISO().slice(0, 7)).slice(0, 7);
    const [yyyy, mm] = cleanMonth.split('-').map(Number);
    const lastDay = new Date(yyyy, mm, 0, 12, 0, 0);
    while (lastDay.getDay() !== 5) {
      lastDay.setDate(lastDay.getDate() - 1);
    }
    const dateStr = formatLocalISO(lastDay);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const label = `Fri, ${String(lastDay.getDate()).padStart(2, '0')} ${monthNames[lastDay.getMonth()]} ${lastDay.getFullYear()}`;
    return { dateStr, label };
  }

  function getWeeksForMonth(monthStr) {
    const targetMonth = (monthStr || todayISO().slice(0, 7)).slice(0, 7);
    const [yyyy, mm] = targetMonth.split('-').map(Number);
    const firstOfMonth = new Date(yyyy, mm - 1, 1, 12, 0, 0);
    let cursorMon = getMondayOfWeek(formatLocalISO(firstOfMonth));
    const weeks = [];
    for (let i = 0; i < 6; i++) {
      const wkEnd = getSundayOfWeek(cursorMon);
      if (wkEnd.slice(0, 7) === targetMonth) {
        weeks.push(cursorMon);
      }
      cursorMon = addDaysISO(cursorMon, 7);
    }
    return weeks;
  }

  /* --------------------------------------------------------------------------
   * 2. SA ID Parsing, SARS 2026/27 PAYE & UIF Helpers
   * -------------------------------------------------------------------------- */
  function extractDobAndAgeFromSaId(idNumber, referenceDateStr) {
    const raw = String(idNumber || '').replace(/\s+/g, '');
    if (!/^\d{13}$/.test(raw)) {
      return { dob: null, age: null, valid: false };
    }
    const yy = parseInt(raw.slice(0, 2), 10);
    const mm = parseInt(raw.slice(2, 4), 10);
    const dd = parseInt(raw.slice(4, 6), 10);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
      return { dob: null, age: null, valid: false };
    }
    const refDate = parseLocalDate(referenceDateStr || todayISO());
    const refYearTwoDigit = refDate.getFullYear() % 100;
    const fullYear = yy <= refYearTwoDigit ? 2000 + yy : 1900 + yy;
    const dobDate = new Date(fullYear, mm - 1, dd, 12, 0, 0);
    if (dobDate.getMonth() !== mm - 1 || dobDate.getDate() !== dd) {
      return { dob: null, age: null, valid: false };
    }
    let age = refDate.getFullYear() - fullYear;
    const mDiff = refDate.getMonth() - (mm - 1);
    if (mDiff < 0 || (mDiff === 0 && refDate.getDate() < dd)) {
      age--;
    }
    return {
      dob: formatLocalISO(dobDate),
      age: Math.max(0, age),
      valid: true
    };
  }

  function calcMonthlyPaye2027(monthlyTaxableGross, age) {
    const gross = Math.max(0, Number(monthlyTaxableGross) || 0);
    if (gross <= 0) return 0;
    const annual = gross * 12;

    // SARS 2026/2027 Progressive Income Tax Brackets
    let grossTax = 0;
    if (annual <= 245100) {
      grossTax = annual * 0.18;
    } else if (annual <= 383100) {
      grossTax = 44118 + (annual - 245100) * 0.26;
    } else if (annual <= 530200) {
      grossTax = 79998 + (annual - 383100) * 0.31;
    } else if (annual <= 695800) {
      grossTax = 125599 + (annual - 530200) * 0.36;
    } else if (annual <= 887000) {
      grossTax = 185215 + (annual - 695800) * 0.39;
    } else if (annual <= 1878600) {
      grossTax = 259783 + (annual - 887000) * 0.41;
    } else {
      grossTax = 666339 + (annual - 1878600) * 0.45;
    }

    // Age Rebates (Primary R17,820 -> R8,250/mo threshold under 65)
    let rebate = 17820;
    if (typeof age === 'number' && !isNaN(age)) {
      if (age >= 65) rebate += 9765;
      if (age >= 75) rebate += 3249;
    }

    const netAnnual = Math.max(0, grossTax - rebate);
    return Math.round((netAnnual / 12) * 100) / 100;
  }

  function calcUif(remuneration, uifExempt) {
    if (uifExempt) {
      return { employee: 0, employer: 0, total: 0, cappedRemuneration: 0 };
    }
    const gross = Math.max(0, Number(remuneration) || 0);
    const capped = Math.min(gross, 17712);
    const emp = Math.round(capped * 0.01 * 100) / 100;
    const er = Math.round(capped * 0.01 * 100) / 100;
    return {
      employee: emp,
      employer: er,
      total: Math.round((emp + er) * 100) / 100,
      cappedRemuneration: capped
    };
  }

  function formatZar(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num).toFixed(2);
    const [intPart, decPart] = abs.split('.');
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}R ${withCommas}.${decPart}`;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function generateId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /* --------------------------------------------------------------------------
   * 3. Employee Normalization & Department Routing
   * -------------------------------------------------------------------------- */
  function normalizePayType(raw) {
    const v = String(raw || '').toUpperCase().trim();
    if (v === 'HOURLY' || v === 'WEEKLY_HOURLY') return 'WEEKLY_HOURLY';
    if (v === 'FIXED' || v === 'WEEKLY_FIXED') return 'WEEKLY_FIXED';
    if (v === 'SALARY' || v === 'MONTHLY' || v === 'MONTHLY_SALARIED') return 'MONTHLY_SALARIED';
    return 'WEEKLY_HOURLY';
  }

  function normalizeDept(rawDept, rawRole) {
    const d = String(rawDept || '').toUpperCase().trim();
    const r = String(rawRole || '').toLowerCase();
    if (d === 'CHILD_MINDER' || /child\s*minder/i.test(r)) return 'CHILD_MINDER';
    if (d === 'MGMT' || d === 'MANAGER' || d === 'MANAGER_SPLIT') return 'MANAGER_SPLIT';
    if (d === 'MANAGER_BOH') return 'MANAGER_BOH';
    if (d === 'MANAGER_FOH') return 'MANAGER_FOH';
    if (d === 'BOH') return 'BOH';
    return 'FOH';
  }

  function getPnlDeptGroup(emp) {
    const dept = normalizeDept(emp && emp.dept, emp && emp.role);
    if (dept === 'BOH' || dept === 'CHILD_MINDER' || dept === 'MANAGER_BOH') return 'BOH';
    if (dept === 'MANAGER_SPLIT') return 'SPLIT';
    return 'FOH';
  }

  function normalizeEmployee(emp) {
    const statusRaw = String(emp.status || 'ACTIVE').toUpperCase().trim();
    const status = (statusRaw === 'INACTIVE' || statusRaw === 'RESIGNED' || statusRaw === 'TERMINATED') ? 'RESIGNED' : 'ACTIVE';
    const dept = normalizeDept(emp.dept, emp.role);
    return {
      id: emp.id || generateId('emp'),
      pilotNumber: String(emp.pilotNumber != null ? emp.pilotNumber : (emp.pilotNo != null ? emp.pilotNo : '')).trim(),
      fullName: String(emp.fullName || emp.name || '').trim(),
      idNumber: String(emp.idNumber || emp.saId || '').trim(),
      taxNumber: String(emp.taxNumber || '').trim(),
      dept: dept,
      role: String(emp.role || emp.jobTitle || '').trim(),
      payType: normalizePayType(emp.payType),
      rate: Number(emp.rate || emp.hourlyRate || emp.salary || 0) || 0,
      dailyMealAllowance: Number(emp.dailyMealAllowance || emp.mealAllowance || 0) || 0,
      taxiEligible: Boolean(emp.taxiEligible),
      uifExempt: Boolean(emp.uifExempt),
      uifNonContribReason: String(emp.uifNonContribReason || '').trim(),
      permitExpiry: String(emp.permitExpiry || '').trim(),
      startDate: String(emp.startDate || '').trim(),
      endDate: String(emp.endDate || '').trim(),
      status: status,
      bankName: String(emp.bankName || '').trim(),
      bankAccount: String(emp.bankAccount || '').trim(),
      branchCode: String(emp.branchCode || '').trim()
    };
  }

  /* --------------------------------------------------------------------------
   * 4. State Creation, Migration & Persistence
   * -------------------------------------------------------------------------- */
  function createEmptyStore(storeCode) {
    return {
      storeCode: storeCode,
      employees: [],
      dailyLogs: {},
      weeklyAdjustments: {},
      monthlyAdjustments: {},
      breakages: [],
      uniforms: [],
      loans: [],
      leaveRecords: []
    };
  }

  function migrateStoreObject(rawStore, storeCode) {
    const clean = createEmptyStore(storeCode);
    if (!rawStore || typeof rawStore !== 'object') return clean;

    if (Array.isArray(rawStore.employees)) {
      clean.employees = rawStore.employees.map(normalizeEmployee);
    }

    // Migrate dailyLogs OR legacy dailyShifts + lockedDates
    if (rawStore.dailyLogs && typeof rawStore.dailyLogs === 'object') {
      clean.dailyLogs = rawStore.dailyLogs;
    } else if (rawStore.dailyShifts && typeof rawStore.dailyShifts === 'object') {
      const lockedSet = new Set(Array.isArray(rawStore.lockedDates) ? rawStore.lockedDates : Object.keys(rawStore.lockedDates || {}).filter(k => rawStore.lockedDates[k]));
      Object.keys(rawStore.dailyShifts).forEach(dateStr => {
        const val = rawStore.dailyShifts[dateStr];
        const entries = Array.isArray(val) ? val : (Array.isArray(val && val.entries) ? val.entries : []);
        clean.dailyLogs[dateStr] = {
          dateStr: dateStr,
          locked: lockedSet.has(dateStr) || Boolean(val && val.locked),
          lockedAt: (val && val.lockedAt) || null,
          entries: entries
        };
      });
    }

    clean.weeklyAdjustments = Object.assign({}, rawStore.weeklyOverrides || {}, rawStore.weeklyAdjustments || {});
    clean.monthlyAdjustments = Object.assign({}, rawStore.monthlyOverrides || {}, rawStore.monthlyAdjustments || {});
    clean.breakages = Array.isArray(rawStore.breakages) ? rawStore.breakages : [];
    clean.uniforms = Array.isArray(rawStore.uniforms) ? rawStore.uniforms : [];
    clean.loans = Array.isArray(rawStore.loans) ? rawStore.loans : [];
    clean.leaveRecords = Array.isArray(rawStore.leaveRecords) ? rawStore.leaveRecords : (Array.isArray(rawStore.leave) ? rawStore.leave : []);

    return clean;
  }

  function loadState() {
    let parsed = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        parsed = JSON.parse(raw);
      } else {
        for (const legacyKey of LEGACY_KEYS) {
          const legacyRaw = localStorage.getItem(legacyKey);
          if (legacyRaw) {
            parsed = JSON.parse(legacyRaw);
            break;
          }
        }
      }
    } catch (err) {
      console.error('Failed to parse saved payroll state:', err);
    }

    const today = todayISO();
    const defaultMon = getMondayOfWeek(today);

    const state = {
      activeStore: (parsed && parsed.activeStore && STORES[parsed.activeStore]) ? parsed.activeStore : 'SAB',
      activeWeekStart: getMondayOfWeek((parsed && parsed.activeWeekStart) || defaultMon),
      activeImportDate: (parsed && parsed.activeImportDate) || today,
      activePayrollMonth: (parsed && parsed.activePayrollMonth) || today.slice(0, 7),
      stores: {
        SAB: migrateStoreObject(parsed && parsed.stores && parsed.stores.SAB, 'SAB'),
        TDK: migrateStoreObject(parsed && parsed.stores && parsed.stores.TDK, 'TDK'),
        '1702': migrateStoreObject(parsed && parsed.stores && parsed.stores['1702'], '1702')
      }
    };

    return state;
  }

  let AppState = loadState();

  function saveState(silent) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(AppState));
    } catch (err) {
      console.error('localStorage save error:', err);
      showToast('Warning: Browser storage quota exceeded. Export a JSON backup immediately.', 'error');
    }
    if (!silent) {
      emitStateChanged();
    }
  }

  function getActiveStore() {
    if (!AppState.stores[AppState.activeStore]) {
      AppState.stores[AppState.activeStore] = createEmptyStore(AppState.activeStore);
    }
    return AppState.stores[AppState.activeStore];
  }

  /* --------------------------------------------------------------------------
   * 5. Custom Event Bus & Toast Notifications
   * -------------------------------------------------------------------------- */
  function emitStateChanged() {
    window.dispatchEvent(new CustomEvent('stateChanged', { detail: { state: AppState } }));
  }

  function emitDayLocked(dateStr, locked) {
    window.dispatchEvent(new CustomEvent('dayLocked', { detail: { dateStr, locked } }));
  }

  function emitImportDateSelected(dateStr) {
    AppState.activeImportDate = dateStr;
    saveState(true);
    window.dispatchEvent(new CustomEvent('importDateSelected', { detail: { dateStr } }));
  }

  let toastTimer = null;
  function showToast(message, type) {
    const el = document.getElementById('toastBanner');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden', 'bg-slate-800', 'bg-emerald-700', 'bg-rose-700', 'bg-amber-600');
    if (type === 'success') el.classList.add('bg-emerald-700');
    else if (type === 'error') el.classList.add('bg-rose-700');
    else if (type === 'warning') el.classList.add('bg-amber-600');
    else el.classList.add('bg-slate-800');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3600);
  }

  /* --------------------------------------------------------------------------
   * 6. Header Strip, Permit Alerts & Register Employee Dropdown Sync
   * -------------------------------------------------------------------------- */
  function renderWeekLockChips() {
    const container = document.getElementById('lockedDaysChips');
    if (!container) return;
    const store = getActiveStore();
    const weekDays = getWeekDates(AppState.activeWeekStart);
    container.innerHTML = weekDays.map(wd => {
      const log = store.dailyLogs[wd.dateStr];
      const isLocked = Boolean(log && log.locked);
      const count = (log && Array.isArray(log.entries)) ? log.entries.length : 0;
      const badgeClass = isLocked
        ? 'bg-emerald-600 text-white border-emerald-500'
        : count > 0
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
          : 'bg-slate-700/70 text-slate-300 border-slate-600';
      const icon = isLocked ? '🔒' : (count > 0 ? '📝' : '○');
      return `<button type="button" data-chip-date="${wd.dateStr}" class="px-2 py-0.5 rounded border text-xs font-medium transition hover:opacity-90 ${badgeClass}" title="Click to open ${wd.dateStr} in Import tab">${icon} ${wd.dayShort} ${wd.shortDate}</button>`;
    }).join('');

    container.querySelectorAll('[data-chip-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetDate = btn.getAttribute('data-chip-date');
        switchTab('tab-import');
        const dateInput = document.getElementById('importShiftDate');
        if (dateInput) dateInput.value = targetDate;
        emitImportDateSelected(targetDate);
      });
    });
  }

  function renderPermitComplianceBanner() {
    const banner = document.getElementById('permitWarningBanner');
    if (!banner) return;
    const store = getActiveStore();
    const today = parseLocalDate(todayISO());
    const warnings = [];

    store.employees.forEach(emp => {
      if (emp.status !== 'ACTIVE' || !emp.permitExpiry) return;
      const exp = parseLocalDate(emp.permitExpiry);
      const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) {
        warnings.push(`${emp.fullName} (EXPIRED ${emp.permitExpiry})`);
      } else if (diffDays <= 30) {
        warnings.push(`${emp.fullName} (expires in ${diffDays}d on ${emp.permitExpiry})`);
      }
    });

    if (warnings.length === 0) {
      banner.classList.add('hidden');
      banner.textContent = '';
    } else {
      banner.classList.remove('hidden');
      banner.innerHTML = `<div class="max-w-7xl mx-auto font-semibold">⚠️ Work Permit / Visa Compliance Alert: <span class="font-normal">${escapeHtml(warnings.join(' • '))}</span></div>`;
    }
  }

  function populateRegisterEmployeeDropdowns() {
    const store = getActiveStore();
    const activeEmps = [...store.employees]
      .filter(e => e.status === 'ACTIVE')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const optionsHtml = ['<option value="">-- Select Employee --</option>']
      .concat(activeEmps.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.fullName)} (${escapeHtml(e.dept)})</option>`))
      .join('');

    ['breakageEmpSelect', 'uniformEmpSelect', 'loanEmpSelect', 'leaveEmpSelect'].forEach(selectId => {
      const el = document.getElementById(selectId);
      if (el) {
        const prev = el.value;
        el.innerHTML = optionsHtml;
        if (prev && activeEmps.some(e => e.id === prev)) {
          el.value = prev;
        }
      }
    });
  }

  /* --------------------------------------------------------------------------
   * 7. Staff & Rates Vault Rendering & Modal Handlers
   * -------------------------------------------------------------------------- */
  function renderStaffTable() {
    const tbody = document.getElementById('employeeTableBody');
    if (!tbody) return;
    const store = getActiveStore();
    const query = (document.getElementById('staffSearchInput')?.value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('staffStatusFilter')?.value || 'ACTIVE';

    const filtered = store.employees
      .filter(emp => {
        if (statusFilter !== 'ALL' && emp.status !== statusFilter) return false;
        if (!query) return true;
        return (
          emp.fullName.toLowerCase().includes(query) ||
          emp.pilotNumber.toLowerCase().includes(query) ||
          emp.idNumber.toLowerCase().includes(query) ||
          emp.dept.toLowerCase().includes(query) ||
          emp.role.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        const pa = parseInt(a.pilotNumber, 10);
        const pb = parseInt(b.pilotNumber, 10);
        if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
        return a.fullName.localeCompare(b.fullName);
      });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">No employees match the current filter. Click <strong>+ Add Employee</strong> or <strong>Bulk Paste Staff</strong>.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(emp => {
      const idInfo = extractDobAndAgeFromSaId(emp.idNumber, todayISO());
      const ageBadge = idInfo.valid ? `<span class="ml-1 text-[11px] text-slate-500">(${idInfo.age}y)</span>` : '';
      const payLabel = emp.payType === 'MONTHLY_SALARIED'
        ? 'Monthly Salary'
        : emp.payType === 'WEEKLY_FIXED'
          ? 'Weekly Fixed'
          : 'Weekly Hourly';
      const rateSuffix = emp.payType === 'MONTHLY_SALARIED' ? '/mo' : (emp.payType === 'WEEKLY_FIXED' ? '/wk' : '/hr');
      const statusBadge = emp.status === 'ACTIVE'
        ? '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">ACTIVE</span>'
        : `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">RESIGNED${emp.endDate ? ' (' + escapeHtml(emp.endDate) + ')' : ''}</span>`;

      return `
        <tr class="hover:bg-slate-50">
          <td class="px-3 py-2 font-mono text-xs text-slate-600">${escapeHtml(emp.pilotNumber || '-')}</td>
          <td class="px-3 py-2 font-semibold text-slate-900">${escapeHtml(emp.fullName)}</td>
          <td class="px-3 py-2 font-mono text-xs text-slate-700">${escapeHtml(emp.idNumber)}${ageBadge}</td>
          <td class="px-3 py-2 text-xs">
            <span class="font-semibold text-slate-800">${escapeHtml(emp.dept)}</span>
            ${emp.role ? `<span class="text-slate-500"> &bull; ${escapeHtml(emp.role)}</span>` : ''}
          </td>
          <td class="px-3 py-2 text-xs text-slate-700">${payLabel}</td>
          <td class="px-3 py-2 text-right font-semibold text-slate-900">${formatZar(emp.rate)}<span class="text-xs font-normal text-slate-500">${rateSuffix}</span></td>
          <td class="px-3 py-2 text-center text-xs">
            ${emp.taxiEligible ? '<span class="px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded font-medium">Taxi</span>' : ''}
            ${emp.uifExempt ? '<span class="px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded font-medium">UIF Exempt</span>' : '<span class="text-slate-400">UIF</span>'}
          </td>
          <td class="px-3 py-2 text-center">${statusBadge}</td>
          <td class="px-3 py-2 text-center whitespace-nowrap space-x-1">
            <button type="button" data-edit-emp="${escapeHtml(emp.id)}" class="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded">Edit</button>
            <button type="button" data-del-emp="${escapeHtml(emp.id)}" class="px-2 py-1 text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 rounded">Del</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-edit-emp]').forEach(btn => {
      btn.addEventListener('click', () => openEmployeeModal(btn.getAttribute('data-edit-emp')));
    });
    tbody.querySelectorAll('[data-del-emp]').forEach(btn => {
      btn.addEventListener('click', () => deleteEmployee(btn.getAttribute('data-del-emp')));
    });
  }

  function openEmployeeModal(empId) {
    const modal = document.getElementById('employeeModal');
    const form = document.getElementById('employeeForm');
    if (!modal || !form) return;
    form.reset();

    const store = getActiveStore();
    const emp = empId ? store.employees.find(e => e.id === empId) : null;
    document.getElementById('empModalTitle').textContent = emp ? `Edit Employee: ${emp.fullName}` : 'Add New Employee';

    document.getElementById('empInternalId').value = emp ? emp.id : '';
    document.getElementById('empPilotNumber').value = emp ? emp.pilotNumber : '';
    document.getElementById('empFullName').value = emp ? emp.fullName : '';
    document.getElementById('empIdNumber').value = emp ? emp.idNumber : '';
    document.getElementById('empTaxNumber').value = emp ? emp.taxNumber : '';
    document.getElementById('empStatus').value = emp ? emp.status : 'ACTIVE';
    document.getElementById('empDept').value = emp ? emp.dept : 'FOH';
    document.getElementById('empRole').value = emp ? emp.role : '';
    document.getElementById('empPayType').value = emp ? emp.payType : 'WEEKLY_HOURLY';
    document.getElementById('empRate').value = emp ? emp.rate : '';
    document.getElementById('empMealAllowance').value = emp ? emp.dailyMealAllowance : 0;
    document.getElementById('empPermitExpiry').value = emp ? emp.permitExpiry : '';
    document.getElementById('empStartDate').value = emp ? emp.startDate : '';
    document.getElementById('empEndDate').value = emp ? emp.endDate : '';
    document.getElementById('empUifReason').value = emp ? emp.uifNonContribReason : '';
    document.getElementById('empBankName').value = emp ? emp.bankName : '';
    document.getElementById('empBankAccount').value = emp ? emp.bankAccount : '';
    document.getElementById('empBranchCode').value = emp ? emp.branchCode : '';
    document.getElementById('empTaxiEligible').checked = emp ? emp.taxiEligible : false;
    document.getElementById('empUifExempt').checked = emp ? emp.uifExempt : false;

    modal.classList.remove('hidden');
  }

  function closeEmployeeModal() {
    document.getElementById('employeeModal')?.classList.add('hidden');
  }

  function handleSaveEmployeeForm(e) {
    e.preventDefault();
    const store = getActiveStore();
    const existingId = document.getElementById('empInternalId').value.trim();

    const payload = normalizeEmployee({
      id: existingId || generateId('emp'),
      pilotNumber: document.getElementById('empPilotNumber').value,
      fullName: document.getElementById('empFullName').value,
      idNumber: document.getElementById('empIdNumber').value,
      taxNumber: document.getElementById('empTaxNumber').value,
      status: document.getElementById('empStatus').value,
      dept: document.getElementById('empDept').value,
      role: document.getElementById('empRole').value,
      payType: document.getElementById('empPayType').value,
      rate: parseFloat(document.getElementById('empRate').value) || 0,
      dailyMealAllowance: parseFloat(document.getElementById('empMealAllowance').value) || 0,
      permitExpiry: document.getElementById('empPermitExpiry').value,
      startDate: document.getElementById('empStartDate').value,
      endDate: document.getElementById('empEndDate').value,
      uifNonContribReason: document.getElementById('empUifReason').value,
      bankName: document.getElementById('empBankName').value,
      bankAccount: document.getElementById('empBankAccount').value,
      branchCode: document.getElementById('empBranchCode').value,
      taxiEligible: document.getElementById('empTaxiEligible').checked,
      uifExempt: document.getElementById('empUifExempt').checked
    });

    if (!payload.fullName) {
      showToast('Full legal name is required.', 'error');
      return;
    }

    const idx = store.employees.findIndex(item => item.id === payload.id);
    if (idx >= 0) {
      store.employees[idx] = payload;
      showToast(`Updated ${payload.fullName}.`, 'success');
    } else {
      store.employees.push(payload);
      showToast(`Added ${payload.fullName}.`, 'success');
    }

    saveState();
    closeEmployeeModal();
  }

  function deleteEmployee(empId) {
    const store = getActiveStore();
    const emp = store.employees.find(e => e.id === empId);
    if (!emp) return;
    if (!confirm(`Remove ${emp.fullName} from the staff vault? (Tip: Mark as RESIGNED with an End Date instead if they need to appear in uFiling exports.)`)) {
      return;
    }
    store.employees = store.employees.filter(e => e.id !== empId);
    saveState();
    showToast(`Deleted ${emp.fullName}.`, 'info');
  }

  function processBulkStaffPaste() {
    const raw = (document.getElementById('bulkStaffTextarea')?.value || '').trim();
    if (!raw) {
      showToast('Paste JSON array or CSV lines first.', 'warning');
      return;
    }
    const store = getActiveStore();
    let importedCount = 0;

    if (raw.startsWith('[')) {
      try {
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) throw new Error('Expected JSON array');
        arr.forEach(item => {
          const norm = normalizeEmployee(item);
          if (!norm.fullName) return;
          const existingIdx = store.employees.findIndex(e => (norm.idNumber && e.idNumber === norm.idNumber) || e.fullName.toLowerCase() === norm.fullName.toLowerCase());
          if (existingIdx >= 0) {
            norm.id = store.employees[existingIdx].id;
            store.employees[existingIdx] = norm;
          } else {
            store.employees.push(norm);
          }
          importedCount++;
        });
      } catch (err) {
        showToast('Invalid JSON array format: ' + err.message, 'error');
        return;
      }
    } else {
      const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      lines.forEach(line => {
        const parts = line.split(',').map(p => p.trim());
        if (parts.length < 2) return;
        const norm = normalizeEmployee({
          pilotNumber: parts[0],
          fullName: parts[1],
          idNumber: parts[2] || '',
          dept: parts[3] || 'FOH',
          role: parts[4] || '',
          payType: parts[5] || 'WEEKLY_HOURLY',
          rate: parseFloat(parts[6]) || 0,
          taxiEligible: String(parts[7] || '').toLowerCase() === 'true',
          status: parts[8] || 'ACTIVE'
        });
        if (!norm.fullName) return;
        const existingIdx = store.employees.findIndex(e => (norm.idNumber && e.idNumber === norm.idNumber) || e.fullName.toLowerCase() === norm.fullName.toLowerCase());
        if (existingIdx >= 0) {
          norm.id = store.employees[existingIdx].id;
          store.employees[existingIdx] = norm;
        } else {
          store.employees.push(norm);
        }
        importedCount++;
      });
    }

    saveState();
    document.getElementById('bulkStaffModal')?.classList.add('hidden');
    showToast(`Imported/updated ${importedCount} staff records.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 8. Tab Navigation, JSON Backup/Restore & Header Controls
   * -------------------------------------------------------------------------- */
  function switchTab(tabId) {
    document.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== tabId);
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
      const active = btn.getAttribute('data-tab') === tabId;
      btn.classList.toggle('bg-slate-900', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-slate-600', !active);
      btn.classList.toggle('hover:bg-slate-100', !active);
    });
  }

  function exportJsonBackup() {
    const blob = new Blob([JSON.stringify(AppState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hospitality-payroll-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('JSON backup downloaded.', 'success');
  }

  function handleRestoreJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (evt) {
      try {
        const parsed = JSON.parse(evt.target.result);
        if (!parsed || !parsed.stores) throw new Error('Invalid payroll backup structure');
        AppState = {
          activeStore: (parsed.activeStore && STORES[parsed.activeStore]) ? parsed.activeStore : 'SAB',
          activeWeekStart: getMondayOfWeek(parsed.activeWeekStart || todayISO()),
          activeImportDate: parsed.activeImportDate || todayISO(),
          activePayrollMonth: parsed.activePayrollMonth || todayISO().slice(0, 7),
          stores: {
            SAB: migrateStoreObject(parsed.stores.SAB, 'SAB'),
            TDK: migrateStoreObject(parsed.stores.TDK, 'TDK'),
            '1702': migrateStoreObject(parsed.stores['1702'], '1702')
          }
        };
        saveState();
        syncHeaderInputsFromState();
        showToast('Backup restored successfully.', 'success');
      } catch (err) {
        showToast('Restore failed: ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  }

  function syncHeaderInputsFromState() {
    const storeSel = document.getElementById('storeSelector');
    if (storeSel) storeSel.value = AppState.activeStore;

    const weekInput = document.getElementById('activeWeekStart');
    if (weekInput) weekInput.value = AppState.activeWeekStart;

    const importDateInput = document.getElementById('importShiftDate');
    if (importDateInput && !importDateInput.value) {
      importDateInput.value = AppState.activeImportDate || todayISO();
    }

    const monthInput = document.getElementById('payrollMonthInput');
    if (monthInput && !monthInput.value) {
      monthInput.value = AppState.activePayrollMonth || todayISO().slice(0, 7);
    }

    renderWeekLockChips();
    renderPermitComplianceBanner();
    populateRegisterEmployeeDropdowns();
    renderStaffTable();
  }

  function initStoreDataBindings() {
    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    // Store selector
    const storeSel = document.getElementById('storeSelector');
    if (storeSel) {
      storeSel.addEventListener('change', () => {
        AppState.activeStore = storeSel.value;
        saveState();
      });
    }

    // Active week controls
    const weekInput = document.getElementById('activeWeekStart');
    if (weekInput) {
      weekInput.addEventListener('change', () => {
        if (!weekInput.value) return;
        AppState.activeWeekStart = getMondayOfWeek(weekInput.value);
        weekInput.value = AppState.activeWeekStart;
        saveState();
      });
    }

    document.getElementById('btnPrevWeek')?.addEventListener('click', () => {
      AppState.activeWeekStart = addDaysISO(AppState.activeWeekStart, -7);
      saveState();
    });

    document.getElementById('btnNextWeek')?.addEventListener('click', () => {
      AppState.activeWeekStart = addDaysISO(AppState.activeWeekStart, 7);
      saveState();
    });

    document.getElementById('btnCurrentWeek')?.addEventListener('click', () => {
      AppState.activeWeekStart = getMondayOfWeek(todayISO());
      saveState();
    });

    // JSON Backup & Restore
    document.getElementById('btnBackupJson')?.addEventListener('click', exportJsonBackup);
    document.getElementById('btnRestoreJson')?.addEventListener('click', () => {
      document.getElementById('restoreJsonInput')?.click();
    });
    document.getElementById('restoreJsonInput')?.addEventListener('change', handleRestoreJsonFile);

    // Staff Vault search, filters & modal
    document.getElementById('staffSearchInput')?.addEventListener('input', renderStaffTable);
    document.getElementById('staffStatusFilter')?.addEventListener('change', renderStaffTable);
    document.getElementById('btnAddEmployee')?.addEventListener('click', () => openEmployeeModal(null));
    document.getElementById('btnCloseEmployeeModal')?.addEventListener('click', closeEmployeeModal);
    document.getElementById('btnCancelEmployeeModal')?.addEventListener('click', closeEmployeeModal);
    document.getElementById('employeeForm')?.addEventListener('submit', handleSaveEmployeeForm);

    document.getElementById('btnBulkImportStaff')?.addEventListener('click', () => {
      document.getElementById('bulkStaffModal')?.classList.remove('hidden');
    });
    document.getElementById('btnCloseBulkStaffModal')?.addEventListener('click', () => {
      document.getElementById('bulkStaffModal')?.classList.add('hidden');
    });
    document.getElementById('btnProcessBulkStaff')?.addEventListener('click', processBulkStaffPaste);

    // Listen for global state refreshes
    window.addEventListener('stateChanged', syncHeaderInputsFromState);
    window.addEventListener('dayLocked', renderWeekLockChips);

    syncHeaderInputsFromState();
  }

  /* --------------------------------------------------------------------------
   * 9. Public API Export (Window-Level & Namespace)
   * -------------------------------------------------------------------------- */
  const PayrollStore = {
    STORES,
    getState: () => AppState,
    getActiveStore,
    getActiveStoreMeta: () => STORES[AppState.activeStore] || STORES.SAB,
    saveState,
    todayISO,
    parseLocalDate,
    formatLocalISO,
    addDaysISO,
    getMondayOfWeek,
    getSundayOfWeek,
    getWeekDates,
    getLastFridayOfMonth,
    getWeeksForMonth,
    extractDobAndAgeFromSaId,
    calcMonthlyPaye2027,
    calcUif,
    formatZar,
    escapeHtml,
    generateId,
    normalizePayType,
    normalizeDept,
    getPnlDeptGroup,
    normalizeEmployee,
    emitStateChanged,
    emitDayLocked,
    emitImportDateSelected,
    showToast,
    switchTab
  };

  global.PayrollStore = PayrollStore;
  global.getActiveStore = getActiveStore;
  global.saveState = saveState;
  global.todayISO = todayISO;
  global.getMondayOfWeek = getMondayOfWeek;
  global.getSundayOfWeek = getSundayOfWeek;
  global.getWeekDates = getWeekDates;
  global.getLastFridayOfMonth = getLastFridayOfMonth;
  global.getWeeksForMonth = getWeeksForMonth;
  global.extractDobAndAgeFromSaId = extractDobAndAgeFromSaId;
  global.calcMonthlyPaye2027 = calcMonthlyPaye2027;
  global.calcUif = calcUif;
  global.formatZar = formatZar;
  global.escapeHtml = escapeHtml;
  global.generateId = generateId;
  global.getPnlDeptGroup = getPnlDeptGroup;
  global.showToast = showToast;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStoreDataBindings);
  } else {
    initStoreDataBindings();
  }
})(window);
