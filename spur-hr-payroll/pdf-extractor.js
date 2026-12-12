/* ============================================================================
 * pdf-extractor.js
 * Self-Binding Pilot POS Dropzone (PDF & CSV), PDF.js Coordinate Line
 * Reconstruction, Auto-Syncing Editable Staff & Rates Vault, NSO/NSI
 * Validation, Break Shortfall & Night-Shift Taxi Engine, and Daily Lock
 * ============================================================================ */

(function (global) {
  'use strict';

  const SUMMARY_KEYWORDS = [
    'sub total', 'subtotal', 'grand total', 'report total',
    'employee total', 'department total', 'total hours',
    'total worked', 'total time'
  ];

  const HEADER_KEYWORDS = [
    'timesheet listing', 'employee name', 'time in', 'time out',
    'printed on', ' page ', 'department :', 'job title'
  ];

  const NOISE_NAME_WORDS = new Set([
    'total', 'summary', 'shift', 'break', 'overtime', 'sunday',
    'holiday', 'timesheet', 'listing', 'report', 'department',
    'employee', 'name', 'time', 'in', 'out', 'hours', 'worked',
    'normal', 'ordinary', 'nso', 'nsi', 'mon', 'tue', 'wed',
    'thu', 'fri', 'sat', 'sun', 'monday', 'tuesday', 'wednesday',
    'thursday', 'friday', 'saturday', 'sunday', 'am', 'pm'
  ]);

  const MONTH_MAP = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  let previewBuckets = {}; // { 'YYYY-MM-DD': [shiftEntry, ...] }
  let activePreviewDate = '';
  let editingEmpId = null;

  function minsToHHMM(totalMins) {
    const mins = Math.max(0, Math.round(Number(totalMins) || 0));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function parseTimeTokenToMins(token) {
    const clean = String(token || '').trim().toUpperCase();
    const m = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/);
    if (!m) return null;
    let hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const ampm = m[3];
    if (mm > 59) return null;
    if (ampm === 'PM' && hh < 12) hh += 12;
    if (ampm === 'AM' && hh === 12) hh = 0;
    if (hh > 23) return null;
    return hh * 60 + mm;
  }

  function normalizeDateToken(str) {
    const s = String(str || '').trim();
    let m = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

    m = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;

    m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b/);
    if (m) {
      const monKey = m[2].slice(0, 3).toLowerCase();
      if (MONTH_MAP[monKey]) return `${m[3]}-${MONTH_MAP[monKey]}-${m[1].padStart(2, '0')}`;
    }
    return null;
  }

  function getSelectedDailyDate() {
    const inp = document.getElementById('dailyDateInput')
      || document.getElementById('shiftDateInput')
      || document.getElementById('activeDateInput')
      || document.querySelector('#panel-daily input[type="date"]');
    return (inp && inp.value) || activePreviewDate || PayrollStore.todayISO();
  }

  function setSelectedDailyDate(dateStr) {
    if (!dateStr) return;
    activePreviewDate = dateStr;
    const inp = document.getElementById('dailyDateInput')
      || document.getElementById('shiftDateInput')
      || document.getElementById('activeDateInput')
      || document.querySelector('#panel-daily input[type="date"]');
    if (inp && inp.value !== dateStr) inp.value = dateStr;
  }

  /* --------------------------------------------------------------------------
   * 1. PDF.js Coordinate-Based Line Reconstruction (with Kerning Gap Repair)
   * -------------------------------------------------------------------------- */
  function ensurePdfJsWorker() {
    if (typeof window.pdfjsLib === 'undefined') return false;
    if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    return true;
  }

  async function extractLinesFromPdfFile(file) {
    if (!ensurePdfJsWorker()) {
      throw new Error('PDF.js library is not loaded. Refresh the page.');
    }
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const allLines = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rows = [];

      (textContent.items || []).forEach(item => {
        const str = String(item.str || '').trim();
        if (!str) return;
        const x = item.transform ? item.transform[4] : 0;
        const y = item.transform ? item.transform[5] : 0;
        const w = Number(item.width) || 0;

        let targetRow = rows.find(r => Math.abs(r.y - y) <= 3.5);
        if (!targetRow) {
          targetRow = { y, cells: [] };
          rows.push(targetRow);
        }
        targetRow.cells.push({ x, w, str });
      });

      rows.sort((a, b) => b.y - a.y);
      rows.forEach(r => {
        r.cells.sort((a, b) => a.x - b.x);
        let joined = '';
        for (let i = 0; i < r.cells.length; i++) {
          const curr = r.cells[i];
          if (i === 0) {
            joined = curr.str;
          } else {
            const prev = r.cells[i - 1];
            const gap = curr.x - (prev.x + prev.w);
            // Stitch split glyph fragments (e.g. "Andisw" + "a") when gap is tiny
            const isLetterSplit = gap < 2.2 && /[A-Za-zÀ-ÿ]$/.test(prev.str) && /^[a-zà-ÿ]/.test(curr.str);
            joined += (isLetterSplit ? '' : ' ') + curr.str;
          }
        }
        joined = joined.replace(/\s+/g, ' ').trim();
        if (joined) allLines.push(joined);
      });
    }

    return allLines;
  }

  /* --------------------------------------------------------------------------
   * 2. Employee Identification, Auto-Vault Sync & Editable Staff & Rates Vault
   * -------------------------------------------------------------------------- */
  function extractEmployeeIdentifier(line) {
    let cleaned = String(line || '')
      .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}\s+[A-Za-z]{3,9}\s+20\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/gi, ' ')
      .replace(/\b(?:NSO|NSI)\b/gi, ' ')
      .replace(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/gi, ' ')
      .replace(/\b\d+\.\d+\b/g, ' ')
      .replace(/[|:;()[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) return null;

    const numMatch = cleaned.match(/^(\d{1,5})\s*(?:-\s*)?([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){1,4})$/);
    if (numMatch) {
      const words = numMatch[2].split(/\s+/);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => NOISE_NAME_WORDS.has(w.toLowerCase()))) {
        return { pilotNumber: numMatch[1], rawName: numMatch[2].trim() };
      }
    }

    const nameMatch = cleaned.match(/^([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){1,4})$/);
    if (nameMatch) {
      const words = nameMatch[1].split(/\s+/);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => NOISE_NAME_WORDS.has(w.toLowerCase()))) {
        return { pilotNumber: '', rawName: nameMatch[1].trim() };
      }
    }

    return null;
  }

  function matchRosterEmployee(identifier, employees) {
    if (!identifier) return null;
    const list = employees || [];
    const pilotNum = String(identifier.pilotNumber || '').trim();
    const rawName = String(identifier.rawName || '').trim().toLowerCase();

    if (pilotNum) {
      const byPilot = list.find(e => String(e.pilotNumber || '').trim() === pilotNum);
      if (byPilot) return byPilot;
    }

    if (rawName) {
      const exact = list.find(e => String(e.fullName || '').trim().toLowerCase() === rawName);
      if (exact) return exact;

      const inTokens = rawName.split(/\s+/).filter(t => t.length > 1);
      let best = null;
      let bestScore = 0;
      list.forEach(emp => {
        const empTokens = String(emp.fullName || '').trim().toLowerCase().split(/\s+/).filter(t => t.length > 1);
        const matches = inTokens.filter(t => empTokens.includes(t)).length;
        const score = matches / Math.max(inTokens.length, empTokens.length, 1);
        if (matches >= 2 && score > bestScore) {
          bestScore = score;
          best = emp;
        }
      });
      if (best) return best;
    }

    return null;
  }

  function autoRegisterMissingPosEmployees(entries) {
    const store = PayrollStore.getActiveStore();
    if (!Array.isArray(store.employees)) store.employees = [];
    let addedCount = 0;

    entries.forEach(entry => {
      if (entry.empId) return;
      const existing = matchRosterEmployee(
        { pilotNumber: entry.pilotNumber, rawName: entry.employeeName },
        store.employees
      );
      if (existing) {
        entry.empId = existing.id;
        entry.employeeName = existing.fullName;
        entry.dept = existing.dept || entry.dept;
        return;
      }

      const newEmp = {
        id: PayrollStore.generateId('emp'),
        pilotNumber: String(entry.pilotNumber || '').trim(),
        fullName: String(entry.employeeName || '').trim(),
        idNumber: '',
        jobTitle: '',
        dept: 'UNASSIGNED',
        payType: 'WEEKLY_HOURLY',
        rate: 0,
        monthlyMealAllowance: 0,
        dailyMealAllowance: 0,
        startDate: entry.date || PayrollStore.todayISO(),
        status: 'ACTIVE',
        taxiEligible: true,
        uifExempt: false
      };
      store.employees.push(newEmp);
      entry.empId = newEmp.id;
      addedCount++;
    });

    if (addedCount > 0) {
      PayrollStore.saveState();
    }
    return addedCount;
  }

  function formatPayTypeLabel(payType) {
    if (payType === 'MONTHLY_SALARY' || payType === 'MONTHLY_SALARIED') return 'Monthly Salary';
    if (payType === 'WEEKLY_FIXED') return 'Weekly Fixed';
    return 'Weekly Hourly';
  }

  function findStaffVaultTableBody() {
    const direct = document.getElementById('employeeTableBody')
      || document.getElementById('staffTableBody')
      || document.getElementById('vaultTableBody');
    if (direct) return direct;

    // Locate the table inside #panel-staff whose header contains "Pilot #" and "ID / Passport"
    const panel = document.getElementById('panel-staff') || document.body;
    const tables = Array.from(panel.querySelectorAll('table'));
    for (const tbl of tables) {
      if (/Pilot #/i.test(tbl.textContent) && /ID \/ Passport/i.test(tbl.textContent)) {
        let tbody = tbl.querySelector('tbody');
        if (!tbody) {
          tbody = document.createElement('tbody');
          tbl.appendChild(tbody);
        }
        return tbody;
      }
    }
    return null;
  }

  function loadEmployeeIntoForm(emp) {
    if (!emp) return;
    editingEmpId = emp.id;

    const setVal = (selectors, val) => {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) {
          if (el.type === 'checkbox') el.checked = Boolean(val);
          else el.value = val == null ? '' : String(val);
          return;
        }
      }
    };

    setVal(['#empPilotNum', '#pilotNumberInput', 'input[placeholder*="14"]'], emp.pilotNumber || '');
    setVal(['#empFullName', '#fullNameInput', 'input[placeholder*="First Name"]'], emp.fullName || '');
    setVal(['#empIdNumber', '#idNumberInput', 'input[placeholder*="13-digit"]'], emp.idNumber || '');
    setVal(['#empJobTitle', '#jobTitleInput', 'input[placeholder*="Griller"]'], emp.jobTitle || emp.role || '');
    setVal(['#empDept', '#deptSelect'], emp.dept || 'BOH');
    setVal(['#empPayType', '#payTypeSelect'], emp.payType || 'WEEKLY_HOURLY');
    setVal(['#empRate', '#rateInput', 'input[placeholder="0.00"]'], emp.rate || 0);
    setVal(['#empMonthlyMeals', '#mealsInput'], emp.monthlyMealAllowance || emp.dailyMealAllowance || 0);
    setVal(['#empStartDate', '#startDateInput', '#panel-staff input[type="date"]'], emp.startDate || '');
    setVal(['#empStatus', '#statusSelect'], emp.status || 'ACTIVE');
    setVal(['#empTaxiEligible', '#taxiCheckbox', '#panel-staff input[type="checkbox"]'], emp.taxiEligible !== false);

    const saveBtn = document.getElementById('btnSaveEmployee')
      || Array.from(document.querySelectorAll('#panel-staff button')).find(b => /Save|Update/i.test(b.textContent));
    if (saveBtn) saveBtn.textContent = `Update ${emp.fullName}`;

    document.getElementById('panel-staff')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function clearEmployeeForm() {
    editingEmpId = null;
    const panel = document.getElementById('panel-staff');
    const form = panel?.querySelector('form');
    if (form) form.reset();
    const saveBtn = document.getElementById('btnSaveEmployee')
      || Array.from(document.querySelectorAll('#panel-staff button')).find(b => /Save|Update/i.test(b.textContent));
    if (saveBtn) saveBtn.textContent = 'Save Employee';
  }

  function readEmployeeFormValues() {
    const panel = document.getElementById('panel-staff') || document;
    const getVal = selectors => {
      for (const sel of selectors) {
        const el = panel.querySelector(sel);
        if (el) return el.type === 'checkbox' ? el.checked : el.value;
      }
      return '';
    };

    const selects = Array.from(panel.querySelectorAll('select'));
    const deptVal = getVal(['#empDept', '#deptSelect']) || (selects[0] && selects[0].value) || 'BOH';
    const payTypeVal = getVal(['#empPayType', '#payTypeSelect']) || (selects[1] && selects[1].value) || 'WEEKLY_HOURLY';
    const statusVal = getVal(['#empStatus', '#statusSelect']) || (selects[2] && selects[2].value) || 'ACTIVE';

    return {
      pilotNumber: String(getVal(['#empPilotNum', '#pilotNumberInput', 'input[placeholder*="14"]'])).trim(),
      fullName: String(getVal(['#empFullName', '#fullNameInput', 'input[placeholder*="First Name"]'])).trim(),
      idNumber: String(getVal(['#empIdNumber', '#idNumberInput', 'input[placeholder*="13-digit"]'])).trim(),
      jobTitle: String(getVal(['#empJobTitle', '#jobTitleInput', 'input[placeholder*="Griller"]'])).trim(),
      dept: deptVal,
      payType: payTypeVal,
      rate: Math.round((parseFloat(getVal(['#empRate', '#rateInput', 'input[placeholder="0.00"]'])) || 0) * 100) / 100,
      monthlyMealAllowance: Math.round((parseFloat(getVal(['#empMonthlyMeals', '#mealsInput'])) || 0) * 100) / 100,
      startDate: String(getVal(['#empStartDate', '#startDateInput', 'input[type="date"]'])).trim(),
      status: statusVal || 'ACTIVE',
      taxiEligible: Boolean(getVal(['#empTaxiEligible', '#taxiCheckbox', 'input[type="checkbox"]']))
    };
  }

  function renderStaffVaultTable() {
    const tbody = findStaffVaultTableBody();
    if (!tbody) return;

    const store = PayrollStore.getActiveStore();
    const emps = [...(store.employees || [])].sort((a, b) => {
      const pA = parseInt(a.pilotNumber, 10);
      const pB = parseInt(b.pilotNumber, 10);
      if (!isNaN(pA) && !isNaN(pB) && pA !== pB) return pA - pB;
      return String(a.fullName || '').localeCompare(String(b.fullName || ''));
    });

    if (emps.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" class="p-6 text-center text-slate-400">No employees in Vault yet. Add staff above or upload a Pilot POS timesheet in Tab 1 to auto-import names.</td></tr>';
      return;
    }

    tbody.innerHTML = emps.map(emp => {
      const missingId = !emp.idNumber;
      const missingRate = !(Number(emp.rate) > 0);
      const missingDept = !emp.dept || emp.dept === 'UNASSIGNED';

      const idCell = missingId
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">Missing ID</span>'
        : `<span class="font-mono text-slate-700">${PayrollStore.escapeHtml(emp.idNumber)}</span>`;

      const deptCell = missingDept
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBF3E4] text-[#73511B] text-[10px] font-semibold">UNASSIGNED</span>'
        : `<span class="text-slate-700">${PayrollStore.escapeHtml(emp.dept)}</span>`;

      const rateCell = missingRate
        ? '<span class="px-1.5 py-0.5 rounded bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">R 0.00 (Set Rate)</span>'
        : `<span class="font-mono font-semibold text-slate-900">${PayrollStore.formatZar(emp.rate)}</span>`;

      return `
        <tr class="hover:bg-[#EDF3F8] border-b border-[#E5ECF2]">
          <td class="p-2 font-mono text-slate-600">${PayrollStore.escapeHtml(emp.pilotNumber || '-')}</td>
          <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(emp.fullName)}</td>
          <td class="p-2">${idCell}</td>
          <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(emp.jobTitle || emp.role || '-')}</td>
          <td class="p-2">${deptCell}</td>
          <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(formatPayTypeLabel(emp.payType))}</td>
          <td class="p-2 text-right">${rateCell}</td>
          <td class="p-2 text-right font-mono text-slate-600">${PayrollStore.formatZar(emp.monthlyMealAllowance || emp.dailyMealAllowance || 0)}</td>
          <td class="p-2 text-center">${emp.taxiEligible !== false ? 'Yes' : 'No'}</td>
          <td class="p-2 text-center">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${emp.status === 'ACTIVE' ? 'bg-[#E5F3EC] text-[#1E523A]' : 'bg-slate-200 text-slate-600'}">${PayrollStore.escapeHtml(emp.status || 'ACTIVE')}</span>
          </td>
          <td class="p-2 text-right whitespace-nowrap space-x-2">
            <button type="button" data-edit-emp="${PayrollStore.escapeHtml(emp.id)}" class="px-2 py-0.5 rounded bg-[#DCE7F2] hover:bg-[#C8D9EA] text-[#1E3B56] font-semibold text-xs">Edit</button>
            <button type="button" data-del-emp="${PayrollStore.escapeHtml(emp.id)}" class="text-[#7F2D2D] hover:underline font-semibold text-xs">Delete</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-edit-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit-emp');
        const target = (PayrollStore.getActiveStore().employees || []).find(e => e.id === id);
        if (target) {
          loadEmployeeIntoForm(target);
          PayrollStore.showToast(`Editing ${target.fullName} — update fields above and click Update.`, 'info');
        }
      });
    });

    tbody.querySelectorAll('[data-del-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-emp');
        const store = PayrollStore.getActiveStore();
        store.employees = (store.employees || []).filter(e => e.id !== id);
        if (editingEmpId === id) clearEmployeeForm();
        PayrollStore.saveState();
        renderStaffVaultTable();
        PayrollStore.showToast('Employee removed from Vault.', 'info');
      });
    });
  }

  function initStaffVaultBindings() {
    const panel = document.getElementById('panel-staff');
    if (!panel || panel.dataset.vaultBound) return;
    panel.dataset.vaultBound = 'true';

    const form = panel.querySelector('form');
    const saveHandler = e => {
      if (e) e.preventDefault();
      const data = readEmployeeFormValues();
      if (!data.fullName) {
        PayrollStore.showToast('Enter the employee Full Name.', 'warning');
        return;
      }

      const store = PayrollStore.getActiveStore();
      if (!Array.isArray(store.employees)) store.employees = [];

      if (editingEmpId) {
        const idx = store.employees.findIndex(item => item.id === editingEmpId);
        if (idx >= 0) {
          store.employees[idx] = Object.assign({}, store.employees[idx], data);
          PayrollStore.showToast(`Updated ${data.fullName} in Staff Vault.`, 'success');
        }
      } else {
        store.employees.push(Object.assign({
          id: PayrollStore.generateId('emp'),
          dailyMealAllowance: 0,
          uifExempt: false
        }, data));
        PayrollStore.showToast(`Saved ${data.fullName} to Staff Vault.`, 'success');
      }

      // Re-link any unlinked shifts in the current daily preview
      Object.keys(previewBuckets).forEach(d => {
        previewBuckets[d] = previewBuckets[d].map(sh => {
          const matched = matchRosterEmployee({ pilotNumber: sh.pilotNumber, rawName: sh.employeeName }, store.employees);
          if (matched) {
            sh.empId = matched.id;
            sh.employeeName = matched.fullName;
            sh.dept = matched.dept || sh.dept;
            sh.taxiEligible = matched.taxiEligible !== false;
            sh.taxiAmount = (!sh.nsoFlag && sh.taxiTrip > 0 && sh.taxiEligible) ? 10 : 0;
          }
          return sh;
        });
      });

      clearEmployeeForm();
      PayrollStore.saveState();
      renderStaffVaultTable();
      if (activePreviewDate) renderDailyPreview(activePreviewDate);
    };

    if (form) {
      form.addEventListener('submit', saveHandler);
    } else {
      const saveBtn = document.getElementById('btnSaveEmployee')
        || Array.from(panel.querySelectorAll('button')).find(b => /Save|Update/i.test(b.textContent));
      saveBtn?.addEventListener('click', saveHandler);
    }

    const clearBtn = document.getElementById('btnClearEmployeeForm')
      || Array.from(panel.querySelectorAll('button')).find(b => /Clear/i.test(b.textContent));
    clearBtn?.addEventListener('click', clearEmployeeForm);

    renderStaffVaultTable();
  }

  /* --------------------------------------------------------------------------
   * 3. Shift Calculation Engine (Pairs, NSO/NSI, Rollover, Breaks, Taxi)
   * -------------------------------------------------------------------------- */
  function evaluateEmployeeDayShifts(meta, punchEvents, dateStr) {
    const store = PayrollStore.getActiveStore();
    const emp = matchRosterEmployee(meta, store.employees || []);
    const employeeName = emp ? emp.fullName : (meta.rawName || `POS #${meta.pilotNumber}`);
    const pilotNumber = (emp && emp.pilotNumber) || meta.pilotNumber || '';
    const dept = (emp && emp.dept) || 'UNASSIGNED';
    const taxiEligible = emp ? Boolean(emp.taxiEligible) : true;

    let nsoFlag = false;
    let nsoReason = '';
    const validPairs = [];

    for (const ev of punchEvents) {
      if (ev.hasNsi) {
        nsoFlag = true;
        nsoReason = 'NSI (Missing Clock-In)';
        break;
      }
      if (ev.hasNso || ev.inMins === null || ev.outMins === null) {
        nsoFlag = true;
        nsoReason = 'NSO (Missing Clock-Out)';
        break;
      }

      let inM = ev.inMins;
      let outM = ev.outMins;

      if (outM < inM) {
        if (outM <= 60) {
          outM += 1440;
        } else {
          nsoFlag = true;
          nsoReason = 'NSO (Next-day logout > 01:00 AM)';
          break;
        }
      }

      const segDur = outM - inM;
      if (segDur < 5) continue;
      validPairs.push({ inM, outM, dur: segDur });
    }

    if (!nsoFlag && validPairs.length === 0) {
      nsoFlag = true;
      nsoReason = 'NSO (No valid >=5m shift)';
    }

    if (nsoFlag) {
      return {
        id: PayrollStore.generateId('shf'),
        date: dateStr,
        empId: emp ? emp.id : '',
        pilotNumber,
        employeeName,
        dept,
        timeIn: punchEvents[0]?.inStr || '-',
        timeOut: punchEvents[punchEvents.length - 1]?.outStr || 'NSO',
        rawMins: 0,
        breakMins: 0,
        breakShortfallMins: 0,
        finalMins: 0,
        hours: 0,
        nsoFlag: true,
        nsoReason,
        bceaAlert: false,
        taxiEligible,
        taxiTrip: 0,
        taxiAmount: 0,
        manualOverride: false,
        locked: false
      };
    }

    validPairs.sort((a, b) => a.inM - b.inM);
    const rawMins = validPairs.reduce((s, p) => s + p.dur, 0);

    let breakMins = 0;
    for (let i = 1; i < validPairs.length; i++) {
      const gap = validPairs[i].inM - validPairs[i - 1].outM;
      if (gap > 0) breakMins += gap;
    }

    const requiredBreakMins = rawMins > 600 ? 60 : (rawMins >= 480 ? 30 : 0);
    const breakShortfallMins = Math.max(0, requiredBreakMins - breakMins);
    const finalMins = Math.max(0, rawMins - breakShortfallMins);
    const hours = Math.round(finalMins) / 60;

    const firstIn = validPairs[0].inM;
    const lastOut = validPairs[validPairs.length - 1].outM;
    const bceaAlert = finalMins > 660;
    const qualifiesTaxi = taxiEligible && lastOut > 1080;

    return {
      id: PayrollStore.generateId('shf'),
      date: dateStr,
      empId: emp ? emp.id : '',
      pilotNumber,
      employeeName,
      dept,
      timeIn: minsToHHMM(firstIn % 1440),
      timeOut: minsToHHMM(lastOut % 1440),
      rawMins,
      breakMins,
      breakShortfallMins,
      finalMins,
      hours,
      nsoFlag: false,
      nsoReason: '',
      bceaAlert,
      taxiEligible,
      taxiTrip: qualifiesTaxi ? 1 : 0,
      taxiAmount: qualifiesTaxi ? 10 : 0,
      manualOverride: false,
      locked: false
    };
  }

  /* --------------------------------------------------------------------------
   * 4. Pilot POS Line & CSV Parsers
   * -------------------------------------------------------------------------- */
  function parsePilotLines(lines, fallbackDateStr) {
    let currentReportDate = fallbackDateStr || getSelectedDailyDate();
    let currentEmpMeta = null;
    const grouped = new Map();

    function addEvent(dateStr, empMeta, eventObj) {
      const empKey = (empMeta.pilotNumber || empMeta.rawName || 'UNKNOWN').toLowerCase();
      const bucketKey = `${dateStr}__${empKey}`;
      if (!grouped.has(bucketKey)) {
        grouped.set(bucketKey, { dateStr, empMeta, events: [] });
      }
      grouped.get(bucketKey).events.push(eventObj);
    }

    lines.forEach(rawLine => {
      const line = String(rawLine || '').trim();
      if (!line) return;
      const lower = ` ${line.toLowerCase()} `;

      if (SUMMARY_KEYWORDS.some(kw => lower.includes(kw))) return;

      const timeMatches = line.match(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/gi) || [];
      const hasNso = /\bNSO\b/i.test(line);
      const hasNsi = /\bNSI\b/i.test(line);

      if (timeMatches.length === 0 && !hasNso && !hasNsi && HEADER_KEYWORDS.some(kw => lower.includes(kw))) {
        const hdrDate = normalizeDateToken(line);
        if (hdrDate && !/printed on/i.test(lower)) currentReportDate = hdrDate;
        return;
      }

      const lineDate = normalizeDateToken(line);
      if (lineDate && timeMatches.length === 0 && !hasNso && !hasNsi && !/printed on/i.test(lower)) {
        currentReportDate = lineDate;
      }

      const maybeEmp = extractEmployeeIdentifier(line);
      if (maybeEmp && timeMatches.length === 0 && !hasNso && !hasNsi) {
        currentEmpMeta = maybeEmp;
        return;
      }

      if (timeMatches.length > 0 || hasNso || hasNsi) {
        const shiftDate = lineDate || currentReportDate;
        const rowEmp = maybeEmp || currentEmpMeta;
        if (!rowEmp) return;
        if (maybeEmp) currentEmpMeta = maybeEmp;

        if (hasNsi) {
          addEvent(shiftDate, rowEmp, {
            hasNsi: true,
            hasNso: false,
            inStr: 'NSI',
            outStr: timeMatches[0] || '-',
            inMins: null,
            outMins: timeMatches[0] ? parseTimeTokenToMins(timeMatches[0]) : null
          });
          return;
        }

        if (hasNso || timeMatches.length === 1) {
          addEvent(shiftDate, rowEmp, {
            hasNsi: false,
            hasNso: true,
            inStr: timeMatches[0] || '-',
            outStr: 'NSO',
            inMins: timeMatches[0] ? parseTimeTokenToMins(timeMatches[0]) : null,
            outMins: null
          });
          return;
        }

        addEvent(shiftDate, rowEmp, {
          hasNsi: false,
          hasNso: false,
          inStr: timeMatches[0],
          outStr: timeMatches[1],
          inMins: parseTimeTokenToMins(timeMatches[0]),
          outMins: parseTimeTokenToMins(timeMatches[1])
        });
      }
    });

    const resultsByDate = {};
    grouped.forEach(group => {
      const entry = evaluateEmployeeDayShifts(group.empMeta, group.events, group.dateStr);
      if (!resultsByDate[group.dateStr]) resultsByDate[group.dateStr] = [];
      resultsByDate[group.dateStr].push(entry);
    });

    return resultsByDate;
  }

  function parseCsvText(csvText, fallbackDateStr) {
    const rawLines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const convertedLines = [];

    rawLines.forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const cols = trimmed.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || trimmed.split(',');
      const joined = cols.map(c => c.replace(/^"|"$/g, '').trim()).filter(Boolean).join(' ');
      if (joined) convertedLines.push(joined);
    });

    return parsePilotLines(convertedLines, fallbackDateStr);
  }

  /* --------------------------------------------------------------------------
   * 5. Preview Table Rendering (Strictly Scoped Inside #panel-daily)
   * -------------------------------------------------------------------------- */
  function ensurePreviewContainer() {
    let tbody = document.getElementById('dailyPreviewTableBody')
      || document.getElementById('previewTableBody')
      || document.getElementById('posPreviewTableBody');

    if (tbody) return tbody;

    // Strictly target #panel-daily (or first tab panel) — NEVER document.body
    const panel = document.getElementById('panel-daily')
      || document.querySelector('[id^="panel-"]:first-of-type')
      || document.querySelector('main > div:first-child');
    if (!panel) return null;

    const wrapper = document.createElement('div');
    wrapper.id = 'dailyPreviewWrapper';
    wrapper.className = 'mt-4 bg-white border border-[#D8E2EC] rounded-lg overflow-hidden shadow-sm';
    wrapper.innerHTML = `
      <div class="bg-[#DCE7F2] px-4 py-2.5 border-b border-[#B9CDE0] flex flex-wrap justify-between items-center gap-2">
        <div class="font-bold text-sm text-[#1E3B56]">Extracted Daily Shift Preview (<span id="autoPreviewDateLabel">-</span>)</div>
        <button type="button" id="btnLockDay" class="px-3 py-1.5 rounded bg-[#1E523A] hover:bg-[#163F2C] text-white text-xs font-semibold">Lock Day to Ledger</button>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="bg-[#F4F7FA] text-slate-700 border-b border-[#D8E2EC]">
            <tr>
              <th class="p-2">POS #</th>
              <th class="p-2">Employee</th>
              <th class="p-2">Dept</th>
              <th class="p-2">Time In</th>
              <th class="p-2">Time Out</th>
              <th class="p-2 text-right">Break Ded.</th>
              <th class="p-2 text-right">Payable Hrs</th>
              <th class="p-2 text-right">Taxi</th>
              <th class="p-2">Status / Override</th>
            </tr>
          </thead>
          <tbody id="dailyPreviewTableBody" class="divide-y divide-[#E5ECF2]"></tbody>
        </table>
      </div>
    `;
    panel.appendChild(wrapper);
    document.getElementById('btnLockDay')?.addEventListener('click', lockCurrentPreviewDay);
    return document.getElementById('dailyPreviewTableBody');
  }

  function renderDailyPreview(dateStr) {
    const targetDate = dateStr || activePreviewDate || getSelectedDailyDate();
    activePreviewDate = targetDate;

    const labelEl = document.getElementById('autoPreviewDateLabel') || document.getElementById('previewDateBadge');
    if (labelEl) labelEl.textContent = targetDate;

    const store = PayrollStore.getActiveStore();
    const rows = previewBuckets[targetDate]
      || (store.dailyLogs && store.dailyLogs[targetDate])
      || [];

    const tbody = ensurePreviewContainer();
    if (!tbody) return;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="p-6 text-center text-slate-400">No shifts loaded for ${PayrollStore.escapeHtml(targetDate)}. Click or drop a Pilot POS PDF/CSV above.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((r, idx) => {
      const matchedEmp = r.empId ? (store.employees || []).find(e => e.id === r.empId) : null;
      const incompleteProfile = matchedEmp && (!matchedEmp.idNumber || !(Number(matchedEmp.rate) > 0) || matchedEmp.dept === 'UNASSIGNED');

      let badge = '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] text-[10px] font-semibold">Valid</span>';
      if (r.nsoFlag) {
        badge = `<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] border border-[#E7BDBD] text-[10px] font-semibold">${PayrollStore.escapeHtml(r.nsoReason || 'NSO Void')}</span>`;
      } else if (r.bceaAlert) {
        badge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">BCEA &gt;11h</span>';
      } else if (incompleteProfile) {
        badge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">Complete Profile in Tab 3</span>';
      }

      if (r.locked) {
        badge += ' <span class="px-1.5 py-0.5 rounded bg-[#DCE7F2] text-[#1E3B56] text-[10px] font-semibold">Locked</span>';
      }

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 font-mono text-slate-600">${PayrollStore.escapeHtml(r.pilotNumber || '-')}</td>
          <td class="p-2 font-semibold text-slate-900">${PayrollStore.escapeHtml(r.employeeName)}</td>
          <td class="p-2 text-slate-600">${PayrollStore.escapeHtml(r.dept)}</td>
          <td class="p-2 font-mono">${PayrollStore.escapeHtml(r.timeIn || '-')}</td>
          <td class="p-2 font-mono">${PayrollStore.escapeHtml(r.timeOut || '-')}</td>
          <td class="p-2 text-right font-mono text-slate-600">${r.breakShortfallMins ? `-${r.breakShortfallMins}m` : '0m'}</td>
          <td class="p-2 text-right font-mono font-bold text-slate-900">${Number(r.hours || 0).toFixed(2)}</td>
          <td class="p-2 text-right font-mono text-[#234869]">${PayrollStore.formatZar(r.taxiAmount || 0)}</td>
          <td class="p-2 whitespace-nowrap flex items-center gap-2">
            ${badge}
            <button type="button" data-override-idx="${idx}" class="px-2 py-0.5 rounded border border-[#C5D4E2] bg-white hover:bg-[#DCE7F2] text-[11px] font-semibold text-[#1E3B56]">Override</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-override-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-override-idx'), 10);
        const item = rows[idx];
        if (!item) return;
        const val = prompt(
          `Manual override for ${item.employeeName} (${targetDate}):\nEnter decimal hours (e.g. 8.5), HH:MM (e.g. 08:30), or NSO to void:`,
          item.nsoFlag ? 'NSO' : Number(item.hours || 0).toFixed(2)
        );
        if (val === null) return;
        const trimmed = val.trim().toUpperCase();
        if (trimmed === 'NSO' || trimmed === 'NSI') {
          item.nsoFlag = true;
          item.nsoReason = `${trimmed} (Manual Void)`;
          item.finalMins = 0;
          item.hours = 0;
          item.taxiTrip = 0;
          item.taxiAmount = 0;
        } else if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
          const [hh, mm] = trimmed.split(':').map(Number);
          const mins = hh * 60 + mm;
          item.nsoFlag = false;
          item.nsoReason = '';
          item.finalMins = mins;
          item.hours = Math.round(mins) / 60;
          item.bceaAlert = mins > 660;
        } else {
          const dec = parseFloat(trimmed);
          if (!isNaN(dec) && dec >= 0) {
            const mins = Math.round(dec * 60);
            item.nsoFlag = false;
            item.nsoReason = '';
            item.finalMins = mins;
            item.hours = Math.round(mins) / 60;
            item.bceaAlert = mins > 660;
          }
        }
        item.manualOverride = true;
        previewBuckets[targetDate] = rows;
        renderDailyPreview(targetDate);
      });
    });
  }

  function lockCurrentPreviewDay() {
    const targetDate = activePreviewDate || getSelectedDailyDate();
    const store = PayrollStore.getActiveStore();
    const rows = previewBuckets[targetDate] || (store.dailyLogs && store.dailyLogs[targetDate]) || [];

    if (rows.length === 0) {
      PayrollStore.showToast(`No shift rows to lock for ${targetDate}.`, 'warning');
      return;
    }

    if (!store.dailyLogs) store.dailyLogs = {};
    if (!store.lockedDays) store.lockedDays = {};

    store.dailyLogs[targetDate] = rows.map(r => Object.assign({}, r, { locked: true }));
    store.lockedDays[targetDate] = true;
    previewBuckets[targetDate] = store.dailyLogs[targetDate];

    PayrollStore.saveState();
    window.dispatchEvent(new CustomEvent('dayLocked', { detail: { date: targetDate } }));
    renderDailyPreview(targetDate);
    PayrollStore.showToast(`Locked ${rows.length} shift(s) for ${targetDate} into the payroll ledger.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 6. Batch Multi-File Ingestion & Dropzone Event Wiring
   * -------------------------------------------------------------------------- */
  async function handleUploadedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const fallbackDate = getSelectedDailyDate();
    let totalRows = 0;
    let newlyAddedStaff = 0;
    const datesUpdated = new Set();

    for (const file of files) {
      const name = (file.name || '').toLowerCase();
      try {
        let extractedMap = {};
        if (name.endsWith('.csv') || file.type === 'text/csv') {
          const text = await file.text();
          extractedMap = parseCsvText(text, fallbackDate);
        } else if (name.endsWith('.pdf') || file.type === 'application/pdf') {
          const lines = await extractLinesFromPdfFile(file);
          extractedMap = parsePilotLines(lines, fallbackDate);
        } else {
          PayrollStore.showToast(`Skipped unsupported file: ${file.name}`, 'warning');
          continue;
        }

        Object.keys(extractedMap).forEach(d => {
          const list = extractedMap[d] || [];
          newlyAddedStaff += autoRegisterMissingPosEmployees(list);
          if (!previewBuckets[d]) previewBuckets[d] = [];
          previewBuckets[d] = previewBuckets[d].concat(list);
          totalRows += list.length;
          datesUpdated.add(d);
        });
      } catch (err) {
        console.error('POS extraction failed:', err);
        PayrollStore.showToast(`Error reading ${file.name}: ${err.message || err}`, 'error');
      }
    }

    const sortedDates = Array.from(datesUpdated).sort();
    if (sortedDates.length > 0) {
      setSelectedDailyDate(sortedDates[0]);
      renderDailyPreview(sortedDates[0]);
      renderStaffVaultTable();
      const extraNote = newlyAddedStaff > 0
        ? ` (${newlyAddedStaff} staff auto-added to Tab 3 Vault for editing)`
        : '';
      PayrollStore.showToast(
        `Extracted ${totalRows} shift(s) across ${sortedDates.length} day(s)${extraNote}.`,
        'success'
      );
    } else {
      PayrollStore.showToast('No valid Pilot POS clock-in/out rows detected in the uploaded file(s).', 'warning');
    }
  }

  function findDropZoneAndInput() {
    const dropZone = document.getElementById('posDropZone')
      || document.getElementById('pdfDropZone')
      || document.getElementById('timesheetDropZone')
      || document.getElementById('fileDropZone')
      || document.getElementById('dropZone')
      || Array.from(document.querySelectorAll('div, label, section')).find(el =>
           el.classList.contains('border-dashed') &&
           /Pilot POS Timesheet/i.test(el.textContent || '')
         );

    let fileInput = document.getElementById('posFileInput')
      || document.getElementById('pdfFileInput')
      || document.getElementById('timesheetFileInput')
      || (dropZone && dropZone.querySelector('input[type="file"]'))
      || document.querySelector('#panel-daily input[type="file"], input[type="file"][accept*="pdf"]');

    if (!fileInput && dropZone) {
      fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = 'posFileInput';
      fileInput.accept = '.pdf,.csv,application/pdf,text/csv';
      fileInput.multiple = true;
      fileInput.style.display = 'none';
      dropZone.appendChild(fileInput);
    }

    return { dropZone, fileInput };
  }

  function initPdfExtractor() {
    const { dropZone, fileInput } = findDropZoneAndInput();

    if (dropZone && fileInput && !dropZone.dataset.posBound) {
      dropZone.dataset.posBound = 'true';
      dropZone.style.cursor = 'pointer';

      dropZone.addEventListener('click', e => {
        if (e.target === fileInput) return;
        if (dropZone.tagName === 'LABEL' && dropZone.control === fileInput) return;
        fileInput.value = '';
        fileInput.click();
      });

      fileInput.addEventListener('change', e => {
        if (e.target.files && e.target.files.length > 0) {
          handleUploadedFiles(e.target.files);
        }
      });

      ['dragenter', 'dragover'].forEach(evtName => {
        dropZone.addEventListener(evtName, e => {
          e.preventDefault();
          e.stopPropagation();
          dropZone.classList.add('ring-2', 'ring-[#5B8DB8]', 'bg-[#E6F0F8]');
        });
      });

      ['dragleave', 'drop'].forEach(evtName => {
        dropZone.addEventListener(evtName, e => {
          e.preventDefault();
          e.stopPropagation();
          dropZone.classList.remove('ring-2', 'ring-[#5B8DB8]', 'bg-[#E6F0F8]');
        });
      });

      dropZone.addEventListener('drop', e => {
        const dtFiles = e.dataTransfer && e.dataTransfer.files;
        if (dtFiles && dtFiles.length > 0) {
          handleUploadedFiles(dtFiles);
        }
      });
    }

    const dateInp = document.getElementById('dailyDateInput')
      || document.getElementById('shiftDateInput')
      || document.getElementById('activeDateInput')
      || document.querySelector('#panel-daily input[type="date"]');
    dateInp?.addEventListener('change', () => {
      renderDailyPreview(dateInp.value);
    });

    (document.getElementById('btnLockDay') || document.getElementById('lockDayBtn'))
      ?.addEventListener('click', lockCurrentPreviewDay);

    initStaffVaultBindings();
    window.addEventListener('stateChanged', renderStaffVaultTable);

    activePreviewDate = getSelectedDailyDate();
    renderDailyPreview(activePreviewDate);
  }

  global.PdfExtractor = {
    handleUploadedFiles,
    parsePilotLines,
    parseCsvText,
    renderDailyPreview,
    lockCurrentPreviewDay,
    renderStaffVaultTable
  };
  global.PosExtractor = global.PdfExtractor;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractor);
  } else {
    initPdfExtractor();
  }
})(window);
