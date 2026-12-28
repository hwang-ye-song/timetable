import React, { useState } from 'react';
import { supabase } from './utils/supabaseClient';
import { writeStore } from './utils/storage';

// 관리자만 비밀번호를 쓴다. 일반 회원은 아이디만으로 가입하고 로그인한다
export const ADMIN_USERNAMES = ['77dptjd', 'admin'];

const TAKEN = '이미 있는 아이디예요. 전에 가입했다면 아래에서 로그인해 주세요. 처음이라면 다른 아이디를 써 주세요.';

// 회원 표는 밖에서 읽을 수 없다. 아이디(관리자는 비밀번호까지)가 맞을 때만 DB 함수가 그 회원을 돌려준다
const findMember = async (username, password = null) => {
  const { data, error } = await supabase.rpc('member_login', { p_username: username.trim(), p_password: password });
  if (error) throw error;
  return data[0];
};

export default function AuthModal({ onAuth, collegeMapping = {}, signupNote }) {
  const [step, setStep] = useState('choice'); // 'choice' | 'login' | 'signup'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const needsPassword = ADMIN_USERNAMES.includes(username.trim().toLowerCase());
  
  const colleges = Object.keys(collegeMapping);
  const [college, setCollege] = useState('');
  const [department, setDepartment] = useState('');
  const [grade, setGrade] = useState('');
  const [hasDouble, setHasDouble] = useState(false);
  const [doubleMajor, setDoubleMajor] = useState('');
  
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleGuest = () => {
    // 비회원 접속 기록. 기록이 늦거나 실패해도 바로 들어간다
    supabase.from('visits').insert([{
      user_agent: navigator.userAgent,
      referrer: document.referrer || ''
    }]).then(() => {});
    onAuth({ type: 'guest' });
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('아이디를 입력해주세요.');
      return;
    }
    if (needsPassword && !password.trim()) {
      setError('관리자 비밀번호를 입력해주세요.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const user = await findMember(username, needsPassword ? password : null);
      if (!user) {
        setError(needsPassword ? '비밀번호가 올바르지 않습니다.' : '없는 아이디입니다. 아이디를 확인하거나 회원가입해주세요.');
        return;
      }
      writeStore('app_user', JSON.stringify(user));
      onAuth({ type: 'member', user });
    } catch (err) {
      // PT429는 관리자 비밀번호를 여러 번 틀려 DB가 잠깐 막은 것. 까닭도 DB가 적어 준다
      setError(err.code === 'PT429' ? err.message : '오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('아이디를 입력해주세요.');
      return;
    }
    if (!college || !department || !grade) {
      setError('단과대, 학과, 학년을 선택해주세요.');
      return;
    }
    if (hasDouble && (!doubleMajor || doubleMajor === department)) {
      setError('다전공 학과를 선택해주세요.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (needsPassword) {
        setError(TAKEN);
        return;
      }
      const member = { username: username.trim(), college, department, grade: Number(grade), double_major: hasDouble ? doubleMajor : null };
      const { data: id, error: dbErr } = await supabase.rpc('member_signup', {
        p_username: member.username, p_college: college, p_department: department, p_grade: member.grade, p_double_major: member.double_major,
      });

      if (dbErr) {
        setError(dbErr.code === '23505' ? TAKEN : '회원가입 실패: ' + dbErr.message);
        return;
      }
      const user = { id, ...member };
      writeStore('app_user', JSON.stringify(user));
      onAuth({ type: 'member', user, isNew: true });
    } catch (err) {
      setError('오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  const overlayStyle = {
    position: 'fixed', inset: 0, zIndex: 9999,
    background: 'rgba(15, 15, 30, 0.85)',
    backdropFilter: 'blur(8px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    overflowY: 'auto',
  };

  const cardStyle = {
    background: 'white',
    borderRadius: '20px',
    padding: '2.5rem',
    width: '100%',
    maxWidth: '400px',
    margin: 'auto', // 화면이 낮으면 위가 잘리지 않고 스크롤된다
    boxShadow: '0 25px 60px rgba(0,0,0,0.3)',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.2rem',
  };

  const inputStyle = {
    width: '100%',
    padding: '0.8rem 1rem',
    borderRadius: '10px',
    border: '1.5px solid #e0e0e0',
    fontSize: '1rem',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.2s',
    background: '#fff',
  };

  const btnPrimary = {
    width: '100%',
    padding: '0.9rem',
    borderRadius: '10px',
    border: 'none',
    background: 'linear-gradient(135deg, #5c6bc0, #3949ab)',
    color: 'white',
    fontWeight: '700',
    fontSize: '1rem',
    cursor: 'pointer',
    transition: 'opacity 0.2s',
  };

  const btnSecondary = {
    width: '100%',
    padding: '0.9rem',
    borderRadius: '10px',
    border: '2px solid #5c6bc0',
    background: 'transparent',
    color: '#5c6bc0',
    fontWeight: '700',
    fontSize: '1rem',
    cursor: 'pointer',
  };

  if (step === 'choice') {
    return (
      <div style={overlayStyle}>
        <div style={cardStyle}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>🗓️</div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: '800', color: '#1a1a2e', marginBottom: '0.3rem' }}>수강신청 도우미</h2>
            <p style={{ color: '#888', fontSize: '0.9rem' }}>이용 방법을 선택해주세요</p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <button style={btnPrimary} onClick={() => setStep('login')}>
              🔐 회원 로그인 / 회원가입
            </button>
            <div style={{ textAlign: 'center', color: '#aaa', fontSize: '0.8rem' }}>
              회원은 시간표를 최대 3개까지 저장할 수 있습니다
            </div>
            <button style={btnSecondary} onClick={handleGuest}>
              👤 비회원으로 시작
            </button>
            <div style={{ textAlign: 'center', color: '#aaa', fontSize: '0.8rem' }}>
              비회원은 이미지로만 저장할 수 있습니다
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={overlayStyle}>
      <div style={cardStyle}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>{step === 'login' ? '🔑' : '✏️'}</div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: '800', color: '#1a1a2e' }}>
            {step === 'login' ? '로그인' : '회원가입'}
          </h2>
        </div>

        <form onSubmit={step === 'login' ? handleLogin : handleSignup} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <input
            style={inputStyle}
            type="text"
            placeholder="아이디"
            maxLength={30}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={e => setUsername(e.target.value)}
            autoFocus
          />
          {step === 'login' && needsPassword && (
            <input
              style={inputStyle}
              type="password"
              placeholder="관리자 비밀번호"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          )}
          {!(step === 'login' && needsPassword) && (
            <div style={{ textAlign: 'center', color: '#888', fontSize: '0.8rem', wordBreak: 'keep-all' }}>
              {step === 'login'
                ? '비밀번호 없이 아이디만 입력하면 돼요'
                : '비밀번호는 받지 않아요. 아이디를 아는 사람은 내 시간표를 볼 수 있으니 이름이나 학번은 피해 주세요.'}
            </div>
          )}

          {step === 'signup' && colleges.length > 0 && (
            <>
              <select
                style={inputStyle}
                value={college}
                onChange={e => {
                  setCollege(e.target.value);
                  setDepartment('');
                }}
              >
                <option value="">단과대 선택</option>
                {colleges.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              
              <select
                style={inputStyle}
                value={department}
                onChange={e => setDepartment(e.target.value)}
              >
                <option value="">학과 선택</option>
                {(collegeMapping[college] || []).map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                style={inputStyle}
                aria-label="학년"
                value={grade}
                onChange={e => setGrade(e.target.value)}
              >
                <option value="">학년 선택</option>
                {['1', '2', '3', '4', '5', '6'].map(g => <option key={g} value={g}>{g}학년</option>)}
              </select>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.2rem 0.3rem', color: '#555', fontSize: '0.95rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={hasDouble} onChange={e => setHasDouble(e.target.checked)} style={{ width: '18px', height: '18px', accentColor: 'var(--primary)' }} />
                다전공을 하고 있어요
              </label>
              {hasDouble && (
                <select
                  style={inputStyle}
                  aria-label="다전공 학과"
                  value={doubleMajor === department ? '' : doubleMajor}
                  onChange={e => setDoubleMajor(e.target.value)}
                >
                  <option value="">다전공 학과 선택</option>
                  {colleges.map(c => (
                    <optgroup key={c} label={c}>
                      {collegeMapping[c].filter(d => d !== department).map(d => <option key={d} value={d}>{d}</option>)}
                    </optgroup>
                  ))}
                </select>
              )}
              <div style={{ textAlign: 'center', color: '#888', fontSize: '0.8rem', wordBreak: 'keep-all' }}>
                {signupNote}
              </div>
            </>
          )}

          {error && (
            <div style={{ color: '#e53935', fontSize: '0.85rem', textAlign: 'center', wordBreak: 'keep-all', padding: '0.5rem', background: '#ffebee', borderRadius: '8px' }}>
              {error}
            </div>
          )}
          <button type="submit" style={{ ...btnPrimary, opacity: loading ? 0.7 : 1 }} disabled={loading}>
            {loading ? '처리중...' : (step === 'login' ? '로그인' : '회원가입')}
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'center' }}>
          <button
            style={{ background: 'none', border: 'none', color: '#5c6bc0', cursor: 'pointer', fontSize: '0.9rem', fontWeight: '600' }}
            onClick={() => { setStep(step === 'login' ? 'signup' : 'login'); setError(''); }}
          >
            {step === 'login' ? '계정이 없으신가요? 회원가입' : '이미 계정이 있으신가요? 로그인'}
          </button>
          <button
            style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', fontSize: '0.85rem' }}
            onClick={() => setStep('choice')}
          >
            ← 돌아가기
          </button>
        </div>
      </div>
    </div>
  );
}
