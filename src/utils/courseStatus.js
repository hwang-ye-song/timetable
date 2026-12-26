// 담은 과목을 이 학생이 언제 신청할 수 있는지 가른다.
// 자료는 수강편람의 '이수제한 여부'와 학년별 배정 인원이다 (DB의 course_sections, course_section_rules)

// 빨리 신청할 수 있는 순서. label이 있는 것만 시간표에 표시한다 (다전공, 전체, 불가 세 가지. 자세한 이유는 text)
const TIMINGS = {
  grade: { text: '내 학년 신청일에 잡을 수 있어요.' },
  double: { label: '다전공', text: '다전공 신청일에 잡을 수 있어요.' },
  all: { label: '전체', text: '내 학년 자리가 없어서 전체학년 신청일에 남은 자리를 잡아야 해요.' },
  open: { label: '전체', text: '이수제한이 전체학년 신청일에 풀려요. 그때 남은 자리를 잡아야 해요.' },
  after: { label: '전체', text: '이수제한이 개강 후에 풀려요. 전체학년 정정 때 남은 자리를 잡아야 해요.' },
  foreign: { label: '불가', text: '외국 국적 학생만 신청할 수 있어요.' },
  never: { label: '불가', text: '이수제한이 전체학년 신청일에도 안 풀려요. 전공이면 개강 후 증원 신청만 해 볼 수 있어요.' },
};
const ORDER = Object.keys(TIMINGS);
const UNKNOWN = { rank: 1, text: '언제 신청할 수 있는지 확인하지 못했어요. 수강편람에서 확인해 주세요.' };
export const EVERYONE = 'ERICA 대학'; // 학과를 가리지 않는 수업
const MAIN = ['주전공', '주전공+다중전공', '전체'];
const DOUBLE = ['다중전공', '주전공+다중전공', '전체'];

// 학년별 인원을 나누지 않은 수업(학과가 한꺼번에 넣어 주는 수업)은 언제 신청하는지 알 수 없다
const hasGradeSeats = (section) => [1, 2, 3, 4].some(n => section[`seats_${n}`] > 0);

// 이 학생이 신청할 때 쓰는 학년. 약학과 5·6학년 과목은 학교 자료에 3·4학년으로 들어 있다
const gradesOf = ({ department, grade }) => (department === '약학과' && grade > 4 ? [grade - 2, 5] : [Math.min(grade, 5)]);
const seatOf = (grade) => `seats_${Math.min(grade, 4)}`;

const timingOf = (section, student) => {
  if (section.foreign_only) return 'foreign';
  const { department, doubleMajor } = student;
  const grades = gradesOf(student);
  const allows = (dept, types) => section.rules.some(r =>
    [dept, EVERYONE].includes(r.department) && types.includes(r.major_type) && grades.some(g => r.grades.includes(g)));
  const allowed = !section.restricted || allows(department, MAIN) || (doubleMajor && allows(doubleMajor, DOUBLE));

  if (allowed && grades.some(g => section[seatOf(g)] > 0)) return 'grade';
  // 다전공 신청일에는 이수제한이 풀리고, 수업을 연 학과의 다전공생이 다전공 자리를 잡는다
  if (doubleMajor && section.departments.includes(doubleMajor) && section.seats_double > 0) return 'double';
  if (allowed) return hasGradeSeats(section) ? 'all' : undefined;
  if (!section.locked_before) return 'open';
  return section.locked_after ? 'never' : 'after';
};

// 다전공 정원은 다전공생에게만 보여 준다
const seatText = (list, { department, grade, doubleMajor }) => [
  ['전체', 'seats_total'],
  ...(grade && list.some(hasGradeSeats)
    ? [[grade >= 4 && department !== '약학과' ? '4·5학년' : `${grade}학년`, seatOf(gradesOf({ department, grade })[0])]]
    : []),
  ...(doubleMajor ? [['다전공', 'seats_double']] : []),
].map(([label, key]) => `${label} ${list.reduce((sum, section) => sum + section[key], 0)}명`).join(' · ');

// 돌려주는 값: { label: 시간표에 붙일 말, text: 신청 시기 설명, rank: 잡기 어려운 정도(0이면 내 학년 신청일), seats: 정원, note: 학교가 따로 적어 둔 조건 }
// 학과나 학년을 모르면(비회원, 학년이 없는 기존 회원) 정원만, 아직 못 불러왔거나 조건을 모으지 않는 교양이면 아무것도 주지 않는다
export const courseStatus = (course, sections, student) => {
  if (course.sectionNos.some(no => no && !(no in sections))) return {};
  const known = course.sectionNos.map(no => sections[no]).filter(Boolean);
  const canJudge = student.department && student.grade;
  if (known.length === 0) return canJudge && course.course_type.startsWith('전공') ? UNKNOWN : {};

  // 이름과 시간이 같은 수업은 앱에서 한 과목으로 합쳐지므로 그중 가장 빨리 신청할 수 있는 수업을 따른다
  let timing = {};
  let list = known;
  if (canJudge) {
    const timings = known.map(section => timingOf(section, student));
    const first = ORDER.find(key => timings.includes(key));
    // 모르는 수업이 섞여 있으면 그 수업이 더 빠를 수도 있다
    const allKnown = known.length === course.sectionNos.length && !timings.includes(undefined);
    if (first === 'grade' || allKnown) {
      timing = { ...TIMINGS[first], rank: ORDER.indexOf(first) };
      list = known.filter((_, i) => timings[i] === first);
    } else {
      timing = UNKNOWN;
    }
  }
  return { ...timing, seats: seatText(list, student), note: [...new Set(list.map(s => s.note).filter(Boolean))].join(', ') };
};
