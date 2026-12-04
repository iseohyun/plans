import { Component, type ReactNode } from 'react';
import styles from './Page.module.css';

interface State { error: Error | null }

/** 화면을 그리다 오류가 나면 하얀 화면 대신 안내와 다시 시도 버튼을 보여 준다. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error) { console.error('[plans] 화면 오류', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={styles.page}>
        <h2>문제가 생겼습니다</h2>
        <p className={styles.muted}>{this.state.error.message}</p>
        <div className={styles.row}>
          <button className={styles.btn} onClick={() => this.setState({ error: null })}>다시 시도</button>
          <button className={styles.btn} onClick={() => location.reload()}>새로 고침</button>
        </div>
      </div>
    );
  }
}
