/* ============================================================================
 * hours-rules.js
 * Weekly Timesheet Rollup (Mon–Sun), SA Public Holiday Calendar (2025–2027),
 * BCEA Sectoral Determination 14 Overtime/Sunday/PH Split & Weekly Adjustments
 * ============================================================================ */

(function (global) {
  'use strict';

  const SA_PUBLIC_HOLIDAYS = {
    // 2025 (including Public Holidays Act Monday observances)
    '2025-01-01': "New Year's Day",
    '2025-03-21': 'Human Rights Day',
    '2025-04-18': 'Good Friday',
    '2025-04-21': 'Family Day',
    '2025-04-27': 'Freedom Day',
    '2025-04-28': 'Freedom Day (Observed)',
    '2025-05-01': "Workers' Day",
    '2025-06-16': 'Youth Day',
    '2025-08-09': "National Women's Day",
    '2025-09-24': 'Heritage Day',
    '2025-12-16': 'Day of Reconciliation',
    '2025-12-25': 'Christmas Day',
    '2025-12-26': 'Day of Goodwill',

    // 2026 (including Public Holidays Act Monday observances)
    '2026-01-01': "New Year's Day",
    '2026-03-21': 'Human Rights Day',
    '2026-04-03': 'Good Friday',
    '2026-04-06': 'Family Day',
    '2026-04-27': 'Freedom Day',
    '2026-05-01': "Workers' Day",
    '2026-06-16': 'Youth Day',
    '2026-08-09': "National Women's Day",
    '2026-08-10': "National Women's Day (Observed)",
    '2026-09-24': 'Heritage Day',
    '2026-12-16': 'Day of Reconciliation',
    '2026-12-25': 'Christmas Day',
    '2026-12-26': 'Day of Goodwill',

    // 2027 (including Public Holidays Act Monday observances)
    '2027-01-01': "New Year's Day",
    '2027-03-21': 'Human Rights Day',
    '2027-03-22': 'Human Rights Day (Observed)',
    '2027-03-26': 'Good Friday',
    '2027-03-29': 'Family Day',
    '2027-04-27': 'Freedom Day',
    '2027-05-01': "Workers' Day",
    '2027-06-16': 'Youth Day',
    '2027-08-09': "National Women's Day",
    '2027-09-24': 'Heritage Day',
    '2027-12-16': 'Day of Reconciliation',
    '2027-12-25': 'Christmas Day',
    '2027-12-26': 'Day of Goodwill',
    '2027-12-27': 'Day of Goodwill (Observed)'
  };

  function round2(num) {
    return Math.round((Number(num) || 0) * 100) / 100;
  }

  function isPublicHoliday(dateStr, storeObj) {
    const store = storeObj || PayrollStore.getActiveStore();
    const overrides = (store && store.publicHolidayOverrides) || {};
    if (Object.prototype.hasOwnProperty.call(overrides, dateStr)) {
      return {
        isHoliday: Boolean(overrides[dateStr]),
        name: overrides[dateStr] ? (SA_PUBLIC_HOLIDAYS[dateStr] || 'Manual Public Holiday') : ''
      };
    }
    if (SA_PUBLIC_HOLIDAYS[dateStr]) {
      return { isHoliday: true, name: SA_PUBLIC_HOLIDAYS[dateStr] };
    }
    return { isHoliday: false, name: '' };
  }

  function toggleDatePublicHoliday(dateStr) {
    const store = PayrollStore.getActiveStore();
    if (!store.publicHolidayOverrides) store.publicHolidayOverrides = {};
    const current = isPublicHoliday(dateStr, store).isHoliday;
    store.publicHolidayOverrides[dateStr] = !current;
    PayrollStore.saveState();
    PayrollStore.showToast(
      !current
        ? `${dateStr} marked as Public Holiday (2.0x rate).`
        : `${dateStr} reverted to standard day rate.`,
      'info'
    );
  }

  /* --------------------------------------------------------------------------
   * 1. Weekly Adjustment Helpers (Bonus, Meal Allowance, Other Deduction)
   * -------------------------------------------------------------------------- */
  function getWeeklyAdjustment(storeObj, weekStart, empId) {
    const store = storeObj || PayrollStore.getActiveStore();
    const adjs = (store && store.weeklyAdjustments) || {};
    const compositeKey = `${weekStart}__${empId}`;
    const raw = adjs[compositeKey] || (adjs[weekStart] && adjs[weekStart][empId]) || {};
    return {
      bonus: Number(raw.bonus) || 0,
      mealAllowance: Number(raw.mealAllowance) || 0,
      customDeduction: Number(raw.customDeduction) || 0,
      notes: String(raw.notes || '').trim()
    };
  }

  function saveWeeklyAdjustment(storeObj, weekStart, empId, patch) {
    const store = storeObj || PayrollStore.getActiveStore();
    if (!store.weeklyAdjustments) store.weeklyAdjustments = {};
    const compositeKey = `${weekStart}__${empId}`;
    const existing = getWeeklyAdjustment(store, weekStart, empId);
    store.weeklyAdjustments[compositeKey] = {
      bonus: patch.bonus !== undefined ? (Number(patch.bonus) || 0) : existing.bonus,
      mealAllowance: patch.mealAllowance !== undefined ? (Number(patch.mealAllowance) || 0) : existing.mealAllowance,
      customDeduction: patch.customDeduction !== undefined ? (Number(patch.customDeduction) || 0) : existing.customDeduction,
      notes: patch.notes !== undefined ? String(patch.notes || '').trim() : existing.notes
    };
  }

  /* --------------------------------------------------------------------------
   * 2. Core BCEA Weekly Timesheet Calculation Engine
   * -------------------------------------------------------------------------- */
  function calculateWeeklyTimesheet(weekStartISO, options) {
    const opts = options || {};
    const store = opts.store || PayrollStore.getActiveStore();
    const weekStart = PayrollStore.getMondayOfWeek(weekStartISO || PayrollStore.getState().activeWeekStart);
    const weekDays = PayrollStore.getWeekDates(weekStart).map(d => {
      const ph = isPublicHoliday(d.dateStr, store);
      const dayLog = store.dailyLogs && store.dailyLogs[d.dateStr];
      return Object.assign({}, d, {
        isPublicHoliday: ph.isHoliday,
        holidayName: ph.name,
        isLocked: Boolean(dayLog && dayLog.locked)
      });
    });

    const employees = Array.isArray(store.employees) ? store.employees : [];
    const rows = [];

    const totals = {
      actualHours: 0,
      normalHours: 0,
      overtimeHours: 0,
      sundayHours: 0,
      publicHolidayHours: 0,
      taxiTrips: 0,
      taxiAllowance: 0,
      nsoAlerts: 0,
      bonusTotal: 0,
      mealAllowanceTotal: 0,
      customDeductionTotal: 0
    };

    employees.forEach(emp => {
      const dailyMap = {};
      const dailyList = [];

      let monToSatNormalMins = 0;
      let monToSatDailyOtMins = 0;
      let sundayMins = 0;
      let publicHolidayMins = 0;
      let actualMins = 0;
      let taxiTrips = 0;
      let taxiAllowance = 0;
      let nsoCount = 0;
      let bceaAlertCount = 0;

      weekDays.forEach(wd => {
        const dayLog = store.dailyLogs && store.dailyLogs[wd.dateStr];
        let dayMins = 0;
        let dayNso = false;
        let dayNsoReason = '';
        let dayBceaAlert = false;
        let dayTaxi = false;
        let dayTaxiAmt = 0;

        if (dayLog && dayLog.locked && Array.isArray(dayLog.entries)) {
          const matchingEntries = dayLog.entries.filter(
            e => (e.employeeId === emp.id || e.empId === emp.id)
          );

          matchingEntries.forEach(entry => {
            if (entry.nsoFlag) {
              dayNso = true;
              dayNsoReason = entry.nsoReason || 'NSO';
              return;
            }
            const mins = Math.max(0, Math.round(Number(entry.finalMins != null ? entry.finalMins : ((Number(entry.hours || entry.decimalHours) || 0) * 60)) || 0));
            dayMins += mins;
            if (entry.bceaAlert || mins > 660) dayBceaAlert = true;
            if (emp.taxiEligible && mins > 0 && (entry.taxi || Number(entry.taxiTrip) > 0 || Number(entry.taxiAmount) > 0)) {
              dayTaxi = true;
            }
          });
        }

        if (dayNso) nsoCount++;
        if (dayBceaAlert || dayMins > 660) {
          dayBceaAlert = true;
          bceaAlertCount++;
        }
        if (dayTaxi && dayMins > 0) {
          taxiTrips += 1;
          dayTaxiAmt = 10;
          taxiAllowance += 10;
        }

        actualMins += dayMins;

        if (dayMins > 0) {
          if (wd.isPublicHoliday) {
            publicHolidayMins += dayMins;
          } else if (wd.isSunday) {
            sundayMins += dayMins;
          } else {
            // Sectoral Determination 14: max 9.00h (540 mins) ordinary per day
            const ord = Math.min(dayMins, 540);
            const ot = Math.max(0, dayMins - 540);
            monToSatNormalMins += ord;
            monToSatDailyOtMins += ot;
          }
        }

        const dayCell = {
          dateStr: wd.dateStr,
          dayShort: wd.dayShort,
          isSunday: wd.isSunday,
          isPublicHoliday: wd.isPublicHoliday,
          holidayName: wd.holidayName,
          isLocked: wd.isLocked,
          finalMins: dayMins,
          decimalHours: round2(dayMins / 60),
          nsoFlag: dayNso,
          nsoReason: dayNsoReason,
          bceaAlert: dayBceaAlert,
          taxi: dayTaxi,
          taxiAmount: dayTaxiAmt
        };

        dailyMap[wd.dateStr] = dayCell;
        dailyList.push(dayCell);
      });

      // Weekly ordinary cap: max 45.00h (2700 mins) across Mon-Sat ordinary hours
      const weeklyNormalMins = Math.min(monToSatNormalMins, 2700);
      const weeklyThresholdOtMins = Math.max(0, monToSatNormalMins - 2700);
      const totalOvertimeMins = monToSatDailyOtMins + weeklyThresholdOtMins;

      const actualHours = round2(actualMins / 60);
      const normalHours = round2(weeklyNormalMins / 60);
      const overtimeHours = round2(totalOvertimeMins / 60);
      const sundayHours = round2(sundayMins / 60);
      const publicHolidayHours = round2(publicHolidayMins / 60);

      const adj = getWeeklyAdjustment(store, weekStart, emp.id);
      const hasActivity = actualMins > 0 || nsoCount > 0 || adj.bonus > 0 || adj.mealAllowance > 0 || adj.customDeduction > 0;

      // Hide resigned staff who had zero activity in this week
      if (emp.status === 'RESIGNED' && !hasActivity) {
        return;
      }

      const row = {
        employeeId: emp.id,
        empId: emp.id,
        pilotNumber: emp.pilotNumber || '',
        fullName: emp.fullName,
        employeeName: emp.fullName,
        dept: emp.dept || 'UNASSIGNED',
        pnlDeptGroup: PayrollStore.getPnlDeptGroup(emp),
        jobTitle: emp.jobTitle || emp.role || '',
        payType: emp.payType,
        rate: Number(emp.rate) || 0,
        status: emp.status,
        daily: dailyMap,
        dailyList: dailyList,
        actualMins,
        actualHours,
        normalMins: weeklyNormalMins,
        normalHours,
        overtimeMins: totalOvertimeMins,
        overtimeHours,
        sundayMins,
        sundayHours,
        publicHolidayMins,
        publicHolidayHours,
        totalHours: actualHours,
        taxiTrips,
        taxiAllowance: round2(taxiAllowance),
        nsoCount,
        bceaAlertCount,
        bonus: round2(adj.bonus),
        mealAllowance: round2(adj.mealAllowance),
        customDeduction: round2(adj.customDeduction),
        adjustmentNotes: adj.notes
      };

      rows.push(row);

      totals.actualHours = round2(totals.actualHours + actualHours);
      totals.normalHours = round2(totals.normalHours + normalHours);
      totals.overtimeHours = round2(totals.overtimeHours + overtimeHours);
      totals.sundayHours = round2(totals.sundayHours + sundayHours);
      totals.publicHolidayHours = round2(totals.publicHolidayHours + publicHolidayHours);
      totals.taxiTrips += taxiTrips;
      totals.taxiAllowance = round2(totals.taxiAllowance + taxiAllowance);
      totals.nsoAlerts += (nsoCount + bceaAlertCount);
      totals.bonusTotal = round2(totals.bonusTotal + adj.bonus);
      totals.mealAllowanceTotal = round2(totals.mealAllowanceTotal + adj.mealAllowance);
      totals.customDeductionTotal = round2(totals.customDeductionTotal + adj.customDeduction);
    });

    rows.sort((a, b) => {
      const pa = parseInt(a.pilotNumber, 10);
      const pb = parseInt(b.pilotNumber, 10);
      if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
      return a.fullName.localeCompare(b.fullName);
    });

    return {
      weekStart,
      weekEnd: weekDays[6].dateStr,
      days: weekDays,
      rows,
      totals
    };
  }

  /* --------------------------------------------------------------------------
   * 3. UI Rendering for Tab 2 (Weekly Timesheet)
   * -------------------------------------------------------------------------- */
  function promptWeeklyAdjustment(empId, empName, weekStart) {
    const store = PayrollStore.getActiveStore();
    const curr = getWeeklyAdjustment(store, weekStart, empId);

    const bonusStr = prompt(`Weekly Bonus / Tips / Incentive (R) for ${empName}:`, curr.bonus.toFixed(2));
    if (bonusStr === null) return;
    const bonusVal = Math.max(0, parseFloat(bonusStr) || 0);

    const mealStr = prompt(`Weekly Staff Meal Allowance (R) for ${empName}:`, curr.mealAllowance.toFixed(2));
    if (mealStr === null) return;
    const mealVal = Math.max(0, parseFloat(mealStr) || 0);

    const dedStr = prompt(`Other Authorized Deduction (R) for ${empName}:`, curr.customDeduction.toFixed(2));
    if (dedStr === null) return;
    const dedVal = Math.max(0, parseFloat(dedStr) || 0);

    const notesStr = prompt(`Adjustment Note (optional) for ${empName}:`, curr.notes);
    if (notesStr === null) return;

    saveWeeklyAdjustment(store, weekStart, empId, {
      bonus: bonusVal,
      mealAllowance: mealVal,
      customDeduction: dedVal,
      notes: notesStr
    });

    PayrollStore.saveState();
    PayrollStore.showToast(`Saved weekly adjustment for ${empName}.`, 'success');
  }

  function renderWeeklyTimesheet() {
    const tbody = document.getElementById('weeklyTimesheetTableBody');
    const thead = document.getElementById('weeklyTimesheetHeadRow');
    if (!tbody) return;

    const state = PayrollStore.getState();
    const sheet = calculateWeeklyTimesheet(state.activeWeekStart);

    // Update KPI cards
    const setKpi = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setKpi('tsTotalActual', `${sheet.totals.actualHours.toFixed(2)} h`);
    setKpi('tsTotalNormal', `${sheet.totals.normalHours.toFixed(2)} h`);
    setKpi('tsTotalOvertime', `${sheet.totals.overtimeHours.toFixed(2)} h`);
    setKpi('tsTotalSunday', `${sheet.totals.sundayHours.toFixed(2)} h`);
    setKpi('tsTotalNsoAlerts', String(sheet.totals.nsoAlerts));

    // Render interactive Mon-Sun headers with Public Holiday toggle support
    if (thead) {
      const dayHeadersHtml = sheet.days.map(d => {
        const phTag = d.isPublicHoliday
          ? '<span class="block text-[9px] font-bold text-[#7F2D2D] bg-[#FBEAEA] rounded px-1 mt-0.5">PH 2.0x</span>'
          : (d.isSunday ? '<span class="block text-[9px] font-semibold text-[#234869]">1.5x</span>' : '');
        const lockDot = d.isLocked
          ? '<span class="inline-block w-1.5 h-1.5 rounded-full bg-[#3D7A5E] ml-1" title="Day Locked"></span>'
          : '<span class="inline-block w-1.5 h-1.5 rounded-full bg-slate-300 ml-1" title="Day Open (Not Locked)"></span>';

        return `
          <th class="p-2 text-center cursor-pointer hover:bg-[#CEDDEB] select-none" data-toggle-ph-date="${d.dateStr}" title="Click to toggle Public Holiday (2.0x) status for ${d.dateStr}${d.holidayName ? ' (' + d.holidayName + ')' : ''}">
            <div>${d.dayShort}${lockDot}</div>
            <div class="text-[10px] font-normal text-slate-600">${d.shortDate}</div>
            ${phTag}
          </th>
        `;
      }).join('');

      thead.innerHTML = `
        <tr>
          <th class="p-2">Employee</th>
          ${dayHeadersHtml}
          <th class="p-2 text-right">Normal</th>
          <th class="p-2 text-right">OT 1.5x</th>
          <th class="p-2 text-right">Sun 1.5x</th>
          <th class="p-2 text-right">PH 2.0x</th>
          <th class="p-2 text-right">Total</th>
          <th class="p-2 text-right">Taxi (R)</th>
          <th class="p-2 text-right">Bonus / Ded.</th>
        </tr>
      `;

      thead.querySelectorAll('[data-toggle-ph-date]').forEach(th => {
        th.addEventListener('click', () => {
          toggleDatePublicHoliday(th.getAttribute('data-toggle-ph-date'));
        });
      });
    }

    // Apply search and department filters
    const query = (document.getElementById('tsSearchInput')?.value || '').toLowerCase().trim();
    const deptFilter = document.getElementById('tsDeptFilter')?.value || 'ALL';

    const visibleRows = sheet.rows.filter(r => {
      if (deptFilter !== 'ALL') {
        if (deptFilter === 'MANAGERS') {
          if (!String(r.dept).startsWith('MANAGER')) return false;
        } else if (r.dept !== deptFilter) {
          return false;
        }
      }
      if (!query) return true;
      return (
        r.fullName.toLowerCase().includes(query) ||
        String(r.pilotNumber).toLowerCase().includes(query) ||
        String(r.dept).toLowerCase().includes(query)
      );
    });

    if (visibleRows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="15" class="p-6 text-center text-slate-400">No locked shifts or matching staff for this week. Lock daily POS shifts in Tab 1 first.</td></tr>';
      return;
    }

    tbody.innerHTML = visibleRows.map(r => {
      const dayCellsHtml = r.dailyList.map(dc => {
        if (dc.nsoFlag) {
          return `<td class="p-2 text-center font-mono text-[11px] font-bold bg-[#FBEAEA] text-[#7F2D2D]" title="${PayrollStore.escapeHtml(dc.nsoReason)}">NSO</td>`;
        }
        if (dc.finalMins <= 0) {
          return `<td class="p-2 text-center font-mono text-slate-300 ${dc.isPublicHoliday ? 'bg-[#FDF6F6]' : ''}">-</td>`;
        }
        const cellBg = dc.bceaAlert
          ? 'bg-[#FBF3E4] text-[#73511B] font-bold'
          : (dc.isPublicHoliday ? 'bg-[#FBEAEA]/60 text-[#7F2D2D] font-semibold' : 'text-slate-800');
        const taxiDot = dc.taxi ? '<span class="text-[9px] text-[#234869] block leading-none">+R10</span>' : '';
        return `<td class="p-2 text-center font-mono ${cellBg}" title="${dc.bceaAlert ? 'BCEA Alert: Shift > 11h' : ''}">${dc.decimalHours.toFixed(2)}${taxiDot}</td>`;
      }).join('');

      const salaryTag = r.payType === 'MONTHLY_SALARIED'
        ? ' <span class="px-1 py-0.5 rounded bg-[#ECEBF7] text-[#3A356B] text-[9px] font-semibold">Salaried</span>'
        : '';

      const adjSummaryParts = [];
      if (r.bonus > 0) adjSummaryParts.push(`<span class="text-[#1E523A]">+${PayrollStore.formatZar(r.bonus)}</span>`);
      if (r.mealAllowance > 0) adjSummaryParts.push(`<span class="text-[#234869]">+M:${PayrollStore.formatZar(r.mealAllowance)}</span>`);
      if (r.customDeduction > 0) adjSummaryParts.push(`<span class="text-[#7F2D2D]">-${PayrollStore.formatZar(r.customDeduction)}</span>`);
      const adjLabel = adjSummaryParts.length > 0 ? adjSummaryParts.join(' ') : 'Edit';

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 whitespace-nowrap">
            <div class="font-semibold text-slate-900">${r.pilotNumber ? `<span class="font-mono text-slate-500">#${PayrollStore.escapeHtml(r.pilotNumber)}</span> ` : ''}${PayrollStore.escapeHtml(r.fullName)}${salaryTag}</div>
            <div class="text-[10px] text-slate-500">${PayrollStore.escapeHtml(r.dept)}</div>
          </td>
          ${dayCellsHtml}
          <td class="p-2 text-right font-mono text-slate-800">${r.normalHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono ${r.overtimeHours > 0 ? 'font-bold text-[#73511B]' : 'text-slate-400'}">${r.overtimeHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono ${r.sundayHours > 0 ? 'font-bold text-[#234869]' : 'text-slate-400'}">${r.sundayHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono ${r.publicHolidayHours > 0 ? 'font-bold text-[#7F2D2D]' : 'text-slate-400'}">${r.publicHolidayHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono font-bold text-slate-900">${r.actualHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono ${r.taxiAllowance > 0 ? 'text-[#234869] font-semibold' : 'text-slate-400'}">${PayrollStore.formatZar(r.taxiAllowance)}</td>
          <td class="p-2 text-right whitespace-nowrap">
            <button type="button" data-adj-emp="${PayrollStore.escapeHtml(r.employeeId)}" data-adj-name="${PayrollStore.escapeHtml(r.fullName)}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-white hover:bg-[#DCE7F2] text-[11px] font-semibold text-[#1E3B56]" title="${PayrollStore.escapeHtml(r.adjustmentNotes || 'Add weekly bonus, meal allowance, or deduction')}">
              ${adjLabel}
            </button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-adj-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        promptWeeklyAdjustment(
          btn.getAttribute('data-adj-emp'),
          btn.getAttribute('data-adj-name'),
          sheet.weekStart
        );
      });
    });
  }

  function initHoursRules() {
    document.getElementById('tsSearchInput')?.addEventListener('input', renderWeeklyTimesheet);
    document.getElementById('tsDeptFilter')?.addEventListener('change', renderWeeklyTimesheet);
    document.getElementById('btnRecalcWeeklyHours')?.addEventListener('click', () => {
      renderWeeklyTimesheet();
      PayrollStore.showToast('Weekly timesheet recalculated.', 'info');
    });

    window.addEventListener('stateChanged', renderWeeklyTimesheet);
    window.addEventListener('dayLocked', renderWeeklyTimesheet);

    renderWeeklyTimesheet();
  }

  const HoursApi = {
    SA_PUBLIC_HOLIDAYS,
    isPublicHoliday,
    toggleDatePublicHoliday,
    getWeeklyAdjustment,
    saveWeeklyAdjustment,
    calculateWeeklyTimesheet,
    renderWeeklyTimesheet
  };

  global.HoursRules = HoursApi;
  global.TimesheetEngine = HoursApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHoursRules);
  } else {
    initHoursRules();
  }
})(window);
