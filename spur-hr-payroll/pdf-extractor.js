/* ============================================================================
 * pdf-extractor.js
 * Pilot POS Timesheet PDF & CSV Parser, Coordinate Kerning Repair, Chronological
 * Punch Pairing, Mid-Shift Tap Suppression, Day Locking & Manual Override Modal
 * ============================================================================ */

(function (global) {
  'use strict';

  const previewBuckets = new Map(); // dateStr ('YYYY-MM-DD') -> Array<PreviewEntry>

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function pad2(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
  }

  function minsToHHMM(totalMins) {
    const mins = Math.max(0, Math.round(Number(totalMins) || 0));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }

  function clockMinsToHHMM(clockMins) {
    const mins = ((Math.round(Number(clockMins) || 0) % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
  }

  function parseTimeStrToMins(timeStr) {
    const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 29 || mm < 0 || mm > 59) return null;
    return (hh * 60) + mm;
  }

  function normalizeDateToken(rawDate) {
    const s = String(rawDate || '').trim();
    let m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) {
      return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    }
    m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
    }
    return null;
  }

  function normalizeEmployeeKeyName(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function collapseNameSpaces(name) {
    return normalizeEmployeeKeyName(name).replace(/\s+/g, '');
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
      const byExactName = emps.find(e => normalizeEmployeeKeyName(e.fullName) === normName);
      if (byExactName) return byExactName;
    }
    if (collapsed && collapsed.length >= 4) {
      const byCollapsed = emps.find(e => collapseNameSpaces(e.fullName) === collapsed);
      if (byCollapsed) return byCollapsed;
    }
    return null;
  }

  function autoRegisterPosEmployee(pilotNumber, rawName, store) {
    const existing = matchVaultEmployee(pilotNumber, rawName, store);
    if (existing) {
      if (pilotNumber && !existing.pilotNumber) {
        existing.pilotNumber = String(pilotNumber).trim();
      }
      return existing;
    }
    if (!Array.isArray(store.employees)) store.employees = [];
    const created = PayrollStore.normalizeEmployee({
      id: PayrollStore.generateId('emp'),
      pilotNumber: String(pilotNumber || '').trim(),
      fullName: String(rawName || '').trim(),
      dept: 'UNASSIGNED',
      payType: 'WEEKLY_HOURLY',
      rate: 0,
      status: 'ACTIVE',
      taxiEligible: true
    });
    store.employees.push(created);
    return created;
  }

  /* --------------------------------------------------------------------------
   * 1. PDF.js Coordinate Reconstruction & Kerning Repair
   * -------------------------------------------------------------------------- */
  async function extractLinesFromPdf(arrayBuffer) {
    if (typeof pdfjsLib === 'undefined') {
      throw new Error('PDF.js library is not loaded.');
    }
    if (pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    const allLines = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const items = (content.items || [])
        .map(it => ({
          str: String(it.str || ''),
          x: it.transform ? Number(it.transform[4]) || 0 : 0,
          y: it.transform ? Number(it.transform[5]) || 0 : 0,
          w: Number(it.width) || 0
        }))
        .filter(it => it.str.trim().length > 0);

      // Sort top-to-bottom (descending Y), then left-to-right (ascending X)
      items.sort((a, b) => {
        if (Math.abs(b.y - a.y) > 2.2) return b.y - a.y;
        return a.x - b.x;
      });

      const rows = [];
      items.forEach(item => {
        let targetRow = rows.find(r => Math.abs(r.y - item.y) <= 2.2);
        if (!targetRow) {
          targetRow = { y: item.y, cells: [] };
          rows.push(targetRow);
        }
        targetRow.cells.push(item);
      });

      rows.sort((a, b) => b.y - a.y);

      rows.forEach(row => {
        row.cells.sort((a, b) => a.x - b.x);
        let lineText = '';
        let prev = null;

        row.cells.forEach(curr => {
          const piece = curr.str.trim();
          if (!piece) return;

          if (!prev) {
            lineText = piece;
          } else {
            const gap = curr.x - (prev.x + prev.w);
            const prevEndsLetter = /[A-Za-z]$/.test(prev.str.trim());
            const currStartsLower = /^[a-z]/.test(piece);
            // Repair mid-word kerning splits (e.g. "Andisw a" -> "Andiswa", "khw ayi" -> "khwayi")
            const isKerningSplit =
              (prevEndsLetter && currStartsLower && gap < 5.2) ||
              (/[A-Za-z]$/.test(prev.str.trim()) && /^[A-Za-z]/.test(piece) && gap < 2.4);

            lineText += isKerningSplit ? piece : ` ${piece}`;
          }
          prev = curr;
        });

        if (lineText.trim()) {
          allLines.push(lineText.trim());
        }
      });
    }

    return allLines;
  }

  /* --------------------------------------------------------------------------
   * 2. Line Classifier, Employee Extractor & Punch Tokenizer
   * -------------------------------------------------------------------------- */
  const SUMMARY_KEYWORDS = [
    'sub total', 'subtotal', 'grand total', 'report total', 'employee total',
    'department total', 'total hours', 'total worked', 'total time', 'total shifts'
  ];

  const METADATA_DATE_KEYWORDS = [
    'printed:', 'printed on', 'print date', 'date printed', 'run date',
    'end date', 'period end', 'report period', 'to:'
  ];

  const NON_NAME_WORDS = new Set([
    'total', 'subtotal', 'summary', 'shift', 'shifts', 'break', 'breaks',
    'overtime', 'sunday', 'holiday', 'login', 'logout', 'time', 'date',
    'empl', 'employee', 'number', 'pilot', 'department', 'dept', 'job',
    'title', 'page', 'listing', 'timesheet', 'hours', 'worked', 'normal',
    'night', 'taxi', 'nso', 'nsi', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'from', 'to', 'printed', 'report', 'branch', 'store'
  ]);

  function extractEmployeeFromLine(line) {
    let cleaned = String(line || '')
      .replace(/\b\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
      .replace(/\b(?:NSO|NSI)\b/gi, ' ')
      .replace(/\b\d+\.\d+\b/g, ' ')
      .replace(/[|•()\[\],;:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) return null;

    // Pattern 1: Pilot # + Employee Name (e.g., "54 sophy khwayi" or "8 - Jan van Wyk")
    const numMatch = cleaned.match(/^(\d{1,4})\s*(?:[-–]\s*)?([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'-]{2,45})$/);
    if (numMatch) {
      const pilotNumber = numMatch[1].trim();
      const rawName = numMatch[2].replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim();
      const tokens = rawName.split(/\s+/).filter(Boolean);
      if (
        tokens.length >= 2 &&
        tokens.length <= 5 &&
        !tokens.some(t => NON_NAME_WORDS.has(t.toLowerCase()))
      ) {
        return { pilotNumber, fullName: rawName };
      }
    }

    // Pattern 2: Standalone 2 to 5 word South African name (supports "van Wyk", "van der Merwe")
    const plainNameMatch = cleaned.match(/^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'-]{3,45})$/);
    if (plainNameMatch) {
      const rawName = plainNameMatch[1].replace(/\s+/g, ' ').trim();
      const tokens = rawName.split(/\s+/).filter(Boolean);
      if (
        tokens.length >= 2 &&
        tokens.length <= 5 &&
        !tokens.some(t => NON_NAME_WORDS.has(t.toLowerCase()))
      ) {
        return { pilotNumber: '', fullName: rawName };
      }
    }

    return null;
  }

  function parsePilotLines(lines, fallbackDateIso) {
    const rawEmployeeRecords = new Map(); // empKey -> { pilotNumber, fullName, events: [] }
    let currentEmpKey = null;
    let activeReportDate = fallbackDateIso || PayrollStore.todayISO();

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
      const lower = line.toLowerCase();

      // 1. Discard summary / subtotal lines BEFORE checking timestamps
      if (SUMMARY_KEYWORDS.some(kw => lower.includes(kw))) {
        return;
      }

      // 2. Ignore metadata lines (Print Date, End Date, etc.)
      if (METADATA_DATE_KEYWORDS.some(kw => lower.includes(kw))) {
        return;
      }

      // Capture report shift date header if present on a single-date header line
      const datedTimes = [];
      const datedRegex = /(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})\s+(\d{1,2}:\d{2}(?::\d{2})?)/g;
      let dm;
      while ((dm = datedRegex.exec(line)) !== null) {
        const dIso = normalizeDateToken(dm[1]);
        const mins = parseTimeStrToMins(dm[2]);
        if (dIso && mins !== null) {
          datedTimes.push({ date: dIso, mins, hhmm: clockMinsToHHMM(mins) });
        }
      }

      const lineWithoutDated = line.replace(datedRegex, ' ');
      const standaloneTimes = [];
      const timeRegex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;
      let tm;
      while ((tm = timeRegex.exec(lineWithoutDated)) !== null) {
        const mins = parseTimeStrToMins(tm[1]);
        if (mins !== null) {
          standaloneTimes.push({ mins, hhmm: clockMinsToHHMM(mins) });
        }
      }

      const hasNsoToken = /\bNSO\b/i.test(line);
      const hasNsiToken = /\bNSI\b/i.test(line);
      const totalTimestamps = datedTimes.length + standaloneTimes.length;

      // Update active report date from header lines like "Date: 2026/12/05" or "From: 2026/12/05"
      if (totalTimestamps === 0 && !hasNsoToken && !hasNsiToken) {
        const hdrDateMatch = line.match(/\b(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})\b/);
        if (hdrDateMatch && !lower.includes('to:') && !lower.includes('end')) {
          const parsedHdrDate = normalizeDateToken(hdrDateMatch[1]);
          if (parsedHdrDate) activeReportDate = parsedHdrDate;
        }
      }

      // Check if this line declares or includes an employee name
      const empFound = extractEmployeeFromLine(line);
      if (empFound) {
        currentEmpKey = getOrCreateRecord(empFound.pilotNumber, empFound.fullName);
      }

      if (totalTimestamps === 0 && !hasNsoToken && !hasNsiToken) {
        return;
      }
      if (!currentEmpKey) return;

      const rec = rawEmployeeRecords.get(currentEmpKey);

      // Case A: Explicit NSI (Missing Clock-In)
      if (hasNsiToken) {
        const refDate = (datedTimes[0] && datedTimes[0].date) || activeReportDate;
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

      // Case B: Dated timestamps (YYYY/MM/DD HH:MM:SS)
      if (datedTimes.length >= 2) {
        let t1 = datedTimes[0];
        let t2 = datedTimes[1];

        // Same-date Y-order inversion fix (Logout printed 1-2pt higher than Login)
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
      if (standaloneTimes.length >= 2) {
        const t1 = standaloneTimes[0];
        const t2 = standaloneTimes[1];
        if (t2.mins >= t1.mins) {
          rec.events.push({
            date: activeReportDate,
            type: 'SHIFT',
            inMins: t1.mins,
            outMins: t2.mins,
            inStr: t1.hhmm,
            outStr: t2.hhmm
          });
        } else if (t2.mins <= 60) {
          rec.events.push({
            date: activeReportDate,
            type: 'SHIFT',
            inMins: t1.mins,
            outMins: t2.mins + 1440,
            inStr: t1.hhmm,
            outStr: `${t2.hhmm}+1d`
          });
        } else {
          rec.events.push({
            date: activeReportDate,
            type: 'NSO_NEXT_DAY',
            inMins: t1.mins,
            outMins: null,
            inStr: t1.hhmm,
            outStr: 'NSO'
          });
        }
        return;
      }

      if (standaloneTimes.length === 1) {
        const t1 = standaloneTimes[0];
        rec.events.push({
          date: activeReportDate,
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
        const openNight = evs1.find(e => e.type === 'NSO' && e.inMins >= 900); // >= 15:00
        const earlyOutIdx = evs2.findIndex(e => e.type === 'NSO' && e.inMins <= 60); // <= 01:00 AM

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

  /* --------------------------------------------------------------------------
   * 3. CSV Support (Pilot POS CSV Exports)
   * -------------------------------------------------------------------------- */
  function parsePilotCsv(csvText, fallbackDateIso) {
    const lines = String(csvText || '')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map(l => l.replace(/,/g, ' ').replace(/"/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    return parsePilotLines(lines, fallbackDateIso);
  }

  /* --------------------------------------------------------------------------
   * 4. Shift Evaluation Engine (Chronological Sort, <5m Filter, Mid-Shift NSO
   *    Suppression, Break Shortfalls & R10 Night Shift Allowance)
   * -------------------------------------------------------------------------- */
  function evaluateEmployeeDayEntry(emp, dateStr, rawEvents) {
    // 1. Sort ALL events chronologically by inMins ascending (fixes 16:05-NSO appearing before 08:03-14:57)
    const sorted = (rawEvents || [])
      .slice()
      .sort((a, b) => (a.inMins - b.inMins) || ((a.outMins || a.inMins) - (b.outMins || b.inMins)));

    // 2. Deduplicate identical events and filter micro-punches (< 5 minutes)
    const deduped = [];
    sorted.forEach(ev => {
      if (ev.type === 'SHIFT' && ev.outMins !== null) {
        const dur = ev.outMins - ev.inMins;
        if (dur < 5) {
          // Ignore accidental micro-punches shorter than 5 minutes (e.g., 08:20-08:23)
          return;
        }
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

    // 3. Suppress accidental mid-shift NSO scanner taps occurring INSIDE an already-closed shift
    //    or duplicate rapid-fire NSO taps within 5 minutes of each other
    const meaningfulEvents = [];
    let lastOrphanNsoMins = null;

    deduped.forEach(ev => {
      if (ev.type === 'SHIFT') {
        meaningfulEvents.push(ev);
        return;
      }

      // Check if this orphan NSO tap occurred inside (or within 5m of) a valid closed shift on the same day
      const insideClosedShift = closedShifts.some(
        cs => ev.inMins >= (cs.inMins - 5) && ev.inMins <= (cs.outMins + 5)
      );
      if (insideClosedShift) {
        return;
      }

      // Collapse repeated accidental scanner taps within 5 minutes (e.g., 16:06, 16:07, 16:09)
      if (lastOrphanNsoMins !== null && Math.abs(ev.inMins - lastOrphanNsoMins) <= 5) {
        return;
      }
      lastOrphanNsoMins = ev.inMins;
      meaningfulEvents.push(ev);
    });

    // 4. Calculate completed shift minutes & breaks
    let completedRawMins = 0;
    let breakMins = 0;
    let maxOutMins = 0;

    for (let i = 0; i < closedShifts.length; i++) {
      const seg = closedShifts[i];
      completedRawMins += (seg.outMins - seg.inMins);
      if (seg.outMins > maxOutMins) maxOutMins = seg.outMins;
      if (i > 0) {
        const gap = seg.inMins - closedShifts[i - 1].outMins;
        if (gap > 0) breakMins += gap;
      }
    }

    const punchesText = meaningfulEvents.length > 0
      ? meaningfulEvents.map(e => `${e.inStr}–${e.outStr}`).join(' | ')
      : 'No valid punches (>5m)';

    // 5. Check for genuine unclosed NSO / NSI shifts outside completed windows
    const nsoIndex = meaningfulEvents.findIndex(e => e.type !== 'SHIFT');
    if (nsoIndex >= 0) {
      const badEv = meaningfulEvents[nsoIndex];
      const shiftNum = nsoIndex + 1;
      let reason = `NSO (Missing Clock-Out on shift ${shiftNum})`;
      if (badEv.type === 'NSI') {
        reason = `NSI (Missing Clock-In on shift ${shiftNum})`;
      } else if (badEv.type === 'NSO_NEXT_DAY') {
        reason = `NSO (Next-day logout > 01:00 AM on shift ${shiftNum})`;
      }
      if (completedRawMins > 0) {
        reason += ` [${minsToHHMM(completedRawMins)} completed]`;
      }

      return {
        date: dateStr,
        empId: emp.id,
        employeeId: emp.id,
        pilotNumber: emp.pilotNumber,
        employeeName: emp.fullName,
        dept: emp.dept,
        rawEvents: meaningfulEvents,
        closedShifts,
        punchesText,
        rawMins: 0,
        breakMins: 0,
        requiredBreakMins: 0,
        breakShortfallMins: 0,
        finalMins: 0,
        hours: 0,
        decimalHours: 0,
        nsoFlag: true,
        nsoReason: reason,
        taxi: false,
        taxiTrip: 0,
        taxiAmount: 0,
        bceaAlert: false
      };
    }

    // 6. All shifts valid & closed: apply Sectoral Determination 14 break shortfalls & R10 Night Taxi
    const requiredBreakMins = completedRawMins > 600 ? 60 : completedRawMins >= 480 ? 30 : 0;
    const breakShortfallMins = Math.max(0, requiredBreakMins - breakMins);
    const finalMins = Math.max(0, completedRawMins - breakShortfallMins);
    const decimalHours = round2(finalMins / 60);
    const taxiEligible = emp.taxiEligible !== false;
    const earnsTaxi = taxiEligible && finalMins > 0 && maxOutMins > 1080; // > 18:00
    const bceaAlert = finalMins > 660; // > 11.00h

    return {
      date: dateStr,
      empId: emp.id,
      employeeId: emp.id,
      pilotNumber: emp.pilotNumber,
      employeeName: emp.fullName,
      dept: emp.dept,
      rawEvents: meaningfulEvents,
      closedShifts,
      punchesText,
      rawMins: completedRawMins,
      breakMins,
      requiredBreakMins,
      breakShortfallMins,
      finalMins,
      hours: decimalHours,
      decimalHours,
      nsoFlag: false,
      nsoReason: '',
      taxi: earnsTaxi,
      taxiTrip: earnsTaxi ? 1 : 0,
      taxiAmount: earnsTaxi ? 10 : 0,
      bceaAlert
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Bucket Management & Preview Table Rendering
   * -------------------------------------------------------------------------- */
  function mergeRecordsIntoPreview(rawEmployeeRecords) {
    const store = PayrollStore.getActiveStore();
    let addedDays = new Set();

    rawEmployeeRecords.forEach(rec => {
      const emp = autoRegisterPosEmployee(rec.pilotNumber, rec.fullName, store);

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

    const sortedDates = Array.from(previewBuckets.keys()).sort();
    const state = PayrollStore.getState();
    if (addedDays.size > 0) {
      const firstNewDate = Array.from(addedDays).sort()[0];
      state.activeImportDate = firstNewDate;
      state.activeWeekStart = PayrollStore.getMondayOfWeek(firstNewDate);
      state.activePayrollMonth = state.activeWeekStart.slice(0, 7);
    } else if (sortedDates.length > 0 && !previewBuckets.has(state.activeImportDate)) {
      state.activeImportDate = sortedDates[0];
    }

    PayrollStore.saveState();
    renderPreviewUI();
  }

  function syncPreviewWithVault() {
    const store = PayrollStore.getActiveStore();
    previewBuckets.forEach((entries, dIso) => {
      entries.forEach((entry, idx) => {
        const matched = matchVaultEmployee(entry.pilotNumber, entry.employeeName, store);
        if (matched) {
          entry.empId = matched.id;
          entry.employeeId = matched.id;
          entry.pilotNumber = matched.pilotNumber || entry.pilotNumber;
          entry.employeeName = matched.fullName || entry.employeeName;
          entry.dept = matched.dept;
          if (!entry.manualOverride && Array.isArray(entry.rawEvents)) {
            entries[idx] = evaluateEmployeeDayEntry(matched, dIso, entry.rawEvents);
          } else {
            const earnsTaxi = matched.taxiEligible !== false && !entry.nsoFlag && entry.finalMins > 0 && entry.taxi;
            entry.taxi = earnsTaxi;
            entry.taxiTrip = earnsTaxi ? 1 : 0;
            entry.taxiAmount = earnsTaxi ? 10 : 0;
          }
        }
      });
    });
  }

  function formatPillDate(isoStr) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dd = isoStr.slice(8, 10);
    const mon = months[parseInt(isoStr.slice(5, 7), 10) - 1] || '';
    return `${dd} ${mon}`;
  }

  function renderPreviewUI() {
    syncPreviewWithVault();

    const state = PayrollStore.getState();
    const store = PayrollStore.getActiveStore();
    const activeDate = state.activeImportDate || PayrollStore.todayISO();

    const dateInput = document.getElementById('importShiftDate');
    if (dateInput && dateInput.value !== activeDate) {
      dateInput.value = activeDate;
    }

    // Render Extracted Day Pills
    const sortedDates = Array.from(previewBuckets.keys()).sort();
    const pillsWrap = document.getElementById('extractedDaysPills') || document.getElementById('extractedDaysBar');
    if (pillsWrap) {
      if (sortedDates.length === 0) {
        pillsWrap.innerHTML = '<span class="text-xs text-slate-400">No days queued in preview</span>';
      } else {
        pillsWrap.innerHTML = `
          <span class="text-xs font-semibold text-slate-600 mr-1">${sortedDates.length} day${sortedDates.length > 1 ? 's' : ''} extracted:</span>
          ${sortedDates
            .map(dIso => {
              const count = (previewBuckets.get(dIso) || []).length;
              const isSelected = dIso === activeDate;
              const pillCls = isSelected
                ? 'bg-[#2B4660] text-white border-[#1E3347]'
                : 'bg-white text-slate-700 border-[#C5D4E2] hover:bg-[#EDF3F8]';
              return `
                <span class="inline-flex items-center rounded border text-xs font-semibold overflow-hidden ${pillCls}">
                  <button type="button" data-pick-day="${dIso}" class="px-2.5 py-1 cursor-pointer">${formatPillDate(dIso)} (${count})</button>
                  <button type="button" data-drop-day="${dIso}" class="px-1.5 py-1 opacity-75 hover:opacity-100 border-l border-current/20 cursor-pointer" title="Remove day">&times;</button>
                </span>
              `;
            })
            .join('')}
        `;

        pillsWrap.querySelectorAll('[data-pick-day]').forEach(btn => {
          btn.addEventListener('click', () => {
            const dIso = btn.getAttribute('data-pick-day');
            state.activeImportDate = dIso;
            state.activeWeekStart = PayrollStore.getMondayOfWeek(dIso);
            state.activePayrollMonth = state.activeWeekStart.slice(0, 7);
            PayrollStore.saveState();
            renderPreviewUI();
          });
        });

        pillsWrap.querySelectorAll('[data-drop-day]').forEach(btn => {
          btn.addEventListener('click', () => {
            const dIso = btn.getAttribute('data-drop-day');
            previewBuckets.delete(dIso);
            const rem = Array.from(previewBuckets.keys()).sort();
            if (rem.length > 0 && state.activeImportDate === dIso) {
              state.activeImportDate = rem[0];
            }
            renderPreviewUI();
          });
        });
      }
    }

    const lockAllBtn = document.getElementById('btnLockAllDays');
    if (lockAllBtn) {
      lockAllBtn.textContent = `Lock All Extracted Days (${sortedDates.length})`;
    }

    // Active day entries (from preview bucket, or fallback to locked dailyLogs if preview empty)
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

    // Update KPI Cards
    const nsoCount = entries.filter(e => e.nsoFlag).length;
    const shortfallCount = entries.filter(e => !e.nsoFlag && (e.breakShortfallMins || 0) > 0).length;
    const nightCount = entries.filter(e => !e.nsoFlag && e.taxi).length;
    const payableSum = entries.reduce((acc, e) => round2(acc + (e.nsoFlag ? 0 : Number(e.decimalHours || e.hours || 0))), 0);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('kpiExtractedCount', String(entries.length));
    setTxt('kpiNsoCount', String(nsoCount));
    setTxt('kpiBreakShortfalls', String(shortfallCount));
    setTxt('kpiNightShifts', String(nightCount));
    setTxt('kpiPayableHours', payableSum.toFixed(2));

    const tbody = document.getElementById('auditPreviewBody');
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
        const taxiHtml = !entry.nsoFlag && entry.taxi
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
   * 6. Manual Shift / NSO Override Modal (Self-Contained & 1-Click Recovery)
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
    const defaultIn = firstShift ? firstShift.inStr : '08:00';
    const defaultOut = firstShift && firstShift.outStr && firstShift.outStr !== 'NSO'
      ? firstShift.outStr.replace('+1d', '')
      : '17:00';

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
          store.dailyLogs[dateStr].entries[idx] = PayrollStore.normalizeShiftEntry(
            Object.assign({}, updated, { locked: Boolean(store.dailyLogs[dateStr].locked) }),
            store.employees
          );
          PayrollStore.saveState();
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
      const cleanShifts = (entry.closedShifts || []).slice();
      const evaluated = evaluateEmployeeDayEntry(emp, dateStr, cleanShifts);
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
          { date: dateStr, type: 'NSO', inMins: parseTimeStrToMins(tInStr) || 480, outMins: null, inStr: tInStr, outStr: 'NSO' }
        ]);
        voided.manualOverride = true;
        saveUpdatedEntry(voided);
        return;
      }

      const inM = parseTimeStrToMins(tInStr);
      let outM = parseTimeStrToMins(tOutStr);
      if (inM === null || outM === null) {
        PayrollStore.showToast('Enter valid HH:MM clock-in and clock-out times.', 'warning');
        return;
      }
      if (outM <= inM) outM += 1440;
      const rawMins = outM - inM;
      const finalMins = Math.max(0, rawMins - brkMins);
      const decHrs = round2(finalMins / 60);
      const earnsTaxi = emp.taxiEligible !== false && finalMins > 0 && outM > 1080;

      const updated = {
        date: dateStr,
        empId: emp.id,
        employeeId: emp.id,
        pilotNumber: emp.pilotNumber,
        employeeName: emp.fullName,
        dept: emp.dept,
        rawEvents: [{ date: dateStr, type: 'SHIFT', inMins: inM, outMins: outM, inStr: tInStr, outStr: tOutStr }],
        closedShifts: [{ date: dateStr, type: 'SHIFT', inMins: inM, outMins: outM, inStr: tInStr, outStr: tOutStr }],
        punchesText: `${tInStr}–${tOutStr}`,
        rawMins,
        breakMins: brkMins,
        requiredBreakMins: 0,
        breakShortfallMins: 0,
        finalMins,
        hours: decHrs,
        decimalHours: decHrs,
        nsoFlag: false,
        nsoReason: '',
        taxi: earnsTaxi,
        taxiTrip: earnsTaxi ? 1 : 0,
        taxiAmount: earnsTaxi ? 10 : 0,
        bceaAlert: finalMins > 660,
        manualOverride: true
      };
      saveUpdatedEntry(updated);
    });
  }

  /* --------------------------------------------------------------------------
   * 7. Lock Day / Lock All Days to Ledger
   * -------------------------------------------------------------------------- */
  function lockSingleDate(dateStr) {
    const store = PayrollStore.getActiveStore();
    const entries = previewBuckets.get(dateStr);
    if (!entries || entries.length === 0) return false;

    if (!store.dailyLogs) store.dailyLogs = {};
    store.dailyLogs[dateStr] = {
      date: dateStr,
      locked: true,
      lockedAt: new Date().toISOString(),
      entries: entries.map(e =>
        PayrollStore.normalizeShiftEntry(Object.assign({}, e, { date: dateStr, locked: true }), store.employees)
      )
    };
    previewBuckets.delete(dateStr);
    PayrollStore.saveState();
    PayrollStore.emitDayLocked(dateStr, true);
    return true;
  }

  function handleLockCurrentDay() {
    const state = PayrollStore.getState();
    const activeDate = state.activeImportDate || PayrollStore.todayISO();
    if (!lockSingleDate(activeDate)) {
      PayrollStore.showToast(`No un-locked preview shifts queued for ${activeDate}.`, 'warning');
      return;
    }
    const remaining = Array.from(previewBuckets.keys()).sort();
    if (remaining.length > 0) {
      state.activeImportDate = remaining[0];
      state.activeWeekStart = PayrollStore.getMondayOfWeek(remaining[0]);
      state.activePayrollMonth = state.activeWeekStart.slice(0, 7);
      PayrollStore.saveState();
    }
    renderPreviewUI();
    PayrollStore.showToast(`Locked ${activeDate} into the payroll ledger.`, 'success');
  }

  function handleLockAllDays() {
    const dates = Array.from(previewBuckets.keys()).sort();
    if (dates.length === 0) {
      PayrollStore.showToast('No extracted days in preview to lock.', 'warning');
      return;
    }
    let lockedCount = 0;
    dates.forEach(dIso => {
      if (lockSingleDate(dIso)) lockedCount++;
    });
    renderPreviewUI();
    PayrollStore.showToast(`Locked ${lockedCount} day(s) into the payroll ledger.`, 'success');
  }

  /* --------------------------------------------------------------------------
   * 8. File Upload Handlers & Initialization
   * -------------------------------------------------------------------------- */
  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const fallbackDate = document.getElementById('importShiftDate')?.value || PayrollStore.getState().activeImportDate || PayrollStore.todayISO();
    let processed = 0;

    for (const file of files) {
      try {
        const lowerName = file.name.toLowerCase();
        if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
          const text = await file.text();
          const parsed = parsePilotCsv(text, fallbackDate);
          mergeRecordsIntoPreview(parsed);
          processed++;
        } else if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
          const buf = await file.arrayBuffer();
          const lines = await extractLinesFromPdf(buf);
          const parsed = parsePilotLines(lines, fallbackDate);
          mergeRecordsIntoPreview(parsed);
          processed++;
        } else {
          PayrollStore.showToast(`Skipped unsupported file: ${file.name}`, 'warning');
        }
      } catch (err) {
        console.error('Pilot POS import error:', err);
        PayrollStore.showToast(`Error reading ${file.name}: ${err.message || err}`, 'error');
      }
    }

    if (processed > 0) {
      PayrollStore.showToast(`Extracted Pilot POS punches from ${processed} file(s).`, 'success');
    }
  }

  function initPdfExtractor() {
    const dropZone = document.getElementById('posDropZone');
    const fileInput = document.getElementById('posFileInput');

    dropZone?.addEventListener('click', () => {
      if (fileInput) {
        fileInput.value = '';
        fileInput.click();
      }
    });

    fileInput?.addEventListener('change', e => handleFilesSelected(e.target.files));

    dropZone?.addEventListener('dragover', e => {
      e.preventDefault();
      dropZone.classList.add('bg-[#EDF3F8]', 'border-[#3D5973]');
    });

    dropZone?.addEventListener('dragleave', () => {
      dropZone.classList.remove('bg-[#EDF3F8]', 'border-[#3D5973]');
    });

    dropZone?.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('bg-[#EDF3F8]', 'border-[#3D5973]');
      if (e.dataTransfer && e.dataTransfer.files) {
        handleFilesSelected(e.dataTransfer.files);
      }
    });

    document.getElementById('importShiftDate')?.addEventListener('change', e => {
      if (!e.target.value) return;
      const state = PayrollStore.getState();
      state.activeImportDate = e.target.value;
      state.activeWeekStart = PayrollStore.getMondayOfWeek(e.target.value);
      state.activePayrollMonth = state.activeWeekStart.slice(0, 7);
      PayrollStore.saveState();
      renderPreviewUI();
    });

    document.getElementById('btnLockDay')?.addEventListener('click', handleLockCurrentDay);
    document.getElementById('btnLockAllDays')?.addEventListener('click', handleLockAllDays);

    document.getElementById('btnClearPreview')?.addEventListener('click', () => {
      const activeDate = PayrollStore.getState().activeImportDate;
      if (previewBuckets.has(activeDate)) {
        previewBuckets.delete(activeDate);
      } else {
        previewBuckets.clear();
      }
      renderPreviewUI();
      PayrollStore.showToast('Cleared day preview.', 'info');
    });

    window.addEventListener('importDateSelected', evt => {
      const d = evt && evt.detail && evt.detail.dateStr;
      if (d) {
        PayrollStore.getState().activeImportDate = d;
        renderPreviewUI();
      }
    });

    window.addEventListener('stateChanged', renderPreviewUI);

    renderPreviewUI();
  }

  const ExtractorApi = {
    extractLinesFromPdf,
    parsePilotLines,
    parsePilotCsv,
    evaluateEmployeeDayEntry,
    renderPreviewUI,
    openOverrideModal
  };

  global.PdfExtractor = ExtractorApi;
  global.PilotParser = ExtractorApi;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractor);
  } else {
    initPdfExtractor();
  }
})(window);
