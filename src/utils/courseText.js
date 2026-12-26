// 요일과 시간 사이에서 줄이 바뀌지 않게 붙임 빈칸(\u00a0)을 쓴다
export const timeText = (course) => (course.timeSlots?.length
  ? course.timeSlots.map(s => `${s.day}\u00a0${s.start}~${s.end}`).join(', ')
  : '시간 미지정');

export const namesText = (names) => (names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}과목` : names.join(', '));

// 교수가 수십 명인 과목도 있어서 이름은 3명까지만 보여 준다
export const professorText = (names) => {
  const list = [...new Set((names || '').split(',').map(n => n.trim()).filter(Boolean))];
  return list.length > 3 ? `${list.slice(0, 3).join(', ')} 외 ${list.length - 3}명` : list.join(', ');
};
