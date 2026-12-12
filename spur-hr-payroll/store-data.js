(function () {
  'use strict';

  var STORAGE_KEY = 'hospitality_hr_payroll_suite_v1';

  var DEFAULT_SA_PUBLIC_HOLIDAYS = [
    '2026-01-01',
    '2026-03-21',
    '2026-04-03',
    '2026-04-06',
    '2026-04-27',
    '2026-05-01',
    '2026-06-16',
    '2026-08-09',
    '2026-08-10',
    '2026-09-24',
    '2026-12-16',
    '2026-12-25',
    '2026-12-26'
  ];

  var LEGACY_SAMPLE_IDS = {
    emp_spur_01: true,
    emp_spur_02: true,
    emp_spur_03: true,
    emp_spur_04: true,
    emp_spur_05: true,
    emp_spur_06: true,
    emp_spur_07: true,
    emp_spur_08: true,
    emp_spur_09: true,
    emp_spur_10: true,
    emp_spur_11: true,
    emp_spur_12: true,
    emp_spur_13: true
  };

  function buildSpurWagesRoster() {
    return [
      {
        id: 'emp_sab_01',
        pilotNumber: '',
        fullName: 'Bongiwe Nxedlana',
        pdfAlias: '',
        idNumber: '7803190480087',
        permitExpiry: '',
        startDate: '2024-09-06',
        jobTitle: 'Salad / Dishes',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_02',
        pilotNumber: '',
        fullName: 'Busisiwe Siqwephu',
        pdfAlias: '',
        idNumber: '9509251112083',
        permitExpiry: '',
        startDate: '2023-12-10',
        jobTitle: 'Salad / Dishes',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_03',
        pilotNumber: '',
        fullName: 'Belinda Phekezela',
        pdfAlias: '',
        idNumber: '9101280311082',
        permitExpiry: '',
        startDate: '2026-12-03',
        jobTitle: 'Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'New Bank Acc'
      },
      {
        id: 'emp_sab_04',
        pilotNumber: '',
        fullName: 'Chantal Wynand',
        pdfAlias: '',
        idNumber: '8401230180087',
        permitExpiry: '',
        startDate: '2025-03-26',
        jobTitle: 'Tex-Mex / Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_05',
        pilotNumber: '',
        fullName: 'Charlene Fanele',
        pdfAlias: '',
        idNumber: '9308131221085',
        permitExpiry: '',
        startDate: '2026-12-03',
        jobTitle: 'BOH All Rounder',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'New Bank Acc'
      },
      {
        id: 'emp_sab_06',
        pilotNumber: '',
        fullName: 'Chuma Nyatela',
        pdfAlias: '',
        idNumber: '9308280693084',
        permitExpiry: '',
        startDate: '2026-02-09',
        jobTitle: 'Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_07',
        pilotNumber: '',
        fullName: 'Esethu Adonis',
        pdfAlias: '',
        idNumber: '0104130225089',
        permitExpiry: '',
        startDate: '2026-10-05',
        jobTitle: 'BOH All Rounder',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: false,
        status: 'INACTIVE',
        notes: 'Immediate Resign 30/11/2026; New Bank Acc'
      },
      {
        id: 'emp_sab_08',
        pilotNumber: '',
        fullName: 'Luzuko Willie',
        pdfAlias: '',
        idNumber: '9106236094088',
        permitExpiry: '',
        startDate: '2026-04-15',
        jobTitle: 'Chipper',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_09',
        pilotNumber: '',
        fullName: 'Mbalentle Vuthela',
        pdfAlias: '',
        idNumber: '0509011338084',
        permitExpiry: '',
        startDate: '2026-08-07',
        jobTitle: 'Tex-Mex / Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_10',
        pilotNumber: '',
        fullName: 'Mthokozisi Siphoko',
        pdfAlias: '',
        idNumber: '9910275639085',
        permitExpiry: '',
        startDate: '2025-10-12',
        jobTitle: 'Griller',
        dept: 'BOH',
        payType: 'WEEKLY_FIXED',
        rate: 1600,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_11',
        pilotNumber: '',
        fullName: 'Musa Mzilikazi',
        pdfAlias: '',
        idNumber: '0509190756080',
        permitExpiry: '',
        startDate: '2024-07-05',
        jobTitle: 'Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_12',
        pilotNumber: '',
        fullName: 'Phumla Tyesi',
        pdfAlias: '',
        idNumber: '9204201363081',
        permitExpiry: '',
        startDate: '2024-06-01',
        jobTitle: 'Tex-Mex',
        dept: 'BOH',
        payType: 'WEEKLY_FIXED',
        rate: 1616,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Borrowed R3500'
      },
      {
        id: 'emp_sab_13',
        pilotNumber: '',
        fullName: 'Rethabile Lefata',
        pdfAlias: '',
        idNumber: '9910240776089',
        permitExpiry: '',
        startDate: '2026-07-20',
        jobTitle: 'Dishwasher',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_14',
        pilotNumber: '',
        fullName: 'Samuel Mkhwanazi',
        pdfAlias: '',
        idNumber: '0006015224089',
        permitExpiry: '',
        startDate: '2026-04-24',
        jobTitle: 'Chipper /Sculler',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_15',
        pilotNumber: '',
        fullName: 'Sinelizwe Vellum',
        pdfAlias: '',
        idNumber: '0307250907085',
        permitExpiry: '',
        startDate: '2026-03-27',
        jobTitle: 'Making',
        dept: 'BOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_16',
        pilotNumber: '',
        fullName: 'Anicia Alexis September',
        pdfAlias: 'Anicia September',
        idNumber: '0508100611088',
        permitExpiry: '',
        startDate: '2025-09-09',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_17',
        pilotNumber: '',
        fullName: 'Chandre Moses',
        pdfAlias: '',
        idNumber: '0711060631084',
        permitExpiry: '',
        startDate: '2025-12-11',
        jobTitle: 'Child Minder',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_18',
        pilotNumber: '',
        fullName: 'Jayden Swartz',
        pdfAlias: '',
        idNumber: '0210246275080',
        permitExpiry: '',
        startDate: '2025-12-08',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_19',
        pilotNumber: '',
        fullName: 'Jordan Kamupungu',
        pdfAlias: '',
        idNumber: '322024156F32',
        permitExpiry: '',
        startDate: '2026-12-05',
        jobTitle: 'Runner',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'New Bank Acc'
      },
      {
        id: 'emp_sab_20',
        pilotNumber: '',
        fullName: 'Kalina Fikster',
        pdfAlias: '',
        idNumber: '7911030096086',
        permitExpiry: '',
        startDate: '2026-04-06',
        jobTitle: 'Runner/Child Minder',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_21',
        pilotNumber: '',
        fullName: 'Lee-Ann Fielies',
        pdfAlias: '',
        idNumber: '0010020042080',
        permitExpiry: '',
        startDate: '2026-10-12',
        jobTitle: 'Runner',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'New Bank Acc'
      },
      {
        id: 'emp_sab_22',
        pilotNumber: '',
        fullName: 'Lee-Ann Jacobus',
        pdfAlias: '',
        idNumber: '8511050271087',
        permitExpiry: '',
        startDate: '2025-08-01',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_23',
        pilotNumber: '',
        fullName: 'Lisa Mashayanyika',
        pdfAlias: '',
        idNumber: 'EN227548',
        permitExpiry: '2025-10-21',
        startDate: '2024-06-17',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Permit Waiver (21/10/2025 Waiver)'
      },
      {
        id: 'emp_sab_24',
        pilotNumber: '',
        fullName: 'Lubabalo Motsai',
        pdfAlias: '',
        idNumber: '0109015241085',
        permitExpiry: '',
        startDate: '2026-07-29',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_25',
        pilotNumber: '',
        fullName: 'Lucia Mudukuti',
        pdfAlias: '',
        idNumber: 'BE257628',
        permitExpiry: '2026-11-30',
        startDate: '2024-05-27',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Permit Waiver (30/11/2026 Waiver)'
      },
      {
        id: 'emp_sab_26',
        pilotNumber: '',
        fullName: 'Lydine Gynor Ronelda Felix',
        pdfAlias: 'Lydine Felix',
        idNumber: '9905070037081',
        permitExpiry: '',
        startDate: '2025-11-02',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_27',
        pilotNumber: '',
        fullName: 'Masentle Rapatsinyana',
        pdfAlias: '',
        idNumber: '9504080468087',
        permitExpiry: '',
        startDate: '2024-06-17',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_28',
        pilotNumber: '',
        fullName: 'Meagael Wynand',
        pdfAlias: '',
        idNumber: '0608010351088',
        permitExpiry: '',
        startDate: '2026-07-23',
        jobTitle: 'Child Minder',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_29',
        pilotNumber: '',
        fullName: 'Olivia Jones',
        pdfAlias: 'Olivia Jones (Vusi)',
        idNumber: 'AE224091',
        permitExpiry: '',
        startDate: '2024-07-09',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_30',
        pilotNumber: '',
        fullName: 'Pamela Mbenzi',
        pdfAlias: '',
        idNumber: '9201270340081',
        permitExpiry: '',
        startDate: '2024-05-18',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_31',
        pilotNumber: '',
        fullName: 'Piet Pieterson',
        pdfAlias: '',
        idNumber: '8201085186084',
        permitExpiry: '',
        startDate: '2026-10-02',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_32',
        pilotNumber: '',
        fullName: 'Rowan Garwe',
        pdfAlias: '',
        idNumber: 'BE063409',
        permitExpiry: '2025-09-12',
        startDate: '1988-09-23',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'Permit Waiver (12/09/2025 Waiver); New Bank Acc'
      },
      {
        id: 'emp_sab_33',
        pilotNumber: '',
        fullName: 'Sophie Khwayi',
        pdfAlias: '',
        idNumber: '9110040846089',
        permitExpiry: '',
        startDate: '2026-07-28',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: 'New Bank Acc'
      },
      {
        id: 'emp_sab_34',
        pilotNumber: '',
        fullName: 'Takunda Machakaire',
        pdfAlias: '',
        idNumber: 'AE199888',
        permitExpiry: '',
        startDate: '2023-12-04',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_35',
        pilotNumber: '',
        fullName: 'Zizipho Rolomana',
        pdfAlias: '',
        idNumber: '9312240447086',
        permitExpiry: '',
        startDate: '2026-07-28',
        jobTitle: 'Waiter',
        dept: 'FOH',
        payType: 'HOURLY',
        rate: 30.23,
        monthlyMeal: 0,
        taxiEligible: true,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_36',
        pilotNumber: '',
        fullName: 'John Wynand',
        pdfAlias: '',
        idNumber: '8405055207081',
        permitExpiry: '',
        startDate: '2023-11-01',
        jobTitle: 'BOH Manager',
        dept: 'MGMT',
        payType: 'WEEKLY_FIXED',
        rate: 1842,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_37',
        pilotNumber: '',
        fullName: 'Andiswa Madlebe',
        pdfAlias: 'Andiswa Dyantyi',
        idNumber: '8504160713080',
        permitExpiry: '',
        startDate: '2022-05-21',
        jobTitle: 'BOH Manager',
        dept: 'MGMT',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_38',
        pilotNumber: '',
        fullName: 'Carel Christiaan Stassen',
        pdfAlias: 'Cornelius Stassen',
        idNumber: '0606195426089',
        permitExpiry: '',
        startDate: '2025-09-29',
        jobTitle: 'BOH /FOH Manager',
        dept: 'MGMT',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: ''
      },
      {
        id: 'emp_sab_39',
        pilotNumber: '',
        fullName: 'Margareth Zass',
        pdfAlias: 'Margareth Zass MONTHLY',
        idNumber: '8110040063082',
        permitExpiry: '',
        startDate: '2026-11-02',
        jobTitle: 'Cashier',
        dept: 'MGMT',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 0,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: 'R500pm Increase until R10k'
      },
      {
        id: 'emp_sab_40',
        pilotNumber: '',
        fullName: 'Vusumuzi Nchenga',
        pdfAlias: 'Vusi Ngwenya',
        idNumber: 'AE729412',
        permitExpiry: '',
        startDate: '2024-02-10',
        jobTitle: 'FOH Manager',
        dept: 'MGMT',
        payType: 'MONTHLY_SALARY',
        rate: 8080.81,
        monthlyMeal: 1000,
        taxiEligible: false,
        status: 'ACTIVE',
        notes: ''
      }
    ];
  }

  function isLegacySampleRoster(employees) {
    if (!Array.isArray(employees) || employees.length === 0) return false;
    var sampleHits = 0;
    for (var i = 0; i < employees.length; i++) {
      var emp = employees[i] || {};
      if (LEGACY_SAMPLE_IDS[emp.id] || emp.fullName === 'Andiswa Mkhize' || emp.fullName === 'Carel van der Merwe') {
        sampleHits++;
      }
    }
    return sampleHits >= 2;
  }

  function createEmptyStore(id, name, seedEmployees) {
    return {
      id: id,
      name: name,
      employees: Array.isArray(seedEmployees) ? seedEmployees : [],
      dailyShifts: {},
      lockedDates: {},
      breakages: [],
      uniforms: [],
      loans: [],
      leaves: [],
      weeklyOverrides: {},
      monthlyOverrides: {}
    };
  }

  function createDefaultState() {
    return {
      version: 2,
      activeStoreId: 'spur_sabino',
      activeWeekStart: '2026-11-30',
      activeMonth: '2026-12',
      importShiftDate: '2026-11-30',
      publicHolidays: DEFAULT_SA_PUBLIC_HOLIDAYS.slice(),
      stores: {
        spur_sabino: createEmptyStore('spur_sabino', 'Sabino Canyon Spur (Malmesbury)', buildSpurWagesRoster()),
        tdk_knysna: createEmptyStore('tdk_knysna', 'The Daily Coffee Café (Knysna)', []),
        heritage_1702: createEmptyStore('heritage_1702', '1702 Heritage Kitchen (Durbanville Hills)', [])
      }
    };
  }

  function parseISODate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    var m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }

  function formatISODate(dt) {
    if (!(dt instanceof Date) || isNaN(dt.getTime())) return '';
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, '0');
    var d = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDaysISO(dateStr, days) {
    var dt = parseISODate(dateStr);
    if (!dt) return dateStr;
    dt.setDate(dt.getDate() + Number(days || 0));
    return formatISODate(dt);
  }

  function getMondayOfDate(dateStr) {
    var dt = parseISODate(dateStr) || new Date();
    var day = dt.getDay();
    var diff = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + diff);
    return formatISODate(dt);
  }

  function formatShortDisplayDate(dateStr) {
    var dt = parseISODate(dateStr);
    if (!dt) return dateStr || '';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return String(dt.getDate()).padStart(2, '0') + ' ' + months[dt.getMonth()];
  }

  function getWeekDates(mondayStr, publicHolidays) {
    var mon = getMondayOfDate(mondayStr);
    var hols = Array.isArray(publicHolidays) ? publicHolidays : DEFAULT_SA_PUBLIC_HOLIDAYS;
    var dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var result = [];
    for (var i = 0; i < 7; i++) {
      var iso = addDaysISO(mon, i);
      result.push({
        iso: iso,
        dayIndex: i,
        dayName: dayNames[i],
        shortLabel: dayNames[i] + ' ' + formatShortDisplayDate(iso),
        isSunday: i === 6,
        isPublicHoliday: hols.indexOf(iso) !== -1
      });
    }
    return result;
  }

  function getLastFridayOfMonth(ymStr) {
    if (!ymStr || !/^\d{4}-\d{2}$/.test(ymStr)) return '';
    var parts = ymStr.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var lastDay = new Date(y, m, 0, 12, 0, 0);
    while (lastDay.getDay() !== 5) {
      lastDay.setDate(lastDay.getDate() - 1);
    }
    return formatISODate(lastDay);
  }

  function formatCurrency(val) {
    var num = Number(val);
    if (!isFinite(num)) num = 0;
    var neg = num < 0;
    var abs = Math.abs(num).toFixed(2);
    var parts = abs.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return (neg ? '-R ' : 'R ') + parts.join('.');
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var listeners = {};

  function on(eventName, fn) {
    if (!listeners[eventName]) listeners[eventName] = [];
    listeners[eventName].push(fn);
  }

  function emit(eventName, payload) {
    var list = listeners[eventName] || [];
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](payload);
      } catch (err) {
        console.error('HRPApp listener error [' + eventName + ']:', err);
      }
    }
  }

  function toast(msg, type) {
    var el = document.getElementById('toastBanner');
    if (!el) return;
    el.textContent = msg;
    el.className = 'fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold transition-all duration-200 ';
    if (type === 'error') {
      el.className += 'bg-rose-600 text-white';
    } else if (type === 'warn') {
      el.className += 'bg-amber-600 text-white';
    } else {
      el.className += 'bg-slate-900 text-white';
    }
    el.classList.remove('hidden');
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, 3400);
  }

  function loadState() {
    var fallback = createDefaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        saveState(fallback);
        return fallback;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        saveState(fallback);
        return fallback;
      }

      var merged = Object.assign({}, fallback, parsed);
      merged.publicHolidays = Array.isArray(parsed.publicHolidays) && parsed.publicHolidays.length
        ? parsed.publicHolidays
        : DEFAULT_SA_PUBLIC_HOLIDAYS.slice();

      merged.stores = Object.assign({}, fallback.stores, parsed.stores || {});
      var storeIds = Object.keys(merged.stores);
      var migrated = false;

      for (var i = 0; i < storeIds.length; i++) {
        var sid = storeIds[i];
        var st = merged.stores[sid] || {};
        merged.stores[sid] = {
          id: sid,
          name: st.name || (fallback.stores[sid] ? fallback.stores[sid].name : sid),
          employees: Array.isArray(st.employees) ? st.employees : [],
          dailyShifts: st.dailyShifts && typeof st.dailyShifts === 'object' ? st.dailyShifts : {},
          lockedDates: st.lockedDates && typeof st.lockedDates === 'object' ? st.lockedDates : {},
          breakages: Array.isArray(st.breakages) ? st.breakages : [],
          uniforms: Array.isArray(st.uniforms) ? st.uniforms : [],
          loans: Array.isArray(st.loans) ? st.loans : [],
          leaves: Array.isArray(st.leaves) ? st.leaves : [],
          weeklyOverrides: st.weeklyOverrides && typeof st.weeklyOverrides === 'object' ? st.weeklyOverrides : {},
          monthlyOverrides: st.monthlyOverrides && typeof st.monthlyOverrides === 'object' ? st.monthlyOverrides : {}
        };
      }

      if (merged.stores.spur_sabino) {
        var spurEmps = merged.stores.spur_sabino.employees;
        if (isLegacySampleRoster(spurEmps) || spurEmps.length === 0) {
          merged.stores.spur_sabino.employees = buildSpurWagesRoster();
          migrated = true;
        }
      }

      if (!merged.stores[merged.activeStoreId]) {
        merged.activeStoreId = 'spur_sabino';
      }

      if (migrated) {
        saveState(merged);
      }
      return merged;
    } catch (err) {
      console.error('Failed to load HRPApp state:', err);
      return fallback;
    }
  }

  function saveState(targetState) {
    var st = targetState || HRPApp.state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (err) {
      console.error('Failed to save HRPApp state:', err);
      toast('Storage quota warning: export a JSON backup now.', 'error');
    }
  }

  function normalizeNameTokens(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }

  function matchEmployee(store, pilotNumber, pdfName) {
    var targetStore = store || getActiveStore();
    if (!targetStore || !Array.isArray(targetStore.employees)) return null;

    var cleanPilot = String(pilotNumber || '').trim().replace(/^0+/, '');
    if (cleanPilot) {
      for (var i = 0; i < targetStore.employees.length; i++) {
        var emp = targetStore.employees[i];
        var empPilot = String(emp.pilotNumber || '').trim().replace(/^0+/, '');
        if (empPilot && empPilot === cleanPilot) {
          return emp;
        }
      }
    }

    var rawPdf = String(pdfName || '').trim().toLowerCase();
    if (!rawPdf) return null;

    for (var j = 0; j < targetStore.employees.length; j++) {
      var e = targetStore.employees[j];
      if (String(e.fullName || '').trim().toLowerCase() === rawPdf) return e;
      if (e.pdfAlias && String(e.pdfAlias).trim().toLowerCase() === rawPdf) return e;
    }

    var pdfTokens = normalizeNameTokens(rawPdf);
    if (pdfTokens.length === 0) return null;

    var bestMatch = null;
    var bestScore = 0;
    for (var k = 0; k < targetStore.employees.length; k++) {
      var cand = targetStore.employees[k];
      var candStrings = [cand.fullName || '', cand.pdfAlias || ''];
      for (var c = 0; c < candStrings.length; c++) {
        var candTokens = normalizeNameTokens(candStrings[c]);
        if (candTokens.length === 0) continue;
        var hits = 0;
        for (var t = 0; t < pdfTokens.length; t++) {
          if (candTokens.indexOf(pdfTokens[t]) !== -1) hits++;
        }
        var score = hits / Math.max(pdfTokens.length, candTokens.length);
        if (hits >= 2 && score > bestScore) {
          bestScore = score;
          bestMatch = cand;
        }
      }
    }

    return bestScore >= 0.5 ? bestMatch : null;
  }

  function evaluateComplianceAlerts() {
    var store = getActiveStore();
    var today = parseISODate(HRPApp.state.activeWeekStart) || new Date();
    var alerts = [];

    if (!store) return alerts;

    for (var i = 0; i < store.employees.length; i++) {
      var emp = store.employees[i];
      if (emp.status === 'INACTIVE') continue;

      if (emp.permitExpiry) {
        var expDt = parseISODate(emp.permitExpiry);
        if (expDt) {
          var diffDays = Math.ceil((expDt.getTime() - today.getTime()) / 86400000);
          if (diffDays < 0) {
            alerts.push({
              level: 'danger',
              employee: emp.fullName,
              message: emp.fullName + ' work permit/waiver expired on ' + emp.permitExpiry + '.'
            });
          } else if (diffDays <= 45) {
            alerts.push({
              level: 'warn',
              employee: emp.fullName,
              message: emp.fullName + ' work permit/waiver expires on ' + emp.permitExpiry + ' (' + diffDays + ' days).'
            });
          }
        }
      }
    }

    var badge = document.getElementById('complianceAlertBadge');
    if (badge) {
      if (alerts.length > 0) {
        badge.textContent = alerts.length + ' Alert' + (alerts.length > 1 ? 's' : '');
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    var permitBanner = document.getElementById('permitWarningBanner');
    if (permitBanner) {
      if (alerts.length > 0) {
        permitBanner.innerHTML =
          '<strong>Compliance Notice (' + alerts.length + '):</strong> ' +
          alerts.map(function (a) { return escapeHtml(a.message); }).join(' &bull; ');
        permitBanner.classList.remove('hidden');
      } else {
        permitBanner.classList.add('hidden');
      }
    }

    return alerts;
  }

  function getActiveStore() {
    var st = HRPApp.state;
    if (!st || !st.stores) return null;
    return st.stores[st.activeStoreId] || st.stores.spur_sabino || null;
  }

  function updateCycleLabels() {
    var st = HRPApp.state;
    var weekDates = getWeekDates(st.activeWeekStart, st.publicHolidays);
    var startLbl = formatShortDisplayDate(weekDates[0].iso);
    var endLbl = formatShortDisplayDate(weekDates[6].iso);
    var badge = document.getElementById('activeWeekRangeBadge');
    if (badge) {
      badge.textContent = startLbl + ' – ' + endLbl;
    }
  }

  function renderLockedDaysStrip() {
    var container = document.getElementById('lockedDaysChips');
    var store = getActiveStore();
    if (!container || !store) return;

    var weekDates = getWeekDates(HRPApp.state.activeWeekStart, HRPApp.state.publicHolidays);
    var html = '';
    for (var i = 0; i < weekDates.length; i++) {
      var d = weekDates[i];
      var isLocked = !!store.lockedDates[d.iso];
      var cls = isLocked
        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
        : 'bg-slate-100 text-slate-600 border-slate-200';
      var icon = isLocked ? '🔒' : '🔓';
      html +=
        '<button type="button" data-toggle-lock-date="' + d.iso + '" ' +
        'class="px-2.5 py-1 rounded-lg border text-xs font-medium transition hover:opacity-80 ' + cls + '">' +
        icon + ' ' + escapeHtml(d.shortLabel) +
        '</button>';
    }
    container.innerHTML = html;

    var buttons = container.querySelectorAll('[data-toggle-lock-date]');
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener('click', function () {
        var iso = this.getAttribute('data-toggle-lock-date');
        if (!iso || !store) return;
        if (store.lockedDates[iso]) {
          delete store.lockedDates[iso];
          toast('Unlocked ' + iso + ' for editing.', 'warn');
        } else {
          store.lockedDates[iso] = true;
          toast('Locked ' + iso + '.', 'info');
        }
        saveState();
        renderLockedDaysStrip();
        emit('shifts:updated', { date: iso });
      });
    }
  }

  function formatDeptBadge(dept) {
    if (dept === 'BOH') return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">BOH</span>';
    if (dept === 'FOH') return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">FOH</span>';
    if (dept === 'MGMT') return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">MGMT</span>';
    return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">' + escapeHtml(dept || 'STAFF') + '</span>';
  }

  function formatPayTypeLabel(payType) {
    if (payType === 'MONTHLY_SALARY') return 'Monthly Salary';
    if (payType === 'WEEKLY_FIXED') return 'Weekly Fixed';
    return 'Hourly';
  }

  function renderEmployeeTable() {
    var tbody = document.getElementById('employeeTableBody');
    var store = getActiveStore();
    if (!tbody || !store) return;

    var searchEl = document.getElementById('empSearchInput');
    var statusEl = document.getElementById('empStatusFilter');
    var query = searchEl ? String(searchEl.value || '').trim().toLowerCase() : '';
    var statusFilter = statusEl ? String(statusEl.value || 'ALL') : 'ALL';

    var list = store.employees.filter(function (emp) {
      if (statusFilter !== 'ALL' && emp.status !== statusFilter) return false;
      if (!query) return true;
      var hay = [
        emp.pilotNumber,
        emp.fullName,
        emp.pdfAlias,
        emp.idNumber,
        emp.jobTitle,
        emp.dept,
        emp.notes
      ].join(' ').toLowerCase();
      return hay.indexOf(query) !== -1;
    });

    if (list.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="9" class="px-4 py-8 text-center text-sm text-slate-500">' +
        'No employees match the current filter.' +
        '</td></tr>';
      return;
    }

    var rowsHtml = '';
    for (var i = 0; i < list.length; i++) {
      var emp = list[i];
      var rateSuffix = emp.payType === 'MONTHLY_SALARY' ? '/mo' : (emp.payType === 'WEEKLY_FIXED' ? '/wk' : '/hr');
      var aliasHtml = emp.pdfAlias
        ? '<div class="text-xs text-slate-500">POS Alias: ' + escapeHtml(emp.pdfAlias) + '</div>'
        : '';
      var notesHtml = emp.notes
        ? '<div class="text-xs text-amber-700 mt-0.5">' + escapeHtml(emp.notes) + '</div>'
        : '';
      var permitHtml = emp.permitExpiry
        ? '<div class="text-xs text-rose-700">Exp: ' + escapeHtml(emp.permitExpiry) + '</div>'
        : '';
      var statusBadge = emp.status === 'INACTIVE'
        ? '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">Inactive</span>'
        : '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">Active</span>';

      rowsHtml +=
        '<tr class="border-b border-slate-100 hover:bg-slate-50 transition">' +
          '<td class="px-3 py-2.5 text-xs font-mono text-slate-700">' + (emp.pilotNumber ? '#' + escapeHtml(emp.pilotNumber) : '<span class="text-slate-400">—</span>') + '</td>' +
          '<td class="px-3 py-2.5">' +
            '<div class="font-semibold text-slate-900 text-sm">' + escapeHtml(emp.fullName) + '</div>' +
            aliasHtml +
            notesHtml +
          '</td>' +
          '<td class="px-3 py-2.5 text-xs font-mono text-slate-700">' +
            '<div>' + escapeHtml(emp.idNumber) + '</div>' +
            permitHtml +
          '</td>' +
          '<td class="px-3 py-2.5 text-xs text-slate-600">' + escapeHtml(emp.startDate || '—') + '</td>' +
          '<td class="px-3 py-2.5">' +
            '<div class="text-xs font-medium text-slate-800">' + escapeHtml(emp.jobTitle) + '</div>' +
            '<div class="mt-0.5">' + formatDeptBadge(emp.dept) + '</div>' +
          '</td>' +
          '<td class="px-3 py-2.5 text-xs text-slate-700">' +
            '<div class="font-semibold text-slate-900">' + formatCurrency(emp.rate) + '<span class="text-slate-500 font-normal">' + rateSuffix + '</span></div>' +
            '<div class="text-slate-500">' + formatPayTypeLabel(emp.payType) + '</div>' +
          '</td>' +
          '<td class="px-3 py-2.5 text-xs text-slate-700">' +
            '<div>Meal: ' + formatCurrency(emp.monthlyMeal || 0) + '</div>' +
            '<div>Taxi: ' + (emp.taxiEligible ? '<span class="text-emerald-700 font-medium">Yes</span>' : '<span class="text-slate-400">No</span>') + '</div>' +
          '</td>' +
          '<td class="px-3 py-2.5">' + statusBadge + '</td>' +
          '<td class="px-3 py-2.5 text-right whitespace-nowrap">' +
            '<button type="button" data-edit-emp="' + escapeHtml(emp.id) + '" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold mr-1">Edit</button>' +
            '<button type="button" data-del-emp="' + escapeHtml(emp.id) + '" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold">Delete</button>' +
          '</td>' +
        '</tr>';
    }

    tbody.innerHTML = rowsHtml;

    var editBtns = tbody.querySelectorAll('[data-edit-emp]');
    for (var eIdx = 0; eIdx < editBtns.length; eIdx++) {
      editBtns[eIdx].addEventListener('click', function () {
        openEmployeeModal(this.getAttribute('data-edit-emp'));
      });
    }

    var delBtns = tbody.querySelectorAll('[data-del-emp]');
    for (var dIdx = 0; dIdx < delBtns.length; dIdx++) {
      delBtns[dIdx].addEventListener('click', function () {
        var empId = this.getAttribute('data-del-emp');
        var target = store.employees.find(function (x) { return x.id === empId; });
        if (!target) return;
        if (!window.confirm('Remove ' + target.fullName + ' from the Staff & Rates Vault?')) return;
        store.employees = store.employees.filter(function (x) { return x.id !== empId; });
        saveState();
        refreshAllCoreUI();
        toast('Removed ' + target.fullName + '.', 'warn');
      });
    }
  }

  function refreshEmployeeSelects() {
    var store = getActiveStore();
    if (!store) return;

    var activeEmployees = store.employees.slice().sort(function (a, b) {
      return String(a.fullName || '').localeCompare(String(b.fullName || ''));
    });

    var selectIds = [
      'breakageEmpSelect',
      'uniformEmpSelect',
      'loanEmpSelect',
      'leaveEmpSelect',
      'payslipEmpSelect',
      'manualShiftEmpSelect'
    ];

    var optionsHtml = '<option value="">-- Select Employee --</option>';
    for (var i = 0; i < activeEmployees.length; i++) {
      var emp = activeEmployees[i];
      var tag = emp.status === 'INACTIVE' ? ' [Inactive]' : '';
      optionsHtml += '<option value="' + escapeHtml(emp.id) + '">' + escapeHtml(emp.fullName + ' (' + emp.dept + ')' + tag) + '</option>';
    }

    for (var s = 0; s < selectIds.length; s++) {
      var el = document.getElementById(selectIds[s]);
      if (!el) continue;
      var prev = el.value;
      el.innerHTML = optionsHtml;
      if (prev) el.value = prev;
    }

    var taggedSelects = document.querySelectorAll('select[data-employee-select]');
    for (var t = 0; t < taggedSelects.length; t++) {
      var sel = taggedSelects[t];
      var prevVal = sel.value;
      sel.innerHTML = optionsHtml;
      if (prevVal) sel.value = prevVal;
    }
  }

  function openEmployeeModal(empId) {
    var modal = document.getElementById('employeeModal');
    var store = getActiveStore();
    if (!modal || !store) return;

    var titleEl = document.getElementById('employeeModalTitle');
    var emp = empId ? store.employees.find(function (x) { return x.id === empId; }) : null;

    if (titleEl) {
      titleEl.textContent = emp ? 'Edit Employee — ' + emp.fullName : 'Add New Employee';
    }

    document.getElementById('empInternalId').value = emp ? emp.id : '';
    document.getElementById('empPilotNumber').value = emp ? (emp.pilotNumber || '') : '';
    document.getElementById('empFullName').value = emp ? (emp.fullName || '') : '';
    document.getElementById('empPdfAlias').value = emp ? (emp.pdfAlias || '') : '';
    document.getElementById('empIdNumber').value = emp ? (emp.idNumber || '') : '';
    document.getElementById('empPermitExpiry').value = emp ? (emp.permitExpiry || '') : '';
    document.getElementById('empStartDate').value = emp ? (emp.startDate || '') : '';
    document.getElementById('empJobTitle').value = emp ? (emp.jobTitle || '') : '';
    document.getElementById('empDept').value = emp ? (emp.dept || 'FOH') : 'FOH';
    document.getElementById('empPayType').value = emp ? (emp.payType || 'HOURLY') : 'HOURLY';
    document.getElementById('empRate').value = emp ? (emp.rate !== undefined ? emp.rate : 30.23) : 30.23;
    document.getElementById('empMonthlyMeal').value = emp ? (emp.monthlyMeal || 0) : 0;
    document.getElementById('empTaxiEligible').checked = emp ? !!emp.taxiEligible : true;
    document.getElementById('empStatus').value = emp ? (emp.status || 'ACTIVE') : 'ACTIVE';
    document.getElementById('empNotes').value = emp ? (emp.notes || '') : '';

    modal.classList.remove('hidden');
  }

  function closeEmployeeModal() {
    var modal = document.getElementById('employeeModal');
    if (modal) modal.classList.add('hidden');
  }

  function handleEmployeeFormSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    var store = getActiveStore();
    if (!store) return;

    var internalId = String(document.getElementById('empInternalId').value || '').trim();
    var fullName = String(document.getElementById('empFullName').value || '').trim();
    var idNumber = String(document.getElementById('empIdNumber').value || '').trim();

    if (!fullName || !idNumber) {
      toast('Full Name and SA ID / Passport Number are required.', 'error');
      return;
    }

    var record = {
      id: internalId || ('emp_' + Date.now()),
      pilotNumber: String(document.getElementById('empPilotNumber').value || '').trim(),
      fullName: fullName,
      pdfAlias: String(document.getElementById('empPdfAlias').value || '').trim(),
      idNumber: idNumber,
      permitExpiry: String(document.getElementById('empPermitExpiry').value || '').trim(),
      startDate: String(document.getElementById('empStartDate').value || '').trim(),
      jobTitle: String(document.getElementById('empJobTitle').value || '').trim(),
      dept: String(document.getElementById('empDept').value || 'FOH'),
      payType: String(document.getElementById('empPayType').value || 'HOURLY'),
      rate: parseFloat(document.getElementById('empRate').value) || 0,
      monthlyMeal: parseFloat(document.getElementById('empMonthlyMeal').value) || 0,
      taxiEligible: !!document.getElementById('empTaxiEligible').checked,
      status: String(document.getElementById('empStatus').value || 'ACTIVE'),
      notes: String(document.getElementById('empNotes').value || '').trim()
    };

    var existingIdx = store.employees.findIndex(function (x) { return x.id === record.id; });
    if (existingIdx !== -1) {
      store.employees[existingIdx] = record;
      toast('Updated ' + record.fullName + '.', 'info');
    } else {
      store.employees.push(record);
      toast('Added ' + record.fullName + ' to Staff & Rates Vault.', 'info');
    }

    saveState();
    closeEmployeeModal();
    refreshAllCoreUI();
  }

  function downloadFullBackup() {
    var jsonStr = JSON.stringify(HRPApp.state, null, 2);
    var blob = new Blob([jsonStr], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'Sabino_HR_Payroll_Backup_' + formatISODate(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Full JSON backup downloaded.', 'info');
  }

  function handleRestoreFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (evt) {
      try {
        var parsed = JSON.parse(String(evt.target.result || ''));
        if (!parsed || !parsed.stores) {
          throw new Error('Invalid backup structure.');
        }
        HRPApp.state = parsed;
        saveState(HRPApp.state);
        syncHeaderInputsFromState();
        refreshAllCoreUI();
        toast('Backup restored successfully.', 'info');
      } catch (err) {
        toast('Could not restore backup JSON: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  function syncHeaderInputsFromState() {
    var st = HRPApp.state;
    var storeSel = document.getElementById('storeSelector');
    if (storeSel) storeSel.value = st.activeStoreId;

    var weekInp = document.getElementById('activeWeekStart');
    if (weekInp) weekInp.value = st.activeWeekStart;

    var monthInp = document.getElementById('activeMonthInput');
    if (monthInp) monthInp.value = st.activeMonth;

    var shiftDateInp = document.getElementById('importShiftDate');
    if (shiftDateInp) shiftDateInp.value = st.importShiftDate || st.activeWeekStart;
  }

  function refreshAllCoreUI() {
    updateCycleLabels();
    renderLockedDaysStrip();
    renderEmployeeTable();
    refreshEmployeeSelects();
    evaluateComplianceAlerts();
    emit('state:refreshed', HRPApp.state);
  }

  function bindCoreListeners() {
    var storeSel = document.getElementById('storeSelector');
    if (storeSel) {
      storeSel.addEventListener('change', function () {
        HRPApp.state.activeStoreId = this.value;
        saveState();
        refreshAllCoreUI();
      });
    }

    var weekInp = document.getElementById('activeWeekStart');
    if (weekInp) {
      weekInp.addEventListener('change', function () {
        HRPApp.state.activeWeekStart = getMondayOfDate(this.value);
        this.value = HRPApp.state.activeWeekStart;
        saveState();
        refreshAllCoreUI();
      });
    }

    var monthInp = document.getElementById('activeMonthInput');
    if (monthInp) {
      monthInp.addEventListener('change', function () {
        HRPApp.state.activeMonth = this.value;
        saveState();
        refreshAllCoreUI();
      });
    }

    var shiftDateInp = document.getElementById('importShiftDate');
    if (shiftDateInp) {
      shiftDateInp.addEventListener('change', function () {
        HRPApp.state.importShiftDate = this.value;
        saveState();
      });
    }

    var searchInp = document.getElementById('empSearchInput');
    if (searchInp) {
      searchInp.addEventListener('input', renderEmployeeTable);
    }

    var statusFilter = document.getElementById('empStatusFilter');
    if (statusFilter) {
      statusFilter.addEventListener('change', renderEmployeeTable);
    }

    var btnAdd = document.getElementById('btnAddEmployee');
    if (btnAdd) {
      btnAdd.addEventListener('click', function () {
        openEmployeeModal(null);
      });
    }

    var btnLoadRoster = document.getElementById('btnLoadSpurSample');
    if (btnLoadRoster) {
      btnLoadRoster.textContent = 'Reload Sabino Wages Roster (40)';
      btnLoadRoster.addEventListener('click', function () {
        var store = getActiveStore();
        if (!store) return;
        if (!window.confirm('Replace current employee list with the 40 employees from the Sabino Canyon Spur wages sheet?')) return;
        store.employees = buildSpurWagesRoster();
        saveState();
        refreshAllCoreUI();
        toast('Loaded all 40 Sabino Canyon Spur employees.', 'info');
      });
    }

    var btnCloseModal = document.getElementById('btnCloseEmployeeModal');
    if (btnCloseModal) btnCloseModal.addEventListener('click', closeEmployeeModal);

    var btnCancelModal = document.getElementById('btnCancelEmployeeModal');
    if (btnCancelModal) btnCancelModal.addEventListener('click', closeEmployeeModal);

    var empForm = document.getElementById('employeeForm');
    if (empForm) empForm.addEventListener('submit', handleEmployeeFormSubmit);

    var btnBackup = document.getElementById('btnBackupJson');
    if (btnBackup) btnBackup.addEventListener('click', downloadFullBackup);

    var restoreInput = document.getElementById('restoreJsonInput');
    if (restoreInput) {
      restoreInput.addEventListener('change', function () {
        if (this.files && this.files[0]) {
          handleRestoreFile(this.files[0]);
          this.value = '';
        }
      });
    }
  }

  var HRPApp = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_SA_PUBLIC_HOLIDAYS: DEFAULT_SA_PUBLIC_HOLIDAYS,
    state: null,
    buildSpurWagesRoster: buildSpurWagesRoster,
    loadState: loadState,
    saveState: saveState,
    getActiveStore: getActiveStore,
    on: on,
    emit: emit,
    toast: toast,
    parseISODate: parseISODate,
    formatISODate: formatISODate,
    addDaysISO: addDaysISO,
    getMondayOfDate: getMondayOfDate,
    formatShortDisplayDate: formatShortDisplayDate,
    getWeekDates: getWeekDates,
    getLastFridayOfMonth: getLastFridayOfMonth,
    formatCurrency: formatCurrency,
    escapeHtml: escapeHtml,
    matchEmployee: matchEmployee,
    evaluateComplianceAlerts: evaluateComplianceAlerts,
    renderEmployeeTable: renderEmployeeTable,
    refreshEmployeeSelects: refreshEmployeeSelects,
    openEmployeeModal: openEmployeeModal,
    closeEmployeeModal: closeEmployeeModal,
    renderLockedDaysStrip: renderLockedDaysStrip,
    updateCycleLabels: updateCycleLabels,
    downloadFullBackup: downloadFullBackup,
    refreshAllCoreUI: refreshAllCoreUI
  };

  window.HRPApp = HRPApp;
  HRPApp.state = loadState();

  document.addEventListener('DOMContentLoaded', function () {
    syncHeaderInputsFromState();
    bindCoreListeners();
    refreshAllCoreUI();
  });
})();
