/* ============================================================================
 * pdf-extractor.js
 * Pilot POS Dropzone (PDF & CSV), PDF.js Coordinate Line Reconstruction,
 * Auto-Syncing Staff & Rates Vault, NSO/NSI Validation, Break Shortfall &
 * Night-Shift Taxi Engine, Interactive Multi-Day Pills & Daily Ledger Locking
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
    'login date', 'logout date', 'printed on', 'print date',
    'date printed', 'run date', ' page ', 'department :', 'job title'
  ];

  const NON_SHIFT_DATE_KEYWORDS = [
    'printed on', 'print date', 'date printed', 'run date',
    'generated', 'exported', 'end date', 'until', 'thru', 'through',
    'printed:'
  ];

  const NOISE_NAME_WORDS = new Set([
    'total', 'summary', 'shift', 'break', 'overtime', 'sunday',
    'holiday', 'timesheet', 'listing', 'report', 'department',
    'employee', 'name', 'time', 'in', 'out', 'hours', 'worked',
    'normal', 'ordinary', 'nso', 'nsi', 'mon', 'tue', 'wed',
    'thu', 'fri', 'sat', 'sun', 'monday', 'tuesday', 'wednesday',
    'thursday', 'friday', 'saturday', 'am', 'pm', 'user', 'defined',
    'login', 'logout', 'date', 'empl', 'number', 'pilot'
  ]);

  const MONTH_MAP = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  // Uncommitted extracted days keyed by 'YYYY-MM-DD'
  let previewBuckets = {};
  let activePreviewDate = '';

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

  function formatTimeTokenHHMM(token) {
    const mins = parseTimeTokenToMins(token);
    if (mins !== null) return minsToHHMM(mins);
    return String(token || '').trim().replace(/\b(\d{1,2}:\d{2}):\d{2}\b/g, '$1');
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

  function formatShortPillDate(isoStr) {
    if (!isoStr || isoStr.length < 10) return isoStr;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = parseInt(isoStr.slice(5, 7), 10) - 1;
    const dd = isoStr.slice(8, 10);
    return `${dd} ${months[mIdx] || isoStr.slice(5, 7)}`;
  }

  function isNonShiftMetadataDateLine(lowerLine) {
    if (NON_SHIFT_DATE_KEYWORDS.some(kw => lowerLine.includes(kw))) return true;
    if (/^\s*to\s*[:\-]?\s*(20\d{2}|\d{1,2})[-/]/.test(lowerLine)) return true;
    return false;
  }

  function getSelectedDailyDate() {
    const inp = document.getElementById('importShiftDate');
    return (inp && inp.value) || activePreviewDate || PayrollStore.getState().activeImportDate || PayrollStore.todayISO();
  }

  function setSelectedDailyDate(dateStr) {
    if (!dateStr) return;
    activePreviewDate = dateStr;
    const inp = document.getElementById('importShiftDate');
    if (inp && inp.value !== dateStr) inp.value = dateStr;
    PayrollStore.getState().activeImportDate = dateStr;
    PayrollStore.saveState(true);
  }

  /* --------------------------------------------------------------------------
   * 1. PDF.js Coordinate-Based Line Reconstruction (Tight Row & Kerning Repair)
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

        // 2.2pt tolerance keeps adjacent table rows separate while aligning multi-column cells
        let targetRow = rows.find(r => Math.abs(r.y - y) <= 2.2);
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
            // Repair mid-word kerning splits (e.g., "Andisw a" -> "Andiswa", "Ngw enya" -> "Ngwenya")
            const isLetterSplit = gap < 3.6 && /[A-Za-zÀ-ÿ]$/.test(prev.str) && /^[a-zà-ÿ]/.test(curr.str);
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
   * 2. Employee Identification & Auto-Registration into Staff Vault
   * -------------------------------------------------------------------------- */
  function extractEmployeeIdentifier(line) {
    let cleaned = String(line || '')
      .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}[-/](\d{1,2})[-/]20\d{2}\b/g, ' ')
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
      const existing = matchRosterEmployee(
        { pilotNumber: entry.pilotNumber, rawName: entry.employeeName },
        store.employees
      );
      if (existing) {
        entry.empId = existing.id;
        entry.employeeId = existing.id;
        entry.employeeName = existing.fullName;
        entry.dept = existing.dept || entry.dept;
        entry.taxiEligible = Boolean(existing.taxiEligible);
        entry.taxi = !entry.nsoFlag && entry.finalMins > 0 && entry.taxiEligible && entry.taxi;
        entry.taxiTrip = entry.taxi ? 1 : 0;
        entry.taxiAmount = entry.taxi ? 10 : 0;
        return;
      }

      const newEmp = PayrollStore.normalizeEmployee({
        id: PayrollStore.generateId('emp'),
        pilotNumber: entry.pilotNumber,
        fullName: entry.employeeName,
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
      });

      store.employees.push(newEmp);
      entry.empId = newEmp.id;
      entry.employeeId = newEmp.id;
      addedCount++;
    });

    if (addedCount > 0) {
      PayrollStore.saveState();
    }
    return addedCount;
  }

  /* --------------------------------------------------------------------------
   * 3. Shift Calculation & Re-Evaluation Engine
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
    const punchLabels = [];

    for (let idx = 0; idx < punchEvents.length; idx++) {
      const ev = punchEvents[idx];
      const cleanIn = formatTimeTokenHHMM(ev.inStr || '-');
      const cleanOut = formatTimeTokenHHMM(ev.outStr || 'NSO');
      punchLabels.push(`${cleanIn}–${cleanOut}`);

      if (ev.hasNsi) {
        nsoFlag = true;
        nsoReason = `NSI (Missing Clock-In on shift ${idx + 1})`;
        continue;
      }
      if (ev.hasNso || ev.inMins === null || ev.outMins === null) {
        nsoFlag = true;
        nsoReason = `NSO (Missing Clock-Out on shift ${idx + 1})`;
        continue;
      }

      let inM = ev.inMins;
      let outM = ev.outMins;

      if (outM < inM) {
        if (outM <= 60) {
          outM += 1440;
        } else {
          nsoFlag = true;
          nsoReason = 'NSO (Next-day logout > 01:00 AM)';
          continue;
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

    const punchesText = punchLabels.join(' | ');

    if (nsoFlag) {
      const partialMins = validPairs.reduce((s, p) => s + p.dur, 0);
      if (partialMins > 0) {
        nsoReason += ` [${minsToHHMM(partialMins)} completed]`;
      }
      return PayrollStore.normalizeShiftEntry({
        id: PayrollStore.generateId('shf'),
        date: dateStr,
        empId: emp ? emp.id : '',
        employeeId: emp ? emp.id : '',
        pilotNumber,
        employeeName,
        dept,
        timeIn: formatTimeTokenHHMM(punchEvents[0]?.inStr || '-'),
        timeOut: formatTimeTokenHHMM(punchEvents[punchEvents.length - 1]?.outStr || 'NSO'),
        punchesText,
        rawEvents: punchEvents,
        rawMins: 0,
        breakMins: 0,
        breakShortfallMins: 0,
        finalMins: 0,
        hours: 0,
        decimalHours: 0,
        nsoFlag: true,
        nsoReason,
        partialMins,
        bceaAlert: false,
        taxiEligible,
        taxi: false,
        taxiTrip: 0,
        taxiAmount: 0,
        manualOverride: false,
        locked: false
      }, store.employees);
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
    const hours = Math.round((finalMins / 60) * 100) / 100;

    const firstIn = validPairs[0].inM;
    const lastOut = validPairs[validPairs.length - 1].outM;
    const bceaAlert = finalMins > 660;
    const qualifiesTaxi = taxiEligible && lastOut > 1080;

    return PayrollStore.normalizeShiftEntry({
      id: PayrollStore.generateId('shf'),
      date: dateStr,
      empId: emp ? emp.id : '',
      employeeId: emp ? emp.id : '',
      pilotNumber,
      employeeName,
      dept,
      timeIn: minsToHHMM(firstIn % 1440),
      timeOut: minsToHHMM(lastOut % 1440),
      punchesText,
      rawEvents: punchEvents,
      rawMins,
      breakMins,
      breakShortfallMins,
      finalMins,
      hours,
      decimalHours: hours,
      nsoFlag: false,
      nsoReason: '',
      partialMins: 0,
      bceaAlert,
      taxiEligible,
      taxi: qualifiesTaxi,
      taxiTrip: qualifiesTaxi ? 1 : 0,
      taxiAmount: qualifiesTaxi ? 10 : 0,
      manualOverride: false,
      locked: false
    }, store.employees);
  }

  function evaluateDailyShiftEntry(entry, emp) {
    const e = Object.assign({}, entry);
    const taxiEligible = emp ? Boolean(emp.taxiEligible) : (e.taxiEligible !== false);
    const nsoFlag = Boolean(e.nsoFlag);
    const finalMins = nsoFlag ? 0 : Math.max(0, Math.round(Number(e.finalMins != null ? e.finalMins : (Number(e.hours || e.decimalHours || 0) * 60)) || 0));
    const decHours = nsoFlag ? 0 : Math.round((finalMins / 60) * 100) / 100;
    const outMins = parseTimeTokenToMins(e.timeOut);
    const isPostMidnightOut = outMins !== null && outMins <= 60 && e.timeIn && parseTimeTokenToMins(e.timeIn) > 720;
    const after1800 = (outMins !== null && outMins > 1080) || isPostMidnightOut || Boolean(e.taxi || Number(e.taxiTrip) > 0);
    const qualifiesTaxi = !nsoFlag && finalMins > 0 && taxiEligible && after1800;

    return Object.assign(e, {
      empId: (emp && emp.id) || e.empId || e.employeeId || '',
      employeeId: (emp && emp.id) || e.employeeId || e.empId || '',
      employeeName: (emp && emp.fullName) || e.employeeName || '',
      dept: (emp && emp.dept) || e.dept || 'UNASSIGNED',
      timeIn: formatTimeTokenHHMM(e.timeIn),
      timeOut: formatTimeTokenHHMM(e.timeOut),
      punchesText: String(e.punchesText || '').replace(/\b(\d{1,2}:\d{2}):\d{2}\b/g, '$1'),
      finalMins,
      hours: decHours,
      decimalHours: decHours,
      nsoFlag,
      bceaAlert: !nsoFlag && finalMins > 660,
      taxiEligible,
      taxi: qualifiesTaxi,
      taxiTrip: qualifiesTaxi ? 1 : 0,
      taxiAmount: qualifiesTaxi ? 10 : 0
    });
  }

  /* --------------------------------------------------------------------------
   * 4. Pilot POS Line & CSV Parsers (Handles Same-Date Inverted Y-Order)
   * -------------------------------------------------------------------------- */
  function extractDatedDateTimes(line) {
    const matches = [];
    const rx = /\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi;
    let m;
    while ((m = rx.exec(line)) !== null) {
      const d = normalizeDateToken(m[1]);
      const mins = parseTimeTokenToMins(m[2]);
      if (d && mins !== null) {
        matches.push({
          date: d,
          timeStr: formatTimeTokenHHMM(m[2]),
          mins
        });
      }
    }
    return matches;
  }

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

      const datedTimes = extractDatedDateTimes(line);
      const timeMatches = line.match(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/gi) || [];
      const hasNso = /\bNSO\b/i.test(line);
      const hasNsi = /\bNSI\b/i.test(line);
      const ignoreDateOnLine = isNonShiftMetadataDateLine(lower);

      if (timeMatches.length === 0 && !hasNso && !hasNsi && HEADER_KEYWORDS.some(kw => lower.includes(kw))) {
        const hdrDate = normalizeDateToken(line);
        if (hdrDate && !ignoreDateOnLine) currentReportDate = hdrDate;
        return;
      }

      const lineDate = normalizeDateToken(line);
      if (lineDate && timeMatches.length === 0 && !hasNso && !hasNsi && !ignoreDateOnLine) {
        currentReportDate = lineDate;
      }

      const maybeEmp = extractEmployeeIdentifier(line);
      if (maybeEmp && timeMatches.length === 0 && !hasNso && !hasNsi) {
        currentEmpMeta = maybeEmp;
        return;
      }

      if (datedTimes.length >= 2 && !hasNso && !hasNsi) {
        const rowEmp = maybeEmp || currentEmpMeta;
        if (!rowEmp) return;
        if (maybeEmp) currentEmpMeta = maybeEmp;

        // Pair dated timestamps in groups of 2 (handles PDF rows where Logout Y is 1-2pt above Login Y)
        for (let i = 0; i + 1 < datedTimes.length; i += 2) {
          let t1 = datedTimes[i];
          let t2 = datedTimes[i + 1];

          // When both timestamps are on the SAME calendar date, the earlier time is always Login
          if (t1.date === t2.date && t2.mins < t1.mins) {
            const swap = t1;
            t1 = t2;
            t2 = swap;
          }

          addEvent(t1.date, rowEmp, {
            hasNsi: false,
            hasNso: false,
            inStr: t1.timeStr,
            outStr: t2.timeStr,
            inMins: t1.mins,
            outMins: t2.mins
          });
        }
        return;
      }

      if (timeMatches.length > 0 || hasNso || hasNsi) {
        const shiftDate = (datedTimes[0] && datedTimes[0].date) || ((!ignoreDateOnLine && lineDate) ? lineDate : currentReportDate);
        const rowEmp = maybeEmp || currentEmpMeta;
        if (!rowEmp) return;
        if (maybeEmp) currentEmpMeta = maybeEmp;

        // Attach wrapped post-midnight clock-out (<= 01:00 AM) to prior night's open NSO shift
        if (timeMatches.length === 1 && !hasNso && !hasNsi) {
          const singleOutMins = parseTimeTokenToMins(timeMatches[0]);
          if (singleOutMins !== null && singleOutMins <= 60) {
            const prevDateStr = PayrollStore.addDaysISO(shiftDate, -1);
            const empKey = (rowEmp.pilotNumber || rowEmp.rawName || 'UNKNOWN').toLowerCase();
            const prevGroup = grouped.get(`${prevDateStr}__${empKey}`);
            if (prevGroup && prevGroup.events.length > 0) {
              const lastEv = prevGroup.events[prevGroup.events.length - 1];
              if (lastEv.hasNso && lastEv.inMins !== null && lastEv.inMins > 720) {
                lastEv.hasNso = false;
                lastEv.outStr = formatTimeTokenHHMM(timeMatches[0]);
                lastEv.outMins = singleOutMins;
                return;
              }
            }
          }
        }

        if (hasNsi) {
          addEvent(shiftDate, rowEmp, {
            hasNsi: true,
            hasNso: false,
            inStr: 'NSI',
            outStr: timeMatches[0] ? formatTimeTokenHHMM(timeMatches[0]) : '-',
            inMins: null,
            outMins: timeMatches[0] ? parseTimeTokenToMins(timeMatches[0]) : null
          });
          return;
        }

        if (hasNso || timeMatches.length === 1) {
          addEvent(shiftDate, rowEmp, {
            hasNsi: false,
            hasNso: true,
            inStr: timeMatches[0] ? formatTimeTokenHHMM(timeMatches[0]) : '-',
            outStr: 'NSO',
            inMins: timeMatches[0] ? parseTimeTokenToMins(timeMatches[0]) : null,
            outMins: null
          });
          return;
        }

        addEvent(shiftDate, rowEmp, {
          hasNsi: false,
          hasNso: false,
          inStr: formatTimeTokenHHMM(timeMatches[0]),
          outStr: formatTimeTokenHHMM(timeMatches[1]),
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

  function mergeEntriesForDate(existingList, incomingList, dateStr) {
    const mergedMap = new Map();

    function keyFor(item) {
      return String(item.empId || item.employeeId || item.pilotNumber || item.employeeName || '').trim().toLowerCase();
    }

    (existingList || []).forEach(item => {
      mergedMap.set(keyFor(item), item);
    });

    (incomingList || []).forEach(item => {
      const k = keyFor(item);
      if (!mergedMap.has(k)) {
        mergedMap.set(k, item);
        return;
      }

      const prev = mergedMap.get(k);
      const prevEvents = Array.isArray(prev.rawEvents) ? prev.rawEvents : [];
      const nextEvents = Array.isArray(item.rawEvents) ? item.rawEvents : [];

      if (prevEvents.length > 0 && nextEvents.length > 0) {
        const seenSignatures = new Set(prevEvents.map(ev => `${ev.inStr}|${ev.outStr}|${ev.hasNso}|${ev.hasNsi}`));
        const combinedEvents = prevEvents.slice();
        nextEvents.forEach(ev => {
          const sig = `${ev.inStr}|${ev.outStr}|${ev.hasNso}|${ev.hasNsi}`;
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            combinedEvents.push(ev);
          }
        });
        const reEvaluated = evaluateEmployeeDayShifts(
          { pilotNumber: item.pilotNumber || prev.pilotNumber, rawName: item.employeeName || prev.employeeName },
          combinedEvents,
          dateStr
        );
        mergedMap.set(k, reEvaluated);
      } else {
        // Replace duplicate row cleanly when re-uploading the same day
        mergedMap.set(k, item);
      }
    });

    return Array.from(mergedMap.values());
  }

  /* --------------------------------------------------------------------------
   * 5. Preview Table, KPIs & Interactive Extracted Day Pills
   * -------------------------------------------------------------------------- */
  function updateQueueControls() {
    const extractedDates = Object.keys(previewBuckets)
      .filter(d => Array.isArray(previewBuckets[d]) && previewBuckets[d].length > 0)
      .sort();

    const badge = document.getElementById('queuedDaysBadge');
    const commitAllBtn = document.getElementById('btnCommitAllDays');

    if (badge) {
      if (extractedDates.length > 0) {
        badge.classList.remove('hidden', 'rounded-full');
        badge.classList.add('inline-flex', 'flex-wrap', 'items-center', 'gap-1.5', 'rounded-md');

        const pillsHtml = extractedDates.map(d => {
          const isViewing = d === activePreviewDate;
          const cnt = previewBuckets[d].length;
          const pillCls = isViewing
            ? 'bg-[#4B6B88] text-white border-[#3D5973]'
            : 'bg-white text-slate-800 border-[#D6C3A1] hover:bg-[#F5E9D3]';

          return `
            <span class="inline-flex items-center rounded border text-[11px] font-semibold overflow-hidden ${pillCls}">
              <button type="button" data-select-preview-date="${d}" class="px-2 py-0.5 cursor-pointer" title="Click to preview ${d}">
                ${formatShortPillDate(d)} (${cnt})
              </button>
              <button type="button" data-drop-preview-date="${d}" class="px-1.5 py-0.5 border-l ${isViewing ? 'border-[#6484A1] hover:bg-[#3D5973]' : 'border-[#E6D7BC] hover:bg-[#FBEAEA] hover:text-[#7F2D2D]'}" title="Remove ${d} from extracted batch">&times;</button>
            </span>
          `;
        }).join('');

        badge.innerHTML = `<span class="text-[11px] font-bold text-[#73511B]">${extractedDates.length} day${extractedDates.length === 1 ? '' : 's'} extracted:</span> ${pillsHtml}`;

        badge.querySelectorAll('[data-select-preview-date]').forEach(btn => {
          btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-select-preview-date');
            setSelectedDailyDate(target);
            renderDailyPreview(target);
          });
        });

        badge.querySelectorAll('[data-drop-preview-date]').forEach(btn => {
          btn.addEventListener('click', e => {
            e.stopPropagation();
            const target = btn.getAttribute('data-drop-preview-date');
            delete previewBuckets[target];
            const remaining = Object.keys(previewBuckets)
              .filter(k => Array.isArray(previewBuckets[k]) && previewBuckets[k].length > 0)
              .sort();
            const nextDate = remaining[0] || getSelectedDailyDate();
            setSelectedDailyDate(nextDate);
            renderDailyPreview(nextDate);
            PayrollStore.showToast(`Removed ${target} from extracted preview.`, 'info');
          });
        });
      } else {
        badge.classList.add('hidden');
        badge.innerHTML = '';
      }
    }

    if (commitAllBtn) {
      commitAllBtn.disabled = extractedDates.length === 0;
      commitAllBtn.textContent = extractedDates.length > 0
        ? `Lock All Extracted Days (${extractedDates.length})`
        : 'Lock All Extracted Days';
    }
  }

  function updateDailyKpis(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const nsoCount = list.filter(r => r.nsoFlag).length;
    const breakDedCount = list.filter(r => !r.nsoFlag && (Number(r.breakShortfallMins) || 0) > 0).length;
    const lateCount = list.filter(r => !r.nsoFlag && (r.taxi || Number(r.taxiTrip) > 0)).length;
    const payableDec = list.reduce((sum, r) => sum + (r.nsoFlag ? 0 : (Number(r.hours) || 0)), 0);

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setVal('statExtractedCount', String(list.length));
    setVal('statNsoCount', String(nsoCount));
    setVal('statBreakDedCount', String(breakDedCount));
    setVal('statLateCount', String(lateCount));
    setVal('statPayableDec', payableDec.toFixed(2));
  }

  function getActiveDayRows(targetDate) {
    const store = PayrollStore.getActiveStore();
    if (Array.isArray(previewBuckets[targetDate])) {
      return { rows: previewBuckets[targetDate], isFromLedger: false };
    }
    const ledgerObj = store.dailyLogs && store.dailyLogs[targetDate];
    if (ledgerObj && Array.isArray(ledgerObj.entries)) {
      return { rows: ledgerObj.entries, isFromLedger: Boolean(ledgerObj.locked) };
    }
    return { rows: [], isFromLedger: false };
  }

  function renderDailyPreview(dateStr) {
    const targetDate = dateStr || activePreviewDate || getSelectedDailyDate();
    activePreviewDate = targetDate;

    updateQueueControls();

    const tbody = document.getElementById('pdfPreviewTableBody');
    if (!tbody) return;

    const store = PayrollStore.getActiveStore();
    const { rows, isFromLedger } = getActiveDayRows(targetDate);
    updateDailyKpis(rows);

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="12" class="p-6 text-center text-slate-400">No shifts loaded for ${PayrollStore.escapeHtml(targetDate)}. Click or drop Pilot POS PDF/CSV files above.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((r, idx) => {
      const empId = r.empId || r.employeeId;
      const matchedEmp = empId ? (store.employees || []).find(e => e.id === empId) : null;
      const incompleteProfile = matchedEmp && (!matchedEmp.idNumber || !(Number(matchedEmp.rate) > 0) || matchedEmp.dept === 'UNASSIGNED');

      const profileHtml = matchedEmp
        ? `<div class="font-semibold text-slate-900">${PayrollStore.escapeHtml(matchedEmp.fullName)}</div><div class="text-[10px] text-slate-500">${PayrollStore.escapeHtml(matchedEmp.dept)}${incompleteProfile ? ' • <span class="text-[#73511B] font-semibold">Set ID/Rate in Tab 3</span>' : ''}</div>`
        : '<span class="text-[#7F2D2D] font-semibold">Unmatched</span>';

      const punchesDisplay = String(
        r.punchesText || `${formatTimeTokenHHMM(r.timeIn || '-')}–${formatTimeTokenHHMM(r.timeOut || '-')}`
      ).replace(/\b(\d{1,2}:\d{2}):\d{2}\b/g, '$1');

      let auditBadge = '<span class="px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] border border-[#BFE0CF] text-[10px] font-semibold">Valid</span>';
      if (r.nsoFlag) {
        auditBadge = `<span class="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] border border-[#E7BDBD] text-[10px] font-semibold">${PayrollStore.escapeHtml(r.nsoReason || 'NSO Void')}</span>`;
      } else if (r.bceaAlert) {
        auditBadge = '<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">BCEA &gt;11h</span>';
      } else if (r.breakShortfallMins > 0) {
        auditBadge = `<span class="px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] border border-[#EAD6B3] text-[10px] font-semibold">Break -${r.breakShortfallMins}m</span>`;
      }

      if (r.manualOverride) {
        auditBadge += ' <span class="px-1.5 py-0.5 rounded bg-[#ECEBF7] text-[#3A356B] text-[10px] font-semibold">Edited</span>';
      }
      if (isFromLedger || r.locked) {
        auditBadge += ' <span class="px-1.5 py-0.5 rounded bg-[#DCE7F2] text-[#1E3B56] text-[10px] font-semibold">LOCKED</span>';
      }

      return `
        <tr class="hover:bg-[#EDF3F8]">
          <td class="p-2 font-mono text-slate-600">${PayrollStore.escapeHtml(r.pilotNumber || '-')}</td>
          <td class="p-2 text-slate-700">${PayrollStore.escapeHtml(r.employeeName)}</td>
          <td class="p-2">${profileHtml}</td>
          <td class="p-2 font-mono text-slate-700">${PayrollStore.escapeHtml(punchesDisplay)}</td>
          <td class="p-2 text-right font-mono text-slate-600">${minsToHHMM(r.rawMins)}</td>
          <td class="p-2 text-right font-mono text-slate-600">${minsToHHMM(r.breakMins)}</td>
          <td class="p-2 text-right font-mono text-[#73511B]">${r.breakShortfallMins ? `-${r.breakShortfallMins}m` : '0m'}</td>
          <td class="p-2 text-right font-mono font-semibold text-slate-900">${minsToHHMM(r.finalMins)}</td>
          <td class="p-2 text-right font-mono font-bold text-slate-900">${Number(r.hours || 0).toFixed(2)}</td>
          <td class="p-2 text-center font-mono font-semibold ${r.taxi ? 'text-[#234869]' : 'text-slate-400'}">${r.taxi ? 'R 10.00' : '-'}</td>
          <td class="p-2">${auditBadge}</td>
          <td class="p-2 whitespace-nowrap">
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

        const hint = item.partialMins > 0 ? ` (Completed segment: ${(item.partialMins / 60).toFixed(2)}h)` : '';
        const val = prompt(
          `Manual override for ${item.employeeName} (${targetDate})${hint}:\nEnter decimal hours (e.g. 8.5), HH:MM (e.g. 08:30), or NSO to void:`,
          item.nsoFlag ? (item.partialMins > 0 ? (item.partialMins / 60).toFixed(2) : 'NSO') : Number(item.hours || 0).toFixed(2)
        );
        if (val === null) return;
        const trimmed = val.trim().toUpperCase();

        if (trimmed === 'NSO' || trimmed === 'NSI') {
          item.nsoFlag = true;
          item.nsoReason = `${trimmed} (Manual Void)`;
          item.finalMins = 0;
          item.hours = 0;
          item.decimalHours = 0;
          item.taxi = false;
          item.taxiTrip = 0;
          item.taxiAmount = 0;
          item.bceaAlert = false;
        } else {
          let mins = null;
          if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
            const [hh, mm] = trimmed.split(':').map(Number);
            mins = hh * 60 + mm;
          } else {
            const dec = parseFloat(trimmed);
            if (!isNaN(dec) && dec >= 0) {
              mins = Math.round(dec * 60);
            }
          }
          if (mins !== null) {
            item.nsoFlag = false;
            item.nsoReason = '';
            item.rawMins = mins;
            item.breakShortfallMins = 0;
            item.finalMins = mins;
            item.hours = Math.round((mins / 60) * 100) / 100;
            item.decimalHours = item.hours;
            item.bceaAlert = mins > 660;
            const outM = parseTimeTokenToMins(item.timeOut);
            const qualifiesTaxi = item.taxiEligible !== false && mins > 0 && outM !== null && (outM > 1080 || outM <= 60);
            item.taxi = qualifiesTaxi;
            item.taxiTrip = qualifiesTaxi ? 1 : 0;
            item.taxiAmount = qualifiesTaxi ? 10 : 0;
          }
        }

        item.manualOverride = true;

        if (isFromLedger && store.dailyLogs[targetDate]) {
          store.dailyLogs[targetDate].entries = rows.map(r => PayrollStore.normalizeShiftEntry(Object.assign({}, r, { date: targetDate, locked: true }), store.employees));
          PayrollStore.saveState();
          PayrollStore.emitDayLocked(targetDate, true);
        } else {
          previewBuckets[targetDate] = rows;
        }

        renderDailyPreview(targetDate);
        PayrollStore.showToast(`Updated shift override for ${item.employeeName}.`, 'success');
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 6. Locking & Discarding Preview Days into Unified Store Ledger
   * -------------------------------------------------------------------------- */
  function commitDateToLedger(targetDate, silent) {
    const store = PayrollStore.getActiveStore();
    const { rows } = getActiveDayRows(targetDate);

    if (!rows || rows.length === 0) {
      if (!silent) PayrollStore.showToast(`No shift rows to lock for ${targetDate}.`, 'warning');
      return 0;
    }

    if (!store.dailyLogs) store.dailyLogs = {};

    const lockedEntries = rows.map(r => PayrollStore.normalizeShiftEntry(
      Object.assign({}, r, { date: targetDate, locked: true }),
      store.employees
    ));

    store.dailyLogs[targetDate] = {
      dateStr: targetDate,
      locked: true,
      lockedAt: new Date().toISOString(),
      entries: lockedEntries
    };

    delete previewBuckets[targetDate];

    if (!silent) {
      const remaining = Object.keys(previewBuckets)
        .filter(d => Array.isArray(previewBuckets[d]) && previewBuckets[d].length > 0)
        .sort();
      const nextDate = remaining[0] || targetDate;

      PayrollStore.saveState();
      PayrollStore.emitDayLocked(targetDate, true);
      setSelectedDailyDate(nextDate);
      renderDailyPreview(nextDate);
      PayrollStore.showToast(`Locked ${lockedEntries.length} shift(s) for ${targetDate} into the payroll ledger.`, 'success');
    }

    return lockedEntries.length;
  }

  function commitAllQueuedDays() {
    const queuedDates = Object.keys(previewBuckets).filter(d => Array.isArray(previewBuckets[d]) && previewBuckets[d].length > 0).sort();
    if (queuedDates.length === 0) {
      PayrollStore.showToast('No extracted days to lock.', 'warning');
      return;
    }

    let totalShifts = 0;
    queuedDates.forEach(d => {
      totalShifts += commitDateToLedger(d, true);
    });

    PayrollStore.getState().activeWeekStart = PayrollStore.getMondayOfWeek(queuedDates[0]);
    PayrollStore.getState().activePayrollMonth = queuedDates[0].slice(0, 7);

    PayrollStore.saveState();
    queuedDates.forEach(d => PayrollStore.emitDayLocked(d, true));
    renderDailyPreview(activePreviewDate || queuedDates[0]);
    PayrollStore.showToast(`Locked ${totalShifts} shift(s) across ${queuedDates.length} day(s) into the payroll ledger.`, 'success');
  }

  function discardCurrentDayPreview() {
    const targetDate = activePreviewDate || getSelectedDailyDate();
    const store = PayrollStore.getActiveStore();

    if (previewBuckets[targetDate]) {
      delete previewBuckets[targetDate];
      const remaining = Object.keys(previewBuckets)
        .filter(k => Array.isArray(previewBuckets[k]) && previewBuckets[k].length > 0)
        .sort();
      const nextDate = remaining[0] || targetDate;
      setSelectedDailyDate(nextDate);
      renderDailyPreview(nextDate);
      PayrollStore.showToast(`Cleared uncommitted preview for ${targetDate}.`, 'info');
      return;
    }

    if (store.dailyLogs && store.dailyLogs[targetDate]) {
      if (!confirm(`${targetDate} is already locked in the payroll ledger. Remove locked shifts for ${targetDate}?`)) {
        return;
      }
      delete store.dailyLogs[targetDate];
      PayrollStore.saveState();
      PayrollStore.emitDayLocked(targetDate, false);
      renderDailyPreview(targetDate);
      PayrollStore.showToast(`Removed locked shifts for ${targetDate}.`, 'info');
    }
  }

  /* --------------------------------------------------------------------------
   * 7. Batch Multi-File Ingestion & Event Wiring
   * -------------------------------------------------------------------------- */
  async function handleUploadedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const baseFallbackDate = getSelectedDailyDate();
    let totalRows = 0;
    let newlyAddedStaff = 0;
    const datesUpdated = new Set();

    for (const file of files) {
      const name = (file.name || '').toLowerCase();
      const fileFallbackDate = normalizeDateToken(file.name) || baseFallbackDate;
      try {
        let extractedMap = {};
        if (name.endsWith('.csv') || file.type === 'text/csv') {
          const text = await file.text();
          extractedMap = parseCsvText(text, fileFallbackDate);
        } else if (name.endsWith('.pdf') || file.type === 'application/pdf') {
          const lines = await extractLinesFromPdfFile(file);
          extractedMap = parsePilotLines(lines, fileFallbackDate);
        } else {
          PayrollStore.showToast(`Skipped unsupported file: ${file.name}`, 'warning');
          continue;
        }

        Object.keys(extractedMap).forEach(d => {
          const list = extractedMap[d] || [];
          newlyAddedStaff += autoRegisterMissingPosEmployees(list);
          previewBuckets[d] = mergeEntriesForDate(previewBuckets[d], list, d);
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
      const extraNote = newlyAddedStaff > 0
        ? ` (${newlyAddedStaff} new staff added to Tab 3 Vault — set ID & Rate)`
        : '';
      PayrollStore.showToast(
        `Extracted ${totalRows} shift(s) across ${sortedDates.length} day(s)${extraNote}.`,
        'success'
      );
    } else {
      PayrollStore.showToast('No valid Pilot POS clock-in/out rows detected in the uploaded file(s).', 'warning');
    }
  }

  function initPdfExtractor() {
    const dropZone = document.getElementById('pdfDropZone');
    const fileInput = document.getElementById('pdfFileInput');

    if (dropZone && fileInput && !dropZone.dataset.posBound) {
      dropZone.dataset.posBound = 'true';

      dropZone.addEventListener('click', e => {
        if (e.target === fileInput) return;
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

    const dateInp = document.getElementById('importShiftDate');
    dateInp?.addEventListener('change', () => {
      if (dateInp.value) {
        setSelectedDailyDate(dateInp.value);
        renderDailyPreview(dateInp.value);
      }
    });

    document.getElementById('btnCommitDay')?.addEventListener('click', () => {
      commitDateToLedger(activePreviewDate || getSelectedDailyDate(), false);
    });
    document.getElementById('btnCommitAllDays')?.addEventListener('click', commitAllQueuedDays);
    document.getElementById('btnDiscardPreview')?.addEventListener('click', discardCurrentDayPreview);

    window.addEventListener('importDateSelected', evt => {
      const targetDate = evt && evt.detail && evt.detail.dateStr;
      if (targetDate) {
        setSelectedDailyDate(targetDate);
        renderDailyPreview(targetDate);
      }
    });

    window.addEventListener('stateChanged', () => {
      renderDailyPreview(activePreviewDate || getSelectedDailyDate());
    });

    activePreviewDate = getSelectedDailyDate();
    renderDailyPreview(activePreviewDate);
  }

  const ExtractorApi = {
    handleUploadedFiles,
    parsePilotLines,
    parseCsvText,
    evaluateDailyShiftEntry,
    renderDailyPreview,
    lockCurrentPreviewDay: () => commitDateToLedger(activePreviewDate || getSelectedDailyDate(), false),
    commitAllQueuedDays
  };

  global.PilotExtractor = ExtractorApi;
  global.PdfExtractor = ExtractorApi;
  global.PosExtractor = ExtractorApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractor);
  } else {
    initPdfExtractor();
  }
})(window);
