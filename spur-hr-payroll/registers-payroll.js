/* ============================================================================
 * registers-payroll.js
 * BCEA Section 34 Breakage/Shortage Register, Period-Aware Uniform & Loan
 * Installment Schedules, Leave Register, Weekly Wage Engine & Monthly PAYE Run
 * ============================================================================ */

(function (global) {
  'use strict';

  const WEEKLY_UIF_CEILING = Math.round(((17712 * 12) / 52) * 100) / 100; // R 4,087.38 / wk

  function round2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  /* --------------------------------------------------------------------------
   * 1. Period-Aware Installment & BCEA Section 34 Deduction Calculators
   * -------------------------------------------------------------------------- */
  function getUniformInstallmentsForWeek(store, empId, weekStartISO) {
    const items = [];
    const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(weekStartISO));

    (store.uniforms || []).forEach(u => {
      if (u.empId !== empId) return;
      const totalInst = Math.max(1, parseInt(u.installments, 10) || 1);
      const totalCost = round2(u.totalCost);
      if (totalCost <= 0) return;

      const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(u.issueDate || weekStartISO));
      const weeksElapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));

      if (weeksElapsed >= 0 && weeksElapsed < totalInst) {
        const baseInst = round2(totalCost / totalInst);
        const amount = (weeksElapsed === totalInst - 1)
          ? round2(totalCost - baseInst * (totalInst - 1))
          : baseInst;
        items.push({
          id: u.id,
          description: u.description || 'Uniform Issue',
          installmentNo: weeksElapsed + 1,
          totalInstallments: totalInst,
          label: `${u.description || 'Uniform'} (${weeksElapsed + 1}/${totalInst})`,
          amount: Math.max(0, amount)
        });
      }
    });

    const total = round2(items.reduce((s, i) => s + i.amount, 0));
    return { items, total };
  }

  function getWeeklyLoanInstallments(store, empId, weekStartISO) {
    const items = [];
    const targetMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(weekStartISO));

    (store.loans || []).forEach(ln => {
      if (ln.empId !== empId) return;
      const totalInst = Math.max(1, parseInt(ln.installments, 10) || 1);
      const principal = round2(ln.principal);
      if (principal <= 0) return;

      const startMon = PayrollStore.parseLocalDate(PayrollStore.getMondayOfWeek(ln.loanDate || weekStartISO));
      const weeksElapsed = Math.round((targetMon - startMon) / (7 * 24 * 60 * 60 * 1000));

      if (weeksElapsed >= 0 && weeksElapsed < totalInst) {
        const baseInst = round2(principal / totalInst);
        const amount = (weeksElapsed === totalInst - 1)
          ? round2(principal - baseInst * (totalInst - 1))
          : baseInst;
        items.push({
          id: ln.id,
          description: ln.description || 'Staff Loan',
          installmentNo: weeksElapsed + 1,
          totalInstallments: totalInst,
          label: `${ln.description || 'Loan'} (${weeksElapsed + 1}/${totalInst})`,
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
      const totalInst = Math.max(1, parseInt(ln.installments, 10) || 1);
      const principal = round2(ln.principal);
      if (principal <= 0) return;

      const [lY, lM] = (ln.loanDate || `${tY}-${String(tM).padStart(2, '0')}-01`).slice(0, 7).split('-').map(Number);
      const monthsElapsed = (tY - lY) * 12 + (tM - lM);

      if (monthsElapsed >= 0 && monthsElapsed < totalInst) {
        const baseInst = round2(principal / totalInst);
        const amount = (monthsElapsed === totalInst - 1)
          ? round2(principal - baseInst * (totalInst - 1))
          : baseInst;
        items.push({
          id: ln.id,
          description: ln.description || 'Staff Loan',
          installmentNo: monthsElapsed + 1,
          totalInstallments: totalInst,
          label: `${ln.description || 'Loan'} (${monthsElapsed + 1}/${totalInst})`,
          amount: Math.max(0, amount)
        });
      }
    });

    const total = round2(items.reduce((s, i) => s + i.amount, 0));
    return { items, total };
  }

  function getPeriodBreakageDeduction(store, empId, periodStartISO, periodEndISO, preRegisterNetPay) {
    // Only recover BCEA Section 34 compliant incidents (signedAck && fairHearing) logged within this pay period
    const eligibleEntries = (store.breakages || []).filter(b => {
      if (b.empId !== empId) return false;
      if (!b.signedAck || !b.fairHearing) return false;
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
    const ts = HoursEngine.calculateWeeklyTimesheet(weekStartISO, store);
    const weekStart = ts.weekStart;
    const weekEnd = ts.weekEnd;

    const lines = [];

    ts.rows.forEach(row => {
      const emp = row.employee;
      const isFixedWeekly = emp.payType === 'WEEKLY_FIXED';

      // Start-date & resignation period guards
      if (emp.startDate && emp.startDate > weekEnd && row.totalHours === 0) return;
      if (emp.endDate && emp.endDate < weekStart && row.totalHours === 0) return;

      const uniformPlan = getUniformInstallmentsForWeek(store, emp.id, weekStart);
      const loanPlan = getWeeklyLoanInstallments(store, emp.id, weekStart);

      // Skip hourly employees with zero hours and zero adjustments/installments
      if (!isFixedWeekly && row.totalHours === 0 && row.bonus === 0 && row.deduction === 0 && uniformPlan.total === 0 && loanPlan.total === 0) {
        return;
      }

      let normalPay = 0;
      let overtimePay = 0;
      let sundayPay = 0;
      let effectiveHourlyRate = round2(emp.rate);

      if (isFixedWeekly) {
        normalPay = round2(emp.rate);
        effectiveHourlyRate = round2(emp.rate / 45);
        overtimePay = round2(row.overtimeHours * effectiveHourlyRate * 1.5);
        sundayPay = round2(row.sundayHours * effectiveHourlyRate * 1.5);
      } else {
        normalPay = round2(row.normalHours * effectiveHourlyRate);
        overtimePay = round2(row.overtimeHours * effectiveHourlyRate * 1.5);
        sundayPay = round2(row.sundayHours * effectiveHourlyRate * 1.5);
      }

      const mealAllowance = round2(row.mealAllowanceAmount);
      const bonus = round2(row.bonus);
      const taxiAllowance = round2(row.taxiAmount);

      // Remuneration subject to UIF (basic, OT, Sunday, meal allowance, bonus)
      const grossWage = round2(normalPay + overtimePay + sundayPay + mealAllowance + bonus);
      const uif = calcWeeklyUif(grossWage, emp.uifExempt);

      // Net before register deductions (includes non-UIF night taxi reimbursement)
      const preRegisterNet = Math.max(0, round2(grossWage + taxiAllowance - uif.employee));
      const breakagePlan = getPeriodBreakageDeduction(store, emp.id, weekStart, weekEnd, preRegisterNet);

      const otherDeduction = round2(row.deduction);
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
        role: emp.role,
        pnlDeptGroup: pnlGroup,
        payType: emp.payType,
        rate: effectiveHourlyRate,
        baseRate: round2(emp.rate),
        normalHours: row.normalHours,
        overtimeHours: row.overtimeHours,
        sundayHours: row.sundayHours,
        totalHours: row.totalHours,
        normalPay,
        overtimePay,
        sundayPay,
        mealAllowance,
        bonus,
        grossWage,
        taxiTrips: row.taxiTrips,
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
        adjustmentNote: row.adjustmentNote,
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
      return acc;
    }, {
      normalHours: 0,
      overtimeHours: 0,
      sundayHours: 0,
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
      totalEmployerCost: 0,
      bohCost: 0,
      fohCost: 0
    });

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
    const targetMonth = (monthStr || PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
    const payday = PayrollStore.getLastFridayOfMonth(targetMonth);
    const [yyyy, mm] = targetMonth.split('-').map(Number);
    const monthStartISO = `${targetMonth}-01`;
    const monthEndISO = PayrollStore.formatLocalISO(new Date(yyyy, mm, 0, 12, 0, 0));

    const monthlyHoursMap = HoursEngine.calculateMonthlyHoursSummary(targetMonth, store);
    const lines = [];

    const salariedEmps = [...store.employees]
      .filter(e => e.payType === 'MONTHLY_SALARIED')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    salariedEmps.forEach(emp => {
      if (emp.startDate && emp.startDate.slice(0, 7) > targetMonth) return;
      if (emp.endDate && emp.endDate.slice(0, 7) < targetMonth) return;
      if (emp.status !== 'ACTIVE' && (!emp.endDate || emp.endDate.slice(0, 7) < targetMonth)) return;

      const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, payday.dateStr);
      const hrsInfo = monthlyHoursMap[emp.id] || { totalHours: 0, daysWorked: 0, taxiTrips: 0 };
      const adj = getMonthlyAdjustment(store, targetMonth, emp.id);

      const basicSalary = round2(emp.rate);
      const defaultMeal = round2(hrsInfo.daysWorked * (Number(emp.dailyMealAllowance) || 0));
      const mealAllowance = adj.mealAllowanceOverride !== null
        ? round2(adj.mealAllowanceOverride)
        : defaultMeal;
      const bonus = round2(adj.bonus);

      const grossSalary = round2(basicSalary + mealAllowance + bonus);
      const paye = PayrollStore.calcMonthlyPaye2027(grossSalary, idInfo.age);
      const uif = PayrollStore.calcUif(grossSalary, emp.uifExempt);

      const preRegisterNet = Math.max(0, round2(grossSalary - paye - uif.employee));
      const loanPlan = getMonthlyLoanInstallments(store, emp.id, targetMonth);
      const breakagePlan = getPeriodBreakageDeduction(store, emp.id, monthStartISO, monthEndISO, preRegisterNet);
      const otherDeduction = round2(adj.deduction);

      const totalDeductions = round2(paye + uif.employee + loanPlan.total + breakagePlan.deducted + otherDeduction);
      const netPay = Math.max(0, round2(grossSalary - totalDeductions));

      const totalEmployerCost = round2(grossSalary + uif.employer);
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
        role: emp.role,
        pnlDeptGroup: pnlGroup,
        daysWorked: hrsInfo.daysWorked,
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
      lines,
      totals
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Tab 4 Registers Rendering & Form Handlers
   * -------------------------------------------------------------------------- */
  function renderRegisters() {
    const store = PayrollStore.getActiveStore();

    // 1. Breakages
    const brkBody = document.getElementById('breakageTableBody');
    if (brkBody) {
      const sortedBrk = [...(store.breakages || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      if (sortedBrk.length === 0) {
        brkBody.innerHTML = '<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No breakages or till shortages logged.</td></tr>';
      } else {
        brkBody.innerHTML = sortedBrk.map(b => {
          const compliant = Boolean(b.signedAck && b.fairHearing);
          const badge = compliant
            ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">BCEA Ready</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold" title="Requires signed consent AND fair hearing before deduction">Pending Consent/Hearing</span>';
          return `
            <tr class="hover:bg-slate-50">
              <td class="px-2.5 py-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(b.date)}</td>
              <td class="px-2.5 py-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(b.employeeName)}</td>
              <td class="px-2.5 py-2 text-slate-700">${PayrollStore.escapeHtml(b.description)} <div class="mt-0.5">${badge}</div></td>
              <td class="px-2.5 py-2 text-right font-semibold text-rose-700">${PayrollStore.formatZar(b.amount)}</td>
              <td class="px-2.5 py-2 text-center">
                <button type="button" data-del-reg="breakages" data-del-id="${PayrollStore.escapeHtml(b.id)}" class="text-rose-600 hover:underline font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 2. Uniforms
    const uniBody = document.getElementById('uniformTableBody');
    if (uniBody) {
      const sortedUni = [...(store.uniforms || [])].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
      if (sortedUni.length === 0) {
        uniBody.innerHTML = '<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No uniform schedules recorded.</td></tr>';
      } else {
        uniBody.innerHTML = sortedUni.map(u => {
          const perWk = round2((Number(u.totalCost) || 0) / Math.max(1, parseInt(u.installments, 10) || 1));
          return `
            <tr class="hover:bg-slate-50">
              <td class="px-2.5 py-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(u.issueDate)}</td>
              <td class="px-2.5 py-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(u.employeeName)}</td>
              <td class="px-2.5 py-2 text-slate-700">${PayrollStore.escapeHtml(u.description)}</td>
              <td class="px-2.5 py-2 text-right font-semibold text-slate-800">${PayrollStore.formatZar(u.totalCost)}<div class="text-[10px] font-normal text-slate-500">${u.installments}x ${PayrollStore.formatZar(perWk)}/wk</div></td>
              <td class="px-2.5 py-2 text-center">
                <button type="button" data-del-reg="uniforms" data-del-id="${PayrollStore.escapeHtml(u.id)}" class="text-rose-600 hover:underline font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 3. Loans
    const loanBody = document.getElementById('loanTableBody');
    if (loanBody) {
      const sortedLoans = [...(store.loans || [])].sort((a, b) => (b.loanDate || '').localeCompare(a.loanDate || ''));
      if (sortedLoans.length === 0) {
        loanBody.innerHTML = '<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No staff loans or advances recorded.</td></tr>';
      } else {
        loanBody.innerHTML = sortedLoans.map(ln => {
          const perPeriod = round2((Number(ln.principal) || 0) / Math.max(1, parseInt(ln.installments, 10) || 1));
          return `
            <tr class="hover:bg-slate-50">
              <td class="px-2.5 py-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(ln.loanDate)}</td>
              <td class="px-2.5 py-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(ln.employeeName)}</td>
              <td class="px-2.5 py-2 text-slate-700">${PayrollStore.escapeHtml(ln.description)}</td>
              <td class="px-2.5 py-2 text-right font-semibold text-slate-800">${PayrollStore.formatZar(ln.principal)}<div class="text-[10px] font-normal text-slate-500">${ln.installments}x ${PayrollStore.formatZar(perPeriod)}</div></td>
              <td class="px-2.5 py-2 text-center">
                <button type="button" data-del-reg="loans" data-del-id="${PayrollStore.escapeHtml(ln.id)}" class="text-rose-600 hover:underline font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 4. Leave
    const leaveBody = document.getElementById('leaveTableBody');
    if (leaveBody) {
      const sortedLeave = [...(store.leaveRecords || [])].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
      if (sortedLeave.length === 0) {
        leaveBody.innerHTML = '<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No leave entries logged.</td></tr>';
      } else {
        leaveBody.innerHTML = sortedLeave.map(lv => `
          <tr class="hover:bg-slate-50">
            <td class="px-2.5 py-2 whitespace-nowrap font-mono text-slate-600">${PayrollStore.escapeHtml(lv.startDate)} &rarr; ${PayrollStore.escapeHtml(lv.endDate)}</td>
            <td class="px-2.5 py-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(lv.employeeName)}</td>
            <td class="px-2.5 py-2 text-slate-700">${PayrollStore.escapeHtml(lv.leaveType)}${lv.notes ? ` <span class="text-slate-400">(${PayrollStore.escapeHtml(lv.notes)})</span>` : ''}</td>
            <td class="px-2.5 py-2 text-right font-semibold text-slate-900">${Number(lv.days || 0).toFixed(1)} d</td>
            <td class="px-2.5 py-2 text-center">
              <button type="button" data-del-reg="leaveRecords" data-del-id="${PayrollStore.escapeHtml(lv.id)}" class="text-rose-600 hover:underline font-semibold">Del</button>
            </td>
          </tr>
        `).join('');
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
  function renderPayrollTables() {
    const state = PayrollStore.getState();
    const weeklyRun = calculateWeeklyPayroll(state.activeWeekStart);

    const lblWeek = document.getElementById('payrollWeekLabel');
    if (lblWeek) {
      lblWeek.textContent = `Period: Mon ${weeklyRun.weekStart} to Sun ${weeklyRun.weekEnd} (${weeklyRun.lockedDaysCount}/7 days locked)`;
    }

    document.getElementById('weeklyGrossTotal').textContent = PayrollStore.formatZar(weeklyRun.totals.grossWage);
    document.getElementById('weeklyUifTotal').textContent = PayrollStore.formatZar(round2(weeklyRun.totals.uifEmployee + weeklyRun.totals.uifEmployer));
    document.getElementById('weeklyDeductionsTotal').textContent = PayrollStore.formatZar(round2(weeklyRun.totals.uniformDeduction + weeklyRun.totals.loanDeduction + weeklyRun.totals.breakageDeduction + weeklyRun.totals.otherDeduction));
    document.getElementById('weeklyNetTotal').textContent = PayrollStore.formatZar(weeklyRun.totals.netPay);

    const wkBody = document.getElementById('weeklyPayrollTableBody');
    if (wkBody) {
      if (weeklyRun.lines.length === 0) {
        wkBody.innerHTML = '<tr><td colspan="12" class="px-4 py-8 text-center text-slate-400">No weekly wages calculated for this week. Lock daily shifts in Tab 1 first.</td></tr>';
      } else {
        wkBody.innerHTML = weeklyRun.lines.map(l => {
          const otSunHrs = round2(l.overtimeHours + l.sundayHours);
          const uniformHint = l.uniformItems.map(i => i.label).join(', ');
          const loanHint = l.loanItems.map(i => i.label).join(', ');
          return `
            <tr class="hover:bg-slate-50">
              <td class="px-3 py-2 whitespace-nowrap font-semibold text-slate-900">${PayrollStore.escapeHtml(l.fullName)}</td>
              <td class="px-2 py-2 text-slate-600">${PayrollStore.escapeHtml(l.dept)}</td>
              <td class="px-2 py-2 text-right font-mono">${l.normalHours.toFixed(2)}</td>
              <td class="px-2 py-2 text-right font-mono text-indigo-700">${otSunHrs.toFixed(2)}</td>
              <td class="px-2 py-2 text-right font-semibold text-slate-900">${PayrollStore.formatZar(l.grossWage)}</td>
              <td class="px-2 py-2 text-right text-slate-700">${PayrollStore.formatZar(l.taxiAllowance)}</td>
              <td class="px-2 py-2 text-right text-slate-600">${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="px-2 py-2 text-right text-rose-700" title="${PayrollStore.escapeHtml(uniformHint)}">${PayrollStore.formatZar(l.uniformDeduction)}</td>
              <td class="px-2 py-2 text-right text-rose-700" title="${PayrollStore.escapeHtml(loanHint)}">${PayrollStore.formatZar(l.loanDeduction)}</td>
              <td class="px-2 py-2 text-right text-rose-700" title="${l.breakageCapped ? 'Capped at 25% BCEA Sec. 34 limit' : ''}">${PayrollStore.formatZar(l.breakageDeduction)}${l.breakageCapped ? '*' : ''}</td>
              <td class="px-3 py-2 text-right font-bold text-emerald-700">${PayrollStore.formatZar(l.netPay)}</td>
              <td class="px-2 py-2 text-center">
                <button type="button" data-print-weekly-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded">Slip</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Monthly Salaried Run
    const monthStr = document.getElementById('payrollMonthInput')?.value || state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7);
    const monthlyRun = calculateMonthlyPayroll(monthStr);

    const lblPayday = document.getElementById('monthlyPaydayLabel');
    if (lblPayday) {
      lblPayday.textContent = `Payday: ${monthlyRun.payday.label} (${monthlyRun.payday.dateStr}) • SARS 2026/27 PAYE + SA ID Rebates`;
    }

    document.getElementById('monthlyGrossTotal').textContent = PayrollStore.formatZar(monthlyRun.totals.grossSalary);
    document.getElementById('monthlyPayeTotal').textContent = PayrollStore.formatZar(monthlyRun.totals.paye);
    document.getElementById('monthlyUifTotal').textContent = PayrollStore.formatZar(monthlyRun.totals.uifEmployee);
    document.getElementById('monthlyNetTotal').textContent = PayrollStore.formatZar(monthlyRun.totals.netPay);

    const moBody = document.getElementById('monthlyPayrollTableBody');
    if (moBody) {
      if (monthlyRun.lines.length === 0) {
        moBody.innerHTML = '<tr><td colspan="11" class="px-4 py-8 text-center text-slate-400">No monthly salaried employees found. Add salaried managers/staff in Tab 3 (Staff Vault).</td></tr>';
      } else {
        moBody.innerHTML = monthlyRun.lines.map(l => {
          const totalOtherDed = round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction);
          return `
            <tr class="hover:bg-slate-50">
              <td class="px-3 py-2 whitespace-nowrap font-semibold text-slate-900">${PayrollStore.escapeHtml(l.fullName)}</td>
              <td class="px-2 py-2 text-center font-mono text-slate-600">${l.age != null ? l.age + 'y' : '-'}</td>
              <td class="px-2 py-2 text-slate-600">${PayrollStore.escapeHtml(l.dept)}</td>
              <td class="px-2 py-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(l.basicSalary)}</td>
              <td class="px-2 py-2 text-right">
                <button type="button" data-mo-adj-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-100 text-xs font-mono" title="Click to override monthly meal allowance, bonus, or deduction">${PayrollStore.formatZar(l.mealAllowance)}</button>
              </td>
              <td class="px-2 py-2 text-right font-semibold text-slate-900">${PayrollStore.formatZar(l.grossSalary)}</td>
              <td class="px-2 py-2 text-right font-semibold text-amber-700">${PayrollStore.formatZar(l.paye)}</td>
              <td class="px-2 py-2 text-right text-slate-600">${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="px-2 py-2 text-right text-rose-700">${PayrollStore.formatZar(totalOtherDed)}</td>
              <td class="px-3 py-2 text-right font-bold text-emerald-700">${PayrollStore.formatZar(l.netPay)}</td>
              <td class="px-2 py-2 text-center">
                <button type="button" data-print-monthly-emp="${PayrollStore.escapeHtml(l.empId)}" class="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded">Slip</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Bind monthly meal/bonus/deduction override button
    moBody?.querySelectorAll('[data-mo-adj-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-mo-adj-emp');
        const store = PayrollStore.getActiveStore();
        const emp = store.employees.find(e => e.id === empId);
        if (!emp) return;
        const curr = getMonthlyAdjustment(store, monthStr, empId);
        const mealPrompt = prompt(
          `Monthly Meal Allowance (R) for ${emp.fullName} (${monthStr}):\n(Leave blank to auto-calculate from locked shift days, or enter 0 for R 0.00)`,
          curr.mealAllowanceOverride !== null ? String(curr.mealAllowanceOverride) : ''
        );
        if (mealPrompt === null) return;
        const bonusPrompt = prompt(`Monthly Bonus / Commission (R) for ${emp.fullName}:`, String(curr.bonus));
        if (bonusPrompt === null) return;
        const dedPrompt = prompt(`Other Monthly Deduction (R) for ${emp.fullName}:`, String(curr.deduction));
        if (dedPrompt === null) return;

        const trimmedMeal = mealPrompt.trim();
        setMonthlyAdjustment(store, monthStr, empId, {
          mealAllowanceOverride: trimmedMeal === '' ? null : Math.max(0, parseFloat(trimmedMeal) || 0),
          bonus: Math.max(0, parseFloat(bonusPrompt) || 0),
          deduction: Math.max(0, parseFloat(dedPrompt) || 0)
        });
        PayrollStore.saveState();
        PayrollStore.showToast(`Updated monthly adjustments for ${emp.fullName}.`, 'success');
      });
    });

    // Bind individual payslip print buttons (delegated to ExportsPayslips)
    wkBody?.querySelectorAll('[data-print-weekly-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-print-weekly-emp');
        if (global.ExportsPayslips) {
          global.ExportsPayslips.printWeeklyPayslips(state.activeWeekStart, empId);
        }
      });
    });

    moBody?.querySelectorAll('[data-print-monthly-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-print-monthly-emp');
        if (global.ExportsPayslips) {
          global.ExportsPayslips.printMonthlyPayslips(monthStr, empId);
        }
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 7. Form Submit Bindings for All Four Registers
   * -------------------------------------------------------------------------- */
  function initRegistersAndPayrollBindings() {
    const today = PayrollStore.todayISO();
    ['breakageDate', 'uniformDate', 'loanDate', 'leaveStart', 'leaveEnd'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = today;
    });

    // Breakage Form
    document.getElementById('breakageForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('breakageEmpSelect').value;
      const emp = store.employees.find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const signedAck = document.getElementById('breakageAck').checked;
      const fairHearing = document.getElementById('breakageHearing').checked;

      store.breakages.push({
        id: PayrollStore.generateId('brk'),
        empId: emp.id,
        employeeName: emp.fullName,
        date: document.getElementById('breakageDate').value,
        type: document.getElementById('breakageType').value,
        description: document.getElementById('breakageDesc').value.trim(),
        amount: round2(parseFloat(document.getElementById('breakageAmount').value) || 0),
        signedAck,
        fairHearing
      });

      e.target.reset();
      document.getElementById('breakageDate').value = today;
      PayrollStore.saveState();
      if (!signedAck || !fairHearing) {
        PayrollStore.showToast('Logged to register. Note: Deduction will NOT run until both consent & hearing are checked.', 'warning');
      } else {
        PayrollStore.showToast(`Logged BCEA-compliant breakage/shortage for ${emp.fullName}.`, 'success');
      }
    });

    // Uniform Form
    document.getElementById('uniformForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('uniformEmpSelect').value;
      const emp = store.employees.find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const totalCost = round2(parseFloat(document.getElementById('uniformCost').value) || 0);
      const installments = Math.max(1, parseInt(document.getElementById('uniformInstallments').value, 10) || 1);

      store.uniforms.push({
        id: PayrollStore.generateId('uni'),
        empId: emp.id,
        employeeName: emp.fullName,
        issueDate: document.getElementById('uniformDate').value,
        description: document.getElementById('uniformDesc').value.trim(),
        totalCost,
        installments,
        installmentAmount: round2(totalCost / installments),
        signedAgreement: document.getElementById('uniformSigned').checked
      });

      e.target.reset();
      document.getElementById('uniformDate').value = today;
      document.getElementById('uniformInstallments').value = '3';
      document.getElementById('uniformSigned').checked = true;
      PayrollStore.saveState();
      PayrollStore.showToast(`Scheduled uniform deduction for ${emp.fullName}.`, 'success');
    });

    // Loan Form
    document.getElementById('loanForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('loanEmpSelect').value;
      const emp = store.employees.find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }
      const principal = round2(parseFloat(document.getElementById('loanPrincipal').value) || 0);
      const installments = Math.max(1, parseInt(document.getElementById('loanInstallments').value, 10) || 1);

      store.loans.push({
        id: PayrollStore.generateId('lon'),
        empId: emp.id,
        employeeName: emp.fullName,
        loanDate: document.getElementById('loanDate').value,
        description: document.getElementById('loanDesc').value.trim(),
        principal,
        installments,
        installmentAmount: round2(principal / installments),
        signedAgreement: document.getElementById('loanSigned').checked
      });

      e.target.reset();
      document.getElementById('loanDate').value = today;
      document.getElementById('loanInstallments').value = '4';
      document.getElementById('loanSigned').checked = true;
      PayrollStore.saveState();
      PayrollStore.showToast(`Recorded staff loan for ${emp.fullName}.`, 'success');
    });

    // Leave Form
    document.getElementById('leaveForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('leaveEmpSelect').value;
      const emp = store.employees.find(item => item.id === empId);
      if (!emp) {
        PayrollStore.showToast('Select an employee first.', 'warning');
        return;
      }

      store.leaveRecords.push({
        id: PayrollStore.generateId('lve'),
        empId: emp.id,
        employeeName: emp.fullName,
        leaveType: document.getElementById('leaveType').value,
        days: parseFloat(document.getElementById('leaveDays').value) || 1,
        startDate: document.getElementById('leaveStart').value,
        endDate: document.getElementById('leaveEnd').value,
        notes: document.getElementById('leaveNotes').value.trim()
      });

      e.target.reset();
      document.getElementById('leaveDays').value = '1';
      document.getElementById('leaveStart').value = today;
      document.getElementById('leaveEnd').value = today;
      PayrollStore.saveState();
      PayrollStore.showToast(`Logged leave entry for ${emp.fullName}.`, 'success');
    });

    // Payroll Month Picker
    const monthInput = document.getElementById('payrollMonthInput');
    if (monthInput) {
      monthInput.value = PayrollStore.getState().activePayrollMonth || today.slice(0, 7);
      monthInput.addEventListener('change', () => {
        if (!monthInput.value) return;
        PayrollStore.getState().activePayrollMonth = monthInput.value.slice(0, 7);
        PayrollStore.saveState();
      });
    }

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
