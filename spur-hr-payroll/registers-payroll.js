/**
 * registers-payroll.js
 * Sabino Canyon Spur — Zero-Backend Hospitality Payroll & Register Engine
 *
 * Updates applied:
 * 1. Taxi Allowance: R10.00 per qualifying night shift (clock-out > 18:00 / 1080 mins,
 *    including post-midnight rollovers up to 01:00) for taxiEligible staff; excluded from
 *    the UIF-qualifying remuneration base and tracked cleanly alongside taxi recovery.
 * 2. UIF Calculation: 1% employee + 1% employer (2% total) on UIF-qualifying remuneration
 *    capped at R17,712.00/month (R177.12 max per side) and R4,087.38/week (R40.87 max per side),
 *    24-hour monthly minimum threshold, 189-hour monthly ordinary cap, and Sunday-end
 *    calendar month attribution for straddling Monday-Sunday weeks.
 * 3. Fixed-Rate Staff: Flat weekly/monthly rate payout bypassing hourly multiplication while
 *    retaining shift logs for attendance, taxi eligibility, and uFiling hours; start-date
 *    guards; period-aware uniform/loan installments; 25% BCEA Sec 34 breakage/shortage cap.
 */

(function (global) {
  'use strict';

  const STATUTORY = {
    UIF_RATE_EMP: 0.01,
    UIF_RATE_ER: 0.01,
    UIF_MONTHLY_CAP_GROSS: 17712.00,
    UIF_MONTHLY_CAP_CONTRIB: 177.12,
    UIF_WEEKLY_CAP_GROSS: 4087.38,   // R17,712 * 12 / 52
    UIF_WEEKLY_CAP_CONTRIB: 40.87,
    UIF_MIN_MONTHLY_HOURS: 24,
    MONTHLY_ORDINARY_HOURS_CAP: 189, // 45 hrs/week * 4.2 weeks
    WEEKLY_ORDINARY_HOURS_CAP: 45,
    SDL_RATE: 0.01,
    TAXI_NIGHT_ALLOWANCE: 10.00,
    TAXI_CUTOFF_MINS: 1080,          // 18:00 (6:00 PM)
    TAXI_ROLLOVER_MAX_MINS: 60,      // 01:00 AM next-day rollover ceiling
    BCEA_DEDUCTION_CAP_PCT: 0.25,
    TAX_YEAR: '2026/2027',
    REBATE_PRIMARY: 17820.00,
    REBATE_SECONDARY: 9765.00,
    REBATE_TERTIARY: 3249.00,
    TAX_BRACKETS: [
      { min: 0,       max: 245100,   base: 0,      rate: 0.18 },
      { min: 245100,  max: 383100,   base: 44118,  rate: 0.26 },
      { min: 383100,  max: 530200,   base: 79998,  rate: 0.31 },
      { min: 530200,  max: 695800,   base: 125599, rate: 0.36 },
      { min: 695800,  max: 887000,   base: 185215, rate: 0.39 },
      { min: 887000,  max: 1878600,  base: 259783, rate: 0.41 },
      { min: 1878600, max: Infinity, base: 666339, rate: 0.45 }
    ]
  };

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function parseISODate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const parts = dateStr.slice(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  }

  function formatISODate(dateObj) {
    if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) return '';
    const y = dateObj.getUTCFullYear();
    const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getMondayOfWeek(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return '';
    const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
    const diff = day === 0 ? -6 : 1 - day;
    dt.setUTCDate(dt.getUTCDate() + diff);
    return formatISODate(dt);
  }

  function getSundayOfWeek(dateStr) {
    const mon = parseISODate(getMondayOfWeek(dateStr));
    if (!mon) return '';
    mon.setUTCDate(mon.getUTCDate() + 6);
    return formatISODate(mon);
  }

  function getLastFridayOfMonth(yearMonth) {
    const [y, m] = yearMonth.split('-').map(Number);
    if (!y || !m) return null;
    const lastDay = new Date(Date.UTC(y, m, 0));
    const day = lastDay.getUTCDay();
    const offset = (day >= 5) ? (day - 5) : (day + 2);
    lastDay.setUTCDate(lastDay.getUTCDate() - offset);
    return lastDay;
  }

  function getAgeFromSAID(idNumber, referenceDate) {
    const clean = String(idNumber || '').replace(/\D/g, '');
    if (clean.length < 6) return 30;
    const yy = parseInt(clean.slice(0, 2), 10);
    const mm = parseInt(clean.slice(2, 4), 10);
    const dd = parseInt(clean.slice(4, 6), 10);
    const ref = referenceDate instanceof Date ? referenceDate : new Date();
    const refYear = ref.getUTCFullYear();
    const currentTwoDigit = refYear % 100;
    const fullYear = yy <= currentTwoDigit ? (2000 + yy) : (1900 + yy);
    let age = refYear - fullYear;
    const refMonth = ref.getUTCMonth() + 1;
    const refDay = ref.getUTCDate();
    if (refMonth < mm || (refMonth === mm && refDay < dd)) {
      age -= 1;
    }
    return Math.max(0, age);
  }

  function calculateMonthlyPAYE(monthlyTaxableGross, idNumber, payDateObj) {
    const gross = Math.max(0, Number(monthlyTaxableGross) || 0);
    if (gross <= 0) return 0;

    const annualGross = gross * 12;
    let annualTax = 0;

    for (let i = 0; i < STATUTORY.TAX_BRACKETS.length; i++) {
      const b = STATUTORY.TAX_BRACKETS[i];
      if (annualGross > b.min) {
        const taxableInBracket = Math.min(annualGross, b.max) - b.min;
        annualTax = b.base + taxableInBracket * b.rate;
      } else {
        break;
      }
    }

    const age = getAgeFromSAID(idNumber, payDateObj);
    let rebate = STATUTORY.REBATE_PRIMARY;
    if (age >= 65) rebate += STATUTORY.REBATE_SECONDARY;
    if (age >= 75) rebate += STATUTORY.REBATE_TERTIARY;

    const netAnnualTax = Math.max(0, annualTax - rebate);
    return round2(netAnnualTax / 12);
  }

  function timeStrToMins(hhmm) {
    if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  }

  /**
   * Evaluates whether a shift qualifies for the R10 Night-Shift Taxi Allowance.
   * Qualifies when employee has taxiEligible === true and final clock-out is
   * strictly after 18:00 (1080 mins), including post-midnight rollovers <= 01:00 (60 mins).
   */
  function isShiftTaxiEligible(shift, emp) {
    if (!emp || !emp.taxiEligible) return false;
    if (!shift || shift.nsoFlag) return false;

    let outMins = typeof shift.outMins === 'number' ? shift.outMins : timeStrToMins(shift.timeOut);
    const inMins = typeof shift.inMins === 'number' ? shift.inMins : timeStrToMins(shift.timeIn);
    if (outMins === null) return false;

    if (inMins !== null && outMins < inMins && outMins <= STATUTORY.TAXI_ROLLOVER_MAX_MINS) {
      outMins += 1440;
    }

    return outMins > STATUTORY.TAXI_CUTOFF_MINS;
  }

  /**
   * Calculates capped UIF employee & employer contributions.
   * Excludes taxi reimbursement allowance from the UIF-qualifying remuneration base.
   */
  function calculateUIF(uifQualifyingGross, periodType, monthlyHoursWorked) {
    const base = Math.max(0, Number(uifQualifyingGross) || 0);
    if (base <= 0) {
      return { uifBase: 0, cappedBase: 0, employeeUIF: 0, employerUIF: 0, totalUIF: 0, exemptReason: 'NO_REMUNERATION' };
    }

    if (periodType === 'monthly' && typeof monthlyHoursWorked === 'number' && monthlyHoursWorked < STATUTORY.UIF_MIN_MONTHLY_HOURS) {
      return { uifBase: round2(base), cappedBase: 0, employeeUIF: 0, employerUIF: 0, totalUIF: 0, exemptReason: 'UNDER_24_HOURS' };
    }

    const capGross = periodType === 'weekly'
      ? STATUTORY.UIF_WEEKLY_CAP_GROSS
      : STATUTORY.UIF_MONTHLY_CAP_GROSS;

    const capContrib = periodType === 'weekly'
      ? STATUTORY.UIF_WEEKLY_CAP_CONTRIB
      : STATUTORY.UIF_MONTHLY_CAP_CONTRIB;

    const cappedBase = Math.min(base, capGross);
    const employeeUIF = Math.min(round2(cappedBase * STATUTORY.UIF_RATE_EMP), capContrib);
    const employerUIF = Math.min(round2(cappedBase * STATUTORY.UIF_RATE_ER), capContrib);

    return {
      uifBase: round2(base),
      cappedBase: round2(cappedBase),
      employeeUIF,
      employerUIF,
      totalUIF: round2(employeeUIF + employerUIF),
      exemptReason: null
    };
  }

  /**
   * Period-aware uniform and staff loan installment calculator.
   * Dynamically determines active installment number from issueDate/loanDate to periodEnd.
   */
  function calculatePeriodInstallments(items, periodEndStr, cadence) {
    const periodEnd = parseISODate(periodEndStr);
    if (!periodEnd || !Array.isArray(items)) return { total: 0, breakdown: [] };

    const msPerUnit = cadence === 'weekly' ? (7 * 86400000) : (30.4375 * 86400000);
    let total = 0;
    const breakdown = [];

    items.forEach(item => {
      if (!item || item.settled) return;
      const startDt = parseISODate(item.issueDate || item.loanDate || item.startDate);
      if (!startDt || periodEnd < startDt) return;

      const totalInstallments = Math.max(1, parseInt(item.installments || item.totalInstallments || 1, 10));
      const installmentAmt = round2(Number(item.installmentAmount) || (Number(item.totalAmount || 0) / totalInstallments));
      const elapsedUnits = Math.floor((periodEnd.getTime() - startDt.getTime()) / msPerUnit) + 1;

      if (elapsedUnits >= 1 && elapsedUnits <= totalInstallments && installmentAmt > 0) {
        total = round2(total + installmentAmt);
        breakdown.push({
          id: item.id || '',
          label: item.description || item.itemName || 'Installment',
          installmentNumber: elapsedUnits,
          totalInstallments,
          tag: `${elapsedUnits}/${totalInstallments}`,
          amount: installmentAmt
        });
      }
    });

    return { total, breakdown };
  }

  /**
   * Enforces BCEA Section 34 25% net-pay ceiling on breakage and till shortage deductions.
   */
  function applyBCEABreakageCap(breakageItems, preRegisterNetPay) {
    const availableNet = Math.max(0, Number(preRegisterNetPay) || 0);
    const maxDeductible = round2(availableNet * STATUTORY.BCEA_DEDUCTION_CAP_PCT);
    let remainingCap = maxDeductible;
    let deductedTotal = 0;
    let carriedForwardTotal = 0;
    const lines = [];

    (breakageItems || []).forEach(rec => {
      if (!rec || rec.settled || !rec.signedConsent) return;
      const owing = round2(Number(rec.balanceOwing ?? rec.amount) || 0);
      if (owing <= 0) return;

      const applied = Math.min(owing, remainingCap);
      const carried = round2(owing - applied);
      remainingCap = round2(remainingCap - applied);
      deductedTotal = round2(deductedTotal + applied);
      carriedForwardTotal = round2(carriedForwardTotal + carried);

      lines.push({
        id: rec.id || '',
        reason: rec.reason || 'Breakage / Shortage',
        requested: owing,
        deducted: applied,
        carriedForward: carried
      });
    });

    return {
      maxCap: maxDeductible,
      deductedTotal,
      carriedForwardTotal,
      lines
    };
  }

  function isFixedRateEmployee(emp) {
    const type = String(emp?.payType || emp?.wageType || '').toLowerCase();
    return Boolean(
      emp?.isFixedRate ||
      type === 'fixed' ||
      type === 'fixed_weekly' ||
      type === 'fixed_monthly' ||
      type === 'salaried'
    );
  }

  /**
   * Computes a single employee's weekly pay run (Monday to Sunday).
   */
  function calculateWeeklyEmployeePay(emp, weekShifts, registers, weekStartStr) {
    const wkStart = getMondayOfWeek(weekStartStr);
    const wkEnd = getSundayOfWeek(wkStart);
    const shifts = Array.isArray(weekShifts) ? weekShifts : [];

    // Aggregate exact minutes from valid shifts
    let totalMins = 0;
    let sundayMins = 0;
    let holidayMins = 0;
    let taxiShiftCount = 0;

    shifts.forEach(s => {
      if (!s || s.nsoFlag) return;
      const mins = Math.max(0, Math.round(Number(s.finalMins ?? (Number(s.payableHours || 0) * 60))));
      totalMins += mins;

      const dt = parseISODate(s.date);
      if (s.isPublicHoliday) {
        holidayMins += mins;
      } else if (dt && dt.getUTCDay() === 0) {
        sundayMins += mins;
      }

      if (isShiftTaxiEligible(s, emp)) {
        taxiShiftCount += 1;
      }
    });

    const totalHours = round2(totalMins / 60);
    const sundayHours = round2(sundayMins / 60);
    const holidayHours = round2(holidayMins / 60);
    const regularAndOtMins = Math.max(0, totalMins - sundayMins - holidayMins);
    const ordinaryCapMins = STATUTORY.WEEKLY_ORDINARY_HOURS_CAP * 60;
    const ordinaryHours = round2(Math.min(regularAndOtMins, ordinaryCapMins) / 60);
    const overtimeHours = round2(Math.max(0, regularAndOtMins - ordinaryCapMins) / 60);

    // Start-date guard: skip fixed-weekly staff before startDate if 0 hours logged
    const fixed = isFixedRateEmployee(emp);
    if (fixed && emp.startDate && wkEnd < emp.startDate && totalMins === 0) {
      return null;
    }

    let ordinaryPay = 0;
    let overtimePay = 0;
    let sundayPay = 0;
    let holidayPay = 0;
    let fixedBasePay = 0;

    if (fixed) {
      // Fixed-rate staff receive flat weekly rate (or monthly / 4.3333 if configured monthly on weekly sheet)
      const weeklyFlat = Number(emp.fixedWeeklyRate) > 0
        ? Number(emp.fixedWeeklyRate)
        : (Number(emp.fixedMonthlySalary || emp.baseRate || 0) / 4.333333);
      fixedBasePay = round2(weeklyFlat);
    } else {
      const rate = Math.max(0, Number(emp.hourlyRate || emp.baseRate) || 0);
      ordinaryPay = round2(ordinaryHours * rate);
      overtimePay = round2(overtimeHours * rate * 1.5);
      sundayPay = round2(sundayHours * rate * 1.5);
      holidayPay = round2(holidayHours * rate * 2.0);
    }

    const bonusPay = round2(Number(registers?.bonuses?.[emp.id]) || 0);
    const taxiAllowance = round2(taxiShiftCount * STATUTORY.TAXI_NIGHT_ALLOWANCE);

    // UIF-qualifying gross excludes the R10 non-remuneration taxi reimbursement
    const uifQualifyingGross = round2(fixedBasePay + ordinaryPay + overtimePay + sundayPay + holidayPay + bonusPay);
    const totalGrossEarnings = round2(uifQualifyingGross + taxiAllowance);

    const uif = calculateUIF(uifQualifyingGross, 'weekly', totalHours);

    // Taxi recovery/advance deduction handled post-UIF to match Excel columns
    const taxiRecovery = round2(Number(registers?.taxiRecoveries?.[emp.id]) || 0);

    const uniformDed = calculatePeriodInstallments(registers?.uniforms?.[emp.id], wkEnd, 'weekly');
    const loanDed = calculatePeriodInstallments(registers?.loans?.[emp.id], wkEnd, 'weekly');

    const preRegisterNet = round2(
      totalGrossEarnings - uif.employeeUIF - taxiRecovery - uniformDed.total - loanDed.total
    );

    const breakage = applyBCEABreakageCap(registers?.breakages?.[emp.id], preRegisterNet);
    const totalDeductions = round2(
      uif.employeeUIF + taxiRecovery + uniformDed.total + loanDed.total + breakage.deductedTotal
    );
    const netPay = round2(Math.max(0, totalGrossEarnings - totalDeductions));

    return {
      employeeId: emp.id,
      employeeName: emp.name,
      department: emp.department || 'FOH',
      isFixedRate: fixed,
      weekStart: wkStart,
      weekEnd: wkEnd,
      sundayMonthKey: wkEnd.slice(0, 7),
      hours: {
        ordinary: ordinaryHours,
        overtime: overtimeHours,
        sunday: sundayHours,
        holiday: holidayHours,
        total: totalHours
      },
      earnings: {
        fixedBasePay,
        ordinaryPay,
        overtimePay,
        sundayPay,
        holidayPay,
        bonusPay,
        taxiShiftCount,
        taxiAllowance,
        uifQualifyingGross,
        totalGrossEarnings
      },
      deductions: {
        employeeUIF: uif.employeeUIF,
        employerUIF: uif.employerUIF,
        taxiRecovery,
        uniformInstallments: uniformDed,
        loanInstallments: loanDed,
        breakageCap: breakage,
        totalDeductions
      },
      netPay
    };
  }

  /**
   * Computes monthly payroll summary & uFiling declaration data for a target YYYY-MM month.
   * Attributes weekly runs strictly by Sunday period-end date (wkEnd.slice(0, 7) === targetMonth)
   * so straddling weeks reconcile 1-to-1 with declared uFiling hours.
   */
  function calculateMonthlyPayroll(employees, allWeeklyRuns, monthlyOverrides, targetMonth) {
    const payDate = getLastFridayOfMonth(targetMonth);
    const monthEndStr = payDate ? formatISODate(new Date(Date.UTC(payDate.getUTCFullYear(), payDate.getUTCMonth() + 1, 0))) : `${targetMonth}-28`;
    const list = Array.isArray(employees) ? employees : [];
    const runs = Array.isArray(allWeeklyRuns) ? allWeeklyRuns : [];
    const overrides = monthlyOverrides || {};

    return list.map(emp => {
      const empWeeklyRuns = runs.filter(
        r => r && r.employeeId === emp.id && (r.sundayMonthKey || getSundayOfWeek(r.weekStart).slice(0, 7)) === targetMonth
      );

      const rawWeeklyHours = round2(empWeeklyRuns.reduce((sum, r) => sum + (r.hours?.total || 0), 0));
      const cappedMonthlyOrdinaryHours = round2(Math.min(rawWeeklyHours, STATUTORY.MONTHLY_ORDINARY_HOURS_CAP));
      const monthlyOvertimeHours = round2(Math.max(0, rawWeeklyHours - STATUTORY.MONTHLY_ORDINARY_HOURS_CAP));

      const isMonthlySalaried = String(emp.payType || '').toLowerCase() === 'fixed_monthly' || String(emp.payType || '').toLowerCase() === 'salaried';
      const ov = overrides[emp.id] || {};

      // Start-date guard for monthly salaried staff
      if (isMonthlySalaried && emp.startDate && monthEndStr < emp.startDate && rawWeeklyHours === 0) {
        return null;
      }

      // Blank meal override reverts to employee profile default; explicit 0 stays 0
      const hasMealOverride = ov.mealAllowance !== undefined && ov.mealAllowance !== '' && ov.mealAllowance !== null;
      const mealAllowance = round2(hasMealOverride ? Number(ov.mealAllowance) : Number(emp.defaultMealAllowance || 0));

      let uifQualifyingGross = 0;
      let taxiAllowance = 0;
      let weeklyUIFAlreadyDeducted = 0;

      if (isMonthlySalaried) {
        const baseSalary = round2(Number(emp.fixedMonthlySalary || emp.baseRate || 0));
        const monthlyBonus = round2(Number(ov.bonus || 0));
        uifQualifyingGross = round2(baseSalary + mealAllowance + monthlyBonus);
        taxiAllowance = round2(Number(ov.taxiAllowance || 0));
      } else {
        uifQualifyingGross = round2(
          empWeeklyRuns.reduce((sum, r) => sum + (r.earnings?.uifQualifyingGross || 0), 0) + mealAllowance
        );
        taxiAllowance = round2(
          empWeeklyRuns.reduce((sum, r) => sum + (r.earnings?.taxiAllowance || 0), 0)
        );
        weeklyUIFAlreadyDeducted = round2(
          empWeeklyRuns.reduce((sum, r) => sum + (r.deductions?.employeeUIF || 0), 0)
        );
      }

      const declaredHours = isMonthlySalaried
        ? (rawWeeklyHours > 0 ? rawWeeklyHours : STATUTORY.MONTHLY_ORDINARY_HOURS_CAP)
        : rawWeeklyHours;

      const uif = calculateUIF(uifQualifyingGross, 'monthly', declaredHours);
      const paye = calculateMonthlyPAYE(uifQualifyingGross, emp.idNumber, payDate);
      const sdl = round2(uifQualifyingGross * STATUTORY.SDL_RATE);

      const monthlyUniform = calculatePeriodInstallments(ov.uniforms, monthEndStr, 'monthly');
      const monthlyLoan = calculatePeriodInstallments(ov.loans, monthEndStr, 'monthly');

      const employeeUIFDue = isMonthlySalaried ? uif.employeeUIF : weeklyUIFAlreadyDeducted;
      const employerUIFDue = isMonthlySalaried ? uif.employerUIF : round2(
        empWeeklyRuns.reduce((sum, r) => sum + (r.deductions?.employerUIF || 0), 0)
      );

      const totalGross = round2(uifQualifyingGross + taxiAllowance);
      const totalDeductions = round2(employeeUIFDue + paye + monthlyUniform.total + monthlyLoan.total);
      const netPay = round2(Math.max(0, totalGross - totalDeductions));

      return {
        employeeId: emp.id,
        idNumber: emp.idNumber || '',
        employeeName: emp.name,
        department: emp.department || 'FOH',
        isFixedRate: isFixedRateEmployee(emp),
        targetMonth,
        declaredHours,
        cappedMonthlyOrdinaryHours,
        monthlyOvertimeHours,
        uifQualifyingGross,
        taxiAllowance,
        totalGross,
        employeeUIF: employeeUIFDue,
        employerUIF: employerUIFDue,
        totalUIF: round2(employeeUIFDue + employerUIFDue),
        uifExemptReason: uif.exemptReason,
        paye,
        sdl,
        monthlyUniform,
        monthlyLoan,
        totalDeductions,
        netPay
      };
    }).filter(Boolean);
  }

  const PayrollEngine = {
    STATUTORY,
    getMondayOfWeek,
    getSundayOfWeek,
    getLastFridayOfMonth,
    getAgeFromSAID,
    calculateMonthlyPAYE,
    isShiftTaxiEligible,
    calculateUIF,
    calculatePeriodInstallments,
    applyBCEABreakageCap,
    isFixedRateEmployee,
    calculateWeeklyEmployeePay,
    calculateMonthlyPayroll
  };

  global.PayrollEngine = PayrollEngine;
  global.RegistersPayroll = PayrollEngine;
})(window);
