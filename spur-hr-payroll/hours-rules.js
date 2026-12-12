/* ============================================================================
   FILE 4 OF 6: hours-rules.js
   Weekly Timesheet Ledger (Mon–Sun), BCEA 9h/day & 45h/week Ordinary Cap,
   Sunday 1.5x, Public Holiday 2.0x, Inline Cell Overrides, & Hours Sheet Export
   ============================================================================ */
(function () {
  'use strict';

  var TAXI_RATE_PER_SHIFT = 10.00;
  var DAILY_ORDINARY_CAP_MINS = 9 * 60;   // 540 mins (9.00h)
  var WEEKLY_ORDINARY_CAP_MINS = 45 * 60; // 2700 mins (45.00h)
  var DAILY_BCEA_ALERT_MINS = 11 * 60;    // 660 mins (11.00h)
  var WEEKLY_BCEA_ALERT_MINS = 55 * 60;   // 3300 mins (55.00h)

  function getAdjustmentKey(weekStart, empId) {
    return weekStart + '__' + empId;
  }

  function getWeeklyAdjustment(store, weekStart, empId) {
    var key = getAdjustmentKey(weekStart, empId);
    if (!store.weeklyAdjustments[key]) {
      store.weeklyAdjustments[key] = {
        incentive: 0,
        overrideNormal: null,
        overrideSun: null,
        overrideOt: null,
        overridePh: null
      };
    }
    return store.weeklyAdjustments[key];
  }

  // ==========================================================================
  // CORE WEEKLY HOURS & BCEA BUCKET CALCULATOR (Mon–Sun)
  // ==========================================================================
  function computeEmployeeWeekHours(store, emp, weekDays) {
    var days = [];
    var rawOrdinaryMins = 0; // Mon–Sat up to 9h/day
    var dailyOtMins = 0;     // Mon–Sat excess > 9h/day
    var sunMins = 0;         // Sunday (non-PH) -> 1.5x
    var phMins = 0;          // Public Holiday -> 2.0x
    var totalActualMins = 0;
    var lateDays = 0;
    var hasNso = false;
    var hasDailyOver11h = false;

    weekDays.forEach(function (wd) {
      var log = store.dailyLogs[wd.dateStr];
      var entry = null;
      if (log && Array.isArray(log.entries)) {
        entry = log.entries.find(function (item) { return item.empId === emp.id; }) || null;
      }

      if (!entry) {
        days.push({
          dateStr: wd.dateStr,
          dayShort: wd.dayShort,
          shortDate: wd.shortDate,
          isSunday: wd.isSunday,
          isPublicHoliday: wd.isPublicHoliday,
          status: 'OFF', // 'OFF' | 'WORKED' | 'NSO'
          finalMins: 0,
          finalDec: 0,
          taxiPaid: false,
          breakDedMins: 0,
          manualOverride: false,
          over11h: false
        });
        return;
      }

      if (entry.nsoFlag) {
        hasNso = true;
        days.push({
          dateStr: wd.dateStr,
          dayShort: wd.dayShort,
          shortDate: wd.shortDate,
          isSunday: wd.isSunday,
          isPublicHoliday: wd.isPublicHoliday,
          status: 'NSO',
          finalMins: 0,
          finalDec: 0,
          taxiPaid: false,
          breakDedMins: 0,
          manualOverride: Boolean(entry.manualOverride),
          over11h: false
        });
        return;
      }

      var mins = Math.max(0, Math.round(Number(entry.finalMins) || 0));
      var over11h = mins > DAILY_BCEA_ALERT_MINS;
      if (over11h) hasDailyOver11h = true;

      totalActualMins += mins;
      if (entry.taxiPaid && mins > 0) {
        lateDays++;
      }

      // Route minutes into Public Holiday (2.0x), Sunday (1.5x), or Mon–Sat Ordinary/OT
      if (wd.isPublicHoliday) {
        phMins += mins;
      } else if (wd.isSunday) {
        sunMins += mins;
      } else {
        var dayOrd = Math.min(DAILY_ORDINARY_CAP_MINS, mins);
        var dayOt = Math.max(0, mins - DAILY_ORDINARY_CAP_MINS);
        rawOrdinaryMins += dayOrd;
        dailyOtMins += dayOt;
      }

      days.push({
        dateStr: wd.dateStr,
        dayShort: wd.dayShort,
        shortDate: wd.shortDate,
        isSunday: wd.isSunday,
        isPublicHoliday: wd.isPublicHoliday,
        status: mins > 0 ? 'WORKED' : 'OFF',
        finalMins: mins,
        finalDec: HRPPdf.minsToDecimalHours(mins),
        taxiPaid: Boolean(entry.taxiPaid && mins > 0),
        breakDedMins: Number(entry.breakDedMins) || 0,
        manualOverride: Boolean(entry.manualOverride),
        over11h: over11h
      });
    });

    // Enforce BCEA 45.00h (2,700 mins) weekly ordinary cap across Mon–Sat ordinary hours
    var cappedNormalMins = Math.min(WEEKLY_ORDINARY_CAP_MINS, rawOrdinaryMins);
    var weeklyExcessOtMins = Math.max(0, rawOrdinaryMins - WEEKLY_ORDINARY_CAP_MINS);
    var totalOtMins = dailyOtMins + weeklyExcessOtMins;

    var autoNormalDec = HRPPdf.minsToDecimalHours(cappedNormalMins);
    var autoSunDec = HRPPdf.minsToDecimalHours(sunMins);
    var autoOtDec = HRPPdf.minsToDecimalHours(totalOtMins);
    var autoPhDec = HRPPdf.minsToDecimalHours(phMins);

    var weekStart = weekDays[0] ? weekDays[0].dateStr : HRPApp.state.activeWeekStart;
    var adj = getWeeklyAdjustment(store, weekStart, emp.id);

    var normalDec = (adj.overrideNormal !== null && adj.overrideNormal !== undefined && adj.overrideNormal !== '')
      ? Number(adj.overrideNormal)
      : autoNormalDec;
    var sunDec = (adj.overrideSun !== null && adj.overrideSun !== undefined && adj.overrideSun !== '')
      ? Number(adj.overrideSun)
      : autoSunDec;
    var otDec = (adj.overrideOt !== null && adj.overrideOt !== undefined && adj.overrideOt !== '')
      ? Number(adj.overrideOt)
      : autoOtDec;
    var phDec = (adj.overridePh !== null && adj.overridePh !== undefined && adj.overridePh !== '')
      ? Number(adj.overridePh)
      : autoPhDec;

    var hasBucketOverride = (
      (adj.overrideNormal !== null && adj.overrideNormal !== undefined && adj.overrideNormal !== '') ||
      (adj.overrideSun !== null && adj.overrideSun !== undefined && adj.overrideSun !== '') ||
      (adj.overrideOt !== null && adj.overrideOt !== undefined && adj.overrideOt !== '') ||
      (adj.overridePh !== null && adj.overridePh !== undefined && adj.overridePh !== '')
    );

    var weeklyOver55h = totalActualMins > WEEKLY_BCEA_ALERT_MINS;
    var taxiAmount = Number((lateDays * TAXI_RATE_PER_SHIFT).toFixed(2));

    return {
      emp: emp,
      days: days,
      cappedNormalMins: cappedNormalMins,
      sunMins: sunMins,
      totalOtMins: totalOtMins,
      phMins: phMins,
      totalActualMins: totalActualMins,
      actualHHMM: HRPPdf.minsToHHMM(totalActualMins),
      actualDec: HRPPdf.minsToDecimalHours(totalActualMins),
      normalDec: Number(normalDec.toFixed(2)),
      sunDec: Number(sunDec.toFixed(2)),
      otDec: Number(otDec.toFixed(2)),
      phDec: Number(phDec.toFixed(2)),
      weeklyExcessOtMins: weeklyExcessOtMins,
      hasBucketOverride: hasBucketOverride,
      lateDays: lateDays,
      taxiAmount: taxiAmount,
      hasNso: hasNso,
      hasDailyOver11h: hasDailyOver11h,
      weeklyOver55h: weeklyOver55h
    };
  }

  function computeWeeklySheet(weekStartStr) {
    var store = HRPApp.getActiveStore();
    var mon = HRPApp.getMondayOfDate(weekStartStr || HRPApp.state.activeWeekStart);
    var weekDays = HRPApp.getWeekDates(mon, store.publicHolidays);

    var rows = [];
    store.employees.forEach(function (emp) {
      var row = computeEmployeeWeekHours(store, emp, weekDays);
      // Include active employees + any resigned employee who logged hours in this week
      if (emp.status === 'ACTIVE' || row.totalActualMins > 0 || row.hasNso) {
        rows.push(row);
      }
    });

    // Sort by Pilot Number numerically where present, then Full Name
    rows.sort(function (a, b) {
      var pa = parseInt(a.emp.pilotNumber, 10);
      var pb = parseInt(b.emp.pilotNumber, 10);
      if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
      if (!isNaN(pa) && isNaN(pb)) return -1;
      if (isNaN(pa) && !isNaN(pb)) return 1;
      return String(a.emp.fullName || '').localeCompare(String(b.emp.fullName || ''));
    });

    var totals = {
      actualMins: 0,
      normalDec: 0,
      sunDec: 0,
      otDec: 0,
      phDec: 0,
      lateDays: 0,
      taxiAmount: 0
    };

    rows.forEach(function (r) {
      totals.actualMins += r.totalActualMins;
      totals.normalDec += r.normalDec;
      totals.sunDec += r.sunDec;
      totals.otDec += r.otDec;
      totals.phDec += r.phDec;
      totals.lateDays += r.lateDays;
      totals.taxiAmount += r.taxiAmount;
    });

    return {
      weekStart: mon,
      weekEnd: weekDays[6].dateStr,
      weekDays: weekDays,
      rows: rows,
      totals: {
        actualMins: totals.actualMins,
        actualHHMM: HRPPdf.minsToHHMM(totals.actualMins),
        normalDec: Number(totals.normalDec.toFixed(2)),
        sunDec: Number(totals.sunDec.toFixed(2)),
        otDec: Number(totals.otDec.toFixed(2)),
        phDec: Number(totals.phDec.toFixed(2)),
        lateDays: totals.lateDays,
        taxiAmount: Number(totals.taxiAmount.toFixed(2))
      }
    };
  }

  // ==========================================================================
  // MONTHLY HOURS AGGREGATOR (For Monthly Salaries & uFiling CSV)
  // ==========================================================================
  function computeMonthlyHoursSummary(monthStr) {
    var store = HRPApp.getActiveStore();
    var ym = monthStr || HRPApp.state.activeMonth || '2026-12';
    var phSet = new Set(store.publicHolidays || []);

    var byEmp = {};
    store.employees.forEach(function (emp) {
      byEmp[emp.id] = {
        emp: emp,
        totalMins: 0,
        ordinaryMins: 0,
        sunMins: 0,
        otMins: 0,
        phMins: 0,
        daysWorked: 0,
        lateDays: 0
      };
    });

    Object.keys(store.dailyLogs).forEach(function (dateStr) {
      if (dateStr.slice(0, 7) !== ym) return;
      var log = store.dailyLogs[dateStr];
      if (!log || !Array.isArray(log.entries)) return;

      var dt = HRPApp.parseISODate(dateStr);
      var isSunday = dt ? dt.getUTCDay() === 0 : false;
      var isPH = phSet.has(dateStr);

      log.entries.forEach(function (entry) {
        if (!entry.empId || entry.nsoFlag) return;
        var mins = Math.max(0, Math.round(Number(entry.finalMins) || 0));
        if (mins <= 0) return;

        if (!byEmp[entry.empId]) {
          var empObj = store.employees.find(function (e) { return e.id === entry.empId; });
          if (!empObj) return;
          byEmp[entry.empId] = {
            emp: empObj,
            totalMins: 0,
            ordinaryMins: 0,
            sunMins: 0,
            otMins: 0,
            phMins: 0,
            daysWorked: 0,
            lateDays: 0
          };
        }

        var rec = byEmp[entry.empId];
        rec.totalMins += mins;
        rec.daysWorked += 1;
        if (entry.taxiPaid) rec.lateDays += 1;

        if (isPH) {
          rec.phMins += mins;
        } else if (isSunday) {
          rec.sunMins += mins;
        } else {
          rec.ordinaryMins += Math.min(DAILY_ORDINARY_CAP_MINS, mins);
          rec.otMins += Math.max(0, mins - DAILY_ORDINARY_CAP_MINS);
        }
      });
    });

    // Convert minutes to decimal hours
    Object.keys(byEmp).forEach(function (empId) {
      var r = byEmp[empId];
      r.totalDec = HRPPdf.minsToDecimalHours(r.totalMins);
      r.ordinaryDec = HRPPdf.minsToDecimalHours(r.ordinaryMins);
      r.sunDec = HRPPdf.minsToDecimalHours(r.sunMins);
      r.otDec = HRPPdf.minsToDecimalHours(r.otMins);
      r.phDec = HRPPdf.minsToDecimalHours(r.phMins);
    });

    return byEmp;
  }

  // ==========================================================================
  // DIRECT CELL EDITING & PUBLIC HOLIDAY TOGGLING IN TIMESHEET LEDGER
  // ==========================================================================
  function togglePublicHoliday(dateStr) {
    var store = HRPApp.getActiveStore();
    var idx = store.publicHolidays.indexOf(dateStr);
    if (idx === -1) {
      store.publicHolidays.push(dateStr);
      store.publicHolidays.sort();
      HRPApp.toast('Marked ' + dateStr + ' as Public Holiday (2.0x).', 'info');
    } else {
      store.publicHolidays.splice(idx, 1);
      HRPApp.toast('Removed Public Holiday flag from ' + dateStr + '.', 'info');
    }
    HRPApp.saveState();
    renderTimesheetLedger();
    HRPApp.emit('stateChanged', HRPApp.state);
  }

  function parseCellDurationInput(raw) {
    var s = String(raw || '').trim();
    if (!s || s === '0' || s === '0:00' || /^off$/i.test(s) || s === '-') {
      return { type: 'OFF', mins: 0 };
    }
    if (/^nso$/i.test(s) || /^nsi$/i.test(s)) {
      return { type: 'NSO', mins: 0 };
    }
    var hm = s.match(/^(\d{1,2}):(\d{2})$/);
    if (hm) {
      var mins = parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10);
      if (mins >= 0 && mins <= 1440) return { type: 'WORKED', mins: mins };
    }
    var dec = parseFloat(s);
    if (!isNaN(dec) && dec >= 0 && dec <= 24) {
      return { type: dec === 0 ? 'OFF' : 'WORKED', mins: Math.round(dec * 60) };
    }
    return null;
  }

  function editSingleDayCell(empId, dateStr) {
    var store = HRPApp.getActiveStore();
    var emp = store.employees.find(function (e) { return e.id === empId; });
    if (!emp) return;

    var log = store.dailyLogs[dateStr];
    var existing = (log && Array.isArray(log.entries))
      ? log.entries.find(function (item) { return item.empId === empId; })
      : null;

    var currentDisplay = 'OFF';
    if (existing) {
      currentDisplay = existing.nsoFlag ? 'NSO' : HRPPdf.minsToHHMM(existing.finalMins);
    }

    var input = window.prompt(
      emp.fullName + ' — ' + dateStr + '\n' +
      'Enter worked hours as HH:MM (e.g. 08:30) or decimal (e.g. 8.5),\n' +
      'enter NSO to void for missing clock-out, or leave blank / 0 for OFF:',
      currentDisplay === 'OFF' ? '' : currentDisplay
    );
    if (input === null) return; // User cancelled

    var parsed = parseCellDurationInput(input);
    if (!parsed) {
      HRPApp.toast('Invalid format. Use HH:MM (e.g. 08:30), decimal (8.5), NSO, or blank.', 'warn');
      return;
    }

    if (!store.dailyLogs[dateStr]) {
      store.dailyLogs[dateStr] = {
        dateStr: dateStr,
        locked: true,
        lockedAt: new Date().toISOString(),
        entries: []
      };
    }

    var entries = store.dailyLogs[dateStr].entries;
    var entryIdx = entries.findIndex(function (item) { return item.empId === empId; });

    if (parsed.type === 'OFF') {
      if (entryIdx !== -1) entries.splice(entryIdx, 1);
    } else {
      var taxiDefault = existing ? Boolean(existing.taxiPaid) : Boolean(emp.taxiEligible);
      var taxiFlag = false;
      if (parsed.type === 'WORKED' && emp.taxiEligible) {
        taxiFlag = window.confirm(
          'Did ' + emp.fullName + ' clock out after 18:00 on ' + dateStr + ' (R10 Night Shift / Taxi Allowance)?\n\nOK = Yes (R10) | Cancel = No'
        );
      } else if (parsed.type === 'WORKED') {
        taxiFlag = taxiDefault;
      }

      var newRecord = {
        empId: emp.id,
        pilotNumber: emp.pilotNumber || '',
        pdfName: emp.pdfAlias || emp.fullName,
        punches: existing && Array.isArray(existing.punches) ? existing.punches : [],
        rawMins: parsed.mins,
        breakMins: existing ? (existing.breakMins || 0) : 0,
        breakDedMins: 0,
        finalMins: parsed.type === 'NSO' ? 0 : parsed.mins,
        finalDec: parsed.type === 'NSO' ? 0 : HRPPdf.minsToDecimalHours(parsed.mins),
        lateShift: taxiFlag,
        taxiPaid: taxiFlag,
        nsoFlag: parsed.type === 'NSO',
        manualOverride: true,
        auditNotes: [parsed.type === 'NSO' ? 'Ledger Override: NSO' : ('Ledger Override: ' + HRPPdf.minsToHHMM(parsed.mins))]
      };

      if (entryIdx !== -1) {
        entries[entryIdx] = newRecord;
      } else {
        entries.push(newRecord);
      }
      store.dailyLogs[dateStr].locked = true;
    }

    HRPApp.saveState();
    HRPApp.renderLockedDaysStrip();
    HRPApp.evaluateComplianceAlerts();
    renderTimesheetLedger();
    HRPApp.emit('stateChanged', HRPApp.state);
    HRPApp.toast('Updated ' + emp.fullName + ' for ' + dateStr + '.', 'success');
  }

  // ==========================================================================
  // RENDER WEEKLY TIMESHEET LEDGER TABLE (PANEL 2)
  // ==========================================================================
  function matchesDeptFilter(empDept, filterVal) {
    if (!filterVal || filterVal === 'ALL') return true;
    if (filterVal === 'BOH') return empDept === 'BOH' || empDept === 'CHILD_MINDER';
    if (filterVal === 'FOH') return empDept === 'FOH';
    if (filterVal === 'MANAGER') {
      return empDept === 'MANAGER_BOH' || empDept === 'MANAGER_FOH' || empDept === 'MANAGER_SPLIT';
    }
    return true;
  }

  function renderTimesheetLedger() {
    var tbody = document.getElementById('timesheetTableBody');
    var headerRow = document.getElementById('tsWeekHeaderRow');
    if (!tbody || !headerRow) return;

    var sheet = computeWeeklySheet(HRPApp.state.activeWeekStart);
    var query = (document.getElementById('tsSearchInput')?.value || '').trim().toLowerCase();
    var deptFilter = document.getElementById('tsDeptFilter')?.value || 'ALL';

    // Update dynamic Mon-Sun column headers with exact dates and clickable PH toggles
    var ths = headerRow.querySelectorAll('th');
    sheet.weekDays.forEach(function (wd, idx) {
      var th = ths[idx + 2];
      if (!th) return;
      var phTag = wd.isPublicHoliday
        ? '<span class="block text-[10px] bg-purple-600 text-white rounded px-1 mt-0.5">PH 2.0x</span>'
        : (wd.isSunday ? '<span class="block text-[10px] text-sky-300 font-normal">1.5x</span>' : '<span class="block text-[10px] text-slate-400 font-normal">' + wd.shortDate + '</span>');
      th.innerHTML = '<button type="button" data-toggle-ph="' + wd.dateStr + '" title="Click to toggle Public Holiday (2.0x)" class="w-full text-center hover:text-amber-300">' +
        wd.dayShort + (wd.isPublicHoliday || wd.isSunday ? ' ' + wd.shortDate : '') +
        phTag +
        '</button>';
    });

    headerRow.querySelectorAll('[data-toggle-ph]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        togglePublicHoliday(btn.getAttribute('data-toggle-ph'));
      });
    });

    var filteredRows = sheet.rows.filter(function (r) {
      if (!matchesDeptFilter(r.emp.dept, deptFilter)) return false;
      if (!query) return true;
      var hay = [r.emp.fullName, r.emp.pdfAlias, r.emp.pilotNumber, r.emp.idNumber, r.emp.jobTitle].join(' ').toLowerCase();
      return hay.indexOf(query) !== -1;
    });

    // Update KPI summary cards (reflecting filtered view)
    var fActualMins = 0, fNorm = 0, fSun = 0, fOt = 0, fPh = 0, fTaxi = 0;
    filteredRows.forEach(function (r) {
      fActualMins += r.totalActualMins;
      fNorm += r.normalDec;
      fSun += r.sunDec;
      fOt += r.otDec;
      fPh += r.phDec;
      fTaxi += r.taxiAmount;
    });

    document.getElementById('tsTotalActual').textContent = HRPPdf.minsToHHMM(fActualMins);
    document.getElementById('tsTotalNormal').textContent = fNorm.toFixed(2);
    document.getElementById('tsTotalSunday').textContent = fSun.toFixed(2);
    document.getElementById('tsTotalOvertime').textContent = fOt.toFixed(2);
    document.getElementById('tsTotalPH').textContent = fPh.toFixed(2);
    document.getElementById('tsTotalTaxi').textContent = HRPApp.formatCurrency(fTaxi);

    if (filteredRows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="16" class="p-6 text-center text-slate-400">No employees found for this filter. Import daily PDFs in Tab 1 or click any day cell to enter hours manually.</td></tr>';
      return;
    }

    tbody.innerHTML = filteredRows.map(function (r) {
      var emp = r.emp;
      var rowWarn = r.weeklyOver55h ? 'bg-rose-50/60' : 'hover:bg-slate-50';

      var dayCellsHtml = r.days.map(function (d) {
        var cellText = '—';
        var cellCls = 'text-slate-400 hover:bg-sky-50';

        if (d.status === 'NSO') {
          cellText = 'NSO';
          cellCls = 'bg-rose-100 text-rose-800 font-bold hover:bg-rose-200';
        } else if (d.status === 'WORKED') {
          cellText = HRPPdf.minsToHHMM(d.finalMins);
          if (d.over11h) {
            cellCls = 'bg-amber-100 text-amber-900 font-bold hover:bg-amber-200';
          } else if (d.isPublicHoliday) {
            cellCls = 'bg-purple-50 text-purple-900 font-semibold hover:bg-purple-100';
          } else if (d.isSunday) {
            cellCls = 'bg-sky-50 text-sky-900 font-semibold hover:bg-sky-100';
          } else {
            cellCls = 'text-slate-900 font-semibold hover:bg-sky-50';
          }
        }

        var lateDot = d.taxiPaid ? '<span title="Night Shift / Taxi (>18:00)" class="inline-block w-1.5 h-1.5 rounded-full bg-emerald-600 ml-1 align-middle"></span>' : '';
        return '<td class="p-1.5 text-center font-mono border-l border-slate-100">' +
          '<button type="button" data-edit-cell="' + emp.id + '|' + d.dateStr + '" title="Click to edit shift or NSO" class="w-full py-1 px-1 rounded transition ' + cellCls + '">' +
            cellText + lateDot +
          '</button>' +
        '</td>';
      }).join('');

      var payTag = emp.payType === 'MONTHLY_SALARY'
        ? '<span class="ml-1 text-[10px] px-1 py-0.2 rounded bg-purple-100 text-purple-800">Monthly</span>'
        : (emp.payType === 'WEEKLY_FIXED' ? '<span class="ml-1 text-[10px] px-1 py-0.2 rounded bg-amber-100 text-amber-800">Fixed</span>' : '');

      var actualBadge = r.weeklyOver55h
        ? '<span class="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold" title="Exceeds 55h weekly BCEA cap">' + r.actualHHMM + '</span>'
        : '<span class="font-bold text-slate-900">' + r.actualHHMM + '</span>';

      return '<tr class="' + rowWarn + '">' +
        '<td class="p-2 font-semibold text-slate-900 whitespace-nowrap">' +
          HRPApp.escapeHtml(emp.fullName) + payTag +
        '</td>' +
        '<td class="p-2 font-mono text-slate-600 whitespace-nowrap">' + HRPApp.escapeHtml(emp.idNumber) + '</td>' +
        dayCellsHtml +
        '<td class="p-2 text-right font-mono font-semibold bg-slate-50">' + r.normalDec.toFixed(2) + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold text-sky-800 bg-slate-50">' + r.sunDec.toFixed(2) + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold text-amber-800 bg-slate-50">' + r.otDec.toFixed(2) + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold text-purple-800 bg-slate-50">' + r.phDec.toFixed(2) + '</td>' +
        '<td class="p-2 text-right font-mono bg-slate-100">' + actualBadge + '</td>' +
        '<td class="p-2 text-center font-mono">' + r.lateDays + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold text-emerald-800">' + HRPApp.formatCurrency(r.taxiAmount) + '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-edit-cell]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.getAttribute('data-edit-cell').split('|');
        editSingleDayCell(parts[0], parts[1]);
      });
    });
  }

  // ==========================================================================
  // EXPORT WEEKLY HOURS SHEET (.XLSX)
  // ==========================================================================
  function exportWeeklyHoursXlsx() {
    if (!window.XLSX) {
      HRPApp.toast('Excel library (xlsx-js-style) not loaded.', 'error');
      return;
    }

    var store = HRPApp.getActiveStore();
    var sheet = computeWeeklySheet(HRPApp.state.activeWeekStart);

    var header = [
      'Pilot #', 'Employee Name', 'ID / Passport', 'Department', 'Pay Structure',
      'Mon (' + sheet.weekDays[0].shortDate + ')',
      'Tue (' + sheet.weekDays[1].shortDate + ')',
      'Wed (' + sheet.weekDays[2].shortDate + ')',
      'Thu (' + sheet.weekDays[3].shortDate + ')',
      'Fri (' + sheet.weekDays[4].shortDate + ')',
      'Sat (' + sheet.weekDays[5].shortDate + ')',
      'Sun (' + sheet.weekDays[6].shortDate + ')',
      'Normal (<=45h Dec)', 'Sunday 1.5x (Dec)', 'Overtime 1.5x (Dec)', 'Public Holiday 2.0x (Dec)',
      'Actual (HH:MM)', 'Late Shifts (>18:00)', 'Taxi Allowance (R)', 'BCEA Flags'
    ];

    var aoa = [
      [store.name + ' — Weekly Timesheet & Hours Breakdown'],
      ['Pay Period: Mon ' + sheet.weekStart + ' to Sun ' + sheet.weekEnd + ' | BCEA Rules: 9.00h/day & 45.00h/wk ordinary cap'],
      [],
      header
    ];

    sheet.rows.forEach(function (r) {
      var flags = [];
      if (r.hasNso) flags.push('NSO');
      if (r.hasDailyOver11h) flags.push('>11h Day');
      if (r.weeklyOver55h) flags.push('>55h Week');
      if (r.weeklyExcessOtMins > 0) flags.push('45h Cap OT');

      var dayVals = r.days.map(function (d) {
        if (d.status === 'NSO') return 'NSO';
        if (d.status === 'WORKED') return HRPPdf.minsToHHMM(d.finalMins);
        return '';
      });

      aoa.push([
        r.emp.pilotNumber || '',
        r.emp.fullName,
        String(r.emp.idNumber || ''),
        r.emp.dept,
        r.emp.payType,
        dayVals[0], dayVals[1], dayVals[2], dayVals[3], dayVals[4], dayVals[5], dayVals[6],
        r.normalDec,
        r.sunDec,
        r.otDec,
        r.phDec,
        r.actualHHMM,
        r.lateDays,
        r.taxiAmount,
        flags.join(', ')
      ]);
    });

    aoa.push([
      '', 'TOTALS', '', '', '', '', '', '', '', '', '', '',
      sheet.totals.normalDec,
      sheet.totals.sunDec,
      sheet.totals.otDec,
      sheet.totals.phDec,
      sheet.totals.actualHHMM,
      sheet.totals.lateDays,
      sheet.totals.taxiAmount,
      ''
    ]);

    var ws = XLSX.utils.aoa_to_sheet(aoa);

    // Style header row & force text format on ID/Passport column (col index 2) to preserve leading zeros
    var range = XLSX.utils.decode_range(ws['!ref']);
    for (var R = range.s.r; R <= range.e.r; R++) {
      for (var C = range.s.c; C <= range.e.c; C++) {
        var addr = XLSX.utils.encode_cell({ r: R, c: C });
        var cell = ws[addr];
        if (!cell) continue;

        if (R === 0) {
          cell.s = { font: { bold: true, sz: 13, color: { rgb: '0F172A' } } };
        } else if (R === 3) {
          cell.s = {
            font: { bold: true, color: { rgb: 'FFFFFF' } },
            fill: { fgColor: { rgb: '1E293B' } },
            alignment: { horizontal: 'center', vertical: 'center' }
          };
        } else if (R === range.e.r) {
          cell.s = {
            font: { bold: true },
            fill: { fgColor: { rgb: 'E2E8F0' } },
            border: { top: { style: 'thin', color: { rgb: '475569' } } }
          };
        }

        if (R >= 4 && C === 2) {
          cell.t = 's';
          cell.z = '@';
        }
        if (R >= 4 && C >= 12 && C <= 15) {
          cell.z = '0.00';
        }
        if (R >= 4 && C === 18) {
          cell.z = 'R #,##0.00';
        }
      }
    }

    ws['!cols'] = [
      { wch: 8 }, { wch: 24 }, { wch: 16 }, { wch: 14 }, { wch: 15 },
      { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 15 },
      { wch: 12 }, { wch: 13 }, { wch: 15 }, { wch: 18 }
    ];

    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Weekly Hours');
    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    XLSX.writeFile(wb, safeStore + '_Hours_' + sheet.weekStart + '.xlsx');
    HRPApp.toast('Exported Weekly Hours Excel sheet.', 'success');
  }

  // ==========================================================================
  // EXPOSE MODULE API & BIND DOM EVENTS
  // ==========================================================================
  window.HRPHours = {
    TAXI_RATE_PER_SHIFT: TAXI_RATE_PER_SHIFT,
    computeEmployeeWeekHours: computeEmployeeWeekHours,
    computeWeeklySheet: computeWeeklySheet,
    computeMonthlyHoursSummary: computeMonthlyHoursSummary,
    renderTimesheetLedger: renderTimesheetLedger
  };

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('tsSearchInput')?.addEventListener('input', renderTimesheetLedger);
    document.getElementById('tsDeptFilter')?.addEventListener('change', renderTimesheetLedger);
    document.getElementById('btnExportHoursSheet')?.addEventListener('click', exportWeeklyHoursXlsx);

    HRPApp.on('stateChanged', renderTimesheetLedger);
    HRPApp.on('dayLocked', renderTimesheetLedger);

    renderTimesheetLedger();
  });
})();
