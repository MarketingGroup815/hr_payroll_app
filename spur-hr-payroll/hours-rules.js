/* ============================================================================
 * hours-rules.js
 * Weekly Mon-Sun Timesheet Ledger, Sectoral Determination 14 / BCEA Hours Split
 * (<=9h/day & <=45h/wk Ordinary, >9h/day or >45h/wk 1.5x OT, Sunday 1.5x),
 * Monthly Hours Aggregator for uFiling & Weekly Bonus/Deduction Adjustments
 * ============================================================================ */

(function (global) {
  'use strict';

  const DAILY_ORDINARY_CAP_MINS = 9 * 60;   // 9.00 hours (540 mins) Mon-Sat
  const WEEKLY_ORDINARY_CAP_MINS = 45 * 60; // 45.00 hours (2700 mins) Mon-Sat

  function round2(num) {
    return Math.round((Number(num) || 0) * 100) / 100;
  }

  /* --------------------------------------------------------------------------
   * 1. Weekly Adjustment Storage Helpers (Bonus / Deduction / Notes)
   * -------------------------------------------------------------------------- */
  function getWeeklyAdjustment(store, weekStartISO, empId) {
    if (!store || !store.weeklyAdjustments) {
      return { bonus: 0, deduction: 0, note: '' };
    }
    const nested = store.weeklyAdjustments[weekStartISO] && store.weeklyAdjustments[weekStartISO][empId];
    const flat = store.weeklyAdjustments[`${weekStartISO}__${empId}`];
    const src = nested || flat || {};
    return {
      bonus: Number(src.bonus || 0) || 0,
      deduction: Number(src.deduction || 0) || 0,
      note: String(src.note || '').trim()
    };
  }

  function setWeeklyAdjustment(store, weekStartISO, empId, patch) {
    if (!store.weeklyAdjustments) store.weeklyAdjustments = {};
    if (!store.weeklyAdjustments[weekStartISO]) store.weeklyAdjustments[weekStartISO] = {};
    const prev = getWeeklyAdjustment(store, weekStartISO, empId);
    store.weeklyAdjustments[weekStartISO][empId] = Object.assign({}, prev, patch);
  }

  /* --------------------------------------------------------------------------
   * 2. Core Weekly Timesheet Calculation (Mon-Sun Locked Shifts)
   * -------------------------------------------------------------------------- */
  function calculateWeeklyTimesheet(weekStartISO, storeOverride) {
    const store = storeOverride || PayrollStore.getActiveStore();
    const monISO = PayrollStore.getMondayOfWeek(weekStartISO || PayrollStore.getState().activeWeekStart);
    const sunISO = PayrollStore.getSundayOfWeek(monISO);
    const weekDays = PayrollStore.getWeekDates(monISO);

    let lockedCount = 0;
    weekDays.forEach(wd => {
      if (store.dailyLogs[wd.dateStr] && store.dailyLogs[wd.dateStr].locked) {
        lockedCount++;
      }
    });

    // Map employee IDs to bucketed daily shifts across Mon-Sun
    const empMap = new Map();

    // Seed all ACTIVE weekly employees + any employee who has a locked shift this week
    store.employees.forEach(emp => {
      const isWeekly = emp.payType === 'WEEKLY_HOURLY' || emp.payType === 'WEEKLY_FIXED';
      if (emp.status === 'ACTIVE' && isWeekly) {
        empMap.set(emp.id, emp);
      }
    });

    weekDays.forEach(wd => {
      const dayLog = store.dailyLogs[wd.dateStr];
      if (!dayLog || !dayLog.locked || !Array.isArray(dayLog.entries)) return;
      dayLog.entries.forEach(entry => {
        if (entry.employeeId) {
          const found = store.employees.find(e => e.id === entry.employeeId);
          if (found) empMap.set(found.id, found);
        }
      });
    });

    const rows = [];

    empMap.forEach(emp => {
      let monSatOrdCandidateMins = 0;
      let monSatDailyOtMins = 0;
      let sundayMins = 0;
      let taxiTrips = 0;
      let mealDays = 0;
      let nsoCount = 0;
      let over11Count = 0;

      const daily = weekDays.map(wd => {
        const dayLog = store.dailyLogs[wd.dateStr];
        const isLocked = Boolean(dayLog && dayLog.locked);

        if (!isLocked || !Array.isArray(dayLog.entries)) {
          return {
            dateStr: wd.dateStr,
            dayShort: wd.dayShort,
            isSunday: wd.isSunday,
            locked: false,
            mins: 0,
            hours: 0,
            taxi: false,
            nsoFlag: false,
            over11Alert: false
          };
        }

        const empEntries = dayLog.entries.filter(e => e.employeeId === emp.id);
        let dayMins = 0;
        let dayTaxi = false;
        let dayNso = false;
        let dayOver11 = false;

        empEntries.forEach(e => {
          const evaluated = global.PilotExtractor
            ? global.PilotExtractor.evaluateDailyShiftEntry(e, emp)
            : e;

          if (evaluated.nsoFlag) {
            dayNso = true;
            nsoCount++;
          } else {
            const mins = Math.max(0, Math.round(Number(evaluated.finalMins) || Math.round((Number(evaluated.decimalHours) || 0) * 60)));
            dayMins += mins;
            if (mins > 660) {
              dayOver11 = true;
              over11Count++;
            }
          }

          if (evaluated.taxi) {
            dayTaxi = true;
          }
        });

        if (dayTaxi && dayMins > 0) {
          taxiTrips += 1;
        }
        if (dayMins > 0) {
          mealDays += 1;
        }

        if (wd.isSunday) {
          sundayMins += dayMins;
        } else {
          const ordPart = Math.min(dayMins, DAILY_ORDINARY_CAP_MINS);
          const otPart = Math.max(0, dayMins - DAILY_ORDINARY_CAP_MINS);
          monSatOrdCandidateMins += ordPart;
          monSatDailyOtMins += otPart;
        }

        return {
          dateStr: wd.dateStr,
          dayShort: wd.dayShort,
          isSunday: wd.isSunday,
          locked: true,
          mins: dayMins,
          hours: round2(dayMins / 60),
          taxi: dayTaxi && dayMins > 0,
          nsoFlag: dayNso,
          over11Alert: dayOver11
        };
      });

      // Enforce 45-hour weekly ordinary cap on Mon-Sat ordinary hours
      const normalMins = Math.min(monSatOrdCandidateMins, WEEKLY_ORDINARY_CAP_MINS);
      const weeklyOverflowOtMins = Math.max(0, monSatOrdCandidateMins - WEEKLY_ORDINARY_CAP_MINS);
      const overtimeMins = monSatDailyOtMins + weeklyOverflowOtMins;
      const totalMins = normalMins + overtimeMins + sundayMins;

      const normalHours = round2(normalMins / 60);
      const overtimeHours = round2(overtimeMins / 60);
      const sundayHours = round2(sundayMins / 60);
      const totalHours = round2(totalMins / 60);

      const adj = getWeeklyAdjustment(store, monISO, emp.id);
      const taxiAmount = round2(taxiTrips * 10);
      const mealAllowanceAmount = round2(mealDays * (Number(emp.dailyMealAllowance) || 0));

      rows.push({
        employee: emp,
        empId: emp.id,
        pilotNumber: emp.pilotNumber,
        fullName: emp.fullName,
        dept: emp.dept,
        pnlDeptGroup: PayrollStore.getPnlDeptGroup(emp),
        payType: emp.payType,
        rate: emp.rate,
        daily,
        normalMins,
        overtimeMins,
        sundayMins,
        totalMins,
        normalHours,
        overtimeHours,
        sundayHours,
        totalHours,
        taxiTrips,
        taxiAmount,
        mealDays,
        mealAllowanceAmount,
        bonus: adj.bonus,
        deduction: adj.deduction,
        adjustmentNote: adj.note,
        nsoCount,
        over11Count,
        over55Week: totalHours > 55
      });
    });

    rows.sort((a, b) => {
      const pa = parseInt(a.pilotNumber, 10);
      const pb = parseInt(b.pilotNumber, 10);
      if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
      return a.fullName.localeCompare(b.fullName);
    });

    const totals = rows.reduce((acc, r) => {
      acc.normalHours = round2(acc.normalHours + r.normalHours);
      acc.overtimeHours = round2(acc.overtimeHours + r.overtimeHours);
      acc.sundayHours = round2(acc.sundayHours + r.sundayHours);
      acc.totalHours = round2(acc.totalHours + r.totalHours);
      acc.taxiAmount = round2(acc.taxiAmount + r.taxiAmount);
      acc.alerts += r.nsoCount + r.over11Count + (r.over55Week ? 1 : 0);
      return acc;
    }, {
      normalHours: 0,
      overtimeHours: 0,
      sundayHours: 0,
      totalHours: 0,
      taxiAmount: 0,
      alerts: 0
    });

    return {
      weekStart: monISO,
      weekEnd: sunISO,
      weekDays,
      lockedCount,
      rows,
      totals
    };
  }

  /* --------------------------------------------------------------------------
   * 3. Monthly Hours Aggregator (for uFiling Hours Worked & Salaried Meals)
   * -------------------------------------------------------------------------- */
  function calculateMonthlyHoursSummary(monthStr, storeOverride) {
    const store = storeOverride || PayrollStore.getActiveStore();
    const targetMonth = (monthStr || PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
    const byEmpId = {};

    Object.keys(store.dailyLogs || {}).forEach(dateStr => {
      if (!dateStr.startsWith(targetMonth)) return;
      const dayLog = store.dailyLogs[dateStr];
      if (!dayLog || !dayLog.locked || !Array.isArray(dayLog.entries)) return;

      dayLog.entries.forEach(entry => {
        if (!entry.employeeId) return;
        const emp = store.employees.find(e => e.id === entry.employeeId);
        const evaluated = global.PilotExtractor
          ? global.PilotExtractor.evaluateDailyShiftEntry(entry, emp)
          : entry;
        if (evaluated.nsoFlag) return;

        const mins = Math.max(0, Math.round(Number(evaluated.finalMins) || Math.round((Number(evaluated.decimalHours) || 0) * 60)));
        if (mins <= 0) return;

        if (!byEmpId[entry.employeeId]) {
          byEmpId[entry.employeeId] = {
            totalMins: 0,
            totalHours: 0,
            daysWorked: 0,
            taxiTrips: 0
          };
        }
        byEmpId[entry.employeeId].totalMins += mins;
        byEmpId[entry.employeeId].totalHours = round2(byEmpId[entry.employeeId].totalMins / 60);
        byEmpId[entry.employeeId].daysWorked += 1;
        if (evaluated.taxi) byEmpId[entry.employeeId].taxiTrips += 1;
      });
    });

    return byEmpId;
  }

  /* --------------------------------------------------------------------------
   * 4. Tab 2: Weekly Mon-Sun Timesheet Ledger UI Rendering
   * -------------------------------------------------------------------------- */
  function matchesDeptFilter(dept, filterVal) {
    if (!filterVal || filterVal === 'ALL') return true;
    if (filterVal === 'MANAGERS') {
      return dept === 'MANAGER_FOH' || dept === 'MANAGER_BOH' || dept === 'MANAGER_SPLIT';
    }
    return dept === filterVal;
  }

  function renderWeeklyTimesheetTable() {
    const tbody = document.getElementById('timesheetTableBody');
    const headerRow = document.getElementById('tsWeekHeaderRow');
    if (!tbody) return;

    const weekStart = PayrollStore.getState().activeWeekStart;
    const summary = calculateWeeklyTimesheet(weekStart);

    // Update dynamic Mon-Sun column headers with dates & lock state
    if (headerRow) {
      const dayHeadersHtml = summary.weekDays.map(wd => {
        const dayLog = PayrollStore.getActiveStore().dailyLogs[wd.dateStr];
        const lockedIcon = (dayLog && dayLog.locked) ? '🔒' : '○';
        return `<th class="px-2 py-2.5 text-center whitespace-nowrap">${wd.dayShort}<div class="text-[10px] font-normal text-slate-500">${lockedIcon} ${wd.shortDate}</div></th>`;
      }).join('');

      headerRow.innerHTML = `
        <th class="px-3 py-2.5 text-left">Employee</th>
        ${dayHeadersHtml}
        <th class="px-2 py-2.5 text-right">Norm</th>
        <th class="px-2 py-2.5 text-right">OT (1.5x)</th>
        <th class="px-2 py-2.5 text-right">Sun (1.5x)</th>
        <th class="px-2 py-2.5 text-right">Total</th>
        <th class="px-2 py-2.5 text-right">Taxi</th>
        <th class="px-2 py-2.5 text-right">Bonus / Ded.</th>
      `;
    }

    // Update KPI cards
    const elActual = document.getElementById('tsTotalActual');
    const elNorm = document.getElementById('tsTotalNormal');
    const elOt = document.getElementById('tsTotalOvertime');
    const elSun = document.getElementById('tsTotalSunday');
    const elAlerts = document.getElementById('tsTotalNsoAlerts');

    if (elActual) elActual.textContent = `${summary.totals.totalHours.toFixed(2)} h`;
    if (elNorm) elNorm.textContent = `${summary.totals.normalHours.toFixed(2)} h`;
    if (elOt) elOt.textContent = `${summary.totals.overtimeHours.toFixed(2)} h`;
    if (elSun) elSun.textContent = `${summary.totals.sundayHours.toFixed(2)} h`;
    if (elAlerts) elAlerts.textContent = String(summary.totals.alerts);

    const query = (document.getElementById('tsSearchInput')?.value || '').toLowerCase().trim();
    const deptFilter = document.getElementById('tsDeptFilter')?.value || 'ALL';

    const visibleRows = summary.rows.filter(r => {
      if (!matchesDeptFilter(r.dept, deptFilter)) return false;
      if (!query) return true;
      return r.fullName.toLowerCase().includes(query) || String(r.pilotNumber).toLowerCase().includes(query);
    });

    if (visibleRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="14" class="px-4 py-8 text-center text-slate-400">No weekly staff records match the current filter. Lock daily shifts in Tab 1 to populate this ledger.</td></tr>`;
      return;
    }

    tbody.innerHTML = visibleRows.map(r => {
      const dayCells = r.daily.map(d => {
        if (!d.locked) {
          return `<td class="px-2 py-2 text-center text-slate-300 font-mono">-</td>`;
        }
        if (d.nsoFlag) {
          return `<td class="px-2 py-2 text-center font-bold text-rose-600 bg-rose-50">NSO</td>`;
        }
        if (d.hours <= 0) {
          return `<td class="px-2 py-2 text-center text-slate-400 font-mono">0.00</td>`;
        }
        const cellClass = d.over11Alert
          ? 'text-amber-800 bg-amber-50 font-bold'
          : d.isSunday
            ? 'text-indigo-700 font-semibold'
            : 'text-slate-800 font-mono';
        return `<td class="px-2 py-2 text-center ${cellClass}">${d.hours.toFixed(2)}${d.taxi ? '<span class="text-[10px] text-indigo-500 ml-0.5" title="Night Taxi">T</span>' : ''}</td>`;
      }).join('');

      const netAdj = round2(r.bonus - r.deduction);
      const adjLabel = netAdj === 0
        ? '<span class="text-slate-400">R 0.00</span>'
        : `<span class="font-semibold ${netAdj > 0 ? 'text-emerald-700' : 'text-rose-600'}">${netAdj > 0 ? '+' : ''}${PayrollStore.formatZar(netAdj)}</span>`;

      return `
        <tr class="hover:bg-slate-50 ${r.over55Week ? 'bg-amber-50/40' : ''}">
          <td class="px-3 py-2 whitespace-nowrap">
            <div class="font-semibold text-slate-900">${PayrollStore.escapeHtml(r.fullName)}</div>
            <div class="text-[11px] text-slate-500">${PayrollStore.escapeHtml(r.dept)}${r.over55Week ? ' &bull; <span class="text-rose-600 font-bold">&gt;55h Alert</span>' : ''}</div>
          </td>
          ${dayCells}
          <td class="px-2 py-2 text-right font-mono text-emerald-700 font-semibold">${r.normalHours.toFixed(2)}</td>
          <td class="px-2 py-2 text-right font-mono text-amber-700 font-semibold">${r.overtimeHours.toFixed(2)}</td>
          <td class="px-2 py-2 text-right font-mono text-indigo-700 font-semibold">${r.sundayHours.toFixed(2)}</td>
          <td class="px-2 py-2 text-right font-mono font-bold text-slate-900">${r.totalHours.toFixed(2)}</td>
          <td class="px-2 py-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(r.taxiAmount)}</td>
          <td class="px-2 py-2 text-right whitespace-nowrap">
            <button type="button" data-adj-emp="${PayrollStore.escapeHtml(r.empId)}" class="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs" title="Click to edit weekly bonus or deduction">${adjLabel}</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-adj-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-adj-emp');
        const store = PayrollStore.getActiveStore();
        const emp = store.employees.find(e => e.id === empId);
        if (!emp) return;
        const current = getWeeklyAdjustment(store, weekStart, empId);
        const bonusStr = prompt(`Weekly Bonus / Tip / Incentive (R) for ${emp.fullName} (Week ${weekStart}):`, String(current.bonus));
        if (bonusStr === null) return;
        const dedStr = prompt(`Other Weekly Deduction (R) for ${emp.fullName} (Week ${weekStart}):`, String(current.deduction));
        if (dedStr === null) return;
        const noteStr = prompt(`Adjustment Note (optional):`, current.note || '');
        setWeeklyAdjustment(store, weekStart, empId, {
          bonus: Math.max(0, parseFloat(bonusStr) || 0),
          deduction: Math.max(0, parseFloat(dedStr) || 0),
          note: noteStr !== null ? noteStr.trim() : current.note
        });
        PayrollStore.saveState();
        PayrollStore.showToast(`Updated weekly adjustment for ${emp.fullName}.`, 'success');
      });
    });
  }

  function initHoursRulesBindings() {
    document.getElementById('tsSearchInput')?.addEventListener('input', renderWeeklyTimesheetTable);
    document.getElementById('tsDeptFilter')?.addEventListener('change', renderWeeklyTimesheetTable);

    window.addEventListener('stateChanged', renderWeeklyTimesheetTable);
    window.addEventListener('dayLocked', renderWeeklyTimesheetTable);

    renderWeeklyTimesheetTable();
  }

  global.HoursEngine = {
    calculateWeeklyTimesheet,
    calculateMonthlyHoursSummary,
    getWeeklyAdjustment,
    setWeeklyAdjustment,
    renderWeeklyTimesheetTable
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHoursRulesBindings);
  } else {
    initHoursRulesBindings();
  }
})(window);
