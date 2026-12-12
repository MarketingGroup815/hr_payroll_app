/* ============================================================================
   FILE 3 OF 6 (UPDATED): pdf-extractor.js
   Pilot POS PDF & CSV Timesheet Ingestion, Coordinate Line Reconstruction,
   Summary-Row NSO Guard, 2–4 Word Employee Name Matching, Micro-Punch (<5m)
   Filter, Next-Day >01:00 AM NSO Void, Break Top-Up Engine, Night Shift (>18:00),
   & One-Click Batch Lock All Extracted Days
   ============================================================================ */
(function () {
  'use strict';

  // Current un-locked preview batch grouped by dateStr: { '2026-12-01': [ rowObj, ... ] }
  var previewByDate = {};
  var previewMode = 'NONE'; // 'NONE' | 'UNSAVED_PREVIEW' | 'LOCKED_VIEW'

  // ==========================================================================
  // TIME FORMATTING & CONVERSION HELPERS (Exact Integer Minutes -> HH:MM / Dec)
  // ==========================================================================
  function pad2(n) {
    return String(Math.max(0, Math.floor(n))).padStart(2, '0');
  }

  function minsToHHMM(totalMins) {
    var m = Math.max(0, Math.round(Number(totalMins) || 0));
    var hrs = Math.floor(m / 60);
    var rem = m % 60;
    return hrs + ':' + pad2(rem);
  }

  // Base-100 decimal hours for payroll multiplication (e.g. 12h 47m -> 12.78)
  function minsToDecimalHours(totalMins) {
    var m = Math.max(0, Math.round(Number(totalMins) || 0));
    return Number((m / 60).toFixed(2));
  }

  // Exact Base-100 float (4 decimals) for internal wage math before final rounding
  function minsToExactDecimal(totalMins) {
    var m = Math.max(0, Math.round(Number(totalMins) || 0));
    return m / 60;
  }

  // Parse "HH:MM" or "HH:MM:SS" into minutes from midnight (0..1439)
  function parseClockToMins(timeStr) {
    if (!timeStr) return null;
    var m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    var hh = parseInt(m[1], 10);
    var mm = parseInt(m[2], 10);
    if (hh > 23 || mm > 59) return null;
    return hh * 60 + mm;
  }

  // Normalize various date strings ("01/12/2026", "2026-12-01", "01-12-2026", "01 Dec 2026") to YYYY-MM-DD
  function normalizeDateToken(raw) {
    if (!raw) return null;
    var s = String(raw).trim();

    // YYYY-MM-DD or YYYY/MM/DD
    var iso = s.match(/\b(20\d{2})[-\/](\d{1,2})[-\/](\d{1,2})\b/);
    if (iso) {
      return iso[1] + '-' + pad2(parseInt(iso[2], 10)) + '-' + pad2(parseInt(iso[3], 10));
    }

    // DD/MM/YYYY or DD-MM-YYYY
    var dmy = s.match(/\b(\d{1,2})[-\/](\d{1,2})[-\/](20\d{2})\b/);
    if (dmy) {
      var d = parseInt(dmy[1], 10);
      var m = parseInt(dmy[2], 10);
      var y = parseInt(dmy[3], 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return y + '-' + pad2(m) + '-' + pad2(d);
      }
    }

    // DD Mon YYYY (e.g., 01 Dec 2026)
    var monMap = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
    };
    var textDate = s.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d{2})\b/i);
    if (textDate) {
      var mCode = monMap[textDate[2].slice(0, 3).toLowerCase()];
      if (mCode) {
        return textDate[3] + '-' + mCode + '-' + pad2(parseInt(textDate[1], 10));
      }
    }

    return null;
  }

  // ==========================================================================
  // CORE SHIFT CALCULATION ENGINE (Applies All Confirmed Hospitality Rules)
  // ==========================================================================
  function evaluateEmployeeDayPunches(rawPairs, empObj, fallbackPilotNum, fallbackPdfName) {
    var auditNotes = [];
    var validSegments = [];
    var nsoFlag = false;
    var nsiFlag = false;
    var ignoredMicroCount = 0;

    (rawPairs || []).forEach(function (pair) {
      var inStr = (pair.inStr || '').trim();
      var outStr = (pair.outStr || '').trim();

      if (!inStr && outStr) {
        nsiFlag = true;
        auditNotes.push('NSI (Missing clock-in)');
        return;
      }

      if (inStr && (!outStr || /^(nso|open|\?\?|--)$/i.test(outStr))) {
        nsoFlag = true;
        auditNotes.push('NSO (Missing clock-out)');
        return;
      }

      var inMins = parseClockToMins(inStr);
      var outMins = parseClockToMins(outStr);

      if (inMins === null || outMins === null) {
        nsoFlag = true;
        auditNotes.push('Unreadable punch (' + inStr + ' - ' + outStr + ')');
        return;
      }

      var adjustedOutMins = outMins;
      // Next-day rollover check (e.g. In 17:00, Out 00:35 vs Out 02:15)
      if (outMins < inMins) {
        if (pair.outDateStr && pair.inDateStr && pair.outDateStr > pair.inDateStr) {
          var dayDiff = Math.round((HRPApp.parseISODate(pair.outDateStr) - HRPApp.parseISODate(pair.inDateStr)) / 86400000);
          if (dayDiff > 1) {
            nsoFlag = true;
            auditNotes.push('NSO (Clock-out ' + dayDiff + ' days later)');
            return;
          }
        }
        // Strictly after 01:00 AM next day (outMins > 60) voids the shift to NSO
        if (outMins > 60) {
          nsoFlag = true;
          auditNotes.push('NSO (Next-day logout ' + outStr + ' > 01:00 AM)');
          return;
        }
        adjustedOutMins = outMins + 1440; // Valid post-midnight close up to 01:00 AM
      }

      var dur = adjustedOutMins - inMins;

      // Ignore accidental micro-punches (< 5 minutes)
      if (dur < 5) {
        ignoredMicroCount++;
        return;
      }

      validSegments.push({
        inStr: inStr,
        outStr: outStr,
        inMins: inMins,
        outMins: adjustedOutMins,
        durationMins: dur
      });
    });

    if (ignoredMicroCount > 0) {
      auditNotes.push('Ignored ' + ignoredMicroCount + ' punch(es) < 5m');
    }

    validSegments.sort(function (a, b) { return a.inMins - b.inMins; });

    // If any NSO/NSI occurred on the shift, entire day voids to 0:00 until manager overrides
    if (nsoFlag || nsiFlag || validSegments.length === 0) {
      if (!nsoFlag && !nsiFlag && validSegments.length === 0) {
        auditNotes.push('No valid punches >= 5m');
      }
      return {
        empId: empObj ? empObj.id : '',
        pilotNumber: fallbackPilotNum || (empObj ? empObj.pilotNumber : ''),
        pdfName: fallbackPdfName || (empObj ? empObj.fullName : 'Unknown'),
        punches: validSegments,
        rawMins: 0,
        breakMins: 0,
        breakDedMins: 0,
        finalMins: 0,
        finalDec: 0,
        lateShift: false,
        taxiPaid: false,
        nsoFlag: true,
        manualOverride: false,
        auditNotes: auditNotes
      };
    }

    // Sum raw working minutes and clocked break gaps between valid segments
    var rawMins = 0;
    var breakMins = 0;
    for (var i = 0; i < validSegments.length; i++) {
      rawMins += validSegments[i].durationMins;
      if (i > 0) {
        var gap = validSegments[i].inMins - validSegments[i - 1].outMins;
        if (gap > 0) breakMins += gap;
      }
    }

    // Break top-up deduction rule:
    // > 10 hours (600 mins) -> 60 mins required break
    // 8 to 10 hours (480..600 mins) -> 30 mins required break
    // < 8 hours (< 480 mins) -> 0 mins required break
    var requiredBreakMins = 0;
    if (rawMins > 600) {
      requiredBreakMins = 60;
    } else if (rawMins >= 480) {
      requiredBreakMins = 30;
    }

    var breakDedMins = Math.max(0, requiredBreakMins - breakMins);
    if (breakDedMins > 0) {
      auditNotes.push('Break shortfall: -' + breakDedMins + 'm (req ' + requiredBreakMins + 'm, took ' + breakMins + 'm)');
    } else if (requiredBreakMins > 0 && breakMins >= requiredBreakMins) {
      auditNotes.push('Break OK (' + breakMins + 'm taken)');
    }

    var finalMins = Math.max(0, rawMins - breakDedMins);

    if (finalMins > 11 * 60) {
      auditNotes.push('BCEA Alert: > 11.00h shift');
    }

    // Night shift / Taxi allowance rule:
    // Any eligible staff member clocking out strictly after 18:00 (outMins > 1080) gets Night Shift Allowance
    var lastSeg = validSegments[validSegments.length - 1];
    var clockedOutAfter1800 = lastSeg.outMins > (18 * 60);
    var eligibleForTaxi = empObj ? Boolean(empObj.taxiEligible) : true;
    var taxiPaid = clockedOutAfter1800 && eligibleForTaxi;

    if (clockedOutAfter1800) {
      auditNotes.push(eligibleForTaxi ? 'Out >18:00 (' + lastSeg.outStr + ') → R10 Taxi' : 'Out >18:00 (Taxi disabled on profile)');
    }

    return {
      empId: empObj ? empObj.id : '',
      pilotNumber: fallbackPilotNum || (empObj ? empObj.pilotNumber : ''),
      pdfName: fallbackPdfName || (empObj ? empObj.fullName : 'Unknown'),
      punches: validSegments,
      rawMins: rawMins,
      breakMins: breakMins,
      breakDedMins: breakDedMins,
      finalMins: finalMins,
      finalDec: minsToDecimalHours(finalMins),
      lateShift: clockedOutAfter1800,
      taxiPaid: taxiPaid,
      nsoFlag: false,
      manualOverride: false,
      auditNotes: auditNotes
    };
  }

  // ==========================================================================
  // PILOT POS PDF COORDINATE LINE RECONSTRUCTOR & PARSER
  // ==========================================================================
  async function extractLinesFromPDF(file) {
    if (!window.pdfjsLib) {
      throw new Error('PDF.js library did not load. Check internet connection for CDN scripts.');
    }
    var arrayBuffer = await file.arrayBuffer();
    var pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    var allLines = [];

    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var textContent = await page.getTextContent();
      var items = textContent.items || [];

      // Group text fragments into horizontal rows by Y coordinate (tolerance 3.5pt)
      var rows = [];
      items.forEach(function (item) {
        var str = (item.str || '').trim();
        if (!str) return;
        var x = item.transform ? item.transform[4] : 0;
        var y = item.transform ? item.transform[5] : 0;

        var matchedRow = null;
        for (var r = 0; r < rows.length; r++) {
          if (Math.abs(rows[r].y - y) <= 3.5) {
            matchedRow = rows[r];
            break;
          }
        }
        if (!matchedRow) {
          matchedRow = { y: y, cells: [] };
          rows.push(matchedRow);
        }
        matchedRow.cells.push({ x: x, text: str });
      });

      // Sort top-to-bottom (descending PDF Y), then left-to-right (ascending X)
      rows.sort(function (a, b) { return b.y - a.y; });
      rows.forEach(function (row) {
        row.cells.sort(function (a, b) { return a.x - b.x; });
        var joined = row.cells.map(function (c) { return c.text; }).join(' ');
        allLines.push({
          page: p,
          text: joined,
          cells: row.cells
        });
      });
    }

    return allLines;
  }

  function isNoiseHeaderLine(lineText) {
    var lower = lineText.toLowerCase().trim();
    if (!lower) return true;

    // Summary & total rows ALWAYS carry a single HH:MM duration (e.g. "Sub Total 09:30");
    // filter them unconditionally so they never trigger false NSO single-timestamp flags.
    var summaryTotalPhrases = [
      'sub total',
      'subtotal',
      'grand total',
      'report total',
      'employee total',
      'department total',
      'total hours',
      'total worked',
      'total time'
    ];
    for (var s = 0; s < summaryTotalPhrases.length; s++) {
      if (lower.indexOf(summaryTotalPhrases[s]) !== -1) {
        return true;
      }
    }

    // Header / metadata labels without punch timestamps
    var headerNoisePhrases = [
      'timesheet listing',
      'employee name',
      'time in',
      'time out',
      'printed on',
      'page ',
      'sabino canyon',
      'department :',
      'job title'
    ];
    for (var i = 0; i < headerNoisePhrases.length; i++) {
      if (lower.indexOf(headerNoisePhrases[i]) !== -1 && !/\b\d{1,2}:\d{2}\b/.test(lower)) {
        return true;
      }
    }
    return false;
  }

  function isLikelyEmployeeName(cleanedText) {
    if (!cleanedText || cleanedText.length > 55) return false;
    // Allow 2 to 4 name tokens (e.g. "Anicia September", "Jan van Wyk", "Pieter van der Merwe")
    if (!/^[A-Za-z][A-Za-z'.,-]+(?:\s+[A-Za-z][A-Za-z'.,-]+){1,3}$/.test(cleanedText)) {
      return false;
    }
    // Reject non-name report labels
    if (/\b(?:total|summary|shift|break|date|time|hours|normal|overtime|sunday|holiday|report|page)\b/i.test(cleanedText)) {
      return false;
    }
    return true;
  }

  function parsePilotLinesToBuckets(lines, defaultShiftDate) {
    var store = HRPApp.getActiveStore();
    var detectedReportDate = null;

    // First scan top lines for a report-level date if user hasn't locked a specific date
    for (var h = 0; h < Math.min(lines.length, 25); h++) {
      var foundHeaderDate = normalizeDateToken(lines[h].text);
      if (foundHeaderDate) {
        detectedReportDate = foundHeaderDate;
        break;
      }
    }

    // Group punches by [dateStr + '__' + empKey]
    var grouped = {};
    var currentEmp = null;
    var currentDate = defaultShiftDate || detectedReportDate || '2026-12-01';

    lines.forEach(function (lineObj) {
      var text = lineObj.text.trim();
      if (!text || isNoiseHeaderLine(text)) return;

      // Check if line carries an explicit date
      var lineDate = normalizeDateToken(text);
      if (lineDate) {
        currentDate = lineDate;
      }

      // Extract all HH:MM or HH:MM:SS timestamps on this line
      var timeMatches = text.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || [];
      var hasNSO = /\bNSO\b/i.test(text);
      var hasNSI = /\bNSI\b/i.test(text);

      // Remove dates, timestamps, NSO/NSI, and decimal durations (e.g., 11.35) to inspect employee identifier text
      var cleanedText = text
        .replace(/\b20\d{2}[-\/]\d{1,2}[-\/]\d{1,2}\b/g, ' ')
        .replace(/\b\d{1,2}[-\/]\d{1,2}[-\/]20\d{2}\b/g, ' ')
        .replace(/\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2}\b/gi, ' ')
        .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
        .replace(/\b(?:NSO|NSI|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/gi, ' ')
        .replace(/\b\d+\.\d{2}\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      // Detect Employee Header or Inline Employee + Punches: e.g. "10 Anicia September" or "8 - Jan van Wyk"
      var empHeaderMatch = cleanedText.match(/^(\d{1,4})\s*[-–:]?\s*([A-Za-z][A-Za-z\s'.,-]{1,50})$/);
      var pureNameMatch = !empHeaderMatch && isLikelyEmployeeName(cleanedText);

      if (empHeaderMatch) {
        currentEmp = {
          pilotNumber: empHeaderMatch[1].trim(),
          pdfName: empHeaderMatch[2].replace(/[-–:]+$/, '').trim()
        };
      } else if (pureNameMatch) {
        currentEmp = {
          pilotNumber: '',
          pdfName: cleanedText.trim()
        };
      }

      // If this line has clock punches (or NSO/NSI) and we have an active employee context, extract punch pairs
      if ((timeMatches.length > 0 || hasNSO || hasNSI) && currentEmp) {
        var bucketKey = currentDate + '__' + (currentEmp.pilotNumber || currentEmp.pdfName.toLowerCase());
        if (!grouped[bucketKey]) {
          grouped[bucketKey] = {
            dateStr: currentDate,
            pilotNumber: currentEmp.pilotNumber,
            pdfName: currentEmp.pdfName,
            pairs: []
          };
        }

        // Pilot POS lines typically list: [Time In] [Time Out] [Optional Duration HH:MM]
        // If 3 timestamps exist on a single punch line, the 3rd is Pilot's printed duration; take pairs of In/Out
        if (hasNSI && timeMatches.length >= 1) {
          grouped[bucketKey].pairs.push({ inStr: '', outStr: timeMatches[0], inDateStr: currentDate, outDateStr: currentDate });
        } else if (hasNSO && timeMatches.length >= 1) {
          grouped[bucketKey].pairs.push({ inStr: timeMatches[0], outStr: 'NSO', inDateStr: currentDate, outDateStr: currentDate });
        } else if (timeMatches.length === 1) {
          // Single timestamp without NSO label -> missing clock-out (NSO)
          grouped[bucketKey].pairs.push({ inStr: timeMatches[0], outStr: 'NSO', inDateStr: currentDate, outDateStr: currentDate });
        } else if (timeMatches.length === 2 || timeMatches.length === 3) {
          // 2 timestamps = In & Out; 3 timestamps = In, Out, and printed Shift Total
          grouped[bucketKey].pairs.push({
            inStr: timeMatches[0],
            outStr: timeMatches[1],
            inDateStr: currentDate,
            outDateStr: currentDate
          });
        } else if (timeMatches.length >= 4) {
          // Multiple punch pairs printed horizontally on one row
          for (var t = 0; t + 1 < timeMatches.length; t += 2) {
            grouped[bucketKey].pairs.push({
              inStr: timeMatches[t],
              outStr: timeMatches[t + 1],
              inDateStr: currentDate,
              outDateStr: currentDate
            });
          }
        }
      }
    });

    // Evaluate rules for every employee-date group
    var resultsByDate = {};
    Object.keys(grouped).forEach(function (k) {
      var item = grouped[k];
      var empObj = HRPApp.matchEmployee(store, item.pilotNumber, item.pdfName);
      var evaluated = evaluateEmployeeDayPunches(item.pairs, empObj, item.pilotNumber, item.pdfName);
      if (!resultsByDate[item.dateStr]) resultsByDate[item.dateStr] = [];
      resultsByDate[item.dateStr].push(evaluated);
    });

    return {
      resultsByDate: resultsByDate,
      detectedReportDate: detectedReportDate
    };
  }

  // ==========================================================================
  // CSV TIMESHEET PARSER (Optional Fallback for Pilot CSV Exports)
  // ==========================================================================
  function parseCSVTimesheet(csvText, defaultShiftDate) {
    var lines = String(csvText || '').split(/\r?\n/).filter(function (l) { return l.trim().length > 0; });
    var pseudoLines = lines.map(function (l) {
      return { page: 1, text: l.split(',').map(function (c) { return c.replace(/^"|"$/g, '').trim(); }).join(' '), cells: [] };
    });
    return parsePilotLinesToBuckets(pseudoLines, defaultShiftDate);
  }

  // ==========================================================================
  // FILE INGESTION ENTRY POINT (Handles Single or Multiple PDFs/CSVs)
  // ==========================================================================
  async function handleUploadedFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    var shiftInput = document.getElementById('importShiftDate');
    var targetDate = (shiftInput && shiftInput.value) ? shiftInput.value : HRPApp.state.activeWeekStart;

    var mergedByDate = {};
    var firstDetectedDate = null;

    try {
      for (var i = 0; i < fileList.length; i++) {
        var file = fileList[i];
        var parsed;
        if (file.name.toLowerCase().endsWith('.csv')) {
          var txt = await file.text();
          parsed = parseCSVTimesheet(txt, targetDate);
        } else {
          var pdfLines = await extractLinesFromPDF(file);
          parsed = parsePilotLinesToBuckets(pdfLines, targetDate);
        }

        if (!firstDetectedDate && parsed.detectedReportDate) {
          firstDetectedDate = parsed.detectedReportDate;
        }

        Object.keys(parsed.resultsByDate).forEach(function (dStr) {
          if (!mergedByDate[dStr]) mergedByDate[dStr] = [];
          mergedByDate[dStr] = mergedByDate[dStr].concat(parsed.resultsByDate[dStr]);
        });
      }

      var datesFound = Object.keys(mergedByDate).sort();
      if (datesFound.length === 0) {
        HRPApp.toast('Could not detect punch rows in the uploaded file. Check that it is a text-based Pilot POS Timesheet PDF.', 'warn');
        return;
      }

      previewByDate = mergedByDate;
      previewMode = 'UNSAVED_PREVIEW';

      // Select the first extracted date automatically so user sees extracted rows immediately
      var activeDateToShow = datesFound.indexOf(targetDate) !== -1 ? targetDate : datesFound[0];
      if (shiftInput && shiftInput.value !== activeDateToShow) {
        shiftInput.value = activeDateToShow;
        var mon = HRPApp.getMondayOfDate(activeDateToShow);
        if (mon !== HRPApp.state.activeWeekStart) {
          HRPApp.state.activeWeekStart = mon;
          HRPApp.saveState();
          HRPApp.refreshAllCoreUI();
        } else {
          HRPApp.renderLockedDaysStrip();
        }
      }

      renderPreviewTable();

      if (datesFound.length > 1) {
        HRPApp.toast('Extracted ' + datesFound.length + ' shift dates (' + datesFound.join(', ') + '). Review or click "Lock All Extracted Days".', 'success');
      } else {
        HRPApp.toast('Extracted ' + mergedByDate[activeDateToShow].length + ' staff records for ' + activeDateToShow + '.', 'success');
      }
    } catch (err) {
      console.error('PDF extraction error:', err);
      HRPApp.toast('PDF extraction failed: ' + err.message, 'error');
    }
  }

  // ==========================================================================
  // PREVIEW TABLE RENDERING, QUEUED BADGE & INTERACTIVE OVERRIDES
  // ==========================================================================
  function updateQueuedDaysUI() {
    var badge = document.getElementById('queuedDaysBadge');
    var btnAll = document.getElementById('btnCommitAllDays');
    var queuedDates = Object.keys(previewByDate).filter(function (d) {
      return Array.isArray(previewByDate[d]) && previewByDate[d].length > 0;
    }).sort();
    var count = queuedDates.length;

    if (badge) {
      if (count > 0) {
        badge.textContent = count + (count === 1 ? ' day queued' : ' days queued');
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '0 days queued';
        badge.classList.add('hidden');
      }
    }

    if (btnAll) {
      btnAll.disabled = (count === 0);
      btnAll.textContent = count > 0
        ? ('Lock All Extracted Days (' + count + ')')
        : 'Lock All Extracted Days';
    }
  }

  function getActivePreviewRows() {
    var shiftInput = document.getElementById('importShiftDate');
    var dateStr = (shiftInput && shiftInput.value) ? shiftInput.value : HRPApp.state.activeWeekStart;

    if (previewMode === 'UNSAVED_PREVIEW' && previewByDate[dateStr]) {
      return { dateStr: dateStr, rows: previewByDate[dateStr], isLocked: false };
    }

    var store = HRPApp.getActiveStore();
    var lockedLog = store.dailyLogs[dateStr];
    if (lockedLog && Array.isArray(lockedLog.entries)) {
      return { dateStr: dateStr, rows: lockedLog.entries, isLocked: Boolean(lockedLog.locked) };
    }

    return { dateStr: dateStr, rows: [], isLocked: false };
  }

  function updatePreviewKPIs(rows) {
    var extractedCount = rows.length;
    var nsoCount = 0;
    var breakDedCount = 0;
    var lateCount = 0;
    var totalDec = 0;

    rows.forEach(function (r) {
      if (r.nsoFlag) nsoCount++;
      if ((Number(r.breakDedMins) || 0) > 0) breakDedCount++;
      if (r.taxiPaid) lateCount++;
      if (!r.nsoFlag) totalDec += minsToExactDecimal(r.finalMins);
    });

    document.getElementById('statExtractedCount').textContent = String(extractedCount);
    document.getElementById('statNsoCount').textContent = String(nsoCount);
    document.getElementById('statBreakDedCount').textContent = String(breakDedCount);
    document.getElementById('statLateCount').textContent = String(lateCount);
    document.getElementById('statPayableDec').textContent = totalDec.toFixed(2);
  }

  function parseManualOverrideInput(valStr) {
    var s = String(valStr || '').trim();
    if (!s) return null;
    if (/^nso$/i.test(s)) return { nso: true, mins: 0 };

    // HH:MM format (e.g. "08:30" or "8:30")
    var hm = s.match(/^(\d{1,2}):(\d{2})$/);
    if (hm) {
      return { nso: false, mins: parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10) };
    }

    // Decimal hours (e.g. "8.5" or "8.50")
    var dec = parseFloat(s);
    if (!isNaN(dec) && dec >= 0 && dec <= 24) {
      return { nso: false, mins: Math.round(dec * 60) };
    }

    return null;
  }

  function renderPreviewTable() {
    var tbody = document.getElementById('pdfPreviewTableBody');
    if (!tbody) return;

    updateQueuedDaysUI();

    var store = HRPApp.getActiveStore();
    var activeEmps = store.employees.filter(function (e) { return e.status === 'ACTIVE'; });
    var ctx = getActivePreviewRows();
    var rows = ctx.rows;

    updatePreviewKPIs(rows);

    if (!rows || rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12" class="p-6 text-center text-slate-400">' +
        'No parsed preview or locked shifts for <strong>' + HRPApp.escapeHtml(ctx.dateStr) + '</strong>. Drop a Pilot POS PDF above to import.' +
        '</td></tr>';
      return;
    }

    var bannerRow = ctx.isLocked
      ? '<tr class="bg-emerald-50 border-b border-emerald-200"><td colspan="12" class="px-3 py-1.5 text-emerald-900 font-semibold">' +
        'LOCKED LEDGER VIEW (' + HRPApp.escapeHtml(ctx.dateStr) + ') — Showing approved hours saved in the weekly timesheet. You can adjust an override and click "Approve & Lock Day to Ledger" to re-save.' +
        '</td></tr>'
      : '';

    tbody.innerHTML = bannerRow + rows.map(function (row, idx) {
      var punchSummary = (row.punches && row.punches.length > 0)
        ? row.punches.map(function (p) { return HRPApp.escapeHtml(p.inStr + '–' + p.outStr); }).join(', ')
        : '<span class="text-rose-600 font-bold">NSO / Missing</span>';

      var empOptions = '<option value="">-- Unmatched (Select Staff) --</option>' +
        activeEmps.map(function (e) {
          var sel = e.id === row.empId ? ' selected' : '';
          return '<option value="' + e.id + '"' + sel + '>' + HRPApp.escapeHtml(e.fullName) + ' (#' + HRPApp.escapeHtml(e.pilotNumber || '-') + ')</option>';
        }).join('');

      var rowBg = row.nsoFlag
        ? 'bg-rose-50/70'
        : (!row.empId ? 'bg-amber-50/70' : 'hover:bg-slate-50');

      var auditHtml = (row.auditNotes && row.auditNotes.length > 0)
        ? row.auditNotes.map(function (n) {
            var badgeCls = n.indexOf('NSO') !== -1 || n.indexOf('NSI') !== -1 || n.indexOf('BCEA') !== -1
              ? 'bg-rose-100 text-rose-800'
              : (n.indexOf('shortfall') !== -1 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700');
            return '<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium mr-1 mb-0.5 ' + badgeCls + '">' + HRPApp.escapeHtml(n) + '</span>';
          }).join('')
        : '<span class="text-slate-400">Clean</span>';

      var overrideVal = row.manualOverride
        ? (row.nsoFlag ? 'NSO' : minsToHHMM(row.finalMins))
        : '';

      return '<tr class="' + rowBg + '">' +
        '<td class="p-2 font-mono text-slate-700">' + HRPApp.escapeHtml(row.pilotNumber || '—') + '</td>' +
        '<td class="p-2 font-semibold text-slate-800">' + HRPApp.escapeHtml(row.pdfName) + '</td>' +
        '<td class="p-2">' +
          '<select data-row-idx="' + idx + '" class="preview-emp-select border border-slate-300 rounded px-1.5 py-1 text-xs w-44 ' + (!row.empId ? 'border-amber-500 bg-amber-50' : '') + '">' +
            empOptions +
          '</select>' +
        '</td>' +
        '<td class="p-2 font-mono text-slate-700 whitespace-nowrap">' + punchSummary + '</td>' +
        '<td class="p-2 text-right font-mono">' + minsToHHMM(row.rawMins) + '</td>' +
        '<td class="p-2 text-right font-mono text-slate-600">' + row.breakMins + 'm</td>' +
        '<td class="p-2 text-right font-mono ' + (row.breakDedMins > 0 ? 'text-amber-700 font-bold' : 'text-slate-400') + '">' +
          (row.breakDedMins > 0 ? ('-' + row.breakDedMins + 'm') : '0m') +
        '</td>' +
        '<td class="p-2 text-right font-mono font-bold text-slate-900">' +
          (row.nsoFlag ? '<span class="text-rose-700">NSO</span>' : minsToHHMM(row.finalMins)) +
        '</td>' +
        '<td class="p-2 text-right font-mono font-bold text-emerald-800">' +
          (row.nsoFlag ? '0.00' : minsToDecimalHours(row.finalMins).toFixed(2)) +
        '</td>' +
        '<td class="p-2 text-center">' +
          '<input type="checkbox" data-row-idx="' + idx + '" class="preview-taxi-chk h-4 w-4 text-sky-700"' + (row.taxiPaid ? ' checked' : '') + ' />' +
        '</td>' +
        '<td class="p-2 max-w-xs">' + auditHtml + '</td>' +
        '<td class="p-2">' +
          '<input type="text" data-row-idx="' + idx + '" value="' + HRPApp.escapeHtml(overrideVal) + '" placeholder="HH:MM or NSO" class="preview-override-input border border-slate-300 rounded px-1.5 py-1 text-xs w-24 font-mono" />' +
        '</td>' +
      '</tr>';
    }).join('');

    // Bind row interactive edits
    tbody.querySelectorAll('.preview-emp-select').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var rIdx = parseInt(sel.getAttribute('data-row-idx'), 10);
        var target = rows[rIdx];
        if (!target) return;
        target.empId = sel.value;
        var emp = store.employees.find(function (e) { return e.id === sel.value; });
        if (emp && !target.manualOverride) {
          target.taxiPaid = target.lateShift && Boolean(emp.taxiEligible);
        }
        renderPreviewTable();
      });
    });

    tbody.querySelectorAll('.preview-taxi-chk').forEach(function (chk) {
      chk.addEventListener('change', function () {
        var rIdx = parseInt(chk.getAttribute('data-row-idx'), 10);
        if (rows[rIdx]) {
          rows[rIdx].taxiPaid = chk.checked;
          updatePreviewKPIs(rows);
        }
      });
    });

    tbody.querySelectorAll('.preview-override-input').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var rIdx = parseInt(inp.getAttribute('data-row-idx'), 10);
        var target = rows[rIdx];
        if (!target) return;

        var parsedOverride = parseManualOverrideInput(inp.value);
        if (!parsedOverride) {
          if (inp.value.trim() === '') {
            var emp = store.employees.find(function (e) { return e.id === target.empId; });
            var fresh = evaluateEmployeeDayPunches(target.punches, emp, target.pilotNumber, target.pdfName);
            Object.assign(target, fresh);
          } else {
            HRPApp.toast('Invalid override. Enter HH:MM (e.g. 08:30), decimal (e.g. 8.5), or NSO.', 'warn');
          }
          renderPreviewTable();
          return;
        }

        target.manualOverride = true;
        if (parsedOverride.nso) {
          target.nsoFlag = true;
          target.finalMins = 0;
          target.finalDec = 0;
          target.taxiPaid = false;
          target.auditNotes = ['Manual Override: NSO (Voided)'];
        } else {
          target.nsoFlag = false;
          target.finalMins = parsedOverride.mins;
          target.finalDec = minsToDecimalHours(parsedOverride.mins);
          target.auditNotes = ['Manual Override: ' + minsToHHMM(parsedOverride.mins)];
        }
        renderPreviewTable();
      });
    });
  }

  // ==========================================================================
  // COMMIT & LOCK SINGLE DAY OR ALL QUEUED DAYS TO LEDGER
  // ==========================================================================
  function sanitizeEntriesForLedger(rawRows) {
    return (rawRows || []).map(function (r) {
      return {
        empId: r.empId || '',
        pilotNumber: r.pilotNumber || '',
        pdfName: r.pdfName || '',
        punches: Array.isArray(r.punches) ? r.punches : [],
        rawMins: Number(r.rawMins) || 0,
        breakMins: Number(r.breakMins) || 0,
        breakDedMins: Number(r.breakDedMins) || 0,
        finalMins: r.nsoFlag ? 0 : (Number(r.finalMins) || 0),
        finalDec: r.nsoFlag ? 0 : minsToDecimalHours(r.finalMins),
        lateShift: Boolean(r.lateShift),
        taxiPaid: Boolean(r.taxiPaid),
        nsoFlag: Boolean(r.nsoFlag),
        manualOverride: Boolean(r.manualOverride),
        auditNotes: Array.isArray(r.auditNotes) ? r.auditNotes.slice() : []
      };
    });
  }

  function commitActiveDayToLedger() {
    var ctx = getActivePreviewRows();
    if (!ctx.rows || ctx.rows.length === 0) {
      HRPApp.toast('Nothing to lock for ' + ctx.dateStr + '.', 'warn');
      return;
    }

    var unmatchedCount = ctx.rows.filter(function (r) { return !r.empId; }).length;
    if (unmatchedCount > 0) {
      var proceed = window.confirm(
        unmatchedCount + ' row(s) are still unmatched to an employee profile and will be skipped in payroll until matched. Lock anyway?'
      );
      if (!proceed) return;
    }

    var store = HRPApp.getActiveStore();
    var sanitizedEntries = sanitizeEntriesForLedger(ctx.rows);

    store.dailyLogs[ctx.dateStr] = {
      dateStr: ctx.dateStr,
      locked: true,
      lockedAt: new Date().toISOString(),
      entries: sanitizedEntries
    };

    delete previewByDate[ctx.dateStr];
    if (Object.keys(previewByDate).length === 0) {
      previewMode = 'LOCKED_VIEW';
    }

    HRPApp.saveState();
    HRPApp.renderLockedDaysStrip();
    HRPApp.evaluateComplianceAlerts();
    renderPreviewTable();
    HRPApp.emit('dayLocked', { dateStr: ctx.dateStr });
    HRPApp.toast('Locked ' + sanitizedEntries.length + ' shifts for ' + ctx.dateStr + ' into weekly ledger.', 'success');
  }

  function commitAllExtractedDaysToLedger() {
    var queuedDates = Object.keys(previewByDate).filter(function (d) {
      return Array.isArray(previewByDate[d]) && previewByDate[d].length > 0;
    }).sort();

    if (queuedDates.length === 0) {
      HRPApp.toast('No queued extracted days to lock. Drop Pilot POS PDFs above first.', 'warn');
      return;
    }

    var totalUnmatched = 0;
    var totalNso = 0;
    queuedDates.forEach(function (dStr) {
      previewByDate[dStr].forEach(function (r) {
        if (!r.empId) totalUnmatched++;
        if (r.nsoFlag) totalNso++;
      });
    });

    if (totalUnmatched > 0 || totalNso > 0) {
      var warnings = [];
      if (totalNso > 0) warnings.push(totalNso + ' NSO/voided shift(s)');
      if (totalUnmatched > 0) warnings.push(totalUnmatched + ' unmatched staff row(s)');
      var proceed = window.confirm(
        'Lock all ' + queuedDates.length + ' queued day(s) (' + queuedDates[0] + ' to ' + queuedDates[queuedDates.length - 1] + ')?\n\n' +
        'Across these days there are ' + warnings.join(' and ') + '. You can click any date in the weekly strip afterward to override individual rows and re-lock.\n\nProceed to lock all?'
      );
      if (!proceed) return;
    }

    var store = HRPApp.getActiveStore();
    var totalShiftsLocked = 0;

    queuedDates.forEach(function (dStr) {
      var sanitizedEntries = sanitizeEntriesForLedger(previewByDate[dStr]);
      store.dailyLogs[dStr] = {
        dateStr: dStr,
        locked: true,
        lockedAt: new Date().toISOString(),
        entries: sanitizedEntries
      };
      totalShiftsLocked += sanitizedEntries.length;
    });

    previewByDate = {};
    previewMode = 'LOCKED_VIEW';

    HRPApp.saveState();
    HRPApp.renderLockedDaysStrip();
    HRPApp.evaluateComplianceAlerts();
    renderPreviewTable();
    HRPApp.emit('dayLocked', { dateStr: queuedDates[queuedDates.length - 1], allDates: queuedDates });
    HRPApp.toast('Locked all ' + queuedDates.length + ' day(s) (' + totalShiftsLocked + ' total shifts) into the weekly ledger.', 'success');
  }

  function clearCurrentPreview() {
    var shiftInput = document.getElementById('importShiftDate');
    var dateStr = (shiftInput && shiftInput.value) ? shiftInput.value : HRPApp.state.activeWeekStart;
    delete previewByDate[dateStr];
    if (Object.keys(previewByDate).length === 0) {
      previewMode = 'LOCKED_VIEW';
    }
    renderPreviewTable();
    HRPApp.toast('Cleared unsaved preview for ' + dateStr + '.', 'info');
  }

  // ==========================================================================
  // EXPOSE MODULE API & BIND DOM EVENTS
  // ==========================================================================
  window.HRPPdf = {
    minsToHHMM: minsToHHMM,
    minsToDecimalHours: minsToDecimalHours,
    minsToExactDecimal: minsToExactDecimal,
    parseClockToMins: parseClockToMins,
    evaluateEmployeeDayPunches: evaluateEmployeeDayPunches,
    renderPreviewTable: renderPreviewTable
  };

  document.addEventListener('DOMContentLoaded', function () {
    var dropZone = document.getElementById('pdfDropZone');
    var fileInput = document.getElementById('pdfFileInput');

    if (dropZone && fileInput) {
      dropZone.addEventListener('click', function () {
        fileInput.click();
      });

      dropZone.addEventListener('dragover', function (e) {
        e.preventDefault();
        dropZone.classList.add('bg-sky-100', 'border-sky-600');
      });

      dropZone.addEventListener('dragleave', function () {
        dropZone.classList.remove('bg-sky-100', 'border-sky-600');
      });

      dropZone.addEventListener('drop', function (e) {
        e.preventDefault();
        dropZone.classList.remove('bg-sky-100', 'border-sky-600');
        if (e.dataTransfer && e.dataTransfer.files) {
          handleUploadedFiles(e.dataTransfer.files);
        }
      });

      fileInput.addEventListener('change', function () {
        if (fileInput.files) {
          handleUploadedFiles(fileInput.files);
          fileInput.value = '';
        }
      });
    }

    document.getElementById('btnCommitDay')?.addEventListener('click', commitActiveDayToLedger);
    document.getElementById('btnCommitAllDays')?.addEventListener('click', commitAllExtractedDaysToLedger);
    document.getElementById('btnDiscardPreview')?.addEventListener('click', clearCurrentPreview);

    HRPApp.on('importDateSelected', function () {
      renderPreviewTable();
    });

    HRPApp.on('stateChanged', function () {
      renderPreviewTable();
    });

    renderPreviewTable();
  });
})();
