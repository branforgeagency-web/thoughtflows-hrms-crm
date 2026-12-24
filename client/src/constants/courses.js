// Canonical Course Definitions based on ThoughtFlows Academy Master Fee Sheet
// All Exam Fees converted from USD to INR (1 USD = ₹85)

export const COURSE_CATEGORIES = [
  {
    category: 'AMCT Certification Programmes',
    title: 'AMCT Certification Programmes',
    icon: '⚡',
    courses: [
      {
        code: 'AMCT Beginner (Classroom)',
        name: 'AMCT Beginner (Classroom)',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 15000,
        courseFee: 17000,
        fee: 17000,
        duration: '45 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'AMCT Beginner level classroom foundation training (45 Days)'
      },
      {
        code: 'AMCT Beginner (Online)',
        name: 'AMCT Beginner (Online)',
        oldFee: 15000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 14000,
        fee: 14000,
        duration: '45 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'AMCT Beginner level online live training (45 Days)'
      },
      {
        code: 'AMCT Intermediate (Classroom)',
        name: 'AMCT Intermediate (Classroom)',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 18000,
        courseFee: 21000,
        fee: 21000,
        duration: '3 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'AMCT Intermediate classroom training with AAPC exam voucher (3 Months)'
      },
      {
        code: 'AMCT Intermediate (Online)',
        name: 'AMCT Intermediate (Online)',
        oldFee: 18000,
        newFeeNoDiscount: 21000,
        standardFee: 21000,
        originalFee: 18000,
        courseFee: 20000,
        fee: 20000,
        duration: '3 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'AMCT Intermediate online live training with AAPC exam voucher (3 Months)'
      },
      {
        code: 'AMCT Advanced (Classroom)',
        name: 'AMCT Advanced (Classroom)',
        oldFee: 25000,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 25000,
        courseFee: 27000,
        fee: 27000,
        duration: '4 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'AMCT Advanced comprehensive classroom coding with AAPC exam voucher (4 Months)'
      },
      {
        code: 'AMCT Advanced (Online)',
        name: 'AMCT Advanced (Online)',
        oldFee: 25000,
        newFeeNoDiscount: 27000,
        standardFee: 27000,
        originalFee: 25000,
        courseFee: 26000,
        fee: 26000,
        duration: '4 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'AMCT Advanced comprehensive online live coding with AAPC exam voucher (4 Months)'
      }
    ]
  },
  {
    category: 'CPC Certification Programmes',
    title: 'CPC Certification Programmes',
    icon: '🎯',
    courses: [
      {
        code: 'CPC',
        name: 'CPC – Certified Professional Coder',
        oldFee: 12000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 14000,
        fee: 14000,
        duration: '45 DAYS',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Outpatient physician practice & clinic coding credential (AAPC)'
      },
      {
        code: 'CPC Fast track',
        name: 'CPC Fast Track',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '30 Days',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Accelerated CPC exam preparation and intensive mock marathons'
      },
      {
        code: 'CPC Crash Course',
        name: 'CPC Crash Course',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CPC Crash Course'
      },
      {
        code: 'CPC+ED',
        name: 'CPC + ED (Emergency Department)',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '2 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Dual certification track: Outpatient CPC plus Emergency Department specialty'
      },
      {
        code: 'CPC+E/M',
        name: 'CPC + E/M (Evaluation & Management)',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '2 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Dual track: Core CPC plus Evaluation & Management specialized coding'
      },
      {
        code: 'CPC Revision',
        name: 'CPC Revision',
        oldFee: 0,
        newFeeNoDiscount: 7000,
        standardFee: 7000,
        originalFee: 7000,
        courseFee: 7000,
        fee: 7000,
        duration: '15 Days',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC Revision (15 Days)'
      },
      {
        code: 'CPC+ED&E/M',
        name: 'CPC + ED & E/M',
        oldFee: 0,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 30000,
        fee: 30000,
        duration: '3 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC + ED & E/M (3 Months)'
      },
      {
        code: 'CPC+Surgery',
        name: 'CPC + Surgery',
        oldFee: 0,
        newFeeNoDiscount: 35000,
        standardFee: 35000,
        originalFee: 35000,
        courseFee: 35000,
        fee: 35000,
        duration: '4 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC + Surgery (4 Months)'
      },
      {
        code: 'CPC+SDS',
        name: 'CPC + SDS (Same Day Surgery)',
        oldFee: 0,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 30000,
        fee: 30000,
        duration: '3 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC + SDS (Same Day Surgery) (3 Months)'
      },
      {
        code: 'CPC+CPB',
        name: 'CPC + CPB (Certified Professional Biller)',
        oldFee: 0,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 30000,
        fee: 30000,
        duration: '4 Months',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC + CPB (Certified Professional Biller) (4 Months)'
      },
      {
        code: 'CPC-M',
        name: 'CPC - M',
        oldFee: 0,
        newFeeNoDiscount: 35000,
        standardFee: 35000,
        originalFee: 35000,
        courseFee: 35000,
        fee: 35000,
        duration: '60 Days',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC - M (60 Days)'
      },
      {
        code: 'CPC AI',
        name: 'CPC AI',
        oldFee: 0,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 23000,
        fee: 23000,
        duration: '65 Days',
        examFeeText: '₹70,207 ($830.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'CPC AI (65 Days)'
      }
    ]
  },
  {
    category: 'Inpatient Training programmes',
    title: 'Inpatient Training Programmes',
    icon: '🏥',
    courses: [
      {
        code: 'CIC for freshers',
        name: 'CIC for Freshers',
        oldFee: 25000,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 29000,
        fee: 29000,
        duration: '2 Months',
        examFeeText: '₹71,230 ($838 USD)',
        examFee: 71230,
        desc: 'Certified Inpatient Coder track tailored for fresh healthcare graduates'
      },
      {
        code: 'CIC (Exp in IPDRG)',
        name: 'CIC (If candidate has experience in IPDRG)',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '2 Months',
        examFeeText: '₹71,230 ($838 USD)',
        examFee: 71230,
        desc: 'Advanced Inpatient coding track for experienced IPDRG coders'
      },
      {
        code: 'IP-DRG',
        name: 'IP-DRG (Inpatient Diagnosis Related Groups)',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '45 DAYS',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'MS-DRG, APR-DRG assignment, MCC/CC complication captures'
      },
      {
        code: 'CIC Fast Track',
        name: 'CIC Fast Track',
        oldFee: 10000,
        newFeeNoDiscount: 12000,
        standardFee: 12000,
        originalFee: 12000,
        courseFee: 10000,
        fee: 10000,
        duration: '30 Days',
        examFeeText: 'No booking',
        examFee: 0,
        desc: 'Rapid inpatient coding revision for experienced hospital coders'
      },
      {
        code: 'CCS',
        name: 'CCS – Certified Coding Specialist (AHIMA)',
        oldFee: 25000,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 29000,
        fee: 29000,
        duration: '45 Days',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'AHIMA hospital inpatient & outpatient coding mastery'
      },
      {
        code: 'CCS (Exp in IPDRG)',
        name: 'CCS (If candidate has experience in IPDRG)',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '45 Days',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'AHIMA CCS certification for coders with prior IPDRG experience'
      },
      {
        code: 'CIC + IP Specialty',
        name: 'CIC + IP Specialty',
        oldFee: 25000,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 29000,
        fee: 29000,
        duration: '2 Months',
        examFeeText: '₹71,230 ($838 USD)',
        examFee: 71230,
        desc: 'Inpatient coding plus advanced hospital facility specialty'
      },
      {
        code: 'CCS + IP Specialty',
        name: 'CCS + IP Specialty',
        oldFee: 25000,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 29000,
        fee: 29000,
        duration: '2 Months',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'AHIMA CCS combined with inpatient hospital specialty'
      },
      {
        code: 'CPC+CIC',
        name: 'CPC + CIC (Fresher progression without anatomy)',
        oldFee: 35000,
        newFeeNoDiscount: 40000,
        standardFee: 40000,
        originalFee: 40000,
        courseFee: 35000,
        fee: 35000,
        duration: '3 Months',
        examFeeText: 'AAPC / AHIMA Vouchers',
        examFee: 70207,
        desc: 'Comprehensive progression track: CPC outpatient to CIC inpatient'
      },
      {
        code: 'CIC',
        name: 'CIC – Certified Inpatient Coder',
        oldFee: 0,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 30000,
        fee: 30000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CIC – Certified Inpatient Coder (3 Months)'
      },
      {
        code: 'CIC (Exp in Other Field)',
        name: 'CIC – Experienced in Other Field',
        oldFee: 0,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 23000,
        fee: 23000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CIC – Experienced in Other Field (3 Months)'
      },
      {
        code: 'CCS (Exp in Other Field)',
        name: 'CCS – Experienced in Other Field',
        oldFee: 0,
        newFeeNoDiscount: 21000,
        standardFee: 21000,
        originalFee: 21000,
        courseFee: 21000,
        fee: 21000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCS – Experienced in Other Field (3 Months)'
      },
      {
        code: 'CCS Fast Track',
        name: 'CCS Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 18000,
        standardFee: 18000,
        originalFee: 18000,
        courseFee: 18000,
        fee: 18000,
        duration: '30 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCS Fast Track (30 Days)'
      },
      {
        code: 'IR-DRG',
        name: 'IR-DRG',
        oldFee: 0,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 20000,
        fee: 20000,
        duration: '55 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'IR-DRG (55 Days)'
      }
    ]
  },
  {
    category: 'Outpatient Training programme',
    title: 'Outpatient Training Programme',
    icon: '🏢',
    courses: [
      {
        code: 'COC',
        name: 'COC – Certified Outpatient Coder',
        oldFee: 12000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 14000,
        fee: 14000,
        duration: '45 DAYS',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'Hospital outpatient clinic, ASC & emergency coding credential'
      },
      {
        code: 'COC+Surgery',
        name: 'COC + Surgery',
        oldFee: 0,
        newFeeNoDiscount: 35000,
        standardFee: 35000,
        originalFee: 35000,
        courseFee: 35000,
        fee: 35000,
        duration: '4 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'COC + Surgery (4 Months)'
      },
      {
        code: 'COC Fast Track',
        name: 'COC Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 15000,
        fee: 15000,
        duration: '30 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'COC Fast Track (30 Days)'
      }
    ]
  },
  {
    category: 'Surgery Training programme',
    title: 'Surgery Training Programme',
    icon: '✂️',
    courses: [
      {
        code: 'Surgery',
        name: 'Surgery Specialty Coding',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '45 DAYS',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Operative report procedural coding across surgical subspecialties'
      },
      {
        code: 'CGSC',
        name: 'CGSC – Certified General Surgery Coder',
        oldFee: 20000,
        newFeeNoDiscount: 25000,
        standardFee: 25000,
        originalFee: 25000,
        courseFee: 23500,
        fee: 23500,
        duration: '60 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC General surgery specialty certification track'
      },
      {
        code: 'CCS+Surgery',
        name: 'CCS + Surgery',
        oldFee: 0,
        newFeeNoDiscount: 45000,
        standardFee: 45000,
        originalFee: 45000,
        courseFee: 45000,
        fee: 45000,
        duration: '4 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCS + Surgery (4 Months)'
      }
    ]
  },
  {
    category: 'Auditing Training programme',
    title: 'Auditing Training Programme',
    icon: '🔍',
    courses: [
      {
        code: 'CPMA',
        name: 'CPMA – Certified Professional Medical Auditor',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '45 DAYS',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'Medical chart auditing, compliance rules & fraud prevention'
      },
      {
        code: 'CPMA Fast Track',
        name: 'CPMA Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 15000,
        fee: 15000,
        duration: '30 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CPMA Fast Track (30 Days)'
      }
    ]
  },
  {
    category: 'E/M and ED Training programmes',
    title: 'E/M and ED Training Programmes',
    icon: '🚑',
    courses: [
      {
        code: 'ED',
        name: 'ED – Emergency Department Coding',
        oldFee: 7000,
        newFeeNoDiscount: 10000,
        standardFee: 10000,
        originalFee: 10000,
        courseFee: 8000,
        fee: 8000,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Emergency room rapid triage, facility & professional coding'
      },
      {
        code: 'E/M',
        name: 'E/M – Evaluation and Management',
        oldFee: 7000,
        newFeeNoDiscount: 10000,
        standardFee: 10000,
        originalFee: 10000,
        courseFee: 8000,
        fee: 8000,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Medical decision making complexity & time-based E/M coding'
      },
      {
        code: 'ED&E/M',
        name: 'ED & E/M Combined Training',
        oldFee: 13000,
        newFeeNoDiscount: 17000,
        standardFee: 17000,
        originalFee: 17000,
        courseFee: 15000,
        fee: 15000,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Combined Emergency Department and Evaluation & Management coding'
      },
      {
        code: 'ED Profee',
        name: 'ED Profee (Professional Fee Coding)',
        oldFee: 3500,
        newFeeNoDiscount: 5000,
        standardFee: 5000,
        originalFee: 5000,
        courseFee: 4000,
        fee: 4000,
        duration: '10 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Emergency physician professional fee component coding'
      },
      {
        code: 'ED Facility',
        name: 'ED Facility Coding',
        oldFee: 3500,
        newFeeNoDiscount: 5000,
        standardFee: 5000,
        originalFee: 5000,
        courseFee: 4000,
        fee: 4000,
        duration: '10 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Emergency hospital facility level assignment and coding'
      },
      {
        code: 'EM IP & OP',
        name: 'E/M Inpatient & Outpatient',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Full spectrum Evaluation & Management for hospital & clinic settings'
      },
      {
        code: 'CEDC',
        name: 'CEDC – Certified Emergency Department Coder',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '45 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC specialty certification for Emergency Department coders'
      },
      {
        code: 'CEMC',
        name: 'CEMC – Certified Evaluation & Management Coder',
        oldFee: 18000,
        newFeeNoDiscount: 23000,
        standardFee: 23000,
        originalFee: 23000,
        courseFee: 21000,
        fee: 21000,
        duration: '45 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC specialty certification for E/M coding professionals'
      },
      {
        code: 'CEMC Fast Track',
        name: 'CEMC Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 18000,
        standardFee: 18000,
        originalFee: 18000,
        courseFee: 18000,
        fee: 18000,
        duration: '30 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CEMC Fast Track (30 Days)'
      },
      {
        code: 'CEDC Fast Track',
        name: 'CEDC Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 18000,
        standardFee: 18000,
        originalFee: 18000,
        courseFee: 18000,
        fee: 18000,
        duration: '30 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CEDC Fast Track (30 Days)'
      }
    ]
  },
  {
    category: 'Risk Adjustment Training Programmes',
    title: 'Risk Adjustment Training Programmes',
    icon: '📈',
    courses: [
      {
        code: 'HCC',
        name: 'HCC Risk Adjustment Coding',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '30 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Hierarchical Condition Categories (HCC) & RAF score documentation'
      },
      {
        code: 'CRC',
        name: 'CRC – Certified Risk Adjustment Coder',
        oldFee: 12000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 14000,
        fee: 14000,
        duration: '45 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC Medicare Advantage & Commercial Risk Adjustment credential'
      },
      {
        code: 'CRC Fast Track',
        name: 'CRC Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 13500,
        standardFee: 13500,
        originalFee: 13500,
        courseFee: 13500,
        fee: 13500,
        duration: '15 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CRC Fast Track (15 Days)'
      },
      {
        code: 'HCC Fast Track',
        name: 'HCC Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 10000,
        standardFee: 10000,
        originalFee: 10000,
        courseFee: 10000,
        fee: 10000,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'HCC Fast Track (20 Days)'
      }
    ]
  },
  {
    category: 'Other Training Programmes',
    title: 'Other Training Programmes',
    icon: '📚',
    courses: [
      {
        code: 'IVR Specialty',
        name: 'Interventional Radiology Specialty',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '20 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Vascular catheterization & diagnostic/therapeutic IVR coding'
      },
      {
        code: 'CIRCC',
        name: 'CIRCC – Certified Interventional Radiology & Cardiovascular Coder',
        oldFee: 0,
        newFeeNoDiscount: 21000,
        standardFee: 21000,
        originalFee: 21000,
        courseFee: 21000,
        fee: 21000,
        duration: '45 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC credential for interventional radiology & cardiovascular coding'
      },
      {
        code: 'Radiology',
        name: 'Radiology Specialty Coding',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '20-25 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Diagnostic imaging, CT, MRI, Ultrasound & Nuclear Medicine'
      },
      {
        code: 'Anesthesia',
        name: 'Anesthesia Specialty Coding',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '30 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Base units, time calculations, physical status modifiers & pain management'
      },
      {
        code: 'CPB',
        name: 'CPB – Certified Professional Biller',
        oldFee: 15000,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 17500,
        fee: 17500,
        duration: '45 Days',
        examFeeText: '₹72,230 ($838 + ₹1k tx fees)',
        examFee: 72230,
        desc: 'AAPC revenue cycle management & claims life cycle credential'
      },
      {
        code: 'Anatomy Alone',
        name: 'Medical Anatomy Alone',
        oldFee: 7000,
        newFeeNoDiscount: 9000,
        standardFee: 9000,
        originalFee: 9000,
        courseFee: 8000,
        fee: 8000,
        duration: '15 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Human anatomy, medical terminology & body systems foundation'
      },
      {
        code: 'CPT Alone',
        name: 'CPT Coding Alone',
        oldFee: 7000,
        newFeeNoDiscount: 9000,
        standardFee: 9000,
        originalFee: 9000,
        courseFee: 8000,
        fee: 8000,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'AMA CPT procedural coding guidelines & surgical coding rules'
      },
      {
        code: 'ICD Alone',
        name: 'ICD-10-CM Alone',
        oldFee: 7000,
        newFeeNoDiscount: 9000,
        standardFee: 9000,
        originalFee: 9000,
        courseFee: 8000,
        fee: 8000,
        duration: '15 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'ICD-10-CM diagnostic classification & official coding guidelines'
      },
      {
        code: 'Anatomy + PCS',
        name: 'Anatomy + ICD-10-PCS Combined',
        oldFee: 15000,
        newFeeNoDiscount: 18000,
        standardFee: 18000,
        originalFee: 18000,
        courseFee: 17000,
        fee: 17000,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Medical anatomy foundation combined with hospital ICD-10-PCS'
      },
      {
        code: 'Anatomy + CCS',
        name: 'Anatomy + CCS Track',
        oldFee: 27000,
        newFeeNoDiscount: 27000,
        standardFee: 27000,
        originalFee: 27000,
        courseFee: 25000,
        fee: 25000,
        duration: '45 Days',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'Anatomy foundation combined with AHIMA CCS hospital credential'
      },
      {
        code: 'PCS Alone',
        name: 'ICD-10-PCS Alone',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Inpatient procedural coding system (ICD-10-PCS) standalone track'
      },
      {
        code: 'AR calling (with billing)',
        name: 'AR Calling (With Billing)',
        oldFee: 12000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 13500,
        fee: 13500,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Accounts Receivable follow-up & US medical billing processes'
      },
      {
        code: 'AR calling (Without billing)',
        name: 'AR Calling (Without Billing)',
        oldFee: 8000,
        newFeeNoDiscount: 11000,
        standardFee: 11000,
        originalFee: 11000,
        courseFee: 9500,
        fee: 9500,
        duration: '20 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Insurance denial resolution & AR caller voice/process training'
      },
      {
        code: 'CPT + HCPCS',
        name: 'CPT + HCPCS (without ICD)',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '25 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Outpatient procedural CPT & HCPCS Level II coding without ICD'
      },
      {
        code: 'SDS',
        name: 'SDS – Same Day Surgery',
        oldFee: 10000,
        newFeeNoDiscount: 13000,
        standardFee: 13000,
        originalFee: 13000,
        courseFee: 11500,
        fee: 11500,
        duration: '25 to 30 days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Ambulatory surgical center & same-day surgery coding'
      },
      {
        code: 'Home Health Coding',
        name: 'Home Health Coding',
        oldFee: 10000,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 13000,
        fee: 13000,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'OASIS documentation & home health agency clinical coding'
      },
      {
        code: 'Anesthesia+CCS(Fresher)',
        name: 'Anesthesia + CCS (Fresher)',
        oldFee: 28000,
        newFeeNoDiscount: 33000,
        standardFee: 33000,
        originalFee: 33000,
        courseFee: 31000,
        fee: 31000,
        duration: '60 Days',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'Combined Anesthesia specialty & AHIMA CCS hospital track for freshers'
      },
      {
        code: 'Anesthesia+CCS(Exp)',
        name: 'Anesthesia + CCS (Exp in IPDRG)',
        oldFee: 22000,
        newFeeNoDiscount: 26000,
        standardFee: 26000,
        originalFee: 26000,
        courseFee: 24000,
        fee: 24000,
        duration: '45 Days',
        examFeeText: '₹33,915 ($399 USD)',
        examFee: 33915,
        desc: 'Anesthesia + CCS track tailored for coders with prior IPDRG experience'
      },
      {
        code: 'HHC Fast Track',
        name: 'Home Health Coding (HHC) Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 8000,
        standardFee: 8000,
        originalFee: 8000,
        courseFee: 8000,
        fee: 8000,
        duration: '15 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'Home Health Coding (HHC) Fast Track (15 Days)'
      },
      {
        code: 'BCC-H',
        name: 'BCC-H',
        oldFee: 0,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 20000,
        fee: 20000,
        duration: '40 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'BCC-H (40 Days)'
      },
      {
        code: 'CANPC',
        name: 'CANPC – Certified Anesthesia & Pain Management Coder',
        oldFee: 0,
        newFeeNoDiscount: 21000,
        standardFee: 21000,
        originalFee: 21000,
        courseFee: 21000,
        fee: 21000,
        duration: '45 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CANPC – Certified Anesthesia & Pain Management Coder (45 Days)'
      },
      {
        code: 'CCC (Cardiology)',
        name: 'CCC – Certified Cardiology Coder',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCC – Certified Cardiology Coder'
      },
      {
        code: 'CPCO',
        name: 'CPCO – Certified Professional Compliance Officer',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CPCO – Certified Professional Compliance Officer'
      },
      {
        code: 'CHC-B',
        name: 'CHC-B',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CHC-B'
      },
      {
        code: 'CCS-P',
        name: 'CCS-P – Certified Coding Specialist (Physician-based)',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCS-P – Certified Coding Specialist (Physician-based)'
      },
      {
        code: 'RHIA',
        name: 'RHIA – Registered Health Information Administrator',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'RHIA – Registered Health Information Administrator'
      },
      {
        code: 'RHIT',
        name: 'RHIT – Registered Health Information Technician',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'RHIT – Registered Health Information Technician'
      },
      {
        code: 'CCC (Australian Coding)',
        name: 'CCC – Australian Coding',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCC – Australian Coding'
      },
      {
        code: 'HIM',
        name: 'HIM – Health Information Management',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'HIM – Health Information Management'
      },
      {
        code: 'CAIMC',
        name: 'CAIMC',
        oldFee: 0,
        newFeeNoDiscount: 32000,
        standardFee: 32000,
        originalFee: 32000,
        courseFee: 32000,
        fee: 32000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CAIMC (3 Months)'
      }
    ]
  },
  {
    category: 'Denials Management Programmes',
    title: 'Denials Management Programmes',
    icon: '🧾',
    courses: [
      {
        code: 'IP Denials',
        name: 'Inpatient (IP) Denials',
        oldFee: 0,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 15000,
        fee: 15000,
        duration: '45 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Inpatient (IP) Denials (45 Days)'
      },
      {
        code: 'E&M Denials',
        name: 'Evaluation & Management (E&M) Denials',
        oldFee: 0,
        newFeeNoDiscount: 10000,
        standardFee: 10000,
        originalFee: 10000,
        courseFee: 10000,
        fee: 10000,
        duration: '30 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Evaluation & Management (E&M) Denials (30 Days)'
      },
      {
        code: 'Common Denials',
        name: 'Common Denials',
        oldFee: 0,
        newFeeNoDiscount: 15000,
        standardFee: 15000,
        originalFee: 15000,
        courseFee: 15000,
        fee: 15000,
        duration: '45 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'Common Denials (45 Days)'
      }
    ]
  },
  {
    category: 'Clinical Documentation Programmes',
    title: 'Clinical Documentation Programmes',
    icon: '📝',
    courses: [
      {
        code: 'CDI',
        name: 'CDI – Clinical Documentation Integrity',
        oldFee: 0,
        newFeeNoDiscount: 20000,
        standardFee: 20000,
        originalFee: 20000,
        courseFee: 20000,
        fee: 20000,
        duration: '45 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CDI – Clinical Documentation Integrity (45 Days)'
      },
      {
        code: 'CDIP',
        name: 'CDIP – Certified Documentation Integrity Practitioner',
        oldFee: 0,
        newFeeNoDiscount: 28000,
        standardFee: 28000,
        originalFee: 28000,
        courseFee: 28000,
        fee: 28000,
        duration: '65 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CDIP – Certified Documentation Integrity Practitioner (65 Days)'
      },
      {
        code: 'CDEI',
        name: 'CDEI – Certified Documentation Expert Inpatient',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CDEI – Certified Documentation Expert Inpatient'
      },
      {
        code: 'CDEO',
        name: 'CDEO – Certified Documentation Expert Outpatient',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CDEO – Certified Documentation Expert Outpatient'
      }
    ]
  },
  {
    category: 'Billing & Revenue Cycle Programmes',
    title: 'Billing & Revenue Cycle Programmes',
    icon: '💳',
    courses: [
      {
        code: 'CPB (Only Course)',
        name: 'CPB – Course Only (No Exam)',
        oldFee: 0,
        newFeeNoDiscount: 12000,
        standardFee: 12000,
        originalFee: 12000,
        courseFee: 12000,
        fee: 12000,
        duration: '45 Days',
        examFeeText: 'NO EXAM',
        examFee: 0,
        desc: 'CPB – Course Only (No Exam) (45 Days)'
      },
      {
        code: 'CPB Fast Track',
        name: 'CPB Fast Track',
        oldFee: 0,
        newFeeNoDiscount: 8000,
        standardFee: 8000,
        originalFee: 8000,
        courseFee: 8000,
        fee: 8000,
        duration: '15 Days',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CPB Fast Track (15 Days)'
      },
      {
        code: 'RCMS',
        name: 'RCMS – Revenue Cycle Management Specialist',
        oldFee: 0,
        newFeeNoDiscount: 30000,
        standardFee: 30000,
        originalFee: 30000,
        courseFee: 30000,
        fee: 30000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'RCMS – Revenue Cycle Management Specialist (3 Months)'
      },
      {
        code: 'RCMS-KSA',
        name: 'RCMS – KSA',
        // Fee / duration to be set by Admin in Course Fee Rates (0 = not set yet)
        oldFee: 0,
        newFeeNoDiscount: 0,
        standardFee: 0,
        originalFee: 0,
        courseFee: 0,
        fee: 0,
        duration: '',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'RCMS – KSA'
      },
      {
        code: 'CPPM',
        name: 'CPPM – Certified Physician Practice Manager',
        oldFee: 0,
        newFeeNoDiscount: 35000,
        standardFee: 35000,
        originalFee: 35000,
        courseFee: 35000,
        fee: 35000,
        duration: '3 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CPPM – Certified Physician Practice Manager (3 Months)'
      },
      {
        code: 'CCP KSA',
        name: 'CCP KSA',
        oldFee: 0,
        newFeeNoDiscount: 49000,
        standardFee: 49000,
        originalFee: 49000,
        courseFee: 49000,
        fee: 49000,
        duration: '4 Months',
        examFeeText: 'Exam fee to be updated',
        examFee: 0,
        desc: 'CCP KSA (4 Months)'
      }
    ]
  },
  {
    category: 'Medical Coding Internship Programmes',
    title: 'Medical Coding Internship Programmes',
    icon: '🎓',
    courses: [
      {
        code: 'Internship Beginner',
        name: 'Internship Beginner',
        oldFee: 0,
        newFeeNoDiscount: 37000,
        standardFee: 37000,
        originalFee: 0,
        courseFee: 35000,
        fee: 35000,
        duration: '5 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Medical Coding Internship Beginner programme with AAPC certification (5 Months)'
      },
      {
        code: 'Internship Intermediate',
        name: 'Internship Intermediate',
        oldFee: 0,
        newFeeNoDiscount: 45000,
        standardFee: 45000,
        originalFee: 0,
        courseFee: 42000,
        fee: 42000,
        duration: '6 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Medical Coding Internship Intermediate programme with AAPC certification (6 Months)'
      },
      {
        code: 'Internship Advanced',
        name: 'Internship Advanced',
        oldFee: 0,
        newFeeNoDiscount: 50000,
        standardFee: 50000,
        originalFee: 0,
        courseFee: 48000,
        fee: 48000,
        duration: '7 Months',
        examFeeText: '₹70,207 ($814.20 + ₹1k tx fees)',
        examFee: 70207,
        desc: 'Comprehensive Medical Coding Internship Advanced programme with AAPC certification (7 Months)'
      }
    ]
  }
];

// How a course is saved and shown in the forms
export const courseValue = (c) => (c.code === c.name ? c.name : `${c.code} - ${c.name}`);

// Flat list of every course
export const ALL_COURSES = COURSE_CATEGORIES.flatMap(cat =>
  cat.courses.map(c => ({
    ...c,
    category: cat.category,
    categoryTitle: cat.title,
    fullLabel: `${c.code} — ${c.name}`
  }))
);

// Is this saved course one of the choices of a form's course dropdown?
const COURSE_VALUES = new Set(ALL_COURSES.map(courseValue));
export const isListedCourse = (course) => COURSE_VALUES.has(course);

// Trainer Courses for Demo booking and faculty allocation
export const TRAINER_COURSES = ALL_COURSES.map(c => ({
  key: c.code,
  label: `${c.code} — ${c.name}`,
  category: c.category
}));

// Quick lookup map by code
export const COURSE_BY_CODE = ALL_COURSES.reduce((acc, c) => {
  acc[c.code.toUpperCase()] = c;
  return acc;
}, {});

// Aliases for short codes
if (COURSE_BY_CODE['AMCT ADVANCED (CLASSROOM)']) {
  COURSE_BY_CODE['AMCT'] = COURSE_BY_CODE['AMCT ADVANCED (CLASSROOM)'];
  COURSE_BY_CODE['AMCT ADVANCED'] = COURSE_BY_CODE['AMCT ADVANCED (CLASSROOM)'];
}
if (COURSE_BY_CODE['AMCT BEGINNER (CLASSROOM)']) {
  COURSE_BY_CODE['AMCT BEGINNER'] = COURSE_BY_CODE['AMCT BEGINNER (CLASSROOM)'];
}
if (COURSE_BY_CODE['AMCT INTERMEDIATE (CLASSROOM)']) {
  COURSE_BY_CODE['AMCT INTERMEDIATE'] = COURSE_BY_CODE['AMCT INTERMEDIATE (CLASSROOM)'];
}

// Helper to format course name nicely
export const formatCourseDisplay = (courseStr = '') => {
  if (!courseStr) return '';
  const clean = courseStr.trim().toUpperCase();
  if (COURSE_BY_CODE[clean]) {
    return `${COURSE_BY_CODE[clean].code} — ${COURSE_BY_CODE[clean].name}`;
  }
  return courseStr;
};

// Check if a course is a Specialty Course vs a Fresher / Foundation Track
export function isSpecialtyCourse(course) {
  if (!course) return false;
  const c = String(course).toLowerCase();
  if (c.includes('fresher') || c.includes('beginner') || c.includes('foundation')) {
    return false;
  }
  const specialtyKeys = [
    'surgery', 'cgsc', 'cpma', 'auditing', 'emergency', 'ed profee', 'ed facility',
    'em ip', 'cedc', 'cemc', 'e/m', 'ed&e/m', 'cpc+ed', 'cpc+e/m', 'ip-drg', 'ipdrg',
    'ip specialty', 'ccs', 'hcc', 'crc', 'risk adjustment', 'ivr', 'radiology',
    'anesthesia', 'canpc', 'cobgc', 'cpcd', 'cardiology', 'orthopedic', 'pediatrics',
    'specialty', 'exp in ipdrg'
  ];
  return specialtyKeys.some((k) => c.includes(k));
}

