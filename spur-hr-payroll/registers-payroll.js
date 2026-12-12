/* ============================================================================
   FILE 5 OF 6 (UPDATED): registers-payroll.js
   BCEA 25%-Capped Breakage & Shortage Register, Period-Aware Uniform & Loan
   Installment Schedules, Leave Tracker, Weekly Wages Engine, & Monthly Salaries
   (SARS 2026/27 PAYE + Age Rebates + UIF + SDL) Engine
   ============================================================================ */
(function () {
  'use strict';

  var UIF_MONTHLY_CEILING = 17712.00;
  var UIF_WEEKLY_CEILING = Number(((UIF_MONTHLY_CEILING * 12) / 52).toFixed(2)); // R4,087.38

  // SARS 2026/2027 Tax Year (1 March 2026 – 28 February 2027)
  var SARS_PRIMARY_REBATE_2027 = 17820.00;   // Under 65 (Tax-free threshold: R99,000/yr = R8,250/mo)
  var SARS_SECONDARY_REBATE_2027 = 9765.00;  // Age 65–74
  var SARS_TERTIARY_REBATE_2027 = 3249.00;   // Age 75+

  // ==========================================================================
  // SOUTH AFRICAN 2026/2027 MONTHLY PAYE CALCULATOR (WITH SA ID AGE REBATES)
  // ==========================================================================
  function getAgeFromSAID(idNumber, refDateStr) {
    var clean = String(idNumber || '').trim();
    if (!/^\d{13}$/.test(clean)) return 35;
    var yy = parseInt(clean.slice(0, 2), 10);
    var mm = parseInt(clean.slice(2, 4), 10) - 1;
    var dd = parseInt(clean.slice(4, 6), 10);
    var ref = refDateStr ? HRPApp.parseISODate(refDateStr) : new Date();
    var refYear = ref.getUTCFullYear();
    var fullYear = (yy <= (refYear % 100)) ? (2000 + yy) : (1900 + yy);
    var age = refYear - fullYear;
    if (ref.getUTCMonth() < mm || (ref.getUTCMonth() === mm && ref.getUTCDate() < dd)) {
      age--;
    }
    return age;
  }

  function calculateMonthlyPAYE(monthlyTaxableGross, idNumber, payDateStr) {
    var gross = Math.max(0, Number(monthlyTaxableGross) || 0);
    if (gross <= 0) return 0;

    var annual = gross * 12;
    var annualTax = 0;

    if (annual <= 245100) {
      annualTax = annual * 0.18;
    } else if (annual <= 383100) {
      annualTax = 44118 + (annual - 245100) * 0.26;
    } else if (annual <= 530200) {
      annualTax = 79998 + (annual - 383100) * 0.31;
    } else if (annual <= 695800) {
      annualTax = 125599 + (annual - 530200) * 0.36;
    } else if (annual <= 887000) {
      annualTax = 185215 + (annual - 695800) * 0.39;
    } else if (annual <= 1878600) {
      annualTax = 259783 + (annual - 887000) * 0.41;
    } else {
      annualTax = 666339 + (annual - 1878600) * 0.45;
    }

    var age = getAgeFromSAID(idNumber, payDateStr);
    var totalRebate = SARS_PRIMARY_REBATE_2027 +
      (age >= 65 ? SARS_SECONDARY_REBATE_2027 : 0) +
      (age >= 75 ? SARS_TERTIARY_REBATE_2027 : 0);

    var netAnnualTax = Math.max(0, annualTax - totalRebate);
    return Number((netAnnualTax / 12).toFixed(2));
  }

  // ==========================================================================
  // REGISTER & ADJUSTMENT HELPERS
  // ==========================================================================
  function getEffectiveHourlyRate(emp) {
    var rate = Number(emp.rate) || 0;
    if (emp.payType === 'WEEKLY_HOURLY') return rate;
    if (emp.payType === 'WEEKLY_FIXED') return rate / 45;
    if (emp.payType === 'MONTHLY_SALARY') return rate / 195; // 45h * 4.3333 wks
    return rate;
  }

  function getWeeklyAdj(store, weekStart, empId) {
    var key = weekStart + '__' + empId;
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

  function getMonthlyAdj(store, monthStr, empId) {
    var key = monthStr + '__' + empId;
    if (!store.monthlyAdjustments[key]) {
      store.monthlyAdjustments[key] = {
        incentive: 0,
        mealOverride: null,
        manualHours: null
      };
    }
    return store.monthlyAdjustments[key];
  }

  // ==========================================================================
  // PERIOD-AWARE UNIFORM & LOAN INSTALLMENT CALCULATORS
  // ==========================================================================
  function countWeeksBetween(startMonStr, targetMonStr) {
    var d1 = HRPApp.parseISODate(startMonStr);
    var d2 = HRPApp.parseISODate(targetMonStr);
    if (!d1 || !d2) return 0;
    return Math.round((d2 - d1) / (7 * 86400000));
  }

  function countMonthsBetween(startYm, targetYm) {
    var p1 = String(startYm || '').split('-');
    var p2 = String(targetYm || '').split('-');
    if (p1.length < 2 || p2.length < 2) return 0;
    return (parseInt(p2[0], 10) - parseInt(p1[0], 10)) * 12 +
      (parseInt(p2[1], 10) - parseInt(p1[1], 10));
  }

  function getUniformDueForWeek(uni, targetWeekMon) {
    var total = Math.max(0, Number(uni.totalCost) || 0);
    var inst = Math.max(0, Number(uni.weeklyInstallment) || 0);
    if (total <= 0 || inst <= 0) return { due: 0, remainingBefore: 0, remainingAfter: 0 };

    var startMon = uni.weekStart || HRPApp.getMondayOfDate(uni.issueDate);
    if (targetWeekMon < startMon) {
      return { due: 0, remainingBefore: total, remainingAfter: total };
    }

    var weeksElapsed = Math.max(0, countWeeksBetween(startMon, targetWeekMon));
    var manualPaid = Math.max(0, Number(uni.paidAmount) || 0);
    var scheduledPriorPaid = Number((weeksElapsed * inst).toFixed(2));
    var priorPaid = Math.min(total, Math.max(scheduledPriorPaid, Math.min(manualPaid, scheduledPriorPaid)));
    var remainingBefore = Math.max(0, Number((total - priorPaid).toFixed(2)));
    var due = Math.min(inst, remainingBefore);
    var remainingAfter = Math.max(0, Number((remainingBefore - due).toFixed(2)));

    return { due: due, remainingBefore: remainingBefore, remainingAfter: remainingAfter };
  }

  function getUniformRemainingAsOf(uni, refWeekMon) {
    var manualPaid = Math.max(0, Number(uni.paidAmount) || 0);
    var total = Math.max(0, Number(uni.totalCost) || 0);
    var info = getUniformDueForWeek(uni, refWeekMon || HRPApp.state.activeWeekStart);
    var bySchedule = info.remainingBefore;
    var byManual = Math.max(0, Number((total - manualPaid).toFixed(2)));
    return Math.min(bySchedule, byManual);
  }

  function getLoanDueForWeek(ln, targetWeekMon) {
    var total = Math.max(0, Number(ln.totalAmount) || 0);
    var inst = Math.max(0, Number(ln.installmentAmount) || 0);
    if (total <= 0 || inst <= 0) return { due: 0, remainingBefore: 0, label: 'Settled' };

    var startMon = ln.weekStart || HRPApp.getMondayOfDate(ln.loanDate);
    var totalRuns = Math.max(1, Math.ceil(total / inst));
    if (targetWeekMon < startMon) {
      return { due: 0, remainingBefore: total, label: 'Not Started' };
    }

    var weeksElapsed = Math.max(0, countWeeksBetween(startMon, targetWeekMon));
    var priorPaid = Math.min(total, Number((weeksElapsed * inst).toFixed(2)));
    var remainingBefore = Math.max(0, Number((total - priorPaid).toFixed(2)));

    if (remainingBefore <= 0) {
      return { due: 0, remainingBefore: 0, label: 'Settled (' + totalRuns + '/' + totalRuns + ')' };
    }

    var due = Math.min(inst, remainingBefore);
    var runNum = Math.min(totalRuns, weeksElapsed + 1);
    return { due: due, remainingBefore: remainingBefore, label: runNum + '/' + totalRuns };
  }

  function getLoanDueForMonth(ln, targetYm) {
    var total = Math.max(0, Number(ln.totalAmount) || 0);
    var inst = Math.max(0, Number(ln.installmentAmount) || 0);
    if (total <= 0 || inst <= 0) return { due: 0, remainingBefore: 0, label: 'Settled' };

    var startYm = String(ln.loanDate || '').slice(0, 7);
    var totalRuns = Math.max(1, Math.ceil(total / inst));
    if (targetYm < startYm) {
      return { due: 0, remainingBefore: total, label: 'Not Started' };
    }

    var monthsElapsed = Math.max(0, countMonthsBetween(startYm, targetYm));
    var priorPaid = Math.min(total, Number((monthsElapsed * inst).toFixed(2)));
    var remainingBefore = Math.max(0, Number((total - priorPaid).toFixed(2)));

    if (remainingBefore <= 0) {
      return { due: 0, remainingBefore: 0, label: 'Settled (' + totalRuns + '/' + totalRuns + ')' };
    }

    var due = Math.min(inst, remainingBefore);
    var runNum = Math.min(totalRuns, monthsElapsed + 1);
    return { due: due, remainingBefore: remainingBefore, label: runNum + '/' + totalRuns };
  }

  function getLoanStatusAsOf(store, ln, refWeekMon, refMonthYm) {
    var emp = store.employees.find(function (e) { return e.id === ln.empId; });
    var total = Math.max(0, Number(ln.totalAmount) || 0);
    var inst = Math.max(0.01, Number(ln.installmentAmount) || 1);
    var totalRuns = Math.max(1, Math.ceil(total / inst));

    var schedInfo = (emp && emp.payType === 'MONTHLY_SALARY')
      ? getLoanDueForMonth(ln, refMonthYm || HRPApp.state.activeMonth)
      : getLoanDueForWeek(ln, refWeekMon || HRPApp.state.activeWeekStart);

    var manualPaidCount = Math.max(0, parseInt(ln.paidCount, 10) || 0);
    var manualRem = Math.max(0, Number((total - manualPaidCount * inst).toFixed(2)));
    var rem = Math.min(schedInfo.remainingBefore, manualRem);

    var label = rem <= 0
      ? ('Settled (' + totalRuns + '/' + totalRuns + ')')
      : schedInfo.label;

    return { remaining: rem, label: label };
  }

  // ==========================================================================
  // WEEKLY WAGES & DEDUCTIONS ENGINE (Mon–Sun)
  // ==========================================================================
  function computeWeeklyPayroll(weekStartStr) {
    var store = HRPApp.getActiveStore();
    var mon = HRPApp.getMondayOfDate(weekStartStr || HRPApp.state.activeWeekStart);
    var sun = HRPApp.addDaysISO(mon, 6);
    var hoursSheet = HRPHours.computeWeeklySheet(mon);

    var payrollRows = [];

    hoursSheet.rows.forEach(function (hRow) {
      var emp = hRow.emp;
      if (emp.payType !== 'WEEKLY_HOURLY' && emp.payType !== 'WEEKLY_FIXED') return;

      // Guard: skip fixed-rate staff whose employment startDate is after this week's Sunday
      if (emp.payType === 'WEEKLY_FIXED' && emp.startDate && emp.startDate > sun && hRow.totalActualMins === 0) {
        return;
      }

      var adj = getWeeklyAdj(store, mon, emp.id);
      var rate = Number(emp.rate) || 0;

      // 1. Base Wage Earnings
      var normalPay = 0;
      var sunPay = 0;
      var otPay = 0;
      var phPay = 0;
      var baseWage = 0;

      if (emp.payType === 'WEEKLY_HOURLY') {
        normalPay = Number((hRow.normalDec * rate).toFixed(2));
        sunPay = Number((hRow.sunDec * rate * 1.5).toFixed(2));
        otPay = Number((hRow.otDec * rate * 1.5).toFixed(2));
        phPay = Number((hRow.phDec * rate * 2.0).toFixed(2));
        baseWage = Number((normalPay + sunPay + otPay + phPay).toFixed(2));
      } else {
        baseWage = Number(rate.toFixed(2));
        normalPay = baseWage;
      }

      // 2. Paid Leave for this week
      var weekLeaves = store.leaves.filter(function (lv) {
        return lv.empId === emp.id && lv.weekStart === mon;
      });
      var leaveHours = 0;
      var leavePay = 0;
      var effHourly = getEffectiveHourlyRate(emp);
      weekLeaves.forEach(function (lv) {
        var hrs = Number(lv.hours) || 0;
        leaveHours += hrs;
        leavePay += hrs * effHourly;
      });
      leavePay = Number(leavePay.toFixed(2));

      // 3. Night Shift / Taxi Allowance (>18:00 clock-outs) & Incentive
      var nightAllowance = Number(hRow.taxiAmount.toFixed(2));
      var incentive = Number((Number(adj.incentive) || 0).toFixed(2));

      // 4. Gross Remuneration (UIF Base)
      var gross = Number((baseWage + leavePay + nightAllowance + incentive).toFixed(2));

      // 5. Statutory UIF (1% Employee + 1% Employer, capped at weekly ceiling)
      var uifBase = Math.min(gross, UIF_WEEKLY_CEILING);
      var uifEmp = Number((uifBase * 0.01).toFixed(2));
      var uifEr = Number((uifBase * 0.01).toFixed(2));

      // 6. Taxi Recovery (offsets Night Shift Allowance so Net EFT matches cash/EFT wage sheet)
      var taxiDed = nightAllowance;

      // 7. BCEA Section 34 Deductions (Breakage capped at 25% of Net Pay, Uniforms, Loans)
      var preRegNet = Math.max(0, Number((gross - uifEmp - taxiDed).toFixed(2)));
      var bcea25Cap = Number((preRegNet * 0.25).toFixed(2));

      // Sum signed breakages logged in this week
      var rawBreakageDue = 0;
      store.breakages.forEach(function (b) {
        if (b.empId === emp.id && b.weekStart === mon && b.consentSigned) {
          rawBreakageDue += Number(b.amount) || 0;
        }
      });
      rawBreakageDue = Number(rawBreakageDue.toFixed(2));
      var breakageDed = Math.min(rawBreakageDue, bcea25Cap);
      var breakageCapped = rawBreakageDue > bcea25Cap;
      var breakageCarryOver = Number(Math.max(0, rawBreakageDue - breakageDed).toFixed(2));

      // Period-aware Uniform installments
      var rawUniformDue = 0;
      store.uniforms.forEach(function (u) {
        if (u.empId === emp.id && u.issueDate <= sun) {
          var uSched = getUniformDueForWeek(u, mon);
          rawUniformDue += uSched.due;
        }
      });
      rawUniformDue = Number(rawUniformDue.toFixed(2));
      var availAfterBreakage = Math.max(0, Number((preRegNet - breakageDed).toFixed(2)));
      var uniformDed = Math.min(rawUniformDue, availAfterBreakage);

      // Period-aware Upfront Advances / Loans
      var rawLoanDue = 0;
      var loanLabels = [];
      store.loans.forEach(function (ln) {
        if (ln.empId === emp.id && ln.loanDate <= sun) {
          var lSched = getLoanDueForWeek(ln, mon);
          if (lSched.due > 0) {
            rawLoanDue += lSched.due;
            loanLabels.push(lSched.label);
          }
        }
      });
      rawLoanDue = Number(rawLoanDue.toFixed(2));
      var availAfterUniform = Math.max(0, Number((availAfterBreakage - uniformDed).toFixed(2)));
      var loanDed = Math.min(rawLoanDue, availAfterUniform);

      var totalDeductions = Number((uifEmp + taxiDed + breakageDed + uniformDed + loanDed).toFixed(2));
      var netEft = Number(Math.max(0, gross - totalDeductions).toFixed(2));

      payrollRows.push({
        emp: emp,
        hoursRow: hRow,
        rate: rate,
        normalDec: hRow.normalDec,
        sunDec: hRow.sunDec,
        otDec: hRow.otDec,
        phDec: hRow.phDec,
        normalPay: normalPay,
        sunPay: sunPay,
        otPay: otPay,
        phPay: phPay,
        baseWage: baseWage,
        leaveHours: leaveHours,
        leavePay: leavePay,
        nightAllowance: nightAllowance,
        incentive: incentive,
        gross: gross,
        uifEmp: uifEmp,
        uifEr: uifEr,
        taxiDed: taxiDed,
        rawBreakageDue: rawBreakageDue,
        breakageDed: breakageDed,
        breakageCapped: breakageCapped,
        breakageCarryOver: breakageCarryOver,
        uniformDed: uniformDed,
        loanDed: loanDed,
        loanInstallmentTag: loanLabels.join(', '),
        totalDeductions: totalDeductions,
        netEft: netEft
      });
    });

    // Aggregate P&L Departments & Boss Weekly Summary
    var summary = {
      bohNet: 0,
      fohNet: 0,
      wkMgrNet: 0,
      bohGross: 0,
      fohGross: 0,
      wkMgrGross: 0,
      totalGross: 0,
      totalUifEmp: 0,
      totalUifEr: 0,
      totalTaxi: 0,
      totalBreakage: 0,
      totalUniform: 0,
      totalLoan: 0,
      totalOtherDed: 0,
      totalIncentives: 0,
      totalLeavePay: 0,
      totalNetEft: 0,
      cashDraw10Pct: 0
    };

    payrollRows.forEach(function (r) {
      var d = r.emp.dept;
      if (d === 'BOH' || d === 'CHILD_MINDER') {
        summary.bohNet += r.netEft;
        summary.bohGross += r.gross;
      } else if (d === 'FOH') {
        summary.fohNet += r.netEft;
        summary.fohGross += r.gross;
      } else {
        summary.wkMgrNet += r.netEft;
        summary.wkMgrGross += r.gross;
      }

      summary.totalGross += r.gross;
      summary.totalUifEmp += r.uifEmp;
      summary.totalUifEr += r.uifEr;
      summary.totalTaxi += r.taxiDed;
      summary.totalBreakage += r.breakageDed;
      summary.totalUniform += r.uniformDed;
      summary.totalLoan += r.loanDed;
      summary.totalOtherDed += (r.breakageDed + r.uniformDed + r.loanDed);
      summary.totalIncentives += r.incentive;
      summary.totalLeavePay += r.leavePay;
      summary.totalNetEft += r.netEft;
    });

    Object.keys(summary).forEach(function (k) {
      summary[k] = Number(summary[k].toFixed(2));
    });
    summary.cashDraw10Pct = Number((summary.totalNetEft * 0.10).toFixed(2));

    return {
      weekStart: mon,
      weekEnd: sun,
      rows: payrollRows,
      summary: summary
    };
  }

  // ==========================================================================
  // MONTHLY SALARIES & PAYE ENGINE (Last Friday Payday — SARS 2026/27)
  // ==========================================================================
  function computeMonthlyPayroll(monthStr) {
    var store = HRPApp.getActiveStore();
    var ym = monthStr || HRPApp.state.activeMonth || '2026-12';
    var paydayInfo = HRPApp.getLastFridayOfMonth(ym);
    var monthlyHoursMap = HRPHours.computeMonthlyHoursSummary(ym);

    var rows = [];
    store.employees.forEach(function (emp) {
      if (emp.payType !== 'MONTHLY_SALARY') return;
      var hRec = monthlyHoursMap[emp.id] || { totalDec: 0, ordinaryDec: 0, sunDec: 0, otDec: 0, phDec: 0, daysWorked: 0 };
      if (emp.status !== 'ACTIVE' && hRec.totalDec <= 0) return;

      // Guard: skip monthly staff whose startDate is after this month's payday and logged 0 hours
      if (emp.startDate && emp.startDate > paydayInfo.dateStr && hRec.totalDec <= 0) return;

      var adj = getMonthlyAdj(store, ym, emp.id);
      var basicSalary = Number((Number(emp.rate) || 0).toFixed(2));
      var staffMeals = (adj.mealOverride !== null && adj.mealOverride !== undefined && adj.mealOverride !== '')
        ? Number(Number(adj.mealOverride).toFixed(2))
        : Number((Number(emp.monthlyMeal) || 0).toFixed(2));
      var incentive = Number((Number(adj.incentive) || 0).toFixed(2));

      var gross = Number((basicSalary + staffMeals + incentive).toFixed(2));
      var paye = calculateMonthlyPAYE(gross, emp.idNumber, paydayInfo.dateStr);

      var uifBase = Math.min(gross, UIF_MONTHLY_CEILING);
      var uifEmp = Number((uifBase * 0.01).toFixed(2));
      var uifEr = Number((uifBase * 0.01).toFixed(2));
      var sdlEr = store.sdlEnabled ? Number((gross * 0.01).toFixed(2)) : 0;

      // Period-aware monthly advances / loans due on or before payday
      var rawLoanDue = 0;
      var loanLabels = [];
      store.loans.forEach(function (ln) {
        if (ln.empId === emp.id && ln.loanDate <= paydayInfo.dateStr) {
          var mSched = getLoanDueForMonth(ln, ym);
          if (mSched.due > 0) {
            rawLoanDue += mSched.due;
            loanLabels.push(mSched.label);
          }
        }
      });

      var preLoanNet = Math.max(0, Number((gross - paye - uifEmp).toFixed(2)));
      var loanDed = Math.min(Number(rawLoanDue.toFixed(2)), preLoanNet);
      var totalDeductions = Number((paye + uifEmp + loanDed).toFixed(2));
      var netEft = Number(Math.max(0, gross - totalDeductions).toFixed(2));

      rows.push({
        emp: emp,
        monthStr: ym,
        payday: paydayInfo,
        monthlyHoursDec: hRec.totalDec,
        daysWorked: hRec.daysWorked,
        basicSalary: basicSalary,
        staffMeals: staffMeals,
        incentive: incentive,
        gross: gross,
        paye: paye,
        uifEmp: uifEmp,
        uifEr: uifEr,
        sdlEr: sdlEr,
        loanDed: loanDed,
        loanInstallmentTag: loanLabels.join(', '),
        totalDeductions: totalDeductions,
        netEft: netEft
      });
    });

    var summary = {
      totalBasic: 0,
      totalMeals: 0,
      totalIncentives: 0,
      totalGross: 0,
      totalPaye: 0,
      totalUifEmp: 0,
      totalUifEr: 0,
      totalSdlEr: 0,
      totalLoanDed: 0,
      totalNetEft: 0
    };

    rows.forEach(function (r) {
      summary.totalBasic += r.basicSalary;
      summary.totalMeals += r.staffMeals;
      summary.totalIncentives += r.incentive;
      summary.totalGross += r.gross;
      summary.totalPaye += r.paye;
      summary.totalUifEmp += r.uifEmp;
      summary.totalUifEr += r.uifEr;
      summary.totalSdlEr += r.sdlEr;
      summary.totalLoanDed += r.loanDed;
      summary.totalNetEft += r.netEft;
    });

    Object.keys(summary).forEach(function (k) {
      summary[k] = Number(summary[k].toFixed(2));
    });

    return {
      monthStr: ym,
      payday: paydayInfo,
      rows: rows,
      summary: summary
    };
  }

  // ==========================================================================
  // RENDER REGISTERS (BREAKAGE, UNIFORMS, LOANS, LEAVE)
  // ==========================================================================
  function findEmpName(store, empId) {
    var emp = store.employees.find(function (e) { return e.id === empId; });
    return emp ? emp.fullName : 'Unknown Employee';
  }

  function renderBreakageRegister() {
    var tbody = document.getElementById('breakageTableBody');
    if (!tbody) return;
    var store = HRPApp.getActiveStore();
    var activeMon = HRPApp.state.activeWeekStart;

    if (store.breakages.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No breakage or shortage entries logged.</td></tr>';
      return;
    }

    var sorted = store.breakages.slice().sort(function (a, b) {
      return String(b.incidentDate).localeCompare(String(a.incidentDate));
    });

    tbody.innerHTML = sorted.map(function (b) {
      var isThisWeek = b.weekStart === activeMon;
      return '<tr class="' + (isThisWeek ? 'bg-sky-50/50' : 'hover:bg-slate-50') + '">' +
        '<td class="p-2 font-mono">' + HRPApp.escapeHtml(b.incidentDate) + '</td>' +
        '<td class="p-2 font-mono text-slate-600">' + HRPApp.escapeHtml(b.weekStart) + (isThisWeek ? ' <span class="text-[10px] bg-sky-100 text-sky-800 px-1 rounded">Active Wk</span>' : '') + '</td>' +
        '<td class="p-2 font-semibold text-slate-900">' + HRPApp.escapeHtml(findEmpName(store, b.empId)) + '</td>' +
        '<td class="p-2 text-slate-700">' + HRPApp.escapeHtml(b.item) + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold text-rose-700">' + HRPApp.formatCurrency(b.amount) + '</td>' +
        '<td class="p-2 text-center">' + (b.consentSigned ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">Yes (BCEA OK)</span>' : '<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">Unsigned</span>') + '</td>' +
        '<td class="p-2 text-right">' +
          '<button type="button" data-del-brk="' + b.id + '" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Remove</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-del-brk]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-brk');
        store.breakages = store.breakages.filter(function (x) { return x.id !== id; });
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Breakage entry removed.', 'info');
      });
    });
  }

  function renderUniformRegister() {
    var tbody = document.getElementById('uniformTableBody');
    if (!tbody) return;
    var store = HRPApp.getActiveStore();
    var activeMon = HRPApp.state.activeWeekStart;

    if (store.uniforms.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No uniforms issued yet.</td></tr>';
      return;
    }

    tbody.innerHTML = store.uniforms.map(function (u) {
      var rem = getUniformRemainingAsOf(u, activeMon);
      return '<tr class="hover:bg-slate-50">' +
        '<td class="p-2 font-mono">' + HRPApp.escapeHtml(u.issueDate) + '</td>' +
        '<td class="p-2 font-semibold text-slate-900">' + HRPApp.escapeHtml(findEmpName(store, u.empId)) + '</td>' +
        '<td class="p-2 text-slate-700">' + HRPApp.escapeHtml(u.items) + '</td>' +
        '<td class="p-2 text-right font-mono">' + HRPApp.formatCurrency(u.totalCost) + '</td>' +
        '<td class="p-2 text-right font-mono text-sky-800">' + HRPApp.formatCurrency(u.weeklyInstallment) + '/wk</td>' +
        '<td class="p-2 text-right font-mono font-bold ' + (rem > 0 ? 'text-amber-700' : 'text-emerald-700') + '">' +
          (rem > 0 ? HRPApp.formatCurrency(rem) : 'Paid Off') +
        '</td>' +
        '<td class="p-2 text-right space-x-1 whitespace-nowrap">' +
          (rem > 0 ? '<button type="button" data-pay-uni="' + u.id + '" class="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold">+Record Wk</button>' : '') +
          '<button type="button" data-del-uni="' + u.id + '" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Del</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-pay-uni]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-pay-uni');
        var u = store.uniforms.find(function (x) { return x.id === id; });
        if (!u) return;
        var rem = getUniformRemainingAsOf(u, activeMon);
        var step = Math.min(rem, Number(u.weeklyInstallment) || 0);
        u.paidAmount = Number(((Number(u.paidAmount) || 0) + step).toFixed(2));
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Recorded uniform installment of ' + HRPApp.formatCurrency(step), 'success');
      });
    });

    tbody.querySelectorAll('[data-del-uni]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-uni');
        store.uniforms = store.uniforms.filter(function (x) { return x.id !== id; });
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Uniform record removed.', 'info');
      });
    });
  }

  function renderLoansRegister() {
    var tbody = document.getElementById('loansTableBody');
    if (!tbody) return;
    var store = HRPApp.getActiveStore();
    var activeMon = HRPApp.state.activeWeekStart;
    var activeYm = HRPApp.state.activeMonth;

    if (store.loans.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No upfront advances or staff loans recorded.</td></tr>';
      return;
    }

    tbody.innerHTML = store.loans.map(function (ln) {
      var status = getLoanStatusAsOf(store, ln, activeMon, activeYm);
      var rem = status.remaining;
      var instTag = status.label;
      return '<tr class="hover:bg-slate-50">' +
        '<td class="p-2 font-mono">' + HRPApp.escapeHtml(ln.loanDate) + '</td>' +
        '<td class="p-2 font-semibold text-slate-900">' + HRPApp.escapeHtml(findEmpName(store, ln.empId)) + '</td>' +
        '<td class="p-2 text-slate-700">' + HRPApp.escapeHtml(ln.reason) + '</td>' +
        '<td class="p-2 text-right font-mono">' + HRPApp.formatCurrency(ln.totalAmount) + '</td>' +
        '<td class="p-2 text-right font-mono text-sky-800">' + HRPApp.formatCurrency(ln.installmentAmount) + '</td>' +
        '<td class="p-2 text-center font-mono font-semibold">' +
          '<span class="px-2 py-0.5 rounded ' + (rem > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800') + '">' + HRPApp.escapeHtml(instTag) + '</span>' +
        '</td>' +
        '<td class="p-2 text-right font-mono font-bold ' + (rem > 0 ? 'text-rose-700' : 'text-emerald-700') + '">' + HRPApp.formatCurrency(rem) + '</td>' +
        '<td class="p-2 text-right space-x-1 whitespace-nowrap">' +
          (rem > 0 ? '<button type="button" data-step-loan="' + ln.id + '" class="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold">+1 Paid</button>' : '') +
          ((ln.paidCount || 0) > 0 ? '<button type="button" data-unstep-loan="' + ln.id + '" class="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold">-1</button>' : '') +
          '<button type="button" data-del-loan="' + ln.id + '" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Del</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-step-loan]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ln = store.loans.find(function (x) { return x.id === btn.getAttribute('data-step-loan'); });
        if (!ln) return;
        ln.paidCount = (parseInt(ln.paidCount, 10) || 0) + 1;
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Updated advance installment progress.', 'success');
      });
    });

    tbody.querySelectorAll('[data-unstep-loan]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ln = store.loans.find(function (x) { return x.id === btn.getAttribute('data-unstep-loan'); });
        if (!ln) return;
        ln.paidCount = Math.max(0, (parseInt(ln.paidCount, 10) || 0) - 1);
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
      });
    });

    tbody.querySelectorAll('[data-del-loan]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-loan');
        store.loans = store.loans.filter(function (x) { return x.id !== id; });
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Advance record deleted.', 'info');
      });
    });
  }

  function renderLeaveRegister() {
    var tbody = document.getElementById('leaveTableBody');
    if (!tbody) return;
    var store = HRPApp.getActiveStore();
    var activeMon = HRPApp.state.activeWeekStart;

    if (store.leaves.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No paid leave entries recorded.</td></tr>';
      return;
    }

    var typeNames = { ANNUAL: 'Annual Leave', SICK: 'Sick Leave', FAM_RESP: 'Family Responsibility' };

    tbody.innerHTML = store.leaves.map(function (lv) {
      var emp = store.employees.find(function (e) { return e.id === lv.empId; });
      var pay = emp ? Number((Number(lv.hours) * getEffectiveHourlyRate(emp)).toFixed(2)) : 0;
      var isThisWeek = lv.weekStart === activeMon;

      return '<tr class="' + (isThisWeek ? 'bg-sky-50/50' : 'hover:bg-slate-50') + '">' +
        '<td class="p-2 font-mono">' + HRPApp.escapeHtml(lv.weekStart) + (isThisWeek ? ' <span class="text-[10px] bg-sky-100 text-sky-800 px-1 rounded">Active Wk</span>' : '') + '</td>' +
        '<td class="p-2 font-semibold text-slate-900">' + HRPApp.escapeHtml(emp ? emp.fullName : 'Unknown') + '</td>' +
        '<td class="p-2">' + HRPApp.escapeHtml(typeNames[lv.leaveType] || lv.leaveType) + '</td>' +
        '<td class="p-2 font-mono text-slate-700">' + HRPApp.escapeHtml(lv.dateRange) + '</td>' +
        '<td class="p-2 text-right font-mono font-semibold">' + Number(lv.hours).toFixed(2) + 'h</td>' +
        '<td class="p-2 text-right font-mono font-bold text-emerald-800">' + HRPApp.formatCurrency(pay) + '</td>' +
        '<td class="p-2 text-slate-600">' + HRPApp.escapeHtml(lv.notes || '—') + '</td>' +
        '<td class="p-2 text-right">' +
          '<button type="button" data-del-lv="' + lv.id + '" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Del</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('[data-del-lv]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-lv');
        store.leaves = store.leaves.filter(function (x) { return x.id !== id; });
        HRPApp.saveState();
        renderAllRegistersAndPayroll();
        HRPApp.toast('Leave record removed.', 'info');
      });
    });
  }

  // ==========================================================================
  // RENDER WEEKLY & MONTHLY PAYROLL TABLES (PANEL 5)
  // ==========================================================================
  function renderWeeklyPayrollTable() {
    var tbody = document.getElementById('weeklyPayrollTableBody');
    if (!tbody) return;

    var store = HRPApp.getActiveStore();
    var wkData = computeWeeklyPayroll(HRPApp.state.activeWeekStart);

    if (wkData.rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="17" class="p-6 text-center text-slate-400">No weekly hourly or weekly fixed staff configured for this store.</td></tr>';
    } else {
      tbody.innerHTML = wkData.rows.map(function (r) {
        var emp = r.emp;
        var isFixed = emp.payType === 'WEEKLY_FIXED';
        var regOther = Number((r.breakageDed + r.uniformDed).toFixed(2));
        var capNote = r.breakageCapped
          ? '<span title="Capped at 25% BCEA net-pay limit (Carry-over: ' + HRPApp.formatCurrency(r.breakageCarryOver) + ')" class="block text-[10px] text-amber-700 font-bold">25% Cap</span>'
          : '';
        var loanTag = r.loanInstallmentTag
          ? '<span class="block text-[10px] text-slate-500">(' + HRPApp.escapeHtml(r.loanInstallmentTag) + ')</span>'
          : '';

        return '<tr class="hover:bg-slate-50">' +
          '<td class="p-2 font-semibold text-slate-900 whitespace-nowrap">' + HRPApp.escapeHtml(emp.fullName) + '</td>' +
          '<td class="p-2 text-slate-600 whitespace-nowrap">' + HRPApp.escapeHtml(emp.jobTitle) + '</td>' +
          '<td class="p-2 text-right font-mono">' + HRPApp.formatCurrency(r.rate) + (isFixed ? '<span class="text-[10px] text-amber-700">/wk</span>' : '') + '</td>' +
          '<td class="p-2 text-right font-mono">' + (isFixed ? 'Fixed' : r.normalDec.toFixed(2)) + '</td>' +
          '<td class="p-2 text-right font-mono text-sky-800">' + (isFixed ? '—' : r.sunDec.toFixed(2)) + '</td>' +
          '<td class="p-2 text-right font-mono text-amber-800">' + (isFixed ? '—' : r.otDec.toFixed(2)) + '</td>' +
          '<td class="p-2 text-right font-mono text-purple-800">' + (isFixed ? '—' : r.phDec.toFixed(2)) + '</td>' +
          '<td class="p-2 text-right font-mono text-emerald-800">' + (r.leavePay > 0 ? HRPApp.formatCurrency(r.leavePay) : '—') + '</td>' +
          '<td class="p-2 text-right font-mono">' + (r.nightAllowance > 0 ? HRPApp.formatCurrency(r.nightAllowance) : '—') + '</td>' +
          '<td class="p-2 text-right">' +
            '<input type="number" step="0.01" data-wk-incentive="' + emp.id + '" value="' + (r.incentive || '') + '" placeholder="0.00" class="wk-incentive-inp w-20 text-right font-mono border border-slate-300 rounded px-1.5 py-0.5 text-xs" />' +
          '</td>' +
          '<td class="p-2 text-right font-mono font-bold bg-slate-50">' + HRPApp.formatCurrency(r.gross) + '</td>' +
          '<td class="p-2 text-right font-mono text-rose-700">' + (r.uifEmp > 0 ? ('-' + HRPApp.formatCurrency(r.uifEmp)) : '—') + '</td>' +
          '<td class="p-2 text-right font-mono text-rose-700">' + (r.taxiDed > 0 ? ('-' + HRPApp.formatCurrency(r.taxiDed)) : '—') + '</td>' +
          '<td class="p-2 text-right font-mono text-rose-700">' + (regOther > 0 ? ('-' + HRPApp.formatCurrency(regOther)) : '—') + capNote + '</td>' +
          '<td class="p-2 text-right font-mono text-rose-700">' + (r.loanDed > 0 ? ('-' + HRPApp.formatCurrency(r.loanDed)) : '—') + loanTag + '</td>' +
          '<td class="p-2 text-right font-mono font-bold text-emerald-900 bg-emerald-50/60">' + HRPApp.formatCurrency(r.netEft) + '</td>' +
          '<td class="p-2 text-center">' +
            '<button type="button" data-open-slip="WEEKLY|' + emp.id + '" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold">Slip</button>' +
          '</td>' +
        '</tr>';
      }).join('');
    }

    tbody.querySelectorAll('.wk-incentive-inp').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var empId = inp.getAttribute('data-wk-incentive');
        var adj = getWeeklyAdj(store, wkData.weekStart, empId);
        adj.incentive = parseFloat(inp.value) || 0;
        HRPApp.saveState();
        renderWeeklyPayrollTable();
      });
    });

    tbody.querySelectorAll('[data-open-slip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.getAttribute('data-open-slip').split('|');
        if (window.HRPExportsPayslips && window.HRPExportsPayslips.openSinglePayslip) {
          window.HRPExportsPayslips.openSinglePayslip(parts[0], parts[1]);
        } else {
          HRPApp.toast('Load File 6 (exports-payslips.js) to preview & print payslips.', 'info');
        }
      });
    });

    var s = wkData.summary;
    document.getElementById('sumBohNet').textContent = HRPApp.formatCurrency(s.bohNet);
    document.getElementById('sumFohNet').textContent = HRPApp.formatCurrency(s.fohNet);
    document.getElementById('sumWkMgrNet').textContent = HRPApp.formatCurrency(s.wkMgrNet);
    document.getElementById('sumWkGross').textContent = HRPApp.formatCurrency(s.totalGross);
    document.getElementById('sumWkUif').textContent = HRPApp.formatCurrency(s.totalUifEmp) + ' / ' + HRPApp.formatCurrency(s.totalUifEr);
    document.getElementById('sumWkTaxi').textContent = HRPApp.formatCurrency(s.totalTaxi);
    document.getElementById('sumWkOtherDed').textContent = HRPApp.formatCurrency(s.totalOtherDed);
    document.getElementById('sumWkNetEft').textContent = HRPApp.formatCurrency(s.totalNetEft);
    document.getElementById('sumWkCashDraw').textContent = HRPApp.formatCurrency(s.cashDraw10Pct);
  }

  function renderMonthlyPayrollTable() {
    var tbody = document.getElementById('monthlyPayrollTableBody');
    if (!tbody) return;

    var store = HRPApp.getActiveStore();
    var moData = computeMonthlyPayroll(HRPApp.state.activeMonth);

    if (moData.rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-slate-400">No monthly salaried managers/staff configured in Staff &amp; Rates Vault.</td></tr>';
      return;
    }

    tbody.innerHTML = moData.rows.map(function (r) {
      var emp = r.emp;
      var loanTag = r.loanInstallmentTag ? (' <span class="text-[10px] text-slate-500">(' + HRPApp.escapeHtml(r.loanInstallmentTag) + ')</span>') : '';

      return '<tr class="hover:bg-slate-50">' +
        '<td class="p-2.5 font-semibold text-slate-900 whitespace-nowrap">' + HRPApp.escapeHtml(emp.fullName) + '</td>' +
        '<td class="p-2.5 text-slate-700">' + HRPApp.escapeHtml(emp.jobTitle) + '</td>' +
        '<td class="p-2.5 text-slate-600">' + HRPApp.escapeHtml(emp.dept) + '</td>' +
        '<td class="p-2.5 text-right font-mono">' + r.monthlyHoursDec.toFixed(2) + 'h <span class="text-[10px] text-slate-400">(' + r.daysWorked + 'd)</span></td>' +
        '<td class="p-2.5 text-right font-mono font-semibold">' + HRPApp.formatCurrency(r.basicSalary) + '</td>' +
        '<td class="p-2.5 text-right">' +
          '<input type="number" step="0.01" data-mo-meal="' + emp.id + '" value="' + r.staffMeals + '" class="mo-meal-inp w-24 text-right font-mono border border-slate-300 rounded px-1.5 py-0.5 text-xs" />' +
        '</td>' +
        '<td class="p-2.5 text-right">' +
          '<input type="number" step="0.01" data-mo-incentive="' + emp.id + '" value="' + (r.incentive || '') + '" placeholder="0.00" class="mo-inc-inp w-24 text-right font-mono border border-slate-300 rounded px-1.5 py-0.5 text-xs" />' +
        '</td>' +
        '<td class="p-2.5 text-right font-mono font-bold bg-slate-50">' + HRPApp.formatCurrency(r.gross) + '</td>' +
        '<td class="p-2.5 text-right font-mono text-rose-700">' + (r.paye > 0 ? ('-' + HRPApp.formatCurrency(r.paye)) : 'R 0.00') + '</td>' +
        '<td class="p-2.5 text-right font-mono text-rose-700">-' + HRPApp.formatCurrency(r.uifEmp) + '</td>' +
        '<td class="p-2.5 text-right font-mono text-rose-700">' + (r.loanDed > 0 ? ('-' + HRPApp.formatCurrency(r.loanDed)) : '—') + loanTag + '</td>' +
        '<td class="p-2.5 text-right font-mono font-bold text-emerald-900 bg-emerald-50/60">' + HRPApp.formatCurrency(r.netEft) + '</td>' +
        '<td class="p-2.5 text-center">' +
          '<button type="button" data-open-mo-slip="' + emp.id + '" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold">Slip</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    var s = moData.summary;
    tbody.innerHTML += '<tr class="bg-slate-100 font-bold border-t-2 border-slate-300">' +
      '<td colspan="4" class="p-2.5 text-slate-900">MONTHLY TOTALS (Payday: ' + HRPApp.escapeHtml(moData.payday.label) + ')</td>' +
      '<td class="p-2.5 text-right font-mono">' + HRPApp.formatCurrency(s.totalBasic) + '</td>' +
      '<td class="p-2.5 text-right font-mono">' + HRPApp.formatCurrency(s.totalMeals) + '</td>' +
      '<td class="p-2.5 text-right font-mono">' + HRPApp.formatCurrency(s.totalIncentives) + '</td>' +
      '<td class="p-2.5 text-right font-mono">' + HRPApp.formatCurrency(s.totalGross) + '</td>' +
      '<td class="p-2.5 text-right font-mono text-rose-800">-' + HRPApp.formatCurrency(s.totalPaye) + '</td>' +
      '<td class="p-2.5 text-right font-mono text-rose-800">-' + HRPApp.formatCurrency(s.totalUifEmp) + '</td>' +
      '<td class="p-2.5 text-right font-mono text-rose-800">-' + HRPApp.formatCurrency(s.totalLoanDed) + '</td>' +
      '<td class="p-2.5 text-right font-mono text-emerald-900">' + HRPApp.formatCurrency(s.totalNetEft) + '</td>' +
      '<td class="p-2.5 text-center text-[10px] text-slate-500">SDL: ' + HRPApp.formatCurrency(s.totalSdlEr) + '</td>' +
    '</tr>';

    tbody.querySelectorAll('.mo-meal-inp').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var empId = inp.getAttribute('data-mo-meal');
        var adj = getMonthlyAdj(store, moData.monthStr, empId);
        // Blank input reverts to profile default meal allowance; explicit 0 sets R0.00
        adj.mealOverride = inp.value.trim() === '' ? null : Math.max(0, parseFloat(inp.value) || 0);
        HRPApp.saveState();
        renderMonthlyPayrollTable();
      });
    });

    tbody.querySelectorAll('.mo-inc-inp').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var empId = inp.getAttribute('data-mo-incentive');
        var adj = getMonthlyAdj(store, moData.monthStr, empId);
        adj.incentive = parseFloat(inp.value) || 0;
        HRPApp.saveState();
        renderMonthlyPayrollTable();
      });
    });

    tbody.querySelectorAll('[data-open-mo-slip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var empId = btn.getAttribute('data-open-mo-slip');
        if (window.HRPExportsPayslips && window.HRPExportsPayslips.openSinglePayslip) {
          window.HRPExportsPayslips.openSinglePayslip('MONTHLY', empId);
        } else {
          HRPApp.toast('Load File 6 (exports-payslips.js) to preview & print payslips.', 'info');
        }
      });
    });
  }

  function renderAllRegistersAndPayroll() {
    renderBreakageRegister();
    renderUniformRegister();
    renderLoansRegister();
    renderLeaveRegister();
    renderWeeklyPayrollTable();
    renderMonthlyPayrollTable();
  }

  // ==========================================================================
  // FORM SUBMISSION HANDLERS FOR REGISTERS
  // ==========================================================================
  function bindRegisterForms() {
    document.getElementById('breakageForm')?.addEventListener('submit', function (e) {
      e.preventDefault();
      var store = HRPApp.getActiveStore();
      var empId = document.getElementById('brkEmpSelect').value;
      var incDate = document.getElementById('brkDate').value;
      var item = document.getElementById('brkItem').value.trim();
      var amount = parseFloat(document.getElementById('brkAmount').value) || 0;
      var consentSigned = document.getElementById('brkConsentSigned').checked;

      if (!empId || !incDate || amount <= 0) return;
      if (!consentSigned) {
        HRPApp.toast('BCEA Section 34 requires signed written consent before logging a breakage deduction.', 'error');
        return;
      }

      store.breakages.push({
        id: 'brk_' + Date.now(),
        empId: empId,
        incidentDate: incDate,
        weekStart: HRPApp.getMondayOfDate(incDate),
        item: item,
        amount: Number(amount.toFixed(2)),
        consentSigned: true
      });

      HRPApp.saveState();
      e.target.reset();
      document.getElementById('brkDate').value = HRPApp.state.activeWeekStart;
      renderAllRegistersAndPayroll();
      HRPApp.toast('Logged breakage entry (subject to 25% BCEA net-pay cap).', 'success');
    });

    document.getElementById('uniformForm')?.addEventListener('submit', function (e) {
      e.preventDefault();
      var store = HRPApp.getActiveStore();
      var empId = document.getElementById('uniEmpSelect').value;
      var issueDate = document.getElementById('uniDate').value;
      var items = document.getElementById('uniItems').value.trim();
      var totalCost = parseFloat(document.getElementById('uniTotalCost').value) || 0;
      var weeklyInstallment = parseFloat(document.getElementById('uniWeeklyInstallment').value) || 0;

      if (!empId || !issueDate || !items) return;

      store.uniforms.push({
        id: 'uni_' + Date.now(),
        empId: empId,
        issueDate: issueDate,
        weekStart: HRPApp.getMondayOfDate(issueDate),
        items: items,
        totalCost: Number(totalCost.toFixed(2)),
        weeklyInstallment: Number(weeklyInstallment.toFixed(2)),
        paidAmount: 0
      });

      HRPApp.saveState();
      e.target.reset();
      document.getElementById('uniDate').value = HRPApp.state.activeWeekStart;
      renderAllRegistersAndPayroll();
      HRPApp.toast('Uniform issue recorded.', 'success');
    });

    document.getElementById('loanForm')?.addEventListener('submit', function (e) {
      e.preventDefault();
      var store = HRPApp.getActiveStore();
      var empId = document.getElementById('loanEmpSelect').value;
      var loanDate = document.getElementById('loanDate').value;
      var totalAmount = parseFloat(document.getElementById('loanTotalAmount').value) || 0;
      var installmentAmount = parseFloat(document.getElementById('loanInstallmentAmt').value) || 0;
      var reason = document.getElementById('loanReason').value.trim();

      if (!empId || !loanDate || totalAmount <= 0 || installmentAmount <= 0) return;

      store.loans.push({
        id: 'loan_' + Date.now(),
        empId: empId,
        loanDate: loanDate,
        weekStart: HRPApp.getMondayOfDate(loanDate),
        totalAmount: Number(totalAmount.toFixed(2)),
        installmentAmount: Number(installmentAmount.toFixed(2)),
        reason: reason,
        paidCount: 0
      });

      HRPApp.saveState();
      e.target.reset();
      document.getElementById('loanDate').value = HRPApp.state.activeWeekStart;
      renderAllRegistersAndPayroll();
      HRPApp.toast('Staff advance added to ledger.', 'success');
    });

    document.getElementById('leaveForm')?.addEventListener('submit', function (e) {
      e.preventDefault();
      var store = HRPApp.getActiveStore();
      var empId = document.getElementById('lvEmpSelect').value;
      var leaveType = document.getElementById('lvType').value;
      var dateRange = document.getElementById('lvDateRange').value.trim();
      var hours = parseFloat(document.getElementById('lvHours').value) || 0;
      var notes = document.getElementById('lvNotes').value.trim();

      if (!empId || hours <= 0) return;

      store.leaves.push({
        id: 'lv_' + Date.now(),
        empId: empId,
        weekStart: HRPApp.state.activeWeekStart,
        leaveType: leaveType,
        dateRange: dateRange,
        hours: Number(hours.toFixed(2)),
        notes: notes
      });

      HRPApp.saveState();
      e.target.reset();
      renderAllRegistersAndPayroll();
      HRPApp.toast('Paid leave recorded for active week (' + HRPApp.state.activeWeekStart + ').', 'success');
    });

    document.getElementById('sdlToggleCheckbox')?.addEventListener('change', function (e) {
      var store = HRPApp.getActiveStore();
      store.sdlEnabled = e.target.checked;
      HRPApp.saveState();
      renderMonthlyPayrollTable();
    });

    document.getElementById('btnRecalcPayroll')?.addEventListener('click', function () {
      renderAllRegistersAndPayroll();
      HRPApp.toast('Payroll recalculated from latest timesheet & registers.', 'success');
    });
  }

  // ==========================================================================
  // EXPOSE MODULE API & INITIALIZE
  // ==========================================================================
  window.HRPRegistersPayroll = {
    calculateMonthlyPAYE: calculateMonthlyPAYE,
    computeWeeklyPayroll: computeWeeklyPayroll,
    computeMonthlyPayroll: computeMonthlyPayroll,
    renderAllRegistersAndPayroll: renderAllRegistersAndPayroll
  };

  document.addEventListener('DOMContentLoaded', function () {
    bindRegisterForms();
    HRPApp.on('stateChanged', renderAllRegistersAndPayroll);
    HRPApp.on('dayLocked', renderAllRegistersAndPayroll);
    renderAllRegistersAndPayroll();
  });
})();
