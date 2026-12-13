/* ============================================================================
 * exports-payslips.js
 * BCEA Section 32 Printable/PDF Payslips, Dept of Labour uFiling Bulk CSV,
 * openHR Weekly & Monthly CSVs, Formula-Preserving P&L Journal & Master Excel
 * ============================================================================ */

(function (global) {
  'use strict';

  function round2(num) {
    return Math.round((Number(num) || 0) * 100) / 100;
  }

  /* --------------------------------------------------------------------------
   * 1. File Download & Onscreen Preview Helpers
   * -------------------------------------------------------------------------- */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function escapeCsvCell(val) {
    const str = String(val == null ? '' : val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadCsvWithBom(headers, rows, filename) {
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map(row => row.map(escapeCsvCell).join(','))
    ];
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, filename);
  }

  function renderExportPreview(title, subtitle, headers, rows) {
    const box = document.getElementById('exportPreviewContainer');
    if (!box) return;

    if (!rows || rows.length === 0) {
      box.innerHTML = `
        <div class="text-xs text-slate-600">
          <strong class="text-slate-900">${PayrollStore.escapeHtml(title)}</strong> — No records found for the selected period.
        </div>
      `;
      return;
    }

    const thHtml = headers.map(h => `<th class="p-2 text-left whitespace-nowrap">${PayrollStore.escapeHtml(h)}</th>`).join('');
    const bodyHtml = rows.slice(0, 60).map(r => {
      const tds = r.map(cell => `<td class="p-2 whitespace-nowrap font-mono text-[11px]">${PayrollStore.escapeHtml(cell)}</td>`).join('');
      return `<tr class="hover:bg-[#EDF3F8]">${tds}</tr>`;
    }).join('');

    const truncNote = rows.length > 60
      ? `<p class="text-[11px] text-slate-500 mt-2">Showing first 60 of ${rows.length} exported rows. All ${rows.length} rows are included in the downloaded file.</p>`
      : '';

    box.innerHTML = `
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-sm font-bold text-slate-900">${PayrollStore.escapeHtml(title)}</h4>
            <p class="text-[11px] text-slate-600">${PayrollStore.escapeHtml(subtitle)}</p>
          </div>
          <span class="px-2.5 py-1 rounded bg-[#E5F3EC] text-[#1E523A] font-semibold text-[11px]">${rows.length} row(s) exported</span>
        </div>
        <div class="overflow-x-auto border border-[#D8E2EC] rounded bg-white">
          <table class="w-full text-left border-collapse text-xs">
            <thead class="bg-[#DCE7F2] text-slate-800 border-b border-[#B9CDE0]">
              <tr>${thHtml}</tr>
            </thead>
            <tbody class="divide-y divide-[#E5ECF2]">${bodyHtml}</tbody>
          </table>
        </div>
        ${truncNote}
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
   * 2. openHR Weekly & Monthly Pay-Run CSV Exports
   * -------------------------------------------------------------------------- */
  function exportOpenHrWeeklyCsv() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const wkRun = PayrollEngine.calculateWeeklyPayroll(state.activeWeekStart, { store });

    if (wkRun.lines.length === 0) {
      PayrollStore.showToast('No weekly payroll lines available to export for this week.', 'warning');
      return;
    }

    const headers = [
      'Branch_Code',
      'Period_Start',
      'Period_End',
      'Pilot_No',
      'Employee_Name',
      'ID_Passport_No',
      'Department',
      'Job_Title',
      'Pay_Type',
      'Rate_ZAR',
      'Normal_Hrs',
      'Sunday_Hrs',
      'Overtime_Hrs',
      'Public_Holiday_Hrs',
      'Paid_Leave_Hrs',
      'Normal_Pay',
      'Sunday_Pay',
      'Overtime_Pay',
      'Public_Holiday_Pay',
      'Leave_Pay',
      'Night_Taxi_Allowance',
      'Bonus_Incentive',
      'Meal_Allowance',
      'Gross_Remuneration',
      'UIF_Employee_1Pct',
      'UIF_Employer_1Pct',
      'Breakage_Deduction',
      'Uniform_Deduction',
      'Other_Deduction',
      'Loan_Deduction',
      'Total_Deductions',
      'Net_EFT_Pay',
      'Bank_Name',
      'Bank_Account',
      'Branch_Code_Bank'
    ];

    const rows = wkRun.lines.map(l => [
      storeMeta.code,
      l.weekStart,
      l.weekEnd,
      l.pilotNumber,
      l.fullName,
      l.idNumber,
      l.dept,
      l.jobTitle,
      l.payType,
      l.rate.toFixed(2),
      l.normalHours.toFixed(2),
      l.sundayHours.toFixed(2),
      l.overtimeHours.toFixed(2),
      l.publicHolidayHours.toFixed(2),
      l.leaveHours.toFixed(2),
      l.normalPay.toFixed(2),
      l.sundayPay.toFixed(2),
      l.overtimePay.toFixed(2),
      l.phPay.toFixed(2),
      l.leavePay.toFixed(2),
      l.taxiAllowance.toFixed(2),
      l.bonus.toFixed(2),
      l.mealAllowance.toFixed(2),
      l.grossRemuneration.toFixed(2),
      l.uifEmployee.toFixed(2),
      l.uifEmployer.toFixed(2),
      l.breakageDed.toFixed(2),
      l.uniformDed.toFixed(2),
      l.customDed.toFixed(2),
      l.loanDed.toFixed(2),
      l.totalDeductions.toFixed(2),
      l.netPay.toFixed(2),
      l.bankName,
      l.bankAccount,
      l.branchCode
    ]);

    const filename = `${storeMeta.code}_openHR_Weekly_${wkRun.weekStart}_to_${wkRun.weekEnd}.csv`;
    downloadCsvWithBom(headers, rows, filename);
    renderExportPreview(
      `openHR Weekly Pay-Run CSV (${wkRun.weekStart} to ${wkRun.weekEnd})`,
      `File: ${filename} • Total Net EFT: ${PayrollStore.formatZar(wkRun.summary.totalNetEft)}`,
      headers,
      rows
    );
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  function exportOpenHrMonthlyCsv() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const moRun = PayrollEngine.calculateMonthlyPayroll(state.activePayrollMonth, { store });

    if (moRun.lines.length === 0) {
      PayrollStore.showToast('No monthly salaried employees configured for this month.', 'warning');
      return;
    }

    const headers = [
      'Branch_Code',
      'Payroll_Month',
      'Pay_Date_Last_Friday',
      'Pilot_No',
      'Employee_Name',
      'ID_Passport_No',
      'Age_At_PayDate',
      'Department',
      'Job_Title',
      'POS_Hours_Logged',
      'Basic_Salary',
      'Staff_Meal_Allowance',
      'Monthly_Incentive',
      'Gross_Remuneration',
      'SARS_2026_27_PAYE',
      'UIF_Employee_1Pct',
      'UIF_Employer_1Pct',
      'SDL_Employer_1Pct',
      'Uniform_Deduction',
      'Loan_Deduction',
      'Other_Deduction',
      'Total_Deductions',
      'Net_EFT_Pay',
      'Bank_Name',
      'Bank_Account',
      'Branch_Code_Bank'
    ];

    const rows = moRun.lines.map(l => [
      storeMeta.code,
      l.monthStr,
      l.payDate,
      l.pilotNumber,
      l.fullName,
      l.idNumber,
      l.ageAtPayDate != null ? String(l.ageAtPayDate) : '',
      l.dept,
      l.jobTitle,
      l.posHoursLogged.toFixed(2),
      l.basicSalary.toFixed(2),
      l.mealAllowance.toFixed(2),
      l.incentive.toFixed(2),
      l.grossSalary.toFixed(2),
      l.paye.toFixed(2),
      l.uifEmployee.toFixed(2),
      l.uifEmployer.toFixed(2),
      l.sdlEmployer.toFixed(2),
      l.uniformDed.toFixed(2),
      l.loanDed.toFixed(2),
      l.customDed.toFixed(2),
      l.totalDeductions.toFixed(2),
      l.netPay.toFixed(2),
      l.bankName,
      l.bankAccount,
      l.branchCode
    ]);

    const filename = `${storeMeta.code}_openHR_Monthly_${moRun.monthStr}.csv`;
    downloadCsvWithBom(headers, rows, filename);
    renderExportPreview(
      `openHR Monthly Salaries CSV (${moRun.monthStr} — ${moRun.payDateLabel})`,
      `File: ${filename} • Total Net EFT: ${PayrollStore.formatZar(moRun.summary.netEftTotal)}`,
      headers,
      rows
    );
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 3. Dept of Employment & Labour uFiling Bulk Declaration CSV
   *    (Assigns Mon–Sun weekly pay runs by Sunday period-end date so monthly
   *     declared hours reconcile 1-to-1 with weekly remuneration)
   * -------------------------------------------------------------------------- */
  function splitFullNameForUfiling(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { firstNames: '', surname: '' };
    if (parts.length === 1) return { firstNames: parts[0], surname: parts[0] };
    const surname = parts[parts.length - 1];
    const firstNames = parts.slice(0, -1).join(' ');
    return { firstNames, surname };
  }

  function exportUfilingBulkCsv() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const targetMonth = (state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);

    // Weeks whose Sunday period-end falls in targetMonth (no straddling double-count)
    const monthWeeks = PayrollStore.getWeeksForMonth(targetMonth);
    const weeklyRuns = monthWeeks.map(wkStart => PayrollEngine.calculateWeeklyPayroll(wkStart, { store }));
    const monthlyRun = PayrollEngine.calculateMonthlyPayroll(targetMonth, { store });

    const aggMap = new Map();

    function ensureEmpRecord(emp) {
      if (!aggMap.has(emp.id)) {
        const nameParts = splitFullNameForUfiling(emp.fullName);
        const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, `${targetMonth}-28`);
        aggMap.set(emp.id, {
          emp,
          idNumber: String(emp.idNumber || '').replace(/\s+/g, ''),
          surname: nameParts.surname,
          firstNames: nameParts.firstNames,
          dob: idInfo.valid ? idInfo.dob : '',
          startDate: emp.startDate || '',
          endDate: emp.endDate || '',
          grossRemuneration: 0,
          uifRemuneration: 0,
          uifContributionTotal: 0,
          hoursWorked: 0
        });
      }
      return aggMap.get(emp.id);
    }

    // 1. Aggregate weekly wage runs ending in targetMonth
    weeklyRuns.forEach(run => {
      run.lines.forEach(line => {
        const emp = (store.employees || []).find(e => e.id === line.employeeId);
        if (!emp) return;
        const rec = ensureEmpRecord(emp);
        const lineHours = round2(
          line.normalHours + line.sundayHours + line.overtimeHours + line.publicHolidayHours + line.leaveHours
        );
        rec.grossRemuneration = round2(rec.grossRemuneration + line.grossRemuneration);
        rec.uifRemuneration = round2(rec.uifRemuneration + line.uifCappedRemuneration);
        rec.uifContributionTotal = round2(rec.uifContributionTotal + line.uifEmployee + line.uifEmployer);
        rec.hoursWorked = round2(rec.hoursWorked + lineHours);
      });
    });

    // 2. Aggregate monthly salaried employees for targetMonth
    monthlyRun.lines.forEach(line => {
      const emp = (store.employees || []).find(e => e.id === line.employeeId);
      if (!emp) return;
      const rec = ensureEmpRecord(emp);
      rec.grossRemuneration = round2(rec.grossRemuneration + line.grossSalary);
      rec.uifRemuneration = round2(rec.uifRemuneration + line.uifCappedRemuneration);
      rec.uifContributionTotal = round2(rec.uifContributionTotal + line.uifEmployee + line.uifEmployer);
      rec.hoursWorked = round2(rec.hoursWorked + (line.posHoursLogged > 0 ? line.posHoursLogged : 195));
    });

    // 3. Include any employee resigned in targetMonth with zero pay so termination code is declared
    (store.employees || []).forEach(emp => {
      if (emp.status === 'RESIGNED' && emp.endDate && emp.endDate.startsWith(targetMonth)) {
        ensureEmpRecord(emp);
      }
    });

    const records = Array.from(aggMap.values()).filter(
      r => r.grossRemuneration > 0 || r.hoursWorked > 0 || (r.endDate && r.endDate.startsWith(targetMonth))
    );

    if (records.length === 0) {
      PayrollStore.showToast(`No weekly runs (Sunday ending in ${targetMonth}) or monthly salaries found for uFiling.`, 'warning');
      return;
    }

    records.sort((a, b) => a.surname.localeCompare(b.surname) || a.firstNames.localeCompare(b.firstNames));

    const headers = [
      'Payroll_Month',
      'ID_or_Passport_Number',
      'Surname',
      'First_Names',
      'Date_of_Birth',
      'Employment_Start_Date',
      'Employment_End_Date',
      'Non_Contribution_Reason_Code',
      'Gross_Remuneration_ZAR',
      'Remuneration_Subject_To_UIF_ZAR',
      'Total_UIF_Contribution_2Pct_ZAR',
      'Total_Hours_Worked'
    ];

    const rows = records.map(r => {
      const emp = r.emp;
      let reasonCode = emp.uifNonContribReason || '';
      if (!reasonCode) {
        if (emp.status === 'RESIGNED' || (r.endDate && r.endDate.startsWith(targetMonth))) {
          reasonCode = '05'; // 05 = Resigned
        } else if (emp.uifExempt || r.uifContributionTotal === 0) {
          reasonCode = '08'; // Exempt / Non-contributor
        }
      }

      return [
        targetMonth,
        r.idNumber,
        r.surname,
        r.firstNames,
        r.dob,
        r.startDate,
        r.endDate,
        reasonCode,
        r.grossRemuneration.toFixed(2),
        r.uifRemuneration.toFixed(2),
        r.uifContributionTotal.toFixed(2),
        r.hoursWorked.toFixed(2)
      ];
    });

    const totalUif2Pct = round2(records.reduce((s, r) => s + r.uifContributionTotal, 0));
    const filename = `${storeMeta.code}_uFiling_Bulk_Declaration_${targetMonth}.csv`;
    downloadCsvWithBom(headers, rows, filename);
    renderExportPreview(
      `Dept of Labour uFiling Bulk Declaration CSV (${targetMonth})`,
      `Weeks included (Sunday in ${targetMonth}): ${monthWeeks.join(', ') || 'None'} • Combined 2% UIF: ${PayrollStore.formatZar(totalUif2Pct)}`,
      headers,
      rows
    );
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 4. Formula-Preserving xlsx-js-style Excel Exports
   * -------------------------------------------------------------------------- */
  function ensureXlsxLoaded() {
    if (typeof window.XLSX === 'undefined') {
      PayrollStore.showToast('Excel library (xlsx-js-style) is not loaded. Refresh the page.', 'error');
      return false;
    }
    return true;
  }

  function makeCellStyle(opts) {
    const o = opts || {};
    const style = {
      font: {
        name: 'Calibri',
        sz: o.sz || 10,
        bold: Boolean(o.bold),
        color: { rgb: o.fontColor || '1E293B' }
      },
      alignment: {
        horizontal: o.align || 'left',
        vertical: 'center',
        wrapText: Boolean(o.wrap)
      }
    };
    if (o.fillRgb) {
      style.fill = { patternType: 'solid', fgColor: { rgb: o.fillRgb } };
    }
    if (o.border) {
      const side = { style: 'thin', color: { rgb: 'CBD5E1' } };
      style.border = { top: side, bottom: side, left: side, right: side };
    }
    if (o.totalBorder) {
      style.border = {
        top: { style: 'thin', color: { rgb: '475569' } },
        bottom: { style: 'double', color: { rgb: '1E293B' } }
      };
    }
    if (o.numFmt) {
      style.numFmt = o.numFmt;
    }
    return style;
  }

  function exportPnLJournalExcel() {
    if (!ensureXlsxLoaded()) return;

    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();
    const targetMonth = (state.activePayrollMonth || PayrollStore.todayISO().slice(0, 7)).slice(0, 7);
    const activeWeek = state.activeWeekStart;

    const wkRun = PayrollEngine.calculateWeeklyPayroll(activeWeek, { store });
    const monthWeeks = PayrollStore.getWeeksForMonth(targetMonth);
    const monthWkRuns = monthWeeks.map(w => PayrollEngine.calculateWeeklyPayroll(w, { store }));
    const moRun = PayrollEngine.calculateMonthlyPayroll(targetMonth, { store });

    // Bucket helpers for BOH vs FOH vs Shared Managers (48% BOH / 52% FOH)
    function summarizeWeeklyLines(lines) {
      const buckets = {
        bohWages: 0,
        bohTaxi: 0,
        bohUifEr: 0,
        fohWages: 0,
        fohTaxi: 0,
        fohUifEr: 0,
        mgrWages: 0,
        mgrTaxi: 0,
        mgrUifEr: 0
      };
      lines.forEach(l => {
        const isMgr = String(l.dept || '').startsWith('MANAGER');
        if (isMgr && l.pnlDeptGroup === 'SPLIT') {
          buckets.mgrWages = round2(buckets.mgrWages + l.grossRemuneration);
          buckets.mgrTaxi = round2(buckets.mgrTaxi + l.taxiAllowance);
          buckets.mgrUifEr = round2(buckets.mgrUifEr + l.uifEmployer);
        } else if (l.pnlDeptGroup === 'BOH') {
          buckets.bohWages = round2(buckets.bohWages + l.grossRemuneration);
          buckets.bohTaxi = round2(buckets.bohTaxi + l.taxiAllowance);
          buckets.bohUifEr = round2(buckets.bohUifEr + l.uifEmployer);
        } else {
          buckets.fohWages = round2(buckets.fohWages + l.grossRemuneration);
          buckets.fohTaxi = round2(buckets.fohTaxi + l.taxiAllowance);
          buckets.fohUifEr = round2(buckets.fohUifEr + l.uifEmployer);
        }
      });
      return buckets;
    }

    const activeWkBuckets = summarizeWeeklyLines(wkRun.lines);
    const allMonthWeeklyLines = monthWkRuns.reduce((acc, r) => acc.concat(r.lines), []);
    const monthWkBuckets = summarizeWeeklyLines(allMonthWeeklyLines);

    // Monthly Salaried Breakdown
    let moBohGross = 0, moBohUifEr = 0, moBohSdlEr = 0;
    let moFohGross = 0, moFohUifEr = 0, moFohSdlEr = 0;
    let moSplitGross = 0, moSplitUifEr = 0, moSplitSdlEr = 0;

    moRun.lines.forEach(l => {
      if (l.pnlDeptGroup === 'BOH') {
        moBohGross = round2(moBohGross + l.grossSalary);
        moBohUifEr = round2(moBohUifEr + l.uifEmployer);
        moBohSdlEr = round2(moBohSdlEr + l.sdlEmployer);
      } else if (l.pnlDeptGroup === 'FOH') {
        moFohGross = round2(moFohGross + l.grossSalary);
        moFohUifEr = round2(moFohUifEr + l.uifEmployer);
        moFohSdlEr = round2(moFohSdlEr + l.sdlEmployer);
      } else {
        moSplitGross = round2(moSplitGross + l.grossSalary);
        moSplitUifEr = round2(moSplitUifEr + l.uifEmployer);
        moSplitSdlEr = round2(moSplitSdlEr + l.sdlEmployer);
      }
    });

    const wb = XLSX.utils.book_new();
    const ws = {};

    function setCell(r, c, val, style) {
      const ref = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
      if (val && typeof val === 'object' && val.f) {
        ws[ref] = { t: 'n', f: val.f, s: style };
      } else if (typeof val === 'number') {
        ws[ref] = { t: 'n', v: val, s: style };
      } else {
        ws[ref] = { t: 's', v: String(val == null ? '' : val), s: style };
      }
    }

    const titleStyle = makeCellStyle({ sz: 13, bold: true, fontColor: '1E3B56' });
    const subStyle = makeCellStyle({ sz: 10, fontColor: '475569' });
    const hdrStyle = makeCellStyle({ bold: true, fillRgb: 'DCE7F2', fontColor: '1E293B', border: true, align: 'center' });
    const txtStyle = makeCellStyle({ border: true, align: 'left' });
    const numStyle = makeCellStyle({ border: true, align: 'right', numFmt: '#,##0.00' });
    const totTxtStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'left' });
    const totNumStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'right', numFmt: '#,##0.00' });

    setCell(1, 1, `${storeMeta.name} — P&L Wage & Salary Allocation Journal (${targetMonth})`, titleStyle);
    setCell(2, 1, `Generated: ${PayrollStore.todayISO()} | Active Week: ${wkRun.weekStart} to ${wkRun.weekEnd} | Month Weeks Included: ${monthWeeks.length}`, subStyle);

    const headers = [
      'P&L Cost Category',
      'BOH Direct (100%)',
      'FOH Direct (100%)',
      'Shared Managers (100%)',
      'BOH Allocated (48%)',
      'FOH Allocated (52%)',
      'Total P&L Expense'
    ];
    headers.forEach((h, i) => setCell(4, i + 1, h, hdrStyle));

    const journalRows = [
      ['Active Week — Gross Wages (' + wkRun.weekStart + ')', activeWkBuckets.bohWages, activeWkBuckets.fohWages, activeWkBuckets.mgrWages],
      ['Active Week — Night Taxi Allowance', activeWkBuckets.bohTaxi, activeWkBuckets.fohTaxi, activeWkBuckets.mgrTaxi],
      ['Active Week — Employer UIF (1%)', activeWkBuckets.bohUifEr, activeWkBuckets.fohUifEr, activeWkBuckets.mgrUifEr],
      ['Month Weekly Runs — Gross Wages (' + monthWeeks.length + ' wks)', monthWkBuckets.bohWages, monthWkBuckets.fohWages, monthWkBuckets.mgrWages],
      ['Month Weekly Runs — Night Taxi Allowance', monthWkBuckets.bohTaxi, monthWkBuckets.fohTaxi, monthWkBuckets.mgrTaxi],
      ['Month Weekly Runs — Employer UIF (1%)', monthWkBuckets.bohUifEr, monthWkBuckets.fohUifEr, monthWkBuckets.mgrUifEr],
      ['Monthly Salaries — Gross Remuneration (' + targetMonth + ')', moBohGross, moFohGross, moSplitGross],
      ['Monthly Salaries — Employer UIF (1%)', moBohUifEr, moFohUifEr, moSplitUifEr],
      ['Monthly Salaries — Employer SDL (1%)', moBohSdlEr, moFohSdlEr, moSplitSdlEr]
    ];

    journalRows.forEach((jr, idx) => {
      const r = 5 + idx;
      setCell(r, 1, jr[0], txtStyle);
      setCell(r, 2, jr[1], numStyle);
      setCell(r, 3, jr[2], numStyle);
      setCell(r, 4, jr[3], numStyle);
      // BOH Allocated = BOH Direct + 48% of Shared Managers
      setCell(r, 5, { f: `ROUND(B${r}+(D${r}*0.48),2)` }, numStyle);
      // FOH Allocated = FOH Direct + 52% of Shared Managers
      setCell(r, 6, { f: `ROUND(C${r}+(D${r}*0.52),2)` }, numStyle);
      // Total P&L Expense = BOH Allocated + FOH Allocated
      setCell(r, 7, { f: `ROUND(E${r}+F${r},2)` }, numStyle);
    });

    // Total Monthly P&L Labour Row (Rows 8 to 13 = Month Weekly Runs + Monthly Salaries)
    const totRow = 14;
    setCell(totRow, 1, `TOTAL MONTHLY P&L LABOUR (${targetMonth})`, totTxtStyle);
    for (let c = 2; c <= 7; c++) {
      const colLet = XLSX.utils.encode_col(c - 1);
      setCell(totRow, c, { f: `ROUND(SUM(${colLet}8:${colLet}13),2)` }, totNumStyle);
    }

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totRow - 1, c: 6 } });
    ws['!cols'] = [
      { wch: 44 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 20 }, { wch: 20 }
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'P&L Labour Journal');

    const filename = `${storeMeta.code}_PnL_Labour_Journal_${targetMonth}.xlsx`;
    XLSX.writeFile(wb, filename);

    // Render onscreen preview
    const previewRows = journalRows.map(jr => {
      const bohAlloc = round2(jr[1] + jr[3] * 0.48);
      const fohAlloc = round2(jr[2] + jr[3] * 0.52);
      const tot = round2(bohAlloc + fohAlloc);
      return [
        jr[0],
        jr[1].toFixed(2),
        jr[2].toFixed(2),
        jr[3].toFixed(2),
        bohAlloc.toFixed(2),
        fohAlloc.toFixed(2),
        tot.toFixed(2)
      ];
    });
    renderExportPreview(
      `BOH / FOH / Managers P&L Journal (${targetMonth})`,
      `File: ${filename} • Shared Managers allocated 48% BOH / 52% FOH with live Excel SUM/ROUND formulas`,
      headers,
      previewRows
    );
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  function exportFullMasterWorkbook() {
    if (!ensureXlsxLoaded()) return;

    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();

    const tsSheet = HoursRules.calculateWeeklyTimesheet(state.activeWeekStart, { store });
    const wkRun = PayrollEngine.calculateWeeklyPayroll(state.activeWeekStart, { store });
    const moRun = PayrollEngine.calculateMonthlyPayroll(state.activePayrollMonth, { store });

    const wb = XLSX.utils.book_new();

    const titleStyle = makeCellStyle({ sz: 13, bold: true, fontColor: '1E3B56' });
    const subStyle = makeCellStyle({ sz: 10, fontColor: '475569' });
    const hdrStyle = makeCellStyle({ bold: true, fillRgb: 'DCE7F2', fontColor: '1E293B', border: true, align: 'center' });
    const txtStyle = makeCellStyle({ border: true, align: 'left' });
    const ctrStyle = makeCellStyle({ border: true, align: 'center' });
    const hrsStyle = makeCellStyle({ border: true, align: 'right', numFmt: '0.00' });
    const intStyle = makeCellStyle({ border: true, align: 'right', numFmt: '#,##0' });
    const curStyle = makeCellStyle({ border: true, align: 'right', numFmt: '#,##0.00' });
    const totTxtStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'left' });
    const totHrsStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'right', numFmt: '0.00' });
    const totIntStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'right', numFmt: '#,##0' });
    const totCurStyle = makeCellStyle({ bold: true, fillRgb: 'E5F3EC', fontColor: '1E523A', totalBorder: true, align: 'right', numFmt: '#,##0.00' });

    function writeCell(ws, r, c, val, style) {
      const ref = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
      if (val && typeof val === 'object' && val.f) {
        ws[ref] = { t: 'n', f: val.f, s: style };
      } else if (typeof val === 'number') {
        ws[ref] = { t: 'n', v: val, s: style };
      } else {
        ws[ref] = { t: 's', v: String(val == null ? '' : val), s: style };
      }
    }

    /* ---------------- TAB 1: WEEKLY HOURS ---------------- */
    const ws1 = {};
    writeCell(ws1, 1, 1, `${storeMeta.name} — Weekly Timesheet Hours (${tsSheet.weekStart} to ${tsSheet.weekEnd})`, titleStyle);
    writeCell(ws1, 2, 1, `Generated: ${PayrollStore.todayISO()}`, subStyle);

    const h1 = [
      'Pilot #', 'Employee Name', 'Dept',
      'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
      'Normal Hrs', 'OT 1.5x Hrs', 'Sun 1.5x Hrs', 'PH 2.0x Hrs', 'Total Hrs', 'Taxi Trips'
    ];
    h1.forEach((h, i) => writeCell(ws1, 4, i + 1, h, hdrStyle));

    tsSheet.rows.forEach((row, idx) => {
      const r = 5 + idx;
      writeCell(ws1, r, 1, row.pilotNumber || '-', ctrStyle);
      writeCell(ws1, r, 2, row.fullName, txtStyle);
      writeCell(ws1, r, 3, row.dept, ctrStyle);
      row.dailyList.forEach((dc, dIdx) => {
        writeCell(ws1, r, 4 + dIdx, round2(dc.decimalHours || 0), hrsStyle);
      });
      writeCell(ws1, r, 11, round2(row.normalHours), hrsStyle);
      writeCell(ws1, r, 12, round2(row.overtimeHours), hrsStyle);
      writeCell(ws1, r, 13, round2(row.sundayHours), hrsStyle);
      writeCell(ws1, r, 14, round2(row.publicHolidayHours), hrsStyle);
      writeCell(ws1, r, 15, { f: `ROUND(SUM(D${r}:J${r}),2)` }, hrsStyle);
      writeCell(ws1, r, 16, row.taxiTrips || 0, intStyle);
    });

    const end1 = Math.max(5, 4 + tsSheet.rows.length);
    const tot1 = end1 + 1;
    writeCell(ws1, tot1, 1, '', totTxtStyle);
    writeCell(ws1, tot1, 2, 'TOTAL WEEKLY HOURS', totTxtStyle);
    writeCell(ws1, tot1, 3, '', totTxtStyle);
    for (let c = 4; c <= 15; c++) {
      const colLet = XLSX.utils.encode_col(c - 1);
      writeCell(ws1, tot1, c, tsSheet.rows.length > 0 ? { f: `ROUND(SUM(${colLet}5:${colLet}${end1}),2)` } : 0, totHrsStyle);
    }
    writeCell(ws1, tot1, 16, tsSheet.rows.length > 0 ? { f: `SUM(P5:P${end1})` } : 0, totIntStyle);

    ws1['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: tot1 - 1, c: 15 } });
    ws1['!cols'] = [
      { wch: 9 }, { wch: 26 }, { wch: 15 },
      { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 },
      { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 10 }
    ];
    XLSX.utils.book_append_sheet(wb, ws1, '1. Weekly Hours');

    /* ---------------- TAB 2: WEEKLY WAGES & 10% CASH DRAW ---------------- */
    const ws2 = {};
    writeCell(ws2, 1, 1, `${storeMeta.name} — Weekly Wages & 10% Cash Draw (${wkRun.weekStart} to ${wkRun.weekEnd})`, titleStyle);
    writeCell(ws2, 2, 1, `Generated: ${PayrollStore.todayISO()}`, subStyle);

    const h2 = [
      'Pilot #', 'Employee Name', 'Dept', 'Pay Type', 'Rate (R)',
      'Normal Pay', 'Sun 1.5x Pay', 'OT 1.5x Pay', 'PH 2.0x Pay', 'Leave Pay',
      'Night Taxi', 'Bonus & Meal', 'Gross Remun.',
      'UIF (1%)', 'Brk/Uni/Other', 'Loan Ded.',
      'Net EFT Pay', '10% Cash Draw', '90% Bank EFT'
    ];
    h2.forEach((h, i) => writeCell(ws2, 4, i + 1, h, hdrStyle));

    wkRun.lines.forEach((l, idx) => {
      const r = 5 + idx;
      writeCell(ws2, r, 1, l.pilotNumber || '-', ctrStyle);
      writeCell(ws2, r, 2, l.fullName, txtStyle);
      writeCell(ws2, r, 3, l.dept, ctrStyle);
      writeCell(ws2, r, 4, l.payType, ctrStyle);
      writeCell(ws2, r, 5, l.rate, curStyle);
      writeCell(ws2, r, 6, l.normalPay, curStyle);
      writeCell(ws2, r, 7, l.sundayPay, curStyle);
      writeCell(ws2, r, 8, l.overtimePay, curStyle);
      writeCell(ws2, r, 9, l.phPay, curStyle);
      writeCell(ws2, r, 10, l.leavePay, curStyle);
      writeCell(ws2, r, 11, l.taxiAllowance, curStyle);
      writeCell(ws2, r, 12, round2(l.bonus + l.mealAllowance), curStyle);
      writeCell(ws2, r, 13, { f: `ROUND(SUM(F${r}:J${r})+L${r},2)` }, curStyle);
      writeCell(ws2, r, 14, l.uifEmployee, curStyle);
      writeCell(ws2, r, 15, l.brkUniTotal, curStyle);
      writeCell(ws2, r, 16, l.loanDed, curStyle);
      writeCell(ws2, r, 17, { f: `ROUND(MAX(0,M${r}+K${r}-SUM(N${r}:P${r})),2)` }, curStyle);
      writeCell(ws2, r, 18, { f: `ROUND(Q${r}*0.10,2)` }, curStyle);
      writeCell(ws2, r, 19, { f: `ROUND(Q${r}-R${r},2)` }, curStyle);
    });

    const end2 = Math.max(5, 4 + wkRun.lines.length);
    const tot2 = end2 + 1;
    writeCell(ws2, tot2, 1, '', totTxtStyle);
    writeCell(ws2, tot2, 2, 'TOTAL WEEKLY WAGES', totTxtStyle);
    writeCell(ws2, tot2, 3, '', totTxtStyle);
    writeCell(ws2, tot2, 4, '', totTxtStyle);
    writeCell(ws2, tot2, 5, '', totTxtStyle);
    for (let c = 6; c <= 19; c++) {
      const colLet = XLSX.utils.encode_col(c - 1);
      writeCell(ws2, tot2, c, wkRun.lines.length > 0 ? { f: `ROUND(SUM(${colLet}5:${colLet}${end2}),2)` } : 0, totCurStyle);
    }

    ws2['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: tot2 - 1, c: 18 } });
    ws2['!cols'] = [
      { wch: 9 }, { wch: 25 }, { wch: 14 }, { wch: 15 }, { wch: 11 },
      { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 11 },
      { wch: 11 }, { wch: 12 }, { wch: 13 },
      { wch: 10 }, { wch: 12 }, { wch: 11 },
      { wch: 13 }, { wch: 13 }, { wch: 13 }
    ];
    XLSX.utils.book_append_sheet(wb, ws2, '2. Weekly Wages & Cash');

    /* ---------------- TAB 3: MONTHLY SALARIES (SARS PAYE) ---------------- */
    const ws3 = {};
    writeCell(ws3, 1, 1, `${storeMeta.name} — Monthly Salaries & SARS 2026/27 PAYE (${moRun.monthStr} • Pay Date: ${moRun.payDate})`, titleStyle);
    writeCell(ws3, 2, 1, `Generated: ${PayrollStore.todayISO()}`, subStyle);

    const h3 = [
      'Employee Name', 'ID / Passport', 'Age', 'Dept', 'POS Hrs',
      'Basic Salary', 'Staff Meals', 'Incentive', 'Gross Salary',
      'SARS PAYE', 'UIF Emp (1%)', 'Uni / Loan / Ded', 'Total Deductions',
      'Net EFT Pay', 'UIF Er (1%)', 'SDL Er (1%)'
    ];
    h3.forEach((h, i) => writeCell(ws3, 4, i + 1, h, hdrStyle));

    moRun.lines.forEach((l, idx) => {
      const r = 5 + idx;
      writeCell(ws3, r, 1, l.fullName, txtStyle);
      writeCell(ws3, r, 2, l.idNumber || '-', ctrStyle);
      writeCell(ws3, r, 3, l.ageAtPayDate != null ? l.ageAtPayDate : '-', ctrStyle);
      writeCell(ws3, r, 4, l.dept, ctrStyle);
      writeCell(ws3, r, 5, l.posHoursLogged, hrsStyle);
      writeCell(ws3, r, 6, l.basicSalary, curStyle);
      writeCell(ws3, r, 7, l.mealAllowance, curStyle);
      writeCell(ws3, r, 8, l.incentive, curStyle);
      writeCell(ws3, r, 9, { f: `ROUND(SUM(F${r}:H${r}),2)` }, curStyle);
      writeCell(ws3, r, 10, l.paye, curStyle);
      writeCell(ws3, r, 11, l.uifEmployee, curStyle);
      writeCell(ws3, r, 12, l.uniLoanTotal, curStyle);
      writeCell(ws3, r, 13, { f: `ROUND(SUM(J${r}:L${r}),2)` }, curStyle);
      writeCell(ws3, r, 14, { f: `ROUND(MAX(0,I${r}-M${r}),2)` }, curStyle);
      writeCell(ws3, r, 15, l.uifEmployer, curStyle);
      writeCell(ws3, r, 16, l.sdlEmployer, curStyle);
    });

    const end3 = Math.max(5, 4 + moRun.lines.length);
    const tot3 = end3 + 1;
    writeCell(ws3, tot3, 1, 'TOTAL MONTHLY SALARIES', totTxtStyle);
    writeCell(ws3, tot3, 2, '', totTxtStyle);
    writeCell(ws3, tot3, 3, '', totTxtStyle);
    writeCell(ws3, tot3, 4, '', totTxtStyle);
    writeCell(ws3, tot3, 5, moRun.lines.length > 0 ? { f: `ROUND(SUM(E5:E${end3}),2)` } : 0, totHrsStyle);
    for (let c = 6; c <= 16; c++) {
      const colLet = XLSX.utils.encode_col(c - 1);
      writeCell(ws3, tot3, c, moRun.lines.length > 0 ? { f: `ROUND(SUM(${colLet}5:${colLet}${end3}),2)` } : 0, totCurStyle);
    }

    ws3['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: tot3 - 1, c: 15 } });
    ws3['!cols'] = [
      { wch: 25 }, { wch: 16 }, { wch: 6 }, { wch: 15 }, { wch: 10 },
      { wch: 13 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
      { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 },
      { wch: 13 }, { wch: 12 }, { wch: 12 }
    ];
    XLSX.utils.book_append_sheet(wb, ws3, '3. Monthly Salaries');

    const filename = `${storeMeta.code}_Master_Hours_Wages_${wkRun.weekStart}.xlsx`;
    XLSX.writeFile(wb, filename);

    // Show quick preview of Weekly Wages summary
    const previewHeaders = ['Pilot #', 'Employee', 'Dept', 'Gross', 'Total Ded.', 'Net EFT', '10% Cash', '90% Bank EFT'];
    const previewRows = wkRun.lines.map(l => {
      const cash10 = round2(l.netPay * 0.10);
      const bank90 = round2(l.netPay - cash10);
      return [
        l.pilotNumber || '-',
        l.fullName,
        l.dept,
        l.grossRemuneration.toFixed(2),
        l.totalDeductions.toFixed(2),
        l.netPay.toFixed(2),
        cash10.toFixed(2),
        bank90.toFixed(2)
      ];
    });
    renderExportPreview(
      `Complete 3-Tab Master Workbook (${wkRun.weekStart} & ${moRun.monthStr})`,
      `File: ${filename} • Includes 1. Weekly Hours, 2. Weekly Wages & 10% Cash Draw, and 3. Monthly Salaries with live formulas`,
      previewHeaders,
      previewRows
    );
    PayrollStore.showToast(`Downloaded ${filename}`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 5. BCEA Section 32 Printable / PDF Payslip Modal Generator
   * -------------------------------------------------------------------------- */
  function buildWeeklyPayslipCardHtml(line, storeMeta) {
    const rateLabel = line.payType === 'WEEKLY_FIXED'
      ? `${PayrollStore.formatZar(line.rate)} / week (Eff. ${PayrollStore.formatZar(line.effectiveHourlyRate)}/hr)`
      : `${PayrollStore.formatZar(line.rate)} / hour`;

    const bankText = [line.bankName, line.bankAccount, line.branchCode].filter(Boolean).join(' • ') || 'On file';

    const shortfallBanner = line.unrecoveredShortfall > 0
      ? `<div style="margin-top:6px;padding:4px 8px;background:#FBEAEA;border:1px solid #ECC6C6;color:#7F2D2D;font-size:11px;font-weight:600;">Notice: Unrecovered deduction shortfall of ${PayrollStore.formatZar(line.unrecoveredShortfall)} carried forward.</div>`
      : '';

    const deferredBanner = line.breakageDeferred > 0
      ? `<div style="margin-top:6px;padding:4px 8px;background:#FBF3E4;border:1px solid #EAD6B3;color:#73511B;font-size:11px;">BCEA Sec 34 (25% Cap): ${PayrollStore.formatZar(line.breakageDeferred)} breakage deferred to next pay period.</div>`
      : '';

    return `
      <div class="payslip-card bg-white border border-slate-300 rounded-md p-4 shadow-sm text-xs text-slate-800" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="flex flex-wrap justify-between items-start border-b border-slate-300 pb-2 mb-3 gap-2">
          <div>
            <div class="text-sm font-bold text-slate-900">${PayrollStore.escapeHtml(storeMeta.name)}</div>
            <div class="text-[11px] text-slate-500">${PayrollStore.escapeHtml(storeMeta.location || 'South Africa')} &bull; BCEA Section 32 Itemized Payslip</div>
          </div>
          <div class="text-right">
            <div class="font-bold text-slate-900">Pay Period: ${PayrollStore.escapeHtml(line.weekStart)} to ${PayrollStore.escapeHtml(line.weekEnd)}</div>
            <div class="text-[11px] text-slate-500">Pay Date: ${PayrollStore.escapeHtml(line.weekEnd)} (Weekly Run)</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded p-2 mb-3 text-[11px]">
          <div><span class="text-slate-500 block">Employee Name</span><strong>${PayrollStore.escapeHtml(line.fullName)}</strong> ${line.pilotNumber ? `(#${PayrollStore.escapeHtml(line.pilotNumber)})` : ''}</div>
          <div><span class="text-slate-500 block">ID / Passport No.</span><strong class="font-mono">${PayrollStore.escapeHtml(line.idNumber || 'Not on file')}</strong></div>
          <div><span class="text-slate-500 block">Position &amp; Dept</span><strong>${PayrollStore.escapeHtml(line.jobTitle || '-')} (${PayrollStore.escapeHtml(line.dept)})</strong></div>
          <div><span class="text-slate-500 block">Ordinary Rate</span><strong class="font-mono">${PayrollStore.escapeHtml(rateLabel)}</strong></div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <!-- EARNINGS -->
          <div class="border border-slate-200 rounded overflow-hidden">
            <div class="bg-[#DCE7F2] px-2.5 py-1 font-bold text-slate-800">Earnings &amp; Allowances</div>
            <table class="w-full text-[11px]">
              <tbody class="divide-y divide-slate-100">
                <tr><td class="p-1.5">Normal Hours (${line.normalHours.toFixed(2)} h)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.normalPay)}</td></tr>
                <tr><td class="p-1.5">Sunday Hours 1.5x (${line.sundayHours.toFixed(2)} h)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.sundayPay)}</td></tr>
                <tr><td class="p-1.5">Overtime 1.5x (${line.overtimeHours.toFixed(2)} h)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.overtimePay)}</td></tr>
                <tr><td class="p-1.5">Public Holiday 2.0x (${line.publicHolidayHours.toFixed(2)} h)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.phPay)}</td></tr>
                <tr><td class="p-1.5">Paid Leave (${line.leaveHours.toFixed(2)} h)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.leavePay)}</td></tr>
                <tr><td class="p-1.5">Bonus / Incentive</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.bonus)}</td></tr>
                <tr><td class="p-1.5">Staff Meal Allowance</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.mealAllowance)}</td></tr>
                <tr><td class="p-1.5">Night Shift Taxi Allowance (${line.taxiTrips} trips)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.taxiAllowance)}</td></tr>
              </tbody>
              <tfoot class="bg-slate-100 font-bold border-t border-slate-300">
                <tr><td class="p-1.5">Total Gross Earnings</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.totalEarningsWithTaxi)}</td></tr>
              </tfoot>
            </table>
          </div>

          <!-- DEDUCTIONS -->
          <div class="border border-slate-200 rounded overflow-hidden flex flex-col justify-between">
            <div>
              <div class="bg-[#FBEAEA] px-2.5 py-1 font-bold text-[#7F2D2D]">Statutory &amp; Authorized Deductions</div>
              <table class="w-full text-[11px]">
                <tbody class="divide-y divide-slate-100">
                  <tr><td class="p-1.5">UIF Employee Contribution (1%)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.uifEmployee)}</td></tr>
                  <tr><td class="p-1.5">Breakage / Cash Shortage (Signed)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.breakageDed)}</td></tr>
                  <tr><td class="p-1.5">Uniform Installment</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.uniformDed)}</td></tr>
                  <tr><td class="p-1.5">Staff Advance / Loan Installment</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.loanDed)}</td></tr>
                  <tr><td class="p-1.5">Other Authorized Deduction</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.customDed)}</td></tr>
                </tbody>
              </table>
            </div>
            <table class="w-full text-[11px] bg-slate-100 font-bold border-t border-slate-300">
              <tr><td class="p-1.5">Total Deductions</td><td class="p-1.5 text-right font-mono text-[#7F2D2D]">-${PayrollStore.formatZar(line.totalDeductions)}</td></tr>
            </table>
          </div>
        </div>

        ${shortfallBanner}
        ${deferredBanner}

        <div class="mt-3 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div class="text-slate-600">
            <div><strong>Bank EFT Details:</strong> ${PayrollStore.escapeHtml(bankText)}</div>
            <div><strong>Employer Statutory Contribution:</strong> UIF (1%) ${PayrollStore.formatZar(line.uifEmployer)}</div>
          </div>
          <div class="px-3 py-1.5 rounded bg-[#E5F3EC] border border-[#BFE0CF] text-[#1E523A] text-sm font-bold font-mono">
            NET PAY: ${PayrollStore.formatZar(line.netPay)}
          </div>
        </div>
      </div>
    `;
  }

  function buildMonthlyPayslipCardHtml(line, storeMeta) {
    const bankText = [line.bankName, line.bankAccount, line.branchCode].filter(Boolean).join(' • ') || 'On file';
    const shortfallBanner = line.unrecoveredShortfall > 0
      ? `<div style="margin-top:6px;padding:4px 8px;background:#FBEAEA;border:1px solid #ECC6C6;color:#7F2D2D;font-size:11px;font-weight:600;">Notice: Unrecovered deduction shortfall of ${PayrollStore.formatZar(line.unrecoveredShortfall)} carried forward.</div>`
      : '';

    return `
      <div class="payslip-card bg-white border border-slate-300 rounded-md p-4 shadow-sm text-xs text-slate-800" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="flex flex-wrap justify-between items-start border-b border-slate-300 pb-2 mb-3 gap-2">
          <div>
            <div class="text-sm font-bold text-slate-900">${PayrollStore.escapeHtml(storeMeta.name)}</div>
            <div class="text-[11px] text-slate-500">${PayrollStore.escapeHtml(storeMeta.location || 'South Africa')} &bull; BCEA Section 32 Monthly Salary Payslip</div>
          </div>
          <div class="text-right">
            <div class="font-bold text-slate-900">Payroll Month: ${PayrollStore.escapeHtml(line.monthStr)}</div>
            <div class="text-[11px] text-slate-500">Pay Date: ${PayrollStore.escapeHtml(line.payDateLabel)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded p-2 mb-3 text-[11px]">
          <div><span class="text-slate-500 block">Employee Name</span><strong>${PayrollStore.escapeHtml(line.fullName)}</strong></div>
          <div><span class="text-slate-500 block">ID / Passport (Age)</span><strong class="font-mono">${PayrollStore.escapeHtml(line.idNumber || 'Not on file')}${line.ageAtPayDate != null ? ` (${line.ageAtPayDate}y)` : ''}</strong></div>
          <div><span class="text-slate-500 block">Position &amp; Dept</span><strong>${PayrollStore.escapeHtml(line.jobTitle || '-')} (${PayrollStore.escapeHtml(line.dept)})</strong></div>
          <div><span class="text-slate-500 block">POS Hours Logged</span><strong class="font-mono">${line.posHoursLogged.toFixed(2)} h</strong></div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="border border-slate-200 rounded overflow-hidden flex flex-col justify-between">
            <div>
              <div class="bg-[#DCE7F2] px-2.5 py-1 font-bold text-slate-800">Monthly Earnings</div>
              <table class="w-full text-[11px]">
                <tbody class="divide-y divide-slate-100">
                  <tr><td class="p-1.5">Basic Monthly Salary</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.basicSalary)}</td></tr>
                  <tr><td class="p-1.5">Monthly Staff Meal Allowance</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.mealAllowance)}</td></tr>
                  <tr><td class="p-1.5">Performance Bonus / Incentive</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.incentive)}</td></tr>
                </tbody>
              </table>
            </div>
            <table class="w-full text-[11px] bg-slate-100 font-bold border-t border-slate-300">
              <tr><td class="p-1.5">Gross Remuneration</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.grossSalary)}</td></tr>
            </table>
          </div>

          <div class="border border-slate-200 rounded overflow-hidden flex flex-col justify-between">
            <div>
              <div class="bg-[#FBEAEA] px-2.5 py-1 font-bold text-[#7F2D2D]">Tax &amp; Deductions (SARS 2026/27)</div>
              <table class="w-full text-[11px]">
                <tbody class="divide-y divide-slate-100">
                  <tr><td class="p-1.5">PAYE Income Tax (Age-Rebate Adjusted)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.paye)}</td></tr>
                  <tr><td class="p-1.5">UIF Employee Contribution (1%)</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.uifEmployee)}</td></tr>
                  <tr><td class="p-1.5">Uniform Installment</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.uniformDed)}</td></tr>
                  <tr><td class="p-1.5">Staff Loan Installment</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.loanDed)}</td></tr>
                  <tr><td class="p-1.5">Other Authorized Deduction</td><td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(line.customDed)}</td></tr>
                </tbody>
              </table>
            </div>
            <table class="w-full text-[11px] bg-slate-100 font-bold border-t border-slate-300">
              <tr><td class="p-1.5">Total Deductions</td><td class="p-1.5 text-right font-mono text-[#7F2D2D]">-${PayrollStore.formatZar(line.totalDeductions)}</td></tr>
            </table>
          </div>
        </div>

        ${shortfallBanner}

        <div class="mt-3 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div class="text-slate-600">
            <div><strong>Bank EFT Details:</strong> ${PayrollStore.escapeHtml(bankText)}</div>
            <div><strong>Employer Statutory Contributions:</strong> UIF (1%) ${PayrollStore.formatZar(line.uifEmployer)} | SDL (1%) ${PayrollStore.formatZar(line.sdlEmployer)}</div>
          </div>
          <div class="px-3 py-1.5 rounded bg-[#E5F3EC] border border-[#BFE0CF] text-[#1E523A] text-sm font-bold font-mono">
            NET PAY: ${PayrollStore.formatZar(line.netPay)}
          </div>
        </div>
      </div>
    `;
  }

  function openPayslipModal(mode, singleEmployeeId) {
    const modal = document.getElementById('payslipPrintModal');
    const area = document.getElementById('payslipPrintArea');
    if (!modal || !area) return;

    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const storeMeta = PayrollStore.getActiveStoreMeta();

    let cardsHtml = '';

    if (mode === 'MONTHLY') {
      const moRun = PayrollEngine.calculateMonthlyPayroll(state.activePayrollMonth, { store });
      const lines = singleEmployeeId
        ? moRun.lines.filter(l => l.employeeId === singleEmployeeId)
        : moRun.lines;

      if (lines.length === 0) {
        PayrollStore.showToast('No monthly salaried payslips to display for this period.', 'warning');
        return;
      }
      cardsHtml = lines.map(l => buildMonthlyPayslipCardHtml(l, storeMeta)).join('');
    } else {
      const wkRun = PayrollEngine.calculateWeeklyPayroll(state.activeWeekStart, { store });
      const lines = singleEmployeeId
        ? wkRun.lines.filter(l => l.employeeId === singleEmployeeId)
        : wkRun.lines;

      if (lines.length === 0) {
        PayrollStore.showToast('No weekly payslips to display for this week.', 'warning');
        return;
      }
      cardsHtml = lines.map(l => buildWeeklyPayslipCardHtml(l, storeMeta)).join('');
    }

    area.innerHTML = cardsHtml;
    modal.classList.remove('hidden');
  }

  function closePayslipModal() {
    document.getElementById('payslipPrintModal')?.classList.add('hidden');
  }

  /* --------------------------------------------------------------------------
   * 6. Event Bindings
   * -------------------------------------------------------------------------- */
  function initExportsAndPayslips() {
    document.getElementById('btnExportOpenHRWeekly')?.addEventListener('click', exportOpenHrWeeklyCsv);
    document.getElementById('btnExportOpenHRMonthly')?.addEventListener('click', exportOpenHrMonthlyCsv);
    document.getElementById('btnExportUIFBulk')?.addEventListener('click', exportUfilingBulkCsv);
    document.getElementById('btnExportPnLJournal')?.addEventListener('click', exportPnLJournalExcel);
    document.getElementById('btnExportFullWorkbook')?.addEventListener('click', exportFullMasterWorkbook);

    document.getElementById('btnExportPrintWeeklySlips')?.addEventListener('click', () => {
      openPayslipModal('WEEKLY', null);
    });
    document.getElementById('btnExportPrintMonthlySlips')?.addEventListener('click', () => {
      openPayslipModal('MONTHLY', null);
    });

    document.getElementById('btnClosePayslipModal')?.addEventListener('click', closePayslipModal);
    document.getElementById('payslipPrintModal')?.addEventListener('click', e => {
      if (e.target && e.target.id === 'payslipPrintModal') {
        closePayslipModal();
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closePayslipModal();
    });
  }

  const ExportsApi = {
    exportOpenHrWeeklyCsv,
    exportOpenHrMonthlyCsv,
    exportUfilingBulkCsv,
    exportPnLJournalExcel,
    exportFullMasterWorkbook,
    openPayslipModal,
    closePayslipModal
  };

  global.ExportsPayslips = ExportsApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExportsAndPayslips);
  } else {
    initExportsAndPayslips();
  }
})(window);
