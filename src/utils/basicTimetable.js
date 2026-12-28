// 졸업 필수 과목과 우리 학년 전공핵심으로 겹치지 않는 시간표 후보를 만든다.
const MAX_RESULTS = 10;
const MAX_STEPS = 60000; // 분반이 아주 많은 학과에서도 화면이 멈추지 않게 하는 한도

// 이수구분별 중요도: 꼭 하나를 빼야 하면 전공을 남기고 교양을 뺀다
const weightOf = (type) => (type === '교양필수' ? 1 : 2);

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export const normalize = (name) => (name || '').normalize('NFKC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');

export const departmentsOf = (course) => (course.department || '').split(',').map(d => d.trim());

// 사이버 강의(E-러닝 타입 A, B, C, D, M)는 한 학기에 합쳐서 3학점까지 들을 수 있다. '교내E-러닝'(AI리터러시, 사이버토익 등)은 세지 않는다
export const MAX_CYBER_CREDITS = 3;
export const isLimitedCyber = (course) => /E-러닝\s*타입/.test(course.detail);

// course를 담으면 한도를 넘을 때, 이미 담은 사이버 강의 가운데 빼야 하는 것. 되도록 적게 뺀다
export const cyberToDrop = (course, courses) => {
  const dropped = [];
  if (!isLimitedCyber(course)) return dropped;
  const kept = courses.filter(isLimitedCyber).sort((a, b) => a.credits - b.credits);
  let over = [...kept, course].reduce((sum, c) => sum + Number(c.credits), -MAX_CYBER_CREDITS);
  while (over > 0 && kept.length > 0) {
    const enough = kept.findIndex(c => c.credits >= over); // 하나만 빼도 되면 그중 학점이 가장 적은 것
    const [one] = kept.splice(enough >= 0 ? enough : kept.length - 1, 1);
    dropped.push(one);
    over -= one.credits;
  }
  return dropped;
};

export const slotsOverlap = (a, b) => (a || []).some(x => (b || []).some(y =>
  x.day === y.day && x.start < y.end && y.start < x.end));

// 학과·학년·학기에 맞는 필수 과목과, 그 과목의 이번 학기 분반을 찾는다
export const findRequiredCourses = (info, { department, grade, semester, courses }) => {
  if (!info) return { available: [], missing: [] };
  const family = [department, ...(info.family || [])];
  const available = [];
  const missing = [];

  info.courses.filter(c => c.grade === grade && c.semesters.includes(semester)).forEach(required => {
    const name = normalize(required.name);
    const all = courses.filter(c => required.codes.includes(c.code) || normalize(c.name) === name);
    const own = all.filter(c => departmentsOf(c).includes(department));
    const related = own.length ? own : all.filter(c => departmentsOf(c).some(d => family.includes(d)));
    const sections = related.length ? related : all;
    if (sections.length === 0) {
      if (!required.optional) missing.push(required);
      return;
    }
    const code = sections[0].code;
    if (available.some(a => a.sections[0].code === code)) return;
    available.push({
      ...required,
      key: code,
      credits: Number(sections[0].credits) || required.credits,
      sections,
      otherDepartment: related.length === 0,
    });
  });
  return { available, missing };
};

// 학년·학기와 상관없이 그 학과의 졸업 필수 과목인지
export const isRequiredCourse = (info, course) => (info?.courses || []).some(c => (!c.optional || c.oneOf)
  && (c.codes.includes(course.code) || normalize(c.name) === normalize(course.name)));

// 학과가 그 학년에 연 전공핵심. 시간이 정해지지 않은 과목은 뒤로 보낸다
const coreOf = (department, grade, courses) => {
  const isOurs = (offer) => departmentsOf(offer).includes(department);
  const own = courses.filter(c => c.offers.some(isOurs));
  const codes = own
    .filter(c => c.offers.some(o => isOurs(o) && o.type === '전공핵심' && o.grade === grade))
    .map(c => c.code);
  const hasTime = (item) => item.sections.some(s => s.timeSlots?.length > 0);
  return [...new Set(codes)].map(code => {
    const sections = own.filter(c => c.code === code);
    return { key: code, name: sections[0].name, type: '전공핵심', credits: Number(sections[0].credits) || 0, core: true, sections };
  }).sort((a, b) => hasTime(b) - hasTime(a));
};

// 기본 수업: 졸업 필수 과목에 우리 학년 전공핵심을 더한다
export const findBasicCourses = (info, options) => {
  const { department, grade, courses } = options;
  const { available, missing } = findRequiredCourses(info, options);
  const family = info?.family || [];

  // 세부 전공에 없으면 학부 이름으로 열린 것을 찾는다 (전공으로 나뉘기 전에 함께 듣는 과목)
  let found = coreOf(department, grade, courses);
  if (found.length === 0 && family.length === 1) found = coreOf(family[0], grade, courses);
  // 반대로 학부에는 없고 세부 전공마다 따로 열렸으면 그 전공들을 알려 준다
  const branches = found.length > 0 ? [] : family.filter(d => coreOf(d, grade, courses).length > 0);

  const isSame = (item, core) => item.sections.some(s => s.code === core.key);
  const core = found
    .filter(c => !available.some(a => !a.optional && isSame(a, c)))
    .map(c => ({ ...c, unsure: available.some(a => a.optional && isSame(a, c)) }))
    .sort((a, b) => b.unsure - a.unsure);
  // 필수인지 확인이 필요한 과목이 전공핵심이기도 하면 전공핵심으로 한 번만 보인다
  return { available: [...available.filter(a => !core.some(c => isSame(a, c))), ...core], missing, branches };
};

// 한 학기에 신청할 수 있는 학점 (2026년 2학기 수강신청 안내). 스마트융합공학부 전공은 이름이 모두 '융합전공'으로 끝난다
export const maxCreditsOf = (department) => {
  if (department === '약학과') return 22;
  return department.endsWith('융합전공') ? 23 : 20;
};

// 이미 담은 과목(fixed)을 피하면, 어느 분반을 골라도 item과 시간이 겹치는 과목들의 이름
export const clashesOf = (item, others, fixed = []) => {
  const busy = fixed.flatMap(c => c.timeSlots || []);
  const free = (x) => x.sections.filter(s => !slotsOverlap(s.timeSlots, busy));
  const mine = free(item);
  if (mine.length === 0) return fixed.filter(c => item.sections.some(s => slotsOverlap(s.timeSlots, c.timeSlots))).map(c => c.name);
  return others.filter(other => {
    const theirs = other.key === item.key ? [] : free(other);
    return theirs.length > 0 && mine.every(a => theirs.every(b => slotsOverlap(a.timeSlots, b.timeSlots)));
  }).map(other => other.name);
};

// 분반을 잘 고르면 시간이 겹치지 않게 모두 담을 수 있는지
export const canTakeAll = (items, fixed = []) => {
  const busy = fixed.flatMap(c => c.timeSlots || []);
  const place = (left) => {
    if (left.length === 0) return true;
    // 남은 분반이 가장 적은 과목부터 정한다
    const next = left.reduce((min, x) => (x.length < min.length ? x : min));
    const rest = left.filter(x => x !== next);
    return next.some(slots => place(rest.map(times => times.filter(t => !slotsOverlap(t, slots)))));
  };
  return place(items.map(i => i.sections.map(s => s.timeSlots || []).filter(t => !slotsOverlap(t, busy))));
};

// 처음에 체크해 둘 과목. 필수는 모두, 전공핵심은 최대 학점을 넘지 않고 먼저 고른 과목들과 겹치지 않는 것만
export const pickDefaults = (items, { fixed = [], maxCredits }) => {
  const required = items.filter(i => !i.optional && !i.core);
  const fitting = []; // 함께 담을 수 있는 과목들
  required.forEach(item => { if (canTakeAll([...fitting, item], fixed)) fitting.push(item); });

  let credits = [...fixed, ...required].reduce((sum, c) => sum + (Number(c.credits) || 0), 0);
  items.filter(i => i.core).forEach(item => {
    if (credits + item.credits > maxCredits || !canTakeAll([...fitting, item], fixed)) return;
    fitting.push(item);
    credits += item.credits;
  });
  return [...required, ...fitting.filter(i => i.core)];
};

const preferenceCost = (slots, { avoidMorning, freeDays }) => slots.reduce((cost, s) => cost
  + (avoidMorning && s.start < '10:00' ? 4 : 0)
  + (freeDays.includes(s.day) ? 10 : 0)
  + (s.start >= '18:00' ? 1 : 0), 0);

// 학교에 오는 날이 적고 수업 사이 빈 시간이 짧을수록 좋은 시간표로 본다
const shapeCost = (slots) => {
  const byDay = {};
  slots.forEach(s => (byDay[s.day] ||= []).push(s));
  return Object.values(byDay).reduce((cost, day) => {
    day.sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < day.length; i++) cost += Math.max(0, toMinutes(day[i].start) - toMinutes(day[i - 1].end)) / 60;
    return cost + 1;
  }, 0);
};

// rankOf는 분반을 잡기 어려운 정도(0이면 내 학년 신청일에 가능). 원하는 시간보다 먼저 따진다
export const buildTimetables = (items, { fixed = [], avoidMorning = false, freeDays = [], rankOf = () => 0 } = {}) => {
  const fixedSlots = fixed.flatMap(c => c.timeSlots || []);
  const options = { avoidMorning, freeDays };

  // 시간이 똑같은 분반은 가장 잡기 쉬운 것 하나만 보고, 이미 담은 과목과 겹치는 분반은 뺀다
  const pool = items.map(item => {
    const byTime = new Map();
    [...item.sections].sort((a, b) => rankOf(a) - rankOf(b)).forEach(section => {
      const slots = section.timeSlots || [];
      const key = slots.map(s => `${s.day}${s.start}${s.end}`).sort().join();
      if (!byTime.has(key) && !slotsOverlap(slots, fixedSlots)) {
        byTime.set(key, { section, slots, cost: preferenceCost(slots, options) + rankOf(section) * 1000 });
      }
    });
    return { item, weight: weightOf(item.type), choices: [...byTime.values()].sort((a, b) => a.cost - b.cost) };
  });

  let results = [];
  // 필수를 mustDrops개, 전공핵심을 coreDrops개까지 빼면서 찾는다
  const search = (list, mustDrops, coreDrops) => {
    let steps = 0;
    const visit = (left, picks, dropped, cost) => {
      if (++steps > MAX_STEPS) return;
      if (results.length === MAX_RESULTS && dropped.length === 0 && cost >= results[MAX_RESULTS - 1].cost) return;
      if (left.length === 0) {
        const total = cost + shapeCost([...fixedSlots, ...picks.flatMap(p => p.slots)]);
        const droppedWeight = dropped.reduce((sum, d) => sum + d.weight, 0);
        results.push({ picks, dropped, droppedWeight, cost: total });
        results.sort((a, b) => a.droppedWeight - b.droppedWeight || a.cost - b.cost);
        results = results.slice(0, MAX_RESULTS);
        return;
      }
      // 남은 분반이 가장 적은 과목부터 정하면 안 되는 조합을 빨리 버릴 수 있다
      const next = left.reduce((min, x) => (x.choices.length < min.choices.length ? x : min));
      const rest = left.filter(x => x !== next);
      next.choices.forEach(choice => visit(
        rest.map(x => ({ ...x, choices: x.choices.filter(c => !slotsOverlap(c.slots, choice.slots)) })),
        [...picks, { item: next.item, section: choice.section, slots: choice.slots }],
        dropped,
        cost + choice.cost,
      ));
      const isCore = Boolean(next.item.core);
      const sameKind = dropped.filter(d => Boolean(d.item.core) === isCore).length;
      if (sameKind < (isCore ? coreDrops : mustDrops)) visit(rest, picks, [...dropped, next], cost);
    };
    visit(list, [], [], 0);
  };

  // 모두 담을 수 있는지 먼저 보고, 안 되면 한 과목씩 빼 가며 찾는다. 전공핵심 때문에 필수를 빼지는 않는다
  const must = pool.filter(p => !p.item.core);
  let mustDrops = 0;
  search(must, mustDrops, 0);
  while (results.length === 0 && mustDrops < must.length) search(must, ++mustDrops, 0);
  if (must.length < pool.length) {
    results = [];
    for (let coreDrops = 0; coreDrops <= pool.length - must.length && results.length === 0; coreDrops++) search(pool, mustDrops, coreDrops);
  }

  const order = new Map(items.map((item, i) => [item.key, i]));
  return results.map(r => ({
    courses: r.picks.sort((a, b) => order.get(a.item.key) - order.get(b.item.key)).map(p => ({ ...p.section, otherDepartment: p.item.otherDepartment })),
    dropped: r.dropped.map(d => d.item),
  }));
};
