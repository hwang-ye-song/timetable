import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

// 휴대폰에서는 아래에서, PC에서는 가운데에 뜨는 작은 창
export function Sheet({ title, subtitle, onClose, children }) {
  const openedAt = useRef(0);

  useEffect(() => { openedAt.current = performance.now(); }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 빠르게 두 번 누르면 두 번째 누름이 창 바깥에 떨어진다. 막 열린 창은 그것으로 닫지 않는다
  const closeFromOutside = (e) => { if (e.timeStamp - openedAt.current > 400) onClose(); };

  return (
    <div className="bt-scrim" onClick={closeFromOutside}>
      <div className="bt-dialog sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="bt-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="bt-icon-btn" onClick={onClose} aria-label="닫기"><X size={20} aria-hidden="true" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// 창 파일을 못 받았거나(새로 배포한 뒤, 인터넷 끊김) 화면을 그리다가 오류가 났을 때
export function ReloadSheet({ onClose }) {
  return (
    <Sheet title="새로고침이 필요해요" subtitle="앱이 새로 바뀌었거나 인터넷이 잠깐 끊겼어요. 짜던 시간표는 그대로 남아 있어요." onClose={onClose}>
      <div className="bt-foot">
        <button className="bt-primary" onClick={() => window.location.reload()}>새로고침</button>
      </div>
    </Sheet>
  );
}
