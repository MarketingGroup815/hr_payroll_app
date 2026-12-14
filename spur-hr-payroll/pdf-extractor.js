/* ============================================================================
 * pdf-extractor.js
 * Pilot POS Dropzone (PDF & CSV), PDF.js Coordinate Line Reconstruction &
 * Kerning Repair, Chronological Punch Pairing, Mid-Shift NSO Suppression,
 * 3-Timestamp Duration Filtering, Auto-Syncing Staff Vault & Ledger Locking
 * ============================================================================ */

(function (global) {
  'use strict';

  const SUMMARY_KEYWORDS = [
    'sub total', 'subtotal', 'grand total', 'report total',
    'employee total', 'department total', 'total hours',
    'total worked', 'total time', 'total shifts'
  ];

  const HEADER_KEYWORDS = [
    'timesheet listing', 'employee name', 'time in', 'time out',
    'login date', 'logout date', 'printed on', 'print date',
    'date printed', 'run date', ' page ', 'department :', 'job title'
  ];

  const NON_SHIFT_DATE_KEYWORDS = [
    'printed on', 'print date', 'date printed', 'run date',
    'generated', 'exported', 'end date', 'until', 'thru', 'through',
    'printed:', 'report period'
  ];

  const NON_NAME_WORDS = new Set([
    'total', 'subtotal', 'summary', 'shift', 'shifts', 'break', 'breaks',
    'overtime', 'sunday', 'holiday', 'timesheet', 'listing', 'report',
    'department', 'dept', 'employee', 'empl', 'number', 'pilot', 'name',
    'time', 'in', 'out', 'hours', 'worked', 'normal', 'ordinary', 'night',
    'taxi', 'nso', 'nsi', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
    'am', 'pm', 'user', 'defined', 'login', 'logout', 'date', 'job',
    'title', 'page', 'from', 'to', 'printed', 'branch', 'store'
  ]);

  const MONTH_MAP = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  // Uncommitted extracted days keyed by 'YYYY-MM-DD' -> Array<ShiftEntry>
  const previewBuckets = new Map();
  let activePreviewDate = '';

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function pad2(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
  }

  function minsToHHMM(totalMins) {
    const mins = Math.max(0, Math.round(Number(totalMins) || 0));
    return `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
  }

  function clockMinsToHHMM(clockMins) {
    const mins = ((Math.round(Number(clockMins) || 0) % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
  }

  function getRequiredBreakMins(totalDayMins) {
    if (totalDayMins > 600) return 60;
    if (totalDayMins >= 480) return 30;
    return 0;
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
    if (hh > 29) return null;
    return hh * 60 + mm;
  }

  function formatTimeTokenHHMM(token) {
    const mins = parseTimeTokenToMins(token);
    if (mins !== null) return clockMinsToHHMM(mins);
    return String(token || '').trim().replace(/\b(\d{1,2}:\d{2}):\d{2}\b/g, '$1');
  }

  function normalizeDateToken(str) {
    const s = String(str || '').trim();
    let m = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;

    m = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
    if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;

    m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b/);
    if (m) {
      const monKey = m[2].slice(0, 3).toLowerCase();
      if (MONTH_MAP[monKey]) return `${m[3]}-${MONTH_MAP[monKey]}-${pad2(m[1])}`;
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

  function setSelectedDailyDate(dateStr, syncWeekAndMonth) {
    if (!dateStr) return;
    activePreviewDate = dateStr;
    const inp = document.getElementById('importShiftDate');
    if (inp && inp.value !== dateStr) inp.value = dateStr;
    const state = PayrollStore.getState();
    state.activeImportDate = dateStr;
    if (syncWeekAndMonth) {
      state.activeWeekStart = PayrollStore.getMondayOfWeek(dateStr);
      state.activePayrollMonth = state.activeWeekStart.slice(0, 7);
    }
    PayrollStore.saveState(true);
  }

  /* --------------------------------------------------------------------------
   * 1. PDF.js Coordinate Reconstruction & Kerning Repair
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
        const x = item.transform ? Number(item.transform[4]) || 0 : 0;
        const y = item.transform ? Number(item.transform[5]) || 0 : 0;
        const w = Number(item.width) || 0;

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
            const isLetterSplit =
              (gap < 5.2 && /[A-Za-zÀ-ÿ]$/.test(prev.str) && /^[a-zà-ÿ]/.test(curr.str)) ||
              (gap < 2.4 && /[A-Za-zÀ-ÿ]$/.test(prev.str) && /^[A-Za-zÀ-ÿ]/.test(curr.str));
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
  function normalizeEmployeeKeyName(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-zà-ÿ\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function collapseNameSpaces(name) {
    return normalizeEmployeeKeyName(name).replace(/\s+/g, '');
  }

  function extractEmployeeFromLine(line) {
    let cleaned = String(line || '')
      .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}\s+[A-Za-z]{3,9}\s+20\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/gi, ' ')
      .replace(/\b(?:NSO|NSI)\b/gi, ' ')
      .replace(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/gi, ' ')
      .replace(/\b\d+\.\d+\b/g, ' ')
      .replace(/[|•()[\],;:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) return null;

    const numMatch = cleaned.match(/^(\d{1,5})\s*(?:[-–]\s*)?([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){1,4})$/);
    if (numMatch) {
      const pilotNumber = numMatch[1].trim();
      const rawName = numMatch[2].replace(/\s+/g, ' ').trim();
      const words = rawName.split(/\s+/);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => NON_NAME_WORDS.has(w.replace(/\./g, '').toLowerCase()))) {
        return { pilotNumber, fullName: rawName };
      }
    }

    const nameMatch = cleaned.match(/^([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){1,4})$/);
    if (nameMatch) {
      const rawName = nameMatch[1].replace(/\s+/g, ' ').trim();
      const words = rawName.split(/\s+/);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => NON_NAME_WORDS.has(w.replace(/\./g, '').toLowerCase()))) {
        return { pilotNumber: '', fullName: rawName };
      }
    }

    return null;
  }

  function matchVaultEmployee(pilotNumber, rawName, store) {
    const emps = (store && store.employees) || [];
    const cleanPilot = String(pilotNumber || '').trim();
    const normName = normalizeEmployeeKeyName(rawName);
    const collapsed = collapseNameSpaces(rawName);

    if (cleanPilot) {
      const byPilot = emps.find(e => String(e.pilotNumber || '').trim() === cleanPilot);
      if (byPilot) return byPilot;
    }

    if (normName) {
      const byExact = emps.find(e => normalizeEmployeeKeyName(e.fullName) === normName);
      if (byExact) return byExact;
    }

    if (collapsed && collapsed.length >= 4) {
      const byCollapsed = emps.find(e => collapseNameSpaces(e.fullName) === collapsed);
      if (byCollapsed) return byCollapsed;
    }

    if (normName) {
      const inTokens = normName.split(/\s+/).filter(t => t.length > 1);
      let best = null;
      let bestScore = 0;
      emps.forEach(emp => {
        const empTokens = normalizeEmployeeKeyName(emp.fullName).split(/\s+/).filter(t => t.length > 1);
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

  function autoRegisterPosEmployee(pilotNumber, rawName, store, shiftDate) {
    const existing = matchVaultEmployee(pilotNumber, rawName, store);
    if (existing) {
      if (pilotNumber && !existing.pilotNumber) {
        existing.pilotNumber = String(pilotNumber).trim();
      }
      return { emp: existing, isNew: false };
    }

    if (!Array.isArray(store.employees)) store.employees = [];
    const created = PayrollStore.normalizeEmployee({
      id: PayrollStore.generateId('emp'),
      pilotNumber: String(pilotNumber || '').trim(),
      fullName: String(rawName || '').trim(),
      idNumber: '',
      jobTitle: '',
      dept: 'UNASSIGNED',
      payType: 'WEEKLY_HOURLY',
      rate: 0,
      monthlyMealAllowance: 0,
      dailyMealAllowance: 0,
      startDate: shiftDate || PayrollStore.todayISO(),
      status: 'ACTIVE',
      taxiEligible: true,
      uifExempt: false
    });
    store.employees.push(created);
    return { emp: created, isNew: true };
  }

  /* --------------------------------------------------------------------------
   * 3. Pilot POS Line & CSV Parser (3-Timestamp Duration Safe & Same-Date Y-Swap)
   * -------------------------------------------------------------------------- */
  function extractDatedDateTimes(line) {
    const matches = [];
    const rx = /\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi;
    let m;
    while ((m = rx.exec(line)) !== null) {
      const dIso = normalizeDateToken(m[1]);
      const mins = parseTimeTokenToMins(m[2]);
      if (dIso && mins !== null) {
        matches.push({
          date: dIso,
          mins,
          hhmm: clockMinsToHHMM(mins)
        });
      }
    }
    return matches;
  }

  function parsePilotLines(lines, fallbackDateIso) {
    const rawEmployeeRecords = new Map();
    let currentEmpKey = null;
    let activeReportDate = fallbackDateIso || getSelectedDailyDate();

    function getOrCreateRecord(pilotNumber, fullName) {
      const key = pilotNumber
        ? `P:${pilotNumber}`
        : `N:${collapseNameSpaces(fullName)}`;
      if (!rawEmployeeRecords.has(key)) {
        rawEmployeeRecords.set(key, {
          pilotNumber: pilotNumber || '',
          fullName: fullName || '',
          events: []
        });
      } else {
        const rec = rawEmployeeRecords.get(key);
        if (pilotNumber && !rec.pilotNumber) rec.pilotNumber = pilotNumber;
        if (fullName && fullName.length > rec.fullName.length) rec.fullName = fullName;
      }
      return key;
    }

    lines.forEach(rawLine => {
      const line = String(rawLine || '').trim();
      if (!line) return;
      const lower = ` ${line.toLowerCase()} `;

      if (SUMMARY_KEYWORDS.some(kw => lower.includes(kw))) return;
      if (isNonShiftMetadataDateLine(lower)) return;

      const datedTimes = extractDatedDateTimes(line);
      const datedStripRx = /\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi;
      const lineWithoutDated = line.replace(datedStripRx, ' ');

      const standaloneTimes = [];
      const timeRx = /\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi;
      let tm;
      while ((tm = timeRx.exec(lineWithoutDated)) !== null) {
        const mins = parseTimeTokenToMins(tm[1]);
        if (mins !== null) {
          standaloneTimes.push({ mins, hhmm: clockMinsToHHMM(mins) });
        }
      }

      const hasNsoToken = /\bNSO\b/i.test(line);
      const hasNsiToken = /\bNSI\b/i.test(line);
      const totalTimestamps = datedTimes.length + standaloneTimes.length;

      if (totalTimestamps === 0 && !hasNsoToken && !hasNsiToken) {
        const hdrDate = normalizeDateToken(line);
        if (hdrDate) activeReportDate = hdrDate;
        if (HEADER_KEYWORDS.some(kw => lower.includes(kw))) return;
      }

      const empFound = extractEmployeeFromLine(line);
      if (empFound) {
        currentEmpKey = getOrCreateRecord(empFound.pilotNumber, empFound.fullName);
      }

      if (totalTimestamps === 0 && !hasNsoToken && !hasNsiToken) return;
      if (!currentEmpKey) return;

      const rec = rawEmployeeRecords.get(currentEmpKey);

      // Case A: Explicit NSI (Missing Clock-In)
      if (hasNsiToken) {
        const refDate = (datedTimes[0] && datedTimes[0].date) || normalizeDateToken(line) || activeReportDate;
        const outObj = datedTimes[0] || standaloneTimes[0] || null;
        rec.events.push({
          date: refDate,
          type: 'NSI',
          inMins: outObj ? outObj.mins : 0,
          outMins: outObj ? outObj.mins : null,
          inStr: 'NSI',
          outStr: outObj ? outObj.hhmm : 'NSO'
        });
        return;
      }

      // Case B: Dated timestamps (YYYY/MM/DD HH:MM:SS) — loop pairs (i += 2)
      if (datedTimes.length >= 2 && !hasNsoToken) {
        for (let i = 0; i + 1 < datedTimes.length; i += 2) {
          let t1 = datedTimes[i];
          let t2 = datedTimes[i + 1];

          // Same-date Y-order inversion fix (Logout printed 1–2pt higher than Login)
          if (t1.date === t2.date && t2.mins < t1.mins) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }

          if (t1.date === t2.date) {
            rec.events.push({
              date: t1.date,
              type: 'SHIFT',
              inMins: t1.mins,
              outMins: t2.mins,
              inStr: t1.hhmm,
              outStr: t2.hhmm
            });
          } else {
            const nextExpectedDate = PayrollStore.addDaysISO(t1.date, 1);
            if (t2.date === nextExpectedDate && t2.mins <= 60) {
              rec.events.push({
                date: t1.date,
                type: 'SHIFT',
                inMins: t1.mins,
                outMins: t2.mins + 1440,
                inStr: t1.hhmm,
                outStr: `${t2.hhmm}+1d`
              });
            } else {
              rec.events.push({
                date: t1.date,
                type: 'NSO_NEXT_DAY',
                inMins: t1.mins,
                outMins: null,
                inStr: t1.hhmm,
                outStr: 'NSO'
              });
            }
          }
        }
        if (datedTimes.length % 2 === 1) {
          const lastT = datedTimes[datedTimes.length - 1];
          rec.events.push({
            date: lastT.date,
            type: 'NSO',
            inMins: lastT.mins,
            outMins: null,
            inStr: lastT.hhmm,
            outStr: 'NSO'
          });
        }
        return;
      }

      if (datedTimes.length === 1) {
        const t1 = datedTimes[0];
        rec.events.push({
          date: t1.date,
          type: 'NSO',
          inMins: t1.mins,
          outMins: null,
          inStr: t1.hhmm,
          outStr: 'NSO'
        });
        return;
      }

      // Case C: Standalone HH:MM / HH:MM:SS timestamps on a single-day report
      // When 3 timestamps appear on one row (Time In, Time Out, Printed Duration), drop the 3rd duration column
      const shiftDate = normalizeDateToken(line) || activeReportDate;
      const effectiveStandalone = standaloneTimes.length === 3
        ? standaloneTimes.slice(0, 2)
        : standaloneTimes;

      if (effectiveStandalone.length >= 2 && !hasNsoToken) {
        for (let i = 0; i + 1 < effectiveStandalone.length; i += 2) {
          const t1 = effectiveStandalone[i];
          const t2 = effectiveStandalone[i + 1];
          if (t2.mins >= t1.mins) {
            rec.events.push({
              date: shiftDate,
              type: 'SHIFT',
              inMins: t1.mins,
              outMins: t2.mins,
              inStr: t1.hhmm,
              outStr: t2.hhmm
            });
          } else if (t2.mins <= 60) {
            rec.events.push({
              date: shiftDate,
              type: 'SHIFT',
              inMins: t1.mins,
              outMins: t2.mins + 1440,
              inStr: t1.hhmm,
              outStr: `${t2.hhmm}+1d`
            });
          } else {
            rec.events.push({
              date: shiftDate,
              type: 'NSO_NEXT_DAY',
              inMins: t1.mins,
              outMins: null,
              inStr: t1.hhmm,
              outStr: 'NSO'
            });
          }
        }
        if (effectiveStandalone.length % 2 === 1) {
          const lastT = effectiveStandalone[effectiveStandalone.length - 1];
          rec.events.push({
            date: shiftDate,
            type: 'NSO',
            inMins: lastT.mins,
            outMins: null,
            inStr: lastT.hhmm,
            outStr: 'NSO'
          });
        }
        return;
      }

      if (effectiveStandalone.length >= 1) {
        const t1 = effectiveStandalone[0];
        rec.events.push({
          date: shiftDate,
          type: 'NSO',
          inMins: t1.mins,
          outMins: null,
          inStr: t1.hhmm,
          outStr: 'NSO'
        });
      }
    });

    // Attach wrapped post-midnight clock-outs (<= 01:00 AM) on date D+1 to open evening shift on date D
    rawEmployeeRecords.forEach(rec => {
      const byDate = new Map();
      rec.events.forEach(ev => {
        if (!byDate.has(ev.date)) byDate.set(ev.date, []);
        byDate.get(ev.date).push(ev);
      });

      const sortedDates = Array.from(byDate.keys()).sort();
      for (let i = 0; i < sortedDates.length - 1; i++) {
        const d1 = sortedDates[i];
        const d2 = PayrollStore.addDaysISO(d1, 1);
        if (!byDate.has(d2)) continue;

        const evs1 = byDate.get(d1);
        const evs2 = byDate.get(d2);
        const openNight = evs1.find(e => e.type === 'NSO' && e.inMins >= 900);
        const earlyOutIdx = evs2.findIndex(e => e.type === 'NSO' && e.inMins <= 60);

        if (openNight && earlyOutIdx >= 0) {
          const earlyOut = evs2.splice(earlyOutIdx, 1)[0];
          openNight.type = 'SHIFT';
          openNight.outMins = earlyOut.inMins + 1440;
          openNight.outStr = `${earlyOut.inStr}+1d`;
        }
      }

      rec.events = [];
      byDate.forEach(list => rec.events.push(...list));
    });

    return rawEmployeeRecords;
  }

  function parseCsvText(csvText, fallbackDateIso) {
    const rawLines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const convertedLines = [];
    rawLines.forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const cols = trimmed.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || trimmed.split(',');
      const joined = cols.map(c => c.replace(/^"|"$/g, '').trim()).filter(Boolean).join(' ');
      if (joined) convertedLines.push(joined);
    });
    return parsePilotLines(convertedLines, fallbackDateIso);
  }

  /* --------------------------------------------------------------------------
   * 4. Shift Evaluation Engine (Total Day Hours First -> Break Rule Deduction)
   * -------------------------------------------------------------------------- */
  function evaluateEmployeeDayEntry(emp, dateStr, rawEvents) {
    const store = PayrollStore.getActiveStore();
    const sorted = (rawEvents || [])
      .slice()
      .sort((a, b) => (a.inMins - b.inMins) || ((a.outMins || a.inMins) - (b.outMins || b.inMins)));

    const deduped = [];
    sorted.forEach(ev => {
      if (ev.type === 'SHIFT' && ev.outMins !== null && (ev.outMins - ev.inMins) < 5) {
        return;
      }
      const isDup = deduped.some(
        prev =>
          prev.type === ev.type &&
          Math.abs(prev.inMins - ev.inMins) <= 1 &&
          ((prev.outMins === null && ev.outMins === null) ||
            (prev.outMins !== null && ev.outMins !== null && Math.abs(prev.outMins - ev.outMins) <= 1))
      );
      if (!isDup) {
        deduped.push(Object.assign({}, ev));
      }
    });

    const closedShifts = deduped.filter(e => e.type === 'SHIFT' && e.outMins !== null && e.outMins > e.inMins);

    const meaningfulEvents = [];
    let lastOrphanNsoMins = null;

    deduped.forEach(ev => {
      if (ev.type === 'SHIFT') {
        meaningfulEvents.push(ev);
        return;
      }
      const insideClosedShift = closedShifts.some(
        cs => ev.inMins >= (cs.inMins - 5) && ev.inMins <= (cs.outMins + 5)
      );
      if (insideClosedShift) return;
      if (lastOrphanNsoMins !== null && Math.abs(ev.inMins - lastOrphanNsoMins) <= 5) return;

      lastOrphanNsoMins = ev.inMins;
      meaningfulEvents.push(ev);
    });

    let workedSegmentsMins = 0;
    let breakMins = 0;
    let firstInMins = null;
    let maxOutMins = 0;

    for (let i = 0; i < closedShifts.length; i++) {
      const seg = closedShifts[i];
      if (firstInMins === null || seg.inMins < firstInMins) firstInMins = seg.inMins;
      if (seg.outMins > maxOutMins) maxOutMins = seg.outMins;
      workedSegmentsMins += (seg.outMins - seg.inMins);
      if (i > 0) {
        const gap = seg.inMins - closedShifts[i - 1].outMins;
        if (gap > 0) breakMins += gap;
      }
    }

    // Step 1: Calculate total hours for the day (earliest clock-in to final clock-out)
    const spanMins = (firstInMins !== null && maxOutMins > firstInMins)
      ? (maxOutMins - firstInMins)
      : 0;
    const totalDayMins = Math.max(workedSegmentsMins, spanMins);

    const punchesText = meaningfulEvents.length > 0
      ? meaningfulEvents.map(e => `${e.inStr}–${e.outStr}`).join(' | ')
      : 'No valid punches (>5m)';

    const nsoIndex = meaningfulEvents.findIndex(e => e.type !== 'SHIFT');
    if (nsoIndex >= 0 || closedShifts.length === 0) {
      const badEv = nsoIndex >= 0 ? meaningfulEvents[nsoIndex] : null;
      const shiftNum = nsoIndex >= 0 ? nsoIndex + 1 : 1;
      let reason = badEv
        ? `NSO (Missing Clock-Out on shift ${shiftNum})`
        : 'NSO (No valid >=5m shift)';
      if (badEv && badEv.type === 'NSI') {
        reason = `NSI (Missing Clock-In on shift ${shiftNum})`;
      } else if (badEv && badEv.type === 'NSO_NEXT_DAY') {
        reason = `NSO (Next-day logout > 01:00 AM on shift ${shiftNum})`;
      }
      if (workedSegmentsMins > 0) {
        reason += ` [${minsToHHMM(workedSegmentsMins)} completed]`;
      }

      const firstEv = meaningfulEvents[0];
      const lastEv = meaningfulEvents[meaningfulEvents.length - 1];

      return PayrollStore.normalizeShiftEntry({
        id: PayrollStore.generateId('shf'),
        date: dateStr,
        empId: emp.id,
        employeeId: emp.id,
        pilotNumber: emp.pilotNumber,
        employeeName: emp.fullName,
        dept: emp.dept,
        timeIn: firstEv ? firstEv.inStr : '-',
        timeOut: lastEv ? lastEv.outStr : 'NSO',
        rawEvents: meaningfulEvents,
        closedShifts,
        punchesText,
        rawMins: 0,
        breakMins: 0,
        requiredBreakMins: 0,
        breakShortfallMins: 0,
        partialMins: workedSegmentsMins,
        finalMins: 0,
        hours: 0,
        decimalHours: 0,
        nsoFlag: true,
        nsoReason: reason,
        taxiEligible: PayrollStore.isTaxiEligibleEmployee(emp),
        taxi: false,
        taxiTrip: 0,
        taxiAmount: 0,
        bceaAlert: false,
        manualOverride: false,
        locked: false
      }, store.employees);
    }

    // Step 2: Deduct break times according to rules (<8h = 0m, 8h-10h = 30m, >10h = 60m)
    const requiredBreakMins = getRequiredBreakMins(totalDayMins);
    const breakShortfallMins = Math.max(0, requiredBreakMins - breakMins);
    const effectiveBreakMins = Math.max(breakMins, requiredBreakMins);
    const finalMins = Math.max(0, totalDayMins - effectiveBreakMins);
    const decimalHours = round2(finalMins / 60);
    const taxiEligible = PayrollStore.isTaxiEligibleEmployee(emp);
    const earnsTaxi = taxiEligible && finalMins > 0 && maxOutMins > 1080;
    const bceaAlert = finalMins > 660;

    return PayrollStore.normalizeShiftEntry({
      id: PayrollStore.generateId('shf'),
      date: dateStr,
      empId: emp.id,
      employeeId: emp.id,
      pilotNumber: emp.pilotNumber,
      employeeName: emp.fullName,
      dept: emp.dept,
      timeIn: firstInMins !== null ? clockMinsToHHMM(firstInMins) : '-',
      timeOut: maxOutMins > 0 ? clockMinsToHHMM(maxOutMins) : '-',
      rawEvents: meaningfulEvents,
      closedShifts,
      punchesText,
      rawMins: totalDayMins,
      breakMins,
      requiredBreakMins,
      breakShortfallMins,
      partialMins: 0,
      finalMins,
      hours: decimalHours,
      decimalHours,
      nsoFlag: false,
      nsoReason: '',
      taxiEligible,
      taxi: earnsTaxi,
      taxiTrip: earnsTaxi ? 1 : 0,
      taxiAmount: earnsTaxi ? 10 : 0,
      bceaAlert,
      manualOverride: false,
      locked: false
    }, store.employees);
  }

  function evaluateDailyShiftEntry(entry, emp) {
    const e = Object.assign({}, entry);
    const taxiEligible = emp ? PayrollStore.isTaxiEligibleEmployee(emp) : (!PayrollStore.isManagerRole(e) && e.taxiEligible !== false);
    const nsoFlag = Boolean(e.nsoFlag);

    let rawMins = nsoFlag ? 0 : Math.max(0, Math.round(Number(e.rawMins) || 0));
    let breakMins = nsoFlag ? 0 : Math.max(0, Math.round(Number(e.breakMins) || 0));
    let requiredBreakMins = nsoFlag ? 0 : getRequiredBreakMins(rawMins);
    let breakShortfallMins = nsoFlag ? 0 : Math.max(0, requiredBreakMins - breakMins);
    let finalMins = 0;

    if (!nsoFlag) {
      if (rawMins > 0) {
        const effectiveBreakMins = Math.max(breakMins, requiredBreakMins);
        finalMins = Math.max(0, rawMins - effectiveBreakMins);
      } else {
        finalMins = Math.max(0, Math.round(Number(e.finalMins != null ? e.finalMins : (Number(e.hours || e.decimalHours || 0) * 60)) || 0));
        rawMins = finalMins;
        requiredBreakMins = getRequiredBreakMins(rawMins);
        breakShortfallMins = Math.max(0, requiredBreakMins - breakMins);
      }
    }

    const decHours = nsoFlag ? 0 : round2(finalMins / 60);
    const outMins = parseTimeTokenToMins(e.timeOut);
    const inMins = parseTimeTokenToMins(e.timeIn);
    const isPostMidnightOut = outMins !== null && outMins <= 60 && inMins !== null && inMins > 720;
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
      rawMins,
      breakMins,
      requiredBreakMins,
      breakShortfallMins,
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
   * 5. Bucket Management & Preview Table Rendering (Aligned to index.html IDs)
   * -------------------------------------------------------------------------- */
  function mergeRecordsIntoPreview(rawEmployeeRecords, fallbackShiftDate) {
    const store = PayrollStore.getActiveStore();
    const addedDays = new Set();
    let newlyRegisteredCount = 0;

    rawEmployeeRecords.forEach(rec => {
      const firstDate = (rec.events[0] && rec.events[0].date) || fallbackShiftDate;
      const { emp, isNew } = autoRegisterPosEmployee(rec.pilotNumber, rec.fullName, store, firstDate);
      if (isNew) newlyRegisteredCount++;

      const eventsByDate = new Map();
      rec.events.forEach(ev => {
        if (!eventsByDate.has(ev.date)) eventsByDate.set(ev.date, []);
        eventsByDate.get(ev.date).push(ev);
      });

      eventsByDate.forEach((dayEvents, dIso) => {
        if (!previewBuckets.has(dIso)) {
          previewBuckets.set(dIso, []);
        }
        const bucket = previewBuckets.get(dIso);
        const existingIdx = bucket.findIndex(
          item =>
            item.empId === emp.id ||
            (emp.pilotNumber && String(item.pilotNumber) === String(emp.pilotNumber)) ||
            collapseNameSpaces(item.employeeName) === collapseNameSpaces(emp.fullName)
        );

        const combinedRawEvents = existingIdx >= 0
          ? [...(bucket[existingIdx].rawEvents || []), ...dayEvents]
          : dayEvents;

        const evaluated = evaluateEmployeeDayEntry(emp, dIso, combinedRawEvents);
        if (existingIdx >= 0) {
          bucket[existingIdx] = evaluated;
        } else {
          bucket.push(evaluated);
        }
        addedDays.add(dIso);
      });
    });

    if (newlyRegisteredCount > 0) {
      PayrollStore.saveState();
    }

    return { addedDays: Array.from(addedDays).sort(), newlyRegisteredCount };
  }

  function syncPreviewWithVault() {
    const store = PayrollStore.getActiveStore();
    previewBuckets.forEach((entries, dIso) => {
      entries.forEach((entry, idx) => {
        const matched = matchVaultEmployee(entry.pilotNumber, entry.employeeName, store);
        if (matched) {
          if (!entry.manualOverride && Array.isArray(entry.rawEvents) && entry.rawEvents.length > 0) {
            entries[idx] = evaluateEmployeeDayEntry(matched, dIso, entry.rawEvents);
          } else {
            entries[idx] = evaluateDailyShiftEntry(entry, matched);
          }
        }
      });
    });
  }

  function renderPreviewUI() {
    syncPreviewWithVault();

    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const activeDate = activePreviewDate || state.activeImportDate || PayrollStore.todayISO();
    activePreviewDate = activeDate;

    const dateInput = document.getElementById('importShiftDate');
    if (dateInput && dateInput.value !== activeDate) {
      dateInput.value = activeDate;
    }

    const sortedDates = Array.from(previewBuckets.keys())
      .filter(d => Array.isArray(previewBuckets.get(d)) && previewBuckets.get(d).length > 0)
      .sort();

    const pillsWrap = document.getElementById('queuedDaysBadge');
    if (pillsWrap) {
      if (sortedDates.length === 0) {
        pillsWrap.classList.add('hidden');
        pillsWrap.innerHTML = '';
      } else {
        pillsWrap.classList.remove('hidden');
        pillsWrap.classList.add('inline-flex', 'flex-wrap', 'items-center', 'gap-1.5', 'rounded-md');
        pillsWrap.innerHTML = `
          <span class="font-bold text-[#73511B]">${sortedDates.length} day${sortedDates.length === 1 ? '' : 's'} extracted:</span>
          ${sortedDates
            .map(dIso => {
              const count = (previewBuckets.get(dIso) || []).length;
              const isSelected = dIso === activeDate;
              const pillCls = isSelected
                ? 'bg-[#4B6B88] text-white border-[#3D5973]'
                : 'bg-white text-slate-800 border-[#D6C3A1] hover:bg-[#F5E9D3]';
              return `
                <span class="inline-flex items-center rounded border text-[11px] font-semibold overflow-hidden ${pillCls}">
                  <button type="button" data-pick-day="${dIso}" class="px-2 py-0.5 cursor-pointer" title="Preview ${dIso}">${formatShortPillDate(dIso)} (${count})</button>
                  <button type="button" data-drop-day="${dIso}" class="px-1.5 py-0.5 border-l ${isSelected ? 'border-[#6484A1] hover:bg-[#3D5973]' : 'border-[#E6D7BC] hover:bg-[#FBEAEA] hover:text-[#7F2D2D]'} cursor-pointer" title="Remove ${dIso}">&times;</button>
                </span>
              `;
            })
            .join('')}
        `;

        pillsWrap.querySelectorAll('[data-pick-day]').forEach(btn => {
          btn.addEventListener('click', () => {
            const dIso = btn.getAttribute('data-pick-day');
            setSelectedDailyDate(dIso, true);
            renderPreviewUI();
          });
        });

        pillsWrap.querySelectorAll('[data-drop-day]').forEach(btn => {
          btn.addEventListener('click', e => {
            e.stopPropagation();
            const dIso = btn.getAttribute('data-drop-day');
            previewBuckets.delete(dIso);
            const rem = Array.from(previewBuckets.keys()).sort();
            const nextDate = rem[0] || activeDate;
            setSelectedDailyDate(nextDate, false);
            renderPreviewUI();
            PayrollStore.showToast(`Removed ${dIso} from extracted preview.`, 'info');
          });
        });
      }
    }

    const lockAllBtn = document.getElementById('btnCommitAllDays');
    if (lockAllBtn) {
      lockAllBtn.disabled = sortedDates.length === 0;
      lockAllBtn.textContent = sortedDates.length > 0
        ? `Lock All Extracted Days (${sortedDates.length})`
        : 'Lock All Extracted Days';
    }

    let entries = previewBuckets.get(activeDate);
    let viewingLockedLedger = false;
    if (!entries && store.dailyLogs && store.dailyLogs[activeDate] && Array.isArray(store.dailyLogs[activeDate].entries)) {
      entries = store.dailyLogs[activeDate].entries;
      viewingLockedLedger = Boolean(store.dailyLogs[activeDate].locked);
    }

    entries = (entries || []).slice().sort((a, b) => {
      const pA = parseInt(a.pilotNumber, 10);
      const pB = parseInt(b.pilotNumber, 10);
      if (!isNaN(pA) && !isNaN(pB) && pA !== pB) return pA - pB;
      return String(a.employeeName || '').localeCompare(String(b.employeeName || ''));
    });

    const nsoCount = entries.filter(e => e.nsoFlag).length;
    const shortfallCount = entries.filter(e => !e.nsoFlag && (e.breakShortfallMins || 0) > 0).length;
    const nightCount = entries.filter(e => !e.nsoFlag && (e.taxi || Number(e.taxiTrip) > 0)).length;
    const payableSum = entries.reduce((acc, e) => round2(acc + (e.nsoFlag ? 0 : Number(e.decimalHours || e.hours || 0))), 0);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('statExtractedCount', String(entries.length));
    setTxt('statNsoCount', String(nsoCount));
    setTxt('statBreakDedCount', String(shortfallCount));
    setTxt('statLateCount', String(nightCount));
    setTxt('statPayableDec', payableSum.toFixed(2));

    const tbody = document.getElementById('pdfPreviewTableBody');
    if (!tbody) return;

    if (entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="12" class="p-8 text-center text-slate-400">Drop a Pilot POS Timesheet PDF or CSV above to audit shifts for ${PayrollStore.escapeHtml(activeDate)}.</td></tr>`;
      return;
    }

    tbody.innerHTML = entries
      .map(entry => {
        const emp = matchVaultEmployee(entry.pilotNumber, entry.employeeName, store);
        const normDept = PayrollStore.normalizeDeptCode((emp && emp.dept) || entry.dept);
        const deptLabel = PayrollStore.getDeptLabel(normDept);
        const missingSetup = !emp || normDept === 'UNASSIGNED' || !emp.idNumber || !(Number(emp.rate) > 0);

        const profileSub = missingSetup
          ? `<div class="text-[10px] font-semibold text-[#7F2D2D]">${PayrollStore.escapeHtml(deptLabel.toUpperCase())} &bull; Set ID/Rate in Tab 3</div>`
          : `<div class="text-[10px] font-semibold text-[#1E523A]">${PayrollStore.escapeHtml(deptLabel)} &bull; ${PayrollStore.formatZar(emp.rate)}</div>`;

        let statusHtml = '<span class="inline-block px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Valid Shift</span>';
        if (entry.nsoFlag) {
          statusHtml = `<span class="inline-block px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#7F2D2D] text-[10px] font-semibold">${PayrollStore.escapeHtml(entry.nsoReason || 'NSO Void')}</span>`;
        } else if (entry.bceaAlert) {
          statusHtml = '<span class="inline-block px-2 py-0.5 rounded-full bg-[#FBF3E4] text-[#73511B] text-[10px] font-semibold">BCEA &gt;11.00h</span>';
        } else if (entry.manualOverride) {
          statusHtml = '<span class="inline-block px-2 py-0.5 rounded-full bg-[#E8F1FA] text-[#1E3B56] text-[10px] font-semibold">Manual Override</span>';
        } else if (viewingLockedLedger) {
          statusHtml = '<span class="inline-block px-2 py-0.5 rounded-full bg-[#E5F3EC] text-[#1E523A] text-[10px] font-semibold">Locked in Ledger</span>';
        }

        const rowBg = entry.nsoFlag ? 'bg-[#FDF6F6] hover:bg-[#FBEAEA]/60' : 'hover:bg-[#EDF3F8]';
        const taxiHtml = !entry.nsoFlag && (entry.taxi || Number(entry.taxiTrip) > 0)
          ? '<span class="px-1.5 py-0.5 rounded bg-[#E8F1FA] text-[#1E3B56] font-mono font-bold text-[10px]">R10</span>'
          : '<span class="text-slate-300">-</span>';

        return `
          <tr class="${rowBg}">
            <td class="p-2 font-mono text-slate-600">${PayrollStore.escapeHtml(entry.pilotNumber || '-')}</td>
            <td class="p-2 text-slate-800">${PayrollStore.escapeHtml(entry.employeeName)}</td>
            <td class="p-2">
              <div class="font-bold text-slate-900">${PayrollStore.escapeHtml((emp && emp.fullName) || entry.employeeName)}</div>
              ${profileSub}
            </td>
            <td class="p-2 font-mono text-xs text-slate-800">${PayrollStore.escapeHtml(entry.punchesText || '-')}</td>
            <td class="p-2 text-right font-mono text-slate-700">${minsToHHMM(entry.rawMins)}</td>
            <td class="p-2 text-right font-mono text-slate-600">${minsToHHMM(entry.breakMins)}</td>
            <td class="p-2 text-right font-mono ${entry.breakShortfallMins > 0 ? 'text-[#73511B] font-bold' : 'text-slate-500'}">${entry.breakShortfallMins || 0}m</td>
            <td class="p-2 text-right font-mono font-bold text-slate-900">${minsToHHMM(entry.finalMins)}</td>
            <td class="p-2 text-right font-mono font-bold text-slate-900">${Number(entry.decimalHours || entry.hours || 0).toFixed(2)}</td>
            <td class="p-2 text-center">${taxiHtml}</td>
            <td class="p-2">${statusHtml}</td>
            <td class="p-2">
              <button type="button" data-override-emp="${PayrollStore.escapeHtml(entry.empId)}" class="px-2.5 py-1 rounded border border-[#C5D4E2] bg-white hover:bg-[#DCE7F2] text-xs font-semibold text-slate-800 cursor-pointer">Override</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-override-emp]').forEach(btn => {
      btn.addEventListener('click', () => {
        openOverrideModal(activeDate, btn.getAttribute('data-override-emp'));
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 6. Manual Shift / NSO Override Modal
   * -------------------------------------------------------------------------- */
  function openOverrideModal(dateStr, empId) {
    const store = PayrollStore.getActiveStore();
    const bucket = previewBuckets.get(dateStr) || (store.dailyLogs[dateStr] && store.dailyLogs[dateStr].entries) || [];
    const entry = bucket.find(e => e.empId === empId);
    if (!entry) return;

    let modal = document.getElementById('dynamicOverrideModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'dynamicOverrideModal';
      modal.className = 'fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4';
      document.body.appendChild(modal);
    }

    const firstShift = (entry.closedShifts && entry.closedShifts[0]) || (entry.rawEvents && entry.rawEvents[0]) || null;
    const lastShift = (entry.closedShifts && entry.closedShifts[entry.closedShifts.length - 1]) || firstShift;
    const defaultIn = (entry.timeIn && entry.timeIn !== '-' && entry.timeIn !== 'NSI')
      ? entry.timeIn
      : (firstShift && firstShift.inStr && firstShift.inStr !== 'NSI' ? firstShift.inStr : '08:00');
    const defaultOut = (entry.timeOut && entry.timeOut !== 'NSO' && entry.timeOut !== '-')
      ? entry.timeOut.replace('+1d', '')
      : (lastShift && lastShift.outStr && lastShift.outStr !== 'NSO' ? lastShift.outStr.replace('+1d', '') : '17:00');

    const completedMins = (entry.closedShifts || []).reduce((sum, s) => sum + Math.max(0, s.outMins - s.inMins), 0);
    const quickAcceptBtn = entry.nsoFlag && completedMins > 0
      ? `<button type="button" id="btnAcceptCompletedShifts" class="w-full mb-3 px-3 py-2 rounded bg-[#1E523A] hover:bg-[#163E2B] text-white text-xs font-bold cursor-pointer">1-Click Accept Completed Shift(s): ${minsToHHMM(completedMins)} (${round2(completedMins / 60).toFixed(2)}h)</button>`
      : '';

    modal.innerHTML = `
      <div class="bg-white border border-[#C5D4E2] rounded-xl shadow-xl max-w-md w-full p-5 text-xs text-slate-800">
        <div class="flex justify-between items-start border-b border-slate-200 pb-2.5 mb-3">
          <div>
            <div class="text-sm font-bold text-slate-900">Override Daily Shift — ${PayrollStore.escapeHtml(entry.employeeName)}</div>
            <div class="text-[11px] text-slate-500">Shift Date: <span class="font-mono">${PayrollStore.escapeHtml(dateStr)}</span> &bull; Current: <span class="font-mono">${PayrollStore.escapeHtml(entry.punchesText)}</span></div>
          </div>
          <button type="button" id="btnCloseDynOverride" class="text-slate-400 hover:text-slate-700 text-lg font-bold leading-none cursor-pointer">&times;</button>
        </div>

        ${quickAcceptBtn}

        <div class="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Time In (HH:MM)</label>
            <input type="time" id="dynOvTimeIn" value="${defaultIn}" class="w-full border border-[#C5D4E2] rounded px-2.5 py-1.5 font-mono" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Time Out (HH:MM)</label>
            <input type="time" id="dynOvTimeOut" value="${defaultOut}" class="w-full border border-[#C5D4E2] rounded px-2.5 py-1.5 font-mono" />
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Unpaid Break (Mins)</label>
            <input type="number" id="dynOvBreakMins" min="0" max="180" step="5" value="${entry.breakMins || 0}" class="w-full border border-[#C5D4E2] rounded px-2.5 py-1.5 font-mono" />
          </div>
          <div class="flex items-end pb-1.5">
            <label class="inline-flex items-center gap-2 font-semibold text-[#7F2D2D] cursor-pointer">
              <input type="checkbox" id="dynOvVoidNso" ${entry.nsoFlag ? 'checked' : ''} />
              Void Day as NSO (0.00h)
            </label>
          </div>
        </div>

        <div class="text-[11px] text-slate-500 bg-[#F8FAFC] border border-slate-200 rounded px-2.5 py-1.5 mb-3">
          Auto break rule applies to total day span: &lt;8h = 0m, 8h–10h = 30m, &gt;10h = 60m.
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" id="btnCancelDynOverride" class="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer">Cancel</button>
          <button type="button" id="btnApplyDynOverride" class="px-3.5 py-1.5 rounded bg-[#3D5973] hover:bg-[#2C4257] text-white font-semibold cursor-pointer">Apply Override</button>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');

    const close = () => modal.classList.add('hidden');
    document.getElementById('btnCloseDynOverride')?.addEventListener('click', close);
    document.getElementById('btnCancelDynOverride')?.addEventListener('click', close);

    const saveUpdatedEntry = updated => {
      if (previewBuckets.has(dateStr)) {
        const list = previewBuckets.get(dateStr);
        const idx = list.findIndex(x => x.empId === empId);
        if (idx >= 0) list[idx] = updated;
      }
      if (store.dailyLogs && store.dailyLogs[dateStr] && Array.isArray(store.dailyLogs[dateStr].entries)) {
        const idx = store.dailyLogs[dateStr].entries.findIndex(x => x.empId === empId);
        if (idx >= 0) {
          const isLocked = Boolean(store.dailyLogs[dateStr].locked);
          store.dailyLogs[dateStr].entries[idx] = PayrollStore.normalizeShiftEntry(
            Object.assign({}, updated, { date: dateStr, locked: isLocked }),
            store.employees
          );
          PayrollStore.saveState();
          if (isLocked) PayrollStore.emitDayLocked(dateStr, true);
        }
      }
      close();
      renderPreviewUI();
      PayrollStore.showToast(`Updated shift override for ${entry.employeeName}.`, 'success');
    };

    document.getElementById('btnAcceptCompletedShifts')?.addEventListener('click', () => {
      const emp = matchVaultEmployee(entry.pilotNumber, entry.employeeName, store) || {
        id: entry.empId,
        pilotNumber: entry.pilotNumber,
        fullName: entry.employeeName,
        dept: entry.dept,
        taxiEligible: true
      };
      const evaluated = evaluateEmployeeDayEntry(emp, dateStr, (entry.closedShifts || []).slice());
      evaluated.manualOverride = true;
      saveUpdatedEntry(evaluated);
    });

    document.getElementById('btnApplyDynOverride')?.addEventListener('click', () => {
      const isVoid = Boolean(document.getElementById('dynOvVoidNso')?.checked);
      const tInStr = document.getElementById('dynOvTimeIn')?.value || '08:00';
      const tOutStr = document.getElementById('dynOvTimeOut')?.value || '17:00';
      const brkMins = Math.max(0, parseInt(document.getElementById('dynOvBreakMins')?.value, 10) || 0);
      const emp = matchVaultEmployee(entry.pilotNumber, entry.employeeName, store) || {
        id: entry.empId,
        pilotNumber: entry.pilotNumber,
        fullName: entry.employeeName,
        dept: entry.dept,
        taxiEligible: true
      };

      if (isVoid) {
        const voided = evaluateEmployeeDayEntry(emp, dateStr, [
          { date: dateStr, type: 'NSO', inMins: parseTimeTokenToMins(tInStr) || 480, outMins: null, inStr: tInStr, outStr: 'NSO' }
        ]);
        voided.manualOverride = true;
        saveUpdatedEntry(voided);
        return;
      }

      const inM = parseTimeTokenToMins(tInStr);
      let outM = parseTimeTokenToMins(tOutStr);
      if (inM === null || outM === null) {
        PayrollStore.showToast('Enter valid HH:MM clock-in and clock-out times.', 'warning');
        return;
      }
      const isNextDay = outM <= inM;
      if (isNextDay) outM += 1440;

      // Step 1: Total day hours -> Step 2: Deduct break rules (<8h = 0m, 8h-10h = 30m, >10h = 60m)
      const totalDayMins = outM - inM;
      const requiredBreakMins = getRequiredBreakMins(totalDayMins);
      const breakShortfallMins = Math.max(0, requiredBreakMins - brkMins);
      const effectiveBreakMins = Math.max(brkMins, requiredBreakMins);
      const finalMins = Math.max(0, totalDayMins - effectiveBreakMins);
      const decHrs = round2(finalMins / 60);
      const earnsTaxi = PayrollStore.isTaxiEligibleEmployee(emp) && finalMins > 0 && outM > 1080;
      const outDisplayStr = isNextDay ? `${tOutStr}+1d` : tOutStr;

      const updated = PayrollStore.normalizeShiftEntry({
        id: entry.id || PayrollStore.generateId('shf'),
        date: dateStr,
        empId: emp.id,
        employeeId: emp.id,
        pilotNumber: emp.pilotNumber,
        employeeName: emp.fullName,
        dept: emp.dept,
        timeIn: tInStr,
        timeOut: tOutStr,
        rawEvents: [{ date: dateStr, type: 'SHIFT', inMins: inM, outMins: outM, inStr: tInStr, outStr: outDisplayStr }],
        closedShifts: [{ date: dateStr, type: 'SHIFT', inMins: inM, outMins: outM, inStr: tInStr, outStr: outDisplayStr }],
        punchesText: `${tInStr}–${outDisplayStr}`,
        rawMins: totalDayMins,
        breakMins: brkMins,
        requiredBreakMins,
        breakShortfallMins,
        partialMins: 0,
        finalMins,
        hours: decHrs,
        decimalHours: decHrs,
        nsoFlag: false,
        nsoReason: '',
        taxiEligible: PayrollStore.isTaxiEligibleEmployee(emp),
        taxi: earnsTaxi,
        taxiTrip: earnsTaxi ? 1 : 0,
        taxiAmount: earnsTaxi ? 10 : 0,
        bceaAlert: finalMins > 660,
        manualOverride: true,
        locked: Boolean(entry.locked)
      }, store.employees);
      saveUpdatedEntry(updated);
    });
  }

  /* --------------------------------------------------------------------------
   * 7. Lock Day / Lock All Days / Discard Preview or Unlock Ledger Day
   * -------------------------------------------------------------------------- */
  function lockSingleDate(dateStr, silent) {
    const store = PayrollStore.getActiveStore();
    const entries = previewBuckets.get(dateStr);
    if (!entries || entries.length === 0) return 0;

    if (!store.dailyLogs) store.dailyLogs = {};
    const lockedEntries = entries.map(e =>
      PayrollStore.normalizeShiftEntry(Object.assign({}, e, { date: dateStr, locked: true }), store.employees)
    );

    store.dailyLogs[dateStr] = {
      date: dateStr,
      dateStr,
      locked: true,
      lockedAt: new Date().toISOString(),
      entries: lockedEntries
    };
    previewBuckets.delete(dateStr);

    if (!silent) {
      PayrollStore.saveState();
      PayrollStore.emitDayLocked(dateStr, true);
    }
    return lockedEntries.length;
  }

  function handleLockCurrentDay() {
    const activeDate = activePreviewDate || getSelectedDailyDate();
    const count = lockSingleDate(activeDate, false);
    if (!count) {
      PayrollStore.showToast(`No un-locked preview shifts queued for ${activeDate}.`, 'warning');
      return;
    }
    const remaining = Array.from(previewBuckets.keys()).sort();
    const nextDate = remaining[0] || activeDate;
    setSelectedDailyDate(nextDate, true);
    renderPreviewUI();
    PayrollStore.showToast(`Locked ${count} shift(s) for ${activeDate} into the payroll ledger.`, 'success');
  }

  function handleLockAllDays() {
    const dates = Array.from(previewBuckets.keys()).sort();
    if (dates.length === 0) {
      PayrollStore.showToast('No extracted days in preview to lock.', 'warning');
      return;
    }
    let lockedDays = 0;
    let totalShifts = 0;
    dates.forEach(dIso => {
      const c = lockSingleDate(dIso, true);
      if (c > 0) {
        lockedDays++;
        totalShifts += c;
      }
    });
    setSelectedDailyDate(dates[0], true);
    PayrollStore.saveState();
    dates.forEach(dIso => PayrollStore.emitDayLocked(dIso, true));
    renderPreviewUI();
    PayrollStore.showToast(`Locked ${totalShifts} shift(s) across ${lockedDays} day(s) into the payroll ledger.`, 'success');
  }

  function discardCurrentDayPreview() {
    const targetDate = activePreviewDate || getSelectedDailyDate();
    const store = PayrollStore.getActiveStore();

    if (previewBuckets.has(targetDate)) {
      previewBuckets.delete(targetDate);
      const remaining = Array.from(previewBuckets.keys()).sort();
      const nextDate = remaining[0] || targetDate;
      setSelectedDailyDate(nextDate, false);
      renderPreviewUI();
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
      renderPreviewUI();
      PayrollStore.showToast(`Removed locked shifts for ${targetDate}.`, 'info');
    }
  }

  /* --------------------------------------------------------------------------
   * 8. Batch Multi-File Ingestion & Event Wiring
   * -------------------------------------------------------------------------- */
  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const baseFallbackDate = getSelectedDailyDate();
    let processed = 0;
    let totalNewStaff = 0;
    const allAddedDays = new Set();

    for (const file of files) {
      const fileFallbackDate = normalizeDateToken(file.name) || baseFallbackDate;
      try {
        const lowerName = (file.name || '').toLowerCase();
        let parsedMap = null;
        if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
          const text = await file.text();
          parsedMap = parseCsvText(text, fileFallbackDate);
        } else if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
          const lines = await extractLinesFromPdfFile(file);
          parsedMap = parsePilotLines(lines, fileFallbackDate);
        } else {
          PayrollStore.showToast(`Skipped unsupported file: ${file.name}`, 'warning');
          continue;
        }

        const { addedDays, newlyRegisteredCount } = mergeRecordsIntoPreview(parsedMap, fileFallbackDate);
        addedDays.forEach(d => allAddedDays.add(d));
        totalNewStaff += newlyRegisteredCount;
        processed++;
      } catch (err) {
        console.error('Pilot POS import error:', err);
        PayrollStore.showToast(`Error reading ${file.name}: ${err.message || err}`, 'error');
      }
    }

    const sortedAdded = Array.from(allAddedDays).sort();
    if (sortedAdded.length > 0) {
      setSelectedDailyDate(sortedAdded[0], true);
      renderPreviewUI();
      const staffNote = totalNewStaff > 0
        ? ` (${totalNewStaff} new staff added to Tab 3 Vault — set ID & Rate)`
        : '';
      PayrollStore.showToast(
        `Extracted ${sortedAdded.length} day(s) from ${processed} file(s)${staffNote}.`,
        'success'
      );
    } else if (processed > 0) {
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
          handleFilesSelected(e.target.files);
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

    document.getElementById('importShiftDate')?.addEventListener('change', e => {
      if (!e.target.value) return;
      setSelectedDailyDate(e.target.value, true);
      renderPreviewUI();
    });

    document.getElementById('btnCommitDay')?.addEventListener('click', handleLockCurrentDay);
    document.getElementById('btnCommitAllDays')?.addEventListener('click', handleLockAllDays);
    document.getElementById('btnDiscardPreview')?.addEventListener('click', discardCurrentDayPreview);

    window.addEventListener('importDateSelected', evt => {
      const targetDate = evt && evt.detail && evt.detail.dateStr;
      if (targetDate) {
        setSelectedDailyDate(targetDate, false);
        renderPreviewUI();
      }
    });

    window.addEventListener('stateChanged', renderPreviewUI);

    activePreviewDate = getSelectedDailyDate();
    renderPreviewUI();
  }

  function handleUploadedFiles(fileList) {
    return handleFilesSelected(fileList);
  }

  const ExtractorApi = {
    handleUploadedFiles,
    extractLinesFromPdfFile,
    parsePilotLines,
    parseCsvText,
    evaluateEmployeeDayEntry,
    evaluateDailyShiftEntry,
    renderDailyPreview: renderPreviewUI,
    renderPreviewUI,
    openOverrideModal,
    lockCurrentPreviewDay: handleLockCurrentDay,
    commitAllQueuedDays: handleLockAllDays
  };

  global.PdfExtractor = ExtractorApi;
  global.PilotParser = ExtractorApi;
  global.PosExtractor = ExtractorApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractor);
  } else {
    initPdfExtractor();
  }
})(window);
