import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import requiredCourses from './data/requiredCourses.json';
import { buildTimetables, findRequiredCourses } from './utils/basicTimetable';
import { courseStatus } from './utils/courseStatus';

const DAYS = ['월', '화', '수', '목', '금'];
const GRADES = ['1', '2', '3', '4', '5', '6'];

const creditsOf = (list) => list.reduce((sum, c) => sum + (Number(c.credits) || 0), 0);
const hoursOf = (time) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
const timeText = (course) => (course.timeSlots?.length
  ? course.timeSlots.map(s => `${s.day} ${s.start}-${s.end}`).join(', ')
  : '시간 미지정');
const professorText = (names) => {
  const list = (names || '').split(',').map(n => n.trim()).filter(Boolean);
  return list.length > 3 ? `${list[0]} 외 ${list.length - 1}명` : list.join(', ');
};

function MiniTimetable({ courses }) {
  const blocks = courses.flatMap((course, i) => (course.timeSlots || [])
    .filter(s => DAYS.includes(s.day))
    .map(s => ({ course, color: (course.colorIndex ?? i) % 7, day: s.day, start: hoursOf(s.start), end: hoursOf(s.end) })));
  const first = Math.floor(Math.min(9, ...blocks.map(b => b.start)));
  const last = Math.ceil(Math.max(15, ...blocks.map(b => b.end)));
  const at = (hour) => `${((hour - first) / (last - first)) * 100}%`;

  return (
    <div className="bt-grid" style={{ height: (last - first) * 34 + 28 }} role="img" aria-label="시간표 미리보기">
      <div className="bt-hours">
        {Array.from({ length: last - first }, (_, i) => <span key={i} style={{ top: at(first + i) }}>{first + i}</span>)}
      </div>
      {DAYS.map(day => (
        <div key={day} className="bt-day">
          <div className="bt-day-name">{day}</div>
          <div className="bt-day-body" style={{ '--hours': last - first }}>
            {blocks.filter(b => b.day === day).map(b => (
              <div
                key={`${b.course.id}-${b.start}`}
                className={`bt-block bt-color-${b.color + 1}`}
                style={{ top: at(b.start), height: `${((b.end - b.start) / (last - first)) * 100}%` }}
              >
                {b.course.name}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function BasicTimetableModal({
  courses, myTimetable, collegeMapping, semester, initial, autoMake, doubleMajor, loadSections, assignColors, onApply, onClose,
}) {
  const [college, setCollege] = useState(initial.college);
  const [department, setDepartment] = useState(initial.department);
  const [grade, setGrade] = useState(initial.grade);
  const [toggled, setToggled] = useState([]); // 처음 상태에서 체크를 바꾼 과목
  const [avoidMorning, setAvoidMorning] = useState(false);
  const [freeDays, setFreeDays] = useState([]);
  const [keepCurrent, setKeepCurrent] = useState(true);
  const [index, setIndex] = useState(0);
  const dialogRef = useRef(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const info = requiredCourses[department];
  const { available, missing } = useMemo(
    () => (department && grade
      ? findRequiredCourses(info, { department, grade, semester: semester.id, courses })
      : { available: [], missing: [] }),
    [info, department, grade, semester.id, courses],
  );

  const fixed = keepCurrent ? myTimetable : [];
  const isFixed = (item) => fixed.some(c => c.code === item.key);
  // 필수 과목은 체크된 채로, 필수인지 확인이 필요한 과목(optional)은 체크가 풀린 채로 시작한다
  // 같은 oneOf 과목은 하나만 듣는다. 하나를 고르거나 이미 담았으면 나머지는 풀린다
  const rivals = (item) => available.filter(o => item.oneOf && o.oneOf === item.oneOf && o.key !== item.key);
  const isBlocked = (item) => rivals(item).some(isFixed);
  const isChecked = (item) => !isBlocked(item) && toggled.includes(item.key) === Boolean(item.optional);
  const chosen = available.filter(item => !isFixed(item) && isChecked(item));
  const required = available.filter(item => !item.optional && !item.oneOf);
  const oneOf = available.filter(item => item.oneOf);
  const optional = available.filter(item => item.optional && !item.oneOf);

  const [made, setMade] = useState(null); // 만든 결과. closed는 신청할 수 있는 분반이 없어서 뺀 과목
  const [making, setMaking] = useState(autoMake && chosen.length > 0 && oneOf.length === 0);

  const toggle = (list, setList, value) =>
    setList(list.includes(value) ? list.filter(v => v !== value) : [...list, value]);

  const flip = (item) => {
    const changed = [item, ...(isChecked(item) ? [] : rivals(item).filter(isChecked))].map(i => i.key);
    setToggled([...toggled.filter(k => !changed.includes(k)), ...changed.filter(k => !toggled.includes(k))]);
  };

  const make = async () => {
    setMaking(true);
    const sections = await loadSections(chosen.flatMap(item => item.sections));
    const statusOf = (course) => courseStatus(course, sections, { department, grade: Number(grade), doubleMajor });
    const items = chosen.map(item => ({ ...item, sections: item.sections.filter(c => statusOf(c).label !== '불가') }));
    const open = items.filter(item => item.sections.length > 0);
    setMade({
      results: buildTimetables(open, { fixed, avoidMorning, freeDays, rankOf: (course) => statusOf(course).rank || 0 }),
      closed: items.filter(item => !open.includes(item)),
      statusOf,
    });
    setIndex(0);
    setMaking(false);
  };

  // 가입 직후에는 결과부터 보여 준다. 직접 골라야 하는 과목이 있으면 고르는 화면에서 시작한다
  useEffect(() => {
    if (making) make();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const result = made?.results[index];
  const preview = useMemo(() => (result ? assignColors(fixed, result.courses) : []),
    // fixed는 결과 화면에서 바뀌지 않는다
    [result]); // eslint-disable-line react-hooks/exhaustive-deps

  // 내 학년 신청일에 잡을 수 있다고 확인하지 못한 분반이면 그 까닭
  const noteOf = (course) => {
    const { rank, text } = made.statusOf(course);
    if (rank) return text;
    return course.otherDepartment && !text && '우리 학과 분반이 없어 다른 학과 분반이에요. 수강 제한을 확인하세요.';
  };

  const courseList = (items) => (
    <ul className="bt-courses">
      {items.map(item => (
        <li key={item.key}>
          <label className={isFixed(item) ? 'is-fixed' : ''}>
            <input
              type="checkbox"
              checked={isFixed(item) || isChecked(item)}
              disabled={isFixed(item) || isBlocked(item)}
              onChange={() => flip(item)}
            />
            <span className="bt-name">{item.name}</span>
            <span className="bt-type">{isFixed(item) ? '이미 담음' : item.type}</span>
            <span className="bt-credit">{item.credits}학점</span>
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="bt-scrim">
      <div className="bt-dialog" role="dialog" aria-modal="true" aria-labelledby="bt-title" tabIndex={-1} ref={dialogRef}>
        <div className="bt-head">
          <div>
            <h2 id="bt-title">기본 시간표 만들기</h2>
            <p>{semester.label}에 열린 졸업 필수 과목만 담아요.</p>
          </div>
          <button className="bt-icon-btn" onClick={onClose} aria-label="닫기"><X size={20} /></button>
        </div>

        {!result ? (
          <>
            <div className="bt-body">
              <div className="bt-selects">
                <select aria-label="단과대" value={college} onChange={(e) => { setCollege(e.target.value); setDepartment(''); setToggled([]); }}>
                  <option value="">단과대 선택</option>
                  {Object.keys(collegeMapping).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select aria-label="학과" value={department} disabled={!college} onChange={(e) => { setDepartment(e.target.value); setToggled([]); }}>
                  <option value="">학과 선택</option>
                  {(collegeMapping[college] || []).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                <select aria-label="학년" value={grade} onChange={(e) => { setGrade(e.target.value); setToggled([]); }}>
                  <option value="">학년 선택</option>
                  {GRADES.map(g => <option key={g} value={g}>{g}학년</option>)}
                </select>
              </div>

              {autoMake && making ? (
                <p className="bt-empty">필수 과목으로 시간표를 만들고 있어요…</p>
              ) : !department || !grade ? (
                <p className="bt-empty">학과와 학년을 고르면 이번 학기 필수 과목이 나와요.</p>
              ) : available.length === 0 ? (
                <p className="bt-empty">
                  {missing.length > 0
                    ? `필수 과목(${missing.map(m => m.name).join(', ')})이 이번 학기에는 열리지 않았어요.`
                    : '이번 학기에 꼭 들어야 하는 필수 과목을 찾지 못했어요. 남은 전공·교양 학점은 과목 검색에서 골라 주세요.'}
                </p>
              ) : (
                <>
                  {required.length > 0 && (
                    <>
                      <div className="bt-section-head">
                        <h3>필수 과목</h3>
                        <span>이미 들은 과목은 체크를 풀어 주세요</span>
                      </div>
                      {courseList(required)}
                    </>
                  )}
                  {oneOf.length > 0 && (
                    <>
                      <div className="bt-section-head">
                        <h3>하나만 듣는 필수 과목</h3>
                        <span>둘 중 하나를 골라 주세요</span>
                      </div>
                      {courseList(oneOf)}
                    </>
                  )}
                  {missing.length > 0 && (
                    <p className="bt-note">이번 학기에 열리지 않은 과목: {missing.map(m => m.name).join(', ')}</p>
                  )}

                  {info.seasonal && grade === '1' && (
                    <p className="bt-note">
                      계절학기에 듣는 교양필수도 있어요: {info.seasonal.map(s => `${s.name}(${s.term})`).join(', ')}
                      {info.seasonal[0].from ? `. ${info.seasonal[0].from} 들어요.` : ''}
                    </p>
                  )}

                  {optional.length > 0 && (
                    <>
                      <div className="bt-section-head">
                        <h3>확인이 필요한 과목</h3>
                        <span>필요하면 직접 체크해 주세요</span>
                      </div>
                      {courseList(optional)}
                      <p className="bt-note">
                        {info.optionalNote || '학과가 필수로 지정했을 수 있는 과목이에요. 포털 졸업사정조회에 선수강 과목으로 나오면 체크하세요.'}
                      </p>
                    </>
                  )}

                  <div className="bt-section-head"><h3>원하는 시간</h3><span>가능하면 맞춰 드려요</span></div>
                  <div className="bt-prefs">
                    <button type="button" aria-pressed={avoidMorning} onClick={() => setAvoidMorning(v => !v)}>9시 수업 피하기</button>
                    {DAYS.map(day => (
                      <button key={day} type="button" aria-pressed={freeDays.includes(day)} onClick={() => toggle(freeDays, setFreeDays, day)}>{day} 공강</button>
                    ))}
                  </div>

                  {myTimetable.length > 0 && (
                    <label className="bt-keep">
                      <input type="checkbox" checked={keepCurrent} onChange={(e) => setKeepCurrent(e.target.checked)} />
                      지금 담은 {myTimetable.length}과목은 그대로 두기
                    </label>
                  )}

                  <p className="bt-note">
                    교양필수와 전공기초만 자동으로 담아요. 전공핵심과 전공심화는 학점에 맞춰 과목 검색에서 골라 주세요.
                    {info?.period ? ` 학과 공식 커리큘럼(${info.period}) 기준이에요.` : ' 2026년 수강편람 기준이에요.'}
                    {' '}입학 연도에 따라 다를 수 있으니 포털의 졸업사정조회에서 꼭 확인하세요.
                  </p>
                </>
              )}
            </div>
            <div className="bt-foot">
              <button key="make" className="bt-primary" onClick={make} disabled={making || chosen.length === 0}>
                {chosen.length > 0 ? `${chosen.length}과목 ${creditsOf(chosen)}학점으로 시간표 만들기` : '시간표 만들기'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="bt-body">
              <div className="bt-pager">
                <button className="bt-icon-btn" onClick={() => setIndex(i => i - 1)} disabled={index === 0} aria-label="이전 시간표"><ChevronLeft size={20} /></button>
                <span aria-live="polite">시간표 {index + 1} / {made.results.length}</span>
                <button className="bt-icon-btn" onClick={() => setIndex(i => i + 1)} disabled={index === made.results.length - 1} aria-label="다음 시간표"><ChevronRight size={20} /></button>
              </div>

              {autoMake && (
                <p className="bt-auto">
                  {department} {grade}학년 필수 과목으로 만들었어요. 이미 들은 과목이 있으면 ‘다시 고르기’에서 빼 주세요.
                </p>
              )}

              {made.closed.length > 0 && (
                <p className="bt-warning">신청할 수 있는 분반이 없어서 뺐어요: {made.closed.map(c => c.name).join(', ')}</p>
              )}

              {result.dropped.length > 0 && (
                <p className="bt-warning">시간이 겹쳐서 담지 못했어요: {result.dropped.map(d => d.name).join(', ')}</p>
              )}

              <MiniTimetable courses={preview} />

              <ul className="bt-picks">
                {preview.map(course => (
                  <li key={course.id}>
                    <span className={`bt-dot bt-color-${(course.colorIndex % 7) + 1}`} />
                    <div>
                      <strong>{course.name}</strong>
                      <span>{[professorText(course.professor), `${course.credits}학점`, timeText(course)].filter(Boolean).join(' · ')}</span>
                      {noteOf(course) && <span className="bt-other">{noteOf(course)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bt-foot">
              <button key="back" className="bt-secondary" onClick={() => setMade(null)}>다시 고르기</button>
              <button className="bt-primary" onClick={() => onApply(result.courses, keepCurrent)} disabled={result.courses.length === 0}>
                {creditsOf(preview)}학점 시간표 담기
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
