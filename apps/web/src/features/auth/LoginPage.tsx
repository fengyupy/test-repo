import { FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext';
import { ApiError } from '../../api/client';

export function LoginPage() {
  const { session, loading, login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  if (!loading && session) return <Navigate to="/applications" replace />;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await login(username, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from?.startsWith('/') && !from.startsWith('//') ? from : '/applications', {
        replace: true,
      });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '登录失败，请稍后重试。');
    } finally {
      setPending(false);
    }
  };
  return (
    <main className="login-page">
      <section className="login-intro">
        <div className="brand-mark large">V</div>
        <p className="eyebrow">VERSION LEDGER</p>
        <h1>
          让每一个版本
          <br />
          都有迹可循
        </h1>
        <p>集中维护应用、版本与外部研发记录，为内部研发与发布团队提供清晰、可靠的版本台账。</p>
        <div className="login-points">
          <span>应用级权限隔离</span>
          <span>字段级修改审计</span>
          <span>发布状态可追溯</span>
        </div>
      </section>
      <section className="login-panel">
        <form onSubmit={submit} className="login-form">
          <p className="eyebrow">内部账户登录</p>
          <h2>欢迎回来</h2>
          <p>使用管理员开通的内部账户访问平台。</p>
          <label className="field">
            <span>用户名</span>
            <input
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoFocus
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <button className="button primary wide" disabled={pending}>
            {pending ? '正在登录…' : '登录平台'}
          </button>
          <small className="muted">账户由平台管理员统一开通，不开放自助注册。</small>
        </form>
      </section>
    </main>
  );
}
