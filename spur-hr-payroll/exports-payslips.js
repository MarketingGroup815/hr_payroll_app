/* ============================================================================
   FILE 6 OF 6 (UPDATED): exports-payslips.js
   Printable / PDF BCEA Payslips (Weekly & Monthly with Print Pagination Guard),
   openHR Pay-Run CSV, Dept of Labour uFiling Bulk CSV (Straddling-Week Safe),
   BOH/FOH/Managers P&L Wage Journal (.xlsx), & Master Excel Workbook (.xlsx)
   ============================================================================ */
(function () {
  'use strict';

  var UIF_MONTHLY_CEILING = 17712.00;
  var UIF_WEEKLY_CEILING = Number(((UIF_MONTHLY_CEILING * 12) / 52).toFixed(2));

  // ==========================================================================
  // SELF-CONTAINED PRINT / PDF STYLES FOR BATCH PAYSLIP PRINTING
  // ==========================================================================
  function ensurePayslipPrintStyles() {
    if (document.getElementById('hrp-payslip-print-styles')) return;
    var style = document.createElement('style');
    style.id = 'hrp-payslip-print-styles';
    style.textContent =
      '@media print {' +
        'body * { visibility: hidden !important; }' +
        '#payslipPrintArea, #payslipPrintArea * { visibility: visible !important; }' +
        '#payslipPrintArea { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; background: #ffffff !important; }' +
        '.payslip-card { break-inside: avoid !important; page-break-inside: avoid !important; margin-bottom: 14px !important; box-shadow: none !important; }' +
        '.payslip-card tr { break-inside: avoid !important; page-break-inside: avoid !important; }' +
      '}';
    document.head.appendChild(style);
  }

  // ==========================================================================
  // CSV & DOWNLOAD HELPERS (Preserves Leading Zeros on SA ID Numbers)
  // ==========================================================================
  function csvEscape(val) {
    if (val === null || val === undefined) return '';
    var s = String(val);
    if (s.indexOf('"') !== -1 || s.indexOf(',') !== -1 || s.indexOf('\n') !== -1 || s.indexOf('\r') !== -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function downloadCSV(filename, headers, rows) {
    var lines = [];
    lines.push(headers.map(csvEscape).join(','));
    rows.forEach(function (r) {
      lines.push(r.map(csvEscape).join(','));
    });
    // UTF-8 BOM ensures Excel/uFiling/openHR preserves leading zeros and special characters
    var csvContent = '\uFEFF' + lines.join('\r\n');
    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function renderExportPreview(title, subtitle, headers, rows) {
    var container = document.getElementById('exportPreviewContainer');
    if (!container) return;

    var ths = headers.map(function (h) {
      return '<th class="p-2 whitespace-nowrap">' + HRPApp.escapeHtml(h) + '</th>';
    }).join('');

    var trs = rows.map(function (r) {
      var tds = r.map(function (cell) {
        var val = (cell === null || cell === undefined) ? '' : String(cell);
        var isNum = /^-?R?\s?[\d,]+(\.\d+)?%?$/.test(val.trim());
        return '<td class="p-2 whitespace-nowrap ' + (isNum ? 'text-right font-mono' : '') + '">' + HRPApp.escapeHtml(val) + '</td>';
      }).join('');
      return '<tr class="hover:bg-slate-50">' + tds + '</tr>';
    }).join('');

    container.innerHTML =
      '<div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200">' +
        '<div>' +
          '<h4 class="text-sm font-bold text-slate-900">' + HRPApp.escapeHtml(title) + '</h4>' +
          '<p class="text-xs text-slate-500">' + HRPApp.escapeHtml(subtitle) + '</p>' +
        '</div>' +
        '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">Generated ' + new Date().toLocaleDateString('en-ZA') + '</span>' +
      '</div>' +
      '<div class="overflow-x-auto max-h-96">' +
        '<table class="w-full text-left border-collapse text-xs">' +
          '<thead class="bg-slate-800 text-white sticky top-0"><tr>' + ths + '</tr></thead>' +
          '<tbody class="divide-y divide-slate-200">' + trs + '</tbody>' +
        '</table>' +
      '</div>';
  }

  // ==========================================================================
  // 1. PRINTABLE / PDF BCEA PAYSLIP RENDERER (WEEKLY & MONTHLY)
  // ==========================================================================
  function buildWeeklyPayslipCardHTML(store, wkData, row) {
    var emp = row.emp;
    var isFixed = emp.payType === 'WEEKLY_FIXED';

    var earningsRows = [];
    if (isFixed) {
      earningsRows.push(['Weekly Fixed Remuneration', '1.00 wk', HRPApp.formatCurrency(row.rate), HRPApp.formatCurrency(row.baseWage)]);
    } else {
      if (row.normalDec > 0 || row.normalPay > 0) {
        earningsRows.push(['Ordinary Hours (<=45h)', row.normalDec.toFixed(2) + ' h', HRPApp.formatCurrency(row.rate), HRPApp.formatCurrency(row.normalPay)]);
      }
      if (row.sunDec > 0) {
        earningsRows.push(['Sunday Hours (1.5x)', row.sunDec.toFixed(2) + ' h', HRPApp.formatCurrency(row.rate * 1.5), HRPApp.formatCurrency(row.sunPay)]);
      }
      if (row.otDec > 0) {
        earningsRows.push(['Overtime Hours (1.5x)', row.otDec.toFixed(2) + ' h', HRPApp.formatCurrency(row.rate * 1.5), HRPApp.formatCurrency(row.otPay)]);
      }
      if (row.phDec > 0) {
        earningsRows.push(['Public Holiday (2.0x)', row.phDec.toFixed(2) + ' h', HRPApp.formatCurrency(row.rate * 2.0), HRPApp.formatCurrency(row.phPay)]);
      }
    }
    if (row.leavePay > 0) {
      earningsRows.push(['Paid Leave', row.leaveHours.toFixed(2) + ' h', '—', HRPApp.formatCurrency(row.leavePay)]);
    }
    if (row.nightAllowance > 0) {
      earningsRows.push(['Night Shift / Taxi Allowance (>18:00)', row.hoursRow.lateDays + ' shift(s)', 'R 10.00', HRPApp.formatCurrency(row.nightAllowance)]);
    }
    if (row.incentive > 0) {
      earningsRows.push(['Performance / Shift Incentive', '—', '—', HRPApp.formatCurrency(row.incentive)]);
    }
    if (earningsRows.length === 0) {
      earningsRows.push(['Ordinary Hours Worked', '0.00 h', HRPApp.formatCurrency(row.rate), 'R 0.00']);
    }

    var deductionRows = [];
    deductionRows.push(['Statutory UIF (1% Employee)', HRPApp.formatCurrency(row.uifEmp)]);
    if (row.taxiDed > 0) {
      deductionRows.push(['Night Shift / Taxi Recovery', HRPApp.formatCurrency(row.taxiDed)]);
    }
    if (row.breakageDed > 0) {
      var brkNote = row.breakageCapped ? ' (BCEA 25% Net Cap Applied)' : '';
      deductionRows.push(['Breakage / Shortage Deduction' + brkNote, HRPApp.formatCurrency(row.breakageDed)]);
    }
    if (row.uniformDed > 0) {
      deductionRows.push(['Uniform Installment Deduction', HRPApp.formatCurrency(row.uniformDed)]);
    }
    if (row.loanDed > 0) {
      var lnTag = row.loanInstallmentTag ? (' (' + row.loanInstallmentTag + ')') : '';
      deductionRows.push(['Staff Advance / Loan Repayment' + lnTag, HRPApp.formatCurrency(row.loanDed)]);
    }

    var earnHtml = earningsRows.map(function (er) {
      return '<tr class="border-b border-slate-200">' +
        '<td class="py-1 pr-2">' + HRPApp.escapeHtml(er[0]) + '</td>' +
        '<td class="py-1 px-2 text-right font-mono">' + HRPApp.escapeHtml(er[1]) + '</td>' +
        '<td class="py-1 px-2 text-right font-mono">' + HRPApp.escapeHtml(er[2]) + '</td>' +
        '<td class="py-1 pl-2 text-right font-mono font-semibold">' + HRPApp.escapeHtml(er[3]) + '</td>' +
      '</tr>';
    }).join('');

    var dedHtml = deductionRows.map(function (dr) {
      return '<tr class="border-b border-slate-200">' +
        '<td class="py-1 pr-2">' + HRPApp.escapeHtml(dr[0]) + '</td>' +
        '<td class="py-1 pl-2 text-right font-mono font-semibold text-rose-800">' + HRPApp.escapeHtml(dr[1]) + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="payslip-card border border-slate-400 rounded-md p-4 bg-white text-slate-900" style="break-inside: avoid; page-break-inside: avoid;">' +
      '<div class="flex justify-between items-start border-b-2 border-slate-800 pb-2 mb-3">' +
        '<div>' +
          '<div class="text-sm font-bold uppercase tracking-wide">' + HRPApp.escapeHtml(store.name) + '</div>' +
          '<div class="text-[11px] text-slate-600">BCEA Section 32 Itemized Weekly Payslip</div>' +
        '</div>' +
        '<div class="text-right text-[11px]">' +
          '<div class="font-bold">Pay Period: Mon ' + HRPApp.escapeHtml(wkData.weekStart) + ' to Sun ' + HRPApp.escapeHtml(wkData.weekEnd) + '</div>' +
          '<div class="text-slate-600">Actual Hours Logged: ' + HRPApp.escapeHtml(row.hoursRow.actualHHMM) + ' (' + row.hoursRow.actualDec.toFixed(2) + ' dec)</div>' +
        '</div>' +
      '</div>' +
      '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-2 rounded border border-slate-200 mb-3 text-[11px]">' +
        '<div><span class="text-slate-500 block">Employee Name</span><strong>' + HRPApp.escapeHtml(emp.fullName) + '</strong></div>' +
        '<div><span class="text-slate-500 block">ID / Passport No.</span><strong class="font-mono">' + HRPApp.escapeHtml(emp.idNumber) + '</strong></div>' +
        '<div><span class="text-slate-500 block">Job Title &amp; Dept</span><strong>' + HRPApp.escapeHtml(emp.jobTitle) + ' (' + HRPApp.escapeHtml(emp.dept) + ')</strong></div>' +
        '<div><span class="text-slate-500 block">Start Date / Pilot #</span><strong>' + HRPApp.escapeHtml(emp.startDate) + ' (#' + HRPApp.escapeHtml(emp.pilotNumber || '-') + ')</strong></div>' +
      '</div>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-4">' +
        '<div>' +
          '<div class="font-bold text-[11px] uppercase text-slate-700 border-b border-slate-400 pb-1 mb-1">Earnings</div>' +
          '<table class="w-full text-[11px]">' +
            '<thead><tr class="text-slate-500 border-b border-slate-300"><th class="text-left py-0.5">Description</th><th class="text-right py-0.5">Units</th><th class="text-right py-0.5">Rate</th><th class="text-right py-0.5">Amount</th></tr></thead>' +
            '<tbody>' + earnHtml + '</tbody>' +
            '<tfoot><tr class="font-bold bg-slate-100"><td colspan="3" class="py-1.5 px-1">Gross Remuneration (UIF Base)</td><td class="py-1.5 px-1 text-right font-mono">' + HRPApp.formatCurrency(row.gross) + '</td></tr></tfoot>' +
          '</table>' +
        '</div>' +
        '<div>' +
          '<div class="font-bold text-[11px] uppercase text-slate-700 border-b border-slate-400 pb-1 mb-1">Statutory &amp; Agreed Deductions</div>' +
          '<table class="w-full text-[11px]">' +
            '<thead><tr class="text-slate-500 border-b border-slate-300"><th class="text-left py-0.5">Description</th><th class="text-right py-0.5">Amount</th></tr></thead>' +
            '<tbody>' + dedHtml + '</tbody>' +
            '<tfoot><tr class="font-bold bg-slate-100"><td class="py-1.5 px-1">Total Deductions</td><td class="py-1.5 px-1 text-right font-mono text-rose-800">-' + HRPApp.formatCurrency(row.totalDeductions) + '</td></tr></tfoot>' +
          '</table>' +
        '</div>' +
      '</div>' +
      '<div class="mt-3 pt-2 border-t-2 border-slate-800 flex flex-wrap items-center justify-between gap-2">' +
        '<div class="text-[10px] text-slate-500">' +
          'Employer Statutory Contribution: UIF 1% = ' + HRPApp.formatCurrency(row.uifEr) +
          (row.breakageCarryOver > 0 ? (' | Unrecovered Breakage Carry-Over: ' + HRPApp.formatCurrency(row.breakageCarryOver)) : '') +
        '</div>' +
        '<div class="bg-slate-900 text-white px-3 py-1.5 rounded text-xs font-bold">' +
          'NET PAY (EFT): <span class="font-mono text-sm ml-1">' + HRPApp.formatCurrency(row.netEft) + '</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function buildMonthlyPayslipCardHTML(store, moData, row) {
    var emp = row.emp;
    var earningsRows = [
      ['Basic Monthly Salary', HRPApp.formatCurrency(row.basicSalary)]
    ];
    if (row.staffMeals > 0) {
      earningsRows.push(['Monthly Staff Meal Allowance', HRPApp.formatCurrency(row.staffMeals)]);
    }
    if (row.incentive > 0) {
      earningsRows.push(['Monthly Performance Incentive', HRPApp.formatCurrency(row.incentive)]);
    }

    var deductionRows = [
      ['PAYE (SARS 2026/27 Tax Table)', HRPApp.formatCurrency(row.paye)],
      ['Statutory UIF (1% Employee)', HRPApp.formatCurrency(row.uifEmp)]
    ];
    if (row.loanDed > 0) {
      var lnTag = row.loanInstallmentTag ? (' (' + row.loanInstallmentTag + ')') : '';
      deductionRows.push(['Staff Advance / Loan Repayment' + lnTag, HRPApp.formatCurrency(row.loanDed)]);
    }

    var earnHtml = earningsRows.map(function (er) {
      return '<tr class="border-b border-slate-200"><td class="py-1 pr-2">' + HRPApp.escapeHtml(er[0]) + '</td><td class="py-1 pl-2 text-right font-mono font-semibold">' + HRPApp.escapeHtml(er[1]) + '</td></tr>';
    }).join('');

    var dedHtml = deductionRows.map(function (dr) {
      return '<tr class="border-b border-slate-200"><td class="py-1 pr-2">' + HRPApp.escapeHtml(dr[0]) + '</td><td class="py-1 pl-2 text-right font-mono font-semibold text-rose-800">' + HRPApp.escapeHtml(dr[1]) + '</td></tr>';
    }).join('');

    return '<div class="payslip-card border border-slate-400 rounded-md p-4 bg-white text-slate-900" style="break-inside: avoid; page-break-inside: avoid;">' +
      '<div class="flex justify-between items-start border-b-2 border-slate-800 pb-2 mb-3">' +
        '<div>' +
          '<div class="text-sm font-bold uppercase tracking-wide">' + HRPApp.escapeHtml(store.name) + '</div>' +
          '<div class="text-[11px] text-slate-600">BCEA Section 32 Monthly Salary Payslip</div>' +
        '</div>' +
        '<div class="text-right text-[11px]">' +
          '<div class="font-bold">Salary Month: ' + HRPApp.escapeHtml(moData.monthStr) + ' (Payday: ' + HRPApp.escapeHtml(moData.payday.label) + ')</div>' +
          '<div class="text-slate-600">POS Hours Logged in Month: ' + row.monthlyHoursDec.toFixed(2) + 'h (' + row.daysWorked + ' shifts)</div>' +
        '</div>' +
      '</div>' +
      '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-2 rounded border border-slate-200 mb-3 text-[11px]">' +
        '<div><span class="text-slate-500 block">Employee Name</span><strong>' + HRPApp.escapeHtml(emp.fullName) + '</strong></div>' +
        '<div><span class="text-slate-500 block">ID / Passport No.</span><strong class="font-mono">' + HRPApp.escapeHtml(emp.idNumber) + '</strong></div>' +
        '<div><span class="text-slate-500 block">Job Title &amp; Dept</span><strong>' + HRPApp.escapeHtml(emp.jobTitle) + ' (' + HRPApp.escapeHtml(emp.dept) + ')</strong></div>' +
        '<div><span class="text-slate-500 block">Start Date / Pilot #</span><strong>' + HRPApp.escapeHtml(emp.startDate) + ' (#' + HRPApp.escapeHtml(emp.pilotNumber || '-') + ')</strong></div>' +
      '</div>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-4">' +
        '<div>' +
          '<div class="font-bold text-[11px] uppercase text-slate-700 border-b border-slate-400 pb-1 mb-1">Earnings</div>' +
          '<table class="w-full text-[11px]">' +
            '<tbody>' + earnHtml + '</tbody>' +
            '<tfoot><tr class="font-bold bg-slate-100"><td class="py-1.5 px-1">Total Gross Remuneration</td><td class="py-1.5 px-1 text-right font-mono">' + HRPApp.formatCurrency(row.gross) + '</td></tr></tfoot>' +
          '</table>' +
        '</div>' +
        '<div>' +
          '<div class="font-bold text-[11px] uppercase text-slate-700 border-b border-slate-400 pb-1 mb-1">Statutory &amp; Agreed Deductions</div>' +
          '<table class="w-full text-[11px]">' +
            '<tbody>' + dedHtml + '</tbody>' +
            '<tfoot><tr class="font-bold bg-slate-100"><td class="py-1.5 px-1">Total Deductions</td><td class="py-1.5 px-1 text-right font-mono text-rose-800">-' + HRPApp.formatCurrency(row.totalDeductions) + '</td></tr></tfoot>' +
          '</table>' +
        '</div>' +
      '</div>' +
      '<div class="mt-3 pt-2 border-t-2 border-slate-800 flex flex-wrap items-center justify-between gap-2">' +
        '<div class="text-[10px] text-slate-500">' +
          'Employer Contributions: UIF 1% = ' + HRPApp.formatCurrency(row.uifEr) + ' | SDL 1% = ' + HRPApp.formatCurrency(row.sdlEr) +
        '</div>' +
        '<div class="bg-slate-900 text-white px-3 py-1.5 rounded text-xs font-bold">' +
          'NET SALARY (EFT): <span class="font-mono text-sm ml-1">' + HRPApp.formatCurrency(row.netEft) + '</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function openSinglePayslip(runType, empId) {
    ensurePayslipPrintStyles();
    var modal = document.getElementById('payslipPrintModal');
    var area = document.getElementById('payslipPrintArea');
    if (!modal || !area) return;

    var store = HRPApp.getActiveStore();
    if (runType === 'MONTHLY') {
      var moData = HRPRegistersPayroll.computeMonthlyPayroll(HRPApp.state.activeMonth);
      var mRow = moData.rows.find(function (r) { return r.emp.id === empId; });
      if (!mRow) {
        HRPApp.toast('Monthly payroll record not found for employee.', 'warn');
        return;
      }
      area.innerHTML = buildMonthlyPayslipCardHTML(store, moData, mRow);
    } else {
      var wkData = HRPRegistersPayroll.computeWeeklyPayroll(HRPApp.state.activeWeekStart);
      var wRow = wkData.rows.find(function (r) { return r.emp.id === empId; });
      if (!wRow) {
        HRPApp.toast('Weekly payroll record not found for employee.', 'warn');
        return;
      }
      area.innerHTML = buildWeeklyPayslipCardHTML(store, wkData, wRow);
    }

    modal.classList.remove('hidden');
  }

  function openAllPayslipsForActiveSubtab() {
    ensurePayslipPrintStyles();
    var modal = document.getElementById('payslipPrintModal');
    var area = document.getElementById('payslipPrintArea');
    if (!modal || !area) return;

    var store = HRPApp.getActiveStore();
    var monthlyPanel = document.getElementById('pay-monthly');
    var isMonthlyActive = monthlyPanel && !monthlyPanel.classList.contains('hidden');

    if (isMonthlyActive) {
      var moData = HRPRegistersPayroll.computeMonthlyPayroll(HRPApp.state.activeMonth);
      if (moData.rows.length === 0) {
        HRPApp.toast('No monthly salaried staff to print.', 'warn');
        return;
      }
      area.innerHTML = moData.rows.map(function (r) {
        return buildMonthlyPayslipCardHTML(store, moData, r);
      }).join('');
    } else {
      var wkData = HRPRegistersPayroll.computeWeeklyPayroll(HRPApp.state.activeWeekStart);
      if (wkData.rows.length === 0) {
        HRPApp.toast('No weekly staff to print.', 'warn');
        return;
      }
      area.innerHTML = wkData.rows.map(function (r) {
        return buildWeeklyPayslipCardHTML(store, wkData, r);
      }).join('');
    }

    modal.classList.remove('hidden');
  }

  // ==========================================================================
  // 2. openHR PAY-RUN CSV EXPORTS (WEEKLY & MONTHLY)
  // ==========================================================================
  function exportOpenHRWeeklyCSV() {
    var store = HRPApp.getActiveStore();
    var wkData = HRPRegistersPayroll.computeWeeklyPayroll(HRPApp.state.activeWeekStart);

    var headers = [
      'Employee_Code', 'Full_Name', 'ID_Passport_Number', 'Department', 'Pay_Frequency',
      'Period_Start', 'Period_End', 'Normal_Hours', 'Sunday_1_5x_Hours', 'Overtime_1_5x_Hours',
      'Public_Holiday_2_0x_Hours', 'Paid_Leave_Hours', 'Basic_Normal_Pay', 'Sunday_Pay',
      'Overtime_Pay', 'Public_Holiday_Pay', 'Leave_Pay', 'Night_Shift_Allowance',
      'Incentive', 'Gross_Remuneration', 'UIF_Employee_1pct', 'UIF_Employer_1pct',
      'Taxi_Recovery', 'Breakage_Deduction', 'Uniform_Deduction', 'Loan_Deduction', 'Net_Pay_EFT'
    ];

    var rows = wkData.rows.map(function (r) {
      return [
        r.emp.pilotNumber || r.emp.id,
        r.emp.fullName,
        String(r.emp.idNumber || ''),
        r.emp.dept,
        'WEEKLY',
        wkData.weekStart,
        wkData.weekEnd,
        r.normalDec.toFixed(2),
        r.sunDec.toFixed(2),
        r.otDec.toFixed(2),
        r.phDec.toFixed(2),
        r.leaveHours.toFixed(2),
        r.normalPay.toFixed(2),
        r.sunPay.toFixed(2),
        r.otPay.toFixed(2),
        r.phPay.toFixed(2),
        r.leavePay.toFixed(2),
        r.nightAllowance.toFixed(2),
        r.incentive.toFixed(2),
        r.gross.toFixed(2),
        r.uifEmp.toFixed(2),
        r.uifEr.toFixed(2),
        r.taxiDed.toFixed(2),
        r.breakageDed.toFixed(2),
        r.uniformDed.toFixed(2),
        r.loanDed.toFixed(2),
        r.netEft.toFixed(2)
      ];
    });

    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    downloadCSV(safeStore + '_openHR_Weekly_' + wkData.weekStart + '.csv', headers, rows);
    renderExportPreview(
      'openHR Weekly Pay-Run CSV (' + store.name + ')',
      'Period: Mon ' + wkData.weekStart + ' to Sun ' + wkData.weekEnd + ' | ' + rows.length + ' employees',
      headers,
      rows
    );
    HRPApp.toast('Downloaded openHR Weekly CSV.', 'success');
  }

  function exportOpenHRMonthlyCSV() {
    var store = HRPApp.getActiveStore();
    var moData = HRPRegistersPayroll.computeMonthlyPayroll(HRPApp.state.activeMonth);

    var headers = [
      'Employee_Code', 'Full_Name', 'ID_Passport_Number', 'Department', 'Pay_Frequency',
      'Salary_Month', 'Pay_Date_Last_Friday', 'POS_Hours_Worked', 'Basic_Salary',
      'Staff_Meals_Allowance', 'Incentive', 'Gross_Remuneration', 'PAYE',
      'UIF_Employee_1pct', 'UIF_Employer_1pct', 'SDL_Employer_1pct', 'Loan_Deduction', 'Net_Pay_EFT'
    ];

    var rows = moData.rows.map(function (r) {
      return [
        r.emp.pilotNumber || r.emp.id,
        r.emp.fullName,
        String(r.emp.idNumber || ''),
        r.emp.dept,
        'MONTHLY',
        moData.monthStr,
        moData.payday.dateStr,
        r.monthlyHoursDec.toFixed(2),
        r.basicSalary.toFixed(2),
        r.staffMeals.toFixed(2),
        r.incentive.toFixed(2),
        r.gross.toFixed(2),
        r.paye.toFixed(2),
        r.uifEmp.toFixed(2),
        r.uifEr.toFixed(2),
        r.sdlEr.toFixed(2),
        r.loanDed.toFixed(2),
        r.netEft.toFixed(2)
      ];
    });

    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    downloadCSV(safeStore + '_openHR_Monthly_' + moData.monthStr + '.csv', headers, rows);
    renderExportPreview(
      'openHR Monthly Pay-Run CSV (' + store.name + ')',
      'Month: ' + moData.monthStr + ' | Payday: ' + moData.payday.label + ' | ' + rows.length + ' salaried staff',
      headers,
      rows
    );
    HRPApp.toast('Downloaded openHR Monthly CSV.', 'success');
  }

  // ==========================================================================
  // 3. DEPARTMENT OF EMPLOYMENT & LABOUR uFILING BULK DECLARATION CSV
  // ==========================================================================
  function deriveDOBFromSAID(idNum) {
    var clean = String(idNum || '').trim();
    if (!/^\d{13}$/.test(clean)) return '';
    var yy = parseInt(clean.slice(0, 2), 10);
    var mm = clean.slice(2, 4);
    var dd = clean.slice(4, 6);
    var currentYY = new Date().getFullYear() % 100;
    var century = yy <= currentYY ? '20' : '19';
    return century + String(yy).padStart(2, '0') + mm + dd;
  }

  function splitSurnameAndNames(fullName) {
    var parts = String(fullName || '').trim().split(/\s+/);
    if (parts.length <= 1) return { surname: parts[0] || '', firstNames: '' };
    var surname = parts[parts.length - 1];
    var firstNames = parts.slice(0, parts.length - 1).join(' ');
    return { surname: surname, firstNames: firstNames };
  }

  function exportDepartmentOfLabourUIFCSV() {
    var store = HRPApp.getActiveStore();
    var ym = HRPApp.state.activeMonth || '2026-12';
    var monthlyHoursMap = HRPHours.computeMonthlyHoursSummary(ym);
    var moPayroll = HRPRegistersPayroll.computeMonthlyPayroll(ym);

    var firstOfMonth = ym + '-01';
    var parts = ym.split('-');
    var lastDayObj = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10), 0));
    var lastOfMonth = HRPApp.formatISODate(lastDayObj);

    var cursorMon = HRPApp.getMondayOfDate(firstOfMonth);
    var weekStartsInMonth = [];
    while (cursorMon <= lastOfMonth) {
      weekStartsInMonth.push(cursorMon);
      cursorMon = HRPApp.addDaysISO(cursorMon, 7);
    }

    // Assign each weekly pay-run exclusively to the month in which its Sunday period-end falls
    // so straddling weeks (e.g., Mon 30 Nov – Sun 06 Dec) are never double-counted across months
    var weeklyGrossByEmp = {};
    var weeklyHoursByEmp = {};
    var attributedWeeksCount = 0;

    weekStartsInMonth.forEach(function (wkMon) {
      var wkEnd = HRPApp.addDaysISO(wkMon, 6);
      if (wkEnd.slice(0, 7) !== ym) return;
      attributedWeeksCount++;

      var wkRun = HRPRegistersPayroll.computeWeeklyPayroll(wkMon);
      wkRun.rows.forEach(function (r) {
        if (r.gross > 0) {
          weeklyGrossByEmp[r.emp.id] = Number(((weeklyGrossByEmp[r.emp.id] || 0) + r.gross).toFixed(2));
        }
        if (r.hoursRow && r.hoursRow.actualDec > 0) {
          weeklyHoursByEmp[r.emp.id] = Number(((weeklyHoursByEmp[r.emp.id] || 0) + r.hoursRow.actualDec).toFixed(2));
        }
      });
    });

    var monthlyGrossByEmp = {};
    moPayroll.rows.forEach(function (r) {
      monthlyGrossByEmp[r.emp.id] = r.gross;
    });

    var headers = [
      'ID_Passport_Type',
      'ID_Passport_Number',
      'Surname',
      'First_Names',
      'Date_Of_Birth_YYYYMMDD',
      'Employment_Start_Date',
      'Employment_End_Date',
      'Employment_Status_Code',
      'Non_Contribution_Reason_Code',
      'Gross_Taxable_Remuneration',
      'UIF_Remuneration_Capped',
      'Employee_UIF_1pct',
      'Employer_UIF_1pct',
      'Total_UIF_2pct',
      'Total_Hours_Worked_Month'
    ];

    var rows = [];
    store.employees.forEach(function (emp) {
      var hRec = monthlyHoursMap[emp.id] || { totalDec: 0 };
      var grossMonth = Number(((weeklyGrossByEmp[emp.id] || 0) + (monthlyGrossByEmp[emp.id] || 0)).toFixed(2));
      var declaredHours = emp.payType === 'MONTHLY_SALARY'
        ? hRec.totalDec
        : (weeklyHoursByEmp[emp.id] || 0);

      if (emp.status !== 'ACTIVE' && grossMonth <= 0 && declaredHours <= 0) return;

      var idClean = String(emp.idNumber || '').trim();
      var isSAID = /^\d{13}$/.test(idClean);
      var idType = isSAID ? '01' : '02'; // 01 = SA Barcoded ID, 02 = Passport / Foreign ID
      var dob = isSAID ? deriveDOBFromSAID(idClean) : '';
      var nameSplit = splitSurnameAndNames(emp.fullName);

      var statusCode = emp.status === 'ACTIVE' ? '01' : '06';
      var nonContribCode = grossMonth <= 0 ? '03' : ''; // 03 = No income / Unpaid leave in period

      var cappedRem = Math.min(grossMonth, UIF_MONTHLY_CEILING);
      var uifEmp = Number((cappedRem * 0.01).toFixed(2));
      var uifEr = Number((cappedRem * 0.01).toFixed(2));
      var totalUif = Number((uifEmp + uifEr).toFixed(2));

      rows.push([
        idType,
        idClean,
        nameSplit.surname,
        nameSplit.firstNames,
        dob,
        emp.startDate || '',
        emp.status === 'RESIGNED' ? lastOfMonth : '',
        statusCode,
        nonContribCode,
        grossMonth.toFixed(2),
        cappedRem.toFixed(2),
        uifEmp.toFixed(2),
        uifEr.toFixed(2),
        totalUif.toFixed(2),
        Number(declaredHours).toFixed(2)
      ]);
    });

    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    downloadCSV(safeStore + '_uFiling_Bulk_' + ym + '.csv', headers, rows);
    renderExportPreview(
      'Department of Employment & Labour — uFiling Bulk Declaration (' + store.name + ')',
      'Declaration Month: ' + ym + ' (' + attributedWeeksCount + ' weekly runs ending in month) | Statutory Ceiling: R 17,712.00 | Leading Zeros Preserved',
      headers,
      rows
    );
    HRPApp.toast('Downloaded uFiling Bulk CSV for ' + ym + '.', 'success');
  }

  // ==========================================================================
  // 4. BOH / FOH / MANAGERS P&L WAGE JOURNAL EXPORT (.XLSX)
  // ==========================================================================
  function exportPnLWageJournalXlsx() {
    if (!window.XLSX) {
      HRPApp.toast('Excel library (xlsx-js-style) not loaded.', 'error');
      return;
    }

    var store = HRPApp.getActiveStore();
    var wkData = HRPRegistersPayroll.computeWeeklyPayroll(HRPApp.state.activeWeekStart);
    var moData = HRPRegistersPayroll.computeMonthlyPayroll(HRPApp.state.activeMonth);

    var bohWeeklyWages = 0, bohLeave = 0, bohNightAllow = 0, bohIncentives = 0, bohUifEr = 0;
    var fohWeeklyWages = 0, fohLeave = 0, fohNightAllow = 0, fohIncentives = 0, fohUifEr = 0;
    var mgrWeeklyWages = 0, mgrWeeklyUifEr = 0;

    wkData.rows.forEach(function (r) {
      var d = r.emp.dept;
      if (d === 'BOH' || d === 'CHILD_MINDER') {
        bohWeeklyWages += r.baseWage;
        bohLeave += r.leavePay;
        bohNightAllow += r.nightAllowance;
        bohIncentives += r.incentive;
        bohUifEr += r.uifEr;
      } else if (d === 'FOH') {
        fohWeeklyWages += r.baseWage;
        fohLeave += r.leavePay;
        fohNightAllow += r.nightAllowance;
        fohIncentives += r.incentive;
        fohUifEr += r.uifEr;
      } else {
        mgrWeeklyWages += r.baseWage + r.leavePay + r.nightAllowance + r.incentive;
        mgrWeeklyUifEr += r.uifEr;
      }
    });

    var mgrMonthlyTotal = 0, mgrMonthlyBoh = 0, mgrMonthlyFoh = 0;
    var mgrMonthlyMeals = 0, mgrMonthlyIncentives = 0, mgrMonthlyUifEr = 0, mgrMonthlySdlEr = 0;

    moData.rows.forEach(function (r) {
      mgrMonthlyTotal += r.basicSalary;
      mgrMonthlyMeals += r.staffMeals;
      mgrMonthlyIncentives += r.incentive;
      mgrMonthlyUifEr += r.uifEr;
      mgrMonthlySdlEr += r.sdlEr;

      if (r.emp.dept === 'MANAGER_BOH') {
        mgrMonthlyBoh += r.basicSalary;
      } else if (r.emp.dept === 'MANAGER_FOH') {
        mgrMonthlyFoh += r.basicSalary;
      } else {
        mgrMonthlyBoh += r.basicSalary * 0.48;
        mgrMonthlyFoh += r.basicSalary * 0.52;
      }
    });

    var r2 = function (n) { return Number((Number(n) || 0).toFixed(2)); };

    var aoa = [
      [store.name + ' — P&L Wage & Salary Journal Export'],
      ['Weekly Cycle: Mon ' + wkData.weekStart + ' to Sun ' + wkData.weekEnd + ' | Monthly Cycle: ' + moData.monthStr + ' (' + moData.payday.label + ')'],
      [],
      ['P&L Category', 'Line Item / Cost Centre', 'Reference / Split Rule', 'Source Cycle', 'Amount (R)'],
      ['BOH Wages', 'BOH Base Wages (Kitchen + Child Minders)', 'Child Minders routed to BOH', 'Weekly (' + wkData.weekStart + ')', r2(bohWeeklyWages)],
      ['BOH Wages', 'BOH Paid Leave', 'Annual / Sick / Family Resp', 'Weekly (' + wkData.weekStart + ')', r2(bohLeave)],
      ['BOH Wages', 'BOH Night Shift Allowance & Incentives', 'Clock-outs >18:00 + Incentives', 'Weekly (' + wkData.weekStart + ')', r2(bohNightAllow + bohIncentives)],
      ['BOH Wages', 'BOH Employer UIF (1%)', 'Statutory 1% Employer UIF', 'Weekly (' + wkData.weekStart + ')', r2(bohUifEr)],
      ['SUBTOTAL', 'Total BOH Wages & Statutory (Weekly)', 'Paste to BOH Wages in P&L Mapper', 'Weekly', { f: 'SUM(E5:E8)' }],
      [],
      ['FOH Wages', 'FOH Base Wages (Waiters / Hosts)', 'Normal + Sun 1.5x + OT 1.5x + PH 2.0x', 'Weekly (' + wkData.weekStart + ')', r2(fohWeeklyWages)],
      ['FOH Wages', 'FOH Paid Leave', 'Annual / Sick / Family Resp', 'Weekly (' + wkData.weekStart + ')', r2(fohLeave)],
      ['FOH Wages', 'FOH Night Shift Allowance & Incentives', 'Clock-outs >18:00 + Incentives', 'Weekly (' + wkData.weekStart + ')', r2(fohNightAllow + fohIncentives)],
      ['FOH Wages', 'FOH Employer UIF (1%)', 'Statutory 1% Employer UIF', 'Weekly (' + wkData.weekStart + ')', r2(fohUifEr)],
      ['SUBTOTAL', 'Total FOH Wages & Statutory (Weekly)', 'Paste to FOH Wages in P&L Mapper', 'Weekly', { f: 'SUM(E11:E14)' }],
      [],
      ['Managers & Meals', 'Weekly Managers Remuneration + UIF', 'Weekly-paid management', 'Weekly (' + wkData.weekStart + ')', r2(mgrWeeklyWages + mgrWeeklyUifEr)],
      ['Managers & Meals', 'Monthly Managers Basic Salaries', 'BOH Mgr: ' + HRPApp.formatCurrency(mgrMonthlyBoh) + ' | FOH Mgr: ' + HRPApp.formatCurrency(mgrMonthlyFoh), 'Monthly (' + moData.monthStr + ')', r2(mgrMonthlyTotal)],
      ['Managers & Meals', 'Monthly Managers Staff Meal Allowance', 'Paid monthly on last Friday', 'Monthly (' + moData.monthStr + ')', r2(mgrMonthlyMeals)],
      ['Managers & Meals', 'Monthly Managers Incentives + Employer UIF/SDL', 'Incentives + 1% UIF + 1% SDL', 'Monthly (' + moData.monthStr + ')', r2(mgrMonthlyIncentives + mgrMonthlyUifEr + mgrMonthlySdlEr)],
      ['SUBTOTAL', 'Total Management, Meals & Statutory', 'Paste to Management Salaries / Staff Meals', 'Combined', { f: 'SUM(E17:E20)' }],
      [],
      ['GRAND TOTAL', 'Total P&L Payroll Cost (BOH + FOH + Managers)', 'Reconciles to P&L Mapper Wage Lines', 'Combined', { f: 'E9+E15+E21' }],
      [],
      ['Balance Sheet / Clearing', 'Weekly Net EFT Payouts Required', '10% Cash Draw Reference: ' + HRPApp.formatCurrency(wkData.summary.cashDraw10Pct), 'Weekly (' + wkData.weekStart + ')', r2(wkData.summary.totalNetEft)],
      ['Balance Sheet / Clearing', 'Monthly Net Salaries EFT Payouts Required', 'Payday: ' + moData.payday.label, 'Monthly (' + moData.monthStr + ')', r2(moData.summary.totalNetEft)],
      ['Balance Sheet / Clearing', 'SARS EMP201 Liability (PAYE + 2% UIF + SDL)', 'Combined Weekly UIF + Monthly PAYE/UIF/SDL', 'Combined', r2(wkData.summary.totalUifEmp + wkData.summary.totalUifEr + moData.summary.totalPaye + moData.summary.totalUifEmp + moData.summary.totalUifEr + moData.summary.totalSdlEr)],
      ['Balance Sheet / Clearing', 'Staff Recoveries (Taxi + Breakage + Uniforms + Loans)', 'Deducted from Gross Remuneration', 'Combined', r2(wkData.summary.totalTaxi + wkData.summary.totalOtherDed + moData.summary.totalLoanDed)]
    ];

    var ws = XLSX.utils.aoa_to_sheet(aoa);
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
            fill: { fgColor: { rgb: '1E3A5F' } }
          };
        } else if (R === 8 || R === 14 || R === 20) {
          cell.s = {
            font: { bold: true, color: { rgb: '0F172A' } },
            fill: { fgColor: { rgb: 'E2E8F0' } },
            border: { top: { style: 'thin', color: { rgb: '64748B' } }, bottom: { style: 'thin', color: { rgb: '64748B' } } }
          };
        } else if (R === 22) {
          cell.s = {
            font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
            fill: { fgColor: { rgb: '0F172A' } }
          };
        }

        if (C === 4 && R >= 4) {
          cell.z = 'R #,##0.00';
        }
      }
    }

    ws['!cols'] = [
      { wch: 22 }, { wch: 44 }, { wch: 38 }, { wch: 22 }, { wch: 18 }
    ];

    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PnL Wage Journal');
    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    XLSX.writeFile(wb, safeStore + '_PnL_Wage_Journal_' + wkData.weekStart + '.xlsx');

    var previewRows = aoa.slice(4).filter(function (r) { return r.length > 0; }).map(function (r) {
      var amtVal = (typeof r[4] === 'object' && r[4].f) ? 'Formula (' + r[4].f + ')' : HRPApp.formatCurrency(r[4]);
      return [r[0], r[1], r[2], r[3], amtVal];
    });
    renderExportPreview(
      'BOH / FOH / Managers P&L Wage Journal (' + store.name + ')',
      'Formula-preserving Excel workbook ready for your Sabino Canyon Spur Bank Statement P&L Mapper',
      aoa[3],
      previewRows
    );
    HRPApp.toast('Exported P&L Wage Journal (.xlsx).', 'success');
  }

  // ==========================================================================
  // 5. COMPLETE FORMULA-PRESERVING MASTER EXCEL WORKBOOK (.XLSX)
  // ==========================================================================
  function exportCompleteMasterWorkbookXlsx() {
    if (!window.XLSX) {
      HRPApp.toast('Excel library (xlsx-js-style) not loaded.', 'error');
      return;
    }

    var store = HRPApp.getActiveStore();
    var hoursSheet = HRPHours.computeWeeklySheet(HRPApp.state.activeWeekStart);
    var wkData = HRPRegistersPayroll.computeWeeklyPayroll(HRPApp.state.activeWeekStart);
    var moData = HRPRegistersPayroll.computeMonthlyPayroll(HRPApp.state.activeMonth);

    var wb = XLSX.utils.book_new();

    // ------------------------------------------------------------------------
    // SHEET 1: WEEKLY HOURS (MON - SUN)
    // ------------------------------------------------------------------------
    var hHeaders = [
      'Pilot #', 'Full Name', 'ID / Passport', 'Dept',
      'Mon (' + hoursSheet.weekDays[0].shortDate + ')',
      'Tue (' + hoursSheet.weekDays[1].shortDate + ')',
      'Wed (' + hoursSheet.weekDays[2].shortDate + ')',
      'Thu (' + hoursSheet.weekDays[3].shortDate + ')',
      'Fri (' + hoursSheet.weekDays[4].shortDate + ')',
      'Sat (' + hoursSheet.weekDays[5].shortDate + ')',
      'Sun (' + hoursSheet.weekDays[6].shortDate + ')',
      'Normal (<=45h)', 'Sunday 1.5x', 'Overtime 1.5x', 'Public Holiday 2.0x',
      'Actual (HH:MM)', 'Late (>18:00)', 'Taxi (R)'
    ];
    var hAoa = [
      [store.name + ' — Weekly Timesheet (Mon ' + hoursSheet.weekStart + ' to Sun ' + hoursSheet.weekEnd + ')'],
      ['BCEA Rules: 9.00h/day & 45.00h/wk ordinary cap | >01:00 AM next-day logout = NSO | Clock-out >18:00 = R10 Taxi'],
      [],
      hHeaders
    ];

    hoursSheet.rows.forEach(function (r) {
      var dCells = r.days.map(function (d) {
        if (d.status === 'NSO') return 'NSO';
        if (d.status === 'WORKED') return HRPPdf.minsToHHMM(d.finalMins);
        return '';
      });
      hAoa.push([
        r.emp.pilotNumber || '',
        r.emp.fullName,
        String(r.emp.idNumber || ''),
        r.emp.dept,
        dCells[0], dCells[1], dCells[2], dCells[3], dCells[4], dCells[5], dCells[6],
        r.normalDec, r.sunDec, r.otDec, r.phDec,
        r.actualHHMM, r.lateDays, r.taxiAmount
      ]);
    });

    var hLastDataRow = hAoa.length;
    if (hoursSheet.rows.length > 0) {
      hAoa.push([
        '', 'TOTALS', '', '', '', '', '', '', '', '', '',
        { f: 'SUM(L5:L' + hLastDataRow + ')' },
        { f: 'SUM(M5:M' + hLastDataRow + ')' },
        { f: 'SUM(N5:N' + hLastDataRow + ')' },
        { f: 'SUM(O5:O' + hLastDataRow + ')' },
        hoursSheet.totals.actualHHMM,
        { f: 'SUM(Q5:Q' + hLastDataRow + ')' },
        { f: 'SUM(R5:R' + hLastDataRow + ')' }
      ]);
    }

    var wsHours = XLSX.utils.aoa_to_sheet(hAoa);
    var hRange = XLSX.utils.decode_range(wsHours['!ref']);
    for (var r1 = hRange.s.r; r1 <= hRange.e.r; r1++) {
      for (var c1 = hRange.s.c; c1 <= hRange.e.c; c1++) {
        var addr1 = XLSX.utils.encode_cell({ r: r1, c: c1 });
        var cell1 = wsHours[addr1];
        if (!cell1) continue;
        if (r1 === 0) cell1.s = { font: { bold: true, sz: 13 } };
        if (r1 === 3) cell1.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E293B' } } };
        if (r1 === hRange.e.r && hoursSheet.rows.length > 0) {
          cell1.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E2E8F0' } } };
        }
        if (r1 >= 4 && c1 === 2) { cell1.t = 's'; cell1.z = '@'; }
        if (r1 >= 4 && c1 >= 11 && c1 <= 14) cell1.z = '0.00';
        if (r1 >= 4 && c1 === 17) cell1.z = 'R #,##0.00';
      }
    }
    wsHours['!cols'] = [
      { wch: 8 }, { wch: 24 }, { wch: 16 }, { wch: 14 },
      { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 },
      { wch: 13 }, { wch: 12 }, { wch: 13 }, { wch: 16 }, { wch: 13 }, { wch: 12 }, { wch: 13 }
    ];
    XLSX.utils.book_append_sheet(wb, wsHours, 'Weekly Hours');

    // ------------------------------------------------------------------------
    // SHEET 2: WEEKLY WAGES & BOSS CASH SUMMARY
    // ------------------------------------------------------------------------
    var wHeaders = [
      'Pilot #', 'Employee Name', 'Job Title', 'Dept', 'Rate (R)',
      'Normal Pay', 'Sunday 1.5x', 'Overtime 1.5x', 'PH 2.0x', 'Leave Pay',
      'Night Allow.', 'Incentive', 'Gross (UIF Base)', 'UIF 1% (Emp)',
      'Taxi Ded.', 'Breakage (25% Cap)', 'Uniform Ded.', 'Loan Ded.', 'Net EFT Payout'
    ];
    var wAoa = [
      [store.name + ' — Weekly Wages & Deductions (Mon ' + wkData.weekStart + ' to Sun ' + wkData.weekEnd + ')'],
      ['BCEA Section 34 Breakage Cap (25% Net Pay) Enforced | Individual Payslips Show Full Net Pay'],
      [],
      wHeaders
    ];

    wkData.rows.forEach(function (r) {
      wAoa.push([
        r.emp.pilotNumber || '',
        r.emp.fullName,
        r.emp.jobTitle,
        r.emp.dept,
        r.rate,
        r.normalPay,
        r.sunPay,
        r.otPay,
        r.phPay,
        r.leavePay,
        r.nightAllowance,
        r.incentive,
        r.gross,
        r.uifEmp,
        r.taxiDed,
        r.breakageDed,
        r.uniformDed,
        r.loanDed,
        r.netEft
      ]);
    });

    var wLastDataRow = wAoa.length;
    var wTotalRowIdx = wLastDataRow + 1;
    if (wkData.rows.length > 0) {
      wAoa.push([
        '', 'WEEKLY TOTALS', '', '', '',
        { f: 'SUM(F5:F' + wLastDataRow + ')' },
        { f: 'SUM(G5:G' + wLastDataRow + ')' },
        { f: 'SUM(H5:H' + wLastDataRow + ')' },
        { f: 'SUM(I5:I' + wLastDataRow + ')' },
        { f: 'SUM(J5:J' + wLastDataRow + ')' },
        { f: 'SUM(K5:K' + wLastDataRow + ')' },
        { f: 'SUM(L5:L' + wLastDataRow + ')' },
        { f: 'SUM(M5:M' + wLastDataRow + ')' },
        { f: 'SUM(N5:N' + wLastDataRow + ')' },
        { f: 'SUM(O5:O' + wLastDataRow + ')' },
        { f: 'SUM(P5:P' + wLastDataRow + ')' },
        { f: 'SUM(Q5:Q' + wLastDataRow + ')' },
        { f: 'SUM(R5:R' + wLastDataRow + ')' },
        { f: 'SUM(S5:S' + wLastDataRow + ')' }
      ]);
      wAoa.push([]);
      wAoa.push(['', 'BOSS WEEKLY CASH DRAW SUMMARY (10% OF TOTAL NET EFT)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '10% Cash Draw:', { f: 'ROUND(S' + wTotalRowIdx + '*0.10,2)' }]);
    }

    var wsWages = XLSX.utils.aoa_to_sheet(wAoa);
    var wRange = XLSX.utils.decode_range(wsWages['!ref']);
    for (var r2Idx = wRange.s.r; r2Idx <= wRange.e.r; r2Idx++) {
      for (var c2Idx = wRange.s.c; c2Idx <= wRange.e.c; c2Idx++) {
        var addr2 = XLSX.utils.encode_cell({ r: r2Idx, c: c2Idx });
        var cell2 = wsWages[addr2];
        if (!cell2) continue;
        if (r2Idx === 0) cell2.s = { font: { bold: true, sz: 13 } };
        if (r2Idx === 3) cell2.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E3A5F' } } };
        if (r2Idx === wTotalRowIdx - 1 && wkData.rows.length > 0) {
          cell2.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E2E8F0' } } };
        }
        if (r2Idx >= 4 && c2Idx >= 4) {
          cell2.z = 'R #,##0.00';
        }
      }
    }
    wsWages['!cols'] = [
      { wch: 8 }, { wch: 24 }, { wch: 18 }, { wch: 14 }, { wch: 12 },
      { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 12 },
      { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 13 }, { wch: 12 },
      { wch: 16 }, { wch: 13 }, { wch: 12 }, { wch: 15 }
    ];
    XLSX.utils.book_append_sheet(wb, wsWages, 'Weekly Wages');

    // ------------------------------------------------------------------------
    // SHEET 3: MONTHLY SALARIES (LAST FRIDAY)
    // ------------------------------------------------------------------------
    var mHeaders = [
      'Pilot #', 'Employee Name', 'Job Title', 'Dept', 'POS Hours',
      'Basic Salary', 'Staff Meals (Mo)', 'Incentive', 'Gross Remuneration',
      'PAYE (2026/27)', 'UIF 1% (Emp)', 'Loan Ded.', 'Net EFT Payout', 'Employer UIF 1%', 'Employer SDL 1%'
    ];
    var mAoa = [
      [store.name + ' — Monthly Salaries Run (' + moData.monthStr + ' — Payday: ' + moData.payday.label + ')'],
      ['SARS 2026/27 Tax Tables Applied | Staff Meals Paid Monthly'],
      [],
      mHeaders
    ];

    moData.rows.forEach(function (r) {
      mAoa.push([
        r.emp.pilotNumber || '',
        r.emp.fullName,
        r.emp.jobTitle,
        r.emp.dept,
        r.monthlyHoursDec,
        r.basicSalary,
        r.staffMeals,
        r.incentive,
        r.gross,
        r.paye,
        r.uifEmp,
        r.loanDed,
        r.netEft,
        r.uifEr,
        r.sdlEr
      ]);
    });

    var mLastDataRow = mAoa.length;
    if (moData.rows.length > 0) {
      mAoa.push([
        '', 'MONTHLY TOTALS', '', '',
        { f: 'SUM(E5:E' + mLastDataRow + ')' },
        { f: 'SUM(F5:F' + mLastDataRow + ')' },
        { f: 'SUM(G5:G' + mLastDataRow + ')' },
        { f: 'SUM(H5:H' + mLastDataRow + ')' },
        { f: 'SUM(I5:I' + mLastDataRow + ')' },
        { f: 'SUM(J5:J' + mLastDataRow + ')' },
        { f: 'SUM(K5:K' + mLastDataRow + ')' },
        { f: 'SUM(L5:L' + mLastDataRow + ')' },
        { f: 'SUM(M5:M' + mLastDataRow + ')' },
        { f: 'SUM(N5:N' + mLastDataRow + ')' },
        { f: 'SUM(O5:O' + mLastDataRow + ')' }
      ]);
    }

    var wsMonthly = XLSX.utils.aoa_to_sheet(mAoa);
    var mRange = XLSX.utils.decode_range(wsMonthly['!ref']);
    for (var r3Idx = mRange.s.r; r3Idx <= mRange.e.r; r3Idx++) {
      for (var c3Idx = mRange.s.c; c3Idx <= mRange.e.c; c3Idx++) {
        var addr3 = XLSX.utils.encode_cell({ r: r3Idx, c: c3Idx });
        var cell3 = wsMonthly[addr3];
        if (!cell3) continue;
        if (r3Idx === 0) cell3.s = { font: { bold: true, sz: 13 } };
        if (r3Idx === 3) cell3.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '0F172A' } } };
        if (r3Idx === mRange.e.r && moData.rows.length > 0) {
          cell3.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E2E8F0' } } };
        }
        if (r3Idx >= 4 && c3Idx === 4) cell3.z = '0.00';
        if (r3Idx >= 4 && c3Idx >= 5) cell3.z = 'R #,##0.00';
      }
    }
    wsMonthly['!cols'] = [
      { wch: 8 }, { wch: 24 }, { wch: 18 }, { wch: 14 }, { wch: 12 },
      { wch: 14 }, { wch: 15 }, { wch: 13 }, { wch: 16 },
      { wch: 14 }, { wch: 13 }, { wch: 12 }, { wch: 15 }, { wch: 14 }, { wch: 14 }
    ];
    XLSX.utils.book_append_sheet(wb, wsMonthly, 'Monthly Salaries');

    var safeStore = store.name.replace(/[^A-Za-z0-9]+/g, '_');
    XLSX.writeFile(wb, safeStore + '_Master_Hours_Wages_' + wkData.weekStart + '.xlsx');
    HRPApp.toast('Downloaded Complete 3-Tab Hours & Wages Excel Workbook.', 'success');
  }

  // ==========================================================================
  // EXPOSE MODULE API & BIND DOM BUTTONS
  // ==========================================================================
  window.HRPExportsPayslips = {
    openSinglePayslip: openSinglePayslip,
    openAllPayslipsForActiveSubtab: openAllPayslipsForActiveSubtab,
    exportOpenHRWeeklyCSV: exportOpenHRWeeklyCSV,
    exportOpenHRMonthlyCSV: exportOpenHRMonthlyCSV,
    exportDepartmentOfLabourUIFCSV: exportDepartmentOfLabourUIFCSV,
    exportPnLWageJournalXlsx: exportPnLWageJournalXlsx,
    exportCompleteMasterWorkbookXlsx: exportCompleteMasterWorkbookXlsx
  };

  document.addEventListener('DOMContentLoaded', function () {
    ensurePayslipPrintStyles();

    document.getElementById('btnPrintAllPayslips')?.addEventListener('click', openAllPayslipsForActiveSubtab);
    document.getElementById('btnClosePayslipModal')?.addEventListener('click', function () {
      document.getElementById('payslipPrintModal')?.classList.add('hidden');
    });

    document.getElementById('btnExportOpenHRWeekly')?.addEventListener('click', exportOpenHRWeeklyCSV);
    document.getElementById('btnExportOpenHRMonthly')?.addEventListener('click', exportOpenHRMonthlyCSV);
    document.getElementById('btnExportUIFBulk')?.addEventListener('click', exportDepartmentOfLabourUIFCSV);
    document.getElementById('btnExportPnLJournal')?.addEventListener('click', exportPnLWageJournalXlsx);
    document.getElementById('btnExportFullWorkbook')?.addEventListener('click', exportCompleteMasterWorkbookXlsx);
  });
})();
