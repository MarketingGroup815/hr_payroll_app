/* ============================================================================
 * store-data.js
 * Single Source of Truth: State, Storage Migration, Date Helpers, SARS 2026/27
 * PAYE, SA ID Age Rebates, Staff Vault UI, Store Switcher & Event Bus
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

  const DEFAULT_STORES = {
    SAB: { code: 'SAB', name: 'Sabino Canyon Spur', shortName: 'Sabino Canyon Spur', location: 'Malmesbury' },
    TDK: { code: 'TDK', name: 'The Daily Coffee Café Knysna', shortName: 'The Daily Coffee Café', location: 'Knysna' },
    '1702': { code: '1702', name: '1702 Heritage Kitchen', shortName: '1702 Heritage Kitchen', location: 'Durbanville Hills' }
  };

  let editingEmployeeId = null;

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
    const d = dateInput instanceof Date
      ? new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate(), 12, 0, 0)
      : parseLocalDate(dateInput || todayISO());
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

  function getMonthDateBounds(monthStr) {
    const cleanMonth = (monthStr || todayISO().slice(0, 7)).slice(0, 7);
    const [yyyy, mm] = cleanMonth.split('-').map(Number);
    const lastDayObj = new Date(yyyy, mm, 0, 12, 0, 0);
    return {
      monthStr: cleanMonth,
      monthStartISO: `${cleanMonth}-01`,
      monthEndISO: formatLocalISO(lastDayObj),
      daysInMonth: lastDayObj.getDate()
    };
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

  function getOverlappingWeeksForMonth(monthStr) {
    const { monthStartISO, monthEndISO } = getMonthDateBounds(monthStr);
    let cursorMon = getMondayOfWeek(monthStartISO);
    const weeks = [];
    while (cursorMon <= monthEndISO) {
      const wkEnd = getSundayOfWeek(cursorMon);
      if (wkEnd >= monthStartISO && cursorMon <= monthEndISO) {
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
    const refYear = refDate.getFullYear();

    // Prevent 1920-1926 births from resolving as infants (under 15 years old)
    let fullYear = 2000 + yy;
    if (fullYear > refYear || (refYear - fullYear) < 15) {
      fullYear = 1900 + yy;
    }

    const dobDate = new Date(fullYear, mm - 1, dd, 12, 0, 0);
    if (dobDate.getMonth() !== mm - 1 || dobDate.getDate() !== dd) {
      return { dob: null, age: null, valid: false };
    }
    let age = refYear - fullYear;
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
   * 3. Employee & Shift Entry Normalization
   * -------------------------------------------------------------------------- */
  function normalizePayType(raw) {
    const v = String(raw || '').toUpperCase().trim();
    if (v === 'HOURLY' || v === 'WEEKLY_HOURLY') return 'WEEKLY_HOURLY';
    if (v === 'FIXED' || v === 'WEEKLY_FIXED') return 'WEEKLY_FIXED';
    if (v === 'SALARY' || v === 'MONTHLY' || v === 'MONTHLY_SALARY' || v === 'MONTHLY_SALARIED') {
      return 'MONTHLY_SALARIED';
    }
    return 'WEEKLY_HOURLY';
  }

  function normalizeDept(rawDept, rawRole) {
    const d = String(rawDept || '').toUpperCase().trim();
    const r = String(rawRole || '').toLowerCase();
    if (d === 'UNASSIGNED') return 'UNASSIGNED';
    if (d === 'CHILD_MINDER' || /child\s*minder/i.test(r)) return 'CHILD_MINDER';
    if (d === 'MGMT' || d === 'MANAGER' || d === 'MANAGER_SPLIT') return 'MANAGER_SPLIT';
    if (d === 'MANAGER_BOH') return 'MANAGER_BOH';
    if (d === 'MANAGER_FOH') return 'MANAGER_FOH';
    if (d === 'BOH') return 'BOH';
    return 'FOH';
  }

  function getPnlDeptGroup(emp) {
    const dept = normalizeDept(emp && emp.dept, emp && (emp.jobTitle || emp.role));
    if (dept === 'BOH' || dept === 'CHILD_MINDER' || dept === 'MANAGER_BOH') return 'BOH';
    if (dept === 'MANAGER_SPLIT') return 'SPLIT';
    return 'FOH';
  }

  function normalizeEmployee(emp) {
    const statusRaw = String(emp.status || 'ACTIVE').toUpperCase().trim();
    const status = (statusRaw === 'INACTIVE' || statusRaw === 'RESIGNED' || statusRaw === 'TERMINATED') ? 'RESIGNED' : 'ACTIVE';
    const title = String(emp.jobTitle || emp.role || '').trim();
    const dept = normalizeDept(emp.dept, title);
    const monthlyMeal = Number(emp.monthlyMealAllowance != null ? emp.monthlyMealAllowance : (emp.monthlyMeal || 0)) || 0;
    const dailyMeal = Number(emp.dailyMealAllowance != null ? emp.dailyMealAllowance : (emp.mealAllowance || 0)) || 0;

    return {
      id: emp.id || generateId('emp'),
      pilotNumber: String(emp.pilotNumber != null ? emp.pilotNumber : (emp.pilotNo != null ? emp.pilotNo : '')).trim(),
      fullName: String(emp.fullName || emp.name || '').trim(),
      idNumber: String(emp.idNumber || emp.saId || '').trim(),
      taxNumber: String(emp.taxNumber || '').trim(),
      dept: dept,
      jobTitle: title,
      role: title,
      payType: normalizePayType(emp.payType),
      rate: Number(emp.rate || emp.hourlyRate || emp.salary || 0) || 0,
      monthlyMealAllowance: monthlyMeal,
      dailyMealAllowance: dailyMeal,
      taxiEligible: emp.taxiEligible === undefined ? true : Boolean(emp.taxiEligible),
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

  function normalizeShiftEntry(entry, employees) {
    const e = entry || {};
    const empId = String(e.empId || e.employeeId || '').trim();
    const emp = Array.isArray(employees) ? employees.find(item => item.id === empId) : null;
    const nsoFlag = Boolean(e.nsoFlag);
    const finalMins = nsoFlag ? 0 : Math.max(0, Math.round(Number(e.finalMins != null ? e.finalMins : (Number(e.hours || e.decimalHours || 0) * 60)) || 0));
    const decHours = nsoFlag ? 0 : Math.round((finalMins / 60) * 100) / 100;
    const taxiEligible = emp ? Boolean(emp.taxiEligible) : (e.taxiEligible !== false);
    const hasTaxi = !nsoFlag && finalMins > 0 && taxiEligible && Boolean(e.taxi || Number(e.taxiTrip) > 0 || Number(e.taxiAmount) > 0);

    return {
      id: e.id || generateId('shf'),
      date: String(e.date || '').slice(0, 10),
      empId: empId,
      employeeId: empId,
      pilotNumber: String((emp && emp.pilotNumber) || e.pilotNumber || '').trim(),
      employeeName: String((emp && emp.fullName) || e.employeeName || '').trim(),
      dept: String((emp && emp.dept) || e.dept || 'UNASSIGNED').trim(),
      timeIn: String(e.timeIn || '-'),
      timeOut: String(e.timeOut || (nsoFlag ? 'NSO' : '-')),
      rawMins: nsoFlag ? 0 : Math.max(0, Math.round(Number(e.rawMins != null ? e.rawMins : finalMins) || 0)),
      breakMins: nsoFlag ? 0 : Math.max(0, Math.round(Number(e.breakMins) || 0)),
      breakShortfallMins: nsoFlag ? 0 : Math.max(0, Math.round(Number(e.breakShortfallMins) || 0)),
      finalMins: finalMins,
      hours: decHours,
      decimalHours: decHours,
      nsoFlag: nsoFlag,
      nsoReason: String(e.nsoReason || (nsoFlag ? 'NSO Void' : '')),
      bceaAlert: !nsoFlag && finalMins > 660,
      taxiEligible: taxiEligible,
      taxi: hasTaxi,
      taxiTrip: hasTaxi ? 1 : 0,
      taxiAmount: hasTaxi ? 10 : 0,
      manualOverride: Boolean(e.manualOverride),
      locked: Boolean(e.locked)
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

    const lockedSet = new Set([
      ...(Array.isArray(rawStore.lockedDates) ? rawStore.lockedDates : Object.keys(rawStore.lockedDates || {}).filter(k => rawStore.lockedDates[k])),
      ...(Array.isArray(rawStore.lockedDays) ? rawStore.lockedDays : Object.keys(rawStore.lockedDays || {}).filter(k => rawStore.lockedDays[k]))
    ]);

    const sourceLogs = (rawStore.dailyLogs && typeof rawStore.dailyLogs === 'object')
      ? rawStore.dailyLogs
      : ((rawStore.dailyShifts && typeof rawStore.dailyShifts === 'object') ? rawStore.dailyShifts : {});

    Object.keys(sourceLogs).forEach(dateStr => {
      const val = sourceLogs[dateStr];
      if (!val) return;
      const rawEntries = Array.isArray(val) ? val : (Array.isArray(val.entries) ? val.entries : []);
      const isLocked = Array.isArray(val)
        ? (lockedSet.has(dateStr) || rawEntries.some(e => e && e.locked))
        : (Boolean(val.locked) || lockedSet.has(dateStr));

      clean.dailyLogs[dateStr] = {
        dateStr: dateStr,
        locked: isLocked,
        lockedAt: (!Array.isArray(val) && val.lockedAt) ? val.lockedAt : (isLocked ? new Date().toISOString() : null),
        entries: rawEntries.map(e => normalizeShiftEntry(Object.assign({ date: dateStr, locked: isLocked }, e), clean.employees))
      };
    });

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

    const storeRegistry = Object.assign({}, DEFAULT_STORES, (parsed && parsed.storeRegistry) || {});
    const stores = {};

    // Rescue legacy 'sabino_spur' store key if present
    if (parsed && parsed.stores && parsed.stores.sabino_spur && !parsed.stores.SAB) {
      parsed.stores.SAB = parsed.stores.sabino_spur;
    }

    Object.keys(storeRegistry).forEach(code => {
      stores[code] = migrateStoreObject(parsed && parsed.stores && parsed.stores[code], code);
    });

    if (parsed && parsed.stores) {
      Object.keys(parsed.stores).forEach(code => {
        if (code === 'sabino_spur') return;
        if (!storeRegistry[code]) {
          storeRegistry[code] = { code, name: code, shortName: code, location: 'South Africa' };
        }
        if (!stores[code]) {
          stores[code] = migrateStoreObject(parsed.stores[code], code);
        }
      });
    }

    let activeStore = (parsed && parsed.activeStore) || 'SAB';
    if (activeStore === 'sabino_spur') activeStore = 'SAB';
    if (!storeRegistry[activeStore]) activeStore = 'SAB';

    return {
      activeStore,
      activeWeekStart: getMondayOfWeek((parsed && parsed.activeWeekStart) || defaultMon),
      activeImportDate: (parsed && parsed.activeImportDate) || today,
      activePayrollMonth: (parsed && parsed.activePayrollMonth) || today.slice(0, 7),
      includeSdl: Boolean(parsed && parsed.includeSdl),
      storeRegistry,
      stores
    };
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

  function getActiveStoreMeta() {
    return AppState.storeRegistry[AppState.activeStore] || DEFAULT_STORES.SAB;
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
    }, 3800);
  }

  /* --------------------------------------------------------------------------
   * 6. Header Strip, Store Switcher & Compliance Alerts
   * -------------------------------------------------------------------------- */
  function syncStoreDropdownOptions() {
    const sel = document.getElementById('activeStoreSelect');
    if (!sel) return;
    const codes = Object.keys(AppState.storeRegistry);
    sel.innerHTML = codes.map(code => {
      const meta = AppState.storeRegistry[code];
      return `<option value="${escapeHtml(code)}">${escapeHtml(meta.name)}</option>`;
    }).join('');
    sel.value = AppState.activeStore;
  }

  function handleAddNewStore() {
    const name = prompt('Enter New Restaurant / Store Name (e.g. Spur Durbanville):');
    if (!name || !name.trim()) return;
    const rawCode = prompt('Enter Short Branch Code (2–8 letters/numbers, e.g. SPUR_DBV):');
    if (!rawCode || !rawCode.trim()) return;
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);
    if (!code) {
      showToast('Invalid branch code.', 'error');
      return;
    }
    const location = prompt('Enter Town / City (e.g. Cape Town):', 'South Africa') || 'South Africa';

    AppState.storeRegistry[code] = {
      code,
      name: name.trim(),
      shortName: name.trim(),
      location: location.trim()
    };
    if (!AppState.stores[code]) {
      AppState.stores[code] = createEmptyStore(code);
    }
    AppState.activeStore = code;
    saveState();
    showToast(`Added and switched to ${name.trim()}.`, 'success');
  }

  function renderWeekLockChips() {
    const container = document.getElementById('lockedDaysStrip');
    if (!container) return;
    const store = getActiveStore();
    const weekDays = getWeekDates(AppState.activeWeekStart);
    container.innerHTML = weekDays.map(wd => {
      const log = store.dailyLogs[wd.dateStr];
      const isLocked = Boolean(log && log.locked);
      const count = (log && Array.isArray(log.entries)) ? log.entries.length : 0;
      const badgeClass = isLocked
        ? 'bg-[#3D7A5E] text-white border-[#31634C]'
        : count > 0
          ? 'bg-[#FBF3E4] text-[#73511B] border-[#EAD6B3]'
          : 'bg-white text-slate-600 border-[#C5D4E2]';
      const statusTag = isLocked ? 'LOCKED' : (count > 0 ? `${count}d` : 'OPEN');
      return `<button type="button" data-chip-date="${wd.dateStr}" class="px-2 py-0.5 rounded border text-[11px] font-semibold transition hover:opacity-90 ${badgeClass}" title="Click to view ${wd.dateStr} in Daily POS Import">${wd.dayShort} ${wd.shortDate} (${statusTag})</button>`;
    }).join('');

    container.querySelectorAll('[data-chip-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetDate = btn.getAttribute('data-chip-date');
        switchTab('panel-import');
        const dateInput = document.getElementById('importShiftDate');
        if (dateInput) dateInput.value = targetDate;
        emitImportDateSelected(targetDate);
      });
    });
  }

  function renderComplianceBanner() {
    const banner = document.getElementById('complianceBanner');
    if (!banner) return;
    const store = getActiveStore();
    const today = parseLocalDate(todayISO());
    const permitWarnings = [];
    let incompleteProfiles = 0;

    store.employees.forEach(emp => {
      if (emp.status !== 'ACTIVE') return;
      if (!emp.idNumber || !(Number(emp.rate) > 0) || emp.dept === 'UNASSIGNED') {
        incompleteProfiles++;
      }
      if (!emp.permitExpiry) return;
      const exp = parseLocalDate(emp.permitExpiry);
      const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) {
        permitWarnings.push(`${emp.fullName} (EXPIRED ${emp.permitExpiry})`);
      } else if (diffDays <= 30) {
        permitWarnings.push(`${emp.fullName} (expires in ${diffDays}d on ${emp.permitExpiry})`);
      }
    });

    const alerts = [];
    if (permitWarnings.length > 0) {
      alerts.push(`<div class="bg-[#FBEAEA] border border-[#ECC6C6] text-[#7F2D2D] rounded-md px-3 py-2 text-xs"><strong>Work Permit / Visa Alert:</strong> ${escapeHtml(permitWarnings.join(' • '))}</div>`);
    }
    if (incompleteProfiles > 0) {
      alerts.push(`<div class="bg-[#FBF3E4] border border-[#EAD6B3] text-[#73511B] rounded-md px-3 py-2 text-xs"><strong>Staff Vault Action Needed:</strong> ${incompleteProfiles} active employee profile(s) are missing an SA ID/Passport, Department, or Hourly/Monthly Rate in <strong>Tab 3 (Staff &amp; Rates Vault)</strong>.</div>`);
    }

    if (alerts.length === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    } else {
      banner.classList.remove('hidden');
      banner.innerHTML = `<div class="space-y-1.5">${alerts.join('')}</div>`;
    }
  }

  /* --------------------------------------------------------------------------
   * 7. Staff & Rates Vault Controller (Single Source for Tab 3)
   * -------------------------------------------------------------------------- */
  function formatPayTypeLabel(payType) {
    if (payType === 'MONTHLY_SALARIED' || payType === 'MONTHLY_SALARY') return 'Monthly Salary';
    if (payType === 'WEEKLY_FIXED') return 'Weekly Fixed';
    return 'Weekly Hourly';
  }

  function renderStaffTable() {
    const tbody = document.getElementById('staffTableBody');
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
          (emp.jobTitle || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        const pa = parseInt(a.pilotNumber, 10);
        const pb = parseInt(b.pilotNumber, 10);
        if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
        return a.fullName.localeCompare(b.fullName);
      });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" class="p-6 text-center text-slate-400">No employees match the current filter. Add staff above or upload a Pilot POS timesheet in Tab 1 to auto-import names.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(emp => {
      const idInfo = extractDobAndAgeFromSaId(emp.idNumber, todayISO());
      const ageBadge = idInfo.valid ? ` <span class="text-[10px] text-slate-500">(${idInfo.age}y)</span>` : '';
      const rateSuffix = emp.payType === 'MONTHLY_SALARIED' ? '/mo' : (emp.payType === 'WEEKLY_FIXED' ? '/wk' : '/hr');

      const idCell = !emp.idNumber
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">Missing ID</span>'
        : `<span class="font-mono text-slate-700">${escapeHtml(emp.idNumber)}${ageBadge}</span>`;

      const deptCell = (!emp.dept || emp.dept === 'UNASSIGNED')
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBF3E4] text-[#73511B] text-[10px] font-semibold">UNASSIGNED</span>'
        : `<span class="font-semibold text-slate-800">${escapeHtml(emp.dept)}</span>`;

      const rateCell = !(Number(emp.rate) > 0)
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">R 0.00 (Set Rate)</span>'
        : `<span class="font-mono font-semibold text-slate-900">${formatZar(emp.rate)}<span class="text-[10px] font-normal text-slate-500">${rateSuffix}</span></span>`;

      const statusBadge = emp.status === 'ACTIVE'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E5F3EC] text-[#1E523A]">ACTIVE</span>'
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FBEAEA] text-[#7F2D2D]">RESIGNED${emp.endDate ? ' (' + escapeHtml(emp.endDate) + ')' : ''}</span>`;

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 font-mono text-slate-600">${escapeHtml(emp.pilotNumber || '-')}</td>
          <td class="p-2 font-semibold text-slate-900">${escapeHtml(emp.fullName)}</td>
          <td class="p-2">${idCell}</td>
          <td class="p-2 text-slate-600">${escapeHtml(emp.jobTitle || '-')}</td>
          <td class="p-2">${deptCell}</td>
          <td class="p-2 text-slate-600">${escapeHtml(formatPayTypeLabel(emp.payType))}</td>
          <td class="p-2 text-right">${rateCell}</td>
          <td class="p-2 text-right font-mono text-slate-600">${formatZar(emp.monthlyMealAllowance || emp.dailyMealAllowance || 0)}</td>
          <td class="p-2 text-center">${emp.taxiEligible ? '<span class="px-1.5 py-0.5 rounded bg-[#E6F0F8] text-[#234869] text-[10px] font-semibold">Yes</span>' : '<span class="text-slate-400">No</span>'}</td>
          <td class="p-2 text-center">${statusBadge}</td>
          <td class="p-2 text-right whitespace-nowrap space-x-1">
            <button type="button" data-edit-emp="${escapeHtml(emp.id)}" class="px-2 py-0.5 rounded bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] font-semibold">Edit</button>
            <button type="button" data-del-emp="${escapeHtml(emp.id)}" class="px-2 py-0.5 rounded bg-[#FBEAEA] hover:bg-[#F5D6D6] text-[#7F2D2D] font-semibold">Del</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-edit-emp]').forEach(btn => {
      btn.addEventListener('click', () => loadEmployeeIntoStaffForm(btn.getAttribute('data-edit-emp')));
    });

    tbody.querySelectorAll('[data-del-emp]').forEach(btn => {
      btn.addEventListener('click', () => deleteEmployee(btn.getAttribute('data-del-emp')));
    });
  }

  function loadEmployeeIntoStaffForm(empId) {
    const store = getActiveStore();
    const emp = store.employees.find(e => e.id === empId);
    if (!emp) return;

    editingEmployeeId = emp.id;
    document.getElementById('empEditId').value = emp.id;
    document.getElementById('empPilotNum').value = emp.pilotNumber || '';
    document.getElementById('empFullName').value = emp.fullName || '';
    document.getElementById('empIdNumber').value = emp.idNumber || '';
    document.getElementById('empJobTitle').value = emp.jobTitle || '';
    document.getElementById('empDept').value = (emp.dept && emp.dept !== 'UNASSIGNED') ? emp.dept : 'FOH';
    document.getElementById('empPayType').value = normalizePayType(emp.payType);
    document.getElementById('empRate').value = emp.rate || '';
    document.getElementById('empMonthlyMeal').value = emp.monthlyMealAllowance || 0;
    document.getElementById('empStartDate').value = emp.startDate || '';
    document.getElementById('empEndDate').value = emp.endDate || '';
    document.getElementById('empStatus').value = emp.status || 'ACTIVE';
    document.getElementById('empPermitExpiry').value = emp.permitExpiry || '';
    document.getElementById('empBankName').value = emp.bankName || '';
    document.getElementById('empBankAccount').value = emp.bankAccount || '';
    document.getElementById('empBranchCode').value = emp.branchCode || '';
    document.getElementById('empUifReason').value = emp.uifNonContribReason || '';
    document.getElementById('empTaxiEligible').checked = Boolean(emp.taxiEligible);
    document.getElementById('empUifExempt').checked = Boolean(emp.uifExempt);

    const saveBtn = document.getElementById('btnSaveEmployee');
    if (saveBtn) saveBtn.textContent = `Update ${emp.fullName}`;

    document.getElementById('panel-staff')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Editing ${emp.fullName} — update fields above and click Update.`, 'info');
  }

  function resetStaffForm() {
    editingEmployeeId = null;
    const form = document.getElementById('staffForm');
    if (form) form.reset();
    const editIdEl = document.getElementById('empEditId');
    if (editIdEl) editIdEl.value = '';
    const taxiCb = document.getElementById('empTaxiEligible');
    if (taxiCb) taxiCb.checked = true;
    const saveBtn = document.getElementById('btnSaveEmployee');
    if (saveBtn) saveBtn.textContent = 'Save Employee';
  }

  function handleSaveStaffForm(e) {
    e.preventDefault();
    const store = getActiveStore();
    const existingId = (document.getElementById('empEditId')?.value || editingEmployeeId || '').trim();

    const payload = normalizeEmployee({
      id: existingId || generateId('emp'),
      pilotNumber: document.getElementById('empPilotNum')?.value,
      fullName: document.getElementById('empFullName')?.value,
      idNumber: document.getElementById('empIdNumber')?.value,
      jobTitle: document.getElementById('empJobTitle')?.value,
      dept: document.getElementById('empDept')?.value,
      payType: document.getElementById('empPayType')?.value,
      rate: parseFloat(document.getElementById('empRate')?.value) || 0,
      monthlyMealAllowance: parseFloat(document.getElementById('empMonthlyMeal')?.value) || 0,
      startDate: document.getElementById('empStartDate')?.value,
      endDate: document.getElementById('empEndDate')?.value,
      status: document.getElementById('empStatus')?.value,
      permitExpiry: document.getElementById('empPermitExpiry')?.value,
      bankName: document.getElementById('empBankName')?.value,
      bankAccount: document.getElementById('empBankAccount')?.value,
      branchCode: document.getElementById('empBranchCode')?.value,
      uifNonContribReason: document.getElementById('empUifReason')?.value,
      taxiEligible: Boolean(document.getElementById('empTaxiEligible')?.checked),
      uifExempt: Boolean(document.getElementById('empUifExempt')?.checked)
    });

    if (!payload.fullName) {
      showToast('Full Name is required.', 'error');
      return;
    }

    const idx = store.employees.findIndex(item => item.id === payload.id);
    if (idx >= 0) {
      store.employees[idx] = Object.assign({}, store.employees[idx], payload);
      showToast(`Updated ${payload.fullName}.`, 'success');
    } else {
      store.employees.push(payload);
      showToast(`Added ${payload.fullName} to Staff Vault.`, 'success');
    }

    // Re-sync locked shift entries for this employee so department/name/taxi stay accurate
    Object.keys(store.dailyLogs || {}).forEach(dateStr => {
      const log = store.dailyLogs[dateStr];
      if (!log || !Array.isArray(log.entries)) return;
      log.entries = log.entries.map(entry => {
        if (entry.empId === payload.id || entry.employeeId === payload.id) {
          return normalizeShiftEntry(Object.assign({}, entry, {
            empId: payload.id,
            employeeId: payload.id,
            pilotNumber: payload.pilotNumber,
            employeeName: payload.fullName,
            dept: payload.dept,
            taxiEligible: payload.taxiEligible
          }), store.employees);
        }
        return entry;
      });
    });

    resetStaffForm();
    saveState();
  }

  function deleteEmployee(empId) {
    const store = getActiveStore();
    const emp = store.employees.find(e => e.id === empId);
    if (!emp) return;
    if (!confirm(`Remove ${emp.fullName} from the Staff Vault? (Tip: Mark as RESIGNED with an End Date instead if they need to appear in uFiling exports.)`)) {
      return;
    }
    store.employees = store.employees.filter(e => e.id !== empId);
    if (editingEmployeeId === empId) resetStaffForm();
    saveState();
    showToast(`Deleted ${emp.fullName}.`, 'info');
  }

  /* --------------------------------------------------------------------------
   * 8. Tab Navigation, JSON Backup/Restore & Header Controls
   * -------------------------------------------------------------------------- */
  function switchTab(panelId) {
    document.querySelectorAll('.tabPanel').forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== panelId);
    });
    document.querySelectorAll('.navTabBtn').forEach(btn => {
      const active = btn.getAttribute('data-tab-target') === panelId;
      btn.classList.toggle('bg-[#4B6B88]', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-slate-700', !active);
      btn.classList.toggle('hover:bg-[#EDF3F8]', !active);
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

        const registry = Object.assign({}, DEFAULT_STORES, parsed.storeRegistry || {});
        const stores = {};
        Object.keys(registry).forEach(code => {
          stores[code] = migrateStoreObject(parsed.stores[code], code);
        });
        Object.keys(parsed.stores).forEach(code => {
          if (code === 'sabino_spur') return;
          if (!registry[code]) registry[code] = { code, name: code, shortName: code, location: 'South Africa' };
          if (!stores[code]) stores[code] = migrateStoreObject(parsed.stores[code], code);
        });

        let nextActive = parsed.activeStore || 'SAB';
        if (nextActive === 'sabino_spur') nextActive = 'SAB';
        if (!registry[nextActive]) nextActive = 'SAB';

        AppState = {
          activeStore: nextActive,
          activeWeekStart: getMondayOfWeek(parsed.activeWeekStart || todayISO()),
          activeImportDate: parsed.activeImportDate || todayISO(),
          activePayrollMonth: (parsed.activePayrollMonth || todayISO().slice(0, 7)).slice(0, 7),
          includeSdl: Boolean(parsed.includeSdl),
          storeRegistry: registry,
          stores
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
    syncStoreDropdownOptions();

    const weekInput = document.getElementById('activeWeekInput');
    if (weekInput) weekInput.value = AppState.activeWeekStart;

    const importDateInput = document.getElementById('importShiftDate');
    if (importDateInput && !importDateInput.value) {
      importDateInput.value = AppState.activeImportDate || todayISO();
    }

    const monthInput = document.getElementById('activeMonthInput');
    if (monthInput) {
      monthInput.value = AppState.activePayrollMonth || todayISO().slice(0, 7);
    }

    renderWeekLockChips();
    renderComplianceBanner();
    renderStaffTable();
  }

  function initStoreDataBindings() {
    // Store selector & add store
    const storeSel = document.getElementById('activeStoreSelect');
    if (storeSel) {
      storeSel.addEventListener('change', () => {
        AppState.activeStore = storeSel.value;
        resetStaffForm();
        saveState();
      });
    }
    document.getElementById('btnAddStore')?.addEventListener('click', handleAddNewStore);

    // Active week controls
    const weekInput = document.getElementById('activeWeekInput');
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

    // Active month control
    const monthInput = document.getElementById('activeMonthInput');
    if (monthInput) {
      monthInput.addEventListener('change', () => {
        if (!monthInput.value) return;
        AppState.activePayrollMonth = monthInput.value.slice(0, 7);
        saveState();
      });
    }

    // JSON Backup & Restore
    document.getElementById('btnExportJsonBackup')?.addEventListener('click', exportJsonBackup);
    document.getElementById('btnImportJsonBackup')?.addEventListener('click', () => {
      document.getElementById('jsonBackupFileInput')?.click();
    });
    document.getElementById('jsonBackupFileInput')?.addEventListener('change', handleRestoreJsonFile);

    // Staff Vault search, filters & form
    document.getElementById('staffSearchInput')?.addEventListener('input', renderStaffTable);
    document.getElementById('staffStatusFilter')?.addEventListener('change', renderStaffTable);
    document.getElementById('staffForm')?.addEventListener('submit', handleSaveStaffForm);
    document.getElementById('btnResetStaffForm')?.addEventListener('click', resetStaffForm);

    window.addEventListener('stateChanged', syncHeaderInputsFromState);
    window.addEventListener('dayLocked', renderWeekLockChips);

    syncHeaderInputsFromState();
  }

  /* --------------------------------------------------------------------------
   * 9. Public API Export (Window-Level & Namespace)
   * -------------------------------------------------------------------------- */
  const PayrollStore = {
    STORES: DEFAULT_STORES,
    getState: () => AppState,
    getActiveStore,
    getActiveStoreMeta,
    saveState,
    todayISO,
    parseLocalDate,
    formatLocalISO,
    addDaysISO,
    getMondayOfWeek,
    getSundayOfWeek,
    getWeekDates,
    getLastFridayOfMonth,
    getMonthDateBounds,
    getWeeksForMonth,
    getOverlappingWeeksForMonth,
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
    normalizeShiftEntry,
    renderStaffTable,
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
