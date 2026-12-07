// Call types (purpose of the call) and the scorecard the AI uses for each.
//
// An HR picks the call type when uploading a recording (New enquiry, Follow-up,
// Demo / visit, Fees collection, Student support, Other). The AI then judges the
// call ONLY against that purpose — a fees-collection call is not marked down for
// "no demo offer". Recordings without a type (phone sync, dialler, older uploads)
// are analysed in "auto" mode: the AI first decides which type the call is, then
// scores it with that type's scorecard (one request, see buildSpec('auto')).
//
// Recordings analysed before call types existed have no ai.category; they were
// scored with the new-enquiry scorecard (same area keys), so they count as
// 'new_enquiry' in reports.

export const SHARED_OBJECTIONS = {
  fees: 'Fees', timing: 'Batch timing', location: 'Location / travel', placement: 'Placement / job',
  course_duration: 'Course duration', family_permission: 'Family permission', joined_elsewhere: 'Joined elsewhere',
  not_interested: 'Not interested', needs_time: 'Needs time to decide',
  financial_difficulty: 'Money problem / salary delay', course_dissatisfaction: 'Unhappy with classes / trainer',
  already_paid: 'Says already paid', other: 'Other'
};

export const CALL_CATEGORIES = {
  new_enquiry: {
    label: 'New enquiry',
    description: 'First call to a fresh lead / enquiry',
    goal: 'First conversation with a candidate who has just enquired. The HR should introduce ThoughtFlows, understand the candidate (education, job goal, background), explain the right course, fees and placement support, handle doubts, and book a demo class or branch visit with a fixed follow-up time.',
    personLabel: 'Candidate',
    interestLabels: { hot: 'Hot — ready to join', warm: 'Warm — interested', cold: 'Cold — not interested', unknown: 'Interest unclear' },
    areas: {
      opening: 'Opening & introduction',
      needDiscovery: 'Understanding the candidate',
      courseExplanation: 'Course explanation',
      objectionHandling: 'Handling doubts / objections',
      demoPush: 'Demo / visit invitation',
      closing: 'Closing & next step',
      tone: 'Tone & politeness'
    },
    mistakes: {
      no_introduction: 'Did not introduce self / ThoughtFlows',
      no_need_discovery: 'Did not ask about education, job goal or background',
      unclear_course_info: 'Course details not explained clearly',
      fee_not_explained: 'Fees / offers not explained clearly',
      no_placement_info: 'Placement / career scope not explained',
      objection_not_handled: "Candidate's doubt or objection not handled",
      no_demo_offer: 'Did not offer a demo class or branch visit',
      no_next_step: 'No clear next step agreed',
      no_followup_time: 'No follow-up date / time fixed',
      talked_too_much: 'Talked too much, did not listen',
      rushed_call: 'Call was rushed',
      poor_tone: 'Tone was not polite / confident',
      wrong_information: 'Gave wrong or doubtful information',
      pressure_selling: 'Too much pressure on the candidate'
    },
    results: {
      demo_booked: 'Demo booked', visit_booked: 'Branch visit booked', will_join: 'Will join / pay',
      call_back: 'Call back fixed', thinking: 'Still thinking', not_interested: 'Not interested'
    }
  },

  follow_up: {
    label: 'Follow-up',
    description: 'Follow-up with an existing lead who has not joined yet',
    goal: 'Follow-up with a lead who was already counselled before but has not joined. The HR should refer to the earlier conversation (not repeat the full pitch), find out what is stopping the candidate, solve that doubt, create genuine urgency (batch start, offer, seats) and get a clear commitment — joining / payment, demo, visit, or a fixed next call date.',
    personLabel: 'Candidate',
    interestLabels: { hot: 'Hot — ready to join', warm: 'Warm — still deciding', cold: 'Cold — dropping off', unknown: 'Interest unclear' },
    areas: {
      recall: 'Recalled the last conversation',
      blockerDiscovery: 'Found what is stopping them',
      objectionHandling: 'Solved the doubt / objection',
      urgency: 'Created urgency (batch / offer)',
      commitment: 'Got a clear commitment',
      followupFixed: 'Fixed the next date / time',
      tone: 'Tone & politeness'
    },
    mistakes: {
      no_reference_to_last_call: 'Did not refer to the earlier conversation',
      repeated_full_pitch: 'Repeated the full pitch again',
      blocker_not_asked: 'Did not ask why they have not joined',
      objection_not_handled: "Candidate's doubt or objection not handled",
      no_urgency: 'No batch date / offer / urgency given',
      no_commitment: 'No commitment taken',
      no_followup_time: 'No follow-up date / time fixed',
      pressure_selling: 'Too much pressure on the candidate',
      wrong_information: 'Gave wrong or doubtful information',
      poor_tone: 'Tone was not polite / confident'
    },
    results: {
      joined_paid: 'Joined / paid', will_join: 'Will join (date given)', demo_booked: 'Demo booked',
      visit_booked: 'Branch visit booked', call_back: 'Call back fixed', thinking: 'Still thinking',
      joined_elsewhere: 'Joined elsewhere', not_interested: 'Not interested'
    }
  },

  demo_visit: {
    label: 'Demo / visit',
    description: 'Confirming or following up a demo class or branch visit',
    goal: 'Call about a booked demo class or branch visit — confirming it, reminding, rescheduling, or following up after it. The HR should confirm the exact date, time and branch address / online link, tell the candidate what will happen and what to bring, invite the parent / decision-maker if needed, and after the demo ask for feedback and move towards admission.',
    personLabel: 'Candidate',
    interestLabels: { hot: 'Hot — will attend / join', warm: 'Warm — may attend', cold: 'Cold — likely no-show', unknown: 'Interest unclear' },
    areas: {
      confirmation: 'Confirmed date, time & place / link',
      expectationSetting: 'Explained what happens in the demo / visit',
      detailsShared: 'Shared address / link / what to bring',
      decisionMaker: 'Involved parent / decision-maker',
      objectionHandling: 'Handled doubts / objections',
      closing: 'Moved towards admission / next step',
      tone: 'Tone & politeness'
    },
    mistakes: {
      date_time_not_confirmed: 'Date / time not clearly confirmed',
      address_or_link_not_shared: 'Address / map / online link not shared',
      no_expectation_set: 'Did not explain what happens in the demo',
      decision_maker_not_asked: 'Did not ask who else should come / decide',
      no_feedback_asked: 'Did not ask for demo feedback (after the demo)',
      objection_not_handled: "Candidate's doubt or objection not handled",
      no_next_step: 'No clear next step agreed',
      wrong_information: 'Gave wrong or doubtful information',
      poor_tone: 'Tone was not polite / confident'
    },
    results: {
      confirmed: 'Confirmed', rescheduled: 'Rescheduled', attended_will_join: 'Attended — will join',
      attended_thinking: 'Attended — still thinking', no_show: 'Did not attend', cancelled: 'Cancelled'
    }
  },

  fees_collection: {
    label: 'Fees collection',
    description: 'Collecting pending fees / instalments from a student',
    goal: 'Call to an admitted student (or parent) about pending fees or an instalment. The HR should confirm they are speaking to the right person, state the exact pending amount and due date, ask the reason if payment is late, offer payment options (UPI, bank transfer, card, EMI / instalment split) where allowed, and get a FIRM commitment — exact amount, exact date and payment mode — while staying polite and never threatening. If the student is unhappy with the course, note it and escalate instead of arguing.',
    personLabel: 'Student',
    interestLabels: { hot: 'Will pay soon', warm: 'Unsure / delaying', cold: 'At risk — may not pay', unknown: 'Unclear' },
    areas: {
      verification: 'Verified student & pending dues',
      amountClarity: 'Stated amount & due date clearly',
      reasonDiscovery: 'Asked reason for delay',
      paymentOptions: 'Offered payment modes / instalment',
      commitment: 'Got firm amount + date commitment',
      politeFirm: 'Polite but firm (no threats)'
    },
    mistakes: {
      no_amount_stated: 'Pending amount not stated clearly',
      no_due_date: 'Due date not mentioned',
      reason_not_asked: 'Did not ask why payment is late',
      no_payment_options: 'Did not offer payment modes / instalment',
      no_firm_commitment: 'No firm amount + date commitment',
      accepted_vague_promise: 'Accepted a vague promise ("I will pay soon")',
      no_followup_time: 'No reminder / follow-up date fixed',
      wrong_fee_info: 'Wrong or doubtful fee information',
      complaint_not_escalated: 'Course complaint not noted / escalated',
      threatening_tone: 'Rude, threatening or embarrassing tone',
      poor_tone: 'Tone was not polite / confident'
    },
    results: {
      paid_on_call: 'Paid during the call', promised: 'Promised full payment (date given)',
      partial_promise: 'Promised part payment', delay_requested: 'Asked for more time (no date)',
      refused: 'Refused to pay', dispute: 'Dispute / complaint', discontinuing: 'Wants to discontinue'
    },
    // Fees calls also record the payment promise (amount / date / mode)
    tracksPayment: true
  },

  student_support: {
    label: 'Student support',
    description: 'Admitted student — doubts, classes, documents, placement, complaints',
    goal: 'Call with an admitted student about a doubt, class schedule, documents / certificates, exam, placement or a complaint. The HR should understand the problem fully, give correct information or a solution, take ownership (escalate to the right team when needed), give a clear timeline and check the student is satisfied before ending.',
    personLabel: 'Student',
    interestLabels: { hot: 'Satisfied', warm: 'Partly satisfied', cold: 'Unhappy', unknown: 'Unclear' },
    areas: {
      understanding: 'Understood the problem',
      solution: 'Correct solution / information',
      ownership: 'Took ownership / escalated',
      timeline: 'Gave a clear timeline',
      closureCheck: 'Checked student is satisfied',
      tone: 'Empathy & politeness'
    },
    mistakes: {
      problem_not_understood: 'Did not understand the problem fully',
      wrong_information: 'Gave wrong or doubtful information',
      no_ownership: 'Passed the problem on without ownership',
      not_escalated: 'Needed escalation but did not escalate',
      no_timeline: 'No timeline / date given',
      no_closure_check: 'Did not check the student is satisfied',
      argued_with_student: 'Argued with the student',
      poor_tone: 'Tone was not polite / empathetic'
    },
    results: {
      resolved: 'Resolved on the call', escalated: 'Escalated to the right team',
      pending: 'Pending — will get back', not_resolved: 'Not resolved'
    }
  },

  other: {
    label: 'Other',
    description: 'Any other business call',
    goal: 'A business call that does not fit the other types. The HR should introduce themselves, state the purpose clearly, listen, give correct information and agree a clear next step politely.',
    personLabel: 'Caller',
    interestLabels: { hot: 'Positive', warm: 'Neutral', cold: 'Negative', unknown: 'Unclear' },
    areas: {
      opening: 'Opening & introduction',
      purpose: 'Purpose stated clearly',
      listening: 'Listening',
      accuracy: 'Correct information',
      closing: 'Closing & next step',
      tone: 'Tone & politeness'
    },
    mistakes: {
      no_introduction: 'Did not introduce self / ThoughtFlows',
      purpose_unclear: 'Purpose of the call not clear',
      talked_too_much: 'Talked too much, did not listen',
      wrong_information: 'Gave wrong or doubtful information',
      no_next_step: 'No clear next step agreed',
      poor_tone: 'Tone was not polite / confident'
    },
    results: { done: 'Purpose completed', call_back: 'Call back fixed', pending: 'Pending', no_result: 'No result' }
  }
};

export const CATEGORY_KEYS = Object.keys(CALL_CATEGORIES);
export const isCategory = (k) => CATEGORY_KEYS.includes(k);

// Category a stored recording is counted under in reports
export const effectiveCategory = (rec) => {
  const c = rec?.ai?.category || rec?.callCategory;
  return isCategory(c) ? c : 'new_enquiry';
};

// Union of all mistake / result labels (reports across every type)
export const ALL_MISTAKES = Object.assign({}, ...CATEGORY_KEYS.map((k) => CALL_CATEGORIES[k].mistakes));
export const ALL_RESULTS = Object.assign({}, ...CATEGORY_KEYS.map((k) => CALL_CATEGORIES[k].results));

// What the browser needs to label reports
export function publicCategories() {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => {
    const c = CALL_CATEGORIES[k];
    return [k, { label: c.label, description: c.description, personLabel: c.personLabel, interestLabels: c.interestLabels, areas: c.areas, mistakes: c.mistakes, results: c.results, tracksPayment: Boolean(c.tracksPayment) }];
  }));
}

// ---- Prompt + response schema for Gemini --------------------------------------

const BASE = `You are a senior quality coach at ThoughtFlows, a medical coding training academy in India (branches in Tamil Nadu, Kerala, Andhra Pradesh, Telangana, Maharashtra and Online; courses such as AMCT, CPC and other medical coding / clinical research courses). The audio is a phone call made or received by one of our HR / admission / accounts staff.

Listen to the whole call (it may be in Tamil, Telugu, Malayalam, Hindi, Kannada, English or mixed) and return JSON only.`;

const rubric = (key) => {
  const c = CALL_CATEGORIES[key];
  return `### ${key} — ${c.label}
Purpose: ${c.goal}
Score areas (0-10 each): ${Object.entries(c.areas).map(([k, v]) => `${k} = ${v}`).join('; ')}
Allowed mistake codes: ${Object.keys(c.mistakes).join(', ')}
Allowed result codes: ${Object.keys(c.results).join(', ')} (or none)
interest means: hot = ${c.interestLabels.hot}; warm = ${c.interestLabels.warm}; cold = ${c.interestLabels.cold}`;
};

const COMMON_RULES = `Rules:
- Write everything in simple English that an Indian HR team understands.
- connection: "connected" for a real conversation; "not_connected" for no answer, busy, switched off, voicemail or ringing only; "wrong_number"; "unrelated" for anything that is not a ThoughtFlows business call.
- If not connected / wrong number / unrelated: set score and all area scores to 0, keep lists empty, outcome.result "none", and explain briefly in summary.
- detectedCategory: which call type this call ACTUALLY is, judged from what was said (one of: ${CATEGORY_KEYS.join(', ')}).
- score: overall 0-10 for how well the staff member handled the call FOR ITS PURPOSE (10 = excellent). Be fair and strict — an average call is about 6.
- scores: 0-10 for each area of the scorecard. Give 0 only if the area was needed but completely missed. Leave areas that do not belong to the scorecard out.
- wentWell: 1-4 short points the staff member did well.
- improve: 1-5 specific, practical tips for THIS staff member based on THIS call (what to say or do differently next time). Quote short phrases from the call where useful.
- mistakes: codes only from the scorecard's allowed list, only if they really happened.
- candidate.name: the candidate / student's name exactly as said or used in the call (e.g. "Priya", "Rahul Kumar"), "" if their name is never said. Never put the HR's name here.
- candidate.phone: a mobile number said for the candidate in the call (digits only), "" if none.
- candidate.interest: hot / warm / cold / unknown, with the meaning given for this call type.
- candidate.objections: codes only from: ${Object.keys(SHARED_OBJECTIONS).join(', ')}.
- outcome.result: one result code from the scorecard's list that best describes how the call ended.
- outcome.amount: rupee amount paid or promised on the call (number, 0 if none). outcome.date: the date promised / agreed in words as said (e.g. "10 December", "next Monday"), "" if none. outcome.mode: payment mode mentioned (UPI, bank transfer, card, cash, EMI …), "" if none. outcome.reason: main reason given for a delay, refusal or problem, "" if none.
- nextAction: one line — the best next step for this person.
- transcript: an English translation of the key parts of the conversation as short lines "HR: ..." / "{PERSON}: ...", at most 20 lines.`;

export function buildPrompt(category) {
  if (category === 'auto') {
    return `${BASE}

The call type was NOT given. First decide which call type it is (detectedCategory), then judge the call with THAT type's scorecard below, and set category to the same value.

${CATEGORY_KEYS.map(rubric).join('\n\n')}

${COMMON_RULES.replace('{PERSON}', 'Candidate / Student')}`;
  }
  const c = CALL_CATEGORIES[category];
  return `${BASE}

The staff member uploaded this as a **${c.label}** call. Judge it ONLY against this purpose — do not mark them down for things that belong to other call types (for example, do not expect a demo invitation on a fees call). If the call is clearly a different type, still score it with this scorecard but report the real type in detectedCategory.

${rubric(category)}

${COMMON_RULES.replace('{PERSON}', c.personLabel)}`;
}

export function buildSchema(category) {
  const keys = category === 'auto' ? CATEGORY_KEYS : [category];
  const areaKeys = [...new Set(keys.flatMap((k) => Object.keys(CALL_CATEGORIES[k].areas)))];
  const mistakeKeys = [...new Set(keys.flatMap((k) => Object.keys(CALL_CATEGORIES[k].mistakes)))];
  const resultKeys = ['none', ...new Set(keys.flatMap((k) => Object.keys(CALL_CATEGORIES[k].results)))];
  const single = category !== 'auto';
  return {
    type: 'OBJECT',
    properties: {
      connection: { type: 'STRING', enum: ['connected', 'not_connected', 'wrong_number', 'unrelated'] },
      detectedCategory: { type: 'STRING', enum: CATEGORY_KEYS },
      ...(single ? {} : { category: { type: 'STRING', enum: CATEGORY_KEYS } }),
      language: { type: 'STRING' },
      summary: { type: 'STRING' },
      score: { type: 'NUMBER' },
      scores: {
        type: 'OBJECT',
        properties: Object.fromEntries(areaKeys.map((k) => [k, { type: 'NUMBER' }])),
        ...(single ? { required: areaKeys } : {})
      },
      wentWell: { type: 'ARRAY', items: { type: 'STRING' } },
      improve: { type: 'ARRAY', items: { type: 'STRING' } },
      mistakes: { type: 'ARRAY', items: { type: 'STRING', enum: mistakeKeys } },
      candidate: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          phone: { type: 'STRING' },
          interest: { type: 'STRING', enum: ['hot', 'warm', 'cold', 'unknown'] },
          objections: { type: 'ARRAY', items: { type: 'STRING', enum: Object.keys(SHARED_OBJECTIONS) } },
          notes: { type: 'STRING' }
        },
        required: ['interest', 'objections']
      },
      outcome: {
        type: 'OBJECT',
        properties: {
          result: { type: 'STRING', enum: resultKeys },
          amount: { type: 'NUMBER' },
          date: { type: 'STRING' },
          mode: { type: 'STRING' },
          reason: { type: 'STRING' }
        },
        required: ['result']
      },
      nextAction: { type: 'STRING' },
      transcript: { type: 'STRING' }
    },
    required: ['connection', 'detectedCategory', ...(single ? [] : ['category']), 'summary', 'score', 'scores', 'wentWell', 'improve', 'mistakes', 'candidate', 'outcome', 'nextAction']
  };
}

const clamp = (n) => Math.max(0, Math.min(10, Math.round((Number(n) || 0) * 10) / 10));
const strList = (a, max) => (Array.isArray(a) ? a.map((x) => String(x || '').trim()).filter(Boolean).slice(0, max) : []);

// Gemini's reply → the `ai` object stored on the recording.
// chosen: the call type the HR picked ('' = not given → auto)
export function cleanResult(raw, chosen) {
  const connection = ['connected', 'not_connected', 'wrong_number', 'unrelated'].includes(raw.connection) ? raw.connection : 'unrelated';
  const detected = isCategory(raw.detectedCategory) ? raw.detectedCategory : '';
  const category = isCategory(chosen) ? chosen : (isCategory(raw.category) ? raw.category : (detected || 'other'));
  const cat = CALL_CATEGORIES[category];
  const scored = connection === 'connected';
  // Older reports read callType: keep it filled in
  const callType = !scored ? (connection === 'unrelated' ? 'other' : connection) : (category === 'new_enquiry' ? 'counselling' : category === 'follow_up' ? 'follow_up' : category);
  const amount = Math.max(0, Math.round(Number(raw.outcome?.amount) || 0));
  return {
    category,
    categorySource: isCategory(chosen) ? 'chosen' : 'detected',
    detectedCategory: detected,
    connection,
    callType,
    scored,
    language: String(raw.language || '').slice(0, 60),
    summary: String(raw.summary || '').slice(0, 2000),
    score: scored ? clamp(raw.score) : null,
    // An area the AI left out stays empty (not 0) so it does not pull averages down
    scores: Object.fromEntries(Object.keys(cat.areas).map((k) => [k, scored && raw.scores?.[k] != null ? clamp(raw.scores[k]) : null])),
    wentWell: strList(raw.wentWell, 4),
    improve: strList(raw.improve, 5),
    mistakes: strList(raw.mistakes, 14).filter((m) => cat.mistakes[m]),
    candidate: {
      name: String(raw.candidate?.name || '').replace(/[^\p{L}\s.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80),
      phone: (() => { const d = String(raw.candidate?.phone || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; })(),
      interest: ['hot', 'warm', 'cold', 'unknown'].includes(raw.candidate?.interest) ? raw.candidate.interest : 'unknown',
      objections: strList(raw.candidate?.objections, 10).filter((o) => SHARED_OBJECTIONS[o]),
      notes: String(raw.candidate?.notes || '').slice(0, 600)
    },
    outcome: {
      result: scored && cat.results[raw.outcome?.result] ? raw.outcome.result : '',
      amount: scored ? amount : 0,
      date: String(raw.outcome?.date || '').slice(0, 80),
      mode: String(raw.outcome?.mode || '').slice(0, 60),
      reason: String(raw.outcome?.reason || '').slice(0, 300)
    },
    nextAction: String(raw.nextAction || '').slice(0, 400),
    transcript: String(raw.transcript || '').slice(0, 12000)
  };
}
