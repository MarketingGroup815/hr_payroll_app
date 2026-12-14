/* ============================================================================
 * hours-rules.js
 * Sectoral Determination 14 (Hospitality) Weekly Timesheet Matrix Engine
 * Ordinary Hours Cap (45h/wk, 9h/day or 8h/day >5 days), 1.5x OT & Sunday,
 * 2.0x SA Public Holidays, Paid Leave Range Splitting (1.0x Ordinary),
 * BCEA Alerts & CSV Export
 * ============================================================================ */

(function (global) {
  'use strict';

  const DEPT_FILTER_GROUPS = {
    ALL: null,
    BOH: new Set(['BOH_KITCHEN', 'BOH_PCAA', 'MANAGER_BOH']),
    FOH: new Set(['FOH_WAITER', 'FOH_RUNNER', 'FOH_DESK', 'MANAGER_FOH']),
    MANAGERS: new Set(['MANAGER_BOH', 'MANAGER_FOH', 'MANAGER_GENERAL']),
    GENERAL: new Set(['GENERAL', 'MANAGER_GENERAL'])
  };

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function calculateEmployeeWeek(emp, weekStartIso, store) {
    const activeStore = store || PayrollStore.getActiveStore();
    const monIso = PayrollStore.getMondayOfWeek(weekStartIso || PayrollStore.getState().activeWeekStart);
    const daily = [];
    let daysWorked = 0;
    let totalRawHours = 0;
    let sunHours = 0;
    let phHours = 0;
    let paidLeaveTotal = 0;
    let taxiTrips = 0;
    let taxiAmount = 0;
    let hasNso = false;
    let hasBceaDailyAlert = false;

    const nonHolidayWeekdays = [];

    for (let i = 0; i < 7; i++) {
      const dIso = PayrollStore.addDaysISO(monIso, i);
      const dayOfWeek = (i + 1) % 7; // Mon=1 .. Sat=6, Sun=0
      const isSun = dayOfWeek === 0;
      const isPh = PayrollStore.isPublicHoliday(dIso);

      let workedHrs = 0;
      let dayNso = false;
      let dayTaxi = 0;
      let dayTaxiAmt = 0;
      let punches = '';

      const dayLog = activeStore.dailyLogs && activeStore.dailyLogs[dIso];
      if (dayLog && dayLog.locked && Array.isArray(dayLog.entries)) {
        const match = dayLog.entries.find(
          e => (e.empId || e.employeeId) === emp.id ||
            (emp.pilotNumber && String(e.pilotNumber) === String(emp.pilotNumber))
        );
        if (match) {
          if (match.nsoFlag) {
            dayNso = true;
            hasNso = true;
            punches = match.nsoReason || 'NSO';
          } else {
            workedHrs = round2(match.hours != null ? match.hours : match.decimalHours);
            punches = match.punchesText || `${match.timeIn || ''}-${match.timeOut || ''}`;
            if (emp.taxiEligible !== false && (match.taxi || Number(match.taxiTrip) > 0) && workedHrs > 0) {
              dayTaxi = 1;
              dayTaxiAmt = 10;
            }
          }
        }
      }

      // Split multi-day BCEA paid leave (Annual / Sick / Family) across From..To dates
      const paidLeaveHrs = PayrollStore.getLeaveHoursForDate(activeStore.leaveRecords, emp.id, dIso);
      paidLeaveTotal = round2(paidLeaveTotal + paidLeaveHrs);

      if (paidLeaveHrs > 0) {
        const leaveNote = `Paid Leave ${paidLeaveHrs.toFixed(2)}h`;
        punches = punches ? `${punches} + ${leaveNote}` : leaveNote;
      }

      const effectiveDayHrs = round2(workedHrs + paidLeaveHrs);
      if (effectiveDayHrs > 0) daysWorked++;
      if (workedHrs > 11) hasBceaDailyAlert = true;

      totalRawHours = round2(totalRawHours + effectiveDayHrs);
      taxiTrips += dayTaxi;
      taxiAmount = round2(taxiAmount + dayTaxiAmt);

      const dayCell = {
        date: dIso,
        dayIndex: i,
        isSunday: isSun,
        isPublicHoliday: isPh,
        workedHours: workedHrs,
        paidLeaveHours: paidLeaveHrs,
        hours: effectiveDayHrs,
        nsoFlag: dayNso,
        punches,
        taxiTrips: dayTaxi,
        taxiAmount: dayTaxiAmt
      };
      daily.push(dayCell);

      // Paid leave is ALWAYS 1.0x ordinary pay; only worked POS hours attract Sunday/PH/OT premiums
      if (isPh) {
        phHours = round2(phHours + workedHrs);
      } else if (isSun) {
        sunHours = round2(sunHours + workedHrs);
      } else {
        nonHolidayWeekdays.push(dayCell);
      }
    }

    // Sectoral Determination 14: 9.00h daily ordinary cap (<=5 days) or 8.00h (>5 days), max 45.00h/wk
    const nonHolidayDaysWorked = nonHolidayWeekdays.filter(d => d.workedHours > 0).length;
    const dailyOrdinaryCap = nonHolidayDaysWorked > 5 ? 8 : 9;

    let workedNormalHours = 0;
    let otHours = 0;

    nonHolidayWeekdays.forEach(d => {
      if (d.workedHours <= 0) return;
      const ord = Math.min(d.workedHours, dailyOrdinaryCap);
      const dailyOt = Math.max(0, round2(d.workedHours - dailyOrdinaryCap));
      workedNormalHours = round2(workedNormalHours + ord);
      otHours = round2(otHours + dailyOt);
    });

    if (workedNormalHours > 45) {
      const weeklyOverflow = round2(workedNormalHours - 45);
      workedNormalHours = 45;
      otHours = round2(otHours + weeklyOverflow);
    }

    const normalHours = round2(workedNormalHours + paidLeaveTotal);
    const totalHours = round2(normalHours + otHours + sunHours + phHours);
    const weightedPayHours = round2(normalHours + (otHours * 1.5) + (sunHours * 1.5) + (phHours * 2.0));
    const hasBceaWeeklyAlert = round2(totalHours - paidLeaveTotal) > 55;

    return {
      emp,
      weekStart: monIso,
      weekEnd: PayrollStore.addDaysISO(monIso, 6),
      daily,
      daysWorked,
      paidLeaveHours: paidLeaveTotal,
      normalHours,
      otHours,
      sunHours,
      phHours,
      totalHours,
      weightedPayHours,
      taxiTrips,
      taxiAmount,
      hasNso,
      hasBceaAlert: hasBceaDailyAlert || hasBceaWeeklyAlert
    };
  }

  function calculateWeeklyTimesheet(weekStartIso, deptFilter) {
    const store = PayrollStore.getActiveStore();
    const monIso = PayrollStore.getMondayOfWeek(weekStartIso || PayrollStore.getState().activeWeekStart);
    const sunIso = PayrollStore.addDaysISO(monIso, 6);
    const filterKey = String(deptFilter || 'ALL').toUpperCase();
    const allowedSet = DEPT_FILTER_GROUPS[filterKey] || null;

    const rows = [];
    (store.employees || []).forEach(emp => {
      const normDept = PayrollStore.normalizeDeptCode(emp.dept);
      if (allowedSet && !allowedSet.has(normDept)) return;

      const calc = calculateEmployeeWeek(emp, monIso, store);
      const isResignedBeforeWeek = emp.status === 'RESIGNED' && emp.endDate && emp.endDate < monIso;
      if (isResignedBeforeWeek && calc.totalHours === 0 && !calc.hasNso) return;
      if (emp.status !== 'ACTIVE' && calc.totalHours === 0 && !calc.hasNso) return;

      if (emp.status === 'ACTIVE' || calc.totalHours > 0 || calc.hasNso) {
        rows.push(calc);
      }
    });

    rows.sort((a, b) => {
      const pA = parseInt(a.emp.pilotNumber, 10);
      const pB = parseInt(b.emp.pilotNumber, 10);
      if (!isNaN(pA) && !isNaN(pB) && pA !== pB) return pA - pB;
      return String(a.emp.fullName || '').localeCompare(String(b.emp.fullName || ''));
    });

    const totals = rows.reduce(
      (acc, r) => {
        for (let i = 0; i < 7; i++) {
          acc.daily[i] = round2(acc.daily[i] + r.daily[i].hours);
        }
        acc.normalHours = round2(acc.normalHours + r.normalHours);
        acc.otHours = round2(acc.otHours + r.otHours);
        acc.sunHours = round2(acc.sunHours + r.sunHours);
        acc.phHours = round2(acc.phHours + r.phHours);
        acc.totalHours = round2(acc.totalHours + r.totalHours);
        acc.taxiTrips += r.taxiTrips;
        acc.taxiAmount = round2(acc.taxiAmount + r.taxiAmount);
        return acc;
      },
      {
        daily: [0, 0, 0, 0, 0, 0, 0],
        normalHours: 0,
        otHours: 0,
        sunHours: 0,
        phHours: 0,
        totalHours: 0,
        taxiTrips: 0,
        taxiAmount: 0
      }
    );

    return {
      weekStart: monIso,
      weekEnd: sunIso,
      rows,
      totals
    };
  }

  function calculateEmployeeMonthHours(emp, monthStr, store) {
    const activeStore = store || PayrollStore.getActiveStore();
    const targetMonth = String(monthStr || PayrollStore.getState().activePayrollMonth).slice(0, 7);
    const [yr, mo] = targetMonth.split('-').map(Number);
    const daysInMonth = yr && mo ? new Date(yr, mo, 0).getDate() : 31;

    let totalHours = 0;
    let normalHours = 0;
    let otHours = 0;
    let sunHours = 0;
    let phHours = 0;
    let taxiTrips = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dIso = `${targetMonth}-${String(day).padStart(2, '0')}`;
      const dayLog = activeStore.dailyLogs && activeStore.dailyLogs[dIso];

      if (dayLog && dayLog.locked && Array.isArray(dayLog.entries)) {
        const match = dayLog.entries.find(
          e => (e.empId || e.employeeId) === emp.id ||
            (emp.pilotNumber && String(e.pilotNumber) === String(emp.pilotNumber))
        );
        if (match && !match.nsoFlag) {
          const hrs = round2(match.hours != null ? match.hours : match.decimalHours);
          const dt = PayrollStore.parseISODate(dIso);
          const isSun = dt && dt.getDay() === 0;
          const isPh = PayrollStore.isPublicHoliday(dIso);

          totalHours = round2(totalHours + hrs);
          if (isPh) {
            phHours = round2(phHours + hrs);
          } else if (isSun) {
            sunHours = round2(sunHours + hrs);
          } else {
            const ord = Math.min(hrs, 9);
            normalHours = round2(normalHours + ord);
            otHours = round2(otHours + Math.max(0, round2(hrs - 9)));
          }
          if (emp.taxiEligible !== false && (match.taxi || Number(match.taxiTrip) > 0) && hrs > 0) {
            taxiTrips += 1;
          }
        }
      }

      const leaveHrs = PayrollStore.getLeaveHoursForDate(activeStore.leaveRecords, emp.id, dIso);
      if (leaveHrs > 0) {
        normalHours = round2(normalHours + leaveHrs);
        totalHours = round2(totalHours + leaveHrs);
      }
    }

    return {
      totalHours,
      normalHours,
      otHours,
      sunHours,
      phHours,
      taxiTrips,
      taxiAmount: round2(taxiTrips * 10)
    };
  }

  function renderTimesheetMatrix() {
    const state = PayrollStore.getState();
    const monIso = state.activeWeekStart || PayrollStore.getMondayOfWeek(PayrollStore.todayISO());
    const sunIso = PayrollStore.addDaysISO(monIso, 6);
    const deptFilterEl = document.getElementById('tsDeptFilter');
    const deptFilter = deptFilterEl ? deptFilterEl.value : 'ALL';

    const weekLbl = document.getElementById('tsWeekLabel');
    if (weekLbl) weekLbl.textContent = `${monIso} to ${sunIso}`;

    const sheet = calculateWeeklyTimesheet(monIso, deptFilter);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('tsKpiNormal', sheet.totals.normalHours.toFixed(2));
    setTxt('tsKpiOt', sheet.totals.otHours.toFixed(2));
    setTxt('tsKpiSun', sheet.totals.sunHours.toFixed(2));
    setTxt('tsKpiPh', sheet.totals.phHours.toFixed(2));
    setTxt('tsKpiTotal', sheet.totals.totalHours.toFixed(2));
    setTxt('tsKpiTaxi', String(sheet.totals.taxiTrips));

    const thead = document.getElementById('tsHeaderRow');
    const tbody = document.getElementById('tsTableBody');
    const tfoot = document.getElementById('tsFooterRow');
    if (!thead || !tbody || !tfoot) return;

    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const dayHeaders = dayNames.map((dn, idx) => {
      const dIso = PayrollStore.addDaysISO(monIso, idx);
      const isPh = PayrollStore.isPublicHoliday(dIso);
      const dd = dIso.slice(8, 10);
      return `<th class="p-2 text-right whitespace-nowrap">${dn} ${dd}${isPh ? ' <span class="text-[9px] px-1 rounded bg-[#FBEAEA] text-[#7F2D2D]">PH</span>' : ''}</th>`;
    }).join('');

    thead.innerHTML = `
      <tr>
        <th class="p-2">Pilot #</th>
        <th class="p-2">Employee</th>
        <th class="p-2">Department</th>
        ${dayHeaders}
        <th class="p-2 text-right">Normal</th>
        <th class="p-2 text-right">OT 1.5x</th>
        <th class="p-2 text-right">Sun 1.5x</th>
        <th class="p-2 text-right">PH 2.0x</th>
        <th class="p-2 text-right">Total Hrs</th>
        <th class="p-2 text-center">Taxi</th>
        <th class="p-2">Compliance</th>
      </tr>
    `;

    if (sheet.rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="17" class="p-6 text-center text-slate-400">No staff or locked shifts found for ${PayrollStore.escapeHtml(monIso)} to ${PayrollStore.escapeHtml(sunIso)}. Lock daily shifts in Tab 1 first.</td></tr>`;
      tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = sheet.rows.map(r => {
      const deptLabel = PayrollStore.getDeptLabel(r.emp.dept);
      const pnlGroup = PayrollStore.getPnlDeptGroup(r.emp.dept);
      const deptBadgeCls = pnlGroup === 'BOH'
        ? 'bg-[#E8F1FA] text-[#1E3B56] border-[#C5D8EB]'
        : pnlGroup === 'FOH'
          ? 'bg-[#E5F3EC] text-[#1E523A] border-[#BFE0CF]'
          : 'bg-[#F1F5F9] text-slate-700 border-slate-300';

      const dayCells = r.daily.map(d => {
        if (d.nsoFlag) {
          return `<td class="p-2 text-right font-mono font-bold bg-[#FBEAEA] text-[#7F2D2D]" title="${PayrollStore.escapeHtml(d.punches)}">NSO</td>`;
        }
        if (d.workedHours > 11) {
          return `<td class="p-2 text-right font-mono font-bold bg-[#FBF3E4] text-[#73511B]" title="${PayrollStore.escapeHtml(d.punches)}">${d.hours.toFixed(2)}</td>`;
        }
        if (d.hours > 0) {
          const lvTag = d.paidLeaveHours > 0 ? ' (L)' : '';
          return `<td class="p-2 text-right font-mono text-slate-800" title="${PayrollStore.escapeHtml(d.punches)}">${d.hours.toFixed(2)}${lvTag}</td>`;
        }
        return '<td class="p-2 text-right font-mono text-slate-300">-</td>';
      }).join('');

      let statusBadge = '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">OK</span>';
      if (r.hasNso) {
        statusBadge = '<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">NSO Void</span>';
      } else if (r.hasBceaAlert) {
        statusBadge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] text-[10px] font-semibold">BCEA &gt;11h/55h</span>';
      }

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 font-mono text-slate-600">${PayrollStore.escapeHtml(r.emp.pilotNumber || '-')}</td>
          <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(r.emp.fullName)}</td>
          <td class="p-2"><span class="px-2 py-0.5 rounded border text-[10px] font-semibold ${deptBadgeCls}">${PayrollStore.escapeHtml(deptLabel)}</span></td>
          ${dayCells}
          <td class="p-2 text-right font-mono text-slate-800">${r.normalHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono text-slate-800">${r.otHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono text-slate-800">${r.sunHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono text-slate-800">${r.phHours.toFixed(2)}</td>
          <td class="p-2 text-right font-mono font-bold text-slate-900">${r.totalHours.toFixed(2)}</td>
          <td class="p-2 text-center font-mono text-[#234869]">${r.taxiTrips > 0 ? `${r.taxiTrips} (R${r.taxiAmount})` : '-'}</td>
          <td class="p-2">${statusBadge}</td>
        </tr>
      `;
    }).join('');

    const dayFootCells = sheet.totals.daily.map(v => `<td class="p-2 text-right font-mono">${v.toFixed(2)}</td>`).join('');
    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="p-2 text-slate-800">WEEKLY TOTALS (${sheet.rows.length} Staff)</td>
        ${dayFootCells}
        <td class="p-2 text-right font-mono">${sheet.totals.normalHours.toFixed(2)}</td>
        <td class="p-2 text-right font-mono">${sheet.totals.otHours.toFixed(2)}</td>
        <td class="p-2 text-right font-mono">${sheet.totals.sunHours.toFixed(2)}</td>
        <td class="p-2 text-right font-mono">${sheet.totals.phHours.toFixed(2)}</td>
        <td class="p-2 text-right font-mono text-[#1E523A]">${sheet.totals.totalHours.toFixed(2)}</td>
        <td class="p-2 text-center font-mono text-[#234869]">${sheet.totals.taxiTrips} (R${sheet.totals.taxiAmount})</td>
        <td class="p-2"></td>
      </tr>
    `;
  }

  function exportTimesheetCsv() {
    const state = PayrollStore.getState();
    const meta = PayrollStore.getActiveStoreMeta();
    const monIso = state.activeWeekStart || PayrollStore.getMondayOfWeek(PayrollStore.todayISO());
    const deptFilterEl = document.getElementById('tsDeptFilter');
    const sheet = calculateWeeklyTimesheet(monIso, deptFilterEl ? deptFilterEl.value : 'ALL');

    const headers = [
      'Branch', 'Week Start', 'Week End', 'Pilot #', 'Employee Name', 'Department', 'P&L Group',
      'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
      'Normal Hrs', 'OT 1.5x Hrs', 'Sunday 1.5x Hrs', 'Public Holiday 2.0x Hrs',
      'Total Paid Hrs', 'Taxi Trips', 'Taxi Amount (R)'
    ];

    const lines = [headers.join(',')];
    sheet.rows.forEach(r => {
      const cols = [
        `"${meta.name.replace(/"/g, '""')}"`,
        sheet.weekStart,
        sheet.weekEnd,
        `"${String(r.emp.pilotNumber || '').replace(/"/g, '""')}"`,
        `"${String(r.emp.fullName || '').replace(/"/g, '""')}"`,
        `"${PayrollStore.getDeptLabel(r.emp.dept).replace(/"/g, '""')}"`,
        PayrollStore.getPnlDeptGroup(r.emp.dept),
        ...r.daily.map(d => (d.nsoFlag ? 'NSO' : d.hours.toFixed(2))),
        r.normalHours.toFixed(2),
        r.otHours.toFixed(2),
        r.sunHours.toFixed(2),
        r.phHours.toFixed(2),
        r.totalHours.toFixed(2),
        r.taxiTrips,
        r.taxiAmount.toFixed(2)
      ];
      lines.push(cols.join(','));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meta.code}_Timesheet_${sheet.weekStart}_to_${sheet.weekEnd}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    PayrollStore.showToast(`Exported weekly timesheet CSV (${sheet.rows.length} rows).`, 'success');
  }

  function initHoursRules() {
    document.getElementById('tsDeptFilter')?.addEventListener('change', renderTimesheetMatrix);
    document.getElementById('btnRecalcTimesheet')?.addEventListener('click', () => {
      renderTimesheetMatrix();
      PayrollStore.showToast('Recalculated weekly timesheet hours.', 'info');
    });
    document.getElementById('btnExportTimesheetCsv')?.addEventListener('click', exportTimesheetCsv);

    window.addEventListener('stateChanged', renderTimesheetMatrix);
    window.addEventListener('dayLocked', renderTimesheetMatrix);

    renderTimesheetMatrix();
  }

  global.HoursRules = {
    calculateEmployeeWeek,
    calculateWeeklyTimesheet,
    calculateEmployeeMonthHours,
    renderTimesheetMatrix,
    exportTimesheetCsv
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHoursRules);
  } else {
    initHoursRules();
  }
})(window);
