// Reads the CCCP "Scheduled List" and "Placed Data" workbooks (.xlsx from Google Sheets)
// into clean rows for the Placement Tracker. Every tab is read by its own header row, so
// column order may differ from month to month. Columns that are not listed below
// (e.g. Aadhar No, Pan No, payment columns) are never read.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const cell = (v) => { const t = text(v); return /^-?\d+\.0$/.test(t) ? t.slice(0, -2) : /^[-–—.]+$/.test(t) ? '' : t; };
const squash = (v) => text(v).toLowerCase().replace(/[^a-z0-9]/g, '');
const pad = (n) => String(n).padStart(2, '0');

export const monthNo = (v) => {
  const t = text(v).toLowerCase().replace(/[^a-z]/g, '');
  if (t.length < 3) return 0;
  return MONTHS.findIndex((m) => m.startsWith(t.slice(0, 3)) && (m.startsWith(t) || t.startsWith(m.slice(0, 3)))) + 1;
};

// 'Jan 2', 'October 9', 'July 28th', '29.09.2026', '6 Jan' or an Excel date → YYYY-MM-DD ('' when it is not one date).
// near = the tab's month: a December date on the January tab belongs to the year before.
export function sheetDate(v, year, near = 0) {
  const t = text(v);
  let y = 0, m = 0, d = 0, hit;
  if ((hit = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) [y, m, d] = hit.slice(1).map(Number);
  else if ((hit = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/))) { d = +hit[1]; m = +hit[2]; y = +hit[3] < 100 ? 2000 + +hit[3] : +hit[3]; }
  else if ((hit = t.match(/^([a-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?$/i))) { m = monthNo(hit[1]); d = +hit[2]; }
  else if ((hit = t.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]{3,9})$/i))) { m = monthNo(hit[2]); d = +hit[1]; }
  if (!m || !d || m > 12 || d > new Date(2024, m, 0).getDate()) return '';
  if (!y || Math.abs(y - year) > 1) y = year;
  // The sheet shows only day and month, so a wrong hidden year is corrected from the tab's month
  if (near) y = m - near >= 7 ? year - 1 : m - near <= -9 ? year + 1 : year;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export const phonesOf = (v) => {
  const parts = text(v).split(/[/,;]|\s{2,}/).map((x) => x.replace(/\D/g, '')).filter((x) => x.length >= 10).map((x) => (x.length > 10 && x.startsWith('91') ? x.slice(-10) : x));
  return [...new Set(parts)];
};

// ---- names ----
const BRANCHES = [
  [/^on+l*ine/, 'Online'], [/svm|saravan/, 'Saravanampatti'], [/hopes|hopecollege/, 'Hopes'], [/gpm|gandhi/, 'Gandhipuram'], [/trichy|tiruch/, 'Trichy'], [/salem/, 'Salem'],
  [/dsnr|dils[hu]*k/, 'Dilsukhnagar'], [/am+e*rpet|^hyd|hyderabad|^amp$/, 'Ameerpet'], [/tpt|tirupat/, 'Tirupati'], [/vizag|visakh|vskp/, 'Vizag'],
  [/tvm|trivand|thiruvan/, 'Trivandrum'], [/kochi|cochin|ernak/, 'Kochi'], [/kolh|kolla/, 'Kollapur'], [/pune/, 'Pune'], [/theni/, 'Theni']
];
export const branchName = (v) => { const k = squash(v); return k ? BRANCHES.find(([rx]) => rx.test(k))?.[1] || '' : ''; };
// 'MEGHA' → 'Megha', 'Srujana_Tejaswini' → 'Srujana / Tejaswini'
export const personName = (v) => cell(v).split(/\s*[-_/&,]\s*/).filter((x) => x && !/^np$/i.test(x)).map((x) => x.toLowerCase().replace(/(^|[\s.])([a-z])/g, (_, a, b) => a + b.toUpperCase())).join(' / ');

const COMPANIES = [
  [/^s2m/, 'S2M Healthcare'], [/^access/, 'Access Healthcare'], [/^omega/, 'Omega Healthcare'], [/^medcode/, 'Medcode Services'], [/^(ntt)/, 'NTT Data'],
  [/^(vee?|vee?health|veehealth|veehealthcare|veeheakth)tech?(nology|k)?$|^veehea|^veetec|^veetek|^vtech/, 'Vee HealthTek'], [/^(corro|corre)/, 'Corro Health'], [/^(gebbs|rndopt)/, 'Gebbs Healthcare'],
  [/^nyx/, 'NYX Solutions'], [/^r1rcm/, 'R1 RCM'], [/^novelit|^placedinnovelit/, 'Novelite RCM'], [/^equali[sz]e/, 'Equalise RCM'], [/^cotiviti/, 'Cotiviti'], [/^medlearn/, 'Medlearn Vision'],
  [/^(carecode|codecarepro)/, 'Carecode Pro'], [/^ars/, 'ARS Medical Billing and Coding'], [/^(mnw|mahendra)/, 'Mahendra Next Wealth'], [/^logix/, 'Logix Health'], [/^spyhealth/, 'Spyhealth'],
  [/^deccan/, 'Deccan I Services'], [/^optum/, 'Optum'], [/^amps/, 'AMPS Healthcare'], [/^phycare/, 'Phycare Solutions'], [/^fedora/, 'Fedora Healthcare'], [/^xbp/, 'XBP Solutions'], [/^waterlab/, 'Waterlabs'],
  [/^eclat/, 'Eclat Health Solutions'], [/^ags/, 'AGS Healthcare'], [/^(infinix|infinx|infinex)/, 'Infinx Healthcare'], [/^kcatchu/, 'KCatchu Technologies'], [/^medvance/, 'Medvance Health'], [/^exl/, 'EXL Services'],
  [/^scientificere/, 'Scientific Erevna'], [/^horizon/, 'Horizon'], [/^datamars/, 'Data Marshall'], [/^(vnsoft)/, 'VN Softverg Technology'], [/^prime?rose/, 'Primrose Healthcare Solutions'],
  [/^incessant/, 'Incessant Healthcare'], [/^vkr/, 'VKR Services'], [/^ventra/, 'Ventra Health'], [/^chirok/, 'Chirok Health'], [/^synthesis/, 'Synthesis Healthcare'], [/^iks/, 'IKS Healthcare'],
  [/^zypher/, 'Zyphercode'], [/^starmark/, 'Starmark'], [/^svr/, 'SVR IT Solutions'], [/^medstar/, 'Medstar RCM'], [/^decipher/, 'Decipher Health'], [/^ksrcm/, 'KS RCM'], [/^gravita/, 'Gravita Oasis'],
  [/^(cybert)/, 'Cyber Track Tech'], [/^medmetrix/, 'Medmetrix'], [/^(hamil?y|hamley|hamly|hbs$)/, 'Hamily Business Solutions'], [/^acidus/, 'AcidusMS'], [/^clarus/, 'Clarus RCM'], [/^zealous/, 'Zealous Healthcare'],
  [/^firstsource/, 'First Source'], [/^zenmed/, 'Zenmed Solutions'], [/^(bis$|businessinteg)/, 'Business Integrity Services'], [/^teleperf/, 'Teleperformance'], [/^intent/, 'Intent Healthcare'],
  [/^pro(1|one)/, 'Pro 1 Services'], [/^(ajuba|coronis)/, 'Coronis Ajuba'], [/^dynamed/, 'Dynamed'], [/^calpion/, 'Calpion'], [/^sagility/, 'Sagility'], [/^(enigma|ehs)/, 'Enigma Healthcare Solutions'],
  [/^codegenz/, 'Code-Genz Technologies'], [/^opticlaim/, 'Opticlaim Business Solution'], [/^alphamed/, 'Alpha Med RCM'], [/^ascentb/, 'Ascent Business Solutions'], [/^qmatri/, 'Q Matrix'],
  [/^(jaisvana|jyesvana)/, 'Jyesvana IT Solutions'], [/^(premiera|primera|primeera)/, 'Prime Era'], [/^integ/, 'Integrated Matrix'], [/^redroad/, 'Redroad Healthcare Solutions'], [/^lionix/, 'Lionix LLP'],
  [/^global/, 'Global Healthcare'], [/^maxenra/, 'Maxenra']
];
export function companyName(v) {
  const t = cell(v).replace(/^\*+|\*+$/g, '');
  const k = squash(t);
  if (!k) return '';
  return COMPANIES.find(([rx]) => rx.test(k))?.[1] || t;
}

const CITIES = [[/chennai/i, 'Chennai'], [/coimbatore|\bcbe\b/i, 'Coimbatore'], [/trichy/i, 'Trichy'], [/bangalore|bengaluru|\bblr\b/i, 'Bangalore'], [/hyderabad|\bhyd\b/i, 'Hyderabad'], [/salem/i, 'Salem'], [/trivandrum|\btvm\b/i, 'Trivandrum'],
  [/kochi/i, 'Kochi'], [/vizag/i, 'Vizag'], [/madurai/i, 'Madurai'], [/dindigul/i, 'Dindigul'], [/tanjore/i, 'Tanjore'], [/thirunelveli/i, 'Tirunelveli'], [/karimnagar/i, 'Karimnagar'], [/\bwfh\b|work from home/i, 'Work from home']];
const citiesIn = (t) => CITIES.filter(([rx]) => rx.test(t)).map(([, n]) => n).join(', ');

const yesNo = (v) => { const t = squash(v); return /^(yes|done|sent|updated)/.test(t) ? 'Yes' : /^(no|notdone|notyet|notupdated)/.test(t) ? 'No' : ''; };
export const streamName = (v) => { const k = squash(v); return !k ? '' : /^both/.test(k) ? 'Both' : /^non/.test(k) ? 'Non Life Science' : /life/.test(k) ? 'Life Science' : ''; };
export const certifiedName = (v) => { const k = squash(v); return !k ? '' : /^both/.test(k) ? 'Both' : /^(non|no$|notcert)/.test(k) ? 'Non Certified' : /certi|^yes|cpc|ccs|crc|cic/.test(k) ? 'Certified' : ''; };
export const experienceName = (v) => { const k = squash(v); return !k ? '' : /both|fresher.*exper/.test(k) ? 'Both' : /exper/.test(k) ? 'Experienced' : /fresh/.test(k) ? 'Fresher' : ''; };

// ---- interview status: 600+ ways of writing it in the sheet → one of these ----
export const SCHEDULE_STATUSES = ['Shortlisted', 'Scheduled', 'No response', 'Waiting for result', 'On hold', 'Selected', 'Waiting for offer', 'Joined', 'Selected, not joined', 'Rejected', 'Not attended', 'Not interested', 'Not eligible', 'Company not processed', 'Vacancies closed', 'Already placed'];
export function scheduleStatus(raw) {
  const t = text(raw).toLowerCase().replace(/[_]/g, ' ');
  if (!t || /^[-–.]+$/.test(t)) return 'Shortlisted';
  const sel = /\bselect|got select|\bselcted/.test(t) && !/not\s*select/.test(t);
  if (/^(not|no) (yet )?schedul/.test(t)) return 'Shortlisted';
  if (sel && /for .*round|not at+end/.test(t)) return /not at+end/.test(t) ? 'Not attended' : 'Waiting for result';
  if (sel && /(not?|n't)\s*(yet\s*|gonna\s*|going to\s*)?(join|int[e]?rest|willing)|declin|drop/.test(t)) return 'Selected, not joined';
  if (sel && /assess?ment|1st round|first round|for (hr|2nd|second|next)/.test(t)) return /not? attend/.test(t) ? 'Not attended' : 'Waiting for result';
  if (sel && /offer|\bol\b/.test(t)) return 'Waiting for offer';
  if (sel && /hold/.test(t)) return 'On hold';
  if (sel) return 'Selected';
  if (/^joined/.test(t)) return 'Joined';
  if (/reject|not\s*select|not cleared|didn'?t clear|failed|not qualified|disqualif/.test(t)) return 'Rejected';
  if (/placed/.test(t) && !/not placed/.test(t)) return 'Already placed';
  if (/not? allowed|no[nt][\s-]*el[ie]?gi?b|not suit/.test(t)) return 'Not eligible';
  if (/not?t? int[e]?rest|not willing|not going|no need placement|not accepted|denied|discontinu/.test(t)) return 'Not interested';
  if (/not?t? ?(yet )?proc|not? process|process (hold|closed)|not conducted/.test(t)) return /hold/.test(t) ? 'On hold' : 'Company not processed';
  if (/did ?n'?t process/.test(t)) return 'Company not processed';
  if (/vacanc|vacnc|closed|position fill/.test(t)) return 'Vacancies closed';
  if (/not?\s*at+end|did ?n'?o?t attend|not attening|absent|no show/.test(t) || t === 'no') return 'Not attended';
  if (/offer letter|(waiting?|waitin) for (the )?(\w+ )?(offer|ol)\b|\bwith ol\b/.test(t)) return 'Waiting for offer';
  if (/waiting for (the )?(final |interview )?(res|update|2nd|3rd|second|next|mail)|waiting result|given ass|attended|results? (await|pending)|next round|still waiting/.test(t)) return 'Waiting for result';
  if (/hold/.test(t)) return 'On hold';
  if (/\bnp\b|\bnp[-\d]|\bnpc\b|\bcnp\b|not\s*pick|not resp|no resp|not reach|switch|busy|no call|no mail|not received/.test(t)) return 'No response';
  if (/sch[e]?dul|will att|will go|reached|mail received|received mail|informed|on the way|waiting for|assessment/.test(t)) return 'Scheduled';
  return 'Shortlisted';
}
// Where a rejected candidate went out
export function rejectReason(raw) {
  const t = text(raw).toLowerCase();
  if (scheduleStatus(raw) !== 'Rejected') return '';
  return /anatomy/.test(t) ? 'Anatomy' : /tech|icd|cpt|coding/.test(t) ? 'Technical' : /as+es+|test|written/.test(t) ? 'Assessment' : /\bgd\b|group/.test(t) ? 'Group discussion'
    : /hr/.test(t) ? 'HR round' : /manager|operation|ops|client/.test(t) ? 'Manager round' : /screen|resume/.test(t) ? 'Screening' : /commun|english/.test(t) ? 'Communication' : '';
}

// ---- header row → column numbers ----
const FIELDS = {
  name: /^(candidate)?name$/, phone: /^contact(no|number)?$/, email: /^email/, qualification: /qualification/, passedOut: /passed ?out/, stream: /^lifescience/, certified: /^certifiednon|^certifiedornon|^cpccertified/,
  branch: /^branch/, course: /^course/, moj: /^moj$|^month$/, yoj: /^yoj$/, status: /^status$|^confirmationstatus$|^remarks$/, statusDate: /^hold$/, spokenBy: /^spokenby$/, resume: /^resume/, attended: /^attended/,
  selected: /^selected$/, rejected: /^rejected$/, joined: /^joined$/, taContact: /^spokenby(ta)?whom/, openingDate: /^dofopening/, companyCell: /^companyname$/, interviewDate: /^dateofinterview/, time: /^time$/, location: /^currentlocation/,
  date: /^date$/, placedMonth: /^monthofplaced/, experience: /^fresher/, placedBy: /^placedby/, hrName: /^hrname|^posted/, photo: /^photo/, review: /^review/, insta: /^in?s?taid/, taName: /^taname/, post: /^postdone/, joining: /^joiningstatus/, canva: /^canva/,
  certification: /^certification$/, percentage: /^percentage/
};
function headerOf(row) {
  const h = {};
  row.forEach((c, i) => { const k = squash(c); if (k) for (const [f, rx] of Object.entries(FIELDS)) if (h[f] === undefined && rx.test(k)) { h[f] = i; break; } });
  return h.name !== undefined && h.phone !== undefined ? h : null;
}

// ---- the tabs ----
const personOf = (at) => {
  const phones = phonesOf(at('phone'));
  return { name: at('name'), phone: phones[0] || '', altPhone: phones[1] || '' };
};
const uniqueKeys = () => { const seen = new Map(); return (k) => { const n = (seen.get(k) || 0) + 1; seen.set(k, n); return n > 1 ? `${k}#${n}` : k; }; };

function readSchedule(sheet, year, keyOf) {
  const tab = text(sheet.name), month = MONTHS.indexOf(tab.toLowerCase()) + 1;
  // Drive tabs ("Cotiviti-HYD-April") hold one company; its name is the tab's
  const drive = month ? null : { company: companyName(tab), location: citiesIn(tab.replace(/-/g, ' ')), note: '' };
  const driveMonth = month ? 0 : tab.split(/[\s-]+/).map((w) => (w.length > 2 ? monthNo(w) : 0)).find(Boolean) || 0;
  const rows = [];
  let h = null, block = drive || { company: '', location: '', note: '' }, fresh = true;
  for (const r of sheet.grid) {
    const head = headerOf(r);
    if (head) {
      // A blank heading between STATUS and RESUME is one of the two usual columns
      if (head.status !== undefined && head.statusDate === undefined && !text(r[head.status + 1])) head.statusDate = head.status + 1;
      if (head.statusDate !== undefined && head.spokenBy === undefined && !text(r[head.statusDate + 1])) head.spokenBy = head.statusDate + 1;
      h = head; fresh = true;
      continue;
    }
    if (!h) continue;
    const at = (f) => (h[f] === undefined ? '' : cell(r[h[f]]));
    if (!drive) {
      const c = at('companyCell');
      if (c && (fresh || (cell(r[0]) && /^1$/.test(cell(r[h.companyCell + 3]))))) block = { company: companyName(c), location: citiesIn(c), note: '', taContact: personName(at('taContact')), openingDate: sheetDate(at('openingDate'), year, month), people: [] };
      else if (c && !/^closed$/i.test(c)) { block.note = [block.note, c].filter(Boolean).join(', '); block.location = block.location || citiesIn(c); block.people.forEach((p) => { p.location = block.location; p.companyNote = block.note; }); }
      if (c) fresh = false;
    }
    const p = personOf(at);
    if (!p.name || (!p.phone && !at('email'))) continue;
    const note = at('status') || at('attended');
    const joined = squash(at('joined'));
    let status = scheduleStatus(at('status') || (at('selected') && 'Selected') || (at('rejected') && 'Rejected') || at('attended'));
    if (status === 'Selected' && /^(yes|joined)/.test(joined)) status = 'Joined';
    if (status === 'Selected' && /not(join|willing|interest)/.test(joined)) status = 'Selected, not joined';
    const statusDate = sheetDate(at('statusDate'), year, month || driveMonth);
    const m = month || driveMonth || Number(statusDate.slice(5, 7)) || 0;
    // One block has Branch and Course the other way round
    const swapped = !branchName(at('branch')) && Boolean(branchName(at('course')));
    const row = {
      ...p, year, month: m, company: block.company, companyNote: block.note, location: block.location, taContact: block.taContact || '', openingDate: block.openingDate || '',
      email: at('email').replace(/\s/g, '').toLowerCase(), qualification: at('qualification'), passedOut: at('passedOut'), stream: streamName(at('stream')), certified: certifiedName(at('certified')),
      branch: branchName(at(swapped ? 'course' : 'branch')), course: at(swapped ? 'branch' : 'course').toUpperCase(), joinMonth: at('moj'), joinYear: at('yoj'), status, statusNote: note, rejectReason: rejectReason(at('status') || at('rejected') || ''),
      statusDate, interviewDate: sheetDate(at('interviewDate'), year, m), spokenBy: personName(at('spokenBy')), resume: yesNo(at('resume')), remarks: [at('attended'), at('selected'), at('rejected'), at('joined')].filter((x) => x && x !== note).join(' · '), sheet: tab
    };
    row.key = keyOf(`s|${year}|${squash(tab)}|${squash(row.company)}|${p.phone || squash(p.name)}`);
    if (block.people) block.people.push(row);
    rows.push(row);
  }
  return rows;
}

function readOpenings(sheet, year, keyOf) {
  const [head = [], ...body] = sheet.grid;
  const find = (rx) => head.findIndex((c) => rx.test(squash(c)));
  const col = { date: find(/^date$/), company: find(/^companyname/), location: find(/^companylocation/), speciality: find(/^speciality/), description: find(/^openingfor/), experience: find(/^fresher/), stream: find(/^lifescience/), certified: find(/^certified/), venue: find(/^interviewlocation/), interviewDate: find(/^interviewdate/), interviewTime: find(/^interviewtime/), salary: find(/^salary/), openings: find(/^howmany/), mode: find(/^modeof/), shift: find(/^shift/), bond: find(/^bond/), deadline: find(/^deadline/), taName: find(/^taname/) };
  let last = `${year}-01-01`;
  return body.map((r) => {
    const at = (f) => (col[f] < 0 ? '' : cell(r[col[f]]));
    const company = companyName(at('company'));
    if (!company) return null;
    const date = sheetDate(at('date'), year) || last;
    last = date;
    const dl = at('deadline');
    const time = at('interviewTime').match(/^(\d{2}):(\d{2})$/);
    const row = {
      date, company, location: at('location'), speciality: at('speciality'), description: at('description'), experience: experienceName(at('experience')), stream: streamName(at('stream')), certified: certifiedName(at('certified')),
      venue: at('venue'), interviewDate: /^\d{4}-/.test(at('interviewDate')) ? sheetDate(at('interviewDate'), year) : at('interviewDate'), interviewTime: time ? `${((+time[1] + 11) % 12) + 1}:${time[2]} ${+time[1] < 12 ? 'AM' : 'PM'}` : at('interviewTime'),
      salary: at('salary'), openings: at('openings'), mode: /both|walk.*virt|virt.*walk|round/i.test(at('mode')) ? 'Both' : /vir/i.test(at('mode')) ? 'Virtual' : /walk/i.test(at('mode')) ? 'Direct walk-in' : at('mode'),
      shift: at('shift'), bond: at('bond'), status: /clos/i.test(dl) || (!dl && /clos/i.test(at('interviewDate'))) ? 'Closed' : /hold/i.test(dl) ? 'On hold' : 'Open', deadline: /^(closed|hold|on ?-?going|ong)$/i.test(dl) ? '' : /^\d{4}-/.test(dl) ? sheetDate(dl, year) : dl, taName: personName(at('taName'))
    };
    row.key = keyOf(`o|${date}|${squash(company)}|${squash(row.location)}|${squash(row.speciality)}`);
    return row;
  }).filter(Boolean);
}

function readPlaced(sheet, year, keyOf) {
  let h = null, section = 0;
  const branch = branchName(sheet.name), rows = [];
  for (const r of sheet.grid) {
    const head = headerOf(r);
    if (head) { h = head; continue; }
    if (!h) continue;
    const at = (f) => (h[f] === undefined ? '' : cell(r[h[f]]));
    const p = personOf(at);
    if (!p.name) { const m = r.map(text).filter(Boolean).slice(0, 2).map((c) => (/^[a-z]+(\s*-\s*nil)?$/i.test(c) ? monthNo(c.replace(/\s*-\s*nil/i, '')) : 0)).find(Boolean); if (m) section = m; continue; }
    if (!p.phone && !at('company') && !at('companyCell')) continue;
    const date = sheetDate(at('date'), year);
    const joining = at('joining');
    const row = {
      ...p, year, month: section || Number(date.slice(5, 7)) || monthNo(at('placedMonth')), date, branch, listedBranch: branchName(at('branch')), certified: certifiedName(at('certified')), experience: experienceName(at('experience')),
      company: companyName(at('companyCell')), placedBy: /^own/i.test(at('placedBy')) ? 'Own' : at('placedBy') ? 'TF' : '', course: at('course').toUpperCase(), joinMonth: at('moj'), joinYear: at('yoj'), hrName: personName(at('hrName')),
      photo: yesNo(at('photo')), review: yesNo(at('review')), instaId: at('insta'), taName: personName(at('taName')), post: yesNo(at('post')), joiningStatus: !joining ? '' : /not|n't|declin|drop|refus/i.test(joining) ? 'Not joined' : /^(joined|yes|done)/i.test(joining) ? 'Joined' : /offer|\bol\b/i.test(joining) ? 'Waiting for offer' : 'Will join',
      joiningNote: joining, canva: yesNo(at('canva')), sheet: text(sheet.name)
    };
    row.key = keyOf(`p|${year}|${squash(sheet.name)}|${p.phone || squash(p.name)}|${squash(row.company)}`);
    rows.push(row);
  }
  return rows;
}

function readCerts(sheet, year, keyOf) {
  let h = null;
  const rows = [];
  for (const r of sheet.grid) {
    const head = headerOf(r);
    if (head) { h = head; continue; }
    if (!h) continue;
    const at = (f) => (h[f] === undefined ? '' : cell(r[h[f]]));
    const p = personOf(at);
    if (!p.name) continue;
    const date = sheetDate(at('date'), year);
    // 74% is stored as 0.74, which the file reader shows as a time of day (17:46)
    const pc = at('percentage'), clock = pc.match(/^(\d{2}):(\d{2})$/);
    const n = clock ? Math.round((+clock[1] * 60 + +clock[2]) / 14.4) : Number(pc.replace(/[^\d.]/g, ''));
    const row = {
      ...p, year, month: Number(date.slice(5, 7)) || 0, date, branch: branchName(at('branch')), joinMonth: at('moj'), joinYear: at('yoj'), hrName: personName(at('hrName')), course: at('course').toUpperCase(), certification: (at('certification') || '').toUpperCase(),
      percentage: n === 1 ? 100 : n > 0 && n <= 100 ? n : null, experience: experienceName(at('experience')), instaId: at('insta'), sheet: text(sheet.name)
    };
    row.key = keyOf(`c|${year}|${p.phone || squash(p.name)}|${squash(row.certification)}`);
    rows.push(row);
  }
  return rows;
}

// sheets: [{ name, grid }] → { openings, schedules, placed, certs, tabs: [{ name, kind, rows }] }
export function parsePlacementWorkbook(sheets, year) {
  const out = { openings: [], schedules: [], placed: [], certs: [], tabs: [] };
  const keyOf = uniqueKeys();
  for (const s of sheets) {
    const first = s.grid.slice(0, 5).map((r) => r.map(squash));
    const has = (rx) => first.some((r) => r.some((c) => rx.test(c)));
    let kind = '', rows = [];
    if (has(/^howmanyopenings/) && has(/^companyname/)) { kind = 'openings'; rows = readOpenings(s, year, keyOf); }
    else if (has(/^placedby/) || has(/^monthofplaced/)) { kind = 'placed'; rows = readPlaced(s, year, keyOf); }
    else if (has(/^certification$/) && has(/^percentage/)) { kind = 'certs'; rows = readCerts(s, year, keyOf); }
    else if (has(/^(candidate)?name$/) && has(/^contact/) && (has(/^status$/) || has(/^remarks$/) || has(/^confirmationstatus$/))) { kind = 'schedules'; rows = readSchedule(s, year, keyOf); }
    out.tabs.push({ name: text(s.name), kind, rows: rows.length });
    if (kind) out[kind].push(...rows);
  }
  // The drive tabs (Cotiviti-HYD-April …) repeat candidates of the month tab: keep one row, with the furthest status
  const furthest = (x) => (['Shortlisted'].includes(x.status) ? 0 : ['Scheduled', 'No response'].includes(x.status) ? 1 : ['Waiting for result', 'On hold'].includes(x.status) ? 2 : 3);
  const isMonthTab = (x) => MONTHS.includes(x.sheet.toLowerCase());
  const idOf = (x) => `${x.phone}|${x.company}|${x.month}`;
  const main = new Map(out.schedules.filter((x) => x.phone && isMonthTab(x)).map((x) => [idOf(x), x]));
  out.repeated = 0;
  out.schedules = out.schedules.filter((x) => {
    const m = x.phone && !isMonthTab(x) ? main.get(idOf(x)) : null;
    if (!m) return true;
    if (furthest(x) > furthest(m)) Object.assign(m, { status: x.status, statusNote: x.statusNote, rejectReason: x.rejectReason });
    for (const f of ['email', 'qualification', 'branch', 'course', 'location', 'statusDate', 'interviewDate']) if (!m[f]) m[f] = x[f];
    out.repeated += 1;
    return false;
  });
  // The same person written in two branch tabs of the placed sheet (kept, only counted)
  const seen = new Set();
  out.twicePlaced = out.placed.filter((x) => { const k = `${x.phone}|${x.company}`; const hit = x.phone && x.company && seen.has(k); seen.add(k); return hit; }).length;
  return out;
}
