/* ============================================================================
 * exports-payslips.js
 * BCEA Section 32 Printable Payslip Modal (Weekly & Monthly), Formula-Preserving
 * xlsx-js-style Excel Workbooks & P&L Wage Journals, Dept of Labour uFiling
 * Bulk CSV & openHR Weekly/Monthly CSV Exporters (Synchronized with Pastel index.html)
 * ============================================================================ */

(function (global) {
  'use strict';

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

  function renderExportPreview(title, headers, rows) {
    const container = document.getElementById('exportPreviewContainer');
    if (!container) return;
    if (!rows || rows.length === 0) {
      container.innerHTML = `<div class="text-slate-500">No rows generated for <strong>${PayrollStore.escapeHtml(title)}</strong>.</div>`;
      return;
    }
    container.innerHTML = `
      <div class="flex items-center justify-between mb-2">
        <span class="font-bold text-slate-900">${PayrollStore.escapeHtml(title)} (${rows.length} row${rows.length === 1 ? '' : 's'} exported)</span>
        <span class="text-[11px] text-slate-500">Live Export Preview</span>
      </div>
      <div class="overflow-x-auto border border-[#D8E2EC] rounded bg-white">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="bg-[#DCE7F2] text-slate-800 border-b border-[#B9CDE0]">
            <tr>${headers.map(h => `<th class="p-2 whitespace-nowrap">${PayrollStore.escapeHtml(h)}</th>`).join('')}</tr>
          </thead>
          <tbody class="divide-y divide-[#E5ECF2]">
            ${rows.map(r => `
              <tr class="hover:bg-[#EDF3F8]">
                ${r.map(cell => `<td class="p-2 whitespace-nowrap font-mono text-slate-700">${PayrollStore.escapeHtml(String(cell == null ? '' : cell))}</td>`).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
   * 1. Self-Contained Print CSS & BCEA Section 32 Printable Payslip Modal
   * -------------------------------------------------------------------------- */
  function ensurePayslipPrintStyles() {
    if (document.getElementById('bceaPayslipPrintStyles')) return;
    const style = document.createElement('style');
    style.id = 'bceaPayslipPrintStyles';
    style.textContent = `
      @media print {
        body * {
          visibility: hidden !important;
        }
        #payslipPrintModal,
        #payslipPrintArea,
        #payslipPrintArea * {
          visibility: visible !important;
        }
        #payslipPrintModal {
          position: static !important;
          inset: auto !important;
          background: #ffffff !important;
          padding: 0 !important;
          margin: 0 !important;
          overflow: visible !important;
          display: block !important;
        }
        #payslipPrintModal button,
        .no-print {
          display: none !important;
        }
        #payslipPrintArea {
          width: 100% !important;
          max-width: 100% !important;
          padding: 0 !important;
          margin: 0 !important;
          box-shadow: none !important;
        }
        .payslip-card {
          break-inside: avoid !important;
          page-break-inside: avoid !important;
          margin-bottom: 12px !important;
          box-shadow: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function openPayslipModal(cardsHtml) {
    ensurePayslipPrintStyles();
    const modal = document.getElementById('payslipPrintModal');
    const area = document.getElementById('payslipPrintArea');
    if (!modal || !area) return;
    area.innerHTML = cardsHtml;
    modal.classList.remove('hidden');
  }

  function closePayslipModal() {
    const modal = document.getElementById('payslipPrintModal');
    if (modal) modal.classList.add('hidden');
  }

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
      if (line.publicHolidayHours > 0) {
        earningsRows.push(['Public Holiday (2.0x)', `${line.publicHolidayHours.toFixed(2)} hrs`, PayrollStore.formatZar(round2(line.rate * 2.0)), PayrollStore.formatZar(line.publicHolidayPay)]);
      }
      if (line.leaveHours > 0) {
        earningsRows.push(['Paid Leave Hours', `${line.leaveHours.toFixed(2)} hrs`, PayrollStore.formatZar(line.rate), PayrollStore.formatZar(line.leavePay)]);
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
        earningsRows.push(['Staff Meal Allowance', '-', '-', PayrollStore.formatZar(line.mealAllowance)]);
      }
      if (line.bonus > 0) {
        earningsRows.push(['Bonus / Incentive', '-', '-', PayrollStore.formatZar(line.bonus)]);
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
    const roleLabel = emp.jobTitle || emp.role || '';

    return `
      <div class="payslip-card bg-white rounded-md p-4 border border-[#B9CDE0] shadow-sm text-xs text-slate-900 font-sans" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="flex justify-between items-start border-b border-[#B9CDE0] pb-2 mb-2">
          <div>
            <div class="text-sm font-bold uppercase tracking-wide text-[#1E3B56]">${PayrollStore.escapeHtml(storeMeta.name)}</div>
            <div class="text-[11px] text-slate-600">${PayrollStore.escapeHtml(storeMeta.location || 'South Africa')} &bull; BCEA Section 32 Itemized Payslip</div>
          </div>
          <div class="text-right">
            <div class="font-bold text-slate-800">Pay Period: ${PayrollStore.escapeHtml(periodLabel)}</div>
            <div class="text-[11px] text-slate-600">Pay Date: ${PayrollStore.escapeHtml(payDateLabel)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-4 mb-3 text-[11px] bg-[#F4F7FA] p-2.5 rounded border border-[#D8E2EC]">
          <div>
            <div><strong>Employee:</strong> ${PayrollStore.escapeHtml(emp.fullName)} ${emp.pilotNumber ? `(POS #${PayrollStore.escapeHtml(emp.pilotNumber)})` : ''}</div>
            <div><strong>ID / Passport:</strong> ${PayrollStore.escapeHtml(emp.idNumber || '-')}</div>
            <div><strong>Department / Role:</strong> ${PayrollStore.escapeHtml(emp.dept)}${roleLabel ? ` - ${PayrollStore.escapeHtml(roleLabel)}` : ''}</div>
          </div>
          <div>
            <div><strong>Tax Ref #:</strong> ${PayrollStore.escapeHtml(emp.taxNumber || 'N/A')}</div>
            <div><strong>Bank:</strong> ${PayrollStore.escapeHtml(emp.bankName || 'N/A')} ${emp.branchCode ? `(${PayrollStore.escapeHtml(emp.branchCode)})` : ''}</div>
            <div><strong>Account #:</strong> ${PayrollStore.escapeHtml(emp.bankAccount || 'N/A')}</div>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <table class="w-full border-collapse border border-[#C5D4E2] text-[11px]">
              <thead>
                <tr class="bg-[#DCE7F2] text-slate-800">
                  <th class="border border-[#C5D4E2] px-2 py-1 text-left">Earnings</th>
                  <th class="border border-[#C5D4E2] px-2 py-1 text-right">Qty</th>
                  <th class="border border-[#C5D4E2] px-2 py-1 text-right">Rate</th>
                  <th class="border border-[#C5D4E2] px-2 py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${earningsRows.map(r => `
                  <tr>
                    <td class="border border-[#D8E2EC] px-2 py-1">${PayrollStore.escapeHtml(r[0])}</td>
                    <td class="border border-[#D8E2EC] px-2 py-1 text-right">${PayrollStore.escapeHtml(r[1])}</td>
                    <td class="border border-[#D8E2EC] px-2 py-1 text-right">${PayrollStore.escapeHtml(r[2])}</td>
                    <td class="border border-[#D8E2EC] px-2 py-1 text-right font-medium">${PayrollStore.escapeHtml(r[3])}</td>
                  </tr>
                `).join('')}
                <tr class="bg-[#F4F7FA] font-bold">
                  <td colspan="3" class="border border-[#C5D4E2] px-2 py-1 text-right">Total Gross Earnings</td>
                  <td class="border border-[#C5D4E2] px-2 py-1 text-right">${PayrollStore.formatZar(grossDisplay)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <table class="w-full border-collapse border border-[#C5D4E2] text-[11px]">
              <thead>
                <tr class="bg-[#DCE7F2] text-slate-800">
                  <th class="border border-[#C5D4E2] px-2 py-1 text-left">Deductions</th>
                  <th class="border border-[#C5D4E2] px-2 py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${deductionRows.map(r => `
                  <tr>
                    <td class="border border-[#D8E2EC] px-2 py-1">${PayrollStore.escapeHtml(r[0])}</td>
                    <td class="border border-[#D8E2EC] px-2 py-1 text-right font-medium">${PayrollStore.escapeHtml(r[1])}</td>
                  </tr>
                `).join('')}
                <tr class="bg-[#F4F7FA] font-bold">
                  <td class="border border-[#C5D4E2] px-2 py-1 text-right">Total Deductions</td>
                  <td class="border border-[#C5D4E2] px-2 py-1 text-right">${PayrollStore.formatZar(line.totalDeductions)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="flex flex-wrap justify-between items-center gap-2 mt-3 pt-2 border-t border-[#B9CDE0]">
          <div class="text-[10px] text-slate-600">
            Employer UIF (1%): <strong>${PayrollStore.formatZar(line.uifEmployer)}</strong> &bull; Total UIF (2%): <strong>${PayrollStore.formatZar(line.uifTotal)}</strong>${!isWeekly && line.sdlEmployer > 0 ? ` &bull; Employer SDL (1%): <strong>${PayrollStore.formatZar(line.sdlEmployer)}</strong>` : ''}
          </div>
          <div class="text-sm font-bold bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] px-3 py-1 rounded">
            NET EFT PAY: ${PayrollStore.formatZar(line.netPay)}
          </div>
        </div>
      </div>
    `;
  }

  function printWeeklyPayslips(weekStartISO, singleEmpId) {
    const run = PayrollEngine.calculateWeeklyPayroll(weekStartISO || getActiveWeekStr());
    const targetLines = singleEmpId ? run.lines.filter(l => l.empId === singleEmpId) : run.lines;
    if (targetLines.length === 0) {
      PayrollStore.showToast('No weekly payslips available for this week.', 'warning');
      return;
    }
    const storeMeta = PayrollStore.getActiveStoreMeta();
    openPayslipModal(targetLines.map(l => buildBceaPayslipCardHtml(l, storeMeta)).join(''));
  }

  function printMonthlyPayslips(monthStr, singleEmpId) {
    const run = PayrollEngine.calculateMonthlyPayroll(monthStr || getActiveMonthStr());
    const targetLines = singleEmpId ? run.lines.filter(l => l.empId === singleEmpId) : run.lines;
    if (targetLines.length === 0) {
      PayrollStore.showToast('No monthly payslips available for this month.', 'warning');
      return;
    }
    const storeMeta = PayrollStore.getActiveStoreMeta();
    openPayslipModal(targetLines.map(l => buildBceaPayslipCardHtml(l, storeMeta)).join(''));
  }

  /* --------------------------------------------------------------------------
   * 2. Formula-Preserving xlsx-js-style Excel Exporters
   * -------------------------------------------------------------------------- */
  function styleHeaderRow(ws, rowIdx, colCount) {
    for (let c = 0; c < colCount; c++) {
      const ref = XLSX.utils.encode_cell({ r: rowIdx, c });
      if (!ws[ref]) continue;
      ws[ref].s = {
        font: { bold: true, color: { rgb: '1E293B' }, sz: 10 },
        fill: { fgColor: { rgb: 'DCE7F2' } },
        alignment: { horizontal: c >= 2 ? 'right' : 'left', vertical: 'center' },
        border: { bottom: { style: 'thin', color: { rgb: '94A3B8' } } }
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
            fill: { fgColor: { rgb: 'F4F7FA' } },
            border: {
              top: { style: 'thin', color: { rgb: '94A3B8' } },
              bottom: { style: 'double', color: { rgb: '1E293B' } }
            }
          };
        }
      }
    }
  }

  function exportPnLJournalExcel() {
    if (!window.XLSX) {
      PayrollStore.showToast('Excel library not loaded yet.', 'error');
      return;
    }
    const monthStr = getActiveMonthStr();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(monthStr);
    const weeksInMonth = PayrollStore.getWeeksForMonth(monthStr);
    const weeklyRuns = weeksInMonth.map(wk => PayrollEngine.calculateWeeklyPayroll(wk));

    const totalWeeklyBoh = round2(weeklyRuns.reduce((s, w) => s + w.totals.bohCost, 0));
    const totalWeeklyFoh = round2(weeklyRuns.reduce((s, w) => s + w.totals.fohCost, 0));
    const totalMonthlyBoh = monthlyRun.totals.bohCost;
    const totalMonthlyFoh = monthlyRun.totals.fohCost;

    const wb = XLSX.utils.book_new();
    const pnlAoa = [
      [`${storeMeta.name} — Monthly P&L Payroll Journal (${monthStr})`],
      [],
      ['P&L Expense Line', 'Weekly Wages (R)', 'Monthly Salaries (R)', 'Combined Monthly Total (R)'],
      ['BOH Salaries & Wages (Kitchen + Child Minders + 48% Split Mgmt)', totalWeeklyBoh, totalMonthlyBoh, { f: 'ROUND(B4+C4,2)' }],
      ['FOH Salaries & Wages (Waiters/Bar + 52% Split Mgmt)', totalWeeklyFoh, totalMonthlyFoh, { f: 'ROUND(B5+C5,2)' }],
      ['TOTAL MONTHLY PAYROLL EXPENSE (INCL. TAXI, ER UIF & SDL)', { f: 'SUM(B4:B5)' }, { f: 'SUM(C4:C5)' }, { f: 'SUM(D4:D5)' }]
    ];

    const ws = XLSX.utils.aoa_to_sheet(pnlAoa);
    ws['!cols'] = [{ wch: 54 }, { wch: 18 }, { wch: 20 }, { wch: 24 }];
    styleHeaderRow(ws, 2, 4);
    applyCurrencyFormat(ws, 3, 4, 1, 3, false);
    applyCurrencyFormat(ws, 5, 5, 1, 3, true);
    XLSX.utils.book_append_sheet(wb, ws, 'P&L Wage Journal');

    XLSX.writeFile(wb, `${storeMeta.code}-PnL-Wage-Journal-${monthStr}.xlsx`);
    PayrollStore.showToast(`BOH / FOH P&L Journal exported for ${monthStr}.`, 'success');

    renderExportPreview(
      `BOH / FOH / Managers P&L Journal (${monthStr})`,
      ['P&L Category', 'Weekly Wages', 'Monthly Salaries', 'Combined Total'],
      [
        ['BOH Salaries & Wages (incl. Child Minders & 48% Split)', PayrollStore.formatZar(totalWeeklyBoh), PayrollStore.formatZar(totalMonthlyBoh), PayrollStore.formatZar(round2(totalWeeklyBoh + totalMonthlyBoh))],
        ['FOH Salaries & Wages (incl. 52% Split)', PayrollStore.formatZar(totalWeeklyFoh), PayrollStore.formatZar(totalMonthlyFoh), PayrollStore.formatZar(round2(totalWeeklyFoh + totalMonthlyFoh))],
        ['TOTAL PAYROLL COST', PayrollStore.formatZar(round2(totalWeeklyBoh + totalWeeklyFoh)), PayrollStore.formatZar(round2(totalMonthlyBoh + totalMonthlyFoh)), PayrollStore.formatZar(round2(totalWeeklyBoh + totalWeeklyFoh + totalMonthlyBoh + totalMonthlyFoh))]
      ]
    );
  }

  function exportFullMasterWorkbook() {
    if (!window.XLSX) {
      PayrollStore.showToast('Excel library not loaded yet.', 'error');
      return;
    }
    const activeWeek = getActiveWeekStr();
    const monthStr = getActiveMonthStr();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const weekRun = PayrollEngine.calculateWeeklyPayroll(activeWeek);
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(monthStr);

    const wb = XLSX.utils.book_new();

    // Tab 1: Weekly Hours Breakdown
    const hrsAoa = [
      [`${storeMeta.name} — Weekly Hours Breakdown (${weekRun.weekStart} to ${weekRun.weekEnd})`],
      [],
      ['Pilot #', 'Employee', 'Dept', 'Normal Hrs', 'Sunday Hrs (1.5x)', 'Overtime Hrs (1.5x)', 'Public Hol (2.0x)', 'Paid Leave Hrs', 'Total Payable Hrs', 'Night Taxi Trips']
    ];
    weekRun.lines.forEach((l, idx) => {
      const r = idx + 4;
      hrsAoa.push([
        l.pilotNumber || '',
        l.fullName,
        l.dept,
        l.normalHours,
        l.sundayHours,
        l.overtimeHours,
        l.publicHolidayHours,
        l.leaveHours,
        { f: `ROUND(SUM(D${r}:H${r}),2)` },
        l.taxiTrips
      ]);
    });
    if (weekRun.lines.length > 0) {
      const fR = 4;
      const lR = weekRun.lines.length + 3;
      hrsAoa.push([
        '', 'TOTAL HOURS', '',
        { f: `SUM(D${fR}:D${lR})` },
        { f: `SUM(E${fR}:E${lR})` },
        { f: `SUM(F${fR}:F${lR})` },
        { f: `SUM(G${fR}:G${lR})` },
        { f: `SUM(H${fR}:H${lR})` },
        { f: `SUM(I${fR}:I${lR})` },
        { f: `SUM(J${fR}:J${lR})` }
      ]);
    }
    const wsHrs = XLSX.utils.aoa_to_sheet(hrsAoa);
    wsHrs['!cols'] = [{ wch: 10 }, { wch: 24 }, { wch: 14 }, { wch: 12 }, { wch: 15 }, { wch: 16 }, { wch: 15 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
    styleHeaderRow(wsHrs, 2, 10);
    if (weekRun.lines.length > 0) {
      applyCurrencyFormat(wsHrs, 3, weekRun.lines.length + 2, 3, 8, false);
      applyCurrencyFormat(wsHrs, weekRun.lines.length + 3, weekRun.lines.length + 3, 3, 8, true);
    }
    XLSX.utils.book_append_sheet(wb, wsHrs, '1. Weekly Hours');

    // Tab 2: Weekly Wages + 10% Cash Draw
    const wagAoa = [
      [`${storeMeta.name} — Weekly Wages & 10% Cash Draw (${weekRun.weekStart} to ${weekRun.weekEnd})`],
      [],
      ['Employee', 'Dept', 'Rate (R)', 'Normal Pay', 'Sun/OT/PH Pay', 'Leave/Meal/Bonus', 'Gross Wage', 'Night Taxi', 'UIF (1%)', 'Brk/Uni/Loan', 'Net EFT Pay', '10% Cash Draw']
    ];
    weekRun.lines.forEach((l, idx) => {
      const r = idx + 4;
      const premiumPay = round2(l.sundayPay + l.overtimePay + l.publicHolidayPay);
      const leaveMealBonus = round2(l.leavePay + l.mealAllowance + l.bonus);
      const otherDeds = round2(l.breakageDeduction + l.uniformDeduction + l.loanDeduction + l.otherDeduction);
      wagAoa.push([
        l.fullName,
        l.dept,
        l.rate,
        l.normalPay,
        premiumPay,
        leaveMealBonus,
        { f: `ROUND(SUM(D${r}:F${r}),2)` },
        l.taxiAllowance,
        l.uifEmployee,
        otherDeds,
        { f: `ROUND(G${r}+H${r}-I${r}-J${r},2)` },
        { f: `ROUND(K${r}*0.10,2)` }
      ]);
    });
    if (weekRun.lines.length > 0) {
      const fR = 4;
      const lR = weekRun.lines.length + 3;
      wagAoa.push([
        'TOTAL WEEKLY WAGES', '', '',
        { f: `SUM(D${fR}:D${lR})` },
        { f: `SUM(E${fR}:E${lR})` },
        { f: `SUM(F${fR}:F${lR})` },
        { f: `SUM(G${fR}:G${lR})` },
        { f: `SUM(H${fR}:H${lR})` },
        { f: `SUM(I${fR}:I${lR})` },
        { f: `SUM(J${fR}:J${lR})` },
        { f: `SUM(K${fR}:K${lR})` },
        { f: `SUM(L${fR}:L${lR})` }
      ]);
    }
    const wsWag = XLSX.utils.aoa_to_sheet(wagAoa);
    wsWag['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 10 }, { wch: 13 }, { wch: 14 }, { wch: 15 }, { wch: 13 }, { wch: 11 }, { wch: 11 }, { wch: 13 }, { wch: 14 }, { wch: 14 }];
    styleHeaderRow(wsWag, 2, 12);
    if (weekRun.lines.length > 0) {
      applyCurrencyFormat(wsWag, 3, weekRun.lines.length + 2, 2, 11, false);
      applyCurrencyFormat(wsWag, weekRun.lines.length + 3, weekRun.lines.length + 3, 3, 11, true);
    }
    XLSX.utils.book_append_sheet(wb, wsWag, '2. Weekly Wages');

    // Tab 3: Monthly Salaries
    const salAoa = [
      [`${storeMeta.name} — Monthly Salaries & SARS 2026/27 PAYE (${monthStr} | Payday: ${monthlyRun.payday.dateStr})`],
      [],
      ['Employee', 'SA ID', 'Age', 'Dept', 'Basic Salary', 'Staff Meals', 'Incentive', 'Gross Salary', 'SARS PAYE', 'UIF (1%)', 'Loan / Ded.', 'Net EFT Pay', 'Employer UIF + SDL']
    ];
    monthlyRun.lines.forEach((l, idx) => {
      const r = idx + 4;
      const otherDed = round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction);
      const erStatutory = round2(l.uifEmployer + l.sdlEmployer);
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
        erStatutory
      ]);
    });
    if (monthlyRun.lines.length > 0) {
      const fR = 4;
      const lR = monthlyRun.lines.length + 3;
      salAoa.push([
        'TOTAL MONTHLY SALARIES', '', '', '',
        { f: `SUM(E${fR}:E${lR})` },
        { f: `SUM(F${fR}:F${lR})` },
        { f: `SUM(G${fR}:G${lR})` },
        { f: `SUM(H${fR}:H${lR})` },
        { f: `SUM(I${fR}:I${lR})` },
        { f: `SUM(J${fR}:J${lR})` },
        { f: `SUM(K${fR}:K${lR})` },
        { f: `SUM(L${fR}:L${lR})` },
        { f: `SUM(M${fR}:M${lR})` }
      ]);
    }
    const wsSal = XLSX.utils.aoa_to_sheet(salAoa);
    wsSal['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 7 }, { wch: 15 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];
    styleHeaderRow(wsSal, 2, 13);
    if (monthlyRun.lines.length > 0) {
      applyCurrencyFormat(wsSal, 3, monthlyRun.lines.length + 2, 4, 12, false);
      applyCurrencyFormat(wsSal, monthlyRun.lines.length + 3, monthlyRun.lines.length + 3, 4, 12, true);
    }
    XLSX.utils.book_append_sheet(wb, wsSal, '3. Monthly Salaries');

    XLSX.writeFile(wb, `${storeMeta.code}-Master-Hours-Wages-${activeWeek}.xlsx`);
    PayrollStore.showToast('3-Tab Master Hours & Wages Workbook exported.', 'success');

    renderExportPreview(
      `3-Tab Master Workbook (${activeWeek} & ${monthStr})`,
      ['Sheet', 'Records', 'Gross Total', 'Net EFT Total'],
      [
        ['1. Weekly Hours & 2. Weekly Wages', `${weekRun.lines.length} staff`, PayrollStore.formatZar(weekRun.totals.grossWage), PayrollStore.formatZar(weekRun.totals.netPay)],
        ['3. Monthly Salaries (SARS 2026/27)', `${monthlyRun.lines.length} staff`, PayrollStore.formatZar(monthlyRun.totals.grossSalary), PayrollStore.formatZar(monthlyRun.totals.netPay)]
      ]
    );
  }

  /* --------------------------------------------------------------------------
   * 3. Dept of Labour uFiling CSV & openHR Weekly / Monthly CSV Exporters
   * -------------------------------------------------------------------------- */
  function buildMonthlyCombinedStaffRecords(monthStr) {
    const store = PayrollStore.getActiveStore();
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(monthStr, store);
    const weeksInMonth = PayrollStore.getWeeksForMonth(monthStr);
    const weeklyRuns = weeksInMonth.map(wk => PayrollEngine.calculateWeeklyPayroll(wk, store));

    const map = new Map();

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
        // Align 5-week monthly aggregation to the R17,712 monthly UIF ceiling (R177.12 cap)
        const cappedEmpUif = emp.uifExempt ? 0 : Math.min(round2(rec.uifEmployee + l.uifEmployee), round2(rec.uifRemuneration * 0.01));
        const cappedErUif = emp.uifExempt ? 0 : Math.min(round2(rec.uifEmployer + l.uifEmployer), round2(rec.uifRemuneration * 0.01));
        rec.uifEmployee = cappedEmpUif;
        rec.uifEmployer = cappedErUif;
        rec.otherDeductions = round2(rec.otherDeductions + l.uniformDeduction + l.loanDeduction + l.breakageDeduction + l.otherDeduction);
        rec.netPay = round2(rec.netPay + l.netPay);
        rec.hoursWorked = round2(rec.hoursWorked + l.totalHours);
      });
    });

    (store.employees || []).forEach(emp => {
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
    const monthStr = getActiveMonthStr();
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
      'Non_Contribution_Reason'
    ];

    const rows = [headers.join(',')];
    const previewRows = [];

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

      const cleanId = String(emp.idNumber || '').replace(/"/g, '');
      rows.push([
        `"${cleanId}"`,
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
        csvEscape(nonContribCode)
      ].join(','));

      previewRows.push([
        cleanId,
        `${surname}, ${firstNames}`,
        rec.hoursWorked.toFixed(2),
        PayrollStore.formatZar(rec.uifRemuneration),
        PayrollStore.formatZar(totalUif),
        nonContribCode || 'ACTIVE'
      ]);
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${storeMeta.code}-uFiling-${monthStr}.csv`);
    PayrollStore.showToast(`uFiling CSV exported for ${monthStr} (${records.length} staff).`, 'success');

    renderExportPreview(
      `Dept of Labour uFiling Bulk CSV (${monthStr})`,
      ['SA ID / Passport', 'Employee', 'Hours', 'UIF Remun.', 'Total UIF (2%)', 'Status'],
      previewRows
    );
  }

  function exportOpenHrWeeklyCsv() {
    const activeWeek = getActiveWeekStr();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const run = PayrollEngine.calculateWeeklyPayroll(activeWeek);

    if (run.lines.length === 0) {
      PayrollStore.showToast('No weekly wage lines found to export.', 'warning');
      return;
    }

    const headers = [
      'Branch_Code',
      'Week_Start',
      'Week_End',
      'Pilot_No',
      'Full_Name',
      'ID_Passport_Number',
      'Department',
      'Normal_Hrs',
      'Sunday_Hrs',
      'Overtime_Hrs',
      'Public_Holiday_Hrs',
      'Leave_Hrs',
      'Night_Taxi_R',
      'Gross_Wage_R',
      'UIF_Employee_R',
      'Breakage_R',
      'Uniform_R',
      'Loan_R',
      'Net_EFT_R'
    ];

    const rows = [headers.join(',')];
    const previewRows = [];

    run.lines.forEach(l => {
      const cleanId = String(l.idNumber || '').replace(/"/g, '');
      rows.push([
        csvEscape(storeMeta.code),
        csvEscape(l.weekStart),
        csvEscape(l.weekEnd),
        csvEscape(l.pilotNumber || ''),
        csvEscape(l.fullName),
        `"${cleanId}"`,
        csvEscape(l.dept),
        l.normalHours.toFixed(2),
        l.sundayHours.toFixed(2),
        l.overtimeHours.toFixed(2),
        l.publicHolidayHours.toFixed(2),
        l.leaveHours.toFixed(2),
        l.taxiAllowance.toFixed(2),
        l.grossWage.toFixed(2),
        l.uifEmployee.toFixed(2),
        l.breakageDeduction.toFixed(2),
        l.uniformDeduction.toFixed(2),
        l.loanDeduction.toFixed(2),
        l.netPay.toFixed(2)
      ].join(','));

      previewRows.push([
        l.pilotNumber || '-',
        l.fullName,
        l.totalHours.toFixed(2),
        PayrollStore.formatZar(l.grossWage),
        PayrollStore.formatZar(l.taxiAllowance),
        PayrollStore.formatZar(l.netPay)
      ]);
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${storeMeta.code}-openHR-Weekly-${activeWeek}.csv`);
    PayrollStore.showToast(`openHR Weekly CSV exported (${run.lines.length} staff).`, 'success');

    renderExportPreview(
      `openHR Weekly Pay-Run CSV (${activeWeek})`,
      ['Pilot #', 'Employee', 'Total Hrs', 'Gross Wage', 'Taxi', 'Net EFT'],
      previewRows
    );
  }

  function exportOpenHrMonthlyCsv() {
    const monthStr = getActiveMonthStr();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const run = PayrollEngine.calculateMonthlyPayroll(monthStr);

    if (run.lines.length === 0) {
      PayrollStore.showToast('No monthly salaried records found to export.', 'warning');
      return;
    }

    const headers = [
      'Branch_Code',
      'Pay_Month',
      'Pay_Date',
      'Pilot_No',
      'Full_Name',
      'ID_Passport_Number',
      'Department',
      'Basic_Salary_R',
      'Staff_Meals_R',
      'Incentive_R',
      'Gross_Salary_R',
      'PAYE_Tax_R',
      'UIF_Employee_R',
      'UIF_Employer_R',
      'SDL_Employer_R',
      'Loan_And_Other_Ded_R',
      'Net_EFT_R'
    ];

    const rows = [headers.join(',')];
    const previewRows = [];

    run.lines.forEach(l => {
      const cleanId = String(l.idNumber || '').replace(/"/g, '');
      const otherDed = round2(l.loanDeduction + l.breakageDeduction + l.otherDeduction);
      rows.push([
        csvEscape(storeMeta.code),
        csvEscape(monthStr),
        csvEscape(l.payday.dateStr),
        csvEscape(l.pilotNumber || ''),
        csvEscape(l.fullName),
        `"${cleanId}"`,
        csvEscape(l.dept),
        l.basicSalary.toFixed(2),
        l.mealAllowance.toFixed(2),
        l.bonus.toFixed(2),
        l.grossSalary.toFixed(2),
        l.paye.toFixed(2),
        l.uifEmployee.toFixed(2),
        l.uifEmployer.toFixed(2),
        l.sdlEmployer.toFixed(2),
        otherDed.toFixed(2),
        l.netPay.toFixed(2)
      ].join(','));

      previewRows.push([
        l.fullName,
        l.dept,
        PayrollStore.formatZar(l.grossSalary),
        PayrollStore.formatZar(l.paye),
        PayrollStore.formatZar(l.uifEmployee),
        PayrollStore.formatZar(l.netPay)
      ]);
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${storeMeta.code}-openHR-Monthly-${monthStr}.csv`);
    PayrollStore.showToast(`openHR Monthly CSV exported (${run.lines.length} staff).`, 'success');

    renderExportPreview(
      `openHR Monthly Salaries CSV (${monthStr})`,
      ['Employee', 'Dept', 'Gross Salary', 'PAYE', 'UIF 1%', 'Net EFT'],
      previewRows
    );
  }

  /* --------------------------------------------------------------------------
   * 4. Bind Export & Payslip Modal Buttons (Matched to index.html IDs)
   * -------------------------------------------------------------------------- */
  function initExportsAndPayslipsBindings() {
    ensurePayslipPrintStyles();
    document.getElementById('btnExportOpenHRWeekly')?.addEventListener('click', exportOpenHrWeeklyCsv);
    document.getElementById('btnExportOpenHRMonthly')?.addEventListener('click', exportOpenHrMonthlyCsv);
    document.getElementById('btnExportUIFBulk')?.addEventListener('click', exportUfilingCsv);
    document.getElementById('btnExportPnLJournal')?.addEventListener('click', exportPnLJournalExcel);
    document.getElementById('btnExportFullWorkbook')?.addEventListener('click', exportFullMasterWorkbook);

    document.getElementById('btnClosePayslipModal')?.addEventListener('click', closePayslipModal);
    document.getElementById('payslipPrintModal')?.addEventListener('click', e => {
      if (e.target && e.target.id === 'payslipPrintModal') closePayslipModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closePayslipModal();
    });
  }

  global.ExportsPayslips = {
    printWeeklyPayslips,
    printMonthlyPayslips,
    exportPnLJournalExcel,
    exportFullMasterWorkbook,
    exportUfilingCsv,
    exportOpenHrWeeklyCsv,
    exportOpenHrMonthlyCsv
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExportsAndPayslipsBindings);
  } else {
    initExportsAndPayslipsBindings();
  }
})(window);
