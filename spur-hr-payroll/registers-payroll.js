/* ============================================================================
 * registers-payroll.js
 * BCEA Breakage (25% Cap), Uniform Installments, Staff Loans, Paid Leave,
 * Weekly Wages Engine (Mon–Sun) & Monthly Salaries Engine (Last Friday PAYE)
 * ============================================================================ */

(function (global) {
  'use strict';

  function round2(num) {
    return Math.round((Number(num) || 0) * 100) / 100;
  }

  function getEffectiveHourlyRate(emp) {
    const rate = Number(emp && emp.rate) || 0;
    if (!emp) return 0;
    if (emp.payType === 'WEEKLY_FIXED') {
      return round2(rate / 45);
    }
    if (emp.payType === 'MONTHLY_SALARIED' || emp.payType === 'MONTHLY_SALARY') {
      return round2(rate / 195); // 45h/wk * 4.3333 wks
    }
    return rate;
  }

  /* --------------------------------------------------------------------------
   * 1. Period-Aware Uniform & Loan Installment Calculators (Weekly & Monthly)
   * -------------------------------------------------------------------------- */
  function countMonthDiff(startIso, targetMonthStr) {
    if (!startIso || !targetMonthStr) return 0;
    const [sy, sm] = startIso.slice(0, 7).split('-').map(Number);
    const [ty, tm] = targetMonthStr.slice(0, 7).split('-').map(Number);
    if ([sy, sm, ty, tm].some(isNaN)) return 0;
    return (ty - sy) * 12 + (tm - sm);
  }

  function computeScheduledItemForPeriod(item, emp, periodContext) {
    const total = round2(item.totalCost != null ? item.totalCost : item.totalAmount);
    const installment = round2(item.weeklyInstallment != null ? item.weeklyInstallment : item.installmentAmt);
    const manualPaidOffset = round2(item.manualPaidOffset || 0);

    if (item.settled || total <= 0 || installment <= 0) {
      return {
        dueThisPeriod: 0,
        paidBefore: total,
        remainingAfter: 0,
        installmentsCompleted: installment > 0 ? Math.ceil(total / installment) : 0,
        totalInstallments: installment > 0 ? Math.ceil(total / installment) : 0,
        status: 'SETTLED'
      };
    }

    const isMonthlyEmp = emp && (emp.payType === 'MONTHLY_SALARIED' || emp.payType === 'MONTHLY_SALARY');
    let periodsElapsed = 0;

    if (isMonthlyEmp) {
      const targetMonth = (periodContext.monthStr || PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
      const startDate = item.issueDate || item.loanDate || `${targetMonth}-01`;
      periodsElapsed = countMonthDiff(startDate, targetMonth);
    } else {
      const targetWeekMon = PayrollStore.getMondayOfWeek(periodContext.weekStart || PayrollStore.getState().activeWeekStart);
      const startWeekMon = PayrollStore.getMondayOfWeek(item.issueDate || item.loanDate || targetWeekMon);
      const diffMs = PayrollStore.parseLocalDate(targetWeekMon) - PayrollStore.parseLocalDate(startWeekMon);
      periodsElapsed = Math.round(diffMs / (7 * 24 * 60 * 60 * 1000));
    }

    const totalInstallments = Math.max(1, Math.ceil(total / installment));

    if (periodsElapsed < 0) {
      return {
        dueThisPeriod: 0,
        paidBefore: manualPaidOffset,
        remainingAfter: round2(Math.max(0, total - manualPaidOffset)),
        installmentsCompleted: 0,
        totalInstallments,
        status: 'UPCOMING'
      };
    }

    const paidBefore = round2(Math.min(total, manualPaidOffset + periodsElapsed * installment));
    const remainingBefore = round2(Math.max(0, total - paidBefore));
    const dueThisPeriod = round2(Math.min(installment, remainingBefore));
    const remainingAfter = round2(Math.max(0, remainingBefore - dueThisPeriod));
    const installmentsCompleted = Math.min(totalInstallments, Math.floor((paidBefore + dueThisPeriod + 0.001) / installment));

    return {
      dueThisPeriod,
      paidBefore,
      remainingAfter,
      installmentsCompleted,
      totalInstallments,
      status: remainingAfter <= 0 ? 'SETTLED' : 'ACTIVE'
    };
  }

  function getEmployeeUniformDeduction(store, emp, periodContext) {
    const list = (store.uniforms || []).filter(u => u.employeeId === emp.id || u.empId === emp.id);
    let totalDue = 0;
    list.forEach(u => {
      const sched = computeScheduledItemForPeriod(u, emp, periodContext);
      totalDue = round2(totalDue + sched.dueThisPeriod);
    });
    return totalDue;
  }

  function getEmployeeLoanDeduction(store, emp, periodContext) {
    const list = (store.loans || []).filter(l => l.employeeId === emp.id || l.empId === emp.id);
    let totalDue = 0;
    list.forEach(l => {
      const sched = computeScheduledItemForPeriod(l, emp, periodContext);
      totalDue = round2(totalDue + sched.dueThisPeriod);
    });
    return totalDue;
  }

  /* --------------------------------------------------------------------------
   * 2. Monthly Adjustment Helpers (Incentive / Custom Deduction)
   * -------------------------------------------------------------------------- */
  function getMonthlyAdjustment(store, monthStr, empId) {
    const adjs = (store && store.monthlyAdjustments) || {};
    const key = `${monthStr}__${empId}`;
    const raw = adjs[key] || (adjs[monthStr] && adjs[monthStr][empId]) || {};
    return {
      incentive: Number(raw.incentive) || 0,
      customDeduction: Number(raw.customDeduction) || 0,
      notes: String(raw.notes || '').trim()
    };
  }

  function saveMonthlyAdjustment(store, monthStr, empId, patch) {
    if (!store.monthlyAdjustments) store.monthlyAdjustments = {};
    const key = `${monthStr}__${empId}`;
    const curr = getMonthlyAdjustment(store, monthStr, empId);
    store.monthlyAdjustments[key] = {
      incentive: patch.incentive !== undefined ? (Number(patch.incentive) || 0) : curr.incentive,
      customDeduction: patch.customDeduction !== undefined ? (Number(patch.customDeduction) || 0) : curr.customDeduction,
      notes: patch.notes !== undefined ? String(patch.notes || '').trim() : curr.notes
    };
  }

  /* --------------------------------------------------------------------------
   * 3. Weekly Payroll Engine (Mon–Sun)
   * -------------------------------------------------------------------------- */
  function calculateWeeklyPayroll(weekStartISO, options) {
    const opts = options || {};
    const store = opts.store || PayrollStore.getActiveStore();
    const weekStart = PayrollStore.getMondayOfWeek(weekStartISO || PayrollStore.getState().activeWeekStart);
    const weekEnd = PayrollStore.getSundayOfWeek(weekStart);
    const tsData = HoursRules.calculateWeeklyTimesheet(weekStart, { store });

    const lines = [];
    const summary = {
      bohNet: 0,
      fohNet: 0,
      wkMgrNet: 0,
      totalGross: 0,
      uifEmployee: 0,
      uifEmployer: 0,
      totalTaxi: 0,
      otherDeductions: 0,
      totalNetEft: 0,
      cashDraw10Pct: 0,
      remainingEftAfterCash: 0
    };

    tsData.rows.forEach(tsRow => {
      const emp = (store.employees || []).find(e => e.id === tsRow.employeeId);
      if (!emp) return;

      // Monthly salaried staff are paid in the Monthly Salaries run (Last Friday)
      if (emp.payType === 'MONTHLY_SALARIED' || emp.payType === 'MONTHLY_SALARY') {
        return;
      }

      const rate = Number(emp.rate) || 0;
      const effHourly = getEffectiveHourlyRate(emp);

      // Paid leave records assigned to this week
      const weekLeaves = (store.leaveRecords || []).filter(
        lv => (lv.employeeId === emp.id || lv.empId === emp.id) && lv.weekStart === weekStart
      );
      const leaveHours = round2(weekLeaves.reduce((s, lv) => s + (Number(lv.hours) || 0), 0));
      const leavePay = round2(leaveHours * effHourly);

      let normalPay = 0;
      let sundayPay = 0;
      let overtimePay = 0;
      let phPay = 0;

      if (emp.payType === 'WEEKLY_FIXED') {
        const hasWorkedOrLeave = (tsRow.actualHours + leaveHours) > 0;
        normalPay = hasWorkedOrLeave ? round2(rate) : 0;
        sundayPay = round2(tsRow.sundayHours * effHourly * 1.5);
        overtimePay = round2(tsRow.overtimeHours * effHourly * 1.5);
        phPay = round2(tsRow.publicHolidayHours * effHourly * 2.0);
      } else {
        normalPay = round2(tsRow.normalHours * rate);
        sundayPay = round2(tsRow.sundayHours * rate * 1.5);
        overtimePay = round2(tsRow.overtimeHours * rate * 1.5);
        phPay = round2(tsRow.publicHolidayHours * rate * 2.0);
      }

      const bonus = round2(tsRow.bonus || 0);
      const mealAllowance = round2(tsRow.mealAllowance || 0);
      const taxiAllowance = round2(tsRow.taxiAllowance || 0);

      // Remuneration subject to UIF (Night shift taxi reimbursement is non-taxable travel reimbursement)
      const grossRemuneration = round2(normalPay + sundayPay + overtimePay + phPay + leavePay + bonus + mealAllowance);
      const totalEarningsWithTaxi = round2(grossRemuneration + taxiAllowance);

      const hasAnyActivity = totalEarningsWithTaxi > 0 || tsRow.nsoCount > 0;
      if (emp.status === 'RESIGNED' && !hasAnyActivity) return;

      const uif = PayrollStore.calcUif(grossRemuneration, emp.uifExempt);

      // Breakage & Cash Shortages for this pay week (requires signed consent + BCEA 25% cap)
      const rawBreakage = round2(
        (store.breakages || [])
          .filter(b => (b.employeeId === emp.id || b.empId === emp.id) && b.weekStart === weekStart && b.consentSigned)
          .reduce((s, b) => s + (Number(b.amount) || 0), 0)
      );
      const disposableBeforeBreakage = Math.max(0, round2(totalEarningsWithTaxi - uif.employee));
      const bceaBreakageCap = round2(disposableBeforeBreakage * 0.25);
      const breakageDed = round2(Math.min(rawBreakage, bceaBreakageCap));
      const breakageDeferred = round2(Math.max(0, rawBreakage - breakageDed));

      const uniformDed = getEmployeeUniformDeduction(store, emp, { weekStart });
      const loanDed = getEmployeeLoanDeduction(store, emp, { weekStart });
      const customDed = round2(tsRow.customDeduction || 0);

      const brkUniTotal = round2(breakageDed + uniformDed + customDed);
      const totalDeductions = round2(uif.employee + brkUniTotal + loanDed);

      const rawNet = round2(totalEarningsWithTaxi - totalDeductions);
      const netPay = Math.max(0, rawNet);
      const unrecoveredShortfall = rawNet < 0 ? round2(Math.abs(rawNet)) : 0;

      const pnlGroup = PayrollStore.getPnlDeptGroup(emp);
      const isManager = String(emp.dept || '').startsWith('MANAGER');

      if (isManager) {
        summary.wkMgrNet = round2(summary.wkMgrNet + netPay);
      } else if (pnlGroup === 'BOH') {
        summary.bohNet = round2(summary.bohNet + netPay);
      } else {
        summary.fohNet = round2(summary.fohNet + netPay);
      }

      summary.totalGross = round2(summary.totalGross + grossRemuneration);
      summary.uifEmployee = round2(summary.uifEmployee + uif.employee);
      summary.uifEmployer = round2(summary.uifEmployer + uif.employer);
      summary.totalTaxi = round2(summary.totalTaxi + taxiAllowance);
      summary.otherDeductions = round2(summary.otherDeductions + brkUniTotal + loanDed);
      summary.totalNetEft = round2(summary.totalNetEft + netPay);

      lines.push({
        periodType: 'WEEKLY',
        weekStart,
        weekEnd,
        employeeId: emp.id,
        empId: emp.id,
        pilotNumber: emp.pilotNumber || '',
        fullName: emp.fullName,
        employeeName: emp.fullName,
        idNumber: emp.idNumber || '',
        jobTitle: emp.jobTitle || emp.role || '',
        dept: emp.dept || 'UNASSIGNED',
        pnlDeptGroup: pnlGroup,
        payType: emp.payType,
        rate,
        effectiveHourlyRate: effHourly,
        normalHours: tsRow.normalHours,
        sundayHours: tsRow.sundayHours,
        overtimeHours: tsRow.overtimeHours,
        publicHolidayHours: tsRow.publicHolidayHours,
        actualHours: tsRow.actualHours,
        leaveHours,
        taxiTrips: tsRow.taxiTrips,
        normalPay,
        sundayPay,
        overtimePay,
        phPay,
        leavePay,
        taxiAllowance,
        bonus,
        mealAllowance,
        grossRemuneration,
        totalEarningsWithTaxi,
        uifEmployee: uif.employee,
        uifEmployer: uif.employer,
        uifCappedRemuneration: uif.cappedRemuneration,
        breakageDed,
        breakageDeferred,
        uniformDed,
        customDed,
        brkUniTotal,
        loanDed,
        totalDeductions,
        netPay,
        unrecoveredShortfall,
        bankName: emp.bankName || '',
        bankAccount: emp.bankAccount || '',
        branchCode: emp.branchCode || ''
      });
    });

    summary.cashDraw10Pct = round2(summary.totalNetEft * 0.10);
    summary.remainingEftAfterCash = round2(summary.totalNetEft - summary.cashDraw10Pct);

    return {
      weekStart,
      weekEnd,
      lines,
      summary
    };
  }

  /* --------------------------------------------------------------------------
   * 4. Monthly Salaries Engine (Last Friday — SARS 2026/27 PAYE + SA ID Age)
   * -------------------------------------------------------------------------- */
  function calculateMonthlyPayroll(monthStr, options) {
    const opts = options || {};
    const store = opts.store || PayrollStore.getActiveStore();
    const state = PayrollStore.getState();
    const targetMonth = (monthStr || state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
    const payDateInfo = PayrollStore.getLastFridayOfMonth(targetMonth);
    const includeSdl = opts.includeSdl !== undefined ? Boolean(opts.includeSdl) : Boolean(state.includeSdl);

    const salariedEmployees = (store.employees || []).filter(
      e => e.payType === 'MONTHLY_SALARIED' || e.payType === 'MONTHLY_SALARY'
    );

    const lines = [];
    const summary = {
      basicTotal: 0,
      mealTotal: 0,
      incentiveTotal: 0,
      grossTotal: 0,
      payeTotal: 0,
      uifEmployeeTotal: 0,
      uifEmployerTotal: 0,
      sdlEmployerTotal: 0,
      deductionsTotal: 0,
      netEftTotal: 0
    };

    salariedEmployees.forEach(emp => {
      if (emp.status === 'RESIGNED' && emp.endDate && emp.endDate.slice(0, 7) < targetMonth) {
        return;
      }

      // Sum locked POS hours logged for this salaried manager within the calendar month
      let posHoursLogged = 0;
      Object.keys(store.dailyLogs || {}).forEach(dateStr => {
        if (!dateStr.startsWith(targetMonth)) return;
        const log = store.dailyLogs[dateStr];
        if (!log || !log.locked || !Array.isArray(log.entries)) return;
        log.entries.forEach(entry => {
          if ((entry.employeeId === emp.id || entry.empId === emp.id) && !entry.nsoFlag) {
            posHoursLogged += Number(entry.hours || entry.decimalHours) || 0;
          }
        });
      });
      posHoursLogged = round2(posHoursLogged);

      const basicSalary = round2(emp.rate || 0);
      const mealAllowance = round2(emp.monthlyMealAllowance || 0);
      const adj = getMonthlyAdjustment(store, targetMonth, emp.id);
      const incentive = round2(adj.incentive);
      const customDed = round2(adj.customDeduction);

      const grossSalary = round2(basicSalary + mealAllowance + incentive);

      // Extract age on Last Friday pay date for SARS 2026/27 Primary/65+/75+ rebates
      const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, payDateInfo.dateStr);
      const paye = PayrollStore.calcMonthlyPaye2027(grossSalary, idInfo.age);
      const uif = PayrollStore.calcUif(grossSalary, emp.uifExempt);
      const sdlEmployer = includeSdl ? round2(grossSalary * 0.01) : 0;

      const uniformDed = getEmployeeUniformDeduction(store, emp, { monthStr: targetMonth });
      const loanDed = getEmployeeLoanDeduction(store, emp, { monthStr: targetMonth });
      const uniLoanTotal = round2(uniformDed + loanDed + customDed);

      const totalDeductions = round2(paye + uif.employee + uniLoanTotal);
      const rawNet = round2(grossSalary - totalDeductions);
      const netPay = Math.max(0, rawNet);
      const unrecoveredShortfall = rawNet < 0 ? round2(Math.abs(rawNet)) : 0;

      summary.basicTotal = round2(summary.basicTotal + basicSalary);
      summary.mealTotal = round2(summary.mealTotal + mealAllowance);
      summary.incentiveTotal = round2(summary.incentiveTotal + incentive);
      summary.grossTotal = round2(summary.grossTotal + grossSalary);
      summary.payeTotal = round2(summary.payeTotal + paye);
      summary.uifEmployeeTotal = round2(summary.uifEmployeeTotal + uif.employee);
      summary.uifEmployerTotal = round2(summary.uifEmployerTotal + uif.employer);
      summary.sdlEmployerTotal = round2(summary.sdlEmployerTotal + sdlEmployer);
      summary.deductionsTotal = round2(summary.deductionsTotal + totalDeductions);
      summary.netEftTotal = round2(summary.netEftTotal + netPay);

      lines.push({
        periodType: 'MONTHLY',
        monthStr: targetMonth,
        payDate: payDateInfo.dateStr,
        payDateLabel: payDateInfo.label,
        employeeId: emp.id,
        empId: emp.id,
        pilotNumber: emp.pilotNumber || '',
        fullName: emp.fullName,
        employeeName: emp.fullName,
        idNumber: emp.idNumber || '',
        ageAtPayDate: idInfo.age,
        jobTitle: emp.jobTitle || emp.role || '',
        dept: emp.dept || 'MANAGER_SPLIT',
        pnlDeptGroup: PayrollStore.getPnlDeptGroup(emp),
        posHoursLogged,
        basicSalary,
        mealAllowance,
        incentive,
        grossSalary,
        paye,
        uifEmployee: uif.employee,
        uifEmployer: uif.employer,
        uifCappedRemuneration: uif.cappedRemuneration,
        sdlEmployer,
        uniformDed,
        loanDed,
        customDed,
        uniLoanTotal,
        totalDeductions,
        netPay,
        unrecoveredShortfall,
        bankName: emp.bankName || '',
        bankAccount: emp.bankAccount || '',
        branchCode: emp.branchCode || ''
      });
    });

    lines.sort((a, b) => a.fullName.localeCompare(b.fullName));

    return {
      monthStr: targetMonth,
      payDate: payDateInfo.dateStr,
      payDateLabel: payDateInfo.label,
      includeSdl,
      lines,
      summary
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Tab 4 Rendering: Breakage, Uniforms, Loans & Paid Leave Registers
   * -------------------------------------------------------------------------- */
  function populateRegisterEmployeeDropdowns() {
    const store = PayrollStore.getActiveStore();
    const activeStaff = (store.employees || [])
      .filter(e => e.status === 'ACTIVE')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const optionsHtml = activeStaff.length > 0
      ? `<option value="">-- Select Employee --</option>` + activeStaff.map(e =>
          `<option value="${PayrollStore.escapeHtml(e.id)}">${PayrollStore.escapeHtml(e.fullName)} (${PayrollStore.escapeHtml(e.dept)})</option>`
        ).join('')
      : '<option value="">-- Add Staff in Tab 3 First --</option>';

    ['brkEmpSelect', 'uniEmpSelect', 'loanEmpSelect', 'lvEmpSelect'].forEach(selId => {
      const sel = document.getElementById(selId);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = optionsHtml;
      if (prev && activeStaff.some(e => e.id === prev)) sel.value = prev;
    });
  }

  function renderRegisters() {
    populateRegisterEmployeeDropdowns();
    const store = PayrollStore.getActiveStore();
    const state = PayrollStore.getState();
    const activeWeek = state.activeWeekStart;
    const activeMonth = state.activePayrollMonth;
    const empLookup = new Map((store.employees || []).map(e => [e.id, e]));

    // 1. Breakages & Shortages
    const brkTbody = document.getElementById('breakageTableBody');
    if (brkTbody) {
      const list = (store.breakages || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      if (list.length === 0) {
        brkTbody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No breakage or till shortage records logged.</td></tr>';
      } else {
        brkTbody.innerHTML = list.map(b => {
          const emp = empLookup.get(b.employeeId || b.empId);
          const isCurrentWk = b.weekStart === activeWeek;
          return `
            <tr class="hover:bg-[#EDF3F8] ${isCurrentWk ? 'bg-[#FDF8F8]' : ''}">
              <td class="p-2 font-mono text-slate-700">${PayrollStore.escapeHtml(b.date)}</td>
              <td class="p-2 font-mono text-[11px] text-slate-600">${PayrollStore.escapeHtml(b.weekStart)}${isCurrentWk ? ' <span class="px-1 rounded bg-[#FBEAEA] text-[#7F2D2D] font-bold">Active Wk</span>' : ''}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(emp ? emp.fullName : (b.employeeName || 'Unknown'))}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(b.description || b.item || '')}</td>
              <td class="p-2 text-right font-mono font-bold text-[#7F2D2D]">${PayrollStore.formatZar(b.amount)}</td>
              <td class="p-2 text-center">${b.consentSigned ? '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Signed</span>' : '<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">Unsigned</span>'}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-brk="${PayrollStore.escapeHtml(b.id)}" class="px-2 py-0.5 rounded bg-[#FBEAEA] hover:bg-[#F5D6D6] text-[#7F2D2D] font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');

        brkTbody.querySelectorAll('[data-del-brk]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-brk');
            store.breakages = (store.breakages || []).filter(x => x.id !== id);
            PayrollStore.saveState();
            PayrollStore.showToast('Deleted breakage record.', 'info');
          });
        });
      }
    }

    // 2. Uniform Issues & Installments
    const uniTbody = document.getElementById('uniformTableBody');
    if (uniTbody) {
      const list = (store.uniforms || []).slice().sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
      if (list.length === 0) {
        uniTbody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-400">No uniform issues recorded.</td></tr>';
      } else {
        uniTbody.innerHTML = list.map(u => {
          const emp = empLookup.get(u.employeeId || u.empId);
          const sched = computeScheduledItemForPeriod(u, emp, { weekStart: activeWeek, monthStr: activeMonth });
          const cadLabel = (emp && emp.payType === 'MONTHLY_SALARIED') ? '/mo' : '/wk';
          const statusBadge = sched.status === 'SETTLED'
            ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Settled</span>'
            : (sched.status === 'UPCOMING'
              ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-[#ECEBF7] text-[#3A356B] text-[10px] font-semibold">Starts Later</span>'
              : '');

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 font-mono text-slate-700">${PayrollStore.escapeHtml(u.issueDate)}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(emp ? emp.fullName : (u.employeeName || 'Unknown'))}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(u.items)}</td>
              <td class="p-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(u.totalCost)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${PayrollStore.formatZar(u.weeklyInstallment)}<span class="text-[10px] text-slate-500">${cadLabel}</span></td>
              <td class="p-2 text-right font-mono font-bold text-slate-900">${PayrollStore.formatZar(sched.remainingAfter)}${statusBadge}</td>
              <td class="p-2 text-right whitespace-nowrap space-x-1">
                ${sched.status !== 'SETTLED' ? `<button type="button" data-settle-uni="${PayrollStore.escapeHtml(u.id)}" class="px-2 py-0.5 rounded bg-[#E5F3EC] hover:bg-[#D4EADF] text-[#1E523A] font-semibold">Settle</button>` : ''}
                <button type="button" data-del-uni="${PayrollStore.escapeHtml(u.id)}" class="px-2 py-0.5 rounded bg-[#FBEAEA] hover:bg-[#F5D6D6] text-[#7F2D2D] font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');

        uniTbody.querySelectorAll('[data-settle-uni]').forEach(btn => {
          btn.addEventListener('click', () => {
            const item = (store.uniforms || []).find(x => x.id === btn.getAttribute('data-settle-uni'));
            if (item) {
              item.settled = true;
              PayrollStore.saveState();
              PayrollStore.showToast('Marked uniform balance as settled.', 'success');
            }
          });
        });

        uniTbody.querySelectorAll('[data-del-uni]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-uni');
            store.uniforms = (store.uniforms || []).filter(x => x.id !== id);
            PayrollStore.saveState();
            PayrollStore.showToast('Deleted uniform record.', 'info');
          });
        });
      }
    }

    // 3. Upfront Staff Advances & Loans
    const loansTbody = document.getElementById('loansTableBody');
    if (loansTbody) {
      const list = (store.loans || []).slice().sort((a, b) => (b.loanDate || '').localeCompare(a.loanDate || ''));
      if (list.length === 0) {
        loansTbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No upfront staff loans or advances recorded.</td></tr>';
      } else {
        loansTbody.innerHTML = list.map(l => {
          const emp = empLookup.get(l.employeeId || l.empId);
          const sched = computeScheduledItemForPeriod(l, emp, { weekStart: activeWeek, monthStr: activeMonth });
          const cadLabel = (emp && emp.payType === 'MONTHLY_SALARIED') ? '/mo' : '/wk';
          const progressText = sched.status === 'SETTLED'
            ? '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Paid Off</span>'
            : (sched.status === 'UPCOMING'
              ? '<span class="px-2 py-0.5 rounded-full bg-[#ECEBF7] text-[#3A356B] text-[10px] font-semibold">Starts Later</span>'
              : `<span class="font-mono text-slate-700">${sched.installmentsCompleted}/${sched.totalInstallments}</span>`);

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 font-mono text-slate-700">${PayrollStore.escapeHtml(l.loanDate)}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(emp ? emp.fullName : (l.employeeName || 'Unknown'))}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(l.reason)}</td>
              <td class="p-2 text-right font-mono text-slate-800">${PayrollStore.formatZar(l.totalAmount)}</td>
              <td class="p-2 text-right font-mono text-[#234869]">${PayrollStore.formatZar(l.installmentAmt)}<span class="text-[10px] text-slate-500">${cadLabel}</span></td>
              <td class="p-2 text-center">${progressText}</td>
              <td class="p-2 text-right font-mono font-bold text-slate-900">${PayrollStore.formatZar(sched.remainingAfter)}</td>
              <td class="p-2 text-right whitespace-nowrap space-x-1">
                ${sched.status !== 'SETTLED' ? `<button type="button" data-settle-loan="${PayrollStore.escapeHtml(l.id)}" class="px-2 py-0.5 rounded bg-[#E5F3EC] hover:bg-[#D4EADF] text-[#1E523A] font-semibold">Settle</button>` : ''}
                <button type="button" data-del-loan="${PayrollStore.escapeHtml(l.id)}" class="px-2 py-0.5 rounded bg-[#FBEAEA] hover:bg-[#F5D6D6] text-[#7F2D2D] font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');

        loansTbody.querySelectorAll('[data-settle-loan]').forEach(btn => {
          btn.addEventListener('click', () => {
            const item = (store.loans || []).find(x => x.id === btn.getAttribute('data-settle-loan'));
            if (item) {
              item.settled = true;
              PayrollStore.saveState();
              PayrollStore.showToast('Marked staff loan as settled.', 'success');
            }
          });
        });

        loansTbody.querySelectorAll('[data-del-loan]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-loan');
            store.loans = (store.loans || []).filter(x => x.id !== id);
            PayrollStore.saveState();
            PayrollStore.showToast('Deleted loan record.', 'info');
          });
        });
      }
    }

    // 4. Paid Leave Tracker
    const lvTbody = document.getElementById('leaveTableBody');
    if (lvTbody) {
      const list = (store.leaveRecords || []).slice().sort((a, b) => (b.weekStart || '').localeCompare(a.weekStart || ''));
      if (list.length === 0) {
        lvTbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No paid leave entries logged.</td></tr>';
      } else {
        lvTbody.innerHTML = list.map(lv => {
          const emp = empLookup.get(lv.employeeId || lv.empId);
          const effRate = getEffectiveHourlyRate(emp);
          const leavePay = round2((Number(lv.hours) || 0) * effRate);
          const isCurrentWk = lv.weekStart === activeWeek;
          return `
            <tr class="hover:bg-[#EDF3F8] ${isCurrentWk ? 'bg-[#F2FAF6]' : ''}">
              <td class="p-2 font-mono text-[11px] text-slate-600">${PayrollStore.escapeHtml(lv.weekStart)}${isCurrentWk ? ' <span class="px-1 rounded bg-[#E5F3EC] text-[#1E523A] font-bold">Active Wk</span>' : ''}</td>
              <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(emp ? emp.fullName : (lv.employeeName || 'Unknown'))}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(lv.type)}</td>
              <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(lv.dateRange)}</td>
              <td class="p-2 text-right font-mono font-semibold text-slate-800">${Number(lv.hours || 0).toFixed(2)} h</td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A]">${PayrollStore.formatZar(leavePay)}</td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(lv.notes || '-')}</td>
              <td class="p-2 text-right">
                <button type="button" data-del-lv="${PayrollStore.escapeHtml(lv.id)}" class="px-2 py-0.5 rounded bg-[#FBEAEA] hover:bg-[#F5D6D6] text-[#7F2D2D] font-semibold">Del</button>
              </td>
            </tr>
          `;
        }).join('');

        lvTbody.querySelectorAll('[data-del-lv]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-lv');
            store.leaveRecords = (store.leaveRecords || []).filter(x => x.id !== id);
            PayrollStore.saveState();
            PayrollStore.showToast('Deleted leave entry.', 'info');
          });
        });
      }
    }
  }

  /* --------------------------------------------------------------------------
   * 6. Tab 5 Rendering: Weekly Wages & Monthly Salaries Tables
   * -------------------------------------------------------------------------- */
  function renderPayrollTables() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();

    // Sync SDL checkbox state
    const sdlCb = document.getElementById('sdlToggleCheckbox');
    if (sdlCb) sdlCb.checked = Boolean(state.includeSdl);

    // 1. Weekly Wages Table & 9 KPI Cards
    const wkRun = calculateWeeklyPayroll(state.activeWeekStart, { store });
    const s = wkRun.summary;

    const setKpi = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setKpi('sumBohNet', PayrollStore.formatZar(s.bohNet));
    setKpi('sumFohNet', PayrollStore.formatZar(s.fohNet));
    setKpi('sumWkMgrNet', PayrollStore.formatZar(s.wkMgrNet));
    setKpi('sumWkGross', PayrollStore.formatZar(s.totalGross));
    setKpi('sumWkUif', `${PayrollStore.formatZar(s.uifEmployee)} / ${PayrollStore.formatZar(s.uifEmployer)}`);
    setKpi('sumWkTaxi', PayrollStore.formatZar(s.totalTaxi));
    setKpi('sumWkOtherDed', PayrollStore.formatZar(s.otherDeductions));
    setKpi('sumWkNetEft', PayrollStore.formatZar(s.totalNetEft));
    setKpi('sumWkCashDraw', PayrollStore.formatZar(s.cashDraw10Pct));

    const wkTbody = document.getElementById('weeklyPayrollTableBody');
    if (wkTbody) {
      if (wkRun.lines.length === 0) {
        wkTbody.innerHTML = '<tr><td colspan="16" class="p-6 text-center text-slate-400">No weekly wage staff found. Lock POS shifts in Tab 1 or add staff in Tab 3.</td></tr>';
      } else {
        wkTbody.innerHTML = wkRun.lines.map(l => {
          const bonusMeal = round2(l.bonus + l.mealAllowance);
          const rateSuffix = l.payType === 'WEEKLY_FIXED' ? '/wk' : '/hr';
          const rateWarn = l.rate <= 0
            ? '<span class="px-1.5 py-0.5 rounded bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-bold">R 0.00</span>'
            : `${PayrollStore.formatZar(l.rate)}<span class="text-[10px] text-slate-500">${rateSuffix}</span>`;

          const shortfallNote = l.unrecoveredShortfall > 0
            ? `<div class="text-[10px] font-bold text-[#7F2D2D]">Shortfall: ${PayrollStore.formatZar(l.unrecoveredShortfall)}</div>`
            : (l.breakageDeferred > 0
              ? `<div class="text-[10px] text-[#73511B]">BCEA Cap Deferred: ${PayrollStore.formatZar(l.breakageDeferred)}</div>`
              : '');

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap">
                <div class="font-semibold text-slate-900">${l.pilotNumber ? `<span class="font-mono text-slate-500">#${PayrollStore.escapeHtml(l.pilotNumber)}</span> ` : ''}${PayrollStore.escapeHtml(l.fullName)}</div>
                <div class="text-[10px] text-slate-500">${PayrollStore.escapeHtml(l.dept)}</div>
              </td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(l.jobTitle || '-')}</td>
              <td class="p-2 text-right font-mono">${rateWarn}</td>
              <td class="p-2 text-right font-mono text-slate-800">${l.normalHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono ${l.sundayHours > 0 ? 'text-[#234869] font-semibold' : 'text-slate-400'}">${l.sundayHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono ${l.overtimeHours > 0 ? 'text-[#73511B] font-semibold' : 'text-slate-400'}">${l.overtimeHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono ${l.publicHolidayHours > 0 ? 'text-[#7F2D2D] font-semibold' : 'text-slate-400'}">${l.publicHolidayHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono ${l.leaveHours > 0 ? 'text-[#1E523A] font-semibold' : 'text-slate-400'}">${l.leaveHours.toFixed(2)}</td>
              <td class="p-2 text-right font-mono ${l.taxiAllowance > 0 ? 'text-[#234869] font-semibold' : 'text-slate-400'}">${PayrollStore.formatZar(l.taxiAllowance)}</td>
              <td class="p-2 text-right font-mono ${bonusMeal > 0 ? 'text-[#1E523A]' : 'text-slate-400'}">${PayrollStore.formatZar(bonusMeal)}</td>
              <td class="p-2 text-right font-mono font-semibold text-slate-900">${PayrollStore.formatZar(l.grossRemuneration)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">-${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="p-2 text-right font-mono ${l.brkUniTotal > 0 ? 'text-[#73511B]' : 'text-slate-400'}">-${PayrollStore.formatZar(l.brkUniTotal)}</td>
              <td class="p-2 text-right font-mono ${l.loanDed > 0 ? 'text-[#73511B]' : 'text-slate-400'}">-${PayrollStore.formatZar(l.loanDed)}</td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A] whitespace-nowrap">${PayrollStore.formatZar(l.netPay)}${shortfallNote}</td>
              <td class="p-2 text-center">
                <button type="button" data-wk-slip-emp="${PayrollStore.escapeHtml(l.employeeId)}" class="px-2 py-0.5 rounded bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] font-semibold text-[11px]">Slip</button>
              </td>
            </tr>
          `;
        }).join('');

        wkTbody.querySelectorAll('[data-wk-slip-emp]').forEach(btn => {
          btn.addEventListener('click', () => {
            openSingleOrBulkPayslip('WEEKLY', btn.getAttribute('data-wk-slip-emp'));
          });
        });
      }
    }

    // 2. Monthly Salaries Table (13 Columns)
    const moRun = calculateMonthlyPayroll(state.activePayrollMonth, { store });
    const moTbody = document.getElementById('monthlyPayrollTableBody');
    if (moTbody) {
      if (moRun.lines.length === 0) {
        moTbody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-slate-400">No monthly salaried managers configured. Set Pay Type to "Monthly Salary" in Tab 3 (Staff &amp; Rates Vault).</td></tr>';
      } else {
        moTbody.innerHTML = moRun.lines.map(l => {
          const shortfallNote = l.unrecoveredShortfall > 0
            ? `<div class="text-[10px] font-bold text-[#7F2D2D]">Shortfall: ${PayrollStore.formatZar(l.unrecoveredShortfall)}</div>`
            : '';
          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2 whitespace-nowrap">
                <div class="font-semibold text-slate-900">${PayrollStore.escapeHtml(l.fullName)}</div>
                <div class="text-[10px] text-slate-500">Pay Date: ${PayrollStore.escapeHtml(l.payDate)}${l.ageAtPayDate != null ? ` • Age ${l.ageAtPayDate}` : ''}</div>
              </td>
              <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(l.jobTitle || '-')}</td>
              <td class="p-2 text-slate-700 font-semibold">${PayrollStore.escapeHtml(l.dept)}</td>
              <td class="p-2 text-right font-mono text-slate-600">${l.posHoursLogged.toFixed(2)} h</td>
              <td class="p-2 text-right font-mono text-slate-900">${PayrollStore.formatZar(l.basicSalary)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(l.mealAllowance)}</td>
              <td class="p-2 text-right whitespace-nowrap">
                <button type="button" data-mo-adj-emp="${PayrollStore.escapeHtml(l.employeeId)}" data-mo-adj-name="${PayrollStore.escapeHtml(l.fullName)}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-white hover:bg-[#DCE7F2] font-mono text-[11px] font-semibold text-[#1E3B56]">
                  ${PayrollStore.formatZar(l.incentive)}
                </button>
              </td>
              <td class="p-2 text-right font-mono font-semibold text-slate-900">${PayrollStore.formatZar(l.grossSalary)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">-${PayrollStore.formatZar(l.paye)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">-${PayrollStore.formatZar(l.uifEmployee)}</td>
              <td class="p-2 text-right font-mono ${l.uniLoanTotal > 0 ? 'text-[#73511B]' : 'text-slate-400'}">-${PayrollStore.formatZar(l.uniLoanTotal)}</td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A] whitespace-nowrap">${PayrollStore.formatZar(l.netPay)}${shortfallNote}</td>
              <td class="p-2 text-center">
                <button type="button" data-mo-slip-emp="${PayrollStore.escapeHtml(l.employeeId)}" class="px-2 py-0.5 rounded bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] font-semibold text-[11px]">Slip</button>
              </td>
            </tr>
          `;
        }).join('');

        moTbody.querySelectorAll('[data-mo-adj-emp]').forEach(btn => {
          btn.addEventListener('click', () => {
            const empId = btn.getAttribute('data-mo-adj-emp');
            const empName = btn.getAttribute('data-mo-adj-name');
            const curr = getMonthlyAdjustment(store, moRun.monthStr, empId);
            const incStr = prompt(`Monthly Bonus / Commission / Incentive (R) for ${empName} (${moRun.monthStr}):`, curr.incentive.toFixed(2));
            if (incStr === null) return;
            const dedStr = prompt(`Other Authorized Monthly Deduction (R) for ${empName}:`, curr.customDeduction.toFixed(2));
            if (dedStr === null) return;
            saveMonthlyAdjustment(store, moRun.monthStr, empId, {
              incentive: Math.max(0, parseFloat(incStr) || 0),
              customDeduction: Math.max(0, parseFloat(dedStr) || 0)
            });
            PayrollStore.saveState();
            PayrollStore.showToast(`Updated monthly adjustment for ${empName}.`, 'success');
          });
        });

        moTbody.querySelectorAll('[data-mo-slip-emp]').forEach(btn => {
          btn.addEventListener('click', () => {
            openSingleOrBulkPayslip('MONTHLY', btn.getAttribute('data-mo-slip-emp'));
          });
        });
      }
    }
  }

  function openSingleOrBulkPayslip(mode, singleEmployeeId) {
    if (global.ExportsPayslips && typeof global.ExportsPayslips.openPayslipModal === 'function') {
      global.ExportsPayslips.openPayslipModal(mode, singleEmployeeId || null);
      return;
    }
    PayrollStore.showToast('Payslip module is still loading. Try again in a moment.', 'warning');
  }

  /* --------------------------------------------------------------------------
   * 7. Form Submissions & Event Initialization
   * -------------------------------------------------------------------------- */
  function initRegistersAndPayroll() {
    const today = PayrollStore.todayISO();
    ['brkDate', 'uniDate', 'loanDate'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = today;
    });

    // 1. Breakage Form
    document.getElementById('breakageForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('brkEmpSelect')?.value;
      const dateStr = document.getElementById('brkDate')?.value || today;
      const desc = (document.getElementById('brkItem')?.value || '').trim();
      const amount = round2(parseFloat(document.getElementById('brkAmount')?.value) || 0);
      const consentSigned = Boolean(document.getElementById('brkConsentSigned')?.checked);

      if (!empId || !desc || amount <= 0) {
        PayrollStore.showToast('Select an employee, enter a reason, and enter a valid amount.', 'error');
        return;
      }
      if (!consentSigned) {
        PayrollStore.showToast('BCEA Section 34 requires signed employee consent before logging a breakage deduction.', 'error');
        return;
      }

      const emp = (store.employees || []).find(x => x.id === empId);
      if (!store.breakages) store.breakages = [];
      store.breakages.push({
        id: PayrollStore.generateId('brk'),
        employeeId: empId,
        empId,
        employeeName: emp ? emp.fullName : '',
        date: dateStr,
        weekStart: PayrollStore.getMondayOfWeek(dateStr),
        description: desc,
        amount,
        consentSigned: true
      });

      e.target.reset();
      document.getElementById('brkDate').value = dateStr;
      PayrollStore.saveState();
      PayrollStore.showToast(`Logged ${PayrollStore.formatZar(amount)} breakage/shortage for ${emp ? emp.fullName : 'employee'}.`, 'success');
    });

    // 2. Uniform Form
    document.getElementById('uniformForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('uniEmpSelect')?.value;
      const issueDate = document.getElementById('uniDate')?.value || today;
      const items = (document.getElementById('uniItems')?.value || '').trim();
      const totalCost = round2(parseFloat(document.getElementById('uniTotalCost')?.value) || 0);
      const weeklyInstallment = round2(parseFloat(document.getElementById('uniWeeklyInstallment')?.value) || 0);

      if (!empId || !items || totalCost <= 0 || weeklyInstallment <= 0) {
        PayrollStore.showToast('Please complete all uniform fields with positive amounts.', 'error');
        return;
      }

      const emp = (store.employees || []).find(x => x.id === empId);
      if (!store.uniforms) store.uniforms = [];
      store.uniforms.push({
        id: PayrollStore.generateId('uni'),
        employeeId: empId,
        empId,
        employeeName: emp ? emp.fullName : '',
        issueDate,
        items,
        totalCost,
        weeklyInstallment,
        settled: false
      });

      e.target.reset();
      document.getElementById('uniDate').value = issueDate;
      PayrollStore.saveState();
      PayrollStore.showToast(`Issued uniform (${PayrollStore.formatZar(totalCost)}) to ${emp ? emp.fullName : 'employee'}.`, 'success');
    });

    // 3. Loan Form
    document.getElementById('loanForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('loanEmpSelect')?.value;
      const loanDate = document.getElementById('loanDate')?.value || today;
      const totalAmount = round2(parseFloat(document.getElementById('loanTotalAmount')?.value) || 0);
      const installmentAmt = round2(parseFloat(document.getElementById('loanInstallmentAmt')?.value) || 0);
      const reason = (document.getElementById('loanReason')?.value || '').trim();

      if (!empId || !reason || totalAmount <= 0 || installmentAmt <= 0) {
        PayrollStore.showToast('Please complete all staff loan fields with positive amounts.', 'error');
        return;
      }

      const emp = (store.employees || []).find(x => x.id === empId);
      if (!store.loans) store.loans = [];
      store.loans.push({
        id: PayrollStore.generateId('loan'),
        employeeId: empId,
        empId,
        employeeName: emp ? emp.fullName : '',
        loanDate,
        totalAmount,
        installmentAmt,
        reason,
        settled: false
      });

      e.target.reset();
      document.getElementById('loanDate').value = loanDate;
      PayrollStore.saveState();
      PayrollStore.showToast(`Added ${PayrollStore.formatZar(totalAmount)} advance/loan for ${emp ? emp.fullName : 'employee'}.`, 'success');
    });

    // 4. Paid Leave Form
    document.getElementById('leaveForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('lvEmpSelect')?.value;
      const type = document.getElementById('lvType')?.value || 'ANNUAL';
      const dateRange = (document.getElementById('lvDateRange')?.value || '').trim();
      const hours = round2(parseFloat(document.getElementById('lvHours')?.value) || 0);
      const notes = (document.getElementById('lvNotes')?.value || '').trim();

      if (!empId || !dateRange || hours <= 0) {
        PayrollStore.showToast('Select an employee, enter leave dates, and enter paid hours.', 'error');
        return;
      }

      const emp = (store.employees || []).find(x => x.id === empId);
      if (!store.leaveRecords) store.leaveRecords = [];
      store.leaveRecords.push({
        id: PayrollStore.generateId('lv'),
        employeeId: empId,
        empId,
        employeeName: emp ? emp.fullName : '',
        weekStart: PayrollStore.getState().activeWeekStart,
        type,
        dateRange,
        hours,
        notes
      });

      e.target.reset();
      PayrollStore.saveState();
      PayrollStore.showToast(`Logged ${hours.toFixed(2)}h paid leave for ${emp ? emp.fullName : 'employee'}.`, 'success');
    });

    // 5. Payroll Subtab Buttons & SDL Toggle
    document.getElementById('sdlToggleCheckbox')?.addEventListener('change', e => {
      PayrollStore.getState().includeSdl = Boolean(e.target.checked);
      PayrollStore.saveState();
    });

    document.getElementById('btnRecalcPayroll')?.addEventListener('click', () => {
      renderPayrollTables();
      PayrollStore.showToast('Payroll recalculated.', 'info');
    });

    document.getElementById('btnPrintAllPayslips')?.addEventListener('click', () => {
      const monthlyHidden = document.getElementById('pay-monthly')?.classList.contains('hidden');
      openSingleOrBulkPayslip(monthlyHidden ? 'WEEKLY' : 'MONTHLY', null);
    });

    window.addEventListener('stateChanged', () => {
      renderRegisters();
      renderPayrollTables();
    });

    window.addEventListener('dayLocked', renderPayrollTables);

    renderRegisters();
    renderPayrollTables();
  }

  const PayrollApi = {
    getEffectiveHourlyRate,
    computeScheduledItemForPeriod,
    getEmployeeUniformDeduction,
    getEmployeeLoanDeduction,
    calculateWeeklyPayroll,
    calculateMonthlyPayroll,
    renderRegisters,
    renderPayrollTables
  };

  global.PayrollEngine = PayrollApi;
  global.RegistersPayroll = PayrollApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRegistersAndPayroll);
  } else {
    initRegistersAndPayroll();
  }
})(window);
