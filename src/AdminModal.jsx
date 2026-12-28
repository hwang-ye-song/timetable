import React, { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

const OPEN_DAY = '2026-07-18'; // 첫 기록이 있는 날
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// stats: DB가 한 시간마다 센 방문자(visits)와 가입자(members) 수. [[시각, 수], …]
export default function AdminModal({ stats, onClose }) {
  const [period, setPeriod] = useState('specific'); // 'specific', 'range', 'week', 'month', 'all'
  const [showVisitors, setShowVisitors] = useState(true);
  const [showUsers, setShowUsers] = useState(true);
  
  // 한국 시간(KST) 기준 날짜/시간 정보를 반환하는 헬퍼 함수
  const getKstComponents = (dateVal) => {
    const d = dateVal ? new Date(dateVal) : new Date();
    // d.getTime()은 절대 UTC 시간(ms)
    // 여기에 9시간을 더한 뒤 UTC 메서드를 사용하면 KST 값을 얻을 수 있음
    const kstMs = d.getTime() + (9 * 60 * 60 * 1000);
    const kst = new Date(kstMs);
    return {
      year: kst.getUTCFullYear(),
      month: kst.getUTCMonth(),
      date: kst.getUTCDate(),
      hours: kst.getUTCHours(),
    };
  };

  // KST 자정을 나타내는 정확한 UTC Date 객체 반환
  const getKstMidnightUTC = (dateVal) => {
    const kst = getKstComponents(dateVal);
    // KST 자정은 UTC 기준으로 전날 15시임 (-9시간)
    return new Date(Date.UTC(kst.year, kst.month, kst.date, -9, 0, 0, 0));
  };

  const getDateString = (dateVal) => {
    const kst = getKstComponents(dateVal);
    return `${kst.year}-${String(kst.month + 1).padStart(2, '0')}-${String(kst.date).padStart(2, '0')}`;
  };

  const [selectedDate, setSelectedDate] = useState(getDateString());
  const [rangeStart, setRangeStart] = useState(getDateString(Date.now() - 6 * 24 * 60 * 60 * 1000));
  const [rangeEnd, setRangeEnd] = useState(getDateString());

  const today = getKstMidnightUTC().getTime();
  const countVisits = (from, to = Infinity) => stats.visits.reduce((sum, [hour, count]) => {
    const time = Date.parse(hour);
    return time >= from && time < to ? sum + count : sum;
  }, 0);
  const totalUsers = stats.members.reduce((sum, [, count]) => sum + count, 0);

  // 날짜를 치는 중이거나 비워 두어도 기록이 있는 기간 안에서만 그리고, 거꾸로 골라도 되게 정렬한다
  const todayString = getDateString();
  const clampDay = (day) => (day < OPEN_DAY ? OPEN_DAY : day > todayString ? todayString : day);
  const startOf = (day) => Date.parse(`${clampDay(day || todayString)}T00:00:00+09:00`);

  // 고른 기간: 시작, 끝(그 시각 전까지), 눈금 하나의 길이
  let [from, to, step] = [startOf(OPEN_DAY), today + DAY, DAY]; // 전체 누적
  if (period === 'specific') [from, to, step] = [startOf(selectedDate), startOf(selectedDate) + DAY, HOUR];
  if (period === 'range') {
    const [first, last] = [startOf(rangeStart), startOf(rangeEnd)].sort((a, b) => a - b);
    [from, to] = [first, last + DAY];
  }
  if (period === 'week') from = today - 6 * DAY;
  if (period === 'month') from = today - 29 * DAY;

  const labelOf = (time) => {
    const kst = getKstComponents(time);
    if (period === 'specific') return `${String(kst.hours).padStart(2, '0')}시`;
    if (period === 'week' || period === 'month') return `${kst.month + 1}/${kst.date}`;
    return getDateString(time).slice(2).replace(/-/g, '/');
  };
  const points = new Map();
  for (let time = from; time < to; time += step) points.set(labelOf(time), { name: labelOf(time), 방문자: 0, 가입자: 0 });
  for (const [kind, rows] of [['방문자', stats.visits], ['가입자', stats.members]]) {
    for (const [hour, count] of rows) {
      const time = Date.parse(hour);
      if (time >= from && time < to) points.get(labelOf(time))[kind] += count;
    }
  }
  const chartData = [...points.values()].filter(point => period !== 'all' || point.방문자 + point.가입자 > 0);

  const dateInputStyle = { padding: '0.35rem 0.5rem', borderRadius: '4px', border: '1px solid #d1d8e0', fontSize: '0.85rem', outline: 'none', cursor: 'pointer', fontFamily: 'inherit' };

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ backgroundColor: '#f8f9fa', borderRadius: '8px', padding: '1.5rem', width: '100%', maxWidth: '800px', position: 'relative', boxShadow: '0 10px 30px rgba(0,0,0,0.2)', border: '1px solid #e2e5e8', display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '90vh' }}>
        <button onClick={onClose} style={{ position: 'absolute', top: '15px', right: '15px', background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: '#888' }}>✕</button>
        
        <h2 style={{ margin: 0, color: '#333', fontSize: '1.2rem', fontWeight: 'bold' }}>
          통계 대시보드
        </h2>

        {/* 상단 통계 수치 (티스토리 UI 스타일) */}
        <div style={{ display: 'flex', backgroundColor: 'white', border: '1px solid #e2e5e8', borderRadius: '6px', padding: '1.5rem', alignItems: 'center', overflowX: 'auto', marginTop: '0.5rem' }}>
          <div style={{ flex: 1, padding: '0 1rem', minWidth: '90px' }}>
            <div style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.8rem' }}>오늘 방문자</div>
            <div style={{ fontSize: '1.8rem', fontWeight: '500', color: '#222' }}>{countVisits(today).toLocaleString()}</div>
          </div>
          <div style={{ width: '1px', height: '50px', backgroundColor: '#e2e5e8' }}></div>
          <div style={{ flex: 1, padding: '0 1rem', minWidth: '90px' }}>
            <div style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.8rem' }}>어제 방문자</div>
            <div style={{ fontSize: '1.8rem', fontWeight: '500', color: '#222' }}>{countVisits(today - DAY, today).toLocaleString()}</div>
          </div>
          <div style={{ width: '1px', height: '50px', backgroundColor: '#e2e5e8' }}></div>
          <div style={{ flex: 1, padding: '0 1rem', minWidth: '90px' }}>
            <div style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.8rem' }}>누적 방문자</div>
            <div style={{ fontSize: '1.8rem', fontWeight: '500', color: '#222' }}>{countVisits(-Infinity).toLocaleString()}</div>
          </div>
          <div style={{ width: '1px', height: '50px', backgroundColor: '#e2e5e8' }}></div>
          <div style={{ flex: 1, padding: '0 1rem', minWidth: '90px' }}>
            <div style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.8rem' }}>가입 유저</div>
            <div style={{ fontSize: '1.8rem', fontWeight: '500', color: '#222' }}>{totalUsers.toLocaleString()}</div>
          </div>
        </div>

        {/* 그래프 영역 */}
        <div style={{ backgroundColor: 'white', border: '1px solid #e2e5e8', borderRadius: '6px', padding: '1rem', display: 'flex', flexDirection: 'column', flex: 1, minHeight: '350px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', color: '#555' }}>방문자 추이</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              
              <div style={{ display: 'flex', gap: '0.5rem', marginRight: '1rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', fontSize: '0.85rem', cursor: 'pointer', color: '#555' }}>
                  <input type="checkbox" checked={showVisitors} onChange={(e) => setShowVisitors(e.target.checked)} style={{ marginRight: '4px' }} />
                  방문자
                </label>
                <label style={{ display: 'flex', alignItems: 'center', fontSize: '0.85rem', cursor: 'pointer', color: '#555' }}>
                  <input type="checkbox" checked={showUsers} onChange={(e) => setShowUsers(e.target.checked)} style={{ marginRight: '4px' }} />
                  가입자
                </label>
              </div>

              {period === 'specific' && (
                <input 
                  type="date" 
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  style={dateInputStyle}
                />
              )}
              {period === 'range' && (
                <span className="admin-range">
                  <input type="date" aria-label="시작일" min={OPEN_DAY} max={getDateString()} value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} style={{ ...dateInputStyle, order: 0 }} />
                  ~
                  <input type="date" aria-label="종료일" min={OPEN_DAY} max={getDateString()} value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} style={{ ...dateInputStyle, order: 0 }} />
                </span>
              )}
              <select 
                value={period} 
                onChange={(e) => setPeriod(e.target.value)}
                style={{ padding: '0.4rem 0.5rem', borderRadius: '4px', border: '1px solid #d1d8e0', fontSize: '0.85rem', outline: 'none', cursor: 'pointer' }}
              >
                <option value="specific">특정 날짜 (24시간)</option>
                <option value="range">기간 선택</option>
                <option value="week">최근 7일</option>
                <option value="month">최근 30일</option>
                <option value="all">전체 누적</option>
              </select>
            </div>
          </div>
          
          <div style={{ width: '100%', height: '250px' }}>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={chartData} margin={{ top: 10, right: showUsers ? -20 : 10, left: showVisitors ? -20 : 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#888' }} dy={10} />
                
                {showVisitors && (
                  <YAxis yAxisId="left" orientation="left" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#888' }} allowDecimals={false} />
                )}
                {showUsers && (
                  <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#888' }} allowDecimals={false} />
                )}

                <Tooltip 
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                  itemStyle={{ fontWeight: 'bold' }}
                />
                <Legend verticalAlign="top" height={36} iconType="circle" wrapperStyle={{ fontSize: '12px' }} />
                
                {showVisitors && <Line yAxisId="left" type="monotone" name="방문자 수" dataKey="방문자" stroke="#ff6b6b" strokeWidth={3} dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />}
                {showUsers && <Line yAxisId="right" type="monotone" name="가입자 수" dataKey="가입자" stroke="#339af0" strokeWidth={3} dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>
    </div>
  );
}
