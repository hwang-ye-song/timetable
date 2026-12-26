// 저장 공간을 막아 둔 브라우저나 꽉 찬 기기에서는 localStorage를 쓰기만 해도 오류가 난다.
// 그래도 앱은 쓸 수 있게 넘어간다. 대신 새로고침하면 로그인과 짜던 시간표를 잊는다
export const readStore = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

// value가 null이면 지운다
export const writeStore = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // 남기지 못해도 지금 화면은 그대로 쓸 수 있다
  }
};
