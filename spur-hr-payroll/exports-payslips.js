/* ============================================================================
 * exports-payslips.js
 * SARS 2026/27 PAYE + Age Rebates, UIF / SDL Engine, BCEA Section 32 Printable
 * Payslips, openHR CSVs, Dept of Labour uFiling Bulk CSV, and Live-Formula
 * xlsx-js-style Excel Workbooks (BOH, FOH & General — No 48/52 Split)
 * ============================================================================ */

(function (global) {
  'use strict';

  // SARS 2026/27 Tax Year Constants
  const SARS_2026_27_BRACKETS = [
    { limit: 245100, base: 0, rate: 0.18, excessOver: 0 },
    { limit: 383100, base: 44118, rate: 0.26, excessOver: 245100 },
    { limit: 530200, base: 79998, rate: 0.31, excessOver: 383100 },
    { limit: 695800, base: 125599, rate: 0.36, excessOver: 530200 },
    { limit: 887000, base: 185215, rate: 0.39, excessOver: 695800 },
    { limit: 1878600, base: 259783, rate: 0.41, excessOver: 887000 },
    { limit: Infinity, base: 666339, rate: 0.45, excessOver: 1878600 }
  ];

  const PRIMARY_REBATE = 17820;   // < 65 years (R8,250/mo threshold)
  const SECONDARY_REBATE = 9765;  // 65 to 74 years
  const TERTIARY_REBATE = 3249;   // 75+ years

  const UIF_MONTHLY_CEILING = 17712.00;
  const UIF_WEEKLY_CEILING = 4087.38; // R17,712 * 12 / 52

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function calculateMonthlyPAYE(monthlyTaxableGross, idNumber, payDateIso) {
    const gross = Math.max(0, Number(monthlyTaxableGross) || 0);
    if (gross <= 0) return { paye: 0, age: null, rebateAnnual: PRIMARY_REBATE };

    const idInfo = PayrollStore.extractDobAndAgeFromSaId(idNumber, payDateIso);
    const age = idInfo.valid ? idInfo.age : null;

    let rebateAnnual = PRIMARY_REBATE;
    if (age !== null && age >= 65) rebateAnnual += SECONDARY_REBATE;
    if (age !== null && age >= 75) rebateAnnual += TERTIARY_REBATE;

    const annualGross = gross * 12;
    const bracket = SARS_2026_27_BRACKETS.find(b => annualGross <= b.limit) || SARS_2026_27_BRACKETS[SARS_2026_27_BRACKETS.length - 1];
    const annualTaxBeforeRebate = bracket.base + ((annualGross - bracket.excessOver) * bracket.rate);
    const annualNetTax = Math.max(0, annualTaxBeforeRebate - rebateAnnual);

    return {
      paye: round2(annualNetTax / 12),
      age,
      rebateAnnual
    };
  }

  function countWeeksBetween(startIso, endIso) {
    const d1 = PayrollStore.parseISODate(PayrollStore.getMondayOfWeek(startIso));
    const d2 = PayrollStore.parseISODate(PayrollStore.getMondayOfWeek(endIso));
    if (!d1 || !d2) return 0;
    return Math.round((d2 - d1) / (7 * 86400000));
  }

  function countMonthsBetween(startIso, targetMonthStr) {
    const [y1, m1] = String(startIso || '').slice(0, 7).split('-').map(Number);
    const [y2, m2] = String(targetMonthStr || '').slice(0, 7).split('-').map(Number);
    if (!y1 || !m1 || !y2 || !m2) return 0;
    return ((y2 - y1) * 12) + (m2 - m1);
  }

  function getPeriodInstallmentDeductions(emp, periodType, periodDateIso, preRegisterNet, store) {
    let uniformDed = 0;
    const uniformLabels = [];
    (store.uniforms || []).forEach(u => {
      if (u.empId !== emp.id) return;
      const total = round2(u.totalCost);
      const count = Math.max(1, parseInt(u.installments, 10) || 1);
      const perInstallment = round2(total / count);
      const elapsed = periodType === 'WEEKLY'
        ? countWeeksBetween(u.issueDate, periodDateIso)
        : countMonthsBetween(u.issueDate, periodDateIso.slice(0, 7));

      if (elapsed >= 0 && elapsed < count) {
        const amt = elapsed === count - 1
          ? round2(total - (perInstallment * (count - 1)))
          : perInstallment;
        uniformDed = round2(uniformDed + amt);
        uniformLabels.push(`${u.itemDesc || 'Uniform'} (${elapsed + 1}/${count})`);
      }
    });

    let loanDed = 0;
    const loanLabels = [];
    (store.loans || []).forEach(ln => {
      if (ln.empId !== emp.id) return;
      const total = round2(ln.amount);
      const count = Math.max(1, parseInt(ln.installments, 10) || 1);
      const perInstallment = round2(total / count);
      const elapsed = periodType === 'WEEKLY'
        ? countWeeksBetween(ln.startDate || ln.date, periodDateIso)
        : countMonthsBetween(ln.startDate || ln.date, periodDateIso.slice(0, 7));

      if (elapsed >= 0 && elapsed < count) {
        const amt = elapsed === count - 1
          ? round2(total - (perInstallment * (count - 1)))
          : perInstallment;
        loanDed = round2(loanDed + amt);
        loanLabels.push(`${ln.reason || 'Loan'} (${elapsed + 1}/${count})`);
      }
    });

    // Breakage & Cash Shortages: BCEA Sec 34 requires signed consent + fair hearing and 25% net cap
    let rawBreakage = 0;
    const breakageLabels = [];
    (store.breakages || []).forEach(b => {
      if (b.empId !== emp.id) return;
      if (!b.signed || !b.fairHearing) return;
      const inPeriod = periodType === 'WEEKLY'
        ? (b.date >= periodDateIso && b.date <= PayrollStore.addDaysISO(periodDateIso, 6))
        : (String(b.date || '').slice(0, 7) === periodDateIso.slice(0, 7));

      if (inPeriod) {
        rawBreakage = round2(rawBreakage + round2(b.amount));
        breakageLabels.push(b.reason || 'Shortage/Breakage');
      }
    });

    const bceaCap = round2(Math.max(0, preRegisterNet) * 0.25);
    const breakageDed = Math.min(rawBreakage, bceaCap);
    const breakageCarryForward = round2(Math.max(0, rawBreakage - breakageDed));

    return {
      uniformDed,
      uniformNote: uniformLabels.join(', '),
      loanDed,
      loanNote: loanLabels.join(', '),
      breakageDed,
      breakageCarryForward,
      breakageNote: breakageLabels.join(', ')
    };
  }

  /* --------------------------------------------------------------------------
   * 1. Weekly & Monthly Payroll Calculators (Synced with Tab 5 Overrides)
   * -------------------------------------------------------------------------- */
  function computeWeeklyPayroll(weekStartIso) {
    const store = PayrollStore.getActiveStore();
    const monIso = PayrollStore.getMondayOfWeek(weekStartIso || PayrollStore.getState().activeWeekStart);
    const sunIso = PayrollStore.addDaysISO(monIso, 6);
    const overridesForWeek = (store.weeklyOverrides && store.weeklyOverrides[monIso]) || {};

    const rows = [];
    (store.employees || []).forEach(emp => {
      if (emp.payType === 'MONTHLY_SALARY') return;

      const ts = (global.HoursRules && typeof global.HoursRules.calculateEmployeeWeek === 'function')
        ? global.HoursRules.calculateEmployeeWeek(emp, monIso, store)
        : { normalHours: 0, otHours: 0, sunHours: 0, phHours: 0, totalHours: 0, daysWorked: 0, taxiTrips: 0, taxiAmount: 0 };

      if (emp.status === 'RESIGNED' && emp.endDate && emp.endDate < monIso && ts.totalHours === 0) return;
      if (emp.status !== 'ACTIVE' && ts.totalHours === 0) return;
      // Start-date guard: skip fixed-weekly staff before startDate if 0 hours worked
      if (emp.startDate && emp.startDate > sunIso && ts.totalHours === 0) return;

      const ov = overridesForWeek[emp.id] || {};
      const bonus = round2(ov.bonus || 0);
      const otherDed = round2(ov.otherDed || 0);
      const mealAllowance = ov.meals !== undefined && ov.meals !== ''
        ? round2(ov.meals)
        : round2((Number(emp.dailyMealAllowance) || 0) * (ts.daysWorked || 0));

      let basePay = 0;
      let premiumPay = 0;
      if (emp.payType === 'WEEKLY_FIXED') {
        // Fixed-rate weekly staff receive their flat weekly rate only (no hourly OT/Sunday multiplication)
        basePay = round2(emp.rate);
        premiumPay = 0;
      } else {
        basePay = round2(ts.normalHours * emp.rate);
        premiumPay = round2(
          (ts.otHours * emp.rate * 1.5) +
          (ts.sunHours * emp.rate * 1.5) +
          (ts.phHours * emp.rate * 2.0)
        );
      }

      // Enforce staff taxiEligible flag even on previously locked shifts
      const effectiveTaxiTrips = emp.taxiEligible !== false ? (Number(ts.taxiTrips) || 0) : 0;
      const taxiAmount = emp.taxiEligible !== false ? round2(effectiveTaxiTrips * 10) : 0;
      const taxableGross = round2(basePay + premiumPay + mealAllowance + bonus);
      const gross = round2(taxableGross + taxiAmount);

      const uifBase = emp.uifExempt ? 0 : Math.min(taxableGross, UIF_WEEKLY_CEILING);
      const uifEmp = round2(uifBase * 0.01);
      const uifEmpr = round2(uifBase * 0.01);

      const preRegisterNet = round2(gross - uifEmp);
      const inst = getPeriodInstallmentDeductions(emp, 'WEEKLY', monIso, preRegisterNet, store);

      const totalDeductions = round2(uifEmp + inst.uniformDed + inst.loanDed + inst.breakageDed + otherDed);
      const netPay = round2(Math.max(0, gross - totalDeductions));
      const cash10 = round2(netPay * 0.10);
      const bank90 = round2(netPay - cash10);

      rows.push({
        emp,
        periodStart: monIso,
        periodEnd: sunIso,
        payDate: sunIso,
        hours: ts,
        basePay,
        premiumPay,
        taxiAmount,
        mealAllowance,
        bonus,
        taxableGross,
        gross,
        uifEmp,
        uifEmpr,
        uniformDed: inst.uniformDed,
        uniformNote: inst.uniformNote,
        loanDed: inst.loanDed,
        loanNote: inst.loanNote,
        breakageDed: inst.breakageDed,
        breakageCarryForward: inst.breakageCarryForward,
        breakageNote: inst.breakageNote,
        otherDed,
        totalDeductions,
        netPay,
        cash10,
        bank90
      });
    });

    return { weekStart: monIso, weekEnd: sunIso, rows };
  }

  function computeMonthlyPayroll(monthStr) {
    const store = PayrollStore.getActiveStore();
    const targetMonth = String(monthStr || PayrollStore.getState().activePayrollMonth).slice(0, 7);
    const payDate = PayrollStore.getLastFridayOfMonth(targetMonth);
    const monthEnd = `${targetMonth}-31`;
    const overridesForMonth = (store.monthlyOverrides && store.monthlyOverrides[targetMonth]) || {};

    const rows = [];
    (store.employees || []).forEach(emp => {
      if (emp.payType !== 'MONTHLY_SALARY') return;

      const moHours = (global.HoursRules && typeof global.HoursRules.calculateEmployeeMonthHours === 'function')
        ? global.HoursRules.calculateEmployeeMonthHours(emp, targetMonth, store)
        : { totalHours: 0, normalHours: 0, otHours: 0, sunHours: 0, phHours: 0 };

      if (emp.status === 'RESIGNED' && emp.endDate && emp.endDate.slice(0, 7) < targetMonth && moHours.totalHours === 0) return;
      if (emp.status !== 'ACTIVE' && moHours.totalHours === 0) return;
      if (emp.startDate && emp.startDate > monthEnd && moHours.totalHours === 0) return;

      const ov = overridesForMonth[emp.id] || {};
      const basicSalary = round2(emp.rate);
      const mealAllowance = ov.meals !== undefined && ov.meals !== ''
        ? round2(ov.meals)
        : round2(emp.monthlyMealAllowance || 0);
      const incentive = round2(ov.incentive || ov.bonus || 0);
      const otherDed = round2(ov.otherDed || 0);

      const gross = round2(basicSalary + mealAllowance + incentive);
      const payeCalc = calculateMonthlyPAYE(gross, emp.idNumber, payDate);
      const paye = payeCalc.paye;

      const declaredMoHrs = moHours.totalHours > 0 ? moHours.totalHours : 189;
      const under24Hrs = declaredMoHrs < 24;
      const uifBase = (emp.uifExempt || under24Hrs) ? 0 : Math.min(gross, UIF_MONTHLY_CEILING);
      const uifEmp = round2(uifBase * 0.01);
      const uifEmpr = round2(uifBase * 0.01);
      const sdlEmpr = round2(gross * 0.01);

      const preRegisterNet = round2(gross - paye - uifEmp);
      const inst = getPeriodInstallmentDeductions(emp, 'MONTHLY', `${targetMonth}-01`, preRegisterNet, store);

      const totalDeductions = round2(paye + uifEmp + inst.uniformDed + inst.loanDed + inst.breakageDed + otherDed);
      const netPay = round2(Math.max(0, gross - totalDeductions));

      rows.push({
        emp,
        monthStr: targetMonth,
        periodStart: `${targetMonth}-01`,
        periodEnd: payDate,
        payDate,
        age: payeCalc.age,
        hours: moHours,
        basicSalary,
        mealAllowance,
        incentive,
        gross,
        paye,
        uifEmp,
        uifEmpr,
        sdlEmpr,
        uniformDed: inst.uniformDed,
        uniformNote: inst.uniformNote,
        loanDed: inst.loanDed,
        loanNote: inst.loanNote,
        breakageDed: inst.breakageDed,
        breakageNote: inst.breakageNote,
        otherDed,
        totalDeductions,
        netPay
      });
    });

    return { monthStr: targetMonth, payDate, rows };
  }

  /* --------------------------------------------------------------------------
   * 2. CSV Downloads & Preview Table Helper (UTF-8 BOM)
   * -------------------------------------------------------------------------- */
  function downloadCsvWithPreview(filename, headers, rowsArray, titleLabel) {
    const csvLines = [headers.join(',')];
    rowsArray.forEach(row => {
      csvLines.push(row.map(cell => {
        const str = String(cell == null ? '' : cell);
        return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      }).join(','));
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    const preview = document.getElementById('exportPreviewContainer');
    if (preview) {
      preview.innerHTML = `
        <div class="flex items-center justify-between mb-2">
          <div class="text-xs font-bold text-slate-900">${PayrollStore.escapeHtml(titleLabel)} — Downloaded <span class="font-mono text-[#1E523A]">${PayrollStore.escapeHtml(filename)}</span> (${rowsArray.length} rows)</div>
        </div>
        <div class="overflow-x-auto border border-[#D8E2EC] rounded bg-white max-h-72">
          <table class="w-full text-left border-collapse text-[11px]">
            <thead class="bg-[#DCE7F2] sticky top-0">
              <tr>${headers.map(h => `<th class="p-1.5 whitespace-nowrap">${PayrollStore.escapeHtml(h)}</th>`).join('')}</tr>
            </thead>
            <tbody class="divide-y divide-[#E5ECF2]">
              ${rowsArray.slice(0, 50).map(r => `<tr>${r.map(c => `<td class="p-1.5 font-mono whitespace-nowrap">${PayrollStore.escapeHtml(c)}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    }
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  function exportOpenHRWeekly() {
    const meta = PayrollStore.getActiveStoreMeta();
    const wk = computeWeeklyPayroll();
    const headers = [
      'Branch Code', 'Pay Period Start', 'Pay Period End', 'Pilot #', 'Employee Name',
      'SA ID / Passport', 'Department', 'P&L Group', 'Normal Hrs', 'OT 1.5x Hrs',
      'Sun 1.5x Hrs', 'PH 2.0x Hrs', 'Base Pay (R)', 'Overtime/Sun/PH (R)',
      'Taxi Allowance (R)', 'Meals (R)', 'Bonus (R)', 'Gross Pay (R)',
      'UIF Emp 1% (R)', 'UIF Empr 1% (R)', 'Uniform (R)', 'Loan (R)',
      'Breakage (R)', 'Other Ded (R)', 'Net Pay (R)', 'Cash 10% (R)', 'Bank EFT 90% (R)',
      'Bank Name', 'Account Number', 'Branch Code'
    ];

    const dataRows = wk.rows.map(r => [
      meta.code,
      wk.weekStart,
      wk.weekEnd,
      r.emp.pilotNumber,
      r.emp.fullName,
      r.emp.idNumber,
      PayrollStore.getDeptLabel(r.emp.dept),
      PayrollStore.getPnlDeptGroup(r.emp.dept),
      r.hours.normalHours.toFixed(2),
      r.hours.otHours.toFixed(2),
      r.hours.sunHours.toFixed(2),
      r.hours.phHours.toFixed(2),
      r.basePay.toFixed(2),
      r.premiumPay.toFixed(2),
      r.taxiAmount.toFixed(2),
      r.mealAllowance.toFixed(2),
      r.bonus.toFixed(2),
      r.gross.toFixed(2),
      r.uifEmp.toFixed(2),
      r.uifEmpr.toFixed(2),
      r.uniformDed.toFixed(2),
      r.loanDed.toFixed(2),
      r.breakageDed.toFixed(2),
      r.otherDed.toFixed(2),
      r.netPay.toFixed(2),
      r.cash10.toFixed(2),
      r.bank90.toFixed(2),
      r.emp.bankName,
      r.emp.bankAccount,
      r.emp.branchCode
    ]);

    downloadCsvWithPreview(
      `${meta.code}_openHR_Weekly_${wk.weekStart}_to_${wk.weekEnd}.csv`,
      headers,
      dataRows,
      `openHR Weekly Pay-Run (${wk.weekStart} to ${wk.weekEnd})`
    );
  }

  function exportOpenHRMonthly() {
    const meta = PayrollStore.getActiveStoreMeta();
    const mo = computeMonthlyPayroll();
    const headers = [
      'Branch Code', 'Payroll Month', 'Pay Date', 'Pilot #', 'Employee Name',
      'SA ID / Passport', 'Department', 'P&L Group', 'Basic Salary (R)',
      'Meals (R)', 'Incentive (R)', 'Gross Salary (R)', 'SARS PAYE (R)',
      'UIF Emp 1% (R)', 'UIF Empr 1% (R)', 'SDL Empr 1% (R)',
      'Uniform (R)', 'Loan (R)', 'Other Ded (R)', 'Net Bank EFT (R)',
      'Bank Name', 'Account Number', 'Branch Code'
    ];

    const dataRows = mo.rows.map(r => [
      meta.code,
      mo.monthStr,
      mo.payDate,
      r.emp.pilotNumber,
      r.emp.fullName,
      r.emp.idNumber,
      PayrollStore.getDeptLabel(r.emp.dept),
      PayrollStore.getPnlDeptGroup(r.emp.dept),
      r.basicSalary.toFixed(2),
      r.mealAllowance.toFixed(2),
      r.incentive.toFixed(2),
      r.gross.toFixed(2),
      r.paye.toFixed(2),
      r.uifEmp.toFixed(2),
      r.uifEmpr.toFixed(2),
      r.sdlEmpr.toFixed(2),
      r.uniformDed.toFixed(2),
      r.loanDed.toFixed(2),
      r.otherDed.toFixed(2),
      r.netPay.toFixed(2),
      r.emp.bankName,
      r.emp.bankAccount,
      r.emp.branchCode
    ]);

    downloadCsvWithPreview(
      `${meta.code}_openHR_Monthly_${mo.monthStr}.csv`,
      headers,
      dataRows,
      `openHR Monthly Salaries (${mo.monthStr})`
    );
  }

  function exportUIFBulk() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const meta = PayrollStore.getActiveStoreMeta();
    const targetMonth = String(state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);

    // 1-to-1 Sunday-ending weeks attributed to targetMonth
    const monthWeeks = PayrollStore.getWeeksForMonth(targetMonth);
    const weeklyRuns = monthWeeks.map(wkMon => computeWeeklyPayroll(wkMon));
    const monthlyRun = computeMonthlyPayroll(targetMonth);

    const headers = [
      'Payroll Month', 'ID / Passport Number', 'Surname & Full Name', 'Date of Birth',
      'Employment Start Date', 'Employment End Date', 'Non-Contribution Reason Code',
      'Declared Hours Worked', 'Taxable Remuneration (R)', 'Total UIF Contribution 2% (R)',
      'Bank Branch Code', 'Bank Account Number'
    ];

    const dataRows = [];

    (store.employees || []).forEach(emp => {
      if (emp.payType === 'MONTHLY_SALARY') {
        const mRow = monthlyRun.rows.find(r => r.emp.id === emp.id);
        if (!mRow && emp.status !== 'ACTIVE') return;
        const hrs = mRow ? (mRow.hours.totalHours > 0 ? mRow.hours.totalHours : 189) : 0;
        const under24 = hrs < 24;
        const remun = mRow ? mRow.gross : 0;
        const uifTotal = (mRow && !under24) ? round2(mRow.uifEmp + mRow.uifEmpr) : 0;
        const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, `${targetMonth}-28`);
        const reason = emp.uifNonContribReason || (emp.uifExempt ? '08' : (under24 ? '07' : ''));

        dataRows.push([
          targetMonth,
          emp.idNumber,
          emp.fullName,
          idInfo.dob,
          emp.startDate,
          emp.endDate,
          reason,
          hrs.toFixed(2),
          remun.toFixed(2),
          uifTotal.toFixed(2),
          emp.branchCode,
          emp.bankAccount
        ]);
      } else {
        let aggHrs = 0;
        let aggRemun = 0;
        let aggUifTotal = 0;
        let foundInMonth = false;

        weeklyRuns.forEach(wRun => {
          const wRow = wRun.rows.find(r => r.emp.id === emp.id);
          if (wRow) {
            foundInMonth = true;
            aggHrs = round2(aggHrs + wRow.hours.totalHours);
            aggRemun = round2(aggRemun + wRow.taxableGross);
            aggUifTotal = round2(aggUifTotal + wRow.uifEmp + wRow.uifEmpr);
          }
        });

        if (!foundInMonth && emp.status !== 'ACTIVE') return;
        const under24 = aggHrs < 24;
        if (under24 || emp.uifExempt) {
          aggUifTotal = 0;
        }
        const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, `${targetMonth}-28`);
        const reason = emp.uifNonContribReason || (emp.uifExempt ? '08' : (under24 ? '07' : ''));

        dataRows.push([
          targetMonth,
          emp.idNumber,
          emp.fullName,
          idInfo.dob,
          emp.startDate,
          emp.endDate,
          reason,
          aggHrs.toFixed(2),
          aggRemun.toFixed(2),
          aggUifTotal.toFixed(2),
          emp.branchCode,
          emp.bankAccount
        ]);
      }
    });

    downloadCsvWithPreview(
      `${meta.code}_DeptOfLabour_uFiling_${targetMonth}.csv`,
      headers,
      dataRows,
      `Dept of Labour uFiling Declaration (${targetMonth} — ${monthWeeks.length} Sunday-ending week(s))`
    );
  }

  /* --------------------------------------------------------------------------
   * 3. Formula-Preserving xlsx-js-style Excel Exports (BOH, FOH & General)
   * -------------------------------------------------------------------------- */
  function buildPnLJournalWorksheet(targetMonth, meta) {
    const monthWeeks = PayrollStore.getWeeksForMonth(targetMonth);
    const weeklyRuns = monthWeeks.map(wkMon => computeWeeklyPayroll(wkMon));
    const monthlyRun = computeMonthlyPayroll(targetMonth);

    // Aggregate per employee across the month, grouped strictly into BOH, FOH, and General (no 48/52 split)
    const buckets = {
      BOH: new Map(),
      FOH: new Map(),
      GENERAL: new Map()
    };

    function upsertBucket(emp) {
      const grp = PayrollStore.getPnlDeptGroup(emp.dept);
      const targetMap = buckets[grp] || buckets.GENERAL;
      if (!targetMap.has(emp.id)) {
        targetMap.set(emp.id, {
          emp,
          deptLabel: PayrollStore.getDeptLabel(emp.dept),
          pnlGroup: grp,
          wages: 0,
          overtime: 0,
          taxi: 0,
          meals: 0,
          bonus: 0,
          uifEmpr: 0,
          sdlEmpr: 0
        });
      }
      return targetMap.get(emp.id);
    }

    weeklyRuns.forEach(wRun => {
      wRun.rows.forEach(r => {
        const item = upsertBucket(r.emp);
        item.wages = round2(item.wages + r.basePay);
        item.overtime = round2(item.overtime + r.premiumPay);
        item.taxi = round2(item.taxi + r.taxiAmount);
        item.meals = round2(item.meals + r.mealAllowance);
        item.bonus = round2(item.bonus + r.bonus);
        item.uifEmpr = round2(item.uifEmpr + r.uifEmpr);
      });
    });

    monthlyRun.rows.forEach(r => {
      const item = upsertBucket(r.emp);
      item.wages = round2(item.wages + r.basicSalary);
      item.meals = round2(item.meals + r.mealAllowance);
      item.bonus = round2(item.bonus + r.incentive);
      item.uifEmpr = round2(item.uifEmpr + r.uifEmpr);
      item.sdlEmpr = round2(item.sdlEmpr + r.sdlEmpr);
    });

    const aoa = [
      [`${meta.name} (${meta.code}) — P&L Labour Cost Journal (${targetMonth})`],
      [`Includes ${monthWeeks.length} Sunday-ending weekly run(s) + Monthly Salaried Payroll | Grouped by BOH, FOH & General`],
      [],
      ['P&L Category', 'Department', 'Pilot #', 'Employee Name', 'Base Wages / Salary (R)', 'OT / Sun / PH (R)', 'Night Taxi (R)', 'Staff Meals (R)', 'Bonus / Incentive (R)', 'Employer UIF 1% (R)', 'Employer SDL 1% (R)', 'Total P&L Cost (R)']
    ];

    const subtotalRows = [];

    [
      { key: 'BOH', title: 'BACK OF HOUSE (BOH)' },
      { key: 'FOH', title: 'FRONT OF HOUSE (FOH)' },
      { key: 'GENERAL', title: 'GENERAL & MANAGEMENT' }
    ].forEach(section => {
      const items = Array.from(buckets[section.key].values()).filter(
        it => (it.wages + it.overtime + it.taxi + it.meals + it.bonus + it.uifEmpr + it.sdlEmpr) > 0
      );

      aoa.push([section.title]);
      const startExcelRow = aoa.length + 1;

      if (items.length === 0) {
        aoa.push([section.key, '-', '-', 'No labour cost recorded', 0, 0, 0, 0, 0, 0, 0, { f: `SUM(E${aoa.length + 1}:K${aoa.length + 1})` }]);
      } else {
        items.forEach(it => {
          const rNum = aoa.length + 1;
          aoa.push([
            section.key,
            it.deptLabel,
            it.emp.pilotNumber,
            it.emp.fullName,
            it.wages,
            it.overtime,
            it.taxi,
            it.meals,
            it.bonus,
            it.uifEmpr,
            it.sdlEmpr,
            { f: `ROUND(SUM(E${rNum}:K${rNum}),2)` }
          ]);
        });
      }

      const endExcelRow = aoa.length;
      const subRowNum = aoa.length + 1;
      subtotalRows.push(subRowNum);

      aoa.push([
        `SUBTOTAL — ${section.title}`,
        '',
        '',
        '',
        { f: `ROUND(SUM(E${startExcelRow}:E${endExcelRow}),2)` },
        { f: `ROUND(SUM(F${startExcelRow}:F${endExcelRow}),2)` },
        { f: `ROUND(SUM(G${startExcelRow}:G${endExcelRow}),2)` },
        { f: `ROUND(SUM(H${startExcelRow}:H${endExcelRow}),2)` },
        { f: `ROUND(SUM(I${startExcelRow}:I${endExcelRow}),2)` },
        { f: `ROUND(SUM(J${startExcelRow}:J${endExcelRow}),2)` },
        { f: `ROUND(SUM(K${startExcelRow}:K${endExcelRow}),2)` },
        { f: `ROUND(SUM(L${startExcelRow}:L${endExcelRow}),2)` }
      ]);
      aoa.push([]);
    });

    const grandRowNum = aoa.length + 1;
    const sumRefs = col => subtotalRows.map(r => `${col}${r}`).join('+');
    aoa.push([
      'GRAND TOTAL LABOUR COST (BOH + FOH + GENERAL)',
      '',
      '',
      '',
      { f: `ROUND(${sumRefs('E')},2)` },
      { f: `ROUND(${sumRefs('F')},2)` },
      { f: `ROUND(${sumRefs('G')},2)` },
      { f: `ROUND(${sumRefs('H')},2)` },
      { f: `ROUND(${sumRefs('I')},2)` },
      { f: `ROUND(${sumRefs('J')},2)` },
      { f: `ROUND(${sumRefs('K')},2)` },
      { f: `ROUND(${sumRefs('L')},2)` }
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 24 }, { wch: 20 }, { wch: 10 }, { wch: 26 },
      { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 15 },
      { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 18 }
    ];

    // Style header & subtotal rows
    for (let c = 0; c < 12; c++) {
      const hdrRef = XLSX.utils.encode_cell({ r: 3, c });
      if (ws[hdrRef]) {
        ws[hdrRef].s = {
          font: { bold: true, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '3D5973' } }
        };
      }
      const grandRef = XLSX.utils.encode_cell({ r: grandRowNum - 1, c });
      if (ws[grandRef]) {
        ws[grandRef].s = {
          font: { bold: true, color: { rgb: '1E3B56' } },
          fill: { fgColor: { rgb: 'DCE7F2' } },
          numFmt: '#,##0.00'
        };
      }
    }

    subtotalRows.forEach(rNum => {
      for (let c = 0; c < 12; c++) {
        const ref = XLSX.utils.encode_cell({ r: rNum - 1, c });
        if (ws[ref]) {
          ws[ref].s = {
            font: { bold: true },
            fill: { fgColor: { rgb: 'EDF3F8' } },
            numFmt: '#,##0.00'
          };
        }
      }
    });

    return ws;
  }

  function exportPnLJournal() {
    if (typeof XLSX === 'undefined') {
      PayrollStore.showToast('Excel library (xlsx-js-style) is not loaded.', 'error');
      return;
    }
    const state = PayrollStore.getState();
    const meta = PayrollStore.getActiveStoreMeta();
    const targetMonth = String(state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);

    const wb = XLSX.utils.book_new();
    const ws = buildPnLJournalWorksheet(targetMonth, meta);
    XLSX.utils.book_append_sheet(wb, ws, 'PnL_Labour_Journal');

    const filename = `${meta.code}_PnL_Labour_Journal_${targetMonth}.xlsx`;
    XLSX.writeFile(wb, filename);
    PayrollStore.showToast(`Exported ${filename} (BOH, FOH & General).`, 'success');
  }

  function exportFullWorkbook() {
    if (typeof XLSX === 'undefined') {
      PayrollStore.showToast('Excel library (xlsx-js-style) is not loaded.', 'error');
      return;
    }
    const state = PayrollStore.getState();
    const meta = PayrollStore.getActiveStoreMeta();
    const monIso = state.activeWeekStart || PayrollStore.getMondayOfWeek(PayrollStore.todayISO());
    const targetMonth = String(state.activePayrollMonth || monIso.slice(0, 7)).slice(0, 7);

    const wb = XLSX.utils.book_new();

    // Sheet 1: Weekly Timesheet Hours
    const ts = (global.HoursRules && typeof global.HoursRules.calculateWeeklyTimesheet === 'function')
      ? global.HoursRules.calculateWeeklyTimesheet(monIso, 'ALL')
      : { weekStart: monIso, weekEnd: PayrollStore.addDaysISO(monIso, 6), rows: [] };
    const hrsAoa = [
      [`${meta.name} — Weekly Timesheet Hours (${ts.weekStart} to ${ts.weekEnd})`],
      [],
      ['Pilot #', 'Employee Name', 'Department', 'P&L Group', 'Normal Hrs', 'OT 1.5x', 'Sunday 1.5x', 'Public Holiday 2.0x', 'Total Paid Hrs', 'Taxi Trips']
    ];
    ts.rows.forEach(r => {
      const rowNum = hrsAoa.length + 1;
      hrsAoa.push([
        r.emp.pilotNumber,
        r.emp.fullName,
        PayrollStore.getDeptLabel(r.emp.dept),
        PayrollStore.getPnlDeptGroup(r.emp.dept),
        r.normalHours,
        r.otHours,
        r.sunHours,
        r.phHours,
        { f: `ROUND(SUM(E${rowNum}:H${rowNum}),2)` },
        r.taxiTrips
      ]);
    });
    if (ts.rows.length > 0) {
      const endR = hrsAoa.length;
      hrsAoa.push([
        'TOTAL', '', '', '',
        { f: `ROUND(SUM(E4:E${endR}),2)` },
        { f: `ROUND(SUM(F4:F${endR}),2)` },
        { f: `ROUND(SUM(G4:G${endR}),2)` },
        { f: `ROUND(SUM(H4:H${endR}),2)` },
        { f: `ROUND(SUM(I4:I${endR}),2)` },
        { f: `SUM(J4:J${endR})` }
      ]);
    }
    const wsHrs = XLSX.utils.aoa_to_sheet(hrsAoa);
    XLSX.utils.book_append_sheet(wb, wsHrs, 'Weekly_Hours');

    // Sheet 2: Weekly Wages
    const wk = computeWeeklyPayroll(monIso);
    const wkAoa = [
      [`${meta.name} — Weekly Wage Run (${wk.weekStart} to ${wk.weekEnd})`],
      [],
      ['Pilot #', 'Employee Name', 'Department', 'Base Pay', 'OT/Sun/PH', 'Night Taxi', 'Meals', 'Bonus', 'Gross Pay', 'UIF 1%', 'Uniform', 'Loan', 'Breakage', 'Other Ded', 'Net Pay', 'Cash 10%', 'Bank EFT 90%']
    ];
    wk.rows.forEach(r => {
      const rn = wkAoa.length + 1;
      wkAoa.push([
        r.emp.pilotNumber,
        r.emp.fullName,
        PayrollStore.getDeptLabel(r.emp.dept),
        r.basePay,
        r.premiumPay,
        r.taxiAmount,
        r.mealAllowance,
        r.bonus,
        { f: `ROUND(SUM(D${rn}:H${rn}),2)` },
        r.uifEmp,
        r.uniformDed,
        r.loanDed,
        r.breakageDed,
        r.otherDed,
        { f: `ROUND(I${rn}-SUM(J${rn}:N${rn}),2)` },
        { f: `ROUND(O${rn}*0.1,2)` },
        { f: `ROUND(O${rn}-P${rn},2)` }
      ]);
    });
    if (wk.rows.length > 0) {
      const endR = wkAoa.length;
      wkAoa.push([
        'TOTAL', '', '',
        { f: `ROUND(SUM(D4:D${endR}),2)` },
        { f: `ROUND(SUM(E4:E${endR}),2)` },
        { f: `ROUND(SUM(F4:F${endR}),2)` },
        { f: `ROUND(SUM(G4:G${endR}),2)` },
        { f: `ROUND(SUM(H4:H${endR}),2)` },
        { f: `ROUND(SUM(I4:I${endR}),2)` },
        { f: `ROUND(SUM(J4:J${endR}),2)` },
        { f: `ROUND(SUM(K4:K${endR}),2)` },
        { f: `ROUND(SUM(L4:L${endR}),2)` },
        { f: `ROUND(SUM(M4:M${endR}),2)` },
        { f: `ROUND(SUM(N4:N${endR}),2)` },
        { f: `ROUND(SUM(O4:O${endR}),2)` },
        { f: `ROUND(SUM(P4:P${endR}),2)` },
        { f: `ROUND(SUM(Q4:Q${endR}),2)` }
      ]);
    }
    const wsWk = XLSX.utils.aoa_to_sheet(wkAoa);
    XLSX.utils.book_append_sheet(wb, wsWk, 'Weekly_Wages');

    // Sheet 3: Monthly Salaries
    const mo = computeMonthlyPayroll(targetMonth);
    const moAoa = [
      [`${meta.name} — Monthly Salaries & PAYE (${mo.monthStr} | Pay Date: ${mo.payDate})`],
      [],
      ['Pilot #', 'Employee Name', 'Department', 'Basic Salary', 'Meals', 'Incentive', 'Gross Salary', 'SARS PAYE', 'UIF 1%', 'Uniform', 'Loan', 'Other Ded', 'Net Bank EFT']
    ];
    mo.rows.forEach(r => {
      const rn = moAoa.length + 1;
      moAoa.push([
        r.emp.pilotNumber,
        r.emp.fullName,
        PayrollStore.getDeptLabel(r.emp.dept),
        r.basicSalary,
        r.mealAllowance,
        r.incentive,
        { f: `ROUND(SUM(D${rn}:F${rn}),2)` },
        r.paye,
        r.uifEmp,
        r.uniformDed,
        r.loanDed,
        r.otherDed,
        { f: `ROUND(G${rn}-SUM(H${rn}:L${rn}),2)` }
      ]);
    });
    if (mo.rows.length > 0) {
      const endR = moAoa.length;
      moAoa.push([
        'TOTAL', '', '',
        { f: `ROUND(SUM(D4:D${endR}),2)` },
        { f: `ROUND(SUM(E4:E${endR}),2)` },
        { f: `ROUND(SUM(F4:F${endR}),2)` },
        { f: `ROUND(SUM(G4:G${endR}),2)` },
        { f: `ROUND(SUM(H4:H${endR}),2)` },
        { f: `ROUND(SUM(I4:I${endR}),2)` },
        { f: `ROUND(SUM(J4:J${endR}),2)` },
        { f: `ROUND(SUM(K4:K${endR}),2)` },
        { f: `ROUND(SUM(L4:L${endR}),2)` },
        { f: `ROUND(SUM(M4:M${endR}),2)` }
      ]);
    }
    const wsMo = XLSX.utils.aoa_to_sheet(moAoa);
    XLSX.utils.book_append_sheet(wb, wsMo, 'Monthly_Salaries');

    // Sheet 4: P&L Labour Journal (BOH, FOH & General)
    const wsPnl = buildPnLJournalWorksheet(targetMonth, meta);
    XLSX.utils.book_append_sheet(wb, wsPnl, 'PnL_Labour_Journal');

    const filename = `${meta.code}_Master_Payroll_Workbook_${targetMonth}.xlsx`;
    XLSX.writeFile(wb, filename);
    PayrollStore.showToast(`Exported ${filename} with live Excel formulas.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 4. BCEA Section 32 Printable / PDF Payslip Generator
   * -------------------------------------------------------------------------- */
  function buildPayslipCardHtml(item, type, meta) {
    const isWeekly = type === 'WEEKLY';
    const earningsRows = isWeekly
      ? [
          ['Normal Hours Pay', `${item.hours.normalHours.toFixed(2)} hrs`, PayrollStore.formatZar(item.basePay)],
          ['Overtime (1.5x)', `${item.hours.otHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(item.hours.otHours * item.emp.rate * 1.5))],
          ['Sunday Pay (1.5x)', `${item.hours.sunHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(item.hours.sunHours * item.emp.rate * 1.5))],
          ['Public Holiday (2.0x)', `${item.hours.phHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(item.hours.phHours * item.emp.rate * 2.0))],
          ['Night Shift Taxi Allowance', `${item.hours.taxiTrips} trip(s)`, PayrollStore.formatZar(item.taxiAmount)],
          ['Staff Meal Allowance', '-', PayrollStore.formatZar(item.mealAllowance)],
          ['Performance Bonus', '-', PayrollStore.formatZar(item.bonus)]
        ]
      : [
          ['Basic Monthly Salary', `${item.hours.totalHours.toFixed(2)} POS hrs`, PayrollStore.formatZar(item.basicSalary)],
          ['Monthly Meal Allowance', '-', PayrollStore.formatZar(item.mealAllowance)],
          ['Monthly Incentive / Bonus', '-', PayrollStore.formatZar(item.incentive)]
        ];

    const deductionRows = [];
    if (!isWeekly) deductionRows.push(['SARS PAYE Income Tax', PayrollStore.formatZar(item.paye)]);
    deductionRows.push(['UIF Employee Contribution (1%)', PayrollStore.formatZar(item.uifEmp)]);
    if (item.uniformDed > 0) deductionRows.push([`Uniform Installment${item.uniformNote ? ` (${item.uniformNote})` : ''}`, PayrollStore.formatZar(item.uniformDed)]);
    if (item.loanDed > 0) deductionRows.push([`Staff Loan / Advance${item.loanNote ? ` (${item.loanNote})` : ''}`, PayrollStore.formatZar(item.loanDed)]);
    if (item.breakageDed > 0) deductionRows.push([`Breakage / Shortage${item.breakageNote ? ` (${item.breakageNote})` : ''}`, PayrollStore.formatZar(item.breakageDed)]);
    if (item.otherDed > 0) deductionRows.push(['Other Authorized Deduction', PayrollStore.formatZar(item.otherDed)]);

    const payoutNote = isWeekly
      ? `10% Cash Draw: ${PayrollStore.formatZar(item.cash10)}  |  90% Bank EFT: ${PayrollStore.formatZar(item.bank90)}`
      : `Bank EFT: ${PayrollStore.formatZar(item.netPay)} (${item.emp.bankName || 'Bank'} ${item.emp.bankAccount || ''})`;

    return `
      <div class="payslip-card bg-white border border-slate-300 rounded-lg p-4 text-xs text-slate-800 shadow-xs">
        <div class="flex flex-wrap justify-between items-start border-b border-slate-300 pb-2.5 mb-3 gap-2">
          <div>
            <div class="text-sm font-bold text-slate-900">${PayrollStore.escapeHtml(meta.name)}</div>
            <div class="text-[11px] text-slate-500">${PayrollStore.escapeHtml(meta.location || 'South Africa')} &bull; BCEA Section 32 Itemized Payslip</div>
          </div>
          <div class="text-right">
            <div class="font-bold text-slate-900">${isWeekly ? 'WEEKLY WAGE PAYSLIP' : 'MONTHLY SALARY PAYSLIP'}</div>
            <div class="text-[11px] font-mono text-slate-600">Period: ${PayrollStore.escapeHtml(item.periodStart)} to ${PayrollStore.escapeHtml(item.periodEnd)}</div>
            <div class="text-[11px] font-mono text-slate-600">Pay Date: ${PayrollStore.escapeHtml(item.payDate)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded p-2 mb-3 text-[11px]">
          <div><span class="text-slate-500">Employee:</span> <strong>${PayrollStore.escapeHtml(item.emp.fullName)}</strong></div>
          <div><span class="text-slate-500">Pilot #:</span> <strong class="font-mono">${PayrollStore.escapeHtml(item.emp.pilotNumber || '-')}</strong></div>
          <div><span class="text-slate-500">ID / Passport:</span> <strong class="font-mono">${PayrollStore.escapeHtml(item.emp.idNumber || '-')}</strong></div>
          <div><span class="text-slate-500">Department:</span> <strong>${PayrollStore.escapeHtml(PayrollStore.getDeptLabel(item.emp.dept))}</strong></div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="border border-slate-200 rounded overflow-hidden">
            <div class="bg-[#DCE7F2] px-2.5 py-1 font-bold text-slate-800">EARNINGS</div>
            <table class="w-full text-[11px]">
              <tbody class="divide-y divide-slate-100">
                ${earningsRows.map(er => `<tr><td class="px-2.5 py-1">${PayrollStore.escapeHtml(er[0])}</td><td class="px-2 py-1 text-right font-mono text-slate-500">${PayrollStore.escapeHtml(er[1])}</td><td class="px-2.5 py-1 text-right font-mono font-semibold">${PayrollStore.escapeHtml(er[2])}</td></tr>`).join('')}
              </tbody>
              <tfoot class="bg-slate-50 font-bold border-t border-slate-200">
                <tr><td colspan="2" class="px-2.5 py-1.5">GROSS REMUNERATION</td><td class="px-2.5 py-1.5 text-right font-mono">${PayrollStore.formatZar(item.gross)}</td></tr>
              </tfoot>
            </table>
          </div>

          <div class="border border-slate-200 rounded overflow-hidden flex flex-col justify-between">
            <div>
              <div class="bg-[#FBEAEA] px-2.5 py-1 font-bold text-[#7F2D2D]">DEDUCTIONS</div>
              <table class="w-full text-[11px]">
                <tbody class="divide-y divide-slate-100">
                  ${deductionRows.map(dr => `<tr><td class="px-2.5 py-1">${PayrollStore.escapeHtml(dr[0])}</td><td class="px-2.5 py-1 text-right font-mono font-semibold text-[#7F2D2D]">${PayrollStore.escapeHtml(dr[1])}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
            <div class="bg-slate-50 font-bold border-t border-slate-200 px-2.5 py-1.5 flex justify-between text-[11px]">
              <span>TOTAL DEDUCTIONS</span>
              <span class="font-mono text-[#7F2D2D]">${PayrollStore.formatZar(item.totalDeductions)}</span>
            </div>
          </div>
        </div>

        <div class="mt-3 bg-[#E5F3EC] border border-[#BFE0CF] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div class="text-[11px] text-[#1E523A] font-semibold">${PayrollStore.escapeHtml(payoutNote)}</div>
          <div class="text-sm font-bold font-mono text-[#1E523A]">NET PAY: ${PayrollStore.formatZar(item.netPay)}</div>
        </div>
      </div>
    `;
  }

  function openBatchPayslips(type, singleEmpId) {
    const modal = document.getElementById('payslipPrintModal');
    const area = document.getElementById('payslipPrintArea');
    if (!modal || !area) return;

    const meta = PayrollStore.getActiveStoreMeta();
    const run = type === 'MONTHLY' ? computeMonthlyPayroll() : computeWeeklyPayroll();
    const list = singleEmpId ? run.rows.filter(r => r.emp.id === singleEmpId) : run.rows;

    if (list.length === 0) {
      PayrollStore.showToast('No payslip records available for the selected period.', 'warning');
      return;
    }

    area.innerHTML = list.map(item => buildPayslipCardHtml(item, type, meta)).join('');
    modal.classList.remove('hidden');
  }

  function openSinglePayslip(type, empId) {
    openBatchPayslips(type, empId);
  }

  function initExportsPayslips() {
    document.getElementById('btnExportOpenHRWeekly')?.addEventListener('click', exportOpenHRWeekly);
    document.getElementById('btnExportOpenHRMonthly')?.addEventListener('click', exportOpenHRMonthly);
    document.getElementById('btnExportUIFBulk')?.addEventListener('click', exportUIFBulk);
    document.getElementById('btnExportPnLJournal')?.addEventListener('click', exportPnLJournal);
    document.getElementById('btnExportFullWorkbook')?.addEventListener('click', exportFullWorkbook);

    document.getElementById('btnExportPrintWeeklySlips')?.addEventListener('click', () => openBatchPayslips('WEEKLY'));
    document.getElementById('btnExportPrintMonthlySlips')?.addEventListener('click', () => openBatchPayslips('MONTHLY'));

    document.getElementById('btnClosePayslipModal')?.addEventListener('click', () => {
      document.getElementById('payslipPrintModal')?.classList.add('hidden');
    });

    window.addEventListener('openPayslip', evt => {
      const d = (evt && evt.detail) || {};
      if (d.empId) {
        openSinglePayslip(d.type || 'WEEKLY', d.empId);
      }
    });
  }

  const ExportsApi = {
    calculateMonthlyPAYE,
    computeWeeklyPayroll,
    computeMonthlyPayroll,
    exportOpenHRWeekly,
    exportOpenHRMonthly,
    exportUIFBulk,
    exportPnLJournal,
    exportFullWorkbook,
    openBatchPayslips,
    openSinglePayslip
  };

  global.ExportsPayslips = ExportsApi;
  global.PayslipExporter = ExportsApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExportsPayslips);
  } else {
    initExportsPayslips();
  }
})(window);
