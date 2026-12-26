import { Component, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { ReloadSheet } from './Sheet.jsx'

// 브라우저 번역기는 글자를 <font>로 감싸 옮긴다. React가 그 글자를 지우거나 그 앞에 넣으려다 앱 전체가 멈추지 않게 한다
// https://github.com/facebook/react/issues/11538
const { insertBefore, removeChild } = Node.prototype
Node.prototype.removeChild = function (child) {
  return child.parentNode === this ? removeChild.call(this, child) : child
}
Node.prototype.insertBefore = function (node, next) {
  return insertBefore.call(this, node, next?.parentNode === this ? next : null)
}

// 화면을 그리다가 오류가 나면 하얀 화면 대신 새로고침하라고 알려 준다
class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? <ReloadSheet onClose={() => window.location.reload()} /> : this.props.children
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
