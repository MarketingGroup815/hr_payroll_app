/* ============================================================================
 * pdf-extractor.js
 * Pilot POS Timesheet PDF & CSV Extractor, Punch Pair Validator,
 * NSO/NSI & 01:00 AM Rollover Engine, Break Shortfalls, Taxi & Day Locking
 * ============================================================================ */

(function (global) {
  'use strict';

  const SUMMARY_KEYWORDS = [
    'sub total',
    'subtotal',
    'grand total',
    'report total',
    'employee total',
    'department total',
    'total hours',
    'total worked',
    'total time',
    'totals :'
  ];

  const HEADER_NOISE_KEYWORDS = [
    'timesheet listing',
    'time sheet listing',
    'employee name',
    'time in',
    'time out',
    'printed on',
    ' page ',
    'department :',
    'job title',
    'selection :',
    'report period',
    'pilot software'
  ];

  const REJECT_NAME_WORDS = new Set([
    'total', 'totals', 'subtotal', 'summary', 'shift', 'shifts', 'break', 'breaks',
    'overtime', 'sunday', 'holiday', 'clock', 'hours', 'listing', 'report', 'date',
    'department', 'regular', 'normal', 'time', 'in', 'out', 'page', 'printed',
    'employee', 'staff', 'name', 'number', 'no', 'day', 'week', 'period', 'from', 'to'
  ]);

  const MONTH_MAP = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12'
  };

  /* --------------------------------------------------------------------------
   * 1. Time & Date Parsing Utilities
   * -------------------------------------------------------------------------- */
  function timeStrToMins(str) {
    const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 29 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function minsToHHMM(totalMins) {
    const mins = Math.max(0, Math.round(Number(totalMins) || 0));
    const hh = Math.floor(mins / 60);
    const mm = mins % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function minsToDecimalHours(totalMins) {
    const mins = Math.max(0, Math.round(Number(totalMins) || 0));
    return Math.round((mins / 60) * 100) / 100;
  }

  function extractDateFromLine(line) {
    const s = String(line || '');

    // Pattern 1: YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
    if (m) {
      return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    }

    // Pattern 2: DD/MM/YYYY or DD-MM-YYYY (South African standard)
    m = s.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
    if (m) {
      return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    }

    // Pattern 3: DD MMM YYYY or DD-MMM-YYYY (e.g., 08 Dec 2026)
    m = s.match(/\b(0?[1-9]|[12]\d|3[01])[\s-]+([A-Za-z]{3,9})[\s-]+(20\d{2})\b/);
    if (m) {
      const mon = MONTH_MAP[m[2].toLowerCase()];
      if (mon) {
        return `${m[3]}-${mon}-${String(m[1]).padStart(2, '0')}`;
      }
    }

    return null;
  }

  function isSummaryLine(line) {
    const lower = ` ${String(line || '').toLowerCase()} `;
    return SUMMARY_KEYWORDS.some(kw => lower.includes(kw));
  }

  function isHeaderNoiseLine(line, hasTimestamps) {
    if (hasTimestamps) return false;
    const lower = ` ${String(line || '').toLowerCase()} `;
    return HEADER_NOISE_KEYWORDS.some(kw => lower.includes(kw));
  }

  /* --------------------------------------------------------------------------
   * 2. PDF.js Coordinate Reconstruction (3.5pt Y-Tolerance) & CSV/TXT Reader
   * -------------------------------------------------------------------------- */
  async function extractLinesFromPdf(arrayBuffer) {
    if (!window.pdfjsLib) {
      throw new Error('PDF.js library failed to load. Check internet connection or upload CSV.');
    }
    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    const allLines = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rows = [];

      for (const item of textContent.items) {
        const str = String(item.str || '').trim();
        if (!str) continue;
        const x = item.transform[4];
        const y = item.transform[5];

        let matchedRow = null;
        for (let i = 0; i < rows.length; i++) {
          if (Math.abs(rows[i].y - y) <= 3.5) {
            matchedRow = rows[i];
            break;
          }
        }
        if (!matchedRow) {
          matchedRow = { y: y, cells: [] };
          rows.push(matchedRow);
        }
        matchedRow.cells.push({ x: x, text: str });
      }

      // Top-to-bottom (descending Y), then left-to-right (ascending X)
      rows.sort((a, b) => b.y - a.y);
      for (const row of rows) {
        row.cells.sort((a, b) => a.x - b.x);
        const joined = row.cells.map(c => c.text).join(' ').replace(/\s+/g, ' ').trim();
        if (joined) allLines.push(joined);
      }
    }

    return allLines;
  }

  function extractLinesFromCsvOrText(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(line => {
        // Replace CSV delimiters outside quotes with spaces for uniform token parsing
        return line.replace(/[,;\t]+/g, ' ').replace(/"/g, '').replace(/\s+/g, ' ').trim();
      })
      .filter(Boolean);
  }

  /* --------------------------------------------------------------------------
   * 3. Employee Identification & Roster Matching
   * -------------------------------------------------------------------------- */
  function normalizePersonName(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z\s'-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractEmployeeCandidate(line) {
    let cleaned = String(line || '');

    // Remove dates
    cleaned = cleaned.replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ');
    cleaned = cleaned.replace(/\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/g, ' ');
    cleaned = cleaned.replace(/\b\d{1,2}[\s-]+[A-Za-z]{3,9}[\s-]+20\d{2}\b/g, ' ');

    // Remove timestamps (HH:MM:SS or HH:MM)
    cleaned = cleaned.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');

    // Remove NSO / NSI tags and weekday names
    cleaned = cleaned.replace(/\b(NSO|NSI|MON|TUE|WED|THU|FRI|SAT|SUN|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\b/gi, ' ');

    // Remove standalone decimal numbers (e.g., 8.50, 0.00)
    cleaned = cleaned.replace(/\b\d+\.\d+\b/g, ' ');
    cleaned = cleaned.replace(/\s+/g, ' ').trim();

    if (!cleaned) return null;

    // Pattern A: Numbered header like "10 Anicia September" or "8 - Jan van Wyk" or "10: Anicia September"
    const numMatch = cleaned.match(/^(\d{1,4})\s*[-:.]?\s+([A-Za-z][A-Za-z\s'-]{2,})$/);
    if (numMatch) {
      const pilotNo = numMatch[1].trim();
      const rawName = numMatch[2].trim();
      const words = rawName.split(/\s+/).filter(Boolean);
      if (words.length >= 2 && words.length <= 5 && !words.some(w => REJECT_NAME_WORDS.has(w.toLowerCase()))) {
        return { pilotNumber: pilotNo, name: rawName };
      }
    }

    // Pattern B: Standalone 2- to 4-word SA name (supports "van Wyk", "van der Merwe", etc.)
    const plainMatch = cleaned.match(/^([A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){1,3})$/);
    if (plainMatch) {
      const rawName = plainMatch[1].trim();
      const words = rawName.split(/\s+/).filter(Boolean);
      if (words.length >= 2 && words.length <= 4 && !words.some(w => REJECT_NAME_WORDS.has(w.toLowerCase()))) {
        return { pilotNumber: '', name: rawName };
      }
    }

    return null;
  }

  function matchEmployeeToRoster(candidate, employees) {
    if (!candidate || !Array.isArray(employees) || employees.length === 0) return null;
    const candPilot = String(candidate.pilotNumber || '').trim();
    const candNorm = normalizePersonName(candidate.name);
    const candTokens = candNorm.split(' ').filter(Boolean);

    // 1. Exact Pilot Number + partial name confirmation (or unique Pilot Number)
    if (candPilot) {
      const pilotMatches = employees.filter(e => String(e.pilotNumber || '').trim() === candPilot);
      if (pilotMatches.length === 1) return pilotMatches[0];
      if (pilotMatches.length > 1) {
        const refined = pilotMatches.find(e => normalizePersonName(e.fullName) === candNorm);
        if (refined) return refined;
      }
    }

    // 2. Exact Full Name match (case-insensitive)
    const exactName = employees.find(e => normalizePersonName(e.fullName) === candNorm);
    if (exactName) return exactName;

    // 3. Reversed "Surname FirstName" or subset token overlap (e.g., first + last name)
    if (candTokens.length >= 2) {
      const first = candTokens[0];
      const last = candTokens[candTokens.length - 1];
      const tokenMatch = employees.find(e => {
        const empTokens = normalizePersonName(e.fullName).split(' ').filter(Boolean);
        if (empTokens.length < 2) return false;
        const empFirst = empTokens[0];
        const empLast = empTokens[empTokens.length - 1];
        return (empFirst === first && empLast === last) || (empFirst === last && empLast === first);
      });
      if (tokenMatch) return tokenMatch;
    }

    return null;
  }

  /* --------------------------------------------------------------------------
   * 4. Punch Line Parsing, Rollover, Micro-Punch Filter & Break Deductions
   * -------------------------------------------------------------------------- */
  function parsePunchTokensFromLine(line) {
    const upper = String(line || '').toUpperCase();
    const hasExplicitNso = /\bNSO\b/.test(upper);
    const hasExplicitNsi = /\bNSI\b/.test(upper);

    // Extract all HH:MM or HH:MM:SS tokens in left-to-right order
    const timeMatches = String(line || '').match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || [];
    const minsList = timeMatches.map(timeStrToMins).filter(v => v !== null);
    const strList = timeMatches.map(t => {
      const parts = t.split(':');
      return `${String(parseInt(parts[0], 10)).padStart(2, '0')}:${parts[1]}`;
    });

    if (minsList.length === 0 && !hasExplicitNso && !hasExplicitNsi) {
      return null; // Not a punch line
    }

    // Explicit NSI or NSO on the line immediately flags incomplete pair
    if (hasExplicitNsi || hasExplicitNso) {
      return {
        isPunchLine: true,
        nsoFlag: true,
        nsoReason: hasExplicitNsi ? 'NSI (Missing Clock-In)' : 'NSO (Missing Clock-Out)',
        segments: [],
        rawTokens: strList
      };
    }

    // Handle 3 timestamps on a single Pilot POS row: [TimeIn, TimeOut, PrintedDuration]
    let effectiveMins = [...minsList];
    let effectiveStrs = [...strList];

    if (effectiveMins.length === 3) {
      const diff = effectiveMins[1] >= effectiveMins[0]
        ? effectiveMins[1] - effectiveMins[0]
        : (effectiveMins[1] + 1440) - effectiveMins[0];
      if (Math.abs(diff - effectiveMins[2]) <= 2) {
        effectiveMins = [effectiveMins[0], effectiveMins[1]];
        effectiveStrs = [effectiveStrs[0], effectiveStrs[1]];
      }
    } else if (effectiveMins.length === 6) {
      const diff1 = effectiveMins[1] >= effectiveMins[0]
        ? effectiveMins[1] - effectiveMins[0]
        : (effectiveMins[1] + 1440) - effectiveMins[0];
      const diff2 = effectiveMins[4] >= effectiveMins[3]
        ? effectiveMins[4] - effectiveMins[3]
        : (effectiveMins[4] + 1440) - effectiveMins[3];
      if (Math.abs(diff1 - effectiveMins[2]) <= 2 && Math.abs(diff2 - effectiveMins[5]) <= 2) {
        effectiveMins = [effectiveMins[0], effectiveMins[1], effectiveMins[3], effectiveMins[4]];
        effectiveStrs = [effectiveStrs[0], effectiveStrs[1], effectiveStrs[3], effectiveStrs[4]];
      }
    }

    // Odd number of timestamps (e.g. 1 single punch or 3 non-duration punches) -> NSO
    if (effectiveMins.length % 2 !== 0) {
      return {
        isPunchLine: true,
        nsoFlag: true,
        nsoReason: 'NSO (Unpaired Punch)',
        segments: [],
        rawTokens: effectiveStrs
      };
    }

    const segments = [];
    for (let i = 0; i < effectiveMins.length; i += 2) {
      const inM = effectiveMins[i];
      const outM = effectiveMins[i + 1];
      const inS = effectiveStrs[i];
      const outS = effectiveStrs[i + 1];

      let adjOutM = outM;
      if (outM < inM) {
        // Post-midnight close: allow up to 01:00 AM (<= 60 mins)
        if (outM <= 60) {
          adjOutM = outM + 1440;
        } else {
          return {
            isPunchLine: true,
            nsoFlag: true,
            nsoReason: `NSO (Next-day logout ${outS} > 01:00 AM)`,
            segments: [],
            rawTokens: effectiveStrs
          };
        }
      }

      const duration = adjOutM - inM;
      segments.push({
        inMins: inM,
        outMins: adjOutM,
        inStr: inS,
        outStr: outS,
        durationMins: duration
      });
    }

    return {
      isPunchLine: true,
      nsoFlag: false,
      nsoReason: '',
      segments: segments,
      rawTokens: effectiveStrs
    };
  }

  function evaluateDailyShiftEntry(entry, employee) {
    const emp = employee || null;
    const taxiEligible = emp ? Boolean(emp.taxiEligible) : Boolean(entry.taxiEligible);

    // Check manual override first
    const overrideRaw = String(entry.overrideValue || '').trim();
    if (overrideRaw !== '') {
      const upperOv = overrideRaw.toUpperCase();
      if (upperOv === 'NSO' || upperOv === 'NSI' || upperOv === 'VOID') {
        return Object.assign({}, entry, {
          nsoFlag: true,
          nsoReason: `Manual ${upperOv}`,
          rawMins: 0,
          breakMins: 0,
          breakDeductedMins: 0,
          finalMins: 0,
          decimalHours: 0,
          taxi: false,
          taxiAmount: 0,
          over11Alert: false
        });
      }

      let overrideMins = null;
      if (/^\d{1,2}:\d{2}$/.test(overrideRaw)) {
        overrideMins = timeStrToMins(overrideRaw);
      } else if (!isNaN(parseFloat(overrideRaw))) {
        overrideMins = Math.round(parseFloat(overrideRaw) * 60);
      }

      if (overrideMins !== null && overrideMins >= 0) {
        const dec = minsToDecimalHours(overrideMins);
        const lastOut = entry.lastOutMins || 0;
        const autoTaxi = taxiEligible && overrideMins > 0 && lastOut > 1080;
        const useTaxi = typeof entry.manualTaxiOverride === 'boolean' ? entry.manualTaxiOverride : autoTaxi;
        return Object.assign({}, entry, {
          nsoFlag: false,
          nsoReason: '',
          finalMins: overrideMins,
          decimalHours: dec,
          taxi: useTaxi,
          taxiAmount: useTaxi ? 10 : 0,
          over11Alert: overrideMins > 660
        });
      }
    }

    // If NSO flagged from punch parsing
    if (entry.nsoFlag) {
      return Object.assign({}, entry, {
        rawMins: 0,
        breakMins: 0,
        breakDeductedMins: 0,
        finalMins: 0,
        decimalHours: 0,
        taxi: false,
        taxiAmount: 0,
        over11Alert: false
      });
    }

    // Filter out accidental micro-punches (< 5 minutes)
    const validSegments = (entry.segments || [])
      .filter(seg => seg.durationMins >= 5)
      .sort((a, b) => a.inMins - b.inMins);

    if (validSegments.length === 0) {
      return Object.assign({}, entry, {
        rawMins: 0,
        breakMins: 0,
        breakDeductedMins: 0,
        finalMins: 0,
        decimalHours: 0,
        taxi: false,
        taxiAmount: 0,
        over11Alert: false
      });
    }

    let rawMins = 0;
    let breakMins = 0;
    for (let i = 0; i < validSegments.length; i++) {
      rawMins += validSegments[i].durationMins;
      if (i > 0) {
        const gap = validSegments[i].inMins - validSegments[i - 1].outMins;
        if (gap > 0) breakMins += gap;
      }
    }

    // Break shortfall rule: 60m if > 10h (600m), 30m if >= 8h (480m), 0m under 8h
    let requiredBreakMins = 0;
    if (rawMins > 600) requiredBreakMins = 60;
    else if (rawMins >= 480) requiredBreakMins = 30;

    const breakDeductedMins = Math.max(0, requiredBreakMins - breakMins);
    const finalMins = Math.max(0, rawMins - breakDeductedMins);
    const decimalHours = minsToDecimalHours(finalMins);

    const lastOutMins = validSegments[validSegments.length - 1].outMins;
    const autoTaxi = taxiEligible && finalMins > 0 && lastOutMins > 1080;
    const useTaxi = typeof entry.manualTaxiOverride === 'boolean' ? entry.manualTaxiOverride : autoTaxi;

    return Object.assign({}, entry, {
      rawMins,
      breakMins,
      breakDeductedMins,
      finalMins,
      decimalHours,
      lastOutMins,
      taxi: useTaxi,
      taxiAmount: useTaxi ? 10 : 0,
      over11Alert: finalMins > 660
    });
  }

  /* --------------------------------------------------------------------------
   * 5. Full Report Line Grouping & Date Bucketing
   * -------------------------------------------------------------------------- */
  function parsePilotReportLines(lines, fallbackDateStr, employees) {
    const bucketsByDate = {};
    const unmatchedNames = new Set();
    let currentEmployee = null; // { pilotNumber, name, matchedEmp }
    let currentReportDate = fallbackDateStr;

    function ensureDailyRecord(dateStr, empCtx) {
      if (!bucketsByDate[dateStr]) bucketsByDate[dateStr] = {};
      const key = empCtx.matchedEmp
        ? `emp_${empCtx.matchedEmp.id}`
        : `raw_${normalizePersonName(empCtx.name)}_${empCtx.pilotNumber}`;

      if (!bucketsByDate[dateStr][key]) {
        bucketsByDate[dateStr][key] = {
          id: PayrollStore.generateId('shf'),
          dateStr: dateStr,
          employeeId: empCtx.matchedEmp ? empCtx.matchedEmp.id : null,
          pilotNumber: empCtx.matchedEmp ? empCtx.matchedEmp.pilotNumber : empCtx.pilotNumber,
          employeeName: empCtx.matchedEmp ? empCtx.matchedEmp.fullName : empCtx.name,
          dept: empCtx.matchedEmp ? empCtx.matchedEmp.dept : 'FOH',
          taxiEligible: empCtx.matchedEmp ? empCtx.matchedEmp.taxiEligible : false,
          unmatched: !empCtx.matchedEmp,
          segments: [],
          nsoFlag: false,
          nsoReason: '',
          rawTokens: [],
          overrideValue: '',
          manualTaxiOverride: null
        };
      }
      return bucketsByDate[dateStr][key];
    }

    for (const rawLine of lines) {
      const line = String(rawLine || '').trim();
      if (!line) continue;

      // Step 2: Filter summary/total noise BEFORE timestamp inspection
      if (isSummaryLine(line)) continue;

      const lineDate = extractDateFromLine(line);
      const punchResult = parsePunchTokensFromLine(line);
      const hasTimestamps = Boolean(punchResult);

      if (isHeaderNoiseLine(line, hasTimestamps)) {
        if (lineDate && !hasTimestamps) currentReportDate = lineDate;
        continue;
      }

      // Check if this line introduces or contains an employee name
      const empCandidate = extractEmployeeCandidate(line);
      if (empCandidate) {
        const matchedEmp = matchEmployeeToRoster(empCandidate, employees);
        currentEmployee = {
          pilotNumber: empCandidate.pilotNumber,
          name: empCandidate.name,
          matchedEmp: matchedEmp
        };
        if (!matchedEmp) {
          unmatchedNames.add(empCandidate.pilotNumber ? `#${empCandidate.pilotNumber} ${empCandidate.name}` : empCandidate.name);
        }
      }

      if (lineDate) {
        currentReportDate = lineDate;
      }

      if (punchResult && currentEmployee) {
        const targetDate = lineDate || currentReportDate || fallbackDateStr;
        const rec = ensureDailyRecord(targetDate, currentEmployee);

        if (punchResult.rawTokens && punchResult.rawTokens.length > 0) {
          rec.rawTokens.push(...punchResult.rawTokens);
        }

        if (punchResult.nsoFlag) {
          rec.nsoFlag = true;
          rec.nsoReason = punchResult.nsoReason || 'NSO';
        } else if (punchResult.segments && punchResult.segments.length > 0) {
          rec.segments.push(...punchResult.segments);
        }
      }
    }

    // Finalize evaluation for every date bucket
    const finalizedByDate = {};
    Object.keys(bucketsByDate).forEach(dateStr => {
      const map = bucketsByDate[dateStr];
      finalizedByDate[dateStr] = Object.values(map).map(rec => {
        const matchedEmp = rec.employeeId ? employees.find(e => e.id === rec.employeeId) : null;
        return evaluateDailyShiftEntry(rec, matchedEmp);
      });
    });

    return {
      byDate: finalizedByDate,
      unmatchedNames: Array.from(unmatchedNames)
    };
  }

  /* --------------------------------------------------------------------------
   * 6. Daily Shift Preview Table, Overrides & Locking UI
   * -------------------------------------------------------------------------- */
  function getSelectedImportDate() {
    const input = document.getElementById('importShiftDate');
    return (input && input.value) ? input.value : (PayrollStore.getState().activeImportDate || PayrollStore.todayISO());
  }

  function formatPunchesDisplay(entry) {
    if (entry.segments && entry.segments.length > 0) {
      return entry.segments
        .map(s => `${s.inStr}–${s.outStr}${s.durationMins < 5 ? ' (ignored <5m)' : ''}`)
        .join(', ');
    }
    if (entry.rawTokens && entry.rawTokens.length > 0) {
      return entry.rawTokens.join(' / ');
    }
    return '<span class="text-slate-400 italic">Manual entry</span>';
  }

  function renderDailyPreviewTable() {
    const tbody = document.getElementById('dailyPreviewTableBody');
    const summaryBadge = document.getElementById('importSummaryBadge');
    const btnLock = document.getElementById('btnLockShiftDay');
    const btnUnlock = document.getElementById('btnUnlockShiftDay');
    if (!tbody) return;

    const dateStr = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    const dayLog = store.dailyLogs[dateStr] || { dateStr, locked: false, entries: [] };
    const isLocked = Boolean(dayLog.locked);

    if (btnLock && btnUnlock) {
      btnLock.classList.toggle('hidden', isLocked);
      btnUnlock.classList.toggle('hidden', !isLocked);
    }

    // Re-evaluate against latest employee rates/taxi eligibility
    const entries = (dayLog.entries || []).map(entry => {
      const matchedEmp = entry.employeeId
        ? store.employees.find(e => e.id === entry.employeeId)
        : matchEmployeeToRoster({ pilotNumber: entry.pilotNumber, name: entry.employeeName }, store.employees);
      if (matchedEmp && !entry.employeeId) {
        entry.employeeId = matchedEmp.id;
        entry.employeeName = matchedEmp.fullName;
        entry.dept = matchedEmp.dept;
        entry.unmatched = false;
      }
      return evaluateDailyShiftEntry(entry, matchedEmp);
    });
    dayLog.entries = entries;

    const totalNetHours = entries.reduce((sum, e) => sum + (e.decimalHours || 0), 0);
    const nsoCount = entries.filter(e => e.nsoFlag).length;
    const taxiCount = entries.filter(e => e.taxi).length;

    if (summaryBadge) {
      const lockStatusHtml = isLocked
        ? `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold mr-2">🔒 LOCKED TO LEDGER</span>`
        : `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold mr-2">📝 DRAFT (UNLOCKED)</span>`;
      summaryBadge.innerHTML = `${lockStatusHtml} <strong>${dateStr}</strong> &bull; ${entries.length} shifts &bull; <strong>${totalNetHours.toFixed(2)} hrs</strong> &bull; ${taxiCount} taxi allowances${nsoCount > 0 ? ` &bull; <span class="text-rose-600 font-bold">${nsoCount} NSO</span>` : ''}`;
    }

    if (entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="px-4 py-8 text-center text-slate-400">No shifts recorded for <strong>${PayrollStore.escapeHtml(dateStr)}</strong>. Upload a Pilot POS PDF/CSV or click <strong>+ Add Manual Shift</strong>.</td></tr>`;
      return;
    }

    const activeEmpsSorted = [...store.employees]
      .filter(e => e.status === 'ACTIVE')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    tbody.innerHTML = entries.map((entry, idx) => {
      const empCellHtml = entry.employeeId
        ? `<div class="font-semibold text-slate-900">${PayrollStore.escapeHtml(entry.employeeName)}</div>`
        : `<select data-bind-emp-idx="${idx}" ${isLocked ? 'disabled' : ''} class="border border-amber-400 bg-amber-50 rounded px-2 py-1 text-xs font-medium w-44">
             <option value="">⚠️ Unmatched: ${PayrollStore.escapeHtml(entry.employeeName)}</option>
             ${activeEmpsSorted.map(e => `<option value="${PayrollStore.escapeHtml(e.id)}">${PayrollStore.escapeHtml(e.fullName)}</option>`).join('')}
           </select>`;

      const flags = [];
      if (entry.nsoFlag) {
        flags.push(`<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-xs">${PayrollStore.escapeHtml(entry.nsoReason || 'NSO')}</span>`);
      }
      if (entry.over11Alert) {
        flags.push(`<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-xs">&gt;11h BCEA</span>`);
      }
      if (entry.breakDeductedMins > 0) {
        flags.push(`<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">-${entry.breakDeductedMins}m brk</span>`);
      }
      if (flags.length === 0) {
        flags.push(`<span class="text-emerald-700 font-medium text-xs">OK</span>`);
      }

      return `
        <tr class="${entry.nsoFlag ? 'bg-rose-50/50' : 'hover:bg-slate-50'}">
          <td class="px-3 py-2">${empCellHtml}</td>
          <td class="px-3 py-2 text-xs font-semibold text-slate-600">${PayrollStore.escapeHtml(entry.dept || 'FOH')}</td>
          <td class="px-3 py-2 font-mono text-xs text-slate-700">${formatPunchesDisplay(entry)}</td>
          <td class="px-3 py-2 text-right font-mono text-xs text-slate-600">${minsToHHMM(entry.rawMins)}</td>
          <td class="px-3 py-2 text-right font-mono text-xs text-slate-600">${entry.breakDeductedMins > 0 ? '-' + entry.breakDeductedMins + 'm' : '0m'}</td>
          <td class="px-3 py-2 text-right font-bold ${entry.nsoFlag ? 'text-rose-600' : 'text-slate-900'}">
            ${minsToHHMM(entry.finalMins)} <span class="text-[11px] font-normal text-slate-500">(${(entry.decimalHours || 0).toFixed(2)})</span>
          </td>
          <td class="px-3 py-2 text-center">
            <input type="checkbox" data-taxi-idx="${idx}" ${entry.taxi ? 'checked' : ''} ${isLocked ? 'disabled' : ''} class="rounded text-indigo-600" />
          </td>
          <td class="px-3 py-2">
            <input type="text" data-override-idx="${idx}" value="${PayrollStore.escapeHtml(entry.overrideValue || '')}" ${isLocked ? 'disabled' : ''} placeholder="e.g. 08:30 or NSO" class="w-28 border border-slate-300 rounded px-2 py-1 text-xs font-mono focus:ring-1 focus:ring-slate-900" />
          </td>
          <td class="px-3 py-2 space-x-1">${flags.join(' ')}</td>
          <td class="px-3 py-2 text-center">
            ${isLocked
              ? '<span class="text-xs text-slate-400">Locked</span>'
              : `<button type="button" data-del-shift-idx="${idx}" class="px-2 py-1 text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 rounded">Del</button>`}
          </td>
        </tr>
      `;
    }).join('');

    // Bind row events
    tbody.querySelectorAll('[data-bind-emp-idx]').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.getAttribute('data-bind-emp-idx'), 10);
        const empId = sel.value;
        const emp = store.employees.find(e => e.id === empId);
        if (!emp || !dayLog.entries[idx]) return;
        dayLog.entries[idx].employeeId = emp.id;
        dayLog.entries[idx].employeeName = emp.fullName;
        dayLog.entries[idx].dept = emp.dept;
        dayLog.entries[idx].taxiEligible = emp.taxiEligible;
        dayLog.entries[idx].unmatched = false;
        dayLog.entries[idx] = evaluateDailyShiftEntry(dayLog.entries[idx], emp);
        store.dailyLogs[dateStr] = dayLog;
        PayrollStore.saveState();
      });
    });

    tbody.querySelectorAll('[data-taxi-idx]').forEach(chk => {
      chk.addEventListener('change', () => {
        const idx = parseInt(chk.getAttribute('data-taxi-idx'), 10);
        if (!dayLog.entries[idx]) return;
        dayLog.entries[idx].manualTaxiOverride = chk.checked;
        const emp = store.employees.find(e => e.id === dayLog.entries[idx].employeeId);
        dayLog.entries[idx] = evaluateDailyShiftEntry(dayLog.entries[idx], emp);
        store.dailyLogs[dateStr] = dayLog;
        PayrollStore.saveState();
      });
    });

    tbody.querySelectorAll('[data-override-idx]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.getAttribute('data-override-idx'), 10);
        if (!dayLog.entries[idx]) return;
        dayLog.entries[idx].overrideValue = inp.value.trim();
        const emp = store.employees.find(e => e.id === dayLog.entries[idx].employeeId);
        dayLog.entries[idx] = evaluateDailyShiftEntry(dayLog.entries[idx], emp);
        store.dailyLogs[dateStr] = dayLog;
        PayrollStore.saveState();
      });
    });

    tbody.querySelectorAll('[data-del-shift-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-shift-idx'), 10);
        dayLog.entries.splice(idx, 1);
        store.dailyLogs[dateStr] = dayLog;
        PayrollStore.saveState();
      });
    });
  }

  async function handleExtractPilotFile() {
    const fileInput = document.getElementById('pilotFileInput');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) {
      PayrollStore.showToast('Choose a Pilot POS PDF or CSV file first.', 'warning');
      return;
    }

    const fallbackDate = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    const unmatchedBox = document.getElementById('importUnmatchedBox');
    if (unmatchedBox) {
      unmatchedBox.classList.add('hidden');
      unmatchedBox.innerHTML = '';
    }

    try {
      let lines = [];
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const buf = await file.arrayBuffer();
        lines = await extractLinesFromPdf(buf);
      } else {
        const txt = await file.text();
        lines = extractLinesFromCsvOrText(txt);
      }

      const parsed = parsePilotReportLines(lines, fallbackDate, store.employees);
      const datesFound = Object.keys(parsed.byDate).sort();

      if (datesFound.length === 0) {
        PayrollStore.showToast('No shift punches could be extracted from that file.', 'warning');
        return;
      }

      let skippedLocked = 0;
      let loadedDates = 0;

      datesFound.forEach(dStr => {
        const existing = store.dailyLogs[dStr];
        if (existing && existing.locked) {
          skippedLocked++;
          return;
        }
        store.dailyLogs[dStr] = {
          dateStr: dStr,
          locked: false,
          lockedAt: null,
          entries: parsed.byDate[dStr]
        };
        loadedDates++;
      });

      // Switch preview to the first imported date
      const firstDate = datesFound[0];
      const dateInput = document.getElementById('importShiftDate');
      if (dateInput) dateInput.value = firstDate;
      PayrollStore.getState().activeImportDate = firstDate;

      if (parsed.unmatchedNames.length > 0 && unmatchedBox) {
        unmatchedBox.classList.remove('hidden');
        unmatchedBox.innerHTML = `<strong>Unmatched POS Names:</strong> ${PayrollStore.escapeHtml(parsed.unmatchedNames.join(', '))}. Map them using the dropdown in the table below or add them in Tab 3 (Staff Vault).`;
      }

      PayrollStore.saveState();
      const msg = skippedLocked > 0
        ? `Extracted ${loadedDates} day(s). Skipped ${skippedLocked} already-locked day(s).`
        : `Extracted ${loadedDates} day(s) of Pilot POS shifts.`;
      PayrollStore.showToast(msg, 'success');
    } catch (err) {
      console.error('Pilot POS extraction error:', err);
      PayrollStore.showToast('Extraction failed: ' + err.message, 'error');
    }
  }

  function handleAddManualShiftRow() {
    const dateStr = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    const dayLog = store.dailyLogs[dateStr] || { dateStr, locked: false, entries: [] };

    if (dayLog.locked) {
      PayrollStore.showToast('Unlock the day first before adding a manual shift.', 'warning');
      return;
    }

    const firstActive = store.employees.find(e => e.status === 'ACTIVE');
    const newEntry = evaluateDailyShiftEntry({
      id: PayrollStore.generateId('shf'),
      dateStr: dateStr,
      employeeId: firstActive ? firstActive.id : null,
      pilotNumber: firstActive ? firstActive.pilotNumber : '',
      employeeName: firstActive ? firstActive.fullName : 'Select Staff',
      dept: firstActive ? firstActive.dept : 'FOH',
      taxiEligible: firstActive ? firstActive.taxiEligible : false,
      unmatched: !firstActive,
      segments: [],
      nsoFlag: false,
      nsoReason: '',
      rawTokens: [],
      overrideValue: '08:00',
      manualTaxiOverride: null
    }, firstActive);

    dayLog.entries.push(newEntry);
    store.dailyLogs[dateStr] = dayLog;
    PayrollStore.saveState();
  }

  function handleSaveDailyDraft() {
    const dateStr = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    if (!store.dailyLogs[dateStr]) {
      store.dailyLogs[dateStr] = { dateStr, locked: false, entries: [] };
    }
    PayrollStore.saveState();
    PayrollStore.showToast(`Draft saved for ${dateStr}.`, 'success');
  }

  function handleLockShiftDay() {
    const dateStr = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    const dayLog = store.dailyLogs[dateStr];
    if (!dayLog || !Array.isArray(dayLog.entries) || dayLog.entries.length === 0) {
      PayrollStore.showToast('Cannot lock an empty day. Extract or add shifts first.', 'warning');
      return;
    }

    const unresolvedNso = dayLog.entries.filter(e => e.nsoFlag).length;
    if (unresolvedNso > 0) {
      if (!confirm(`${unresolvedNso} shift(s) still have unresolved NSO flags (0:00 hrs). Lock this day to the weekly ledger anyway?`)) {
        return;
      }
    }

    dayLog.locked = true;
    dayLog.lockedAt = new Date().toISOString();
    store.dailyLogs[dateStr] = dayLog;

    // Align active week to the locked date's Monday so Tab 2 immediately reflects it
    PayrollStore.getState().activeWeekStart = PayrollStore.getMondayOfWeek(dateStr);
    PayrollStore.saveState();
    PayrollStore.emitDayLocked(dateStr, true);
    PayrollStore.showToast(`Locked ${dateStr} to the Weekly Timesheet Ledger.`, 'success');
  }

  function handleUnlockShiftDay() {
    const dateStr = getSelectedImportDate();
    const store = PayrollStore.getActiveStore();
    const dayLog = store.dailyLogs[dateStr];
    if (!dayLog) return;
    dayLog.locked = false;
    dayLog.lockedAt = null;
    PayrollStore.saveState();
    PayrollStore.emitDayLocked(dateStr, false);
    PayrollStore.showToast(`Unlocked ${dateStr} for editing.`, 'info');
  }

  function initPdfExtractorBindings() {
    const dateInput = document.getElementById('importShiftDate');
    if (dateInput) {
      dateInput.value = PayrollStore.getState().activeImportDate || PayrollStore.todayISO();
      dateInput.addEventListener('change', () => {
        if (!dateInput.value) return;
        PayrollStore.emitImportDateSelected(dateInput.value);
        renderDailyPreviewTable();
      });
    }

    document.getElementById('btnParsePilotFile')?.addEventListener('click', handleExtractPilotFile);
    document.getElementById('btnAddManualShiftRow')?.addEventListener('click', handleAddManualShiftRow);
    document.getElementById('btnSaveDailyDraft')?.addEventListener('click', handleSaveDailyDraft);
    document.getElementById('btnLockShiftDay')?.addEventListener('click', handleLockShiftDay);
    document.getElementById('btnUnlockShiftDay')?.addEventListener('click', handleUnlockShiftDay);

    window.addEventListener('stateChanged', renderDailyPreviewTable);
    window.addEventListener('importDateSelected', (e) => {
      if (dateInput && e.detail && e.detail.dateStr) {
        dateInput.value = e.detail.dateStr;
      }
      renderDailyPreviewTable();
    });

    renderDailyPreviewTable();
  }

  global.PilotExtractor = {
    extractLinesFromPdf,
    extractLinesFromCsvOrText,
    parsePilotReportLines,
    evaluateDailyShiftEntry,
    minsToHHMM,
    minsToDecimalHours,
    renderDailyPreviewTable
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfExtractorBindings);
  } else {
    initPdfExtractorBindings();
  }
})(window);
