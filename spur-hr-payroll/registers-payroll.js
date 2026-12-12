/* ============================================================================
 * registers-payroll.js
 * BCEA Section 34 Breakage/Shortage Register, Period-Aware Uniform & Loan
 * Installment Schedules, Paid Leave Tracker, Weekly Wage Engine & Monthly
 * SARS 2026/27 PAYE Run (Synchronized with Pastel index.html)
 * ============================================================================ */

(function (global) {
  'use strict';

  const WEEKLY_UIF_CEILING = Math.round(((17712 * 12) / 52) * 100) / 100; // R 4,087.38 / wk

  function round2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function getActiveMonthStr() {
    const state = PayrollStore.getState();
    const inp = document.getElementById('activeMonthInput') || document.getElementById('payrollMonthInput');
    return ((inp && inp.value) || state.activePayrollMonth || state.activeMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
  }

  function getActiveWeekStr() {
    const state = PayrollStore.getState();
    const inp = document.getElementById('activeWeekInput');
    return (inp && inp.value) || state.activeWeekStart || PayrollStore.getMondayOfWeek(PayrollStore.todayISO());
  }

  function formatWeekLabel(dateISO) {
    if (!dateISO) return '-';
    const mon = PayrollStore.getMondayOfWeek(dateISO);
    return `Wk ${mon}`;
  }

  /* --------------------------------------------------------------------------
   * 1. Period-Aware Installment & BCEA Section 34 Deduction Calculators
   * -------------------------------------------------------------------------- */
  function resolveUniformSchedule(u) {
    const totalCost = round2(u.totalCost);
    const weeklyInst = round2(u.weeklyInstallment || u.installmentAmount || 0);
    const totalInst = u.installments
      ? Math.max(1, parseInt(u.installments, 10) || 1)
      : (weeklyInst > 0 ? Math.max(1, Math.ceil(totalCost / weeklyInst)) : 1);
    const baseInst = weeklyInst > 0 ? weeklyInst : round2(totalCost / totalInst);
    return { totalCost, totalInst, baseInst };
  }

  function getUniformInstallmentsForWeek(store, empId, weekStartISO) {
    const items = [];
    const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(weekStartISO));

    (store.uniforms || []).forEach(u => {
      if (u.empId !== empId) return;
      const { totalCost, totalInst, baseInst } = resolveUniformSchedule(u);
      if (totalCost <= 0) return;

      const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(u.issueDate || weekStartISO));
      const weeksElapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));

      if (weeksElapsed >= 0 && weeksElapsed < totalInst) {
        const amount = (weeksElapsed === totalInst - 1)
          ? Math.max(0, round2(totalCost - baseInst * (totalInst - 1)))
          : Math.min(totalCost, baseInst);
        const desc = u.description || u.items || 'Uniform Issue';
        items.push({
          id: u.id,
          description: desc,
          installmentNo: weeksElapsed + 1,
          totalInstallments: totalInst,
          label: `${desc} (${weeksElapsed + 1}/${totalInst})`,
          amount: Math.max(0, amount)
        });
      }
    });

    const total = round2(items.reduce((s, i) => s + i.amount, 0));
    return { items, total };
  }

  function resolveLoanSchedule(ln) {
    const principal = round2(ln.principal || ln.totalAmount || 0);
    const instAmt = round2(ln.installmentAmount || ln.weeklyInstallment || 0);
    const totalInst = ln.installments
      ? Math.max(1, parseInt(ln.installments, 10) || 1)
      : (instAmt > 0 ? Math.max(1, Math.ceil(principal / instAmt)) : 1);
    const baseInst = instAmt > 0 ? instAmt : round2(principal / totalInst);
    return { principal, totalInst, baseInst };
  }

  function getWeeklyLoanInstallments(store, empId, weekStartISO) {
    const items = [];
    const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(weekStartISO));

    (store.loans || []).forEach(ln => {
      if (ln.empId !== empId) return;
      const { principal, totalInst, baseInst } = resolveLoanSchedule(ln);
      if (principal <= 0) return;

      const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(ln.loanDate || weekStartISO));
      const weeksElapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));

      if (weeksElapsed >= 0 && weeksElapsed < totalInst) {
        const amount = (weeksElapsed === totalInst - 1)
          ? Math.max(0, round2(principal - baseInst * (totalInst - 1)))
          : Math.min(principal, baseInst);
        const desc = ln.description || ln.reason || 'Staff Loan';
        items.push({
          id: ln.id,
          description: desc,
          installmentNo: weeksElapsed + 1,
          totalInstallments: totalInst,
          label: `${desc} (${weeksElapsed + 1}/${totalInst})`,
          amount: Math.max(0, amount)
        });
      }
    });

    const total = round2(items.reduce((s, i) => s + i.amount, 0));
    return { items, total };
  }

  function getMonthlyLoanInstallments(store, empId, monthStr) {
    const items = [];
    const [tY, tM] = (monthStr || PayrollStore.todayISO().slice(0, 7)).slice(0, 7).split('-').map(Number);

    (store.loans || []).forEach(ln => {
      if (ln.empId !== empId) return;
      const { principal, totalInst, baseInst } = resolveLoanSchedule(ln);
      if (principal <= 0) return;

      const [lY, lM] = (ln.loanDate || `${tY}-${String(tM).padStart(2, '0')}-01`).slice(0, 7).split('-').map(Number);
      const monthsElapsed = (tY - lY) * 12 + (tM - lM);

      if (monthsElapsed >= 0 && monthsElapsed < totalInst) {
        const amount = (monthsElapsed === totalInst - 1)
          ? Math.max(0, round2(principal - baseInst * (totalInst - 1)))
          : Math.min(principal, baseInst);
        const desc = ln.description || ln.reason || 'Staff Loan';
        items.push({
          id: ln.id,
          description: desc,
          installmentNo: monthsElapsed + 1,
          totalInstallments: totalInst,
          label: `${desc} (${monthsElapsed + 1}/${totalInst})`,
          amount: Math.max(0, amount)
        });
      }
    });

    const total = round2(items.reduce((s, i) => s + i.amount, 0));
    return { items, total };
  }

  function getPeriodBreakageDeduction(store, empId, periodStartISO, periodEndISO, preRegisterNetPay) {
    const eligibleEntries = (store.breakages || []).filter(b => {
      if (b.empId !== empId) return false;
      const hasConsent = Boolean(b.signedAck) && (b.fairHearing === undefined || Boolean(b.fairHearing));
      if (!hasConsent) return false;
      const d = (b.date || '').slice(0, 10);
      return d >= periodStartISO && d <= periodEndISO;
    });

    const rawTotal = round2(eligibleEntries.reduce((s, b) => s + (Number(b.amount) || 0), 0));
    if (rawTotal <= 0) {
      return { rawTotal: 0, deducted: 0, capped: false, unrecovered: 0, items: [] };
    }

    // BCEA Sec. 34: Max 25% of net remuneration in a single pay period
    const cap25 = Math.max(0, round2(preRegisterNetPay * 0.25));
    const deducted = Math.min(rawTotal, cap25);
    const unrecovered = round2(rawTotal - deducted);

    return {
      rawTotal,
      deducted,
      capped: rawTotal > cap25,
      unrecovered,
      items: eligibleEntries
    };
  }

  function getWeeklyPaidLeaveHours(store, empId, weekStartISO) {
    const targetMon = PayrollStore.getMondayOfWeek(weekStartISO);
    return round2((store.leaveRecords || []).reduce((sum, lv) => {
      if (lv.empId !== empId) return sum;
      const lvWeek = lv.weekStart
        ? PayrollStore.getMondayOfWeek(lv.weekStart)
        : (lv.startDate ? PayrollStore.getMondayOfWeek(lv.startDate) : '');
      if (lvWeek !== targetMon) return sum;
      const hrs = lv.hours !== undefined ? Number(lv.hours) : (Number(lv.days || 0) * 9);
      return sum + (hrs || 0);
    }, 0));
  }

  /* --------------------------------------------------------------------------
   * 2. Monthly Adjustment Storage Helpers
   * -------------------------------------------------------------------------- */
  function getMonthlyAdjustment(store, monthStr, empId) {
    const mKey = (monthStr || '').slice(0, 7);
    const src = (store.monthlyAdjustments && store.monthlyAdjustments[mKey] && store.monthlyAdjustments[mKey][empId]) || {};
    return {
      mealAllowanceOverride: (src.mealAllowanceOverride !== undefined && src.mealAllowanceOverride !== null && src.mealAllowanceOverride !== '')
        ? Number(src.mealAllowanceOverride)
        : null,
      bonus: Number(src.bonus || 0) || 0,
      deduction: Number(src.deduction || 0) || 0,
      note: String(src.note || '').trim()
    };
  }

  function setMonthlyAdjustment(store, monthStr, empId, patch) {
    const mKey = (monthStr || '').slice(0, 7);
    if (!store.monthlyAdjustments) store.monthlyAdjustments = {};
    if (!store.monthlyAdjustments[mKey]) store.monthlyAdjustments[mKey] = {};
    const prev = getMonthlyAdjustment(store, mKey, empId);
    store.monthlyAdjustments[mKey][empId] = Object.assign({}, prev, patch);
  }

  /* --------------------------------------------------------------------------
   * 3. Weekly Wage Run Engine (Mon-Sun)
   * -------------------------------------------------------------------------- */
  function calcWeeklyUif(remuneration, uifExempt) {
    if (uifExempt) {
      return { employee: 0, employer: 0, total: 0, cappedRemuneration: 0 };
    }
    const gross = Math.max(0, Number(remuneration) || 0);
    const capped = Math.min(gross, WEEKLY_UIF_CEILING);
    const emp = round2(capped * 0.01);
    const er = round2(capped * 0.01);
    return {
      employee: emp,
      employer: er,
      total: round2(emp + er),
      cappedRemuneration: capped
    };
  }

  function calculateWeeklyPayroll(weekStartISO, storeOverride) {
    const store = storeOverride || PayrollStore.getActiveStore();
    const targetWeek = weekStartISO || getActiveWeekStr();
    const ts = HoursEngine.calculateWeeklyTimesheet(targetWeek, store);
    const weekStart = ts.weekStart;
    const weekEnd = ts.weekEnd;

    const lines = [];

    ts.rows.forEach(row => {
      const emp = row.employee;
      const isMonthlySalaried = emp.payType === 'MONTHLY_SALARY' || emp.payType === 'MONTHLY_SALARIED';
      if (isMonthlySalaried) return;

      const isFixedWeekly = emp.payType === 'WEEKLY_FIXED';
      const leaveHours = row.leaveHours !== undefined
        ? round2(row.leaveHours)
        : getWeeklyPaidLeaveHours(store, emp.id, weekStart);
      const phHours = round2(row.publicHolidayHours || 0);

      // Start-date & resignation period guards
      if (emp.startDate && emp.startDate > weekEnd && row.totalHours === 0 && leaveHours === 0) return;
      if (emp.endDate && emp.endDate < weekStart && row.totalHours === 0 && leaveHours === 0) return;

      const uniformPlan = getUniformInstallmentsForWeek(store, emp.id, weekStart);
      const loanPlan = getWeeklyLoanInstallments(store, emp.id, weekStart);

      if (!isFixedWeekly && row.totalHours === 0 && leaveHours === 0 && (row.bonus || 0) === 0 && (row.deduction || 0) === 0 && uniformPlan.total === 0 && loanPlan.total === 0) {
        return;
      }

      let normalPay = 0;
      let overtimePay = 0;
      let sundayPay = 0;
      let publicHolidayPay = 0;
      let leavePay = 0;
      let effectiveHourlyRate = round2(emp.rate);

      if (isFixedWeekly) {
        normalPay = round2(emp.rate);
        effectiveHourlyRate = round2(emp.rate / 45);
        overtimePay = round2((row.overtimeHours || 0) * effectiveHourlyRate * 1.5);
        sundayPay = round2((row.sundayHours || 0) * effectiveHourlyRate * 1.5);
        publicHolidayPay = round2(phHours * effectiveHourlyRate * 2.0);
        leavePay = 0;
      } else {
        normalPay = round2((row.normalHours || 0) * effectiveHourlyRate);
        overtimePay = round2((row.overtimeHours || 0) * effectiveHourlyRate * 1.5);
        sundayPay = round2((row.sundayHours || 0) * effectiveHourlyRate * 1.5);
        publicHolidayPay = round2(phHours * effectiveHourlyRate * 2.0);
        leavePay = round2(leaveHours * effectiveHourlyRate);
      }

      const mealAllowance = round2(row.mealAllowanceAmount || 0);
      const bonus = round2(row.bonus || 0);
      const taxiAllowance = round2(row.taxiAmount || 0);

      // Remuneration subject to UIF (basic, OT, Sunday, PH, paid leave, meal allowance, bonus)
      const grossWage = round2(normalPay + overtimePay + sundayPay + publicHolidayPay + leavePay + mealAllowance + bonus);
      const uif = calcWeeklyUif(grossWage, emp.uifExempt);

      // Net before register deductions (includes non-UIF night taxi reimbursement)
      const preRegisterNet = Math.max(0, round2(grossWage + taxiAllowance - uif.employee));
      const breakagePlan = getPeriodBreakageDeduction(store, emp.id, weekStart, weekEnd, preRegisterNet);

      const otherDeduction = round2(row.deduction || 0);
      const totalDeductions = round2(uif.employee + uniformPlan.total + loanPlan.total + breakagePlan.deducted + otherDeduction);
      const netPay = Math.max(0, round2(grossWage + taxiAllowance - totalDeductions));

      // P&L Employer Cost = Gross Wage + Taxi Allowance + Employer 1% UIF
      const totalEmployerCost = round2(grossWage + taxiAllowance + uif.employer);
      const pnlGroup = PayrollStore.getPnlDeptGroup(emp);
      const bohCost = pnlGroup === 'BOH'
        ? totalEmployerCost
        : pnlGroup === 'SPLIT'
          ? round2(totalEmployerCost * 0.48)
          : 0;
      const fohCost = round2(totalEmployerCost - bohCost);

      lines.push({
        periodType: 'WEEKLY',
        weekStart,
        weekEnd,
        employee: emp,
        empId: emp.id,
        pilotNumber: emp.pilotNumber,
        fullName: emp.fullName,
        idNumber: emp.idNumber,
        dept: emp.dept,
        role: emp.jobTitle || emp.role || '',
        pnlDeptGroup: pnlGroup,
        payType: emp.payType,
        rate: effectiveHourlyRate,
        baseRate: round2(emp.rate),
        normalHours: round2(row.normalHours || 0),
        overtimeHours: round2(row.overtimeHours || 0),
        sundayHours: round2(row.sundayHours || 0),
        publicHolidayHours: phHours,
        leaveHours,
        totalHours: round2((row.totalHours || 0) + leaveHours),
        normalPay,
        overtimePay,
        sundayPay,
        publicHolidayPay,
        leavePay,
        mealAllowance,
        bonus,
        grossWage,
        taxiTrips: row.taxiTrips || 0,
        taxiAllowance,
        uifEmployee: uif.employee,
        uifEmployer: uif.employer,
        uifTotal: uif.total,
        uniformDeduction: uniformPlan.total,
        uniformItems: uniformPlan.items,
        loanDeduction: loanPlan.total,
        loanItems: loanPlan.items,
        breakageDeduction: breakagePlan.deducted,
        breakageCapped: breakagePlan.capped,
        breakageUnrecovered: breakagePlan.unrecovered,
        otherDeduction,
        adjustmentNote: row.adjustmentNote || '',
        totalDeductions,
        netPay,
        totalEmployerCost,
        bohCost,
        fohCost
      });
    });

    const totals = lines.reduce((acc, l) => {
      acc.normalHours = round2(acc.normalHours + l.normalHours);
      acc.overtimeHours = round2(acc.overtimeHours + l.overtimeHours);
      acc.sundayHours = round2(acc.sundayHours + l.sundayHours);
      acc.publicHolidayHours = round2(acc.publicHolidayHours + l.publicHolidayHours);
      acc.leaveHours = round2(acc.leaveHours + l.leaveHours);
      acc.totalHours = round2(acc.totalHours + l.totalHours);
      acc.grossWage = round2(acc.grossWage + l.grossWage);
      acc.taxiAllowance = round2(acc.taxiAllowance + l.taxiAllowance);
      acc.uifEmployee = round2(acc.uifEmployee + l.uifEmployee);
      acc.uifEmployer = round2(acc.uifEmployer + l.uifEmployer);
      acc.uniformDeduction = round2(acc.uniformDeduction + l.uniformDeduction);
      acc.loanDeduction = round2(acc.loanDeduction + l.loanDeduction);
      acc.breakageDeduction = round2(acc.breakageDeduction + l.breakageDeduction);
      acc.otherDeduction = round2(acc.otherDeduction + l.otherDeduction);
      acc.totalDeductions = round2(acc.totalDeductions + l.totalDeductions);
      acc.netPay = round2(acc.netPay + l.netPay);
      acc.totalEmployerCost = round2(acc.totalEmployerCost + l.totalEmployerCost);
      acc.bohCost = round2(acc.bohCost + l.bohCost);
      acc.fohCost = round2(acc.fohCost + l.fohCost);

      const isMgr = String(l.dept || '').startsWith('MANAGER');
      if (isMgr) {
        acc.wkMgrNet = round2(acc.wkMgrNet + l.netPay);
      } else if (l.pnlDeptGroup === 'BOH') {
        acc.bohNet = round2(acc.bohNet + l.netPay);
      } else if (l.pnlDeptGroup === 'FOH') {
        acc.fohNet = round2(acc.fohNet + l.netPay);
      } else {
        const splitBoh = round2(l.netPay * 0.48);
        acc.bohNet = round2(acc.bohNet + splitBoh);
        acc.fohNet = round2(acc.fohNet + round2(l.netPay - splitBoh));
      }
      return acc;
    }, {
      normalHours: 0,
      overtimeHours: 0,
      sundayHours: 0,
      publicHolidayHours: 0,
      leaveHours: 0,
      totalHours: 0,
      grossWage: 0,
      taxiAllowance: 0,
      uifEmployee: 0,
      uifEmployer: 0,
      uniformDeduction: 0,
      loanDeduction: 0,
      breakageDeduction: 0,
      otherDeduction: 0,
      totalDeductions: 0,
      netPay: 0,
      bohNet: 0,
      fohNet: 0,
      wkMgrNet: 0,
      cashDraw10Pct: 0,
      totalEmployerCost: 0,
      bohCost: 0,
      fohCost: 0
    });

    totals.cashDraw10Pct = round2(totals.netPay * 0.10);

    return {
      weekStart,
      weekEnd,
      lockedDaysCount: ts.lockedCount,
      lines,
      totals
    };
  }

  /* --------------------------------------------------------------------------
   * 4. Monthly Salaried Payroll Engine (SARS 2026/27 PAYE & SA ID Age Rebates)
   * -------------------------------------------------------------------------- */
  function calculateMonthlyPayroll(monthStr, storeOverride) {
    const store = storeOverride || PayrollStore.getActiveStore();
    const targetMonth = (monthStr || getActiveMonthStr()).slice(0, 7);
    const payday = PayrollStore.getLastFridayOfMonth(targetMonth);
    const [yyyy, mm] = targetMonth.split('-').map(Number);
    const monthStartISO = `${targetMonth}-01`;
    const monthEndISO = PayrollStore.formatLocalISO(new Date(yyyy, mm, 0, 12, 0, 0));
    const includeSdl = Boolean(PayrollStore.getState().includeSdl || document.getElementById('sdlToggleCheckbox')?.checked);

    const monthlyHoursMap = HoursEngine.calculateMonthlyHoursSummary(targetMonth, store);
    const lines = [];

    const salariedEmps = [...(store.employees || [])]
      .filter(e => e.payType === 'MONTHLY_SALARY' || e.payType === 'MONTHLY_SALARIED')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    salariedEmps.forEach(emp => {
      if (emp.startDate && emp.startDate.slice(0, 7) > targetMonth) return;
      if (emp.endDate && emp.endDate.slice(0, 7) < targetMonth) return;
      if (emp.status !== 'ACTIVE' && (!emp.endDate || emp.endDate.slice(0, 7) < targetMonth)) return;

      const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, payday.dateStr);
      const hrsInfo = monthlyHoursMap[emp.id] || { totalHours: 0, daysWorked: 0, taxiTrips: 0 };
      const adj = getMonthlyAdjustment(store, targetMonth, emp.id);

      const basicSalary = round2(emp.rate);
      const profileMonthlyMeal = Number(emp.monthlyMealAllowance || emp.monthlyMeal || 0);
      const defaultMeal = profileMonthlyMeal > 0
        ? round2(profileMonthlyMeal)
        : round2(hrsInfo.daysWorked * (Number(emp.dailyMealAllowance) || 0));
      const mealAllowance = adj.mealAllowanceOverride !== null
        ? round2(adj.mealAllowanceOverride)
        : defaultMeal;
      const bonus = round2(adj.bonus);

      const grossSalary = round2(basicSalary + mealAllowance + bonus);
      const paye = PayrollStore.calcMonthlyPaye2027(grossSalary, idInfo.age);
      const uif = PayrollStore.calcUif(grossSalary, emp.uifExempt);
      const sdlEmployer = includeSdl ? round2(grossSalary * 0.01) : 0;

      const preRegisterNet = Math.max(0, round2(grossSalary - paye - uif.employee));
      const loanPlan = getMonthlyLoanInstallments(store, emp.id, targetMonth);
      const breakagePlan = getPeriodBreakageDeduction(store, emp.id, monthStartISO, monthEndISO, preRegisterNet);
      const otherDeduction = round2(adj.deduction);

      const totalDeductions = round2(paye + uif.employee + loanPlan.total + breakagePlan.deducted + otherDeduction);
      const netPay = Math.max(0, round2(grossSalary - totalDeductions));

      const totalEmployerCost = round2(grossSalary + uif.employer + sdlEmployer);
      const pnlGroup = PayrollStore.getPnlDeptGroup(emp);
      const bohCost = pnlGroup === 'BOH'
        ? totalEmployerCost
        : pnlGroup === 'SPLIT'
          ? round2(totalEmployerCost * 0.48)
          : 0;
      const fohCost = round2(totalEmployerCost - bohCost);

      lines.push({
        periodType: 'MONTHLY',
        monthStr: targetMonth,
        monthStartISO,
        monthEndISO,
        payday,
        employee: emp,
        empId: emp.id,
        pilotNumber: emp.pilotNumber,
        fullName: emp.fullName,
        idNumber: emp.idNumber,
        dob: idInfo.dob,
        age: idInfo.age,
        dept: emp.dept,
        role: emp.jobTitle || emp.role || '',
        pnlDeptGroup: pnlGroup,
        daysWorked: hrsInfo.daysWorked,
        posHours: round2(hrsInfo.totalHours || 0),
        hoursWorked: hrsInfo.totalHours > 0 ? hrsInfo.totalHours : 195,
        basicSalary,
        mealAllowance,
        mealAllowanceOverridden: adj.mealAllowanceOverride !== null,
        bonus,
        grossSalary,
        paye,
        uifEmployee: uif.employee,
        uifEmployer: uif.employer,
        uifTotal: uif.total,
        sdlEmployer,
        loanDeduction: loanPlan.total,
        loanItems: loanPlan.items,
        breakageDeduction: breakagePlan.deducted,
        breakageCapped: breakagePlan.capped,
        otherDeduction,
        adjustmentNote: adj.note,
        totalDeductions,
        netPay,
        totalEmployerCost,
        bohCost,
        fohCost
      });
    });

    const totals = lines.reduce((acc, l) => {
      acc.basicSalary = round2(acc.basicSalary + l.basicSalary);
      acc.mealAllowance = round2(acc.mealAllowance + l.mealAllowance);
      acc.bonus = round2(acc.bonus + l.bonus);
      acc.grossSalary = round2(acc.grossSalary + l.grossSalary);
      acc.paye = round2(acc.paye + l.paye);
      acc.uifEmployee = round2(acc.uifEmployee + l.uifEmployee);
      acc.uifEmployer = round2(acc.uifEmployer + l.uifEmployer);
      acc.sdlEmployer = round2(acc.sdlEmployer + l.sdlEmployer);
      acc.loanDeduction = round2(acc.loanDeduction + l.loanDeduction);
      acc.breakageDeduction = round2(acc.breakageDeduction + l.breakageDeduction);
      acc.otherDeduction = round2(acc.otherDeduction + l.otherDeduction);
      acc.totalDeductions = round2(acc.totalDeductions + l.totalDeductions);
      acc.netPay = round2(acc.netPay + l.netPay);
      acc.totalEmployerCost = round2(acc.totalEmployerCost + l.totalEmployerCost);
      acc.bohCost = round2(acc.bohCost + l.bohCost);
      acc.fohCost = round2(acc.fohCost + l.fohCost);
      return acc;
    }, {
      basicSalary: 0,
      mealAllowance: 0,
      bonus: 0,
      grossSalary: 0,
      paye: 0,
      uifEmployee: 0,
      uifEmployer: 0,
      sdlEmployer: 0,
      loanDeduction: 0,
      breakageDeduction: 0,
      otherDeduction: 0,
      totalDeductions: 0,
      netPay: 0,
      totalEmployerCost: 0,
      bohCost: 0,
      fohCost: 0
    });

    return {
      monthStr: targetMonth,
      monthStartISO,
      monthEndISO,
      payday,
      includeSdl,
      lines,
      totals
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Tab 4 Registers Rendering & Employee Dropdown Sync
   * -------------------------------------------------------------------------- */
  function populateRegisterEmployeeSelects(store) {
    const selectIds = ['brkEmpSelect', 'uniEmpSelect', 'loanEmpSelect', 'lvEmpSelect'];
    const emps = [...(store.employees || [])].sort((a, b) => a.fullName.localeCompare(b.fullName));

    selectIds.forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      if (emps.length === 0) {
        sel.innerHTML = '<option value="">-- Add staff in Tab 3 first --</option>';
        return;
      }
      sel.innerHTML = '<option value="">-- Select Employee --</option>' + emps.map(e => {
        const tag = e.pilotNumber ? `#${PayrollStore.escapeHtml(e.pilotNumber)} ` : '';
        return `<option value="${PayrollStore.escapeHtml(e.id)}">${tag}${PayrollStore.escapeHtml(e.fullName)} (${PayrollStore.escapeHtml(e.dept)})</option>`;
      }).join('');
      if (prev && emps.some(e => e.id === prev)) {
        sel.value = prev;
      }
    });
  }

  function renderRegisters() {
    const store = PayrollStore.getActiveStore();
    const activeWeek = getActiveWeekStr();
    const activeMonth = getActiveMonthStr();

    populateRegisterEmployeeSelects(store);

    // 1. Breakages & Shortages (7 columns matching index.html)
    const brkBody = document.getElementById('breakageTableBody');
    if (brkBody) {
      const sortedBrk = [...(store.breakages || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      if (sortedBrk.length === 0) {
        brkBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No breakages or till shortages logged yet.</td></tr>';
      } else {
        brkBody.innerHTML = sortedBrk.map(b => {
          const compliant = Boolean(b.signedAck);
          const badge = compliant
            ? '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] text-[10px] font-semibold">Signed (25% Cap)</span>'
            : '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">Unsigned</span>';
          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(b.date || '')}</td>
              <td class="p-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(formatWeekLabel(b.date))}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(b.employeeName || '')}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(b.description || b.item || '')}</td>
              <td class="p-2 text-right font-mono font-semibold text-[#7F2D2D]">${PayrollStore.formatZar(b.amount)}</td>
              <td class="p-2 text-center">${badge}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-reg="breakages" data-del-id="${PayrollStore.escapeHtml(b.id)}" class="text-[#7F2D2D] hover:underline font-semibold">Delete</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 2. Uniforms (7 columns matching index.html)
    const uniBody = document.getElementById('uniformTableBody');
    if (uniBody) {
      const sortedUni = [...(store.uniforms || [])].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
      if (sortedUni.length === 0) {
        uniBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No uniform issues recorded yet.</td></tr>';
      } else {
        const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(activeWeek));
        uniBody.innerHTML = sortedUni.map(u => {
          const { totalCost, totalInst, baseInst } = resolveUniformSchedule(u);
          const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(u.issueDate || activeWeek));
          const weeksElapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));
          const paidInst = Math.max(0, Math.min(totalInst, weeksElapsed + 1));
          const paidSoFar = paidInst >= totalInst ? totalCost : round2(paidInst * baseInst);
          const remaining = Math.max(0, round2(totalCost - paidSoFar));

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(u.issueDate || '')}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(u.employeeName || '')}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(u.description || u.items || '')}</td>
              <td class="p-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(totalCost)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${PayrollStore.formatZar(baseInst)} <span class="text-[10px] text-slate-500">(${totalInst}x)</span></td>
              <td class="p-2 text-right font-mono font-semibold ${remaining > 0 ? 'text-[#73511B]' : 'text-[#1E523A]'}">${PayrollStore.formatZar(remaining)}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-reg="uniforms" data-del-id="${PayrollStore.escapeHtml(u.id)}" class="text-[#7F2D2D] hover:underline font-semibold">Delete</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 3. Staff Loans & Advances (8 columns matching index.html #loansTableBody)
    const loanBody = document.getElementById('loansTableBody');
    if (loanBody) {
      const sortedLoans = [...(store.loans || [])].sort((a, b) => (b.loanDate || '').localeCompare(a.loanDate || ''));
      if (sortedLoans.length === 0) {
        loanBody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No staff loans or advances recorded yet.</td></tr>';
      } else {
        const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(activeWeek));
        const [tY, tM] = activeMonth.split('-').map(Number);

        loanBody.innerHTML = sortedLoans.map(ln => {
          const emp = (store.employees || []).find(e => e.id === ln.empId);
          const isMonthly = emp && (emp.payType === 'MONTHLY_SALARY' || emp.payType === 'MONTHLY_SALARIED');
          const { principal, totalInst, baseInst } = resolveLoanSchedule(ln);

          let elapsed = 0;
          if (isMonthly) {
            const [lY, lM] = (ln.loanDate || `${tY}-${String(tM).padStart(2, '0')}-01`).slice(0, 7).split('-').map(Number);
            elapsed = (tY - lY) * 12 + (tM - lM);
          } else {
            const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(ln.loanDate || activeWeek));
            elapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));
          }

          const paidCount = Math.max(0, Math.min(totalInst, elapsed + 1));
          const paidSoFar = paidCount >= totalInst ? principal : round2(paidCount * baseInst);
          const balance = Math.max(0, round2(principal - paidSoFar));

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(ln.loanDate || '')}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(ln.employeeName || '')}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(ln.description || ln.reason || '')}</td>
              <td class="p-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(principal)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${PayrollStore.formatZar(baseInst)}${isMonthly ? '/mo' : '/wk'}</td>
              <td class="p-2 text-center">
                <span class="px-2 py-0.5 rounded-full bg-[#E6F0F8] text-[#234869] border border-[#C2D7EA] text-[10px] font-mono font-semibold">${paidCount}/${totalInst}</span>
              </td>
              <td class="p-2 text-right font-mono font-semibold ${balance > 0 ? 'text-[#73511B]' : 'text-[#1E523A]'}">${PayrollStore.formatZar(balance)}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-reg="loans" data-del-id="${PayrollStore.escapeHtml(ln.id)}" class="text-[#7F2D2D] hover:underline font-semibold">Delete</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 4. Paid Leave Tracker (8 columns matching index.html #leaveTableBody)
    const leaveBody = document.getElementById('leaveTableBody');
    if (leaveBody) {
      const sortedLeave = [...(store.leaveRecords || [])].sort((a, b) => (b.weekStart || b.startDate || '').localeCompare(a.weekStart || a.startDate || ''));
      if (sortedLeave.length === 0) {
        leaveBody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No paid leave logged yet.</td></tr>';
      } else {
        leaveBody.innerHTML = sortedLeave.map(lv => {
          const emp = (store.employees || []).find(e => e.id === lv.empId);
          const hrs = lv.hours !== undefined ? round2(lv.hours) : round2((Number(lv.days) || 0) * 9);
          const hourlyRate = emp
            ? (emp.payType === 'WEEKLY_FIXED' ? round2(emp.rate / 45) : (emp.payType === 'WEEKLY_HOURLY' ? round2(emp.rate) : 0))
            : 0;
          const leavePay = round2(hrs * hourlyRate);
          const wkLabel = lv.weekStart || (lv.startDate ? PayrollStore.getMondayOfWeek(lv.startDate) : '-');
          const dateLabel = lv.dateRange || (lv.startDate ? `${lv.startDate} to ${lv.endDate || lv.startDate}` : '-');

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(wkLabel)}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(lv.employeeName || '')}</td>
              <td class="p-2"><span class="px-2 py-0.5 rounded bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] text-[10px] font-semibold">${PayrollStore.escapeHtml(lv.leaveType || 'ANNUAL')}</span></td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(dateLabel)}</td>
              <td class="p-2 text-right font-mono text-slate-800">${hrs.toFixed(2)}</td>
              <td class="p-2 text-right font-mono font-semibold text-[#1E523A]">${PayrollStore.formatZar(leavePay)}</td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(lv.notes || '')}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-reg="leaveRecords" data-del-id="${PayrollStore.escapeHtml(lv.id)}" class="text-[#7F2D2D] hover:underline font-semibold">Delete</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    document.querySelectorAll('[data-del-reg]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-del-reg');
        const id = btn.getAttribute('data-del-id');
        if (!Array.isArray(store[key])) return;
        store[key] = store[key].filter(item => item.id !== id);
        PayrollStore.saveState();
        PayrollStore.showToast('Register entry deleted.', 'info');
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 6. Tab 5 Weekly & Monthly Payroll Tables Rendering
   * -------------------------------------------------------------------------- */
  function setTextIfExists(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function renderPayrollTables() {
    const activeWeek = getActiveWeekStr();
    const activeMonth = getActiveMonthStr();
    const weeklyRun = calculateWeeklyPayroll(activeWeek);

    // Populate all 9 Weekly Summary Cards in index.html
    setTextIfExists('sumBohNet', PayrollStore.formatZar(weeklyRun.totals.bohNet));
    setTextIfExists('sumFohNet', PayrollStore.formatZar(weeklyRun.totals.fohNet));
    setTextIfExists('sumWkMgrNet', PayrollStore.formatZar(weeklyRun.totals.wkMgrNet));
    setTextIfExists('sumWkGross', PayrollStore.formatZar(weeklyRun.totals.grossWage));
    setTextIfExists('sumWkUif', `${PayrollStore.formatZar(weeklyRun.totals.uifEmployee)} / ${PayrollStore.formatZar(weeklyRun.totals.uifEmployer)}`);
    setTextIfExists('sumWkTaxi', PayrollStore.formatZar(weeklyRun.totals.taxiAllowance));
    setTextIfExists('sumWkOtherDed', PayrollStore.formatZar(round2(weeklyRun.totals.breakageDeduction + weeklyRun.totals.uniformDeduction + weeklyRun.totals.loanDeduction + weeklyRun.totals.otherDeduction)));
    setTextIfExists('sumWkNetEft', PayrollStore.formatZar(weeklyRun.totals.netPay));
    setTextIfExists('sumWkCashDraw', PayrollStore.formatZar(weeklyRun.totals.cashDraw10Pct));

    // Render 17-column Weekly Payroll Table (#weeklyPayrollTableBody)
    const wkBody = document.getElementById('weeklyPayrollTableBody');
    if (wkBody) {
      if (weeklyRun.lines.length === 0) {
        wkBody.innerHTML = '<tr><td colspan="17" class="p-6 text-center text-slate-400">No weekly wages calculated for this week. Add staff in Tab 3 and lock daily shifts in Tab 1.</td></tr>';
      } else {
        wkBody.innerHTML = weeklyRun.lines.map(l => {
          const brkUniTotal = round2(l.breakageDeduction + l.uniformDeduction + l.otherDeduction);
          const uniformHint = l.uniformItems.map(i => i.label).join(', ');
          const loanHint = l.loanItems.map(i => i.label).join(', ');
          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-semibold text-slate-900">${PayrollStore.escapeHtml(l.fullName)}</td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(l.role || l.dept)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(l.rate)}</td>
              <td class="p-2 text-right font-mono">${l.normalHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${l.sundayHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${l.overtimeHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-[#3A356B]">${l.publicHolidayHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-[#1E523A]">${l.leaveHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(l.taxiAllowance)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(round2(l.bonus + l.mealAllowance))}</td>
              <td class="p-2 text-right font-mono font-semibold text-slate-900">${PayrollStore.formatZar(l.grossWage)}</td>
              <td class="p-2 text-right font-mono text-slate-600">${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="p-2 text-right font-mono text-slate-600">R 0.00</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]" title="${PayrollStore.escapeHtml(uniformHint)}">${PayrollStore.formatZar(brkUniTotal)}${l.breakageCapped ? '*' : ''}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]" title="${PayrollStore.escapeHtml(loanHint)}">${PayrollStore.formatZar(l.loanDeduction)}</td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A]">${PayrollStore.formatZar(l.netPay)}</td>
              <td class="p-2 text-center">
                <button type="button" data-print-weekly-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-1 text-xs font-semibold bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] rounded">Slip</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Monthly Salaried Run (#monthlyPayrollTableBody — 13 columns)
    const monthlyRun = calculateMonthlyPayroll(activeMonth);
    const moBody = document.getElementById('monthlyPayrollTableBody');
    if (moBody) {
      if (monthlyRun.lines.length === 0) {
        moBody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-slate-400">No monthly salaried employees found. Add salaried managers/staff in Tab 3 (Staff &amp; Rates Vault).</td></tr>';
      } else {
        moBody.innerHTML = monthlyRun.lines.map(l => {
          const totalLoanAndOther = round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction);
          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap font-semibold text-slate-900">${PayrollStore.escapeHtml(l.fullName)}${l.age != null ? ` <span class="text-[10px] font-mono text-slate-500">(${l.age}y)</span>` : ''}</td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(l.role || '-')}</td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(l.dept)}</td>
              <td class="p-2 text-right font-mono text-slate-600">${l.posHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(l.basicSalary)}</td>
              <td class="p-2 text-right">
                <button type="button" data-mo-adj-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-[#F8FAFC] hover:bg-[#EDF3F8] text-xs font-mono" title="Click to edit monthly meals, incentive, or deduction">${PayrollStore.formatZar(l.mealAllowance)}</button>
              </td>
              <td class="p-2 text-right">
                <button type="button" data-mo-adj-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-[#F8FAFC] hover:bg-[#EDF3F8] text-xs font-mono" title="Click to edit monthly meals, incentive, or deduction">${PayrollStore.formatZar(l.bonus)}</button>
              </td>
              <td class="p-2 text-right font-mono font-semibold text-slate-900">${PayrollStore.formatZar(l.grossSalary)}</td>
              <td class="p-2 text-right font-mono font-semibold text-[#73511B]">${PayrollStore.formatZar(l.paye)}</td>
              <td class="p-2 text-right font-mono text-slate-600">${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(totalLoanAndOther)}</td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A]">${PayrollStore.formatZar(l.netPay)}</td>
              <td class="p-2 text-center">
                <button type="button" data-print-monthly-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-1 text-xs font-semibold bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] rounded">Slip</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Bind monthly meal/incentive/deduction override buttons
    moBody?.querySelectorAll('[data-mo-adj-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-mo-adj-emp');
        const store = PayrollStore.getActiveStore();
        const emp = (store.employees || []).find(e => e.id === empId);
        if (!emp) return;
        const curr = getMonthlyAdjustment(store, activeMonth, empId);
        const mealPrompt = prompt(
          `Monthly Staff Meals (R) for ${emp.fullName} (${activeMonth}):\n(Leave blank to revert to profile default, or enter 0 for R 0.00)`,
          curr.mealAllowanceOverride !== null ? String(curr.mealAllowanceOverride) : ''
        );
        if (mealPrompt === null) return;
        const bonusPrompt = prompt(`Monthly Incentive / Bonus (R) for ${emp.fullName}:`, String(curr.bonus));
        if (bonusPrompt === null) return;
        const dedPrompt = prompt(`Other Monthly Deduction (R) for ${emp.fullName}:`, String(curr.deduction));
        if (dedPrompt === null) return;

        const trimmedMeal = mealPrompt.trim();
        setMonthlyAdjustment(store, activeMonth, empId, {
          mealAllowanceOverride: trimmedMeal === '' ? null : Math.max(0, parseFloat(trimmedMeal) || 0),
          bonus: Math.max(0, parseFloat(bonusPrompt) || 0),
          deduction: Math.max(0, parseFloat(dedPrompt) || 0)
        });
        PayrollStore.saveState();
        PayrollStore.showToast(`Updated monthly adjustments for ${emp.fullName}.`, 'success');
      });
    });

    // Bind individual payslip print buttons
    wkBody?.querySelectorAll('[data-print-weekly-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-print-weekly-emp');
        if (global.ExportsPayslips) {
          global.ExportsPayslips.printWeeklyPayslips(activeWeek, empId);
        }
      });
    });

    moBody?.querySelectorAll('[data-print-monthly-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-print-monthly-emp');
        if (global.ExportsPayslips) {
          global.ExportsPayslips.printMonthlyPayslips(activeMonth, empId);
        }
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 7. Form Submit & Control Bindings (Matched to index.html IDs)
   * -------------------------------------------------------------------------- */
  function initRegistersAndPayrollBindings() {
    const today = PayrollStore.todayISO();
    ['brkDate', 'uniDate', 'loanDate'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = today;
    });

    // Breakage & Shortage Form
    document.getElementById('breakageForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('brkEmpSelect')?.value;
      const emp = (store.employees || []).find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const signedAck = Boolean(document.getElementById('brkConsentSigned')?.checked);
      const desc = document.getElementById('brkItem')?.value.trim() || 'Breakage / Shortage';

      if (!store.breakages) store.breakages = [];
      store.breakages.push({
        id: PayrollStore.generateId('brk'),
        empId: emp.id,
        employeeName: emp.fullName,
        date: document.getElementById('brkDate')?.value || today,
        description: desc,
        amount: round2(parseFloat(document.getElementById('brkAmount')?.value) || 0),
        signedAck,
        fairHearing: signedAck
      });

      e.target.reset();
      if (document.getElementById('brkDate')) document.getElementById('brkDate').value = today;
      PayrollStore.saveState();
      PayrollStore.showToast(`Logged breakage/shortage for ${emp.fullName} (25% BCEA cap active).`, 'success');
    });

    // Uniform Issue Form
    document.getElementById('uniformForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('uniEmpSelect')?.value;
      const emp = (store.employees || []).find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const totalCost = round2(parseFloat(document.getElementById('uniTotalCost')?.value) || 0);
      const weeklyInst = round2(parseFloat(document.getElementById('uniWeeklyInstallment')?.value) || totalCost);
      const installments = weeklyInst > 0 ? Math.max(1, Math.ceil(totalCost / weeklyInst)) : 1;
      const desc = document.getElementById('uniItems')?.value.trim() || 'Uniform Issue';

      if (!store.uniforms) store.uniforms = [];
      store.uniforms.push({
        id: PayrollStore.generateId('uni'),
        empId: emp.id,
        employeeName: emp.fullName,
        issueDate: document.getElementById('uniDate')?.value || today,
        description: desc,
        totalCost,
        weeklyInstallment: weeklyInst,
        installments,
        installmentAmount: weeklyInst,
        signedAgreement: true
      });

      e.target.reset();
      if (document.getElementById('uniDate')) document.getElementById('uniDate').value = today;
      PayrollStore.saveState();
      PayrollStore.showToast(`Scheduled ${installments}x uniform deduction for ${emp.fullName}.`, 'success');
    });

    // Staff Loans & Advances Form
    document.getElementById('loanForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('loanEmpSelect')?.value;
      const emp = (store.employees || []).find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const principal = round2(parseFloat(document.getElementById('loanTotalAmount')?.value) || 0);
      const installmentAmt = round2(parseFloat(document.getElementById('loanInstallmentAmt')?.value) || principal);
      const installments = installmentAmt > 0 ? Math.max(1, Math.ceil(principal / installmentAmt)) : 1;
      const desc = document.getElementById('loanReason')?.value.trim() || 'Staff Advance / Loan';

      if (!store.loans) store.loans = [];
      store.loans.push({
        id: PayrollStore.generateId('lon'),
        empId: emp.id,
        employeeName: emp.fullName,
        loanDate: document.getElementById('loanDate')?.value || today,
        description: desc,
        principal,
        installments,
        installmentAmount: installmentAmt,
        signedAgreement: true
      });

      e.target.reset();
      if (document.getElementById('loanDate')) document.getElementById('loanDate').value = today;
      PayrollStore.saveState();
      PayrollStore.showToast(`Recorded ${installments}-installment loan for ${emp.fullName}.`, 'success');
    });

    // Paid Leave Form
    document.getElementById('leaveForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('lvEmpSelect')?.value;
      const emp = (store.employees || []).find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const hours = round2(parseFloat(document.getElementById('lvHours')?.value) || 0);
      const activeWeek = getActiveWeekStr();

      if (!store.leaveRecords) store.leaveRecords = [];
      store.leaveRecords.push({
        id: PayrollStore.generateId('lve'),
        empId: emp.id,
        employeeName: emp.fullName,
        weekStart: activeWeek,
        leaveType: document.getElementById('lvType')?.value || 'ANNUAL',
        dateRange: document.getElementById('lvDateRange')?.value.trim() || activeWeek,
        hours,
        days: round2(hours / 9),
        notes: document.getElementById('lvNotes')?.value.trim() || ''
      });

      e.target.reset();
      PayrollStore.saveState();
      PayrollStore.showToast(`Logged ${hours.toFixed(2)}h paid leave for ${emp.fullName}.`, 'success');
    });

    // SDL Checkbox Toggle
    const sdlCb = document.getElementById('sdlToggleCheckbox');
    if (sdlCb) {
      sdlCb.checked = Boolean(PayrollStore.getState().includeSdl);
      sdlCb.addEventListener('change', () => {
        PayrollStore.getState().includeSdl = sdlCb.checked;
        PayrollStore.saveState();
      });
    }

    // Tab 5 Action Buttons
    document.getElementById('btnRecalcPayroll')?.addEventListener('click', () => {
      renderPayrollTables();
      PayrollStore.showToast('Weekly wages & monthly salaries recalculated.', 'success');
    });

    document.getElementById('btnPrintAllPayslips')?.addEventListener('click', () => {
      const monthlyPanel = document.getElementById('pay-monthly');
      const isMonthlyOpen = monthlyPanel && !monthlyPanel.classList.contains('hidden');
      if (!global.ExportsPayslips) return;
      if (isMonthlyOpen) {
        global.ExportsPayslips.printMonthlyPayslips(getActiveMonthStr(), null);
      } else {
        global.ExportsPayslips.printWeeklyPayslips(getActiveWeekStr(), null);
      }
    });

    // Keep synced when week, month, or store changes
    document.getElementById('activeWeekInput')?.addEventListener('change', () => {
      renderRegisters();
      renderPayrollTables();
    });
    document.getElementById('activeMonthInput')?.addEventListener('change', () => {
      renderRegisters();
      renderPayrollTables();
    });

    window.addEventListener('stateChanged', () => {
      renderRegisters();
      renderPayrollTables();
    });
    window.addEventListener('dayLocked', renderPayrollTables);

    renderRegisters();
    renderPayrollTables();
  }

  global.PayrollEngine = {
    calculateWeeklyPayroll,
    calculateMonthlyPayroll,
    getUniformInstallmentsForWeek,
    getWeeklyLoanInstallments,
    getMonthlyLoanInstallments,
    getPeriodBreakageDeduction,
    getMonthlyAdjustment,
    setMonthlyAdjustment,
    renderRegisters,
    renderPayrollTables
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRegistersAndPayrollBindings);
  } else {
    initRegistersAndPayrollBindings();
  }
})(window);
