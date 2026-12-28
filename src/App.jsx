import React, { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import { fetchAll, supabase } from './utils/supabaseClient';
import html2canvas from 'html2canvas';
import { CalendarPlus, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import AuthModal, { ADMIN_USERNAMES } from './AuthModal';
import { ReloadSheet, Sheet } from './Sheet';
import { courseStatus, EVERYONE } from './utils/courseStatus';
import { cyberToDrop, departmentsOf, isLimitedCyber, isRequiredCourse, MAX_CYBER_CREDITS, normalize, slotsOverlap } from './utils/basicTimetable';
import { namesText, professorText, timeText } from './utils/courseText';
import { readStore, writeStore } from './utils/storage';
import './index.css';

// 누를 때 받아 오는 창. 새로 배포한 뒤거나 인터넷이 끊겨 못 받으면 새로고침하라고 알려 준다
const lazySheet = (load) => lazy(() => load().catch(() => ({ default: ReloadSheet })));
const AdminModal = lazySheet(() => import('./AdminModal'));
const BasicTimetableModal = lazySheet(() => import('./BasicTimetableModal'));

// 학기별 과목 표. 새 학기를 열 때는 한 줄을 더하고 CURRENT를 그 학기로 바꾼다
const SEMESTERS = {
  '2026-1': { id: '1', term: '2026-1', label: '2026년 1학기', table: 'courses_2026_1' },
  '2026-2': { id: '2', term: '2026-2', label: '2026년 2학기', table: 'courses' },
};
const CURRENT = SEMESTERS['2026-2'];
// 다른 학기는 주소 뒤에 ?term=2026-1 처럼 적어야 열린다. 미리 시험하거나 지난 학기의 시간표 링크를 열 때 쓴다
const urlTerm = new URLSearchParams(window.location.search).get('term');
const SEMESTER = Object.values(SEMESTERS).find(s => s.term === urlTerm) || CURRENT;
const HOME = window.location.pathname + (SEMESTER === CURRENT ? '' : `?term=${SEMESTER.term}`);

// 시간 파싱 유틸리티
const parseTimeStr = (str) => {
  if (!str) return [];
  const regex = /([월화수목금토일])\s*\(([0-9]{2}:[0-9]{2})-([0-9]{2}:[0-9]{2})\)/g;
  let match;
  const slots = [];

  while ((match = regex.exec(str)) !== null) {
    slots.push({
      day: match[1].trim(),
      start: match[2].trim(),
      end: match[3].trim()
    });
  }

  // 연속된 시간표 합치기 (예: 13:00-14:00 / 14:00-15:00 -> 13:00-15:00)
  const grouped = {};
  slots.forEach(s => {
    if (!grouped[s.day]) grouped[s.day] = [];
    grouped[s.day].push(s);
  });

  const merged = [];
  for (const day in grouped) {
    const daySlots = grouped[day].sort((a, b) => a.start.localeCompare(b.start));
    let current = { ...daySlots[0] };
    for (let i = 1; i < daySlots.length; i++) {
      const next = daySlots[i];
      if (current.end >= next.start) {
        if (next.end > current.end) current.end = next.end;
      } else {
        merged.push(current);
        current = { ...next };
      }
    }
    merged.push(current);
  }
  return merged;
};

const timeToRowIndex = (timeStr, baseHour = 9) => {
  const [hours, mins] = timeStr.split(':').map(Number);
  return (hours - baseHour) * 2 + (mins >= 30 ? 1 : 0);
};

// 시간표 칸은 좁아서 어느 강의실에나 붙는 말은 뺀다 (예: ERICA 융합교육관 501호 강의실 -> 융합교육관 501호)
const shortRoom = (room) => room.replace(/ERICA |\(ERICA\)/g, '').replace(/(\d호?) 강의실(?=[,(]|$)/g, '$1');

const DAYS = ['월', '화', '수', '목', '금'];
const TIME_LABELS = Array.from({ length: 11 }, (_, i) => `${i + 9}:00`);

const isSpecialCourse = (course) => {
  if (!course || !course.name) return false;
  const name = course.name.replace(/\s+/g, '');
  if (name.includes('캡스톤') || name.includes('연구심화')) return true;
  if (course.timeSlots && course.timeSlots.some(s => s.day === '토')) return true;
  if (course.timeStr && course.timeStr.includes('토(')) return true;
  return false;
};

const SELECT_UNTIL = 22; // 시간대 고르기에서 보여 주는 마지막 시각. 저녁 수업은 거의 22시에 끝난다

const COURSE_COLORS = [
  '#e29c5a', // 1
  '#6e8fcb', // 2
  '#93c46e', // 3
  '#a382cf', // 4
  '#64b5aa', // 5
  '#e07a6e', // 6
  '#7b9d74'  // 7
];

const COLLEGE_MAPPING = {
  "소프트웨어융합대학": [
    "ICT융합학부",
    "데이터인텔리전스전공",
    "디자인컨버전스전공",
    "디자인테크놀로지전공",
    "미디어테크놀로지전공",
    "컬처테크놀로지전공",
    "수리데이터사이언스학과",
    "융합보안학과",
    "인공지능학과",
    "컴퓨터학부"
  ],
  "LIONS칼리지": [
    "LIONS자율전공학부(인문사회계열)",
    "LIONS자율전공학부(자연계열)",
    "LIONS자율전공학부(전계열)",
    "학생설계전공학부"
  ],
  "경상대학": [
    "경영학부",
    "경제학부",
    "보험계리학과",
    "회계세무학과"
  ],
  "공학대학": [
    "건설환경공학과",
    "건축공학전공",
    "건축학전공",
    "건축학부",
    "교통·물류공학과",
    "기계공학과",
    "로봇공학과",
    "배터리소재화학공학과",
    "산업경영공학과",
    "스마트융합학부",
    "건축IT융합전공",
    "로봇융합전공",
    "소재·부품융합전공",
    "스마트ICT융합전공",
    "스마트건축구조시공융합전공",
    "스마트컨스트럭션융합전공",
    "지속가능건축융합전공",
    "에너지바이오학과",
    "융합시스템공학과",
    "재료화학공학과",
    "전자공학부",
    "지능형로봇학과",
    "해양융합공학과"
  ],
  "국제문화대학": [
    "영미언어·문화학과",
    "일본학과",
    "중국학과",
    "프랑스학과",
    "한국언어문학과"
  ],
  "약학대학": [
    "약학과"
  ],
  "디자인대학": [
    "디자인계열",
    "산업디자인학과",
    "영상디자인학과",
    "융합디자인학부",
    "주얼리·패션디자인학과",
    "커뮤니케이션디자인학과"
  ],
  "글로벌문화통상대학": [
    "글로벌문화통상학부"
  ],
  "연계전공대학": [
    "융합전공학과",
    "글로벌전략커뮤니케이션전공",
    "디자인공학전공",
    "비즈니스애널리틱스전공",
    "산업인공지능전공",
    "신산업소프트웨어전공",
    "지능형시스템반도체전공"
  ],
  "예체능대학": [
    "무용예술학과",
    "스포츠과학부",
    "스포츠문화전공",
    "스포츠코칭전공",
    "실용음악학과"
  ],
  "첨단융합대학": [
    "국방지능정보융합공학부",
    "국방전략기술공학과",
    "지능정보양자공학전공",
    "바이오신약융합학부",
    "바이오나노공학전공",
    "분자의약전공",
    "차세대반도체융합공학부",
    "반도체·디스플레이공학전공",
    "신소재·반도체공학전공"
  ],
  "커뮤니케이션&컬처대학": [
    "광고홍보학과",
    "문화인류학과",
    "문화콘텐츠학과",
    "미디어학과"
  ]
};

// 검색할 때 이름을 느슨하게 견준다. 'icpbl'처럼 기호를 빼고 쳐도, '미분적분학'을 흔히 부르는 대로 '미적분학'이라고 쳐도 찾는다
const looseName = (name) => normalize(name).replace(/미분적분/g, '미적분');

// 이미 쓴 색을 피해 새 과목에 색을 정한다
const assignColors = (current, added) => {
  const list = [...current];
  added.forEach(course => {
    const counts = COURSE_COLORS.map((_, i) => list.filter(c => c.colorIndex % 7 === i).length);
    list.push({ ...course, colorIndex: counts.indexOf(Math.min(...counts)) });
  });
  return list;
};

// 저장하지 않은 시간표. 새로고침해도 이어서 짤 수 있게 이 브라우저에만, 학기마다 따로 남긴다
// 2026년 2학기는 학기를 나누기 전에 쓰던 이름 그대로다
const DRAFT_KEY = SEMESTER.term === '2026-2' ? 'timetable_draft' : `timetable_draft_${SEMESTER.term}`;
const readDraft = () => {
  try {
    const draft = JSON.parse(readStore(DRAFT_KEY));
    return draft?.semester === SEMESTER.id && Array.isArray(draft.courses) ? draft : null;
  } catch {
    return null;
  }
};

// 여러 학과에 겹쳐 적힌 과목은 한 줄로 합친다. 시간표에는 그중 어느 번호로 저장돼 있어도 같은 과목이다
const isSavedIn = (course, courseIds) => course.ids.some(id => courseIds?.includes(id));

// 회원·시간표 표는 밖에서 읽을 수 없어서 DB 함수로만 주고받는다. 읽기만 할 때는 get으로 불러야 인터넷이 잠깐 끊겨도 저절로 다시 시도한다
const readOnly = { get: true };

// 회원이 저장한 시간표 목록. 못 불러오면 null
const fetchSaved = async (userId) => {
  const { data } = await supabase.rpc('saved_timetables', { p_member_id: userId, p_term: SEMESTER.term }, readOnly);
  return data;
};

function App() {
  const [allCourses, setAllCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadCount, setLoadCount] = useState(0); // '다시 불러오기'를 누른 횟수

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCollege, setSelectedCollege] = useState('전체');
  const [selectedDept, setSelectedDept] = useState('전체');
  const [selectedGrade, setSelectedGrade] = useState('전체');
  const [selectedCredit, setSelectedCredit] = useState('전체');
  const [selectedCourseType, setSelectedCourseType] = useState('전체');
  const [selectedArea, setSelectedArea] = useState('전체');
  const [selectedExactSlots, setSelectedExactSlots] = useState([]);
  const [isStrictMode, setIsStrictMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragMode, setDragMode] = useState(null); // 'select' or 'deselect'
  const [isTimeSelectMode, setIsTimeSelectMode] = useState(false);
  const [isMobileView, setIsMobileView] = useState(window.innerWidth <= 1024);
  const [isFilterCollapsed, setIsFilterCollapsed] = useState(true); // 휴대폰에서만 접는다
  const [displayCount, setDisplayCount] = useState(50);

  const [myTimetable, setMyTimetable] = useState([]);
  const [saving, setSaving] = useState(false);
  const [shareUrl, setShareUrl] = useState('');

  const [timetableName, setTimetableName] = useState('내 시간표');
  const [showTitleMenu, setShowTitleMenu] = useState(false);
  const [mobileTab, setMobileTab] = useState('timetable'); // 'timetable' or 'search'
  const [savedTimetables, setSavedTimetables] = useState([]);
  const [savedLoad, setSavedLoad] = useState('none'); // 저장 목록을 받았는지: 'none'(비회원) | 'loading' | 'failed' | 'done'
  const [afterLogin, setAfterLogin] = useState(''); // 로그인한 다음 이어서 할 일: 'save' | 'open'
  const [showSavedList, setShowSavedList] = useState(false);
  const [authInfo, setAuthInfo] = useState(null); // null = 선택 전, { type: 'guest'|'member', user } 
  const [adminStats, setAdminStats] = useState(null); // 관리자 통계 창에 보여 줄 자료. 창을 닫으면 버린다
  const [showBasicModal, setShowBasicModal] = useState(false);
  const [newMember, setNewMember] = useState(null); // 방금 가입한 회원. 과목을 다 불러오면 기본 시간표를 바로 만든다
  const [basicStart, setBasicStart] = useState(null); // 가입 정보로 자동으로 만들 때의 단과대·학과·학년
  const [basicChoice, setBasicChoice] = useState(null); // 기본 시간표 창에서 마지막으로 고른 것. 비회원이 다시 열 때 또 고르지 않게 한다
  const [mobilePreviewCourse, setMobilePreviewCourse] = useState(null);
  const [capturedImageUrl, setCapturedImageUrl] = useState(null);
  const [currentId, setCurrentId] = useState(null); // 지금 열어 둔 저장된 시간표
  const [detailCourse, setDetailCourse] = useState(null); // 시간표에서 누른 과목
  const [requiredCourses, setRequiredCourses] = useState(null); // 학과별 졸업 필수 과목. 과목 정보 창을 처음 열 때 불러온다
  const [showSaveChoice, setShowSaveChoice] = useState(false);
  const [toast, setToast] = useState('');
  const [question, setQuestion] = useState(null); // 앱 안에서 묻거나 알리는 창
  const [hoveredCourse, setHoveredCourse] = useState(null);
  const [sections, setSections] = useState({}); // 수업번호별 이수제한과 학년별 자리. 담았거나 목록에 보이는 과목만 불러온다
  const linkedTimetables = useRef(new WeakSet()); // 링크로 연 시간표. 고치기 전에는 짜던 시간표를 덮어쓰지 않는다
  const [theme, setTheme] = useState(document.documentElement.dataset.theme); // 첫 값은 index.html에서 정한다
  const timetableRef = useRef(null);

  // confirm·prompt·alert 대신 쓰는 창. 다른 앱 안에서 열린 브라우저는 기본 창을 막기도 해서, 눌러도 아무 일이 없을 수 있다
  // 확인을 누르면 true(적는 칸이 있으면 적은 글자), 취소하면 null을 준다
  const ask = (options) => new Promise(resolve => setQuestion({ ...options, resolve }));
  const tell = (title, text) => ask({ title, text, yes: '확인', noCancel: true });
  const answer = (value) => {
    question.resolve(value);
    setQuestion(null);
  };

  const getUserId = () => {
    let uid = localStorage.getItem('timetable_user_id');
    if (!uid) {
      uid = crypto.randomUUID();
      localStorage.setItem('timetable_user_id', uid);
    }
    return uid;
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // 모드를 직접 고르기 전에는 기기 설정이 바뀌면 따라간다
  useEffect(() => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      if (!readStore('theme')) setTheme(dark.matches ? 'dark' : 'light');
    };
    dark.addEventListener('change', follow);
    return () => dark.removeEventListener('change', follow);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    writeStore('theme', next);
    setTheme(next);
  };

  // localStorage에서 로그인 상태 복원
  useEffect(() => {
    let user = null;
    try {
      user = JSON.parse(readStore('app_user'));
    } catch { /* 깨진 기록이면 다시 로그인하게 둔다 */ }
    if (user?.id) {
      setAuthInfo({ type: 'member', user });
    } else if (readDraft()) {
      setAuthInfo({ type: 'guest' }); // 비회원이 짜던 시간표가 있으면 바로 이어서 보여 준다
    }
  }, []);

  // 회원은 자기 학과의 과목부터 보여 준다. 개편으로 목록에서 없어진 학과면 전체를 보여 준다
  const showDepartmentOf = (user) => {
    const departments = COLLEGE_MAPPING[user?.college];
    setSelectedCollege(departments ? user.college : '전체');
    setSelectedDept(departments?.includes(user.department) ? user.department : '전체');
  };

  const resetFilters = (user) => {
    showDepartmentOf(user);
    setSearchTerm('');
    setSelectedGrade('전체');
    setSelectedCredit('전체');
    setSelectedCourseType('전체');
    setSelectedArea('전체');
    setSelectedExactSlots([]);
    setIsStrictMode(false);
  };

  const keepSaved = (list) => {
    if (list) setSavedTimetables(list);
    setSavedLoad(list ? 'done' : 'failed');
    return list;
  };
  const refreshSaved = async () => keepSaved(await fetchSaved(authInfo.user.id));

  // 로그인하면 자기 학과와 저장된 시간표를 준비한다
  useEffect(() => {
    if (authInfo?.type !== 'member') {
      setSavedTimetables([]);
      setSavedLoad('none');
      return;
    }
    showDepartmentOf(authInfo.user);
    let stale = false; // 그새 로그아웃했으면 늦게 온 앞사람의 목록을 버린다
    setSavedLoad('loading');
    fetchSaved(authInfo.user.id).then(list => { if (!stale) keepSaved(list); });
    return () => { stale = true; };
  }, [authInfo]);

  // 저장한 뒤에 수강편람에서 없어진 과목은 보여 줄 수 없으니 말없이 빼지 않고 알린다
  const tellMissing = (count) => {
    if (count > 0) tell('빠진 과목이 있어요', `저장한 뒤에 수강편람에서 없어진 ${count}과목은 빼고 열었어요.`);
  };

  const findSavedCourses = (courseIds, courses = allCourses) => {
    const known = new Set(courses.flatMap(c => c.ids));
    tellMissing((courseIds || []).filter(id => !known.has(String(id))).length);
    return assignColors([], courses.filter(c => isSavedIn(c, courseIds)));
  };

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        setLoadFailed(false);
        const timetableId = new URLSearchParams(window.location.search).get('id');
        const { data: linked, error: linkError } = timetableId
          ? await supabase.rpc('shared_timetable', { p_id: timetableId }, readOnly).maybeSingle()
          : {};
        // 22P02는 주소의 번호가 엉터리라는 뜻이라, 지워진 시간표처럼 '없는 시간표'로 본다
        if (linkError && linkError.code !== '22P02') throw linkError;
        // 다른 학기의 시간표 링크면 그 학기로 다시 연다
        if (linked && linked.term !== SEMESTER.term && SEMESTERS[linked.term]) {
          window.location.replace(`?term=${linked.term}&id=${timetableId}`);
          return;
        }

        const [rows, { data: picked }] = await Promise.all([
          fetchAll(() => supabase.from(SEMESTER.table).select('*').order('id'), 5),
          // 과목 번호마다 담은 사람 수. 못 세도 과목은 볼 수 있다
          supabase.rpc('picked_counts', { p_term: SEMESTER.term }, readOnly),
        ]);
        if (rows.length === 0) throw new Error('과목이 하나도 없음');

        const allData = rows.map(c => {
          if (c.id === 4141) { // 2026년 2학기 자연어처리. 수강편람에는 집중수업으로만 적혀 있다
            return { ...c, time_str: '화(13:00-16:00)\r\n목(13:00-16:00)' };
          }
          return c;
        });

        const processedData = allData.map((row, index) => {
          let uniqueRoom = row.room || '';
          if (uniqueRoom.includes(',')) {
            uniqueRoom = [...new Set(uniqueRoom.split(',').map(r => r.trim()).filter(Boolean))].join(', ');
          }

          let capacityTotal = 0;
          if (row.capacity && row.capacity.includes('/')) {
            capacityTotal = parseInt(row.capacity.split('/')[1], 10);
          } else if (row.capacity) {
            capacityTotal = parseInt(row.capacity, 10);
          }

          return {
            id: row.id,
            ids: [String(row.id)],
            code: row.course_code,
            name: row.name,
            professor: row.professor,
            credits: row.credits,
            classification: row.classification,
            course_type: row.course_type || '',
            area: row.area || row.classification || '',
            capacity: row.capacity || '',
            capacityTotal: isNaN(capacityTotal) ? 0 : capacityTotal,
            detail: row.detail || '',
            department: row.department || '전체',
            targetGrade: row.target_grade || '공통',
            // 같은 과목도 학과마다 이수구분과 학년이 다를 수 있어서 줄마다 남긴다
            offers: [{ department: row.department || '', grade: row.target_grade || '공통', type: row.course_type || '' }],
            timeStr: row.time_str,
            room: uniqueRoom,
            timeSlots: parseTimeStr(row.time_str),
            sectionNos: [row.section_no ?? null], // 학교 수업번호. 없으면 신청 조건을 모르는 수업
            colorIndex: index % 7,
          };
        });

        const seen = new Map();
        const uniqueProcessed = [];

        for (const course of processedData) {
          const key = `${course.code}|${course.name}|${course.timeStr}`;
          if (seen.has(key)) {
            const existingCourse = seen.get(key);
            existingCourse.ids.push(...course.ids);
            existingCourse.offers.push(...course.offers);
            if (!existingCourse.sectionNos.includes(course.sectionNos[0])) existingCourse.sectionNos.push(course.sectionNos[0]);
            if (course.department) {
              existingCourse.department = existingCourse.department || '';
              if (!existingCourse.department.includes(course.department)) {
                existingCourse.department = existingCourse.department ? `${existingCourse.department}, ${course.department}` : course.department;
              }
            }
            if (course.professor) {
              existingCourse.professor = existingCourse.professor || '';
              if (!existingCourse.professor.includes(course.professor)) {
                existingCourse.professor = existingCourse.professor ? `${existingCourse.professor}, ${course.professor}` : course.professor;
              }
            }
          } else {
            seen.set(key, course);
            uniqueProcessed.push(course);
          }
        }
        for (const course of uniqueProcessed) {
          course.pickupCount = course.ids.reduce((sum, id) => sum + (picked?.[id] || 0), 0);
        }

        setAllCourses(uniqueProcessed);
        import('./BasicTimetableModal').catch(() => {}); // 이 화면을 켜 둔 사이에 새로 배포해도 열리게 미리 받아 둔다

        const draft = readDraft();
        if (draft && (!linked || timetableId === draft.savedId)) {
          const byId = new Map(uniqueProcessed.flatMap(c => c.ids.map(id => [id, c])));
          const courses = draft.courses.filter(([id]) => byId.has(String(id)));
          setMyTimetable(courses.map(([id, colorIndex]) => ({ ...byId.get(String(id)), colorIndex })));
          setTimetableName(draft.name || '내 시간표');
          setCurrentId(draft.savedId);
          tellMissing(draft.courses.length - courses.length);
        } else if (linked) {
          const savedCourses = findSavedCourses(linked.course_ids, uniqueProcessed);
          linkedTimetables.current.add(savedCourses);
          setMyTimetable(savedCourses);
          setCurrentId(timetableId);
          if (linked.name) setTimetableName(linked.name);
        }
        if (timetableId && !linked) {
          window.history.replaceState({}, '', HOME);
          tell('없는 시간표예요', '지워졌거나 주소가 잘못된 링크예요.');
        }
      } catch (err) {
        console.error(err);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [loadCount]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading || allCourses.length === 0 || linkedTimetables.current.has(myTimetable)) return;
    if (myTimetable.length === 0) {
      writeStore(DRAFT_KEY, null);
      return;
    }
    writeStore(DRAFT_KEY, JSON.stringify({
      semester: SEMESTER.id,
      name: timetableName,
      savedId: currentId,
      courses: myTimetable.map(c => [c.id, c.colorIndex]),
    }));
  }, [loading, allCourses, myTimetable, timetableName, currentId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(timer);
  }, [toast]);

  const allDepartments = useMemo(() => {
    const depts = new Set();
    allCourses.forEach(course => {
      if (course.department) {
        course.department.split(',').forEach(d => depts.add(d.trim()));
      }
    });
    return ['전체', ...Array.from(depts).sort()];
  }, [allCourses]);

  const availableDepartments = useMemo(() => {
    if (selectedCollege === '전체') {
      return allDepartments;
    } else if (COLLEGE_MAPPING[selectedCollege]) {
      return ['전체', ...COLLEGE_MAPPING[selectedCollege]];
    } else {
      return ['전체'];
    }
  }, [selectedCollege, allDepartments]);

  const allAreas = useMemo(() => {
    const areas = new Set(allCourses.map(c => c.area).filter(Boolean));
    return ['전체', ...Array.from(areas).sort()];
  }, [allCourses]);

  const allCourseTypes = useMemo(() => {
    const typeCounts = {};
    allCourses.forEach(c => {
      if (c.course_type) {
        typeCounts[c.course_type] = (typeCounts[c.course_type] || 0) + 1;
      }
    });
    const sortedTypes = Object.keys(typeCounts).sort((a, b) => typeCounts[b] - typeCounts[a]);
    return ['전체', ...sortedTypes];
  }, [allCourses]);

  const allCredits = useMemo(() => [...new Set(allCourses.map(c => Number(c.credits)))].sort((a, b) => a - b), [allCourses]);

  const grades = ['전체', '1', '2', '3', '4', '5', '6', '공통'];
  const days = ['전체', '월', '화', '수', '목', '금', '토', '일'];
  const times = ['전체', '오전(12시 이전)', '오후(12시~18시)', '야간(18시 이후)'];

  // 교양선택·교직처럼 학과를 가리지 않는 과목은, 검색어·영역이나 그 이수구분으로 찾으면 단과대나 학과를 골라 두었어도 보여 준다
  const isForEveryoneShown = searchTerm.trim() !== '' || selectedArea !== '전체'
    || (selectedCourseType !== '전체' && !selectedCourseType.startsWith('전공'));

  // 단과대·학과·학년·이수구분 필터에 모두 맞는 줄. 같은 과목도 학과마다 학년과 이수구분이 다르다
  const matchOffer = useCallback((course, inAnyDepartment = false) => course.offers.find(offer => {
    const departments = departmentsOf(offer);
    const isForEveryone = inAnyDepartment || (isForEveryoneShown && departments.includes(EVERYONE));
    if (selectedCollege !== '전체' && !isForEveryone && !departments.some(d => COLLEGE_MAPPING[selectedCollege]?.includes(d))) return false;
    if (selectedDept !== '전체' && !isForEveryone && !departments.includes(selectedDept)) return false;
    // '공통' 과목은 모든 학년이 들을 수 있어서 몇 학년을 골라도 보여 준다
    if (selectedGrade !== '전체' && ![selectedGrade, '공통'].includes(offer.grade)) return false;
    return selectedCourseType === '전체' || offer.type === selectedCourseType;
  }), [selectedCollege, selectedDept, selectedGrade, selectedCourseType, isForEveryoneShown]);

  const filteredCourses = useMemo(() => {
    const looseTerm = looseName(searchTerm);
    const search = (inAnyDepartment) => allCourses.filter(course => {
      if (!matchOffer(course, inAnyDepartment)) return false;

      // 학점 필터
      if (selectedCredit !== '전체') {
        if (String(course.credits) !== selectedCredit) return false;
      }

      // 영역 필터
      if (selectedArea !== '전체') {
        if ((course.area || '') !== selectedArea) return false;
      }

      // 검색어 필터
      if (searchTerm) {
        const term = searchTerm.replace(/\s+/g, '').toLowerCase();
        const courseName = (course.name || '').replace(/\s+/g, '').toLowerCase();
        const courseCode = (course.code || '').replace(/\s+/g, '').toLowerCase();
        const professor = (course.professor || '').replace(/\s+/g, '').toLowerCase();
        const isFound = courseName.includes(term) || courseCode.includes(term) || professor.includes(term)
          || (looseTerm.length > 1 && looseName(course.name).includes(looseTerm));
        if (!isFound) return false;
      }

      // 요일/시간 필터 (정밀 검색 모드)
      if (selectedExactSlots.length > 0) {
        if (!course.timeSlots || course.timeSlots.length === 0) return false;

        const courseChunks = [];
        for (const cSlot of course.timeSlots) {
          const startMin = parseInt(cSlot.start.split(':')[0]) * 60 + parseInt(cSlot.start.split(':')[1]);
          const endMin = parseInt(cSlot.end.split(':')[0]) * 60 + parseInt(cSlot.end.split(':')[1]);

          const chunks = [];
          for (let m = startMin; m < endMin; m += 30) {
            const h = Math.floor(m / 60).toString().padStart(2, '0');
            const mn = (m % 60).toString().padStart(2, '0');
            chunks.push(`${cSlot.day}-${h}:${mn}`);
          }
          courseChunks.push({ day: cSlot.day, chunks });
        }

        const selectedSet = new Set(selectedExactSlots.map(s => `${s.day}-${s.start}`));

        if (isStrictMode) {
          // 엄격 모드: 과목의 '모든' 수업시간이 선택된 영역 안에 '완전히' 들어가야 함
          const allChunksMatch = courseChunks.every(c => c.chunks.every(chunk => selectedSet.has(chunk)));
          if (!allChunksMatch) return false;
        } else {
          // 일반 모드: 과목의 여러 시간대 중 '일부'라도 선택된 영역과 '겹치면' 됨
          const anyOverlap = courseChunks.some(c => c.chunks.some(chunk => selectedSet.has(chunk)));
          if (!anyOverlap) return false;
        }
      }
      return true;
    });
    // 회원은 자기 학과가 미리 골라져 있다. 이름으로 찾는 과목이 거기 없으면 다른 학과에서도 찾는다
    const found = search(false);
    return found.length === 0 && searchTerm.trim() !== '' ? search(true) : found;
  }, [allCourses, matchOffer, selectedCredit, selectedArea, searchTerm, selectedExactSlots, isStrictMode]);

  useEffect(() => {
    setDisplayCount(50);
    setHoveredCourse(null); // 마우스 밑에 있던 과목이 목록에서 사라지면 미리보기도 지운다
  }, [filteredCourses]);

  // 과목들의 신청 조건 가운데 아직 모르는 것을 불러온다. 못 불러오면 신청 시기만 빠지고 나머지는 그대로 쓸 수 있다
  const loadSections = async (courses) => {
    const missing = [...new Set(courses.flatMap(c => c.sectionNos))].filter(no => no && !(no in sections));
    if (missing.length === 0) return sections;
    const { data } = await supabase
      .from('course_sections')
      .select('*, rules:course_section_rules(department, major_type, grades)')
      .eq('term', SEMESTER.term)
      .in('section_no', missing);
    if (!data) return sections;
    const found = Object.fromEntries(data.map(section => [section.section_no, section]));
    const added = Object.fromEntries(missing.map(no => [no, found[no] || null]));
    setSections(prev => ({ ...prev, ...added }));
    return { ...sections, ...added };
  };

  // 담았거나 목록에 보이는 과목의 신청 조건
  useEffect(() => {
    const shown = [...myTimetable, ...filteredCourses.slice(0, displayCount)];
    const timer = setTimeout(() => loadSections(shown), 200); // 검색어를 치는 동안에는 기다린다
    return () => clearTimeout(timer);
  }, [myTimetable, filteredCourses, displayCount, sections]); // eslint-disable-line react-hooks/exhaustive-deps

  const isFoundElsewhere = filteredCourses.length > 0 && !matchOffer(filteredCourses[0]);

  // 휴대폰에서 접혀 있는 필터 가운데 골라 둔 것의 수
  const detailFilterCount = [selectedCourseType !== '전체', selectedArea !== '전체', selectedExactSlots.length > 0].filter(Boolean).length;

  const handleScroll = (e) => {
    const { scrollTop, clientHeight, scrollHeight } = e.target;
    // 맨 밑으로 스크롤 시 50개씩 추가 로드
    if (scrollHeight - scrollTop <= clientHeight + 100) {
      if (displayCount < filteredCourses.length) {
        setDisplayCount(prev => prev + 50);
      }
    }
  };

  const totalCredits = myTimetable.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);

  const cyberCourses = myTimetable.filter(isLimitedCyber);
  const cyberCredits = cyberCourses.reduce((sum, course) => sum + Number(course.credits), 0);

  // 이미 담은 같은 과목의 다른 분반. 같은 과목은 한 학기에 한 분반만 들을 수 있다
  const findSibling = (course) => myTimetable.find(c => c.code === course.code);

  // course를 담으려면 빼야 하는 과목: 같은 과목의 다른 분반이거나, 시간이 겹치거나, 사이버 강의 한도를 넘게 하는 것
  const findConflicts = (course) => {
    const extraCyber = cyberToDrop(course, myTimetable.filter(c => c.code !== course.code));
    return myTimetable.filter(existing => existing.code === course.code || extraCyber.includes(existing) || slotsOverlap(course.timeSlots, existing.timeSlots));
  };

  // 시간표를 바꾸면서 목록의 '담은 인원'도 맞춘다. 저장된 시간표에 이미 있는 과목은 벌써 세어져 있다
  const changeTimetable = (next) => {
    const before = new Set(myTimetable.map(c => c.id));
    const after = new Set(next.map(c => c.id));
    const isSaved = (course) => savedTimetables.some(tbl => isSavedIn(course, tbl.course_ids));
    setAllCourses(prev => prev.map(c => {
      const change = (after.has(c.id) ? 1 : 0) - (before.has(c.id) ? 1 : 0);
      return change === 0 || isSaved(c) ? c : { ...c, pickupCount: Math.max((c.pickupCount || 0) + change, 0) };
    }));
    setMyTimetable(next);
    setShareUrl('');
  };

  const executeAddCourse = (course, isMobileOverwrite = false) => {
    const conflicts = findConflicts(course);
    const overlaps = conflicts.filter(c => c.code !== course.code);
    if (overlaps.length > 0 && !isMobileOverwrite) {
      tell('시간이 겹쳐요', `‘${overlaps.map(c => c.name).join('’, ‘')}’ 시간과 겹쳐서 담지 않았어요.`);
      return;
    }
    changeTimetable(assignColors(myTimetable.filter(c => !conflicts.includes(c)), [course]));
    if (isMobileView) setToast(`‘${course.name}’ 담았어요`);
  };

  const addCourse = async (course) => {
    if (myTimetable.some(c => c.id === course.id)) return;

    const sibling = findSibling(course);
    const extraCyber = cyberToDrop(course, myTimetable.filter(c => c !== sibling));
    if (extraCyber.length > 0) {
      const text = `‘${namesText(extraCyber.map(c => c.name))}’ 빼고 ‘${course.name}’ 담을까요?`;
      const isSure = await ask({ title: `교양 사이버 강의는 ${MAX_CYBER_CREDITS}학점까지 들을 수 있어요`, text, yes: '바꿔 담기' });
      if (isSure) executeAddCourse(course, true);
      return;
    }

    const isOutsideGrid = !course.timeSlots || course.timeSlots.length === 0 || isSpecialCourse(course);

    if (isMobileView && !isOutsideGrid) {
      setToast(''); // 방금 담았다는 안내가 남아 있으면 미리보기 창의 단추를 가린다
      setMobilePreviewCourse(course);
      setMobileTab('timetable');
      return;
    }
    const question = sibling
      ? { title: `‘${course.name}’ 분반을 바꿀까요?`, text: `${timeText(sibling)} → ${timeText(course)}`, yes: '바꾸기' }
      : isMobileView && { title: `‘${course.name}’ 담을까요?`, text: `${timeText(course)} · 시간표 아래쪽에 따로 적혀요.`, yes: '담기' };
    const canAdd = findConflicts(course).every(c => c === sibling); // 다른 과목과 겹치면 묻지 않고 바로 알려 준다
    if (!question || !canAdd || await ask(question)) executeAddCourse(course);
  };

  const closeBasicModal = useCallback(() => setShowBasicModal(false), []);

  useEffect(() => {
    if (!detailCourse || requiredCourses) return;
    import('./data/requiredCourses.json').then(file => setRequiredCourses(file.default)).catch(() => {}); // 못 불러오면 '졸업필수' 표시만 빠진다
  }, [detailCourse, requiredCourses]);

  const openBasicModal = (start = null) => {
    setBasicStart(start);
    setShowBasicModal(true);
  };

  const handleAuth = (info) => {
    setAuthInfo(info);
    if (info.isNew) setNewMember(info.user);
    setAfterLogin(next => (info.type === 'member' ? next || 'open' : ''));
  };

  useEffect(() => {
    if (!newMember || allCourses.length === 0) return;
    setNewMember(null);
    // 비회원으로 담아 둔 과목이나 공유받은 시간표가 있으면 건드리지 않는다
    if (myTimetable.length === 0) {
      openBasicModal({ college: newMember.college, department: newMember.department, grade: String(newMember.grade) });
    }
  }, [newMember, myTimetable, allCourses]);

  // 담아 둔 과목이 있으면 가입해도 기본 시간표를 만들지 않는다
  const signupNote = afterLogin === 'save' ? '가입하면 지금 시간표를 바로 저장해 드려요'
    : myTimetable.length > 0 ? '지금 담은 과목은 가입해도 그대로 남아 있어요'
    : '가입하면 우리 학과 기본 수업으로 시간표를 바로 만들어 드려요';

  const applyBasicTimetable = (courses, keepCurrent) => {
    const next = assignColors(keepCurrent ? myTimetable : [], courses);
    changeTimetable(next);
    if (!keepCurrent) {
      window.history.pushState({}, '', HOME);
      setCurrentId(null);
    }
    setShowBasicModal(false);
    setMobileTab('timetable');
  };

  const removeCourse = async (course, isSure = false) => {
    if (!isSure && !(await ask({ title: `‘${course.name}’ 뺄까요?`, yes: '빼기' }))) return;
    changeTimetable(myTimetable.filter(c => c.code !== course.code));
  };

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setIsDragging(false);
      setDragMode(null);
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    window.addEventListener('touchend', handleGlobalMouseUp);

    const handleResize = () => {
      const isMobile = window.innerWidth <= 1024;
      setIsMobileView(isMobile);
      if (!isMobile) setMobilePreviewCourse(null); // 태블릿을 돌려 PC 화면이 되면 취소 단추가 없다
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('touchend', handleGlobalMouseUp);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const handleDayHeaderClick = (day) => {
    const allDaySlots = [];
    for (let idx = 0; idx < SELECT_UNTIL - 9; idx++) {
      const hourStr = (idx + 9).toString().padStart(2, '0');
      allDaySlots.push({ day, start: `${hourStr}:00`, end: `${hourStr}:30` });
      allDaySlots.push({ day, start: `${hourStr}:30`, end: `${(idx + 10).toString().padStart(2, '0')}:00` });
    }

    const isAllSelected = allDaySlots.every(slot =>
      selectedExactSlots.some(s => s.day === slot.day && s.start === slot.start)
    );

    if (isAllSelected) {
      setSelectedExactSlots(prev => prev.filter(s => s.day !== day));
    } else {
      setSelectedExactSlots(prev => {
        const next = prev.filter(s => s.day !== day);
        return [...next, ...allDaySlots];
      });
    }
  };

  const getSlotObj = (day, timeIdx, isHalf) => {
    const hour = timeIdx + 9;
    const startMins = isHalf ? '30' : '00';
    const endHour = isHalf ? hour + 1 : hour;
    const endMins = isHalf ? '00' : '30';
    const formatTime = (h, m) => `${h.toString().padStart(2, '0')}:${m}`;
    return { day, start: formatTime(hour, startMins), end: formatTime(endHour, endMins) };
  };

  const applyDragSelection = (slotObj, mode) => {
    setSelectedExactSlots(prev => {
      const exists = prev.find(s => s.day === slotObj.day && s.start === slotObj.start);
      if (mode === 'select' && !exists) {
        return [...prev, slotObj];
      } else if (mode === 'deselect' && exists) {
        return prev.filter(s => !(s.day === slotObj.day && s.start === slotObj.start));
      }
      return prev;
    });
  };

  const handleEmptyCellMouseDown = (day, timeIdx, isHalf) => {
    const slotObj = getSlotObj(day, timeIdx, isHalf);
    const isSelected = selectedExactSlots.some(s => s.day === slotObj.day && s.start === slotObj.start);
    const newMode = isSelected ? 'deselect' : 'select';
    setIsDragging(true);
    setDragMode(newMode);
    applyDragSelection(slotObj, newMode);
  };

  const handleEmptyCellMouseEnter = (day, timeIdx, isHalf) => {
    if (!isDragging || !dragMode) return;
    const slotObj = getSlotObj(day, timeIdx, isHalf);
    applyDragSelection(slotObj, dragMode);
  };

  const handleFilterChange = (setter, value) => {
    setter(value);
  };

  const signOut = () => {
    writeStore('app_user', null);
    setAuthInfo(null);
  };

  const startOver = (name) => {
    changeTimetable([]);
    setCurrentId(null);
    setTimetableName(name);
    window.history.pushState({}, '', HOME);
  };

  const logOut = async () => {
    if (!(await ask({ title: '로그아웃할까요?', text: '지금 화면의 시간표는 비워져요. 저장한 시간표는 그대로 남아 있어요.', yes: '로그아웃' }))) return;
    startOver('내 시간표');
    resetFilters(null);
    signOut();
  };

  const saveTimetable = async () => {
    if (myTimetable.length === 0) {
      tell('담은 과목이 없어요', '시간표에 과목을 먼저 담아 주세요.');
      return;
    }
    if (!authInfo || authInfo.type !== 'member') {
      if (await ask({ title: '저장하려면 로그인이 필요해요', text: '로그인하거나 가입하면 지금 시간표를 바로 저장해 드려요.', yes: '로그인하기' })) {
        setAfterLogin('save');
        setAuthInfo(null);
      }
      return;
    }
    if (savedTimetables.some(t => t.id === currentId)) setShowSaveChoice(true);
    else saveAsNew();
  };

  // 로그인하면 저장 목록을 받는 대로 저장하려던 시간표는 이어서 저장하고, 짜던 것이 없으면 저장해 둔 시간표를 연다
  useEffect(() => {
    if (!afterLogin || allCourses.length === 0 || !['done', 'failed'].includes(savedLoad)) return;
    setAfterLogin('');
    if (afterLogin === 'save') {
      saveTimetable();
    } else if (myTimetable.length === 0 && savedTimetables.length > 0) {
      loadSavedTimetable(savedTimetables[0]);
      setToast(`‘${savedTimetables[0].name || '내 시간표'}’ 열었어요`);
    }
  }, [afterLogin, savedLoad, allCourses]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveAsNew = async () => {
    setShowSaveChoice(false);
    setSaving(true); // 맨 먼저 단추를 잠가야 빠르게 두 번 눌러도 한 번만 저장된다
    try {
      // 다른 기기에서 저장하거나 지웠을 수 있으니 목록부터 다시 받는다
      const saved = await refreshSaved();
      if (!saved) throw new Error('저장된 시간표 목록을 불러오지 못함');
      if (saved.length >= 3) {
        tell('시간표는 3개까지 저장할 수 있어요', `‘${saved.map(t => t.name).join('’, ‘')}’ 가운데 하나를 목록에서 지우고 다시 저장해 주세요.`);
        return;
      }

      // 목록에서 헷갈리지 않게 같은 이름이 있으면 번호를 붙인다
      const names = new Set(saved.map(t => t.name));
      let name = timetableName;
      for (let n = 2; names.has(name); n++) name = `${timetableName.replace(/ \d+$/, '')} ${n}`;

      const { data, error } = await supabase
        .rpc('save_timetable', { p_member_id: authInfo.user.id, p_name: name, p_course_ids: myTimetable.map(c => String(c.id)), p_term: SEMESTER.term })
        .single();

      if (error) throw error;

      setSavedTimetables(prev => [data, ...prev]);
      setTimetableName(name);
      setCurrentId(data.id);
      const newUrl = `${window.location.origin}?id=${data.id}`;
      setShareUrl(newUrl);
      window.history.pushState({}, '', `?id=${data.id}`);
      setToast(`‘${name}’ 저장했어요 (${saved.length + 1}/3)`);
    } catch (err) {
      console.error(err);
      tell('저장하지 못했어요', '담은 과목은 그대로 있어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setSaving(false);
    }
  };

  // 시간표를 고치거나 지울 때 DB가 주인인지 확인한다. 관리자는 아이디가 공개돼 있어 비밀번호까지 확인한다
  const isAdmin = ADMIN_USERNAMES.includes(authInfo?.user?.username);
  const ownerParams = async () => {
    const password = isAdmin
      ? await ask({ title: '관리자 비밀번호', yes: '확인', input: { type: 'password', autoComplete: 'current-password' } })
      : null;
    return isAdmin && !password ? null : { p_username: authInfo.user.username, p_password: password };
  };

  // DB가 거절하면 목록을 다시 받아, 그새 다른 기기에서 지운 시간표인지 주인 확인에 걸린 것인지 가린다
  const isGone = async (id) => {
    const saved = await refreshSaved();
    return Boolean(saved) && !saved.some(t => t.id === id);
  };
  const tellNotOwner = async () => {
    if (isAdmin) tell('비밀번호가 맞지 않아요', '관리자 비밀번호를 확인하고 다시 해 주세요.');
    else if (await ask({ title: '다시 로그인해 주세요', text: '이 시간표의 주인인지 확인하지 못했어요. 지금 화면의 시간표는 그대로 남아 있어요.', yes: '로그인하기' })) signOut();
  };

  // PT429는 관리자 비밀번호를 여러 번 틀려 DB가 잠깐 막은 것. 까닭도 DB가 적어 준다
  const whyFailed = (error) => error.code === 'PT429' ? error.message : '인터넷 연결을 확인하고 다시 눌러 주세요.';

  // 통계는 DB가 관리자 비밀번호를 확인한 뒤에만 준다
  const openAdmin = async () => {
    const owner = await ownerParams();
    if (!owner) return;
    const { data, error } = await supabase.rpc('admin_stats', owner);
    if (data) setAdminStats(data);
    else if (error) tell('통계를 불러오지 못했어요', whyFailed(error));
    else tellNotOwner();
  };

  const overwriteSaved = async () => {
    setShowSaveChoice(false);
    const owner = await ownerParams();
    if (!owner) return;
    setSaving(true);
    const courseIds = myTimetable.map(c => String(c.id));
    const { data: updated, error } = await supabase.rpc('update_timetable', { p_id: currentId, p_name: timetableName, p_course_ids: courseIds, ...owner });
    const gone = !updated && !error && await isGone(currentId);
    setSaving(false);
    if (updated) {
      setSavedTimetables(prev => prev.map(t => t.id === currentId ? { ...t, name: timetableName, course_ids: courseIds } : t));
      setToast(`‘${timetableName}’에 덮어썼어요`);
    } else if (error) {
      tell('저장하지 못했어요', `담은 과목은 그대로 있어요. ${whyFailed(error)}`);
    } else if (!gone) {
      tellNotOwner();
    } else if (await ask({ title: '다른 기기에서 지운 시간표예요', text: '덮어쓸 시간표가 없어요. 지금 화면의 시간표를 새로 저장할까요?', yes: '새로 저장' })) {
      saveAsNew();
    }
  };

  const downloadTimetableImage = async () => {
    if (!timetableRef.current) return;
    try {
      // 스크롤 위치 백업
      const prevX = window.scrollX;
      const prevY = window.scrollY;

      // 스크롤을 맨 위로 일시적으로 올림 (html2canvas 오프셋 버그 방지)
      window.scrollTo(0, 0);
      await new Promise(resolve => setTimeout(resolve, 50));

      const canvas = await html2canvas(timetableRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        // html2canvas는 넘친 과목명을 자르기만 하고 …을 못 그려서 글자를 직접 줄인다
        onclone: (doc) => doc.querySelectorAll('.course-title-text').forEach(el => {
          for (let text = el.textContent; text && el.scrollHeight > el.clientHeight + 2; text = text.slice(0, -1)) el.textContent = text.slice(0, -1) + '…';
        }),
      });

      // 스크롤 위치 복구
      window.scrollTo(prevX, prevY);

      const imgData = canvas.toDataURL('image/png');
      const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

      if (isMobileDevice) {
        setCapturedImageUrl(imgData);
      } else {
        const link = document.createElement('a');
        link.download = `${timetableName || '시간표'}.png`;
        link.href = imgData;
        link.click();
      }
    } catch (err) {
      console.error(err);
      tell('이미지를 만들지 못했어요', '한 번 더 눌러 보고, 그래도 안 되면 화면을 캡처해 주세요.');
    }
  };

  const deleteSavedTimetable = async (tbl) => {
    if (!(await ask({ title: `‘${tbl.name || '내 시간표'}’ 지울까요?`, text: '지우면 되돌릴 수 없어요.', yes: '지우기' }))) return;
    const owner = await ownerParams();
    if (!owner) return;
    const { data: deleted, error } = await supabase.rpc('delete_timetable', { p_id: tbl.id, ...owner });
    if (error) tell('지우지 못했어요', whyFailed(error));
    else if (deleted) setSavedTimetables(prev => prev.filter(t => t.id !== tbl.id));
    else if (!(await isGone(tbl.id))) tellNotOwner();
  };

  // 저장된 것과 다르게 고친 시간표인지. 링크로 열어 보기만 한 것은 아니다
  const hasUnsavedChange = () => {
    if (myTimetable.length === 0 || linkedTimetables.current.has(myTimetable)) return false;
    const saved = savedTimetables.find(t => t.id === currentId);
    const savedCount = saved && allCourses.filter(c => isSavedIn(c, saved.course_ids)).length;
    return !saved || savedCount !== myTimetable.length || !myTimetable.every(c => isSavedIn(c, saved.course_ids));
  };

  const loadSavedTimetable = async (tbl) => {
    setShowSavedList(false);
    if (hasUnsavedChange() && !(await ask({
      title: '저장하지 않은 시간표가 있어요',
      text: `다른 시간표를 열면 지금 담은 ${myTimetable.length}과목은 사라져요.`,
      yes: '열기',
    }))) return;
    changeTimetable(findSavedCourses(tbl.course_ids));
    setTimetableName(tbl.name || '내 시간표');
    setCurrentId(tbl.id);
    window.history.pushState({}, '', `?id=${tbl.id}`);
  };

  const student = {
    department: authInfo?.user?.department,
    grade: authInfo?.user?.grade,
    doubleMajor: authInfo?.user?.double_major,
  };
  const statusOf = (course) => courseStatus(course, sections, student);
  const renderTiming = (course) => {
    const { label } = statusOf(course);
    return label && <span className={`course-timing${label === '불가' ? ' is-never' : ''}`}>{label}</span>;
  };
  // 시간표 칸의 강의실과 그 밑의 신청 시기. 자리가 모자라면 뒤에 적은 강의실이 빠지도록 거꾸로 적고, 보이는 순서는 CSS로 뒤집는다
  const renderFoot = (course) => (
    <div className="course-foot">
      {renderTiming(course)}
      <div className="room">{shortRoom(course.room) || professorText(course.professor)}</div>
    </div>
  );
  // PC에서 과목에 마우스를 올리면 보이는 설명
  const hintOf = (course) => {
    const { text, note } = statusOf(course);
    return [text, note && `조건: ${note}`, '누르면 자세히 볼 수 있어요'].filter(Boolean).join('\n');
  };

  const renderCourseBlocks = (baseHour, totalRows) => {
    const blocks = [];
    myTimetable.forEach(course => {
      if (isSpecialCourse(course)) return;
      course.timeSlots?.forEach(slot => {
        const dayIdx = DAYS.indexOf(slot.day);
        if (dayIdx === -1) return;

        let startRow = timeToRowIndex(slot.start, baseHour);
        let endRow = timeToRowIndex(slot.end, baseHour);

        if (startRow < 0) startRow = 0;
        if (startRow >= totalRows) return;
        if (endRow > totalRows) endRow = totalRows;
        if (startRow >= endRow) return;

        const span = endRow - startRow;

        const gridColumn = dayIdx + 2;
        const gridRow = startRow + 2;

        blocks.push(
          <div
            key={`${course.code}-${slot.day}-${slot.start}`}
            className="course-block"
            style={{
              position: 'relative',
              gridColumn,
              gridRow: `${gridRow} / span ${span}`,
              backgroundColor: COURSE_COLORS[course.colorIndex % 7],
              color: '#ffffff',
              opacity: isTimeSelectMode ? 0.2 : 1,
              pointerEvents: isTimeSelectMode ? 'none' : 'auto',
              zIndex: 10
            }}
            onClick={() => {
              if (!isTimeSelectMode) setDetailCourse(course);
            }}
            title={isMobileView ? undefined : hintOf(course)}
          >
            <div className="title" style={{ display: 'flex', alignItems: 'center', gap: '2px', flexWrap: 'wrap', color: '#ffffff' }}>
              <span className="course-title-text" style={{ fontWeight: '800' }}>{course.name}</span>
              {/pbl/i.test(course.detail) || /pbl/i.test(course.name) ? <span className="course-tag-text" style={{ fontSize: '0.6rem', fontWeight: '800', color: '#ffeb3b', textShadow: '0 1px 2px rgba(0,0,0,0.2)' }}>(PBL)</span> : null}
              {/(영어전용|영어|원어)/.test(course.detail) ? <span className="course-tag-text" style={{ fontSize: '0.6rem', fontWeight: '800', color: '#ffeb3b', textShadow: '0 1px 2px rgba(0,0,0,0.2)' }}>(영어)</span> : null}
            </div>
            {renderFoot(course)}
          </div>
        );
      });
    });

    // 미리보기 블럭 렌더링
    const renderPreviewCourse = (previewCourse) => {
      if (!previewCourse) return;
      if (myTimetable.some(c => c.id === previewCourse.id)) return;
      if (isSpecialCourse(previewCourse)) return;

      previewCourse.timeSlots?.forEach(slot => {
        const dayIdx = DAYS.indexOf(slot.day);
        if (dayIdx === -1) return;

        let startRow = timeToRowIndex(slot.start, baseHour);
        let endRow = timeToRowIndex(slot.end, baseHour);

        if (startRow < 0) startRow = 0;
        if (startRow >= totalRows) return;
        if (endRow > totalRows) endRow = totalRows;
        if (startRow >= endRow) return;

        const span = endRow - startRow;

        const gridColumn = dayIdx + 2;
        const gridRow = startRow + 2;

        blocks.push(
          <div
            key={`preview-${previewCourse.code}-${slot.day}-${slot.start}`}
            className="course-block"
            style={{
              gridColumn,
              gridRow: `${gridRow} / span ${span}`,
              backgroundColor: `rgba(92, 107, 192, 0.6)`,
              border: `2px dashed var(--primary)`,
              zIndex: 20,
              pointerEvents: 'none',
              boxShadow: '0 4px 12px rgba(92, 107, 192, 0.4)',
              animation: 'pulse 1.5s infinite'
            }}
          >
            <div className="title" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}>
              <span className="course-title-text">{previewCourse.name}</span>
              <span className="course-tag-text">(미리보기)</span>
            </div>
            {renderFoot(previewCourse)}
          </div>
        );
      });
    };

    if (hoveredCourse) renderPreviewCourse(hoveredCourse);
    if (mobilePreviewCourse && mobilePreviewCourse.id !== hoveredCourse?.id) renderPreviewCourse(mobilePreviewCourse);

    return blocks;
  };

  const handleGridTouchMove = (e) => {
    // 메인 시간표에서는 작동하지 않고 모달에서만 isDragging이 켜질 수 있습니다.
    if (!isDragging) return;
    const touch = e.touches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    if (el && el.dataset && el.dataset.day) {
      handleEmptyCellMouseEnter(el.dataset.day, parseInt(el.dataset.timeidx), el.dataset.ishalf === 'true');
    }
  };

  // 칸을 톡 누르면 손가락 신호 뒤에 마우스 신호가 한 번 더 와서, 고르자마자 다시 풀린다
  const handleGridTouchEnd = (e) => {
    if (e.target.dataset.day) e.preventDefault();
  };

  const getTimetableDays = (isModal) => {
    const baseDays = ['월', '화', '수', '목', '금'];
    if (isModal) return [...baseDays, '토'];

    const coursesToCheck = [...myTimetable];
    if (hoveredCourse) coursesToCheck.push(hoveredCourse);
    if (mobilePreviewCourse) coursesToCheck.push(mobilePreviewCourse);

    const hasSaturday = coursesToCheck.some(c =>
      !isSpecialCourse(c) && c.timeSlots && c.timeSlots.some(s => s.day === '토')
    );

    return hasSaturday ? [...baseDays, '토'] : baseDays;
  };

  const renderTimetableGrid = () => {
    const canSelect = isTimeSelectMode;
    let earliestHour = 9;
    let latestHour = 15; // 기본 최소 15시까지

    if (isTimeSelectMode) {
      earliestHour = 9;
      latestHour = SELECT_UNTIL;
    } else {
      const coursesToCheck = [...myTimetable];
      if (hoveredCourse) coursesToCheck.push(hoveredCourse);
      if (mobilePreviewCourse) coursesToCheck.push(mobilePreviewCourse);

      let minStart = 24;
      let maxEnd = 0;

      coursesToCheck.forEach(course => {
        if (!isSpecialCourse(course) && course.timeSlots) {
          course.timeSlots.forEach(slot => {
            const [startH] = slot.start.split(':').map(Number);
            const [endH, endM] = slot.end.split(':').map(Number);
            const slotEndH = endM > 0 ? endH + 1 : endH;
            if (startH < minStart) minStart = startH;
            if (slotEndH > maxEnd) maxEnd = slotEndH;
          });
        }
      });

      if (minStart !== 24 && maxEnd !== 0) {
        earliestHour = Math.min(9, minStart);
        latestHour = Math.max(15, maxEnd);
      }
    }

    const displayHours = latestHour - earliestHour;
    const totalRows = displayHours * 2;

    const localTimeLabels = [];
    for (let i = earliestHour; i < latestHour; i++) {
      localTimeLabels.push(i.toString().padStart(2, '0'));
    }

    const activeDays = getTimetableDays(isTimeSelectMode);
    // 휴대폰에서 시간대를 고를 때는 칸 위에서 스크롤이 안 되니, 작은 화면에도 마지막 줄까지 들어오게 칸을 더 낮춘다
    const minRowHeight = !isMobileView ? '26px' : canSelect ? '13px' : '18px';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, position: 'relative', borderRadius: 'var(--radius-md)', overflow: 'hidden', backgroundColor: '#ffffff' }}>
        <div
          className="timetable-grid"
          onTouchMove={canSelect ? handleGridTouchMove : undefined}
          onTouchEnd={canSelect ? handleGridTouchEnd : undefined}
          style={{
            gridTemplateRows: `${isMobileView ? '22px' : '40px'} repeat(${totalRows}, minmax(${minRowHeight}, 1fr))`,
            gridTemplateColumns: `${isMobileView ? '24px' : '50px'} repeat(${activeDays.length}, 1fr)`,
            paddingBottom: (isMobileView && mobilePreviewCourse) ? '220px' : '0'
          }}
        >
          <div className="timetable-cell timetable-header" style={{ position: 'sticky', top: 0, left: 0, zIndex: 60 }}></div>
          {activeDays.map(day => (
            <div
              key={day}
              className="timetable-cell timetable-header"
              style={{
                position: 'sticky', top: 0, zIndex: 50,
                cursor: canSelect ? 'pointer' : 'default',
                transition: 'background-color 0.2s',
                borderBottom: '2px solid var(--primary)'
              }}
              onClick={canSelect ? () => handleDayHeaderClick(day) : undefined}
              title={canSelect ? `${day}요일 전체 선택/해제` : undefined}
              onMouseEnter={(e) => { if (canSelect) e.target.style.backgroundColor = 'rgba(92, 107, 192, 0.15)'; }}
              onMouseLeave={(e) => { if (canSelect) e.target.style.backgroundColor = '#f4f5fa'; }}
            >
              {day}
            </div>
          ))}

          {localTimeLabels.map((time, idx) => (
            <React.Fragment key={time}>
              <div className="timetable-cell timetable-time-label" style={{ gridColumn: 1, gridRow: `${idx * 2 + 2} / span 2`, position: 'sticky', left: 0, zIndex: 40 }}>
                {time}
              </div>
              {activeDays.map((day, dIdx) => {
                const hourStr = (idx + earliestHour).toString().padStart(2, '0');
                const slot1Start = `${hourStr}:00`;
                const slot2Start = `${hourStr}:30`;

                const isSlot1Selected = canSelect ? selectedExactSlots.some(s => s.day === day && s.start === slot1Start) : false;
                const isSlot2Selected = canSelect ? selectedExactSlots.some(s => s.day === day && s.start === slot2Start) : false;

                return (
                  <React.Fragment key={`${day}-${time}`}>
                    <div
                      className={`timetable-cell ${canSelect ? 'empty-cell-hover' : ''} ${isSlot1Selected ? 'selected-cell' : ''}`}
                      style={{ gridColumn: dIdx + 2, gridRow: idx * 2 + 2, borderBottom: '1px dashed #e2e6eb', cursor: canSelect ? 'crosshair' : 'default', userSelect: 'none' }}
                      data-day={canSelect ? day : undefined} data-timeidx={canSelect ? idx : undefined} data-ishalf={false}
                      onMouseDown={canSelect ? () => handleEmptyCellMouseDown(day, idx, false) : undefined}
                      onMouseEnter={canSelect ? () => handleEmptyCellMouseEnter(day, idx, false) : undefined}
                      onTouchStart={canSelect ? () => handleEmptyCellMouseDown(day, idx, false) : undefined}
                      title={canSelect ? `${day}요일 ${time} 시간대 정밀 선택 (클릭 후 드래그)` : undefined}
                    ></div>
                    <div
                      className={`timetable-cell ${canSelect ? 'empty-cell-hover' : ''} ${isSlot2Selected ? 'selected-cell' : ''}`}
                      style={{ gridColumn: dIdx + 2, gridRow: idx * 2 + 3, cursor: canSelect ? 'crosshair' : 'default', userSelect: 'none' }}
                      data-day={canSelect ? day : undefined} data-timeidx={canSelect ? idx : undefined} data-ishalf={true}
                      onMouseDown={canSelect ? () => handleEmptyCellMouseDown(day, idx, true) : undefined}
                      onMouseEnter={canSelect ? () => handleEmptyCellMouseEnter(day, idx, true) : undefined}
                      onTouchStart={canSelect ? () => handleEmptyCellMouseDown(day, idx, true) : undefined}
                      title={canSelect ? `${day}요일 ${slot2Start} 시간대 정밀 선택 (클릭 후 드래그)` : undefined}
                    ></div>
                  </React.Fragment>
                );
              })}
            </React.Fragment>
          ))}

          {renderCourseBlocks(earliestHour, totalRows)}
        </div>

        {isMobileView && !isTimeSelectMode && !mobilePreviewCourse && myTimetable.length === 0 && (
          <div className="empty-guide" data-html2canvas-ignore="true">
            {loading || savedLoad === 'loading' ? <div><p>과목을 불러오고 있어요…</p></div> : loadFailed ? loadFailedGuide : (
              <div>
                <strong>아직 담은 과목이 없어요</strong>
                <p>학과와 학년만 고르면 필수 과목과 전공핵심을 한 번에 담아 줘요.</p>
                <button className="bt-primary" onClick={() => openBasicModal()}>기본 시간표 만들기</button>
                <button className="bt-secondary" onClick={() => setMobileTab('search')}>과목 직접 찾기</button>
              </div>
            )}
          </div>
        )}

        {!isTimeSelectMode && myTimetable.some(c => !c.timeSlots || c.timeSlots.length === 0 || isSpecialCourse(c)) && (
          <div className="special-courses-container" style={{ padding: '12px', borderTop: '2px dashed #e2e6eb', backgroundColor: '#fafbfc' }}>
            <strong className="special-course-header" style={{ fontSize: '0.85rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '5px' }}>
              📌 캡스톤 / 실습 / 시간 미지정 과목
            </strong>
            {cyberCredits > MAX_CYBER_CREDITS && (
              <p className="bt-warning cyber-limit" data-html2canvas-ignore="true">교양 사이버 강의는 {MAX_CYBER_CREDITS}학점까지 들을 수 있는데 지금 {cyberCredits}학점이에요. 줄여 주세요: {namesText(cyberCourses.map(c => c.name))}</p>
            )}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              {myTimetable.filter(c => !c.timeSlots || c.timeSlots.length === 0 || isSpecialCourse(c)).map(course => (
                <div key={course.code} className="special-course-tag" style={{ padding: '6px 10px', backgroundColor: COURSE_COLORS[course.colorIndex % 7], color: '#ffffff', borderRadius: '4px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
                  <span className="special-course-text" onClick={() => setDetailCourse(course)}>{course.name}{course.timeSlots?.length > 0 && <small>{timeText(course)}</small>}</span>
                  {renderTiming(course)}
                  <button className="special-course-remove" onClick={() => removeCourse(course)} style={{ background: 'rgba(0,0,0,0.2)', border: 'none', color: '#fff', width: '20px', height: '20px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold' }}>✕</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  };

  const loadFailedGuide = (
    <div>
      <strong>과목을 불러오지 못했어요</strong>
      <p>인터넷 연결을 확인하고 다시 눌러 주세요. 짜던 시간표는 그대로 남아 있어요.</p>
      <button className="bt-primary" onClick={() => setLoadCount(n => n + 1)}>다시 불러오기</button>
    </div>
  );

  const previewConflicts = mobilePreviewCourse ? findConflicts(mobilePreviewCourse) : [];
  const previewSibling = mobilePreviewCourse && findSibling(mobilePreviewCourse);
  const previewOverlaps = previewConflicts.filter(c => c !== previewSibling);
  const detailStatus = detailCourse ? statusOf(detailCourse) : {};
  const myDepartment = authInfo?.user?.department;
  const isDetailRequired = detailCourse && isRequiredCourse(requiredCourses?.[myDepartment], detailCourse);
  // 학과마다 이수구분이 다른 과목은 우리 학과 것을 보여 준다
  const detailOffer = detailCourse && (detailCourse.offers.find(o => departmentsOf(o).includes(myDepartment)) || detailCourse.offers[0]);

  return (
    <>
      {!authInfo && <AuthModal onAuth={handleAuth} collegeMapping={COLLEGE_MAPPING} signupNote={signupNote} />}
      <div className={`layout-container tab-${mobileTab}`}>

        {/* 상단 로그인 정보 통합 (아래 header-btn-group으로 이동됨) */}

        <section ref={timetableRef} className="glass-panel timetable-section" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
          <div className="header-top-row">
            <p className="header-semester">
              {SEMESTER.label}
              {SEMESTER !== CURRENT && <a href={window.location.pathname} data-html2canvas-ignore="true">{CURRENT.label}로 가기</a>}
            </p>
            <div className="header-title-group">
              <h1
                className="header-title"
                onClick={() => setShowTitleMenu(!showTitleMenu)}
              >
                <span className="header-title-text">{timetableName}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
              </h1>

              {showTitleMenu && (
                <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: '0.5rem', backgroundColor: 'white', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 100, overflow: 'hidden', minWidth: '160px' }}>
                  <div
                    style={{ padding: '0.8rem 1rem', cursor: 'pointer', fontSize: '0.9rem', borderBottom: '1px solid #eee' }}
                    onClick={async () => {
                      setShowTitleMenu(false);
                      const newName = await ask({ title: '시간표 이름', yes: '바꾸기', input: { defaultValue: timetableName, maxLength: 30 } });
                      if (newName?.trim()) setTimetableName(newName.trim());
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f5f5f5'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'white'}
                  >이름 수정</div>
                  <div
                    style={{ padding: '0.8rem 1rem', cursor: 'pointer', fontSize: '0.9rem', borderBottom: '1px solid #eee' }}
                    onClick={async () => {
                      setShowTitleMenu(false);
                      if (await ask({ title: '새 시간표를 만들까요?', text: '지금 화면의 시간표는 비워져요. 저장한 시간표는 그대로 남아 있어요.', yes: '새로 만들기' })) startOver('새 시간표');
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f5f5f5'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'white'}
                  >새 시간표 만들기</div>
                </div>
              )}

              {/* 내 저장된 시간표 목록 */}
              <div style={{ position: 'relative' }} data-html2canvas-ignore="true">
                <button
                  className="header-folder-btn"
                  onClick={() => setShowSavedList(v => !v)}
                  disabled={allCourses.length === 0}
                >
                  📂 <span className="hide-on-mobile">내 시간표</span><span className="hide-on-pc">목록</span> {savedTimetables.length > 0 ? `(${savedTimetables.length}/3)` : ''}
                </button>
                {showSavedList && (
                  <div style={{ position: 'absolute', top: '110%', left: 0, backgroundColor: 'white', borderRadius: '8px', boxShadow: '0 4px 16px rgba(0,0,0,0.18)', zIndex: 200, minWidth: '220px', overflow: 'hidden' }}>
                    {savedLoad === 'loading' ? (
                      <div style={{ padding: '1rem', color: '#888', fontSize: '0.85rem' }}>불러오고 있어요…</div>
                    ) : savedLoad === 'failed' ? (
                      <div style={{ padding: '1rem', color: '#888', fontSize: '0.85rem' }}>
                        목록을 불러오지 못했어요.
                        <button onClick={() => { setSavedLoad('loading'); refreshSaved(); }} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem', padding: '0 0.4rem' }}>다시 시도</button>
                      </div>
                    ) : savedTimetables.length === 0 ? (
                      <div style={{ padding: '1rem', color: '#888', fontSize: '0.85rem' }}>저장된 시간표가 없습니다.</div>
                    ) : savedTimetables.map(tbl => (
                      <div key={tbl.id} style={{ display: 'flex', alignItems: 'center', padding: '0.7rem 1rem', borderBottom: '1px solid #eee', gap: '0.5rem' }}>
                        <span
                          style={{ flex: 1, cursor: 'pointer', fontSize: '0.9rem', fontWeight: '600', color: 'var(--primary)' }}
                          onClick={() => loadSavedTimetable(tbl)}
                        >{tbl.name || '내 시간표'}</span>
                        <span style={{ fontSize: '0.7rem', color: '#aaa' }}>{tbl.course_ids?.length}과목</span>
                        <button onClick={() => deleteSavedTimetable(tbl)} style={{ background: 'none', border: 'none', color: '#e53935', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9rem' }}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <span className="header-credit-badge">
                총 {totalCredits}학점
              </span>
            </div>
            <div className="header-btn-group" data-html2canvas-ignore="true" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {authInfo && (
                <div style={{ display: 'flex', flexDirection: isMobileView ? 'column' : 'row', alignItems: isMobileView ? 'flex-end' : 'center', gap: isMobileView ? '4px' : '8px', marginRight: '4px' }}>
                  <span className="auth-username-text" style={{ fontSize: isMobileView ? '0.75rem' : '0.85rem', color: '#555', fontWeight: 'bold', lineHeight: '1' }}>
                    {authInfo.type === 'member' ? `👤 ${authInfo.user.username}${isMobileView ? '' : ' 님'}` : '👤 비회원'}
                  </span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {isAdmin && (
                      <button 
                        className="auth-action-btn"
                        onClick={openAdmin}
                        style={{ padding: '0.35rem 0.5rem', fontSize: '0.7rem', backgroundColor: 'var(--primary)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', color: 'white', flexShrink: 0 }}
                      >
                        👑 관리자
                      </button>
                    )}
                    <button
                      className="auth-action-btn"
                      onClick={authInfo.type === 'member' ? logOut : signOut}
                      style={{ padding: '0.35rem 0.5rem', fontSize: '0.7rem', backgroundColor: '#f0f3f7', border: '1px solid #d1d8e0', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', color: '#444', flexShrink: 0 }}
                    >
                      {authInfo.type === 'member' ? '로그아웃' : '로그인'}
                    </button>
                  </div>
                </div>
              )}
              <button
                className="header-action-btn theme-btn"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}
                title={theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}
              >
                {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
              </button>
              <button
                className="header-action-btn"
                onClick={() => openBasicModal()}
                disabled={allCourses.length === 0}
                aria-label="기본 시간표 만들기"
                title="필수 과목과 전공핵심으로 시간표 만들기"
              >
                <CalendarPlus size={17} aria-hidden="true" /> <span className="hide-on-mobile">기본 시간표</span>
              </button>
              <button
                className="header-action-btn btn-green"
                onClick={downloadTimetableImage}
              >
                📷 <span className="hide-on-mobile">이미지 저장</span>
              </button>
              <button
                className="header-action-btn btn-primary"
                onClick={saveTimetable}
                disabled={saving}
              >
                💾 <span className="hide-on-mobile">{saving ? '저장 중…' : '시간표 저장'}</span>
              </button>
            </div>
          </div>

          {renderTimetableGrid()}
        </section>

        <section className="glass-panel search-section" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexShrink: 0 }}>
            <h2 className="search-title" style={{ fontSize: '1.25rem', fontWeight: '600', margin: 0 }}>과목 검색</h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                className="mobile-search-btn"
                aria-expanded={!isFilterCollapsed}
                onClick={() => setIsFilterCollapsed(!isFilterCollapsed)}
              >
                <SlidersHorizontal size={15} aria-hidden="true" /> {isFilterCollapsed ? '상세 필터' : '필터 접기'}{isFilterCollapsed && detailFilterCount > 0 && ` ${detailFilterCount}`}
              </button>
              <button
                onClick={() => resetFilters(authInfo?.user)}
                style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', backgroundColor: '#f0f2f5', color: '#555', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                🔄 필터 초기화
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1rem', flexShrink: 0 }}>
            <input
              type="text"
              className="search-input"
              placeholder="과목명, 교수, 학수번호 검색"
              value={searchTerm}
              onChange={(e) => handleFilterChange(setSearchTerm, e.target.value)}
              style={{ padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--surface-border)', outline: 'none' }}
            />

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <select
                value={selectedCollege}
                onChange={(e) => {
                  handleFilterChange(setSelectedCollege, e.target.value);
                  handleFilterChange(setSelectedDept, '전체');
                }}
                style={{ flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--surface-border)', outline: 'none', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                <option value="전체">모든 단과대</option>
                {Object.keys(COLLEGE_MAPPING).map(col => <option key={col} value={col}>{col}</option>)}
              </select>

              <select
                value={selectedDept}
                onChange={(e) => handleFilterChange(setSelectedDept, e.target.value)}
                style={{
                  flex: 2,
                  padding: '0.6rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--surface-border)',
                  outline: 'none',
                  cursor: 'pointer',
                  fontSize: selectedDept.length > 13 ? '0.75rem' : '0.85rem',
                  textOverflow: 'ellipsis'
                }}
              >
                {availableDepartments.map(dept => <option key={dept} value={dept}>{dept}</option>)}
              </select>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <select value={selectedGrade} onChange={(e) => handleFilterChange(setSelectedGrade, e.target.value)} style={{ flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: 'none' }}>
                <option value="전체">학년</option>
                {["1", "2", "3", "4", "5", "6", "공통"].map(grade => <option key={grade} value={grade}>{grade === '공통' ? '공통' : grade + '학년'}</option>)}
              </select>

              <select value={selectedCredit} onChange={(e) => handleFilterChange(setSelectedCredit, e.target.value)} style={{ flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: 'none' }}>
                <option value="전체">학점</option>
                {allCredits.map(credit => <option key={credit} value={credit}>{credit}학점</option>)}
              </select>
            </div>

            {(!isMobileView || !isFilterCollapsed) && (
              <>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <select value={selectedCourseType} onChange={(e) => handleFilterChange(setSelectedCourseType, e.target.value)} style={{ flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: 'none' }}>
                    {allCourseTypes.map(type => <option key={type} value={type}>{type === '전체' ? '이수구분 전체' : type}</option>)}
                  </select>

                  <select value={selectedArea} onChange={(e) => handleFilterChange(setSelectedArea, e.target.value)} style={{ flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-sm)', border: 'none' }}>
                    {allAreas.map(area => <option key={area} value={area}>{area === '전체' ? '영역 전체' : area}</option>)}
                  </select>
                </div>

                <button
                  className="time-select-btn"
                  style={{ width: '100%', padding: '0.8rem', backgroundColor: isTimeSelectMode ? 'var(--primary)' : 'rgba(92, 107, 192, 0.1)', color: isTimeSelectMode ? 'white' : 'var(--primary)', border: '1px solid var(--primary)', borderRadius: 'var(--radius-sm)', fontWeight: 'bold', fontSize: '0.9rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center' }}
                  onClick={() => {
                    if (isMobileView && !isTimeSelectMode) {
                      setMobileTab('timetable');
                    }
                    setIsTimeSelectMode(!isTimeSelectMode);
                  }}
                >
                  {isTimeSelectMode ? '✓ 시간대 정밀 선택 적용' : '👆 원하는 시간대 정밀 선택 (현재 시간표 투명화)'}
                </button>


              </>
            )}
          </div>

          {selectedExactSlots.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', background: 'rgba(92, 107, 192, 0.05)', borderBottom: '1px solid var(--surface-border)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: '600', color: 'var(--primary)' }}>
                <input type="checkbox" checked={isStrictMode} onChange={(e) => setIsStrictMode(e.target.checked)} />
                엄격 모드 (선택 영역에 쏙 들어가는 과목)
              </label>
              <span className="hide-on-mobile" style={{ fontSize: '0.75rem', color: '#666', marginLeft: 'auto', opacity: 0.8 }}>* 시간 미지정/이러닝 제외됨</span>
              <button onClick={() => { setSelectedExactSlots([]); setIsStrictMode(false); }} style={{ background: 'transparent', border: 'none', color: '#e53935', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 'bold' }}>✕ 선택 초기화</button>
            </div>
          )}

          <div style={{ flex: 1, overflowY: 'auto', paddingRight: '0.5rem' }} onScroll={handleScroll}>
            {loading ? (
              <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>DB 데이터 로딩중...</p>
            ) : loadFailed ? (
              <section className="empty-guide is-inline">{loadFailedGuide}</section>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <p style={{ color: 'var(--primary)', fontWeight: '600', fontSize: '0.85rem' }}>총 {filteredCourses.length}개 과목{isFoundElsewhere && ' · 다른 학과에서 찾았어요'}</p>
                {filteredCourses.slice(0, displayCount).map(course => {
                  const offer = matchOffer(course, isFoundElsewhere);
                  const isAdded = myTimetable.some(c => c.id === course.id);
                  const isPBL = /pbl/i.test(course.detail) || /pbl/i.test(course.name);
                  const isEng = /(영어전용|영어|원어)/.test(course.detail);
                  const seats = statusOf(course).seats || (course.capacityTotal > 0 && `${course.capacityTotal}명`);
                  const cleanName = course.name
                    .replace(/\(PBL\)/ig, '')
                    .replace(/\(영어\)/ig, '')
                    .replace(/\(원어\)/ig, '')
                    .trim();
                  return (
                    <div key={course.id} style={{
                      padding: '0.8rem',
                      background: isAdded ? 'rgba(200,200,200,0.3)' : 'rgba(255,255,255,0.6)',
                      border: '1px solid var(--surface-border)',
                      borderRadius: 'var(--radius-sm)',
                      cursor: isAdded ? 'default' : 'pointer',
                      position: 'relative',
                      opacity: isAdded ? 0.6 : 1
                    }}
                      onClick={() => !isAdded && addCourse(course)}
                      onMouseEnter={(e) => {
                        if (!isAdded) e.currentTarget.style.background = 'rgba(255,255,255,0.9)';
                        setHoveredCourse(course);
                      }}
                      onMouseLeave={(e) => {
                        if (!isAdded) e.currentTarget.style.background = 'rgba(255,255,255,0.6)';
                        setHoveredCourse(null);
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.2rem' }}>
                        {offer.type && <span style={{ fontSize: '0.65rem', fontWeight: 'bold', color: 'white', backgroundColor: '#5c6bc0', padding: '2px 5px', borderRadius: '3px' }}>{offer.type}</span>}
                        <span style={{ fontSize: '0.7rem', fontWeight: 'bold', color: 'var(--primary)', backgroundColor: 'rgba(92, 107, 192, 0.1)', padding: '1px 5px', borderRadius: '3px', fontFamily: 'monospace' }}>{course.code}</span>
                        <span style={{ fontWeight: '600', color: 'var(--text-main)', fontSize: '0.9rem' }}>{cleanName}</span>
                        {isPBL && <span style={{ color: '#ff1744', marginLeft: '4px', fontWeight: '800', fontSize: '0.75rem' }}>(PBL)</span>}
                        {isEng && <span style={{ color: '#ff1744', marginLeft: '4px', fontWeight: '800', fontSize: '0.75rem' }}>(영어)</span>}
                      </div>
                      <div style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}>
                        {course.department}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--primary)', marginTop: '0.2rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span>{professorText(course.professor)}</span>
                        <span style={{ color: '#ccc' }}>|</span>
                        <span>{course.credits}학점</span>
                        <span style={{ color: '#ccc' }}>|</span>
                        <span>{offer.grade !== '공통' ? offer.grade + '학년' : '공통'}</span>
                        <span style={{ color: '#ccc' }}>|</span>
                        <span>{course.timeStr || '미정'}</span>
                        <span style={{ marginLeft: 'auto', color: course.pickupCount > 0 ? '#e65100' : 'var(--text-muted)', fontWeight: '700', fontSize: '0.7rem' }}>
                          🧑‍🎓 {seats && `정원 ${seats} / `}{course.pickupCount}명 담음
                        </span>
                      </div>
                      <button style={{ position: 'absolute', top: '50%', right: '0.5rem', transform: 'translateY(-50%)', background: isAdded ? '#9e9e9e' : 'var(--primary)', color: 'white', border: 'none', borderRadius: '50%', width: '28px', height: '28px', cursor: isAdded ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold' }}>
                        {isAdded ? '✓' : '+'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <div className="mobile-bottom-nav hide-on-pc">
          <button className={`nav-btn ${mobileTab === 'timetable' ? 'active' : ''}`} onClick={() => setMobileTab('timetable')}>
            <div style={{ fontSize: '1.2rem' }}>📅</div>
            <div style={{ fontSize: '0.7rem', fontWeight: '600', marginTop: '2px' }}>시간표{totalCredits > 0 && ` · ${totalCredits}학점`}</div>
          </button>
          <button className={`nav-btn ${mobileTab === 'search' ? 'active' : ''}`} onClick={() => setMobileTab('search')}>
            <div style={{ fontSize: '1.2rem' }}>🔍</div>
            <div style={{ fontSize: '0.7rem', fontWeight: '600', marginTop: '2px' }}>과목 검색</div>
          </button>
        </div>

        {isMobileView && isTimeSelectMode && (
          <button
            onClick={() => {
              setIsTimeSelectMode(false);
              setMobileTab('search'); // 적용 후 검색 탭으로 바로 이동하도록 추가!
            }}
            style={{ position: 'fixed', top: '15px', right: '15px', zIndex: 1100, backgroundColor: 'var(--primary)', color: 'white', border: 'none', padding: '0.6rem 1.2rem', borderRadius: '20px', fontWeight: 'bold', boxShadow: '0 4px 12px rgba(0,0,0,0.3)', cursor: 'pointer' }}
          >
            ✓ 적용하기
          </button>
        )}

        {isMobileView && mobilePreviewCourse && (
          <div style={{ position: 'fixed', bottom: 'calc(4rem + env(safe-area-inset-bottom) + 15px)', left: '15px', right: '15px', zIndex: 1100, backgroundColor: 'var(--surface-glass)', backdropFilter: 'blur(16px)', border: '1px solid var(--surface-border)', borderRadius: 'var(--radius-lg)', padding: '1rem', boxShadow: '0 8px 32px rgba(0,0,0,0.15)', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <div style={{ fontSize: '0.95rem', fontWeight: '700', color: 'var(--text-main)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>이 과목을 추가하시겠습니까?</span>
              <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--primary)', backgroundColor: 'rgba(92, 107, 192, 0.1)', padding: '2px 8px', borderRadius: '12px' }}>미리보기 중</span>
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-main)' }}>
              <strong>{mobilePreviewCourse.name}</strong> {mobilePreviewCourse.professor && <span style={{ color: 'var(--text-muted)' }}>({professorText(mobilePreviewCourse.professor)})</span>}
              <span className="preview-info">{mobilePreviewCourse.credits}학점 · {mobilePreviewCourse.timeStr}</span>
              {previewConflicts.length > 0 && (
                <p className="preview-conflict">
                  {previewSibling && `이미 담은 분반(${timeText(previewSibling)})과 바꿔요. `}
                  {previewOverlaps.length > 0 && `‘${previewOverlaps.map(c => c.name).join('’, ‘')}’ 시간과 겹쳐요. 바꿔 담으면 이 과목은 빠져요.`}
                </p>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.2rem' }}>
              <button
                onClick={() => { setMobilePreviewCourse(null); setMobileTab('search'); }}
                style={{ flex: 1, padding: '0.7rem', backgroundColor: '#f0f3f7', color: 'var(--text-main)', border: 'none', borderRadius: 'var(--radius-sm)', fontWeight: 'bold', cursor: 'pointer' }}
              >
                취소
              </button>
              <button
                onClick={() => {
                  executeAddCourse(mobilePreviewCourse, true);
                  setMobilePreviewCourse(null);
                  setMobileTab('search');
                }}
                style={{ flex: 1, padding: '0.7rem', backgroundColor: 'var(--primary)', color: 'white', border: 'none', borderRadius: 'var(--radius-sm)', fontWeight: 'bold', cursor: 'pointer' }}
              >
                {previewConflicts.length > 0 ? '바꿔 담기' : '추가하기'}
              </button>
            </div>
          </div>
        )}

        {capturedImageUrl && (
          <div
            onClick={() => setCapturedImageUrl(null)}
            style={{
              position: 'fixed',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.85)',
              backdropFilter: 'blur(10px)',
              zIndex: 2500,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1.5rem'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: 'white',
                borderRadius: '16px',
                padding: '1.2rem',
                maxWidth: '100%',
                maxHeight: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '1rem',
                boxShadow: '0 12px 40px rgba(0,0,0,0.3)',
                position: 'relative',
                border: '1px solid var(--surface-border)'
              }}
            >
              <div style={{ fontSize: '0.9rem', fontWeight: 'bold', color: '#333', textAlign: 'center' }}>
                📸 이미지를 <span style={{ color: 'var(--primary)', textDecoration: 'underline' }}>길게 눌러서</span> 사진첩에 저장하세요!
                <small className="image-tip">저장 메뉴가 안 나오면 이 화면을 캡처해 주세요.</small>
              </div>

              <img
                src={capturedImageUrl}
                alt="시간표 이미지"
                className="saved-image"
                style={{
                  borderRadius: '8px',
                  border: '1px solid var(--surface-border)',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
                }}
              />

              <button
                onClick={() => setCapturedImageUrl(null)}
                style={{
                  width: '100%',
                  padding: '0.8rem',
                  backgroundColor: 'var(--primary)',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                닫기
              </button>
            </div>
          </div>
        )}
        {adminStats && <Suspense fallback={null}><AdminModal stats={adminStats} onClose={() => setAdminStats(null)} /></Suspense>}
      </div>
      {detailCourse && (
        <Sheet title={detailCourse.name} subtitle={`${detailOffer.type}${isDetailRequired ? ' · 졸업필수' : ''}`} onClose={() => setDetailCourse(null)}>
          <dl className="course-detail">
            {[
              ['교수', professorText(detailCourse.professor)],
              ['시간', detailCourse.timeStr],
              ['강의실', detailCourse.room],
              ...[['신청 시기', detailStatus.text], ['조건', detailStatus.note]].filter(([, value]) => value),
              ['학점', `${detailCourse.credits}학점`],
              ['학수번호', detailCourse.code],
            ].map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value || '미정'}</dd></div>
            ))}
          </dl>
          <div className="bt-foot">
            <button className="bt-secondary btn-danger" onClick={() => { removeCourse(detailCourse, true); setDetailCourse(null); setToast(`‘${detailCourse.name}’ 뺐어요`); }}>시간표에서 빼기</button>
            <button className="bt-primary" onClick={() => setDetailCourse(null)}>닫기</button>
          </div>
        </Sheet>
      )}
      {showSaveChoice && (
        <Sheet title="어떻게 저장할까요?" subtitle={`저장된 시간표 ${savedTimetables.length}/3`} onClose={() => setShowSaveChoice(false)}>
          <div className="bt-foot save-choice">
            <button className="bt-primary" onClick={overwriteSaved}>‘{savedTimetables.find(t => t.id === currentId)?.name || '내 시간표'}’에 덮어쓰기</button>
            <button className="bt-secondary" onClick={saveAsNew} disabled={savedTimetables.length >= 3}>
              {savedTimetables.length >= 3 ? '새로 저장하려면 목록에서 하나를 지워 주세요' : '새 시간표로 저장'}
            </button>
          </div>
        </Sheet>
      )}
      {question && (
        <Sheet title={question.title} subtitle={question.text} onClose={() => answer(null)}>
          <form className="ask" onSubmit={(e) => { e.preventDefault(); answer(question.input ? e.target.elements.answer.value : true); }}>
            {question.input && <input name="answer" type="text" aria-label={question.title} autoFocus {...question.input} />}
            <div className="bt-foot">
              {!question.noCancel && <button type="button" className="bt-secondary" onClick={() => answer(null)}>취소</button>}
              <button type="submit" className="bt-primary" autoFocus={!question.input}>{question.yes}</button>
            </div>
          </form>
        </Sheet>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
      {showBasicModal && (
        <Suspense fallback={null}>
          <BasicTimetableModal
            courses={allCourses}
            myTimetable={myTimetable}
            collegeMapping={COLLEGE_MAPPING}
            semester={SEMESTER}
            autoMake={Boolean(basicStart)}
            initial={basicStart || (authInfo?.type !== 'member' && basicChoice) || {
              college: COLLEGE_MAPPING[selectedCollege] ? selectedCollege : '',
              department: COLLEGE_MAPPING[selectedCollege]?.includes(selectedDept) ? selectedDept : '',
              grade: ['1', '2', '3', '4', '5', '6'].includes(selectedGrade) ? selectedGrade : String(authInfo?.user?.grade || ''),
            }}
            doubleMajor={authInfo?.user?.double_major}
            loadSections={loadSections}
            assignColors={assignColors}
            onChoose={setBasicChoice}
            onApply={applyBasicTimetable}
            onClose={closeBasicModal}
          />
        </Suspense>
      )}
    </>
  );
}

export default App;
