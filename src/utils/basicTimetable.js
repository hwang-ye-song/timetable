// 졸업 필수 과목으로 겹치지 않는 시간표 후보를 만든다.
const MAX_RESULTS = 10;
const MAX_STEPS = 60000; // 분반이 아주 많은 학과에서도 화면이 멈추지 않게 하는 한도

// 이수구분별 중요도: 꼭 하나를 빼야 하면 전공을 남기고 교양을 뺀다
const weightOf = (type) => (type === '교양필수' ? 1 : 2);

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const normalize = (name) => (name || '').normalize('NFKC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');

const departmentsOf = (course) => (course.department || '').split(',').map(d => d.trim());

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
  const search = (maxDrops) => {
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
      if (dropped.length < maxDrops) visit(rest, picks, [...dropped, next], cost);
    };
    visit(pool, [], [], 0);
  };

  // 모두 담을 수 있는지 먼저 보고, 안 되면 한 과목씩 빼 가며 찾는다
  for (let drops = 0; drops <= items.length && results.length === 0; drops++) search(drops);

  const order = new Map(items.map((item, i) => [item.key, i]));
  return results.map(r => ({
    courses: r.picks.sort((a, b) => order.get(a.item.key) - order.get(b.item.key)).map(p => ({ ...p.section, otherDepartment: p.item.otherDepartment })),
    dropped: r.dropped.map(d => d.item),
  }));
};
