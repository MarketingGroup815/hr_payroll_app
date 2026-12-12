/* ============================================================================
 * exports-payslips.js
 * BCEA Section 32 Printable Payslips (Weekly & Monthly), Formula-Preserving
 * xlsx-js-style Excel Workbooks & P&L Journals, Dept of Labour uFiling CSV &
 * openHR Bulk CSV Exporters
 * ============================================================================ */

(function (global) {
  'use strict';

  function round2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function csvEscape(val) {
    const str = String(val == null ? '' : val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  /* --------------------------------------------------------------------------
   * 1. BCEA Section 32 Printable Payslip Generator
   * -------------------------------------------------------------------------- */
  function buildBceaPayslipCardHtml(line, storeMeta) {
    const emp = line.employee;
    const isWeekly = line.periodType === 'WEEKLY';
    const periodLabel = isWeekly
      ? `${line.weekStart} to ${line.weekEnd}`
      : `${line.monthStartISO} to ${line.monthEndISO}`;
    const payDateLabel = isWeekly ? line.weekEnd : line.payday.dateStr;

    const earningsRows = [];
    if (isWeekly) {
      if (line.payType === 'WEEKLY_FIXED') {
        earningsRows.push(['Basic Weekly Fixed Wage', `${line.normalHours.toFixed(2)} hrs`, PayrollStore.formatZar(line.baseRate), PayrollStore.formatZar(line.normalPay)]);
      } else {
        earningsRows.push(['Ordinary Hours Worked', `${line.normalHours.toFixed(2)} hrs`, PayrollStore.formatZar(line.rate), PayrollStore.formatZar(line.normalPay)]);
      }
      if (line.overtimeHours > 0) {
        earningsRows.push(['Overtime (1.5x)', `${line.overtimeHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(line.rate * 1.5)), PayrollStore.formatZar(line.overtimePay)]);
      }
      if (line.sundayHours > 0) {
        earningsRows.push(['Sunday Hours (1.5x)', `${line.sundayHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(line.rate * 1.5)), PayrollStore.formatZar(line.sundayPay)]);
      }
      if (line.mealAllowance > 0) {
        earningsRows.push(['Meal Allowance', '-', '-', PayrollStore.formatZar(line.mealAllowance)]);
      }
      if (line.bonus > 0) {
        earningsRows.push(['Bonus / Incentive', '-', '-', PayrollStore.formatZar(line.bonus)]);
      }
      if (line.taxiAllowance > 0) {
        earningsRows.push(['Night-Shift Taxi Reimbursement (>18:00)', `${line.taxiTrips} shift(s)`, 'R 10.00', PayrollStore.formatZar(line.taxiAllowance)]);
      }
    } else {
      earningsRows.push(['Basic Monthly Salary', '1.00 mo', PayrollStore.formatZar(line.basicSalary), PayrollStore.formatZar(line.basicSalary)]);
      if (line.mealAllowance > 0) {
        earningsRows.push(['Daily Meal Allowance', `${line.daysWorked} day(s)`, PayrollStore.formatZar(emp.dailyMealAllowance), PayrollStore.formatZar(line.mealAllowance)]);
      }
      if (line.bonus > 0) {
        earningsRows.push(['Bonus / Commission', '-', '-', PayrollStore.formatZar(line.bonus)]);
      }
    }

    const deductionRows = [];
    if (!isWeekly && line.paye > 0) {
      deductionRows.push(['SARS PAYE (Income Tax)', PayrollStore.formatZar(line.paye)]);
    }
    deductionRows.push([
      emp.uifExempt ? 'UIF Employee (Exempt)' : 'UIF Employee Contribution (1%)',
      PayrollStore.formatZar(line.uifEmployee)
    ]);

    if (isWeekly && line.uniformItems && line.uniformItems.length > 0) {
      line.uniformItems.forEach(u => {
        deductionRows.push([`Uniform Deduction: ${u.label}`, PayrollStore.formatZar(u.amount)]);
      });
    }
    if (line.loanItems && line.loanItems.length > 0) {
      line.loanItems.forEach(ln => {
        deductionRows.push([`Staff Loan Repayment: ${ln.label}`, PayrollStore.formatZar(ln.amount)]);
      });
    }
    if (line.breakageDeduction > 0) {
      deductionRows.push([
        `Breakage / Shortage Recovery (BCEA Sec. 34${line.breakageCapped ? ' - 25% Cap' : ''})`,
        PayrollStore.formatZar(line.breakageDeduction)
      ]);
    }
    if (line.otherDeduction > 0) {
      deductionRows.push([
        line.adjustmentNote ? `Other Deduction (${line.adjustmentNote})` : 'Other Authorized Deduction',
        PayrollStore.formatZar(line.otherDeduction)
      ]);
    }

    const grossDisplay = isWeekly ? round2(line.grossWage + line.taxiAllowance) : line.grossSalary;

    return `
      <div class="payslip-card text-xs text-slate-900 font-sans">
        <div class="flex justify-between items-start border-b border-slate-400 pb-2 mb-2">
          <div>
            <div class="text-sm font-bold uppercase tracking-wide">${PayrollStore.escapeHtml(storeMeta.name)}</div>
            <div class="text-[11px] text-slate-600">${PayrollStore.escapeHtml(storeMeta.location)} &bull; BCEA Section 32 Itemized Payslip</div>
          </div>
          <div class="text-right">
            <div class="font-bold">Pay Period: ${PayrollStore.escapeHtml(periodLabel)}</div>
            <div class="text-[11px] text-slate-600">Pay Date: ${PayrollStore.escapeHtml(payDateLabel)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-4 mb-3 text-[11px] bg-slate-50 p-2 border border-slate-200">
          <div>
            <div><strong>Employee:</strong> ${PayrollStore.escapeHtml(emp.fullName)} ${emp.pilotNumber ? `(POS #${PayrollStore.escapeHtml(emp.pilotNumber)})` : ''}</div>
            <div><strong>ID / Passport:</strong> ${PayrollStore.escapeHtml(emp.idNumber || '-')}</div>
            <div><strong>Department / Role:</strong> ${PayrollStore.escapeHtml(emp.dept)}${emp.role ? ` - ${PayrollStore.escapeHtml(emp.role)}` : ''}</div>
          </div>
          <div>
            <div><strong>Tax Ref #:</strong> ${PayrollStore.escapeHtml(emp.taxNumber || 'N/A')}</div>
            <div><strong>Bank:</strong> ${PayrollStore.escapeHtml(emp.bankName || 'N/A')} ${emp.branchCode ? `(${PayrollStore.escapeHtml(emp.branchCode)})` : ''}</div>
            <div><strong>Account #:</strong> ${PayrollStore.escapeHtml(emp.bankAccount || 'N/A')}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-4">
          <div>
            <table class="w-full border-collapse border border-slate-300 text-[11px]">
              <thead>
                <tr class="bg-slate-100">
                  <th class="border border-slate-300 px-2 py-1 text-left">Earnings</th>
                  <th class="border border-slate-300 px-2 py-1 text-right">Qty</th>
                  <th class="border border-slate-300 px-2 py-1 text-right">Rate</th>
                  <th class="border border-slate-300 px-2 py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${earningsRows.map(r => `
                  <tr>
                    <td class="border border-slate-300 px-2 py-1">${PayrollStore.escapeHtml(r[0])}</td>
                    <td class="border border-slate-300 px-2 py-1 text-right">${PayrollStore.escapeHtml(r[1])}</td>
                    <td class="border border-slate-300 px-2 py-1 text-right">${PayrollStore.escapeHtml(r[2])}</td>
                    <td class="border border-slate-300 px-2 py-1 text-right font-medium">${PayrollStore.escapeHtml(r[3])}</td>
                  </tr>
                `).join('')}
                <tr class="bg-slate-50 font-bold">
                  <td colspan="3" class="border border-slate-300 px-2 py-1 text-right">Total Gross Earnings</td>
                  <td class="border border-slate-300 px-2 py-1 text-right">${PayrollStore.formatZar(grossDisplay)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <table class="w-full border-collapse border border-slate-300 text-[11px]">
              <thead>
                <tr class="bg-slate-100">
                  <th class="border border-slate-300 px-2 py-1 text-left">Deductions</th>
                  <th class="border border-slate-300 px-2 py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${deductionRows.map(r => `
                  <tr>
                    <td class="border border-slate-300 px-2 py-1">${PayrollStore.escapeHtml(r[0])}</td>
                    <td class="border border-slate-300 px-2 py-1 text-right font-medium">${PayrollStore.escapeHtml(r[1])}</td>
                  </tr>
                `).join('')}
                <tr class="bg-slate-50 font-bold">
                  <td class="border border-slate-300 px-2 py-1 text-right">Total Deductions</td>
                  <td class="border border-slate-300 px-2 py-1 text-right">${PayrollStore.formatZar(line.totalDeductions)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="flex justify-between items-center mt-2 pt-2 border-t border-slate-400">
          <div class="text-[10px] text-slate-600">
            Employer UIF Contribution (1%): <strong>${PayrollStore.formatZar(line.uifEmployer)}</strong> &bull; Total UIF (2%): <strong>${PayrollStore.formatZar(line.uifTotal)}</strong>
          </div>
          <div class="text-sm font-bold bg-slate-900 text-white px-3 py-1 rounded">
            NET PAY: ${PayrollStore.formatZar(line.netPay)}
          </div>
        </div>
      </div>
    `;
  }

  function printWeeklyPayslips(weekStartISO, singleEmpId) {
    const run = PayrollEngine.calculateWeeklyPayroll(weekStartISO || PayrollStore.getState().activeWeekStart);
    const targetLines = singleEmpId ? run.lines.filter(l => l.empId === singleEmpId) : run.lines;
    if (targetLines.length === 0) {
      PayrollStore.showToast('No weekly payslips available to print for this period.', 'warning');
      return;
    }
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const container = document.getElementById('printablePayslipContainer');
    if (!container) return;
    container.innerHTML = targetLines.map(l => buildBceaPayslipCardHtml(l, storeMeta)).join('');
    window.print();
  }

  function printMonthlyPayslips(monthStr, singleEmpId) {
    const run = PayrollEngine.calculateMonthlyPayroll(monthStr || PayrollStore.getState().activePayrollMonth);
    const targetLines = singleEmpId ? run.lines.filter(l => l.empId === singleEmpId) : run.lines;
    if (targetLines.length === 0) {
      PayrollStore.showToast('No monthly payslips available to print for this month.', 'warning');
      return;
    }
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const container = document.getElementById('printablePayslipContainer');
    if (!container) return;
    container.innerHTML = targetLines.map(l => buildBceaPayslipCardHtml(l, storeMeta)).join('');
    window.print();
  }

  /* --------------------------------------------------------------------------
   * 2. Formula-Preserving xlsx-js-style Excel Exporters
   * -------------------------------------------------------------------------- */
  function styleHeaderRow(ws, rowIdx, colCount) {
    for (let c = 0; c < colCount; c++) {
      const ref = XLSX.utils.encode_cell({ r: rowIdx, c });
      if (!ws[ref]) continue;
      ws[ref].s = {
        font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 10 },
        fill: { fgColor: { rgb: '1E293B' } },
        alignment: { horizontal: c >= 2 ? 'right' : 'left', vertical: 'center' }
      };
    }
  }

  function applyCurrencyFormat(ws, startRow, endRow, startCol, endCol, boldRow) {
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (!ws[ref]) continue;
        ws[ref].z = '#,##0.00';
        if (boldRow) {
          ws[ref].s = {
            font: { bold: true, sz: 10 },
            fill: { fgColor: { rgb: 'F1F5F9' } },
            border: { top: { style: 'thin', color: { rgb: '94A3B8' } }, bottom: { style: 'double', color: { rgb: '0F172A' } } }
          };
        }
      }
    }
  }

  function exportWeeklyExcel() {
    if (!window.XLSX) {
      PayrollStore.showToast('Excel library not loaded yet.', 'error');
      return;
    }
    const run = PayrollEngine.calculateWeeklyPayroll(PayrollStore.getState().activeWeekStart);
    if (run.lines.length === 0) {
      PayrollStore.showToast('No weekly wage data to export.', 'warning');
      return;
    }

    const storeMeta = PayrollStore.getActiveStoreMeta();
    const wb = XLSX.utils.book_new();

    // Sheet 1: Weekly Wage Register
    const aoa = [
      [`${storeMeta.name} — Weekly Wage Run (${run.weekStart} to ${run.weekEnd})`],
      [],
      ['Employee', 'Dept', 'Norm Hrs', 'OT Hrs', 'Sun Hrs', 'Rate (R)', 'Normal Pay', 'OT Pay (1.5x)', 'Sun Pay (1.5x)', 'Meal / Bonus', 'Gross Wage', 'Taxi Allow.', 'UIF (1%)', 'Uniform', 'Loan', 'Breakage / Other', 'Net Pay', 'Employer UIF (1%)', 'Total P&L Cost']
    ];

    run.lines.forEach((l, idx) => {
      const excelRow = idx + 4; // 1-indexed row in Excel
      const mealBonus = round2(l.mealAllowance + l.bonus);
      const brkOther = round2(l.breakageDeduction + l.otherDeduction);
      aoa.push([
        l.fullName,
        l.dept,
        l.normalHours,
        l.overtimeHours,
        l.sundayHours,
        l.rate,
        l.normalPay,
        l.overtimePay,
        l.sundayPay,
        mealBonus,
        { f: `ROUND(SUM(G${excelRow}:J${excelRow}),2)` },
        l.taxiAllowance,
        l.uifEmployee,
        l.uniformDeduction,
        l.loanDeduction,
        brkOther,
        { f: `ROUND(K${excelRow}+L${excelRow}-SUM(M${excelRow}:P${excelRow}),2)` },
        l.uifEmployer,
        { f: `ROUND(K${excelRow}+L${excelRow}+R${excelRow},2)` }
      ]);
    });

    const firstDataRow = 4;
    const lastDataRow = run.lines.length + 3;
    const totalExcelRow = lastDataRow + 1;

    aoa.push([
      'TOTAL',
      '',
      { f: `SUM(C${firstDataRow}:C${lastDataRow})` },
      { f: `SUM(D${firstDataRow}:D${lastDataRow})` },
      { f: `SUM(E${firstDataRow}:E${lastDataRow})` },
      '',
      { f: `SUM(G${firstDataRow}:G${lastDataRow})` },
      { f: `SUM(H${firstDataRow}:H${lastDataRow})` },
      { f: `SUM(I${firstDataRow}:I${lastDataRow})` },
      { f: `SUM(J${firstDataRow}:J${lastDataRow})` },
      { f: `SUM(K${firstDataRow}:K${lastDataRow})` },
      { f: `SUM(L${firstDataRow}:L${lastDataRow})` },
      { f: `SUM(M${firstDataRow}:M${lastDataRow})` },
      { f: `SUM(N${firstDataRow}:N${lastDataRow})` },
      { f: `SUM(O${firstDataRow}:O${lastDataRow})` },
      { f: `SUM(P${firstDataRow}:P${lastDataRow})` },
      { f: `SUM(Q${firstDataRow}:Q${lastDataRow})` },
      { f: `SUM(R${firstDataRow}:R${lastDataRow})` },
      { f: `SUM(S${firstDataRow}:S${lastDataRow})` }
    ]);

    const ws1 = XLSX.utils.aoa_to_sheet(aoa);
    ws1['!cols'] = [
      { wch: 24 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
      { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 11 },
      { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 15 }
    ];
    styleHeaderRow(ws1, 2, 19);
    applyCurrencyFormat(ws1, 3, totalExcelRow - 1, 5, 18, false);
    applyCurrencyFormat(ws1, totalExcelRow - 1, totalExcelRow - 1, 2, 18, true);
    XLSX.utils.book_append_sheet(wb, ws1, 'Weekly Wages');

    // Sheet 2: P&L Wage Journal (BOH vs FOH)
    const journalAoa = [
      [`${storeMeta.name} — Weekly P&L Wage Journal (${run.weekStart} to ${run.weekEnd})`],
      [],
      ['P&L Category', 'Allocation Rule', 'Total Cost (R)'],
      ['BOH Wages (Kitchen, Grill, Wash & Child Minders)', '100% BOH + 48% Split Managers', run.totals.bohCost],
      ['FOH Wages (Waiters, Bar & Host)', '100% FOH + 52% Split Managers', run.totals.fohCost],
      ['Total Weekly Payroll Expense (Incl. Taxi & 1% Er UIF)', 'Reconciles to Weekly Wages Sheet', { f: 'SUM(C4:C5)' }]
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(journalAoa);
    ws2['!cols'] = [{ wch: 46 }, { wch: 30 }, { wch: 18 }];
    styleHeaderRow(ws2, 2, 3);
    applyCurrencyFormat(ws2, 3, 4, 2, 2, false);
    applyCurrencyFormat(ws2, 5, 5, 2, 2, true);
    XLSX.utils.book_append_sheet(wb, ws2, 'P&L Wage Journal');

    XLSX.writeFile(wb, `${storeMeta.code}-Weekly-Wages-${run.weekStart}.xlsx`);
    PayrollStore.showToast('Weekly Excel & P&L Journal exported.', 'success');
  }

  function exportMonthlyMasterExcel() {
    if (!window.XLSX) {
      PayrollStore.showToast('Excel library not loaded yet.', 'error');
      return;
    }
    const monthStr = PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7);
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(monthStr);
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const weeksInMonth = PayrollStore.getWeeksForMonth(monthStr);
    const weeklyRuns = weeksInMonth.map(wk => PayrollEngine.calculateWeeklyPayroll(wk));

    const wb = XLSX.utils.book_new();

    // Sheet 1: Monthly Salaries
    const salAoa = [
      [`${storeMeta.name} — Monthly Salaries & SARS PAYE (${monthStr} | Payday: ${monthlyRun.payday.dateStr})`],
      [],
      ['Employee', 'SA ID', 'Age', 'Dept', 'Basic Salary', 'Meal Allow.', 'Bonus', 'Gross Salary', 'SARS PAYE', 'UIF (1%)', 'Loan / Ded.', 'Net Pay', 'Employer UIF (1%)', 'Total P&L Cost']
    ];

    monthlyRun.lines.forEach((l, idx) => {
      const r = idx + 4;
      const otherDed = round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction);
      salAoa.push([
        l.fullName,
        String(l.idNumber || ''),
        l.age != null ? l.age : '',
        l.dept,
        l.basicSalary,
        l.mealAllowance,
        l.bonus,
        { f: `ROUND(SUM(E${r}:G${r}),2)` },
        l.paye,
        l.uifEmployee,
        otherDed,
        { f: `ROUND(H${r}-SUM(I${r}:K${r}),2)` },
        l.uifEmployer,
        { f: `ROUND(H${r}+M${r},2)` }
      ]);
    });

    if (monthlyRun.lines.length > 0) {
      const firstR = 4;
      const lastR = monthlyRun.lines.length + 3;
      salAoa.push([
        'TOTAL', '', '', '',
        { f: `SUM(E${firstR}:E${lastR})` },
        { f: `SUM(F${firstR}:F${lastR})` },
        { f: `SUM(G${firstR}:G${lastR})` },
        { f: `SUM(H${firstR}:H${lastR})` },
        { f: `SUM(I${firstR}:I${lastR})` },
        { f: `SUM(J${firstR}:J${lastR})` },
        { f: `SUM(K${firstR}:K${lastR})` },
        { f: `SUM(L${firstR}:L${lastR})` },
        { f: `SUM(M${firstR}:M${lastR})` },
        { f: `SUM(N${firstR}:N${lastR})` }
      ]);
    }

    const wsSal = XLSX.utils.aoa_to_sheet(salAoa);
    wsSal['!cols'] = [
      { wch: 24 }, { wch: 16 }, { wch: 7 }, { wch: 15 }, { wch: 14 }, { wch: 12 },
      { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 15 }
    ];
    styleHeaderRow(wsSal, 2, 14);
    if (monthlyRun.lines.length > 0) {
      applyCurrencyFormat(wsSal, 3, monthlyRun.lines.length + 2, 4, 13, false);
      applyCurrencyFormat(wsSal, monthlyRun.lines.length + 3, monthlyRun.lines.length + 3, 4, 13, true);
    }
    XLSX.utils.book_append_sheet(wb, wsSal, 'Monthly Salaries');

    // Sheet 2: Weekly Runs Included in Month (Sunday Period-End Attribution)
    const wkSummaryAoa = [
      [`${storeMeta.name} — Weekly Wage Runs Attributed to ${monthStr} (by Sunday Period-End)`],
      [],
      ['Week Monday', 'Week Sunday', 'Total Hours', 'Gross Wages', 'Taxi Allow.', 'Employee UIF', 'Employer UIF', 'Net Paid', 'BOH P&L Cost', 'FOH P&L Cost', 'Total P&L Cost']
    ];
    weeklyRuns.forEach((wr, idx) => {
      const r = idx + 4;
      wkSummaryAoa.push([
        wr.weekStart,
        wr.weekEnd,
        wr.totals.totalHours,
        wr.totals.grossWage,
        wr.totals.taxiAllowance,
        wr.totals.uifEmployee,
        wr.totals.uifEmployer,
        wr.totals.netPay,
        wr.totals.bohCost,
        wr.totals.fohCost,
        { f: `ROUND(I${r}+J${r},2)` }
      ]);
    });
    if (weeklyRuns.length > 0) {
      const fR = 4;
      const lR = weeklyRuns.length + 3;
      wkSummaryAoa.push([
        'TOTAL WEEKLY', '',
        { f: `SUM(C${fR}:C${lR})` },
        { f: `SUM(D${fR}:D${lR})` },
        { f: `SUM(E${fR}:E${lR})` },
        { f: `SUM(F${fR}:F${lR})` },
        { f: `SUM(G${fR}:G${lR})` },
        { f: `SUM(H${fR}:H${lR})` },
        { f: `SUM(I${fR}:I${lR})` },
        { f: `SUM(J${fR}:J${lR})` },
        { f: `SUM(K${fR}:K${lR})` }
      ]);
    }
    const wsWk = XLSX.utils.aoa_to_sheet(wkSummaryAoa);
    wsWk['!cols'] = Array(11).fill({ wch: 15 });
    styleHeaderRow(wsWk, 2, 11);
    if (weeklyRuns.length > 0) {
      applyCurrencyFormat(wsWk, 3, weeklyRuns.length + 2, 2, 10, false);
      applyCurrencyFormat(wsWk, weeklyRuns.length + 3, weeklyRuns.length + 3, 2, 10, true);
    }
    XLSX.utils.book_append_sheet(wb, wsWk, 'Weekly Runs in Month');

    // Sheet 3: Combined Monthly P&L Journal
    const totalWeeklyBoh = round2(weeklyRuns.reduce((s, w) => s + w.totals.bohCost, 0));
    const totalWeeklyFoh = round2(weeklyRuns.reduce((s, w) => s + w.totals.fohCost, 0));
    const totalMonthlyBoh = monthlyRun.totals.bohCost;
    const totalMonthlyFoh = monthlyRun.totals.fohCost;

    const pnlAoa = [
      [`${storeMeta.name} — Combined Monthly P&L Payroll Journal (${monthStr})`],
      [],
      ['P&L Expense Line', 'Weekly Wages (R)', 'Monthly Salaries (R)', 'Combined Monthly Total (R)'],
      ['BOH Salaries & Wages (Kitchen + Child Minders + 48% Split Mgmt)', totalWeeklyBoh, totalMonthlyBoh, { f: 'ROUND(B4+C4,2)' }],
      ['FOH Salaries & Wages (Waiters/Bar + 52% Split Mgmt)', totalWeeklyFoh, totalMonthlyFoh, { f: 'ROUND(B5+C5,2)' }],
      ['TOTAL MONTHLY PAYROLL EXPENSE (INCL. TAXI & 1% ER UIF)', { f: 'SUM(B4:B5)' }, { f: 'SUM(C4:C5)' }, { f: 'SUM(D4:D5)' }]
    ];
    const wsPnl = XLSX.utils.aoa_to_sheet(pnlAoa);
    wsPnl['!cols'] = [{ wch: 52 }, { wch: 18 }, { wch: 20 }, { wch: 24 }];
    styleHeaderRow(wsPnl, 2, 4);
    applyCurrencyFormat(wsPnl, 3, 4, 1, 3, false);
    applyCurrencyFormat(wsPnl, 5, 5, 1, 3, true);
    XLSX.utils.book_append_sheet(wb, wsPnl, 'Combined P&L Journal');

    XLSX.writeFile(wb, `${storeMeta.code}-Master-Payroll-${monthStr}.xlsx`);
    PayrollStore.showToast(`Master Excel & P&L Journal exported for ${monthStr}.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 3. Dept of Employment & Labour uFiling CSV & openHR Bulk CSV Exporters
   * -------------------------------------------------------------------------- */
  function buildMonthlyCombinedStaffRecords(monthStr) {
    const store = PayrollStore.getActiveStore();
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(monthStr, store);
    const weeksInMonth = PayrollStore.getWeeksForMonth(monthStr);
    const weeklyRuns = weeksInMonth.map(wk => PayrollEngine.calculateWeeklyPayroll(wk, store));

    const map = new Map();

    // 1. Add all monthly salaried lines
    monthlyRun.lines.forEach(l => {
      const emp = l.employee;
      map.set(emp.id, {
        employee: emp,
        grossRemuneration: l.grossSalary,
        uifRemuneration: emp.uifExempt ? 0 : Math.min(l.grossSalary, 17712),
        uifEmployee: l.uifEmployee,
        uifEmployer: l.uifEmployer,
        paye: l.paye,
        otherDeductions: round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction),
        netPay: l.netPay,
        hoursWorked: l.hoursWorked
      });
    });

    // 2. Aggregate all weekly runs whose Sunday period-end falls in targetMonth (1-to-1 hours & remuneration match)
    weeklyRuns.forEach(wr => {
      wr.lines.forEach(l => {
        const emp = l.employee;
        if (!map.has(emp.id)) {
          map.set(emp.id, {
            employee: emp,
            grossRemuneration: 0,
            uifRemuneration: 0,
            uifEmployee: 0,
            uifEmployer: 0,
            paye: 0,
            otherDeductions: 0,
            netPay: 0,
            hoursWorked: 0
          });
        }
        const rec = map.get(emp.id);
        rec.grossRemuneration = round2(rec.grossRemuneration + l.grossWage);
        rec.uifRemuneration = emp.uifExempt ? 0 : Math.min(round2(rec.uifRemuneration + l.grossWage), 17712);
        rec.uifEmployee = round2(rec.uifEmployee + l.uifEmployee);
        rec.uifEmployer = round2(rec.uifEmployer + l.uifEmployer);
        rec.otherDeductions = round2(rec.otherDeductions + l.uniformDeduction + l.loanDeduction + l.breakageDeduction + l.otherDeduction);
        rec.netPay = round2(rec.netPay + l.netPay);
        rec.hoursWorked = round2(rec.hoursWorked + l.totalHours);
      });
    });

    // 3. Ensure any employee who resigned in targetMonth with R0 pay still appears for uFiling termination declaration
    store.employees.forEach(emp => {
      if (emp.status === 'RESIGNED' && emp.endDate && emp.endDate.startsWith(monthStr) && !map.has(emp.id)) {
        map.set(emp.id, {
          employee: emp,
          grossRemuneration: 0,
          uifRemuneration: 0,
          uifEmployee: 0,
          uifEmployer: 0,
          paye: 0,
          otherDeductions: 0,
          netPay: 0,
          hoursWorked: 0
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.employee.fullName.localeCompare(b.employee.fullName));
  }

  function splitSurnameAndFirstNames(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { firstNames: '', surname: '' };
    if (parts.length === 1) return { firstNames: parts[0], surname: parts[0] };
    const surname = parts[parts.length - 1];
    const firstNames = parts.slice(0, -1).join(' ');
    return { firstNames, surname };
  }

  function exportUfilingCsv() {
    const monthStr = PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7);
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const records = buildMonthlyCombinedStaffRecords(monthStr);

    if (records.length === 0) {
      PayrollStore.showToast('No employee payroll records found for uFiling export.', 'warning');
      return;
    }

    const headers = [
      'ID_Passport_Number',
      'Surname',
      'First_Names',
      'Date_Of_Birth',
      'Gross_Remuneration',
      'UIF_Remuneration',
      'Employee_UIF_1Pct',
      'Employer_UIF_1Pct',
      'Total_UIF_2Pct',
      'Hours_Worked',
      'Employment_Start_Date',
      'Employment_End_Date',
      'Non_Contribution_Reason',
      'Bank_Name',
      'Account_Number',
      'Branch_Code'
    ];

    const rows = [headers.join(',')];

    records.forEach(rec => {
      const emp = rec.employee;
      const { firstNames, surname } = splitSurnameAndFirstNames(emp.fullName);
      const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, `${monthStr}-28`);
      const totalUif = round2(rec.uifEmployee + rec.uifEmployer);

      let nonContribCode = emp.uifNonContribReason || '';
      if (!nonContribCode && emp.uifExempt) nonContribCode = 'EXEMPT';
      if (!nonContribCode && emp.status === 'RESIGNED' && emp.endDate && emp.endDate.startsWith(monthStr)) {
        nonContribCode = 'RESIGNED';
      }

      // Quote ID number & account number explicitly so leading zeros are preserved
      const idCell = `"${String(emp.idNumber || '').replace(/"/g, '')}"`;
      const accCell = emp.bankAccount ? `"${String(emp.bankAccount).replace(/"/g, '')}"` : '';
      const branchCell = emp.branchCode ? `"${String(emp.branchCode).replace(/"/g, '')}"` : '';

      rows.push([
        idCell,
        csvEscape(surname),
        csvEscape(firstNames),
        csvEscape(idInfo.dob || ''),
        rec.grossRemuneration.toFixed(2),
        rec.uifRemuneration.toFixed(2),
        rec.uifEmployee.toFixed(2),
        rec.uifEmployer.toFixed(2),
        totalUif.toFixed(2),
        rec.hoursWorked.toFixed(2),
        csvEscape(emp.startDate || ''),
        csvEscape(emp.endDate || ''),
        csvEscape(nonContribCode),
        csvEscape(emp.bankName || ''),
        accCell,
        branchCell
      ].join(','));
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${storeMeta.code}-uFiling-${monthStr}.csv`);
    PayrollStore.showToast(`uFiling CSV exported for ${monthStr} (${records.length} staff).`, 'success');
  }

  function exportOpenHrCsv() {
    const monthStr = PayrollStore.getState().activePayrollMonth || PayrollStore.todayISO().slice(0, 7);
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const records = buildMonthlyCombinedStaffRecords(monthStr);

    if (records.length === 0) {
      PayrollStore.showToast('No payroll records found for openHR CSV export.', 'warning');
      return;
    }

    const headers = [
      'Branch_Code',
      'Pay_Period',
      'Pilot_No',
      'Full_Name',
      'ID_Passport_Number',
      'Tax_Number',
      'Department',
      'Pay_Type',
      'Hours_Worked',
      'Gross_Pay',
      'PAYE_Tax',
      'UIF_Employee',
      'UIF_Employer',
      'Other_Deductions',
      'Net_Pay',
      'Bank_Name',
      'Account_Number',
      'Branch_Sort_Code'
    ];

    const rows = [headers.join(',')];

    records.forEach(rec => {
      const emp = rec.employee;
      const idCell = `"${String(emp.idNumber || '').replace(/"/g, '')}"`;
      const accCell = emp.bankAccount ? `"${String(emp.bankAccount).replace(/"/g, '')}"` : '';
      const branchCell = emp.branchCode ? `"${String(emp.branchCode).replace(/"/g, '')}"` : '';

      rows.push([
        csvEscape(storeMeta.code),
        csvEscape(monthStr),
        csvEscape(emp.pilotNumber || ''),
        csvEscape(emp.fullName),
        idCell,
        csvEscape(emp.taxNumber || ''),
        csvEscape(emp.dept),
        csvEscape(emp.payType),
        rec.hoursWorked.toFixed(2),
        rec.grossRemuneration.toFixed(2),
        rec.paye.toFixed(2),
        rec.uifEmployee.toFixed(2),
        rec.uifEmployer.toFixed(2),
        rec.otherDeductions.toFixed(2),
        rec.netPay.toFixed(2),
        csvEscape(emp.bankName || ''),
        accCell,
        branchCell
      ].join(','));
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${storeMeta.code}-openHR-${monthStr}.csv`);
    PayrollStore.showToast(`openHR CSV exported for ${monthStr}.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 4. Bind Export & Print Buttons
   * -------------------------------------------------------------------------- */
  function initExportsAndPayslipsBindings() {
    document.getElementById('btnExportWeeklyExcel')?.addEventListener('click', exportWeeklyExcel);
    document.getElementById('btnPrintWeeklyPayslips')?.addEventListener('click', () => {
      printWeeklyPayslips(PayrollStore.getState().activeWeekStart, null);
    });

    document.getElementById('btnExportMonthlyExcel')?.addEventListener('click', exportMonthlyMasterExcel);
    document.getElementById('btnExportUfilingCsv')?.addEventListener('click', exportUfilingCsv);
    document.getElementById('btnExportOpenHrCsv')?.addEventListener('click', exportOpenHrCsv);
    document.getElementById('btnPrintMonthlyPayslips')?.addEventListener('click', () => {
      printMonthlyPayslips(PayrollStore.getState().activePayrollMonth, null);
    });
  }

  global.ExportsPayslips = {
    printWeeklyPayslips,
    printMonthlyPayslips,
    exportWeeklyExcel,
    exportMonthlyMasterExcel,
    exportUfilingCsv,
    exportOpenHrCsv
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExportsAndPayslipsBindings);
  } else {
    initExportsAndPayslipsBindings();
  }
})(window);
