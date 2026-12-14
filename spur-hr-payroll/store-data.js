/* ============================================================================
 * store-data.js
 * Multi-Store State Management, localStorage Persistence, Branch Header & Logo
 * Metadata, South African Public Holidays, SA ID DOB/Age Parser, Department &
 * P&L Group Mapping, and Events
 * ============================================================================ */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'sabino_hospitality_payroll_v2';

  const DEFAULT_STORE_BRANDING = {
    sabino_spur: {
      code: 'SAB',
      name: 'Sabino Canyon Spur',
      legalName: 'Sabino Canyon (Pty) Ltd',
      location: 'Malmesbury, Western Cape',
      address: 'Unit Shop 18, De Zwartland Market, Piket Street, Swartland, Malmesbury, 7300',
      phone: '',
      email: '',
      regNo: '',
      uifRef: '',
      payeRef: '',
      logoDataUrl: ''
    },
    tdk_knysna: {
      code: 'TDK',
      name: 'The Daily Coffee Café Knysna',
      legalName: '',
      location: 'Knysna, Western Cape',
      address: 'Knysna, Western Cape',
      phone: '',
      email: '',
      regNo: '',
      uifRef: '',
      payeRef: '',
      logoDataUrl: ''
    },
    heritage_1702: {
      code: '1702',
      name: '1702 Heritage Kitchen',
      legalName: '',
      location: 'Durbanville Hills, Western Cape',
      address: 'Durbanville Hills, Western Cape',
      phone: '',
      email: '',
      regNo: '',
      uifRef: '',
      payeRef: '',
      logoDataUrl: ''
    }
  };

  const DEPARTMENT_OPTIONS = [
    { value: 'BOH_KITCHEN', label: 'BOH (Kitchen)', pnlGroup: 'BOH' },
    { value: 'BOH_PCAA', label: 'BOH (PCAA)', pnlGroup: 'BOH' },
    { value: 'FOH_WAITER', label: 'FOH (Waiter)', pnlGroup: 'FOH' },
    { value: 'FOH_RUNNER', label: 'FOH (Runner)', pnlGroup: 'FOH' },
    { value: 'FOH_DESK', label: 'FOH (Desk)', pnlGroup: 'FOH' },
    { value: 'MANAGER_BOH', label: 'Manager (BOH)', pnlGroup: 'BOH' },
    { value: 'MANAGER_FOH', label: 'Manager (FOH)', pnlGroup: 'FOH' },
    { value: 'MANAGER_GENERAL', label: 'Manager (General)', pnlGroup: 'GENERAL' },
    { value: 'GENERAL', label: 'General', pnlGroup: 'GENERAL' }
  ];

  const LEGACY_DEPT_MAP = {
    BOH: 'BOH_KITCHEN',
    CHILD_MINDER: 'BOH_PCAA',
    BOH_CHILD_MINDER: 'BOH_PCAA',
    FOH: 'FOH_WAITER',
    FOH_FLOOR_BAR: 'FOH_WAITER',
    MANAGER_SPLIT: 'MANAGER_GENERAL'
  };

  function normalizeDeptCode(rawDept) {
    const clean = String(rawDept || '').trim().toUpperCase();
    if (!clean || clean === 'UNASSIGNED') return 'UNASSIGNED';
    if (LEGACY_DEPT_MAP[clean]) return LEGACY_DEPT_MAP[clean];
    const found = DEPARTMENT_OPTIONS.find(d => d.value === clean || d.label.toUpperCase() === clean);
    return found ? found.value : 'UNASSIGNED';
  }

  function getDeptLabel(deptCode) {
    const norm = normalizeDeptCode(deptCode);
    if (norm === 'UNASSIGNED') return 'Unassigned';
    const found = DEPARTMENT_OPTIONS.find(d => d.value === norm);
    return found ? found.label : norm;
  }

  function getPnlDeptGroup(deptCode) {
    const norm = normalizeDeptCode(deptCode);
    const found = DEPARTMENT_OPTIONS.find(d => d.value === norm);
    return found ? found.pnlGroup : 'GENERAL';
  }

  function isManagerRole(empOrDept) {
    if (!empOrDept) return false;
    if (typeof empOrDept === 'string') {
      return normalizeDeptCode(empOrDept).startsWith('MANAGER_') || empOrDept.toLowerCase().includes('manager');
    }
    const norm = normalizeDeptCode(empOrDept.dept);
    if (norm.startsWith('MANAGER_')) return true;
    const title = String(empOrDept.jobTitle || '').toLowerCase();
    return title.includes('manager');
  }

  function isTaxiEligibleEmployee(emp) {
    if (!emp) return true;
    if (isManagerRole(emp)) return false;
    return emp.taxiEligible !== false;
  }

  // South African Statutory Public Holidays (2025 - 2027)
  const SA_PUBLIC_HOLIDAYS = new Set([
    // 2025
    '2025-01-01', '2025-03-21', '2025-04-18', '2025-04-21', '2025-04-27',
    '2025-04-28', '2025-05-01', '2025-06-16', '2025-08-09', '2025-09-24',
    '2025-12-16', '2025-12-25', '2025-12-26',
    // 2026
    '2026-01-01', '2026-03-21', '2026-04-03', '2026-04-06', '2026-04-27',
    '2026-05-01', '2026-06-16', '2026-08-09', '2026-08-10', '2026-09-24',
    '2026-12-16', '2026-12-25', '2026-12-26',
    // 2027
    '2027-01-01', '2027-03-21', '2027-03-22', '2027-03-26', '2027-03-29',
    '2027-04-27', '2027-05-01', '2027-06-16', '2027-08-09', '2027-09-24',
    '2027-12-16', '2027-12-25', '2027-12-26', '2027-12-27'
  ]);

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatZar(amount) {
    const num = Number(amount) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num).toFixed(2);
    const parts = abs.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${sign}R ${parts.join('.')}`;
  }

  function generateId(prefix) {
    return `${prefix || 'id'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseISODate(isoStr) {
    const parts = String(isoStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatISODate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addDaysISO(isoStr, days) {
    const d = parseISODate(isoStr);
    if (!d) return isoStr;
    d.setDate(d.getDate() + Number(days || 0));
    return formatISODate(d);
  }

  function countInclusiveDays(fromIso, toIso) {
    const d1 = parseISODate(fromIso);
    const d2 = parseISODate(toIso || fromIso);
    if (!d1 || !d2) return 1;
    const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
    const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
    const diffDays = Math.round(Math.abs(utc2 - utc1) / 86400000);
    return diffDays + 1;
  }

  function normalizeLeaveRecord(raw) {
    const lv = Object.assign({}, raw || {});
    let start = String(lv.fromDate || lv.date || todayISO()).slice(0, 10);
    let end = String(lv.toDate || lv.fromDate || lv.date || start).slice(0, 10);
    if (end < start) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    const hours = Math.max(0, Math.round((Number(lv.hours) || 0) * 100) / 100);
    const days = countInclusiveDays(start, end);
    return Object.assign(lv, {
      id: lv.id || generateId('lv'),
      empId: String(lv.empId || ''),
      leaveType: String(lv.leaveType || 'ANNUAL').toUpperCase(),
      fromDate: start,
      toDate: end,
      date: start,
      days,
      hours,
      notes: String(lv.notes || '').trim()
    });
  }

  function getLeaveHoursForDate(leaveRecords, empId, targetDateIso) {
    if (!Array.isArray(leaveRecords) || !empId || !targetDateIso) return 0;
    let totalForDate = 0;

    leaveRecords.forEach(rawLv => {
      if (rawLv.empId !== empId) return;
      const lv = normalizeLeaveRecord(rawLv);
      if (lv.hours <= 0) return;
      if (targetDateIso < lv.fromDate || targetDateIso > lv.toDate) return;

      const totalDays = countInclusiveDays(lv.fromDate, lv.toDate);
      if (totalDays <= 1) {
        totalForDate += lv.hours;
        return;
      }

      const dayOffset = countInclusiveDays(lv.fromDate, targetDateIso) - 1;
      const totalHundredths = Math.round(lv.hours * 100);
      const baseHundredths = Math.floor(totalHundredths / totalDays);
      const remainder = totalHundredths % totalDays;
      const sliceHundredths = baseHundredths + (dayOffset < remainder ? 1 : 0);
      totalForDate += sliceHundredths / 100;
    });

    return Math.round(totalForDate * 100) / 100;
  }

  function getMondayOfWeek(isoStr) {
    const d = parseISODate(isoStr) || new Date();
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return formatISODate(d);
  }

  function getSundayOfWeek(isoStr) {
    return addDaysISO(getMondayOfWeek(isoStr), 6);
  }

  function getWeeksForMonth(monthStr) {
    const [yr, mo] = String(monthStr || todayISO().slice(0, 7)).split('-').map(Number);
    if (!yr || !mo) return [];
    const firstDay = new Date(yr, mo - 1, 1);
    const lastDay = new Date(yr, mo, 0);
    const weeks = [];
    let cursor = parseISODate(getMondayOfWeek(formatISODate(firstDay)));

    while (cursor <= lastDay) {
      const sun = new Date(cursor);
      sun.setDate(sun.getDate() + 6);
      const sunIso = formatISODate(sun);
      if (sunIso.slice(0, 7) === `${yr}-${String(mo).padStart(2, '0')}`) {
        weeks.push(formatISODate(cursor));
      }
      cursor.setDate(cursor.getDate() + 7);
    }
    return weeks;
  }

  function getLastFridayOfMonth(monthStr) {
    const [yr, mo] = String(monthStr || todayISO().slice(0, 7)).split('-').map(Number);
    const lastDay = new Date(yr, mo, 0);
    while (lastDay.getDay() !== 5) {
      lastDay.setDate(lastDay.getDate() - 1);
    }
    return formatISODate(lastDay);
  }

  function isPublicHoliday(isoStr) {
    return SA_PUBLIC_HOLIDAYS.has(String(isoStr || '').slice(0, 10));
  }

  function extractDobAndAgeFromSaId(idNumber, referenceDateStr) {
    const clean = String(idNumber || '').replace(/\s+/g, '');
    if (!/^\d{13}$/.test(clean)) {
      return { valid: false, dob: '', age: null };
    }
    const yy = parseInt(clean.slice(0, 2), 10);
    const mm = parseInt(clean.slice(2, 4), 10);
    const dd = parseInt(clean.slice(4, 6), 10);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
      return { valid: false, dob: '', age: null };
    }
    const refDate = parseISODate(referenceDateStr) || new Date();
    const curTwoDigitYear = refDate.getFullYear() % 100;
    const century = yy <= curTwoDigitYear ? 2000 : 1900;
    const fullYear = century + yy;
    const dobDate = new Date(fullYear, mm - 1, dd);
    if (dobDate.getMonth() !== mm - 1 || dobDate.getDate() !== dd) {
      return { valid: false, dob: '', age: null };
    }

    let age = refDate.getFullYear() - fullYear;
    const mDiff = refDate.getMonth() - (mm - 1);
    if (mDiff < 0 || (mDiff === 0 && refDate.getDate() < dd)) {
      age--;
    }

    return {
      valid: true,
      dob: formatISODate(dobDate),
      age: Math.max(0, age)
    };
  }

  function normalizeStoreMeta(raw) {
    const item = Object.assign({}, raw || {});
    const id = String(item.id || generateId('store'));
    const preset = DEFAULT_STORE_BRANDING[id] || {};
    const name = String(item.name || preset.name || 'Restaurant Branch').trim();
    const code = String(item.code || preset.code || name.slice(0, 3)).trim().toUpperCase();
    const location = String(item.location || preset.location || 'South Africa').trim();

    return {
      id,
      code,
      name,
      legalName: item.legalName != null ? String(item.legalName).trim() : (preset.legalName || ''),
      location,
      address: item.address != null ? String(item.address).trim() : (preset.address || location),
      phone: item.phone != null ? String(item.phone).trim() : (preset.phone || ''),
      email: item.email != null ? String(item.email).trim() : (preset.email || ''),
      regNo: item.regNo != null ? String(item.regNo).trim() : (preset.regNo || ''),
      uifRef: item.uifRef != null ? String(item.uifRef).trim() : (preset.uifRef || ''),
      payeRef: item.payeRef != null ? String(item.payeRef).trim() : (preset.payeRef || ''),
      logoDataUrl: item.logoDataUrl != null ? String(item.logoDataUrl) : (preset.logoDataUrl || '')
    };
  }

  function normalizeEmployee(raw) {
    const emp = Object.assign({}, raw || {});
    return {
      id: emp.id || generateId('emp'),
      pilotNumber: String(emp.pilotNumber || '').trim(),
      fullName: String(emp.fullName || '').trim(),
      idNumber: String(emp.idNumber || '').trim(),
      jobTitle: String(emp.jobTitle || '').trim(),
      dept: normalizeDeptCode(emp.dept),
      payType: ['WEEKLY_HOURLY', 'WEEKLY_FIXED', 'MONTHLY_SALARY'].includes(emp.payType)
        ? emp.payType
        : 'WEEKLY_HOURLY',
      rate: Math.max(0, Number(emp.rate) || 0),
      monthlyMealAllowance: Math.max(0, Number(emp.monthlyMealAllowance) || 0),
      dailyMealAllowance: Math.max(0, Number(emp.dailyMealAllowance) || 0),
      startDate: emp.startDate || todayISO(),
      endDate: emp.endDate || '',
      visaExpiry: emp.visaExpiry || '',
      bankName: String(emp.bankName || '').trim(),
      bankAccount: String(emp.bankAccount || '').trim(),
      branchCode: String(emp.branchCode || '').trim(),
      uifNonContribReason: String(emp.uifNonContribReason || '').trim(),
      status: emp.status === 'RESIGNED' ? 'RESIGNED' : 'ACTIVE',
      taxiEligible: isManagerRole(emp) ? false : emp.taxiEligible !== false,
      uifExempt: Boolean(emp.uifExempt)
    };
  }

  function normalizeShiftEntry(raw, employees) {
    const s = Object.assign({}, raw || {});
    const matched = (employees || []).find(
      e => e.id === (s.empId || s.employeeId) ||
        (s.pilotNumber && String(e.pilotNumber) === String(s.pilotNumber))
    );
    const decHrs = s.nsoFlag ? 0 : Math.round((Number(s.hours != null ? s.hours : s.decimalHours) || 0) * 100) / 100;
    const finalMins = s.nsoFlag ? 0 : Math.round(Number(s.finalMins != null ? s.finalMins : decHrs * 60) || 0);

    return Object.assign(s, {
      id: s.id || generateId('shf'),
      date: s.date || todayISO(),
      empId: (matched && matched.id) || s.empId || s.employeeId || '',
      employeeId: (matched && matched.id) || s.employeeId || s.empId || '',
      pilotNumber: (matched && matched.pilotNumber) || String(s.pilotNumber || ''),
      employeeName: (matched && matched.fullName) || String(s.employeeName || ''),
      dept: matched ? normalizeDeptCode(matched.dept) : normalizeDeptCode(s.dept),
      rawMins: Math.max(0, Math.round(Number(s.rawMins) || finalMins)),
      breakMins: Math.max(0, Math.round(Number(s.breakMins) || 0)),
      breakShortfallMins: Math.max(0, Math.round(Number(s.breakShortfallMins) || 0)),
      finalMins,
      hours: decHrs,
      decimalHours: decHrs,
      nsoFlag: Boolean(s.nsoFlag),
      taxiEligible: matched ? isTaxiEligibleEmployee(matched) : (!isManagerRole(s) && s.taxiEligible !== false),
      taxi: (matched ? isTaxiEligibleEmployee(matched) : !isManagerRole(s)) && Boolean(s.taxi) && !s.nsoFlag && finalMins > 0,
      taxiTrip: (matched ? isTaxiEligibleEmployee(matched) : !isManagerRole(s)) && Boolean(s.taxi) && !s.nsoFlag && finalMins > 0 ? 1 : 0,
      taxiAmount: (matched ? isTaxiEligibleEmployee(matched) : !isManagerRole(s)) && Boolean(s.taxi) && !s.nsoFlag && finalMins > 0 ? 10 : 0,
      locked: Boolean(s.locked)
    });
  }

  function createEmptyStoreData() {
    return {
      employees: [],
      dailyLogs: {},
      uniforms: [],
      breakages: [],
      loans: [],
      leaveRecords: [],
      weeklyOverrides: {},
      monthlyOverrides: {}
    };
  }

  function createDefaultState() {
    const today = todayISO();
    const mon = getMondayOfWeek(today);
    return {
      activeStoreId: 'sabino_spur',
      activeImportDate: today,
      activeWeekStart: mon,
      activePayrollMonth: today.slice(0, 7),
      storesMeta: [
        normalizeStoreMeta({ id: 'sabino_spur' }),
        normalizeStoreMeta({ id: 'tdk_knysna' }),
        normalizeStoreMeta({ id: 'heritage_1702' })
      ],
      stores: {
        sabino_spur: createEmptyStoreData(),
        tdk_knysna: createEmptyStoreData(),
        heritage_1702: createEmptyStoreData()
      }
    };
  }

  let appState = createDefaultState();

  function migrateAndHydrateState(loaded) {
    const base = createDefaultState();
    if (!loaded || typeof loaded !== 'object') return base;

    const merged = Object.assign(base, loaded);
    if (!Array.isArray(merged.storesMeta) || merged.storesMeta.length === 0) {
      merged.storesMeta = base.storesMeta;
    } else {
      merged.storesMeta = merged.storesMeta.map(normalizeStoreMeta);
    }
    if (!merged.stores || typeof merged.stores !== 'object') {
      merged.stores = base.stores;
    }

    merged.storesMeta.forEach(meta => {
      if (!merged.stores[meta.id]) {
        merged.stores[meta.id] = createEmptyStoreData();
      }
      const st = merged.stores[meta.id];
      st.employees = (Array.isArray(st.employees) ? st.employees : []).map(normalizeEmployee);
      st.dailyLogs = st.dailyLogs && typeof st.dailyLogs === 'object' ? st.dailyLogs : {};
      Object.keys(st.dailyLogs).forEach(dKey => {
        const dayObj = st.dailyLogs[dKey];
        if (dayObj && Array.isArray(dayObj.entries)) {
          dayObj.entries = dayObj.entries.map(e => normalizeShiftEntry(e, st.employees));
        }
      });
      st.uniforms = Array.isArray(st.uniforms) ? st.uniforms : [];
      st.breakages = Array.isArray(st.breakages) ? st.breakages : [];
      st.loans = Array.isArray(st.loans) ? st.loans : [];
      st.leaveRecords = (Array.isArray(st.leaveRecords) ? st.leaveRecords : []).map(normalizeLeaveRecord);
      st.weeklyOverrides = st.weeklyOverrides && typeof st.weeklyOverrides === 'object' ? st.weeklyOverrides : {};
      st.monthlyOverrides = st.monthlyOverrides && typeof st.monthlyOverrides === 'object' ? st.monthlyOverrides : {};
    });

    if (!merged.stores[merged.activeStoreId]) {
      merged.activeStoreId = merged.storesMeta[0].id;
    }
    return merged;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        appState = migrateAndHydrateState(JSON.parse(raw));
      } else {
        appState = createDefaultState();
      }
    } catch (err) {
      console.error('Failed to read localStorage:', err);
      appState = createDefaultState();
    }
    return appState;
  }

  function saveState(silentEvent) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (err) {
      console.error('localStorage save error:', err);
      showToast('Warning: Browser storage quota exceeded. Download a JSON backup immediately.', 'error');
    }
    renderTopStatusStrip();
    if (!silentEvent) {
      window.dispatchEvent(new CustomEvent('stateChanged', { detail: { storeId: appState.activeStoreId } }));
    }
  }

  function getState() {
    return appState;
  }

  function getActiveStore() {
    if (!appState.stores[appState.activeStoreId]) {
      appState.stores[appState.activeStoreId] = createEmptyStoreData();
    }
    return appState.stores[appState.activeStoreId];
  }

  function getActiveStoreMeta() {
    const found = appState.storesMeta.find(m => m.id === appState.activeStoreId) || appState.storesMeta[0];
    return normalizeStoreMeta(found);
  }

  function updateActiveStoreMeta(patch) {
    const idx = appState.storesMeta.findIndex(m => m.id === appState.activeStoreId);
    if (idx < 0) return getActiveStoreMeta();
    const updated = normalizeStoreMeta(Object.assign({}, appState.storesMeta[idx], patch || {}));
    appState.storesMeta[idx] = updated;
    syncTopControls();
    saveState();
    return updated;
  }

  function emitDayLocked(dateStr, locked) {
    renderTopStatusStrip();
    window.dispatchEvent(new CustomEvent('dayLocked', { detail: { dateStr, locked } }));
  }

  function showToast(message, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const tone = type === 'error'
      ? 'bg-[#7F2D2D] text-white border-[#5E1F1F]'
      : type === 'warning'
        ? 'bg-[#73511B] text-white border-[#543A12]'
        : type === 'success'
          ? 'bg-[#1E523A] text-white border-[#153B29]'
          : 'bg-[#3D5973] text-white border-[#2C4257]';

    const el = document.createElement('div');
    el.className = `pointer-events-auto px-4 py-2.5 rounded-lg border shadow-md text-xs font-semibold transition-opacity duration-300 ${tone}`;
    el.textContent = message;
    container.appendChild(el);

    setTimeout(() => {
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  function renderTopStatusStrip() {
    const store = getActiveStore();
    const strip = document.getElementById('weekDayStatusStrip');
    if (strip) {
      const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const monIso = appState.activeWeekStart || getMondayOfWeek(todayISO());
      const pills = [];

      for (let i = 0; i < 7; i++) {
        const dIso = addDaysISO(monIso, i);
        const dayLog = store.dailyLogs && store.dailyLogs[dIso];
        const isLocked = Boolean(dayLog && dayLog.locked && Array.isArray(dayLog.entries) && dayLog.entries.length > 0);
        const dd = dIso.slice(8, 10);
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const monLbl = months[parseInt(dIso.slice(5, 7), 10) - 1] || '';

        const cls = isLocked
          ? 'bg-[#E5F3EC] text-[#1E523A] border-[#BFE0CF]'
          : 'bg-white text-slate-600 border-[#D8E2EC] hover:bg-[#EDF3F8]';

        pills.push(`
          <button type="button" data-strip-date="${dIso}" class="px-2 py-0.5 rounded border font-semibold cursor-pointer ${cls}">
            ${dayNames[i]} ${dd} ${monLbl} (${isLocked ? 'LOCKED' : 'OPEN'})
          </button>
        `);
      }

      strip.innerHTML = pills.join('');
      strip.querySelectorAll('[data-strip-date]').forEach(btn => {
        btn.addEventListener('click', () => {
          const targetDate = btn.getAttribute('data-strip-date');
          appState.activeImportDate = targetDate;
          saveState(true);
          window.dispatchEvent(new CustomEvent('importDateSelected', { detail: { dateStr: targetDate } }));
        });
      });
    }

    // Staff Vault completeness banner
    const banner = document.getElementById('staffVaultAlertBanner');
    const bannerText = document.getElementById('staffVaultAlertText');
    if (banner && bannerText) {
      const incomplete = (store.employees || []).filter(
        e => e.status === 'ACTIVE' && (!e.idNumber || !(Number(e.rate) > 0) || e.dept === 'UNASSIGNED')
      );
      if (incomplete.length > 0) {
        banner.classList.remove('hidden');
        bannerText.textContent = `${incomplete.length} active employee profile(s) are missing an SA ID/Passport, Department, or Hourly/Monthly Rate in Tab 3 (Staff & Rates Vault).`;
      } else {
        banner.classList.add('hidden');
      }
    }
  }

  function syncTopControls() {
    const storeSel = document.getElementById('storeSelect');
    if (storeSel) {
      storeSel.innerHTML = appState.storesMeta
        .map(m => `<option value="${escapeHtml(m.id)}" ${m.id === appState.activeStoreId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
        .join('');
    }
    const wkInp = document.getElementById('activeWeekInput');
    if (wkInp && wkInp.value !== appState.activeWeekStart) {
      wkInp.value = appState.activeWeekStart;
    }
    const moInp = document.getElementById('activeMonthInput');
    if (moInp && moInp.value !== appState.activePayrollMonth) {
      moInp.value = appState.activePayrollMonth;
    }
    renderTopStatusStrip();
  }

  function switchTab(tabId) {
    document.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== tabId);
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
  }

  function initStoreUi() {
    loadState();
    syncTopControls();

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });
    document.querySelectorAll('[data-jump-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-jump-tab')));
    });

    document.getElementById('storeSelect')?.addEventListener('change', e => {
      appState.activeStoreId = e.target.value;
      saveState();
    });

    document.getElementById('btnAddStore')?.addEventListener('click', () => {
      const name = prompt('Enter new restaurant / branch name:');
      if (!name || !name.trim()) return;
      const code = prompt('Enter short 3–4 letter branch code (e.g. SAB, TDK):', name.trim().slice(0, 3).toUpperCase()) || 'BRN';
      const id = generateId('store');
      appState.storesMeta.push(normalizeStoreMeta({
        id,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        location: 'South Africa'
      }));
      appState.stores[id] = createEmptyStoreData();
      appState.activeStoreId = id;
      syncTopControls();
      saveState();
      showToast(`Added branch: ${name.trim()}`, 'success');
    });

    document.getElementById('activeWeekInput')?.addEventListener('change', e => {
      if (!e.target.value) return;
      appState.activeWeekStart = getMondayOfWeek(e.target.value);
      appState.activePayrollMonth = appState.activeWeekStart.slice(0, 7);
      syncTopControls();
      saveState();
    });

    document.getElementById('btnPrevWeek')?.addEventListener('click', () => {
      appState.activeWeekStart = addDaysISO(appState.activeWeekStart, -7);
      appState.activePayrollMonth = appState.activeWeekStart.slice(0, 7);
      syncTopControls();
      saveState();
    });

    document.getElementById('btnNextWeek')?.addEventListener('click', () => {
      appState.activeWeekStart = addDaysISO(appState.activeWeekStart, 7);
      appState.activePayrollMonth = appState.activeWeekStart.slice(0, 7);
      syncTopControls();
      saveState();
    });

    document.getElementById('btnTodayWeek')?.addEventListener('click', () => {
      const today = todayISO();
      appState.activeWeekStart = getMondayOfWeek(today);
      appState.activePayrollMonth = today.slice(0, 7);
      syncTopControls();
      saveState();
    });

    document.getElementById('activeMonthInput')?.addEventListener('change', e => {
      if (!e.target.value) return;
      appState.activePayrollMonth = e.target.value.slice(0, 7);
      syncTopControls();
      saveState();
    });

    document.getElementById('btnBackupJson')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Hospitality_Payroll_Backup_${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Downloaded full JSON backup.', 'success');
    });

    const restoreInp = document.getElementById('restoreJsonInput');
    document.getElementById('btnRestoreJson')?.addEventListener('click', () => {
      if (restoreInp) {
        restoreInp.value = '';
        restoreInp.click();
      }
    });
    restoreInp?.addEventListener('change', async e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        appState = migrateAndHydrateState(parsed);
        syncTopControls();
        saveState();
        showToast('Restored payroll backup successfully.', 'success');
      } catch (err) {
        showToast(`Invalid JSON backup file: ${err.message || err}`, 'error');
      }
    });
  }

  global.PayrollStore = {
    DEPARTMENT_OPTIONS,
    normalizeDeptCode,
    getDeptLabel,
    getPnlDeptGroup,
    isManagerRole,
    isTaxiEligibleEmployee,
    SA_PUBLIC_HOLIDAYS,
    escapeHtml,
    formatZar,
    generateId,
    todayISO,
    parseISODate,
    formatISODate,
    addDaysISO,
    countInclusiveDays,
    normalizeLeaveRecord,
    getLeaveHoursForDate,
    getMondayOfWeek,
    getSundayOfWeek,
    getWeeksForMonth,
    getLastFridayOfMonth,
    isPublicHoliday,
    extractDobAndAgeFromSaId,
    normalizeStoreMeta,
    normalizeEmployee,
    normalizeShiftEntry,
    getState,
    getActiveStore,
    getActiveStoreMeta,
    updateActiveStoreMeta,
    saveState,
    emitDayLocked,
    showToast
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStoreUi);
  } else {
    initStoreUi();
  }
})(window);
