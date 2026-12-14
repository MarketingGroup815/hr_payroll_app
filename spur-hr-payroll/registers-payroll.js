/* ============================================================================
 * registers-payroll.js
 * Tab 3: Staff & Rates Vault (9 Departments, SA ID Age/DOB & Visa Checks)
 * Tab 4: Uniform, Breakage/Shortage (25% Cap), Staff Loans & Paid Leave Logs
 * Tab 5: Weekly Wage Run (10% Cash / 90% Bank EFT) & Monthly PAYE Salaries
 * ============================================================================ */

(function (global) {
  'use strict';

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function formatPayTypeLabel(payType) {
    if (payType === 'WEEKLY_FIXED') return 'Weekly Fixed';
    if (payType === 'MONTHLY_SALARY') return 'Monthly Salary';
    return 'Weekly Hourly';
  }

  function getDeptBadgeHtml(deptCode) {
    const label = PayrollStore.getDeptLabel(deptCode);
    const group = PayrollStore.getPnlDeptGroup(deptCode);
    if (PayrollStore.normalizeDeptCode(deptCode) === 'UNASSIGNED') {
      return '<span class="px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#FBEAEA] text-[#7F2D2D] border-[#E7BDBD]">Unassigned</span>';
    }
    const cls = group === 'BOH'
      ? 'bg-[#E8F1FA] text-[#1E3B56] border-[#C5D8EB]'
      : group === 'FOH'
        ? 'bg-[#E5F3EC] text-[#1E523A] border-[#BFE0CF]'
        : 'bg-[#F1F5F9] text-slate-700 border-slate-300';
    return `<span class="px-2 py-0.5 rounded border text-[10px] font-semibold ${cls}">${PayrollStore.escapeHtml(label)}</span>`;
  }

  function inferDefaultDeptForForm(emp) {
    const norm = PayrollStore.normalizeDeptCode(emp && emp.dept);
    if (norm !== 'UNASSIGNED') return norm;
    const title = String((emp && emp.jobTitle) || '').toLowerCase();
    if (title.includes('waiter') || title.includes('server')) return 'FOH_WAITER';
    if (title.includes('runner')) return 'FOH_RUNNER';
    if (title.includes('desk') || title.includes('host')) return 'FOH_DESK';
    if (title.includes('pcaa') || title.includes('minder')) return 'BOH_PCAA';
    if (title.includes('manager')) return 'MANAGER_GENERAL';
    return 'BOH_KITCHEN';
  }

  /* --------------------------------------------------------------------------
   * 1. Tab 3: Staff & Rates Vault CRUD + Validation
   * -------------------------------------------------------------------------- */
  function clearEmployeeForm() {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal('empEditId', '');
    setVal('empPilotNo', '');
    setVal('empFullName', '');
    setVal('empIdNumber', '');
    setVal('empJobTitle', '');
    setVal('empDept', 'BOH_KITCHEN');
    setVal('empPayType', 'WEEKLY_HOURLY');
    setVal('empRate', '');
    setVal('empMeals', '0');
    setVal('empStartDate', PayrollStore.todayISO());
    setVal('empEndDate', '');
    setVal('empVisaExpiry', '');
    setVal('empBankName', '');
    setVal('empBankAccount', '');
    setVal('empBranchCode', '');
    setVal('empUifCode', '');

    const taxiChk = document.getElementById('empTaxiEligible');
    if (taxiChk) {
      taxiChk.disabled = false;
      taxiChk.checked = true;
    }
    const uifChk = document.getElementById('empUifExempt');
    if (uifChk) uifChk.checked = false;

    const saveBtn = document.getElementById('btnSaveEmployee');
    if (saveBtn) saveBtn.textContent = 'Save Staff Member';
  }

  function populateEmployeeFormForEdit(empId) {
    const store = PayrollStore.getActiveStore();
    const emp = (store.employees || []).find(e => e.id === empId);
    if (!emp) return;

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val == null ? '' : val;
    };

    setVal('empEditId', emp.id);
    setVal('empPilotNo', emp.pilotNumber);
    setVal('empFullName', emp.fullName);
    setVal('empIdNumber', emp.idNumber);
    setVal('empJobTitle', emp.jobTitle);
    setVal('empDept', inferDefaultDeptForForm(emp));
    setVal('empPayType', emp.payType);
    setVal('empRate', emp.rate || '');
    setVal('empMeals', emp.monthlyMealAllowance || 0);
    setVal('empStartDate', emp.startDate || PayrollStore.todayISO());
    setVal('empEndDate', emp.endDate || '');
    setVal('empVisaExpiry', emp.visaExpiry || '');
    setVal('empBankName', emp.bankName || '');
    setVal('empBankAccount', emp.bankAccount || '');
    setVal('empBranchCode', emp.branchCode || '');
    setVal('empUifCode', emp.uifNonContribReason || '');

    const taxiChk = document.getElementById('empTaxiEligible');
    if (taxiChk) {
      const isMgr = PayrollStore.isManagerRole(emp);
      taxiChk.disabled = isMgr;
      taxiChk.checked = !isMgr && emp.taxiEligible !== false;
    }
    const uifChk = document.getElementById('empUifExempt');
    if (uifChk) uifChk.checked = Boolean(emp.uifExempt);

    const saveBtn = document.getElementById('btnSaveEmployee');
    if (saveBtn) saveBtn.textContent = `Update ${emp.fullName}`;

    document.getElementById('staffForm')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function handleSaveEmployee(evt) {
    evt.preventDefault();
    const store = PayrollStore.getActiveStore();
    if (!Array.isArray(store.employees)) store.employees = [];

    const editId = (document.getElementById('empEditId')?.value || '').trim();
    const pilotNumber = (document.getElementById('empPilotNo')?.value || '').trim();
    const fullName = (document.getElementById('empFullName')?.value || '').trim();
    const idNumber = (document.getElementById('empIdNumber')?.value || '').trim();
    const jobTitle = (document.getElementById('empJobTitle')?.value || '').trim();
    const dept = document.getElementById('empDept')?.value || 'BOH_KITCHEN';
    const payType = document.getElementById('empPayType')?.value || 'WEEKLY_HOURLY';
    const rate = Math.max(0, parseFloat(document.getElementById('empRate')?.value) || 0);
    const monthlyMealAllowance = Math.max(0, parseFloat(document.getElementById('empMeals')?.value) || 0);
    const startDate = document.getElementById('empStartDate')?.value || PayrollStore.todayISO();
    const endDate = document.getElementById('empEndDate')?.value || '';
    const visaExpiry = document.getElementById('empVisaExpiry')?.value || '';
    const bankName = (document.getElementById('empBankName')?.value || '').trim();
    const bankAccount = (document.getElementById('empBankAccount')?.value || '').trim();
    const branchCode = (document.getElementById('empBranchCode')?.value || '').trim();
    const uifNonContribReason = document.getElementById('empUifCode')?.value || '';
    const isMgrRole = PayrollStore.isManagerRole({ dept, jobTitle });
    const taxiEligible = isMgrRole ? false : Boolean(document.getElementById('empTaxiEligible')?.checked);
    const uifExempt = Boolean(document.getElementById('empUifExempt')?.checked);

    if (!fullName) {
      PayrollStore.showToast('Employee Full Name is required.', 'warning');
      return;
    }

    if (pilotNumber) {
      const duplicatePilot = store.employees.find(
        e => e.id !== editId && e.status === 'ACTIVE' && String(e.pilotNumber).trim() === pilotNumber
      );
      if (duplicatePilot) {
        PayrollStore.showToast(
          `Notice: Pilot #${pilotNumber} is already assigned to ${duplicatePilot.fullName}.`,
          'warning'
        );
      }
    }

    const status = endDate ? 'RESIGNED' : 'ACTIVE';
    const normalized = PayrollStore.normalizeEmployee({
      id: editId || PayrollStore.generateId('emp'),
      pilotNumber,
      fullName,
      idNumber,
      jobTitle,
      dept,
      payType,
      rate,
      monthlyMealAllowance,
      dailyMealAllowance: 0,
      startDate,
      endDate,
      visaExpiry,
      bankName,
      bankAccount,
      branchCode,
      uifNonContribReason,
      status,
      taxiEligible,
      uifExempt
    });

    if (editId) {
      const idx = store.employees.findIndex(e => e.id === editId);
      if (idx >= 0) {
        store.employees[idx] = normalized;
      } else {
        store.employees.push(normalized);
      }
    } else {
      store.employees.push(normalized);
    }

    // Propagate updated name, Pilot #, and department onto locked daily logs
    Object.keys(store.dailyLogs || {}).forEach(dKey => {
      const dayLog = store.dailyLogs[dKey];
      if (dayLog && Array.isArray(dayLog.entries)) {
        dayLog.entries = dayLog.entries.map(entry => {
          const sameEmp = (entry.empId || entry.employeeId) === normalized.id ||
            (normalized.pilotNumber && String(entry.pilotNumber) === String(normalized.pilotNumber));
          if (!sameEmp) return entry;
          return PayrollStore.normalizeShiftEntry(
            Object.assign({}, entry, {
              empId: normalized.id,
              employeeId: normalized.id,
              pilotNumber: normalized.pilotNumber,
              employeeName: normalized.fullName,
              dept: normalized.dept
            }),
            store.employees
          );
        });
      }
    });

    PayrollStore.saveState();
    clearEmployeeForm();
    PayrollStore.showToast(
      editId ? `Updated ${normalized.fullName}.` : `Added ${normalized.fullName} to Staff Vault.`,
      'success'
    );
  }

  function renderStaffTable() {
    const tbody = document.getElementById('staffTableBody');
    if (!tbody) return;

    const store = PayrollStore.getActiveStore();
    const query = (document.getElementById('staffSearchInput')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('staffStatusFilter')?.value || 'ACTIVE';
    const today = PayrollStore.todayISO();
    const soonDate = PayrollStore.addDaysISO(today, 30);

    const filtered = (store.employees || [])
      .filter(emp => {
        if (statusFilter === 'ACTIVE' && emp.status !== 'ACTIVE') return false;
        if (statusFilter === 'RESIGNED' && emp.status !== 'RESIGNED') return false;
        if (!query) return true;
        const hay = [
          emp.pilotNumber,
          emp.fullName,
          emp.idNumber,
          emp.jobTitle,
          PayrollStore.getDeptLabel(emp.dept)
        ].join(' ').toLowerCase();
        return hay.includes(query);
      })
      .sort((a, b) => {
        const pA = parseInt(a.pilotNumber, 10);
        const pB = parseInt(b.pilotNumber, 10);
        if (!isNaN(pA) && !isNaN(pB) && pA !== pB) return pA - pB;
        return String(a.fullName || '').localeCompare(String(b.fullName || ''));
      });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="p-6 text-center text-slate-400">No staff profiles match the current filter.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(emp => {
      const idInfo = PayrollStore.extractDobAndAgeFromSaId(emp.idNumber, today);
      const idSub = idInfo.valid
        ? `<div class="text-[10px] text-slate-500">DOB ${idInfo.dob} &bull; Age ${idInfo.age}</div>`
        : emp.idNumber
          ? '<div class="text-[10px] text-[#73511B]">Passport / Non-13-digit ID</div>'
          : '<div class="text-[10px] text-[#7F2D2D] font-semibold">Missing ID / Passport</div>';

      let visaBadge = '';
      if (emp.visaExpiry) {
        if (emp.visaExpiry < today) {
          visaBadge = `<div class="text-[10px] font-bold text-[#7F2D2D]">Permit Expired (${emp.visaExpiry})</div>`;
        } else if (emp.visaExpiry <= soonDate) {
          visaBadge = `<div class="text-[10px] font-semibold text-[#73511B]">Permit Expiring (${emp.visaExpiry})</div>`;
        }
      }

      const missingRate = !(Number(emp.rate) > 0);
      const rateSuffix = emp.payType === 'WEEKLY_HOURLY' ? '/hr' : emp.payType === 'WEEKLY_FIXED' ? '/wk' : '/mo';
      const statusPill = emp.status === 'RESIGNED'
        ? `<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">Resigned${emp.endDate ? ` (${emp.endDate})` : ''}</span>`
        : '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Active</span>';

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 font-mono font-semibold text-slate-700">${PayrollStore.escapeHtml(emp.pilotNumber || '-')}</td>
          <td class="p-2">
            <div class="font-bold text-slate-900">${PayrollStore.escapeHtml(emp.fullName)}</div>
            <div class="text-[10px] text-slate-500">${PayrollStore.isTaxiEligibleEmployee(emp) ? 'Taxi Eligible' : (PayrollStore.isManagerRole(emp) ? 'No Taxi (Manager)' : 'No Taxi')}${emp.uifExempt ? ' &bull; UIF Exempt' : ''}</div>
          </td>
          <td class="p-2 font-mono text-slate-700">
            <div>${PayrollStore.escapeHtml(emp.idNumber || '-')}</div>
            ${idSub}
            ${visaBadge}
          </td>
          <td class="p-2">
            <div class="font-semibold text-slate-800 mb-0.5">${PayrollStore.escapeHtml(emp.jobTitle || '-')}</div>
            ${getDeptBadgeHtml(emp.dept)}
          </td>
          <td class="p-2 text-slate-700">
            <div>${formatPayTypeLabel(emp.payType)}</div>
            ${emp.monthlyMealAllowance > 0 ? `<div class="text-[10px] text-slate-500">Meals: ${PayrollStore.formatZar(emp.monthlyMealAllowance)}/mo</div>` : ''}
          </td>
          <td class="p-2 text-right font-mono font-bold ${missingRate ? 'text-[#7F2D2D]' : 'text-slate-900'}">
            ${PayrollStore.formatZar(emp.rate)}${rateSuffix}
          </td>
          <td class="p-2">
            <div class="font-mono text-[11px] text-slate-600 mb-0.5">${PayrollStore.escapeHtml(emp.startDate || '-')}</div>
            ${statusPill}
          </td>
          <td class="p-2 whitespace-nowrap space-x-1">
            <button type="button" data-edit-emp="${emp.id}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-white hover:bg-[#DCE7F2] text-[11px] font-semibold text-[#1E3B56]">Edit</button>
            <button type="button" data-toggle-emp="${emp.id}" class="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700">${emp.status === 'ACTIVE' ? 'Resign' : 'Reactivate'}</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-edit-emp]').forEach(btn => {
      btn.addEventListener('click', () => populateEmployeeFormForEdit(btn.getAttribute('data-edit-emp')));
    });

    tbody.querySelectorAll('[data-toggle-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-emp');
        const emp = (store.employees || []).find(e => e.id === id);
        if (!emp) return;
        if (emp.status === 'ACTIVE') {
          emp.status = 'RESIGNED';
          emp.endDate = emp.endDate || PayrollStore.todayISO();
          PayrollStore.showToast(`Marked ${emp.fullName} as Resigned.`, 'info');
        } else {
          emp.status = 'ACTIVE';
          emp.endDate = '';
          PayrollStore.showToast(`Reactivated ${emp.fullName}.`, 'success');
        }
        PayrollStore.saveState();
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 2. Tab 4: Uniforms, Breakages/Shortages, Staff Loans & Paid Leave
   * -------------------------------------------------------------------------- */
  function populateRegisterEmployeeDropdowns() {
    const store = PayrollStore.getActiveStore();
    const activeStaff = (store.employees || [])
      .filter(e => e.status === 'ACTIVE')
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    const optionsHtml = activeStaff.length > 0
      ? activeStaff.map(e => `<option value="${e.id}">${PayrollStore.escapeHtml(e.fullName)}${e.pilotNumber ? ` (#${PayrollStore.escapeHtml(e.pilotNumber)})` : ''}</option>`).join('')
      : '<option value="">Add active staff in Tab 3 first</option>';

    ['uniEmpSelect', 'brkEmpSelect', 'loanEmpSelect', 'leaveEmpSelect'].forEach(selId => {
      const sel = document.getElementById(selId);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = optionsHtml;
      if (prev && activeStaff.some(e => e.id === prev)) {
        sel.value = prev;
      }
    });
  }

  function updateLeaveSplitPreview() {
    const previewEl = document.getElementById('leaveSplitPreview');
    const fromInp = document.getElementById('leaveFromDate');
    const toInp = document.getElementById('leaveToDate');
    const hrsInp = document.getElementById('leaveHours');
    if (!previewEl || !fromInp || !toInp || !hrsInp) return;

    const fromVal = fromInp.value;
    const toVal = toInp.value || fromVal;
    const totalHrs = round2(parseFloat(hrsInp.value) || 0);

    if (!fromVal || totalHrs <= 0) {
      previewEl.textContent = 'Select From & To dates and total paid hours to preview the daily split.';
      previewEl.className = 'text-[11px] text-slate-600 bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5';
      return;
    }

    if (toVal < fromVal) {
      previewEl.textContent = 'To Date cannot be earlier than From Date.';
      previewEl.className = 'text-[11px] font-semibold text-[#7F2D2D] bg-[#FBEAEA] border border-[#E7BDBD] rounded px-2.5 py-1.5';
      return;
    }

    const days = PayrollStore.countInclusiveDays(fromVal, toVal);
    const avgPerDay = round2(totalHrs / days);

    if (avgPerDay > 9) {
      previewEl.textContent = `Split: ${days} day(s) × ${avgPerDay.toFixed(2)}h/day = ${totalHrs.toFixed(2)}h total (Notice: >9.00h/day — check To Date if multi-day leave).`;
      previewEl.className = 'text-[11px] font-semibold text-[#73511B] bg-[#FBF3E4] border border-[#EAD6B3] rounded px-2.5 py-1.5';
    } else {
      previewEl.textContent = `Split: ${days} day(s) × ${avgPerDay.toFixed(2)}h/day = ${totalHrs.toFixed(2)}h total (paid at 1.0x ordinary rate).`;
      previewEl.className = 'text-[11px] font-semibold text-[#1E523A] bg-[#E5F3EC] border border-[#BFE0CF] rounded px-2.5 py-1.5';
    }
  }

  function clearLeaveForm() {
    const today = PayrollStore.todayISO();
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal('leaveEditId', '');
    setVal('leaveType', 'ANNUAL');
    setVal('leaveFromDate', today);
    setVal('leaveToDate', today);
    setVal('leaveHours', '8');
    setVal('leaveNotes', '');

    const toInp = document.getElementById('leaveToDate');
    if (toInp) toInp.min = today;

    const btn = document.getElementById('btnSaveLeave');
    if (btn) btn.textContent = 'Log Paid Leave';

    const cancelBtn = document.getElementById('btnCancelEditLeave');
    if (cancelBtn) cancelBtn.classList.add('hidden');

    updateLeaveSplitPreview();
  }

  function populateLeaveFormForEdit(leaveId) {
    const store = PayrollStore.getActiveStore();
    const rawLv = (store.leaveRecords || []).find(x => x.id === leaveId);
    if (!rawLv) return;
    const lv = PayrollStore.normalizeLeaveRecord(rawLv);

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val == null ? '' : val;
    };

    setVal('leaveEditId', lv.id);
    setVal('leaveEmpSelect', lv.empId);
    setVal('leaveType', lv.leaveType);
    setVal('leaveFromDate', lv.fromDate);
    setVal('leaveToDate', lv.toDate);
    setVal('leaveHours', lv.hours);
    setVal('leaveNotes', lv.notes);

    const toInp = document.getElementById('leaveToDate');
    if (toInp) toInp.min = lv.fromDate;

    const btn = document.getElementById('btnSaveLeave');
    if (btn) btn.textContent = 'Update Leave';

    const cancelBtn = document.getElementById('btnCancelEditLeave');
    if (cancelBtn) cancelBtn.classList.remove('hidden');

    updateLeaveSplitPreview();
    document.getElementById('leaveForm')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setDefaultRegisterDates() {
    const today = PayrollStore.todayISO();
    ['uniIssueDate', 'brkDate', 'loanDate', 'leaveFromDate', 'leaveToDate'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = today;
    });
    const fromEl = document.getElementById('leaveFromDate');
    const toEl = document.getElementById('leaveToDate');
    if (fromEl && toEl && fromEl.value) {
      toEl.min = fromEl.value;
      if (!toEl.value || toEl.value < fromEl.value) toEl.value = fromEl.value;
    }
    updateLeaveSplitPreview();
  }

  function renderRegisters() {
    populateRegisterEmployeeDropdowns();
    setDefaultRegisterDates();

    const store = PayrollStore.getActiveStore();
    const empNameById = id => {
      const emp = (store.employees || []).find(e => e.id === id);
      return emp ? emp.fullName : 'Unknown Staff';
    };

    // 1. Uniforms
    const uniBody = document.getElementById('uniTableBody');
    if (uniBody) {
      const list = store.uniforms || [];
      uniBody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" class="p-3 text-center text-slate-400">No uniform issues recorded.</td></tr>'
        : list.map(u => {
            const perInst = round2((Number(u.totalCost) || 0) / Math.max(1, parseInt(u.installments, 10) || 1));
            return `
              <tr>
                <td class="p-1.5 font-semibold text-slate-800">${PayrollStore.escapeHtml(empNameById(u.empId))}</td>
                <td class="p-1.5 text-slate-700">${PayrollStore.escapeHtml(u.itemDesc)}</td>
                <td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(u.totalCost)}</td>
                <td class="p-1.5 text-center font-mono">${u.installments}x (${PayrollStore.formatZar(perInst)})</td>
                <td class="p-1.5 font-mono text-slate-600">${PayrollStore.escapeHtml(u.issueDate)}</td>
                <td class="p-1.5"><button type="button" data-del-uni="${u.id}" class="text-[#7F2D2D] hover:underline font-semibold">Remove</button></td>
              </tr>
            `;
          }).join('');

      uniBody.querySelectorAll('[data-del-uni]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-uni');
          store.uniforms = (store.uniforms || []).filter(x => x.id !== id);
          PayrollStore.saveState();
          PayrollStore.showToast('Removed uniform entry.', 'info');
        });
      });
    }

    // 2. Breakages & Shortages
    const brkBody = document.getElementById('brkTableBody');
    if (brkBody) {
      const list = store.breakages || [];
      brkBody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" class="p-3 text-center text-slate-400">No breakage or shortage records.</td></tr>'
        : list.map(b => {
            const compliant = Boolean(b.signed && b.fairHearing);
            const badge = compliant
              ? '<span class="px-1.5 py-0.5 rounded bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Signed + Hearing (25% Cap)</span>'
              : '<span class="px-1.5 py-0.5 rounded bg-[#FBF3E4] text-[#73511B] text-[10px] font-semibold">Held (Needs Consent/Hearing)</span>';
            return `
              <tr>
                <td class="p-1.5 font-semibold text-slate-800">${PayrollStore.escapeHtml(empNameById(b.empId))}</td>
                <td class="p-1.5 text-slate-700">${PayrollStore.escapeHtml(b.reason)}</td>
                <td class="p-1.5 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(b.amount)}</td>
                <td class="p-1.5 font-mono text-slate-600">${PayrollStore.escapeHtml(b.date)}</td>
                <td class="p-1.5">${badge}</td>
                <td class="p-1.5"><button type="button" data-del-brk="${b.id}" class="text-[#7F2D2D] hover:underline font-semibold">Remove</button></td>
              </tr>
            `;
          }).join('');

      brkBody.querySelectorAll('[data-del-brk]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-brk');
          store.breakages = (store.breakages || []).filter(x => x.id !== id);
          PayrollStore.saveState();
          PayrollStore.showToast('Removed breakage/shortage record.', 'info');
        });
      });
    }

    // 3. Staff Loans / Advances
    const loanBody = document.getElementById('loanTableBody');
    if (loanBody) {
      const list = store.loans || [];
      loanBody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" class="p-3 text-center text-slate-400">No staff loans or advances recorded.</td></tr>'
        : list.map(ln => {
            const perInst = round2((Number(ln.amount) || 0) / Math.max(1, parseInt(ln.installments, 10) || 1));
            return `
              <tr>
                <td class="p-1.5 font-semibold text-slate-800">${PayrollStore.escapeHtml(empNameById(ln.empId))}</td>
                <td class="p-1.5 text-slate-700">${PayrollStore.escapeHtml(ln.reason)}</td>
                <td class="p-1.5 text-right font-mono">${PayrollStore.formatZar(ln.amount)}</td>
                <td class="p-1.5 text-center font-mono">${ln.installments}x (${PayrollStore.formatZar(perInst)})</td>
                <td class="p-1.5 font-mono text-slate-600">${PayrollStore.escapeHtml(ln.startDate || ln.date)}</td>
                <td class="p-1.5"><button type="button" data-del-loan="${ln.id}" class="text-[#7F2D2D] hover:underline font-semibold">Remove</button></td>
              </tr>
            `;
          }).join('');

      loanBody.querySelectorAll('[data-del-loan]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-loan');
          store.loans = (store.loans || []).filter(x => x.id !== id);
          PayrollStore.saveState();
          PayrollStore.showToast('Removed staff loan entry.', 'info');
        });
      });
    }

    // 4. Paid Leave Log
    const leaveBody = document.getElementById('leaveTableBody');
    if (leaveBody) {
      const list = (store.leaveRecords || []).map(PayrollStore.normalizeLeaveRecord);
      leaveBody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" class="p-3 text-center text-slate-400">No paid leave entries logged.</td></tr>'
        : list.map(lv => {
            const days = PayrollStore.countInclusiveDays(lv.fromDate, lv.toDate);
            const perDay = round2(lv.hours / days);
            const rangeHtml = lv.fromDate === lv.toDate
              ? `<div>${PayrollStore.escapeHtml(lv.fromDate)}</div><div class="text-[10px] text-slate-500">1 day &bull; ${perDay.toFixed(2)}h/d</div>`
              : `<div>${PayrollStore.escapeHtml(lv.fromDate)} &rarr; ${PayrollStore.escapeHtml(lv.toDate)}</div><div class="text-[10px] text-slate-500">${days} days &bull; ${perDay.toFixed(2)}h/d</div>`;

            return `
              <tr>
                <td class="p-1.5 font-semibold text-slate-800">${PayrollStore.escapeHtml(empNameById(lv.empId))}</td>
                <td class="p-1.5"><span class="px-1.5 py-0.5 rounded bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">${PayrollStore.escapeHtml(lv.leaveType)}</span></td>
                <td class="p-1.5 font-mono text-slate-700">${rangeHtml}</td>
                <td class="p-1.5 text-right font-mono font-semibold">${Number(lv.hours || 0).toFixed(2)}h</td>
                <td class="p-1.5 text-slate-600">${PayrollStore.escapeHtml(lv.notes || '-')}</td>
                <td class="p-1.5 whitespace-nowrap space-x-2">
                  <button type="button" data-edit-leave="${lv.id}" class="text-[#1E3B56] hover:underline font-semibold">Edit</button>
                  <button type="button" data-del-leave="${lv.id}" class="text-[#7F2D2D] hover:underline font-semibold">Remove</button>
                </td>
              </tr>
            `;
          }).join('');

      leaveBody.querySelectorAll('[data-edit-leave]').forEach(btn => {
        btn.addEventListener('click', () => populateLeaveFormForEdit(btn.getAttribute('data-edit-leave')));
      });

      leaveBody.querySelectorAll('[data-del-leave]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-leave');
          store.leaveRecords = (store.leaveRecords || []).filter(x => x.id !== id);
          if (document.getElementById('leaveEditId')?.value === id) {
            clearLeaveForm();
          }
          PayrollStore.saveState();
          PayrollStore.showToast('Removed paid leave entry.', 'info');
        });
      });
    }
  }

  /* --------------------------------------------------------------------------
   * 3. Tab 5: Weekly Wage Run & Monthly Salaried PAYE Tables
   * -------------------------------------------------------------------------- */
  function calculateWeeklyPayroll(weekStartIso) {
    const monIso = PayrollStore.getMondayOfWeek(weekStartIso || PayrollStore.getState().activeWeekStart);
    const sunIso = PayrollStore.getSundayOfWeek(monIso);
    if (global.ExportsPayslips && typeof global.ExportsPayslips.computeWeeklyPayroll === 'function') {
      return global.ExportsPayslips.computeWeeklyPayroll(monIso);
    }
    return { weekStart: monIso, weekEnd: sunIso, rows: [] };
  }

  function calculateMonthlyPayroll(monthStr) {
    const targetMonth = String(monthStr || PayrollStore.getState().activePayrollMonth).slice(0, 7);
    if (global.ExportsPayslips && typeof global.ExportsPayslips.computeMonthlyPayroll === 'function') {
      return global.ExportsPayslips.computeMonthlyPayroll(targetMonth);
    }
    return { monthStr: targetMonth, payDate: PayrollStore.getLastFridayOfMonth(targetMonth), rows: [] };
  }

  function renderPayrollTables() {
    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const monIso = PayrollStore.getMondayOfWeek(state.activeWeekStart || PayrollStore.todayISO());
    const sunIso = PayrollStore.getSundayOfWeek(monIso);
    const targetMonth = String(state.activePayrollMonth || monIso.slice(0, 7)).slice(0, 7);

    const wkTitle = document.getElementById('payWeekTitle');
    if (wkTitle) wkTitle.textContent = `${monIso} to ${sunIso}`;

    const wkRun = calculateWeeklyPayroll(monIso);
    const wkTotals = wkRun.rows.reduce(
      (acc, r) => {
        acc.basePay = round2(acc.basePay + r.basePay);
        acc.premiumPay = round2(acc.premiumPay + r.premiumPay);
        acc.nightShiftAllowance = round2(acc.nightShiftAllowance + r.taxiAmount);
        acc.bonus = round2(acc.bonus + r.bonus);
        acc.gross = round2(acc.gross + r.gross);
        acc.uifEmp = round2(acc.uifEmp + r.uifEmp);
        acc.taxiDed = round2(acc.taxiDed + (r.taxiDed !== undefined ? r.taxiDed : r.taxiAmount));
        acc.brkUni = round2(acc.brkUni + r.breakageDed + r.uniformDed);
        acc.loan = round2(acc.loan + r.loanDed);
        acc.otherDed = round2(acc.otherDed + r.otherDed);
        acc.totalDeductions = round2(acc.totalDeductions + r.totalDeductions);
        acc.netPay = round2(acc.netPay + r.netPay);
        return acc;
      },
      {
        basePay: 0, premiumPay: 0, nightShiftAllowance: 0, bonus: 0, gross: 0,
        uifEmp: 0, taxiDed: 0, brkUni: 0, loan: 0, otherDed: 0, totalDeductions: 0,
        netPay: 0
      }
    );

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('wkKpiGross', PayrollStore.formatZar(wkTotals.gross));
    setTxt('wkKpiUif', PayrollStore.formatZar(wkTotals.uifEmp));
    setTxt('wkKpiDed', PayrollStore.formatZar(wkTotals.totalDeductions));
    setTxt('wkKpiNet', PayrollStore.formatZar(wkTotals.netPay));

    const wkBody = document.getElementById('weeklyPayrollBody');
    const wkFoot = document.getElementById('weeklyPayrollFoot');
    if (wkBody && wkFoot) {
      if (wkRun.rows.length === 0) {
        wkBody.innerHTML = '<tr><td colspan="14" class="p-6 text-center text-slate-400">No weekly hourly or fixed-wage employees found for this week.</td></tr>';
        wkFoot.innerHTML = '';
      } else {
        wkBody.innerHTML = wkRun.rows.map(r => {
          const rateLabel = r.emp.payType === 'WEEKLY_FIXED'
            ? `${PayrollStore.formatZar(r.emp.rate)}/wk`
            : `${PayrollStore.formatZar(r.emp.rate)}/h`;
          const taxiDedAmt = r.taxiDed !== undefined ? r.taxiDed : r.taxiAmount;
          const brkUniAmt = round2(r.breakageDed + r.uniformDed);
          const brkUniTitle = [r.breakageNote, r.uniformNote].filter(Boolean).join(' | ');
          const carryNote = r.breakageCarryForward > 0
            ? `<div class="text-[9px] text-[#73511B]">25% cap: ${PayrollStore.formatZar(r.breakageCarryForward)} held</div>`
            : '';

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2">
                <div class="font-bold text-slate-900">${PayrollStore.escapeHtml(r.emp.fullName)}</div>
                <div class="text-[10px] text-slate-500">${PayrollStore.escapeHtml(PayrollStore.getDeptLabel(r.emp.dept))} &bull; ${r.hours.totalHours.toFixed(2)}h</div>
              </td>
              <td class="p-2 text-right font-mono text-slate-600">${rateLabel}</td>
              <td class="p-2 text-right font-mono">${PayrollStore.formatZar(r.basePay)}</td>
              <td class="p-2 text-right font-mono">${PayrollStore.formatZar(r.premiumPay)}</td>
              <td class="p-2 text-right font-mono">${PayrollStore.formatZar(r.taxiAmount)}</td>
              <td class="p-2 text-right">
                <input type="number" step="0.01" min="0" data-wk-ov="bonus" data-emp-id="${r.emp.id}" value="${r.bonus || ''}" placeholder="0.00" class="w-20 text-right font-mono border border-[#C5D4E2] rounded px-1.5 py-0.5 bg-white" />
              </td>
              <td class="p-2 text-right font-mono font-bold text-slate-900">${PayrollStore.formatZar(r.gross)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(r.uifEmp)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(taxiDedAmt)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]" title="${PayrollStore.escapeHtml(brkUniTitle)}">
                ${PayrollStore.formatZar(brkUniAmt)}
                ${carryNote}
              </td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]" title="${PayrollStore.escapeHtml(r.loanNote)}">${PayrollStore.formatZar(r.loanDed)}</td>
              <td class="p-2 text-right">
                <input type="number" step="0.01" min="0" data-wk-ov="otherDed" data-emp-id="${r.emp.id}" value="${r.otherDed || ''}" placeholder="0.00" class="w-20 text-right font-mono border border-[#C5D4E2] rounded px-1.5 py-0.5 bg-white" />
              </td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A]">${PayrollStore.formatZar(r.netPay)}</td>
              <td class="p-2">
                <button type="button" data-slip-type="WEEKLY" data-slip-emp="${r.emp.id}" class="px-2 py-0.5 rounded bg-[#3D5973] hover:bg-[#2E465C] text-white text-[11px] font-semibold">Payslip</button>
              </td>
            </tr>
          `;
        }).join('');

        wkFoot.innerHTML = `
          <tr>
            <td colspan="2" class="p-2 text-slate-800">WEEKLY TOTALS (${wkRun.rows.length} Staff)</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.basePay)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.premiumPay)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.nightShiftAllowance)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.bonus)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.gross)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(wkTotals.uifEmp)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(wkTotals.taxiDed)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(wkTotals.brkUni)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(wkTotals.loan)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(wkTotals.otherDed)}</td>
            <td class="p-2 text-right font-mono text-[#1E523A]">${PayrollStore.formatZar(wkTotals.netPay)}</td>
            <td class="p-2"></td>
          </tr>
        `;

        wkBody.querySelectorAll('[data-wk-ov]').forEach(inp => {
          inp.addEventListener('change', () => {
            const field = inp.getAttribute('data-wk-ov');
            const empId = inp.getAttribute('data-emp-id');
            if (!store.weeklyOverrides) store.weeklyOverrides = {};
            if (!store.weeklyOverrides[monIso]) store.weeklyOverrides[monIso] = {};
            if (!store.weeklyOverrides[monIso][empId]) store.weeklyOverrides[monIso][empId] = {};
            const val = Math.max(0, parseFloat(inp.value) || 0);
            store.weeklyOverrides[monIso][empId][field] = val;
            PayrollStore.saveState();
          });
        });
      }
    }

    // Monthly Salaried Table
    const moRun = calculateMonthlyPayroll(targetMonth);
    const moTitle = document.getElementById('payMonthTitle');
    if (moTitle) moTitle.textContent = `${targetMonth} (Pay Date: ${moRun.payDate})`;

    const moTotals = moRun.rows.reduce(
      (acc, r) => {
        acc.basicSalary = round2(acc.basicSalary + r.basicSalary);
        acc.mealAllowance = round2(acc.mealAllowance + r.mealAllowance);
        acc.incentive = round2(acc.incentive + r.incentive);
        acc.gross = round2(acc.gross + r.gross);
        acc.paye = round2(acc.paye + r.paye);
        acc.uifEmp = round2(acc.uifEmp + r.uifEmp);
        acc.uifSdl = round2(acc.uifSdl + r.uifEmp + r.uifEmpr + r.sdlEmpr);
        acc.uniLoan = round2(acc.uniLoan + r.uniformDed + r.loanDed + r.breakageDed);
        acc.otherDed = round2(acc.otherDed + r.otherDed);
        acc.netPay = round2(acc.netPay + r.netPay);
        return acc;
      },
      {
        basicSalary: 0, mealAllowance: 0, incentive: 0, gross: 0,
        paye: 0, uifEmp: 0, uifSdl: 0, uniLoan: 0, otherDed: 0, netPay: 0
      }
    );

    setTxt('moKpiGross', PayrollStore.formatZar(moTotals.gross));
    setTxt('moKpiPaye', PayrollStore.formatZar(moTotals.paye));
    setTxt('moKpiUifSdl', PayrollStore.formatZar(moTotals.uifSdl));
    setTxt('moKpiNet', PayrollStore.formatZar(moTotals.netPay));

    const moBody = document.getElementById('monthlyPayrollBody');
    const moFoot = document.getElementById('monthlyPayrollFoot');
    if (moBody && moFoot) {
      if (moRun.rows.length === 0) {
        moBody.innerHTML = '<tr><td colspan="12" class="p-6 text-center text-slate-400">No monthly salaried employees found. Set Pay Type to Monthly Salary in Tab 3.</td></tr>';
        moFoot.innerHTML = '';
      } else {
        const ovForMonth = (store.monthlyOverrides && store.monthlyOverrides[targetMonth]) || {};

        moBody.innerHTML = moRun.rows.map(r => {
          const empOv = ovForMonth[r.emp.id] || {};
          const mealInputVal = empOv.meals !== undefined ? empOv.meals : (r.emp.monthlyMealAllowance || '');
          const uniLoanAmt = round2(r.uniformDed + r.loanDed + r.breakageDed);
          const ageLabel = r.age !== null ? `Age ${r.age}` : 'Age N/A';

          return `
            <tr class="hover:bg-[#EDF3F8]">
              <td class="p-2">
                <div class="font-bold text-slate-900">${PayrollStore.escapeHtml(r.emp.fullName)} <span class="font-normal text-[10px] text-slate-500">(${ageLabel})</span></div>
                <div class="text-[10px] text-slate-500">${PayrollStore.escapeHtml(PayrollStore.getDeptLabel(r.emp.dept))}</div>
              </td>
              <td class="p-2 text-right font-mono text-slate-600">${r.hours.totalHours.toFixed(2)}h</td>
              <td class="p-2 text-right font-mono">${PayrollStore.formatZar(r.basicSalary)}</td>
              <td class="p-2 text-right">
                <input type="number" step="0.01" min="0" data-mo-ov="meals" data-emp-id="${r.emp.id}" value="${mealInputVal}" placeholder="0.00" class="w-20 text-right font-mono border border-[#C5D4E2] rounded px-1.5 py-0.5 bg-white" />
              </td>
              <td class="p-2 text-right">
                <input type="number" step="0.01" min="0" data-mo-ov="incentive" data-emp-id="${r.emp.id}" value="${r.incentive || ''}" placeholder="0.00" class="w-20 text-right font-mono border border-[#C5D4E2] rounded px-1.5 py-0.5 bg-white" />
              </td>
              <td class="p-2 text-right font-mono font-bold text-slate-900">${PayrollStore.formatZar(r.gross)}</td>
              <td class="p-2 text-right font-mono font-semibold text-[#7F2D2D]">${PayrollStore.formatZar(r.paye)}</td>
              <td class="p-2 text-right font-mono text-slate-700">${PayrollStore.formatZar(r.uifEmp)}</td>
              <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(uniLoanAmt)}</td>
              <td class="p-2 text-right">
                <input type="number" step="0.01" min="0" data-mo-ov="otherDed" data-emp-id="${r.emp.id}" value="${r.otherDed || ''}" placeholder="0.00" class="w-20 text-right font-mono border border-[#C5D4E2] rounded px-1.5 py-0.5 bg-white" />
              </td>
              <td class="p-2 text-right font-mono font-bold text-[#1E523A]">${PayrollStore.formatZar(r.netPay)}</td>
              <td class="p-2">
                <button type="button" data-slip-type="MONTHLY" data-slip-emp="${r.emp.id}" class="px-2 py-0.5 rounded bg-[#3D5973] hover:bg-[#2E465C] text-white text-[11px] font-semibold">Payslip</button>
              </td>
            </tr>
          `;
        }).join('');

        moFoot.innerHTML = `
          <tr>
            <td colspan="2" class="p-2 text-slate-800">MONTHLY TOTALS (${moRun.rows.length} Staff)</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(moTotals.basicSalary)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(moTotals.mealAllowance)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(moTotals.incentive)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(moTotals.gross)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(moTotals.paye)}</td>
            <td class="p-2 text-right font-mono">${PayrollStore.formatZar(moTotals.uifEmp)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(moTotals.uniLoan)}</td>
            <td class="p-2 text-right font-mono text-[#7F2D2D]">${PayrollStore.formatZar(moTotals.otherDed)}</td>
            <td class="p-2 text-right font-mono text-[#1E523A]">${PayrollStore.formatZar(moTotals.netPay)}</td>
            <td class="p-2"></td>
          </tr>
        `;

        moBody.querySelectorAll('[data-mo-ov]').forEach(inp => {
          inp.addEventListener('change', () => {
            const field = inp.getAttribute('data-mo-ov');
            const empId = inp.getAttribute('data-emp-id');
            if (!store.monthlyOverrides) store.monthlyOverrides = {};
            if (!store.monthlyOverrides[targetMonth]) store.monthlyOverrides[targetMonth] = {};
            if (!store.monthlyOverrides[targetMonth][empId]) store.monthlyOverrides[targetMonth][empId] = {};

            if (field === 'meals' && inp.value.trim() === '') {
              delete store.monthlyOverrides[targetMonth][empId].meals;
            } else {
              store.monthlyOverrides[targetMonth][empId][field] = Math.max(0, parseFloat(inp.value) || 0);
            }
            PayrollStore.saveState();
          });
        });
      }
    }

    document.querySelectorAll('[data-slip-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const empId = btn.getAttribute('data-slip-emp');
        const type = btn.getAttribute('data-slip-type') || 'WEEKLY';
        window.dispatchEvent(new CustomEvent('openPayslip', { detail: { empId, type } }));
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 4. Initialization & Form Event Wiring
   * -------------------------------------------------------------------------- */
  function refreshAllRegistersAndPayroll() {
    renderStaffTable();
    renderRegisters();
    renderPayrollTables();
  }

  function initRegistersAndPayroll() {
    clearEmployeeForm();
    setDefaultRegisterDates();

    document.getElementById('staffForm')?.addEventListener('submit', handleSaveEmployee);
    document.getElementById('btnClearEmployeeForm')?.addEventListener('click', clearEmployeeForm);
    document.getElementById('staffSearchInput')?.addEventListener('input', renderStaffTable);
    document.getElementById('staffStatusFilter')?.addEventListener('change', renderStaffTable);

    const syncManagerTaxiState = () => {
      const deptVal = document.getElementById('empDept')?.value || '';
      const titleVal = document.getElementById('empJobTitle')?.value || '';
      const taxiChk = document.getElementById('empTaxiEligible');
      if (!taxiChk) return;
      const isMgr = PayrollStore.isManagerRole({ dept: deptVal, jobTitle: titleVal });
      if (isMgr) {
        taxiChk.checked = false;
        taxiChk.disabled = true;
      } else {
        taxiChk.disabled = false;
      }
    };
    document.getElementById('empDept')?.addEventListener('change', syncManagerTaxiState);
    document.getElementById('empJobTitle')?.addEventListener('input', syncManagerTaxiState);

    // Uniform Form
    document.getElementById('uniForm')?.addEventListener('submit', evt => {
      evt.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('uniEmpSelect')?.value;
      const itemDesc = (document.getElementById('uniItemDesc')?.value || '').trim();
      const totalCost = round2(parseFloat(document.getElementById('uniTotalCost')?.value) || 0);
      const installments = Math.max(1, parseInt(document.getElementById('uniInstallments')?.value, 10) || 1);
      const issueDate = document.getElementById('uniIssueDate')?.value || PayrollStore.todayISO();
      const signed = Boolean(document.getElementById('uniSigned')?.checked);

      if (!empId || !itemDesc || totalCost <= 0) {
        PayrollStore.showToast('Select a staff member, item description, and valid cost.', 'warning');
        return;
      }
      store.uniforms.push({
        id: PayrollStore.generateId('uni'),
        empId,
        itemDesc,
        totalCost,
        installments,
        issueDate,
        signed
      });
      evt.target.reset();
      document.getElementById('uniInstallments').value = '3';
      document.getElementById('uniSigned').checked = true;
      setDefaultRegisterDates();
      PayrollStore.saveState();
      PayrollStore.showToast('Added uniform installment schedule.', 'success');
    });

    // Breakage & Shortage Form
    document.getElementById('brkForm')?.addEventListener('submit', evt => {
      evt.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('brkEmpSelect')?.value;
      const reason = (document.getElementById('brkReason')?.value || '').trim();
      const amount = round2(parseFloat(document.getElementById('brkAmount')?.value) || 0);
      const date = document.getElementById('brkDate')?.value || PayrollStore.todayISO();
      const signed = Boolean(document.getElementById('brkSigned')?.checked);
      const fairHearing = Boolean(document.getElementById('brkHearing')?.checked);

      if (!empId || !reason || amount <= 0) {
        PayrollStore.showToast('Select a staff member, incident reason, and valid amount.', 'warning');
        return;
      }
      store.breakages.push({
        id: PayrollStore.generateId('brk'),
        empId,
        reason,
        amount,
        date,
        signed,
        fairHearing
      });
      evt.target.reset();
      document.getElementById('brkSigned').checked = true;
      document.getElementById('brkHearing').checked = true;
      setDefaultRegisterDates();
      PayrollStore.saveState();
      PayrollStore.showToast(
        signed && fairHearing
          ? 'Recorded breakage/shortage (capped at 25% of net pay).'
          : 'Recorded breakage/shortage (held from payroll until signed consent & hearing are checked).',
        signed && fairHearing ? 'success' : 'warning'
      );
    });

    // Staff Loan / Advance Form
    document.getElementById('loanForm')?.addEventListener('submit', evt => {
      evt.preventDefault();
      const store = PayrollStore.getActiveStore();
      const empId = document.getElementById('loanEmpSelect')?.value;
      const reason = (document.getElementById('loanReason')?.value || '').trim();
      const amount = round2(parseFloat(document.getElementById('loanAmount')?.value) || 0);
      const installments = Math.max(1, parseInt(document.getElementById('loanInstallments')?.value, 10) || 1);
      const startDate = document.getElementById('loanDate')?.value || PayrollStore.todayISO();

      if (!empId || !reason || amount <= 0) {
        PayrollStore.showToast('Select a staff member, reason, and valid principal amount.', 'warning');
        return;
      }
      store.loans.push({
        id: PayrollStore.generateId('loan'),
        empId,
        reason,
        amount,
        installments,
        startDate,
        date: startDate
      });
      evt.target.reset();
      document.getElementById('loanInstallments').value = '2';
      setDefaultRegisterDates();
      PayrollStore.saveState();
      PayrollStore.showToast('Added staff loan/advance schedule.', 'success');
    });

    // Paid Leave From / To Date Live Sync & Form
    document.getElementById('leaveFromDate')?.addEventListener('change', e => {
      const fromVal = e.target.value;
      const toInp = document.getElementById('leaveToDate');
      if (toInp && fromVal) {
        toInp.min = fromVal;
        if (!toInp.value || toInp.value < fromVal) {
          toInp.value = fromVal;
        }
      }
      updateLeaveSplitPreview();
    });
    document.getElementById('leaveToDate')?.addEventListener('change', updateLeaveSplitPreview);
    document.getElementById('leaveHours')?.addEventListener('input', updateLeaveSplitPreview);
    document.getElementById('btnCancelEditLeave')?.addEventListener('click', clearLeaveForm);

    document.getElementById('leaveForm')?.addEventListener('submit', evt => {
      evt.preventDefault();
      const store = PayrollStore.getActiveStore();
      if (!Array.isArray(store.leaveRecords)) store.leaveRecords = [];

      const editId = (document.getElementById('leaveEditId')?.value || '').trim();
      const empId = document.getElementById('leaveEmpSelect')?.value;
      const leaveType = document.getElementById('leaveType')?.value || 'ANNUAL';
      const fromDate = document.getElementById('leaveFromDate')?.value || PayrollStore.todayISO();
      const toDate = document.getElementById('leaveToDate')?.value || fromDate;
      const hours = round2(parseFloat(document.getElementById('leaveHours')?.value) || 0);
      const notes = (document.getElementById('leaveNotes')?.value || '').trim();

      if (!empId || !fromDate || !toDate || hours <= 0) {
        PayrollStore.showToast('Select a staff member, From/To dates, and paid hours.', 'warning');
        return;
      }
      if (toDate < fromDate) {
        PayrollStore.showToast('To Date cannot be earlier than From Date.', 'warning');
        return;
      }

      const normalized = PayrollStore.normalizeLeaveRecord({
        id: editId || PayrollStore.generateId('lv'),
        empId,
        leaveType,
        fromDate,
        toDate,
        date: fromDate,
        hours,
        notes
      });

      if (editId) {
        const idx = store.leaveRecords.findIndex(x => x.id === editId);
        if (idx >= 0) {
          store.leaveRecords[idx] = normalized;
        } else {
          store.leaveRecords.push(normalized);
        }
      } else {
        store.leaveRecords.push(normalized);
      }

      const days = PayrollStore.countInclusiveDays(fromDate, toDate);
      const perDay = round2(hours / days);
      clearLeaveForm();
      PayrollStore.saveState();
      PayrollStore.showToast(
        `${editId ? 'Updated' : 'Logged'} ${hours.toFixed(2)}h ${leaveType} leave across ${days} day(s) (${perDay.toFixed(2)}h/day).`,
        'success'
      );
    });

    window.addEventListener('stateChanged', refreshAllRegistersAndPayroll);
    window.addEventListener('dayLocked', refreshAllRegistersAndPayroll);

    refreshAllRegistersAndPayroll();
    updateLeaveSplitPreview();
  }

  global.RegistersPayroll = {
    calculateWeeklyPayroll,
    calculateMonthlyPayroll,
    renderStaffTable,
    renderRegisters,
    renderPayrollTables
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRegistersAndPayroll);
  } else {
    initRegistersAndPayroll();
  }
})(window);
