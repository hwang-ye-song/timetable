import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import requiredCourses from './data/requiredCourses.json';
import {
  buildTimetables, canTakeAll, clashesOf, findBasicCourses, findRequiredCourses, isLimitedCyber, maxCreditsOf, pickDefaults,
} from './utils/basicTimetable';
import { courseStatus } from './utils/courseStatus';
import { namesText, professorText, timeText } from './utils/courseText';

const DAYS = ['월', '화', '수', '목', '금'];
const GRADES = ['1', '2', '3', '4', '5', '6'];

const creditsOf = (list) => list.reduce((sum, c) => sum + (Number(c.credits) || 0), 0);
const hoursOf = (time) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
const timesText = (sections) => {
  const times = [...new Set(sections.map(timeText))];
  return times.length > 3 ? `${times.length}가지 시간 중 맞는 것으로 골라 드려요` : times.join(' 또는 ');
};

const isRequired = (item) => !item.core && (!item.optional || Boolean(item.oneOf));

function KindBadge({ item }) {
  return <span className={`bt-type${isRequired(item) ? ' is-required' : ''}`}>{isRequired(item) ? '졸업필수' : item.type}</span>;
}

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
  const [requiredOnly, setRequiredOnly] = useState(false); // 체크하면 졸업 필수만, 아니면 전공핵심까지 담는다
  const [choices, setChoices] = useState({}); // 직접 체크하거나 푼 과목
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
  const { available, missing, branches = [] } = useMemo(() => {
    if (!department || !grade) return { available: [], missing: [] };
    const find = requiredOnly ? findRequiredCourses : findBasicCourses;
    return find(info, { department, grade, semester: semester.id, courses });
  }, [info, department, grade, semester.id, courses, requiredOnly]);

  const fixed = keepCurrent ? myTimetable : [];
  const isFixed = (item) => fixed.some(c => c.code === item.key);
  // 같은 oneOf 과목은 하나만 듣는다. 하나를 고르거나 이미 담았으면 나머지는 풀린다
  const rivals = (item) => available.filter(o => item.oneOf && o.oneOf === item.oneOf && o.key !== item.key);
  const cyber = fixed.find(isLimitedCyber); // 교양 사이버 강의를 이미 담았으면 또 담을 수 없다
  const isSecondCyber = (item) => Boolean(cyber) && item.sections.some(isLimitedCyber);
  const isBlocked = (item) => rivals(item).some(isFixed) || isSecondCyber(item);
  const open = available.filter(item => !isFixed(item) && !isBlocked(item));
  const maxCredits = maxCreditsOf(department);
  const defaults = pickDefaults(open, { fixed, maxCredits });
  const isChecked = (item) => !isBlocked(item) && (choices[item.key] ?? defaults.includes(item));
  const chosen = open.filter(isChecked);
  const total = creditsOf([...fixed, ...chosen]);

  const required = available.filter(item => isRequired(item) && !item.oneOf);
  const oneOf = available.filter(item => item.oneOf);
  const core = available.filter(item => item.core);
  const optional = available.filter(item => item.optional && !item.oneOf);

  // 최대 학점을 넘거나 시간이 겹쳐서 다 담을 수 없으면 무엇을 들을지 직접 고르게 한다
  const basics = open.filter(item => !item.optional);
  const allCredits = creditsOf([...fixed, ...basics]);
  const tooMany = allCredits > maxCredits;
  const clash = !canTakeAll(basics, fixed);
  const mustChoose = oneOf.length > 0 || branches.length > 0 || tooMany || clash;

  const [made, setMade] = useState(null); // 만든 결과. closed는 신청할 수 있는 분반이 없어서 뺀 과목
  const [making, setMaking] = useState(autoMake && chosen.length > 0 && !mustChoose);

  const toggle = (list, setList, value) =>
    setList(list.includes(value) ? list.filter(v => v !== value) : [...list, value]);

  const flip = (item) => {
    const on = !isChecked(item);
    const off = on ? rivals(item).map(r => [r.key, false]) : [];
    setChoices({ ...choices, ...Object.fromEntries(off), [item.key]: on });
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
  // 결과를 보다가 '졸업요건만'을 바꾸면 바로 다시 만들고, 담을 과목이 없으면 고르는 화면으로 돌아간다
  useEffect(() => {
    if (!making && !made) return;
    if (chosen.length > 0) make();
    else setMade(null);
  }, [requiredOnly]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // 고른 과목들과 시간이 겹치면 그 과목의 이름. 셋 이상이 얽혀서 안 맞으면 하나를 집어 말할 수 없다
  const clashText = (item) => {
    if (isSecondCyber(item)) return `교양 사이버 강의는 1개만 들을 수 있어요 (이미 담음: ${cyber.name})`;
    const others = chosen.filter(o => o.key !== item.key && !rivals(item).includes(o));
    const names = clashesOf(item, others, fixed);
    if (names.length > 0) return `시간 겹침: ${namesText(names)}`;
    return canTakeAll(others, fixed) && !canTakeAll([...others, item], fixed) ? '시간 겹침: 함께 고른 과목들' : '';
  };

  const itemOf = (course) => available.find(item => item.sections.some(s => s.id === course.id));

  const courseList = (items) => (
    <ul className="bt-courses">
      {items.map(item => {
        const mine = fixed.find(c => c.code === item.key);
        const clashing = mine ? '' : clashText(item);
        return (
          <li key={item.key}>
            <label className={mine ? 'is-fixed' : ''}>
              <input
                type="checkbox"
                checked={Boolean(mine) || isChecked(item)}
                disabled={Boolean(mine) || isBlocked(item)}
                onChange={() => flip(item)}
              />
              <span className="bt-name">
                {item.name}
                <small>{[mine && '이미 담음', isRequired(item) && item.type, timesText(mine ? [mine] : item.sections)].filter(Boolean).join(' · ')}</small>
                {item.unsure && <small>졸업필수일 수 있어요 (포털 졸업사정조회에서 확인)</small>}
                {clashing && <small className="bt-clash">{clashing}</small>}
              </span>
              <KindBadge item={item} />
              <span className="bt-credit">{item.credits}학점</span>
            </label>
          </li>
        );
      })}
    </ul>
  );

  const requiredOnlyBox = (
    <label className="bt-keep">
      <input type="checkbox" checked={requiredOnly} onChange={(e) => setRequiredOnly(e.target.checked)} />
      졸업요건만 담기
    </label>
  );

  const branchText = branches.length > 0 && `전공핵심은 학과를 ${branches.join('이나 ')}으로 고르면 나와요.`;

  return (
    <div className="bt-scrim">
      <div className="bt-dialog" role="dialog" aria-modal="true" aria-labelledby="bt-title" tabIndex={-1} ref={dialogRef}>
        <div className="bt-head">
          <div>
            <h2 id="bt-title">기본 시간표 만들기</h2>
            <p>{semester.label} {requiredOnly ? '졸업 필수 과목만' : '필수 과목과 전공핵심을'} 담아요.</p>
          </div>
          <button className="bt-icon-btn" onClick={onClose} aria-label="닫기"><X size={20} /></button>
        </div>

        {/* 만드는 동안에는 inert로 고르는 칸을 잠근다. 그새 학과를 바꾸면 앞 학과의 시간표가 나온다 */}
        {!result ? (
          <>
            <div className="bt-body" inert={making}>
              <div className="bt-selects">
                <select aria-label="단과대" value={college} onChange={(e) => { setCollege(e.target.value); setDepartment(''); setChoices({}); }}>
                  <option value="">단과대 선택</option>
                  {Object.keys(collegeMapping).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select aria-label="학과" value={department} disabled={!college} onChange={(e) => { setDepartment(e.target.value); setChoices({}); }}>
                  <option value="">학과 선택</option>
                  {(collegeMapping[college] || []).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                <select aria-label="학년" value={grade} onChange={(e) => { setGrade(e.target.value); setChoices({}); }}>
                  <option value="">학년 선택</option>
                  {GRADES.map(g => <option key={g} value={g}>{g}학년</option>)}
                </select>
              </div>

              {department && grade && !(autoMake && making) && requiredOnlyBox}

              {autoMake && making ? (
                <p className="bt-empty">기본 수업으로 시간표를 만들고 있어요…</p>
              ) : !department || !grade ? (
                <p className="bt-empty">학과와 학년을 고르면 이번 학기 기본 수업이 나와요.</p>
              ) : available.length === 0 ? (
                <p className="bt-empty">
                  {missing.length > 0
                    ? `필수 과목(${missing.map(m => m.name).join(', ')})이 이번 학기에는 열리지 않았어요.`
                    : '이번 학기에 꼭 들어야 하는 필수 과목을 찾지 못했어요.'}
                  {!requiredOnly && ` ${branchText || `${grade}학년 전공핵심도 없어요.`}`}
                  {!branchText && ' 남은 전공·교양 학점은 과목 검색에서 골라 주세요.'}
                </p>
              ) : (
                <>
                  {(tooMany || clash) && (
                    <p className="bt-warning">
                      {tooMany && `모두 담으면 ${allCredits}학점인데 한 학기에 보통 ${maxCredits}학점까지 신청할 수 있어요. `}
                      {clash && '시간이 겹치는 과목이 있어요. '}
                      들을 과목을 골라 주세요.
                    </p>
                  )}

                  {required.length > 0 && (
                    <>
                      <div className="bt-section-head">
                        <h3>졸업필수</h3>
                        <span>이미 들은 과목은 체크를 풀어 주세요</span>
                      </div>
                      {courseList(required)}
                    </>
                  )}
                  {oneOf.length > 0 && (
                    <>
                      <div className="bt-section-head">
                        <h3>하나만 듣는 졸업필수</h3>
                        <span>둘 중 하나를 골라 주세요</span>
                      </div>
                      {courseList(oneOf)}
                    </>
                  )}
                  {missing.length > 0 && (
                    <p className="bt-note">이번 학기에 열리지 않은 과목: {missing.map(m => m.name).join(', ')}</p>
                  )}

                  {info?.seasonal && grade === '1' && (
                    <p className="bt-note">
                      계절학기에 듣는 교양필수도 있어요: {info.seasonal.map(s => `${s.name}(${s.term})`).join(', ')}
                      {info.seasonal[0].from ? `. ${info.seasonal[0].from} 들어요.` : ''}
                    </p>
                  )}

                  {!requiredOnly && (
                    <>
                      <div className="bt-section-head">
                        <h3>전공핵심</h3>
                        {core.length > 0 && <span>들을 과목만 남겨 주세요</span>}
                      </div>
                      {core.length > 0 ? courseList(core) : <p className="bt-note">{branchText || `이번 학기에는 ${grade}학년 전공핵심이 없어요.`}</p>}
                    </>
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
                    {requiredOnly
                      ? '교양필수와 전공기초만 담아요. 전공핵심과 전공심화는 학점에 맞춰 과목 검색에서 골라 주세요.'
                      : '전공심화와 교양선택은 학점에 맞춰 과목 검색에서 골라 주세요.'}
                    {info?.period ? ` 학과 공식 커리큘럼(${info.period}) 기준이에요.` : ' 2026년 수강편람 기준이에요.'}
                    {' '}입학 연도에 따라 다를 수 있으니 포털의 졸업사정조회에서 꼭 확인하세요.
                  </p>
                </>
              )}
            </div>
            <div className="bt-foot bt-foot-make">
              {chosen.length > 0 && total > maxCredits && (
                <p className="bt-over">{fixed.length > 0 && '이미 담은 과목까지 '}{total}학점이라 한 학기 최대 {maxCredits}학점을 넘어요</p>
              )}
              <button key="make" className="bt-primary" onClick={make} disabled={making || chosen.length === 0}>
                {making ? '만들고 있어요…' : chosen.length > 0 ? `${chosen.length}과목 ${creditsOf(chosen)}학점으로 시간표 만들기` : '시간표 만들기'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="bt-body" inert={making}>
              <div className="bt-pager">
                <button className="bt-icon-btn" onClick={() => setIndex(i => i - 1)} disabled={index === 0} aria-label="이전 시간표"><ChevronLeft size={20} /></button>
                <span aria-live="polite">시간표 {index + 1} / {made.results.length}</span>
                <button className="bt-icon-btn" onClick={() => setIndex(i => i + 1)} disabled={index === made.results.length - 1} aria-label="다음 시간표"><ChevronRight size={20} /></button>
              </div>

              {(requiredOnly || core.length > 0) && requiredOnlyBox}

              {autoMake && (
                <p className="bt-auto">
                  {department} {grade}학년 {requiredOnly ? '졸업 필수 과목' : '기본 수업'}으로 만들었어요. 이미 들은 과목이 있으면 ‘다시 고르기’에서 빼 주세요.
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
                      <strong>{course.name}{itemOf(course) && <KindBadge item={itemOf(course)} />}</strong>
                      <span>{[professorText(course.professor), `${course.credits}학점`, timeText(course)].filter(Boolean).join(' · ')}</span>
                      {noteOf(course) && <span className="bt-other">{noteOf(course)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bt-foot">
              <button key="back" className="bt-secondary" onClick={() => setMade(null)}>다시 고르기</button>
              <button className="bt-primary" onClick={() => onApply(result.courses, keepCurrent)} disabled={making || result.courses.length === 0}>
                {creditsOf(preview)}학점 시간표 담기
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
