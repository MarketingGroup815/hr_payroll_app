/* ============================================================================
   FILE 2 OF 6: store-data.js
   Multi-Store State Management, Employee Master Vault, Cycle/Date Helpers,
   Compliance Scanner, & JSON Backup/Restore
   ============================================================================ */
(function () {
  'use strict';

  var STORAGE_KEY = 'hospitality_hr_payroll_suite_v1';

  // South African National Public Holidays (2026 & 2027) for automatic 2.0x detection
  var DEFAULT_SA_PUBLIC_HOLIDAYS = [
    '2026-01-01', // New Year's Day
    '2026-03-21', // Human Rights Day
    '2026-04-03', // Good Friday
    '2026-04-06', // Family Day
    '2026-04-27', // Freedom Day
    '2026-05-01', // Workers' Day
    '2026-06-16', // Youth Day
    '2026-08-09', // National Women's Day
    '2026-08-10', // Public Holiday (Women's Day observed)
    '2026-09-24', // Heritage Day
    '2026-12-16', // Day of Reconciliation
    '2026-12-25', // Christmas Day
    '2026-12-26', // Day of Goodwill
    '2027-01-01', // New Year's Day
    '2027-03-21', // Human Rights Day
    '2027-03-22', // Public Holiday (Human Rights Day observed)
    '2027-03-26', // Good Friday
    '2027-03-29', // Family Day
    '2027-04-27', // Freedom Day
    '2027-05-01'  // Workers' Day
  ];

  // Sabino Canyon Spur baseline roster (matches Weekly Hourly, Weekly Fixed & Monthly Salaried structures)
  function buildSpurDefaultEmployees() {
    return [
      {
        id: 'emp_spur_01',
        pilotNumber: '1',
        fullName: 'Andiswa Mkhize',
        pdfAlias: 'Andiswa',
        idNumber: '9004120842081',
        permitExpiry: '',
        startDate: '2023-03-01',
        jobTitle: 'Floor Manager',
        dept: 'MANAGER_FOH',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: 'Monthly salaried manager — paid last Friday'
      },
      {
        id: 'emp_spur_02',
        pilotNumber: '2',
        fullName: 'Carel van der Merwe',
        pdfAlias: 'Carel',
        idNumber: '8809155123084',
        permitExpiry: '',
        startDate: '2022-11-01',
        jobTitle: 'Kitchen Manager',
        dept: 'MANAGER_BOH',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: 'Monthly salaried manager — paid last Friday'
      },
      {
        id: 'emp_spur_03',
        pilotNumber: '3',
        fullName: 'Margareth Ndlovu',
        pdfAlias: 'Margareth',
        idNumber: '8506200451089',
        permitExpiry: '',
        startDate: '2023-06-15',
        jobTitle: 'Duty Manager',
        dept: 'MANAGER_SPLIT',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: 'Monthly salaried manager — paid last Friday'
      },
      {
        id: 'emp_spur_04',
        pilotNumber: '4',
        fullName: 'Vusumuzi Dlamini',
        pdfAlias: 'Vusumuzi',
        idNumber: '9102185674082',
        permitExpiry: '',
        startDate: '2024-02-01',
        jobTitle: 'Shift Manager',
        dept: 'MANAGER_FOH',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: 'Monthly salaried manager — paid last Friday'
      },
      {
        id: 'emp_spur_05',
        pilotNumber: '5',
        fullName: 'Mthokozisi Khumalo',
        pdfAlias: 'Mthokozisi',
        idNumber: '9208115432087',
        permitExpiry: '',
        startDate: '2023-08-01',
        jobTitle: 'Head Griller',
        dept: 'BOH',
        payType: 'WEEKLY_FIXED',
        rate: 1850.00,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Weekly set rate + Leave + Night Shift'
      },
      {
        id: 'emp_spur_06',
        pilotNumber: '6',
        fullName: 'Phumla Tyesi',
        pdfAlias: 'Phumla Tyesi',
        idNumber: '8911030321085',
        permitExpiry: '',
        startDate: '2023-09-10',
        jobTitle: 'Senior Kitchen Lead',
        dept: 'BOH',
        payType: 'WEEKLY_FIXED',
        rate: 1750.00,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Weekly set rate'
      },
      {
        id: 'emp_spur_07',
        pilotNumber: '7',
        fullName: 'John Wynand',
        pdfAlias: 'John Wynand',
        idNumber: '8705145098083',
        permitExpiry: '',
        startDate: '2024-01-15',
        jobTitle: 'Kitchen Supervisor',
        dept: 'BOH',
        payType: 'WEEKLY_FIXED',
        rate: 1700.00,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Weekly set rate'
      },
      {
        id: 'emp_spur_08',
        pilotNumber: '8',
        fullName: 'Busisiwe Jacobs',
        pdfAlias: 'Busisiwe',
        idNumber: '9503220789081',
        permitExpiry: '',
        startDate: '2024-04-01',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_spur_09',
        pilotNumber: '9',
        fullName: 'Lisa Petersen',
        pdfAlias: 'Lisa',
        idNumber: '9708190412086',
        permitExpiry: '',
        startDate: '2024-05-12',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_spur_10',
        pilotNumber: '10',
        fullName: 'Anicia September',
        pdfAlias: 'Anicia September',
        idNumber: '9601150567088',
        permitExpiry: '',
        startDate: '2024-07-01',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_spur_11',
        pilotNumber: '11',
        fullName: 'Jayden Swartz',
        pdfAlias: 'Jayden Swartz',
        idNumber: '0104255234080',
        permitExpiry: '',
        startDate: '2025-02-01',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_spur_12',
        pilotNumber: '12',
        fullName: 'Lucia Mudukuti',
        pdfAlias: 'Lucia Mudukuti',
        idNumber: 'FN9845123',
        permitExpiry: '2027-02-28',
        startDate: '2024-09-01',
        jobTitle: 'Sculler / Kitchen',
        dept: 'BOH',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Asylum/Work Permit — track expiry'
      },
      {
        id: 'emp_spur_13',
        pilotNumber: '13',
        fullName: 'Thandiwe Booysen',
        pdfAlias: 'Thandiwe',
        idNumber: '9812040654082',
        permitExpiry: '',
        startDate: '2025-03-10',
        jobTitle: 'Child Minder',
        dept: 'CHILD_MINDER',
        payType: 'WEEKLY_HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Routes to BOH P&L totals'
      }
    ];
  }

  function createEmptyStore(id, name, seedEmployees) {
    return {
      id: id,
      name: name,
      uifRef: '',
      payeRef: '',
      sdlEnabled: true,
      employees: seedEmployees || [],
      // dailyLogs[YYYY-MM-DD] = { dateStr, locked, entries: [ { empId, pilotNumber, pdfName, punches, rawMins, breakMins, breakDedMins, finalMins, finalDec, lateShift, taxiPaid, nsoFlag, notes } ] }
      dailyLogs: {},
      // weeklyAdjustments["YYYY-MM-DD__empId"] = { incentive: 0, overrideNormal: null, overrideSun: null, overrideOt: null, overridePh: null }
      weeklyAdjustments: {},
      // monthlyAdjustments["YYYY-MM__empId"] = { incentive: 0, mealOverride: null, manualHours: null }
      monthlyAdjustments: {},
      breakages: [],
      uniforms: [],
      loans: [],
      leaves: [],
      publicHolidays: DEFAULT_SA_PUBLIC_HOLIDAYS.slice()
    };
  }

  function createDefaultState() {
    return {
      version: 1,
      activeStoreId: 'spur_sabino',
      activeWeekStart: '2026-11-30', // Monday
      activeMonth: '2026-12',
      stores: {
        spur_sabino: createEmptyStore('spur_sabino', 'Sabino Canyon Spur', buildSpurDefaultEmployees()),
        kauai_store: createEmptyStore('kauai_store', 'Kauai (From 01 Mar)', [])
      }
    };
  }

  // ==========================================================================
  // DATE & CYCLE UTILITIES (Mon-Sun Weekly, Last Friday Monthly)
  // ==========================================================================
  function parseISODate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    var parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1;
    var d = parseInt(parts[2], 10);
    var dt = new Date(Date.UTC(y, m, d));
    return isNaN(dt.getTime()) ? null : dt;
  }

  function formatISODate(dt) {
    var y = dt.getUTCFullYear();
    var m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    var d = String(dt.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDaysISO(dateStr, days) {
    var dt = parseISODate(dateStr);
    if (!dt) return dateStr;
    dt.setUTCDate(dt.getUTCDate() + days);
    return formatISODate(dt);
  }

  // Snap any date to Monday of that Mon-Sun cycle
  function getMondayOfDate(dateStr) {
    var dt = parseISODate(dateStr);
    if (!dt) return '2026-11-30';
    var day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
    var diff = day === 0 ? -6 : 1 - day;
    dt.setUTCDate(dt.getUTCDate() + diff);
    return formatISODate(dt);
  }

  function formatShortDisplayDate(dateStr) {
    var dt = parseISODate(dateStr);
    if (!dt) return dateStr;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return days[dt.getUTCDay()] + ' ' + String(dt.getUTCDate()).padStart(2, '0') + ' ' + months[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear();
  }

  function getWeekDates(mondayStr, publicHolidays) {
    var mon = getMondayOfDate(mondayStr);
    var phList = publicHolidays || DEFAULT_SA_PUBLIC_HOLIDAYS;
    var dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var result = [];
    for (var i = 0; i < 7; i++) {
      var dStr = addDaysISO(mon, i);
      var dt = parseISODate(dStr);
      var dd = String(dt.getUTCDate()).padStart(2, '0');
      var mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      result.push({
        index: i,
        dateStr: dStr,
        dayShort: dayNames[i],
        shortDate: dd + '/' + mm,
        isSunday: i === 6,
        isPublicHoliday: phList.indexOf(dStr) !== -1
      });
    }
    return result;
  }

  // Monthly payday is strictly the last Friday of the selected YYYY-MM
  function getLastFridayOfMonth(ymStr) {
    if (!ymStr || ymStr.indexOf('-') === -1) ymStr = '2026-12';
    var parts = ymStr.split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10); // 1-12
    // Day 0 of next month is last day of current month
    var lastDay = new Date(Date.UTC(y, m, 0));
    var dow = lastDay.getUTCDay(); // 5 = Friday
    var back = (dow >= 5) ? (dow - 5) : (dow + 2);
    lastDay.setUTCDate(lastDay.getUTCDate() - back);
    var iso = formatISODate(lastDay);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return {
      dateStr: iso,
      label: 'Fri ' + String(lastDay.getUTCDate()).padStart(2, '0') + ' ' + months[lastDay.getUTCMonth()] + ' ' + y
    };
  }

  function formatCurrency(val) {
    var num = Number(val) || 0;
    var sign = num < 0 ? '-' : '';
    var abs = Math.abs(num).toFixed(2);
    var parts = abs.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + 'R ' + parts.join('.');
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ==========================================================================
  // PERSISTENCE & SCHEMA MIGRATION
  // ==========================================================================
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        var fresh = createDefaultState();
        saveState(fresh);
        return fresh;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.stores) {
        return createDefaultState();
      }
      if (!parsed.stores.spur_sabino) {
        parsed.stores.spur_sabino = createEmptyStore('spur_sabino', 'Sabino Canyon Spur', buildSpurDefaultEmployees());
      }
      if (!parsed.stores.kauai_store) {
        parsed.stores.kauai_store = createEmptyStore('kauai_store', 'Kauai (From 01 Mar)', []);
      }
      if (!parsed.activeStoreId || !parsed.stores[parsed.activeStoreId]) {
        parsed.activeStoreId = 'spur_sabino';
      }
      parsed.activeWeekStart = getMondayOfDate(parsed.activeWeekStart || '2026-11-30');
      if (!parsed.activeMonth) parsed.activeMonth = '2026-12';

      Object.keys(parsed.stores).forEach(function (k) {
        var st = parsed.stores[k];
        st.employees = Array.isArray(st.employees) ? st.employees : [];
        st.dailyLogs = st.dailyLogs && typeof st.dailyLogs === 'object' ? st.dailyLogs : {};
        st.weeklyAdjustments = st.weeklyAdjustments && typeof st.weeklyAdjustments === 'object' ? st.weeklyAdjustments : {};
        st.monthlyAdjustments = st.monthlyAdjustments && typeof st.monthlyAdjustments === 'object' ? st.monthlyAdjustments : {};
        st.breakages = Array.isArray(st.breakages) ? st.breakages : [];
        st.uniforms = Array.isArray(st.uniforms) ? st.uniforms : [];
        st.loans = Array.isArray(st.loans) ? st.loans : [];
        st.leaves = Array.isArray(st.leaves) ? st.leaves : [];
        st.publicHolidays = Array.isArray(st.publicHolidays) ? st.publicHolidays : DEFAULT_SA_PUBLIC_HOLIDAYS.slice();
      });

      return parsed;
    } catch (err) {
      console.error('Failed to load state from localStorage:', err);
      return createDefaultState();
    }
  }

  function saveState(targetState) {
    var st = targetState || HRPApp.state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (err) {
      toast('Warning: Browser storage quota reached. Download a JSON backup immediately.', 'error');
    }
  }

  // ==========================================================================
  // EVENT BUS & TOAST HELPER
  // ==========================================================================
  var listeners = {};

  function on(eventName, fn) {
    if (!listeners[eventName]) listeners[eventName] = [];
    listeners[eventName].push(fn);
  }

  function emit(eventName, payload) {
    var list = listeners[eventName] || [];
    list.forEach(function (fn) {
      try {
        fn(payload);
      } catch (e) {
        console.error('Event listener error for ' + eventName + ':', e);
      }
    });
  }

  var toastTimer = null;
  function toast(msg, type) {
    var el = document.getElementById('globalToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden', 'bg-slate-900', 'bg-emerald-800', 'bg-rose-800', 'bg-amber-700');
    if (type === 'error') el.classList.add('bg-rose-800');
    else if (type === 'warn') el.classList.add('bg-amber-700');
    else if (type === 'success') el.classList.add('bg-emerald-800');
    else el.classList.add('bg-slate-900');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, 3800);
  }

  // ==========================================================================
  // EMPLOYEE MATCHING (Pilot # First, Then PDF Alias / Surname)
  // ==========================================================================
  function normalizeNameTokens(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(function (t) { return t.length > 1; });
  }

  function matchEmployee(store, pilotNumber, pdfName) {
    var emps = (store && store.employees) || [];
    var pNum = String(pilotNumber || '').trim();
    var pNameClean = String(pdfName || '').trim().toLowerCase();

    // 1. Match by Pilot Empl Number (Active first, then any)
    if (pNum) {
      var byNumActive = emps.find(function (e) {
        return e.status === 'ACTIVE' && String(e.pilotNumber || '').trim() === pNum;
      });
      if (byNumActive) return byNumActive;

      var byNumAny = emps.find(function (e) {
        return String(e.pilotNumber || '').trim() === pNum;
      });
      if (byNumAny) return byNumAny;
    }

    if (!pNameClean) return null;

    // 2. Exact match on pdfAlias or fullName
    var exact = emps.find(function (e) {
      return String(e.pdfAlias || '').trim().toLowerCase() === pNameClean ||
             String(e.fullName || '').trim().toLowerCase() === pNameClean;
    });
    if (exact) return exact;

    // 3. Token overlap (handles "September, Anicia" vs "Anicia September" or first-name aliases like "Busisiwe")
    var pdfTokens = normalizeNameTokens(pdfName);
    if (pdfTokens.length === 0) return null;

    var bestMatch = null;
    var bestScore = 0;
    emps.forEach(function (e) {
      var candidateTokens = normalizeNameTokens((e.pdfAlias || '') + ' ' + (e.fullName || ''));
      var overlap = 0;
      pdfTokens.forEach(function (t) {
        if (candidateTokens.indexOf(t) !== -1) overlap++;
      });
      if (overlap > bestScore) {
        bestScore = overlap;
        bestMatch = e;
      }
    });

    return bestScore > 0 ? bestMatch : null;
  }

  // ==========================================================================
  // COMPLIANCE SCANNER (Permits/Waivers Expiring <= 60 Days, Missing IDs, >11h/55h)
  // ==========================================================================
  function evaluateComplianceAlerts() {
    var store = getActiveStore();
    var alerts = [];
    var today = new Date();
    var todayUTC = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    var sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;

    store.employees.forEach(function (emp) {
      if (emp.status !== 'ACTIVE') return;
      if (!emp.idNumber || String(emp.idNumber).trim().length < 6) {
        alerts.push({
          level: 'WARN',
          message: emp.fullName + ': Missing valid SA ID / Passport number (required for uFiling).'
        });
      }
      if (emp.permitExpiry) {
        var expDt = parseISODate(emp.permitExpiry);
        if (expDt) {
          var diff = expDt.getTime() - todayUTC;
          if (diff < 0) {
            alerts.push({
              level: 'CRITICAL',
              message: emp.fullName + ': Work Permit / Waiver EXPIRED on ' + emp.permitExpiry + '!'
            });
          } else if (diff <= sixtyDaysMs) {
            var daysLeft = Math.ceil(diff / (24 * 60 * 60 * 1000));
            alerts.push({
              level: 'WARN',
              message: emp.fullName + ': Work Permit / Waiver expires in ' + daysLeft + ' days (' + emp.permitExpiry + ').'
            });
          }
        }
      }
    });

    // Check active week shifts > 11h or weekly > 55h
    var weekDays = getWeekDates(HRPApp.state.activeWeekStart, store.publicHolidays);
    var weeklyMinsByEmp = {};
    weekDays.forEach(function (wd) {
      var log = store.dailyLogs[wd.dateStr];
      if (!log || !Array.isArray(log.entries)) return;
      log.entries.forEach(function (entry) {
        if (!entry.empId || entry.nsoFlag) return;
        var mins = Number(entry.finalMins) || 0;
        weeklyMinsByEmp[entry.empId] = (weeklyMinsByEmp[entry.empId] || 0) + mins;
        if (mins > 11 * 60) {
          var empObj = store.employees.find(function (e) { return e.id === entry.empId; });
          var label = empObj ? empObj.fullName : entry.pdfName;
          alerts.push({
            level: 'WARN',
            message: label + ' worked ' + (mins / 60).toFixed(2) + 'h on ' + wd.dayShort + ' ' + wd.shortDate + ' (>11h daily BCEA limit).'
          });
        }
      });
    });

    Object.keys(weeklyMinsByEmp).forEach(function (empId) {
      if (weeklyMinsByEmp[empId] > 55 * 60) {
        var empObj = store.employees.find(function (e) { return e.id === empId; });
        if (empObj) {
          alerts.push({
            level: 'CRITICAL',
            message: empObj.fullName + ' logged ' + (weeklyMinsByEmp[empId] / 60).toFixed(2) + 'h this week (>55h weekly BCEA cap).'
          });
        }
      }
    });

    var badge = document.getElementById('complianceAlertBadge');
    if (badge) {
      badge.textContent = alerts.length + (alerts.length === 1 ? ' Compliance Alert' : ' Compliance Alerts');
      badge.classList.remove('bg-amber-600', 'bg-rose-700', 'bg-emerald-700');
      if (alerts.some(function (a) { return a.level === 'CRITICAL'; })) {
        badge.classList.add('bg-rose-700');
      } else if (alerts.length > 0) {
        badge.classList.add('bg-amber-600');
      } else {
        badge.classList.add('bg-emerald-700');
      }
    }

    var banner = document.getElementById('permitWarningBanner');
    if (banner) {
      if (alerts.length === 0) {
        banner.classList.add('hidden');
        banner.innerHTML = '';
      } else {
        banner.classList.remove('hidden');
        banner.innerHTML = '<div class="font-bold mb-1">Active HR &amp; BCEA Compliance Alerts (' + alerts.length + '):</div>' +
          '<ul class="list-disc pl-5 space-y-0.5">' +
          alerts.map(function (a) { return '<li>' + escapeHtml(a.message) + '</li>'; }).join('') +
          '</ul>';
      }
    }

    return alerts;
  }

  // ==========================================================================
  // UI RENDERING: HEADER CYCLES, LOCKED DAYS STRIP, & EMPLOYEE VAULT
  // ==========================================================================
  function getActiveStore() {
    return HRPApp.state.stores[HRPApp.state.activeStoreId];
  }

  function updateCycleLabels() {
    var mon = getMondayOfDate(HRPApp.state.activeWeekStart);
    HRPApp.state.activeWeekStart = mon;
    var sun = addDaysISO(mon, 6);

    var weekInput = document.getElementById('activeWeekStart');
    if (weekInput && weekInput.value !== mon) weekInput.value = mon;

    var weekEndLabel = document.getElementById('activeWeekEndLabel');
    if (weekEndLabel) weekEndLabel.textContent = '→ ' + formatShortDisplayDate(sun);

    var monthInput = document.getElementById('activeMonthInput');
    if (monthInput && monthInput.value !== HRPApp.state.activeMonth) {
      monthInput.value = HRPApp.state.activeMonth;
    }

    var lastFri = getLastFridayOfMonth(HRPApp.state.activeMonth);
    var friLabel = document.getElementById('lastFridayLabel');
    if (friLabel) friLabel.textContent = 'Payday: ' + lastFri.label;

    renderLockedDaysStrip();
  }

  function renderLockedDaysStrip() {
    var container = document.getElementById('lockedDaysChips');
    if (!container) return;
    var store = getActiveStore();
    var weekDays = getWeekDates(HRPApp.state.activeWeekStart, store.publicHolidays);
    var shiftInput = document.getElementById('importShiftDate');
    var activeImportDate = shiftInput ? shiftInput.value : '';

    container.innerHTML = weekDays.map(function (wd) {
      var log = store.dailyLogs[wd.dateStr];
      var isLocked = log && log.locked;
      var count = log && Array.isArray(log.entries) ? log.entries.length : 0;
      var isSelected = wd.dateStr === activeImportDate;

      var cls = isLocked
        ? 'bg-emerald-100 text-emerald-900 border-emerald-400'
        : 'bg-slate-100 text-slate-600 border-slate-300';
      if (isSelected) cls += ' ring-2 ring-sky-600 font-bold';

      var statusText = isLocked ? ('Locked (' + count + ')') : 'Open';
      return '<button type="button" data-week-date="' + wd.dateStr + '" class="week-day-chip px-2 py-0.5 rounded border text-[11px] ' + cls + '">' +
        wd.dayShort + ' ' + wd.shortDate + ': ' + statusText +
        '</button>';
    }).join('');

    container.querySelectorAll('.week-day-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var d = chip.getAttribute('data-week-date');
        if (shiftInput) {
          shiftInput.value = d;
          renderLockedDaysStrip();
          emit('importDateSelected', d);
        }
      });
    });
  }

  function formatDeptBadge(dept) {
    var map = {
      BOH: '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">BOH</span>',
      FOH: '<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-semibold">FOH</span>',
      CHILD_MINDER: '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">Child Minder → BOH</span>',
      MANAGER_BOH: '<span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 font-semibold">Mgr (BOH)</span>',
      MANAGER_FOH: '<span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 font-semibold">Mgr (FOH)</span>',
      MANAGER_SPLIT: '<span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 font-semibold">Mgr (Split)</span>'
    };
    return map[dept] || escapeHtml(dept);
  }

  function formatPayTypeLabel(payType) {
    if (payType === 'WEEKLY_HOURLY') return 'Weekly Hourly';
    if (payType === 'WEEKLY_FIXED') return 'Weekly Fixed';
    if (payType === 'MONTHLY_SALARY') return 'Monthly Salary';
    return payType;
  }

  function renderEmployeeTable() {
    var tbody = document.getElementById('employeeTableBody');
    if (!tbody) return;

    var store = getActiveStore();
    var query = (document.getElementById('empSearchInput')?.value || '').trim().toLowerCase();
    var statusFilter = document.getElementById('empStatusFilter')?.value || 'ACTIVE';

    var today = new Date();
    var todayUTC = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    var sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;

    var filtered = store.employees.filter(function (emp) {
      if (statusFilter === 'ACTIVE' && emp.status !== 'ACTIVE') return false;
      if (statusFilter === 'EXPIRING') {
        if (!emp.permitExpiry) return false;
        var expDt = parseISODate(emp.permitExpiry);
        if (!expDt || (expDt.getTime() - todayUTC) > sixtyDaysMs) return false;
      }
      if (!query) return true;
      var hay = [emp.pilotNumber, emp.fullName, emp.pdfAlias, emp.idNumber, emp.jobTitle].join(' ').toLowerCase();
      return hay.indexOf(query) !== -1;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-slate-400">No employees match the current filter. Click "+ Add Employee" or load the Spur baseline roster.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (emp) {
      var permitBadge = '<span class="text-slate-400">—</span>';
      if (emp.permitExpiry) {
        var expDt = parseISODate(emp.permitExpiry);
        var isExpired = expDt && expDt.getTime() < todayUTC;
        var isSoon = expDt && !isExpired && (expDt.getTime() - todayUTC) <= sixtyDaysMs;
        var pCls = isExpired ? 'bg-rose-100 text-rose-800 font-bold' : (isSoon ? 'bg-amber-100 text-amber-900 font-semibold' : 'text-slate-700');
        permitBadge = '<span class="px-1.5 py-0.5 rounded ' + pCls + '">' + escapeHtml(emp.permitExpiry) + '</span>';
      }

      var statusBadge = emp.status === 'ACTIVE'
        ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">Active</span>'
        : '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">Resigned</span>';

      var rateSuffix = emp.payType === 'WEEKLY_HOURLY' ? '/hr' : (emp.payType === 'WEEKLY_FIXED' ? '/wk' : '/mo');

      return '<tr class="hover:bg-slate-50">' +
        '<td class="p-2.5 font-mono font-semibold text-slate-700">' + escapeHtml(emp.pilotNumber || '—') + '</td>' +
        '<td class="p-2.5 font-semibold text-slate-900">' + escapeHtml(emp.fullName) + '</td>' +
        '<td class="p-2.5 text-slate-600">' + escapeHtml(emp.pdfAlias || '—') + '</td>' +
        '<td class="p-2.5 font-mono text-slate-700">' + escapeHtml(emp.idNumber) + '</td>' +
        '<td class="p-2.5">' + permitBadge + '</td>' +
        '<td class="p-2.5 text-slate-600">' + escapeHtml(emp.startDate) + '</td>' +
        '<td class="p-2.5 text-slate-800">' + escapeHtml(emp.jobTitle) + '</td>' +
        '<td class="p-2.5">' + formatDeptBadge(emp.dept) + '</td>' +
        '<td class="p-2.5 text-slate-700">' + formatPayTypeLabel(emp.payType) + '</td>' +
        '<td class="p-2.5 text-right font-semibold text-slate-900">' + formatCurrency(emp.rate) + '<span class="text-[10px] text-slate-400">' + rateSuffix + '</span></td>' +
        '<td class="p-2.5 text-center">' + (emp.taxiEligible ? '<span class="text-emerald-700 font-bold">Yes</span>' : '<span class="text-slate-400">No</span>') + '</td>' +
        '<td class="p-2.5 text-center">' + statusBadge + '</td>' +
        '<td class="p-2.5 text-right whitespace-nowrap space-x-1">' +
          '<button type="button" data-edit-emp="' + emp.id + '" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold">Edit</button>' +
          '<button type="button" data-del-emp="' + emp.id + '" class="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Del</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-edit-emp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openEmployeeModal(btn.getAttribute('data-edit-emp'));
      });
    });

    tbody.querySelectorAll('[data-del-emp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-emp');
        var emp = store.employees.find(function (e) { return e.id === id; });
        if (!emp) return;
        if (!window.confirm('Delete ' + emp.fullName + ' from ' + store.name + '? (Tip: Set Status to Resigned instead if they have historical pay runs.)')) return;
        store.employees = store.employees.filter(function (e) { return e.id !== id; });
        saveState();
        refreshAllCoreUI();
        toast('Employee removed.', 'warn');
      });
    });
  }

  function refreshEmployeeSelects() {
    var store = getActiveStore();
    var activeEmps = store.employees.filter(function (e) { return e.status === 'ACTIVE'; });
    var optionsHtml = activeEmps.length === 0
      ? '<option value="">No active staff in store</option>'
      : activeEmps.map(function (e) {
          return '<option value="' + e.id + '">' + escapeHtml(e.fullName) + ' (' + escapeHtml(e.jobTitle) + ')</option>';
        }).join('');

    ['brkEmpSelect', 'uniEmpSelect', 'loanEmpSelect', 'lvEmpSelect'].forEach(function (selId) {
      var sel = document.getElementById(selId);
      if (sel) sel.innerHTML = optionsHtml;
    });
  }

  // ==========================================================================
  // EMPLOYEE MODAL HANDLERS
  // ==========================================================================
  function openEmployeeModal(empId) {
    var modal = document.getElementById('employeeModal');
    var form = document.getElementById('employeeForm');
    if (!modal || !form) return;
    form.reset();

    var store = getActiveStore();
    var emp = empId ? store.employees.find(function (e) { return e.id === empId; }) : null;

    document.getElementById('employeeModalTitle').textContent = emp ? ('Edit Employee: ' + emp.fullName) : ('Add Employee — ' + store.name);
    document.getElementById('empInternalId').value = emp ? emp.id : '';
    document.getElementById('empPilotNumber').value = emp ? (emp.pilotNumber || '') : '';
    document.getElementById('empFullName').value = emp ? emp.fullName : '';
    document.getElementById('empPdfAlias').value = emp ? (emp.pdfAlias || '') : '';
    document.getElementById('empIdNumber').value = emp ? emp.idNumber : '';
    document.getElementById('empPermitExpiry').value = emp ? (emp.permitExpiry || '') : '';
    document.getElementById('empStartDate').value = emp ? emp.startDate : HRPApp.state.activeWeekStart;
    document.getElementById('empJobTitle').value = emp ? emp.jobTitle : '';
    document.getElementById('empDept').value = emp ? emp.dept : 'FOH';
    document.getElementById('empPayType').value = emp ? emp.payType : 'WEEKLY_HOURLY';
    document.getElementById('empRate').value = emp ? emp.rate : 30.23;
    document.getElementById('empMonthlyMeal').value = emp ? (emp.monthlyMeal || 0) : 0;
    document.getElementById('empTaxiEligible').checked = emp ? Boolean(emp.taxiEligible) : true;
    document.getElementById('empStatus').value = emp ? emp.status : 'ACTIVE';
    document.getElementById('empNotes').value = emp ? (emp.notes || '') : '';

    modal.classList.remove('hidden');
  }

  function closeEmployeeModal() {
    var modal = document.getElementById('employeeModal');
    if (modal) modal.classList.add('hidden');
  }

  function handleEmployeeFormSubmit(e) {
    e.preventDefault();
    var store = getActiveStore();
    var existingId = document.getElementById('empInternalId').value.trim();

    var record = {
      id: existingId || ('emp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
      pilotNumber: document.getElementById('empPilotNumber').value.trim(),
      fullName: document.getElementById('empFullName').value.trim(),
      pdfAlias: document.getElementById('empPdfAlias').value.trim() || document.getElementById('empFullName').value.trim(),
      idNumber: document.getElementById('empIdNumber').value.trim(),
      permitExpiry: document.getElementById('empPermitExpiry').value.trim(),
      startDate: document.getElementById('empStartDate').value,
      jobTitle: document.getElementById('empJobTitle').value.trim(),
      dept: document.getElementById('empDept').value,
      payType: document.getElementById('empPayType').value,
      rate: parseFloat(document.getElementById('empRate').value) || 0,
      monthlyMeal: parseFloat(document.getElementById('empMonthlyMeal').value) || 0,
      taxiEligible: document.getElementById('empTaxiEligible').checked,
      status: document.getElementById('empStatus').value,
      notes: document.getElementById('empNotes').value.trim()
    };

    if (existingId) {
      var idx = store.employees.findIndex(function (item) { return item.id === existingId; });
      if (idx !== -1) store.employees[idx] = record;
    } else {
      store.employees.push(record);
    }

    saveState();
    closeEmployeeModal();
    refreshAllCoreUI();
    toast('Saved employee: ' + record.fullName, 'success');
  }

  // ==========================================================================
  // JSON BACKUP & RESTORE
  // ==========================================================================
  function downloadFullBackup() {
    var payload = JSON.stringify(HRPApp.state, null, 2);
    var blob = new Blob([payload], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'HR_Payroll_Suite_Backup_' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Full JSON backup downloaded.', 'success');
  }

  function handleRestoreFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) {
      try {
        var imported = JSON.parse(ev.target.result);
        if (!imported || !imported.stores) {
          toast('Invalid backup file format.', 'error');
          return;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
        HRPApp.state = loadState();
        syncHeaderInputsFromState();
        refreshAllCoreUI();
        toast('Backup restored successfully.', 'success');
      } catch (err) {
        toast('Error parsing JSON backup: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  function syncHeaderInputsFromState() {
    var storeSel = document.getElementById('storeSelector');
    if (storeSel) storeSel.value = HRPApp.state.activeStoreId;

    var weekInput = document.getElementById('activeWeekStart');
    if (weekInput) weekInput.value = HRPApp.state.activeWeekStart;

    var monthInput = document.getElementById('activeMonthInput');
    if (monthInput) monthInput.value = HRPApp.state.activeMonth;

    var store = getActiveStore();
    var sdlBox = document.getElementById('sdlToggleCheckbox');
    if (sdlBox && store) sdlBox.checked = Boolean(store.sdlEnabled);
  }

  function refreshAllCoreUI() {
    updateCycleLabels();
    renderEmployeeTable();
    refreshEmployeeSelects();
    evaluateComplianceAlerts();
    emit('stateChanged', HRPApp.state);
  }

  // ==========================================================================
  // INITIALIZE GLOBAL NAMESPACE & BIND DOM CONTROLS
  // ==========================================================================
  var HRPApp = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_SA_PUBLIC_HOLIDAYS: DEFAULT_SA_PUBLIC_HOLIDAYS,
    state: loadState(),
    getActiveStore: getActiveStore,
    saveState: saveState,
    on: on,
    emit: emit,
    toast: toast,
    parseISODate: parseISODate,
    formatISODate: formatISODate,
    addDaysISO: addDaysISO,
    getMondayOfDate: getMondayOfDate,
    formatShortDisplayDate: formatShortDisplayDate,
    getWeekDates: getWeekDates,
    getLastFridayOfMonth: getLastFridayOfMonth,
    formatCurrency: formatCurrency,
    escapeHtml: escapeHtml,
    matchEmployee: matchEmployee,
    evaluateComplianceAlerts: evaluateComplianceAlerts,
    renderLockedDaysStrip: renderLockedDaysStrip,
    renderEmployeeTable: renderEmployeeTable,
    refreshEmployeeSelects: refreshEmployeeSelects,
    refreshAllCoreUI: refreshAllCoreUI
  };

  window.HRPApp = HRPApp;

  document.addEventListener('DOMContentLoaded', function () {
    syncHeaderInputsFromState();

    // Store selector
    var storeSel = document.getElementById('storeSelector');
    if (storeSel) {
      storeSel.addEventListener('change', function () {
        HRPApp.state.activeStoreId = storeSel.value;
        saveState();
        syncHeaderInputsFromState();
        refreshAllCoreUI();
        toast('Switched to ' + getActiveStore().name, 'info');
      });
    }

    // Active Week Monday selector (snaps any chosen date to Monday of that week)
    var weekInput = document.getElementById('activeWeekStart');
    if (weekInput) {
      weekInput.addEventListener('change', function () {
        var snapped = getMondayOfDate(weekInput.value);
        if (snapped !== weekInput.value) {
          toast('Snapped cycle start to Monday (' + snapped + ') for Mon–Sun week.', 'info');
        }
        HRPApp.state.activeWeekStart = snapped;
        var shiftInput = document.getElementById('importShiftDate');
        if (shiftInput) shiftInput.value = snapped;
        saveState();
        refreshAllCoreUI();
      });
    }

    // Active Month selector (computes last Friday payday)
    var monthInput = document.getElementById('activeMonthInput');
    if (monthInput) {
      monthInput.addEventListener('change', function () {
        HRPApp.state.activeMonth = monthInput.value || '2026-12';
        saveState();
        refreshAllCoreUI();
      });
    }

    // Shift date input in Panel 1
    var shiftInput = document.getElementById('importShiftDate');
    if (shiftInput) {
      shiftInput.addEventListener('change', function () {
        renderLockedDaysStrip();
        emit('importDateSelected', shiftInput.value);
      });
    }

    // Compliance alert badge jump
    var compBadge = document.getElementById('complianceAlertBadge');
    if (compBadge) {
      compBadge.addEventListener('click', function () {
        var empTabBtn = document.querySelector('.tab-btn[data-tab="panel-employees"]');
        if (empTabBtn) empTabBtn.click();
      });
    }

    // Employee Vault controls
    document.getElementById('btnAddEmployee')?.addEventListener('click', function () { openEmployeeModal(null); });
    document.getElementById('btnCloseEmployeeModal')?.addEventListener('click', closeEmployeeModal);
    document.getElementById('btnCancelEmployeeModal')?.addEventListener('click', closeEmployeeModal);
    document.getElementById('employeeForm')?.addEventListener('submit', handleEmployeeFormSubmit);
    document.getElementById('empSearchInput')?.addEventListener('input', renderEmployeeTable);
    document.getElementById('empStatusFilter')?.addEventListener('change', renderEmployeeTable);

    document.getElementById('btnLoadSpurSample')?.addEventListener('click', function () {
      var store = getActiveStore();
      if (store.employees.length > 0) {
        if (!window.confirm('Merge missing Sabino Canyon Spur baseline employees into ' + store.name + '? Existing staff will not be overwritten.')) return;
      }
      var samples = buildSpurDefaultEmployees();
      var added = 0;
      samples.forEach(function (s) {
        var exists = store.employees.some(function (e) {
          return String(e.pilotNumber) === String(s.pilotNumber) || e.fullName.toLowerCase() === s.fullName.toLowerCase();
        });
        if (!exists) {
          store.employees.push(s);
          added++;
        }
      });
      saveState();
      refreshAllCoreUI();
      toast('Added ' + added + ' Spur staff records.', 'success');
    });

    // Quick Backup / Restore
    document.getElementById('btnQuickBackup')?.addEventListener('click', downloadFullBackup);
    document.getElementById('btnQuickRestore')?.addEventListener('click', function () {
      document.getElementById('jsonRestoreInput')?.click();
    });
    document.getElementById('jsonRestoreInput')?.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        handleRestoreFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    // Default register form dates to active week start
    ['brkDate', 'uniDate', 'loanDate'].forEach(function (dId) {
      var el = document.getElementById(dId);
      if (el && !el.value) el.value = HRPApp.state.activeWeekStart;
    });

    refreshAllCoreUI();
  });
})();
