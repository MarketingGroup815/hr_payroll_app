/* ============================================================================
 * pdf-extractor.js
 * Self-Binding Pilot POS Dropzone (PDF & CSV), PDF.js Coordinate Line
 * Reconstruction, Summary Noise Filter, SA Employee Matching, NSO/NSI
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

  function round2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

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
    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    // DD/MM/YYYY or DD-MM-YYYY
    m = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
    if (m) {
      return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    // DD MMM YYYY (e.g. 08 Dec 2026)
    m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b/);
    if (m) {
      const monKey = m[2].slice(0, 3).toLowerCase();
      if (MONTH_MAP[monKey]) {
        return `${m[3]}-${MONTH_MAP[monKey]}-${m[1].padStart(2, '0')}`;
      }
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
    if (inp && inp.value !== dateStr) {
      inp.value = dateStr;
    }
  }

  /* --------------------------------------------------------------------------
   * 1. PDF.js Coordinate-Based Line Reconstruction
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
      throw new Error('PDF.js library is not loaded. Check your internet connection or refresh the page.');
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

        // Group fragments sharing a Y coordinate within 3.5pt tolerance
        let targetRow = rows.find(r => Math.abs(r.y - y) <= 3.5);
        if (!targetRow) {
          targetRow = { y, cells: [] };
          rows.push(targetRow);
        }
        targetRow.cells.push({ x, str });
      });

      // Sort top-to-bottom (descending PDF Y) and left-to-right (ascending PDF X)
      rows.sort((a, b) => b.y - a.y);
      rows.forEach(r => {
        r.cells.sort((a, b) => a.x - b.x);
        const joined = r.cells.map(c => c.str).join(' ').replace(/\s+/g, ' ').trim();
        if (joined) allLines.push(joined);
      });
    }

    return allLines;
  }

  /* --------------------------------------------------------------------------
   * 2. Employee Matching (Pilot POS # + 2 to 4 Word SA Names)
   * -------------------------------------------------------------------------- */
  function extractEmployeeIdentifier(line) {
    let cleaned = String(line || '');
    // Strip dates, timestamps, NSO/NSI, weekday names, and decimal durations
    cleaned = cleaned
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

    // Pattern A: Numbered header e.g. "10 Anicia September" or "8 - Jan van Wyk"
    const numMatch = cleaned.match(/^(\d{1,5})\s*(?:-\s*)?([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){1,4})$/);
    if (numMatch) {
      const words = numMatch[2].split(/\s+/);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => NOISE_NAME_WORDS.has(w.toLowerCase()))) {
        return { pilotNumber: numMatch[1], rawName: numMatch[2].trim() };
      }
    }

    // Pattern B: Standalone 2- to 4-word name (supporting multi-word SA surnames)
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

      // Token-overlap match (handles middle names or reversed surname/first name)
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
        // Post-midnight close: allowed up to 01:00 AM (<= 60 mins)
        if (outM <= 60) {
          outM += 1440;
        } else {
          nsoFlag = true;
          nsoReason = 'NSO (Next-day logout > 01:00 AM)';
          break;
        }
      }

      const segDur = outM - inM;
      // Ignore accidental micro-punches shorter than 5 minutes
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

    // Required break: 60m when >10h (600m), 30m when >=8h (480m), 0m under 8h
    const requiredBreakMins = rawMins > 600 ? 60 : (rawMins >= 480 ? 30 : 0);
    const breakShortfallMins = Math.max(0, requiredBreakMins - breakMins);
    const finalMins = Math.max(0, rawMins - breakShortfallMins);
    const hours = Math.round(finalMins) / 60;

    const firstIn = validPairs[0].inM;
    const lastOut = validPairs[validPairs.length - 1].outM;
    const bceaAlert = finalMins > 660; // > 11.00h
    const qualifiesTaxi = taxiEligible && lastOut > 1080; // Strictly after 18:00 (including post-midnight >1440)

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
    const grouped = new Map(); // key: `${dateStr}__${empKey}`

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

      // Step 2: Discard summary/total rows BEFORE inspecting timestamps
      if (SUMMARY_KEYWORDS.some(kw => lower.includes(kw))) {
        return;
      }

      const timeMatches = line.match(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/gi) || [];
      const hasNso = /\bNSO\b/i.test(line);
      const hasNsi = /\bNSI\b/i.test(line);

      // Discard header lines when no punch timestamps are present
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

        // When 3 timestamps appear on a single row, first two are Time In & Time Out (ignore 3rd printed duration)
        const inStr = timeMatches[0];
        const outStr = timeMatches[1];
        addEvent(shiftDate, rowEmp, {
          hasNsi: false,
          hasNso: false,
          inStr,
          outStr,
          inMins: parseTimeTokenToMins(inStr),
          outMins: parseTimeTokenToMins(outStr)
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
      // Split CSV columns respecting quotes
      const cols = trimmed.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || trimmed.split(',');
      const joined = cols.map(c => c.replace(/^"|"$/g, '').trim()).filter(Boolean).join(' ');
      if (joined) convertedLines.push(joined);
    });

    return parsePilotLines(convertedLines, fallbackDateStr);
  }

  /* --------------------------------------------------------------------------
   * 5. Preview Table Rendering, Manual Override & Day Locking
   * -------------------------------------------------------------------------- */
  function ensurePreviewContainer() {
    let tbody = document.getElementById('dailyPreviewTableBody')
      || document.getElementById('previewTableBody')
      || document.getElementById('posPreviewTableBody');

    if (tbody) return tbody;

    const panel = document.getElementById('panel-daily') || document.body;
    const wrapper = document.createElement('div');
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
      let badge = '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] text-[10px] font-semibold">Valid</span>';
      if (r.nsoFlag) {
        badge = `<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] border border-[#E7BDBD] text-[10px] font-semibold">${PayrollStore.escapeHtml(r.nsoReason || 'NSO Void')}</span>`;
      } else if (r.bceaAlert) {
        badge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">BCEA &gt;11h</span>';
      } else if (!r.empId) {
        badge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">Unmatched Staff</span>';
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
      PayrollStore.showToast(
        `Extracted ${totalRows} shift(s) across ${sortedDates.length} day(s) from ${files.length} file(s).`,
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

      // Click anywhere on dashed box -> open File Explorer
      dropZone.addEventListener('click', e => {
        if (e.target === fileInput) return;
        if (dropZone.tagName === 'LABEL' && dropZone.control === fileInput) return;
        fileInput.value = '';
        fileInput.click();
      });

      // File Explorer selection
      fileInput.addEventListener('change', e => {
        if (e.target.files && e.target.files.length > 0) {
          handleUploadedFiles(e.target.files);
        }
      });

      // Drag & Drop handlers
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

    // Bind date switcher & Lock Day button
    const dateInp = document.getElementById('dailyDateInput')
      || document.getElementById('shiftDateInput')
      || document.getElementById('activeDateInput')
      || document.querySelector('#panel-daily input[type="date"]');
    dateInp?.addEventListener('change', () => {
      renderDailyPreview(dateInp.value);
    });

    (document.getElementById('btnLockDay') || document.getElementById('lockDayBtn'))
      ?.addEventListener('click', lockCurrentPreviewDay);

    activePreviewDate = getSelectedDailyDate();
    renderDailyPreview(activePreviewDate);
  }

  global.PdfExtractor = {
    handleUploadedFiles,
    parsePilotLines,
    parseCsvText,
    renderDailyPreview,
    lockCurrentPreviewDay
  };
  global.PosExtractor = global.PdfExtractor;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractor);
  } else {
    initPdfExtractor();
  }
})(window);
