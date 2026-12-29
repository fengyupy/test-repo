import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthContext';

export function AppShell() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  if (!session) return null;
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">V</span>
          <div>
            <strong>版本管理平台</strong>
            <small>Version Ledger</small>
          </div>
        </div>
        <nav aria-label="主导航">
          <NavLink to="/applications">
            <span>▦</span>应用台账
          </NavLink>
          <NavLink to="/versions">
            <span>⌗</span>版本记录
          </NavLink>
          {session.user.platformRole === 'admin' && <div className="nav-section">平台管理</div>}
          {session.user.platformRole === 'admin' && (
            <NavLink to="/admin/users">
              <span>◎</span>内部账户
            </NavLink>
          )}
          {session.user.platformRole === 'admin' && (
            <NavLink to="/admin/security-audit">
              <span>≡</span>安全审计
            </NavLink>
          )}
        </nav>
        <div className="sidebar-note">
          仅记录版本信息
          <br />
          不执行发布或部署
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <span className="environment">内部工作台</span>
          <div className="account">
            <span className="avatar">{session.user.displayName.slice(0, 1)}</span>
            <div>
              <strong>{session.user.displayName}</strong>
              <small>
                {session.user.platformRole === 'admin' ? '平台管理员' : session.user.username}
              </small>
            </div>
            <button
              className="button ghost"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              退出
            </button>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
